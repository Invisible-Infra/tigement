/**
 * Publishes signed timer snapshots after the workspace version is accepted.
 * Retries failed publication and refreshes the two-day window without another edit.
 */

import { api, setProjectionMacProvider } from './api'
import { encryptWorkspace, decryptWorkspace } from './encryption'
import { encryptionKeyManager } from './encryptionKey'
import { loadNotebooks, loadTables } from './storage'
import {
  acceptApproval,
  approvalHash,
  buildProjection,
  canonicalProjection,
  encryptForDisplay,
  projectionMac,
  selectPublisherKey,
  sha256Hex,
  signSnapshot,
  signedMessage,
  type ApprovalPin,
  type ApprovalRecord,
  type TimerProjection,
} from './timerDisplayProtocol'

const PIN_KEY = 'tigement_timer_display_approvals_pin'
let retryTimer: number | null = null
let windowTimer: number | null = null
let publishing = false

function readPin(): ApprovalPin | null {
  try {
    const raw = localStorage.getItem(PIN_KEY)
    return raw ? JSON.parse(raw) as ApprovalPin : null
  } catch {
    return null
  }
}

function writePin(pin: ApprovalPin) {
  localStorage.setItem(PIN_KEY, JSON.stringify({ hash: pin.hash, counter: pin.counter }))
}

async function loadApprovals(): Promise<{ record: ApprovalRecord; pin: ApprovalPin; ciphertextHash: string } | null> {
  const password = encryptionKeyManager.getKey()
  if (!password) return null
  const listed = await api.listTimerDisplays()
  if (!listed?.approvals?.encryptedData) return null
  const record = await decryptWorkspace(listed.approvals.encryptedData, password) as ApprovalRecord
  const pin = await acceptApproval(record, readPin())
  if (!pin) throw new Error('Approval list failed the version check')
  writePin(pin)
  return { record, pin, ciphertextHash: listed.approvals.ciphertextHash as string }
}

export async function currentProjectionMac(): Promise<string | undefined> {
  const loaded = await loadApprovals().catch(() => null)
  if (!loaded) return undefined
  const projection = buildProjection(loadTables() || [], new Date(), loaded.record.timeZone, loadNotebooks()?.tasks)
  return projectionMac(loaded.record.projectionMacKey, projection)
}

async function publishOnce(): Promise<boolean> {
  const password = encryptionKeyManager.getKey()
  if (!password) return true
  const listed = await api.listTimerDisplays()
  if (!listed?.approvals?.encryptedData) return true
  const record = await decryptWorkspace(listed.approvals.encryptedData, password) as ApprovalRecord
  const pin = await acceptApproval(record, readPin())
  if (!pin) return false
  writePin(pin)
  const now = new Date()
  const projection: TimerProjection = buildProjection(loadTables() || [], now, record.timeZone, loadNotebooks()?.tasks)
  const mac = await projectionMac(record.projectionMacKey, projection)
  const versionInfo = await api.getWorkspaceVersion()
  const version = versionInfo.version || 0
  if (!version) return true
  await api.attestTimerProjection(version, mac)
  const tip = await approvalHash(record)
  const plaintext = canonicalProjection(projection)
  const displays: unknown[] = []
  for (const row of listed.displays || []) {
    if (!row.confirmedAt) continue
    if (row.projectionMac === mac && Number(row.sequence) > 0) continue
    const key = selectPublisherKey(record.devices, row.publicKey, row.id)
    if (!key) continue
    const ciphertext = await encryptForDisplay(key, plaintext)
    const sequence = Number(row.sequence || 0) + 1
    const message = signedMessage({
      sequence,
      validThrough: projection.validThrough,
      timeZone: projection.timeZone,
      approvalsTipHash: tip,
      ciphertext,
    })
    const signature = await signSnapshot(record.publisherPrivateKey, message)
    displays.push({
      id: row.id,
      expectedSequence: Number(row.sequence || 0),
      sequence,
      encryptedSnapshot: ciphertext,
      signature,
      validThrough: projection.validThrough,
      projectionMac: mac,
      workspaceVersion: version,
      timeZone: projection.timeZone,
      approvalsTipHash: tip,
    })
  }
  if (displays.length) await api.putTimerSnapshots(displays)
  return true
}

export async function publishTimerSnapshots() {
  if (publishing) return
  publishing = true
  try {
    await publishOnce()
    if (retryTimer) {
      window.clearInterval(retryTimer)
      retryTimer = null
    }
  } catch {
    if (!retryTimer) {
      retryTimer = window.setInterval(() => {
        publishTimerSnapshots()
      }, 2000)
    }
  } finally {
    publishing = false
  }
}

export function startTimerDisplayMaintenance() {
  if (windowTimer) return
  windowTimer = window.setInterval(() => {
    publishTimerSnapshots()
  }, 60_000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') publishTimerSnapshots()
  })
}

setProjectionMacProvider(currentProjectionMac)

export async function sealApprovals(record: ApprovalRecord, expectedCiphertextHash: string | null) {
  const password = encryptionKeyManager.getKey()
  if (!password) throw new Error('Encryption key is not available')
  const pin = await acceptApproval(record, readPin())
  if (!pin) throw new Error('Approval list failed the version check')
  const encryptedData = await encryptWorkspace(record, password)
  const saved = await api.putTimerApprovals({
    encryptedData,
    expectedCiphertextHash,
    publisherPublicKey: record.publisherPublicKey,
  })
  writePin(pin)
  return saved
}

export async function sha256OfSecret(secret: string): Promise<string> {
  return sha256Hex(secret)
}
