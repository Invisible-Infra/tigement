/**
 * Timer-display cryptography and view model.
 * Publishers sign snapshots. Displays verify the signature before decrypting.
 * Change detection uses an HMAC so the server never sees a hash of task titles.
 */

import { findCurrentTask, findUpcomingTasks, formatClock, formatRemaining, type ScheduleTable } from './timerSchedule.ts'

const INFO = new TextEncoder().encode('tigement-timer-display-v1')

export interface ApprovalDevice {
  id: number
  name: string
  publicKey: string
}

export interface ApprovalRecord {
  counter: number
  prevHash: string
  publisherPublicKey: string
  publisherPrivateKey: string
  projectionMacKey: string
  timeZone: string
  devices: ApprovalDevice[]
}

export interface ApprovalPin {
  hash: string
  counter: number
}

export interface ProjectionTask {
  id: string
  title: string
  duration: number
  notebook?: string
}

export interface ProjectionDay {
  id: string
  date: string | null
  startTime: string
  tasks: ProjectionTask[]
}

export interface TimerProjection {
  timeZone: string
  validThrough: string
  days: ProjectionDay[]
}

function bytesToB64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function b64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

export async function checkCode(displayPublicKey: string, publisherPublicKey: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${displayPublicKey}|${publisherPublicKey}`)
  )
  return base32(new Uint8Array(digest)).slice(0, 6)
}

export function canonicalApprovals(record: ApprovalRecord): string {
  const devices = [...record.devices]
    .sort((a, b) => a.id - b.id)
    .map((d) => ({ id: d.id, name: d.name, publicKey: d.publicKey }))
  return JSON.stringify({
    counter: record.counter,
    prevHash: record.prevHash,
    publisherPublicKey: record.publisherPublicKey,
    publisherPrivateKey: record.publisherPrivateKey,
    projectionMacKey: record.projectionMacKey,
    timeZone: record.timeZone,
    devices,
  })
}

export async function approvalHash(record: ApprovalRecord): Promise<string> {
  return sha256Hex(canonicalApprovals(record))
}

/** Accept a record only when it matches the pin or extends it by one linked version. */
export async function acceptApproval(
  record: ApprovalRecord,
  pin: ApprovalPin | null
): Promise<ApprovalPin | null> {
  const hash = await approvalHash(record)
  if (!pin) return { hash, counter: record.counter }
  if (hash === pin.hash && record.counter === pin.counter) return pin
  if (record.prevHash === pin.hash && record.counter === pin.counter + 1) {
    return { hash, counter: record.counter }
  }
  return null
}

export function utcDay(now: Date): string {
  return now.toISOString().split('T')[0]
}

export function nextUtcDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().split('T')[0]
}

function taskNote(task: { notebook?: string }, notes: Record<string, string> | undefined, id: string): string {
  const onTask = typeof task.notebook === 'string' ? task.notebook : ''
  const fromMap = notes && typeof notes[id] === 'string' ? notes[id] : ''
  const note = onTask.trim() ? onTask : fromMap
  return note.trim() ? note : ''
}

export function buildProjection(
  tables: ScheduleTable[],
  now: Date,
  timeZone: string,
  taskNotes?: Record<string, string>
): TimerProjection {
  const today = utcDay(now)
  const validThrough = nextUtcDay(today)
  const days: ProjectionDay[] = []
  for (const table of tables) {
    if (table.type !== 'day' || !table.startTime) continue
    const include = !table.date || table.date === today || table.date === validThrough
    if (!include) continue
    days.push({
      id: table.id,
      date: table.date ?? null,
      startTime: table.startTime,
      tasks: (table.tasks || []).map((task) => {
        const item: ProjectionTask = { id: task.id, title: task.title, duration: task.duration }
        const note = taskNote(task, taskNotes, task.id)
        if (note) item.notebook = note
        return item
      }),
    })
  }
  return { timeZone, validThrough, days }
}

export function canonicalProjection(projection: TimerProjection): string {
  return JSON.stringify(projection)
}

export async function projectionMac(macKeyB64: string, projection: TimerProjection): Promise<string> {
  const raw = b64ToBytes(macKeyB64)
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(canonicalProjection(projection)))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function generateMacKey(): Promise<string> {
  return bytesToB64(crypto.getRandomValues(new Uint8Array(32)))
}

export async function generateSigningKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const pub = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey))
  const priv = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  return { publicKey: bytesToB64(pub), privateKey: bytesToB64(priv) }
}

export async function generateDisplayKeyPair(): Promise<{ publicKey: string; privateKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    await crypto.subtle.exportKey('pkcs8', pair.privateKey),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  )
  return { publicKey: bytesToB64(pub), privateKey }
}

async function importEcdhPublic(rawB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', b64ToBytes(rawB64), { name: 'ECDH', namedCurve: 'P-256' }, true, [])
}

async function aesKeyFromShared(shared: ArrayBuffer): Promise<CryptoKey> {
  const hkdf = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: INFO },
    hkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function encryptForDisplay(publicKeyB64: string, plaintext: string): Promise<string> {
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const shared = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: await importEcdhPublic(publicKeyB64) },
    ephemeral.privateKey,
    256
  )
  const aes = await aesKeyFromShared(shared)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(plaintext))
  )
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey))
  const wire = new Uint8Array(pub.length + iv.length + ciphertext.length)
  wire.set(pub, 0)
  wire.set(iv, pub.length)
  wire.set(ciphertext, pub.length + iv.length)
  return bytesToB64(wire)
}

export async function decryptFromDisplay(privateKey: CryptoKey, wireB64: string): Promise<string> {
  const wire = b64ToBytes(wireB64)
  const pub = wire.slice(0, 65)
  const iv = wire.slice(65, 77)
  const ciphertext = wire.slice(77)
  const ephPub = await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, [])
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub }, privateKey, 256)
  const aes = await aesKeyFromShared(shared)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aes, ciphertext)
  return new TextDecoder().decode(plain)
}

export function signedMessage(parts: {
  sequence: number
  validThrough: string
  timeZone: string
  approvalsTipHash: string
  ciphertext: string
}): string {
  return `${parts.sequence}|${parts.validThrough}|${parts.timeZone}|${parts.approvalsTipHash}|${parts.ciphertext}`
}

async function importSigningPrivate(pkcs8B64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'pkcs8',
    b64ToBytes(pkcs8B64),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )
}

async function importVerifyPublic(spkiB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'spki',
    b64ToBytes(spkiB64),
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['verify']
  )
}

export async function signSnapshot(privateKeyB64: string, message: string): Promise<string> {
  const key = await importSigningPrivate(privateKeyB64)
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(message)
  )
  return bytesToB64(new Uint8Array(sig))
}

export async function verifySnapshot(publicKeyB64: string, message: string, signatureB64: string): Promise<boolean> {
  try {
    const key = await importVerifyPublic(publicKeyB64)
    return crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      b64ToBytes(signatureB64),
      new TextEncoder().encode(message)
    )
  } catch {
    return false
  }
}

export function selectPublisherKey(
  approved: ApprovalDevice[],
  rowPublicKey: string | null,
  displayId: number
): string | null {
  const device = approved.find((d) => d.id === displayId)
  if (!device || !rowPublicKey || device.publicKey !== rowPublicKey) return null
  return device.publicKey
}

export interface BannerState {
  connectivity: boolean
  freshness: boolean
  windowEnded: boolean
  untrusted: boolean
  clockUnchecked: boolean
  clockSkew: string | null
  soundBlocked: boolean
}

export function bannerState(input: {
  pollOk: boolean
  scheduleCurrent: boolean
  windowEnded: boolean
  untrusted: boolean
  clockChecked: boolean
  skewMinutes: number | null
  soundWanted: boolean
  audioRunning: boolean
}): BannerState {
  return {
    connectivity: !input.pollOk,
    freshness: input.pollOk && !input.scheduleCurrent,
    windowEnded: input.windowEnded,
    untrusted: input.untrusted,
    clockUnchecked: !input.clockChecked,
    clockSkew: input.clockChecked && input.skewMinutes != null && Math.abs(input.skewMinutes) >= 1
      ? `This device's clock is off by about ${Math.abs(Math.round(input.skewMinutes))} minutes. The countdown uses Tigement's time.`
      : null,
    soundBlocked: input.soundWanted && !input.audioRunning,
  }
}

export interface DisplayTaskLine {
  title: string
  start: string
  note: string | null
}

export interface DisplayView {
  title: string
  note: string | null
  remaining: string
  clock: string
  start: string | null
  next: string | null
  upcoming: DisplayTaskLine[]
  urgent: boolean
  windowEnded: boolean
  empty: boolean
}

export function displayView(input: {
  projection: TimerProjection | null
  now: Date
  scheduleCurrent: boolean
  upcomingCount?: number
}): DisplayView {
  const clock = formatClock(input.now, input.projection?.timeZone)
  const blank = { title: 'No active task right now', note: null, remaining: '', clock, start: null, next: null, upcoming: [] as DisplayTaskLine[], urgent: false, windowEnded: false, empty: true }
  if (!input.projection) {
    return blank
  }
  const today = utcDay(input.now)
  const windowEnded = today > input.projection.validThrough
  if (windowEnded) {
    return {
      title: 'Schedule window ended',
      note: null,
      remaining: '',
      clock,
      start: null,
      next: null,
      upcoming: [],
      urgent: false,
      windowEnded: true,
      empty: true,
    }
  }
  const tables: ScheduleTable[] = input.projection.days.map((day) => ({
    id: day.id,
    type: 'day',
    date: day.date ?? undefined,
    startTime: day.startTime,
    tasks: day.tasks,
  }))
  const zone = input.projection.timeZone
  const current = findCurrentTask(tables, input.now, zone)
  const upcoming = findUpcomingTasks(tables, input.now, input.upcomingCount ?? 2, zone).map((item) => ({
    title: item.task.title,
    start: formatClock(item.taskStart, zone),
    note: item.task.notebook?.trim() ? item.task.notebook : null,
  }))
  if (!current) {
    return {
      ...blank,
      clock,
      next: upcoming[0]?.title ?? null,
      upcoming,
    }
  }
  return {
    title: current.task.title,
    note: current.task.notebook?.trim() ? current.task.notebook : null,
    remaining: formatRemaining(current.remainingSeconds),
    clock,
    start: formatClock(current.taskStart, zone),
    next: upcoming[0]?.title ?? null,
    upcoming,
    urgent: current.remainingSeconds < 5 * 60,
    windowEnded: false,
    empty: false,
  }
}

export function correctedNow(deviceNowMs: number, serverDateHeader: string | null): { now: Date; skewMinutes: number | null; checked: boolean } {
  if (!serverDateHeader) return { now: new Date(deviceNowMs), skewMinutes: null, checked: false }
  const serverMs = Date.parse(serverDateHeader)
  if (Number.isNaN(serverMs)) return { now: new Date(deviceNowMs), skewMinutes: null, checked: false }
  const skewMinutes = (deviceNowMs - serverMs) / 60000
  return { now: new Date(serverMs), skewMinutes, checked: true }
}

export function bootFromCache(input: {
  projection: TimerProjection | null
  deviceNowMs: number
  fetchFailed: boolean
}): DisplayView & { connectivity: boolean } {
  const view = displayView({
    projection: input.projection,
    now: new Date(input.deviceNowMs),
    scheduleCurrent: false,
  })
  return { ...view, connectivity: input.fetchFailed }
}
