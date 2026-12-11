import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { api } from '../utils/api'
import { encryptionKeyManager } from '../utils/encryptionKey'
import {
  checkCode,
  generateMacKey,
  generateSigningKeyPair,
  type ApprovalRecord,
} from '../utils/timerDisplayProtocol'
import { publishTimerSnapshots, sealApprovals, sha256OfSecret } from '../utils/timerDisplayPublisher'
import { decryptWorkspace } from '../utils/encryption'

interface DisplayRow {
  id: number
  name: string
  publicKey: string | null
  createdAt: string
  lastSeenAt: string | null
  confirmedAt: string | null
  sequence: number
}

export function TimerDisplaySettings() {
  const [rows, setRows] = useState<DisplayRow[]>([])
  const [approvals, setApprovals] = useState<{ encryptedData: string; ciphertextHash: string; publisherPublicKey: string | null } | null>(null)
  const [code, setCode] = useState('')
  const [codePending, setCodePending] = useState<{ id: number; publicKey: string; check: string; code: string } | null>(null)
  const [qrPending, setQrPending] = useState<{ id: number; publicKey: string; check: string } | null>(null)
  const [qrDisplayId, setQrDisplayId] = useState<number | null>(null)
  const [qrUrl, setQrUrl] = useState<string | null>(null)
  const [qrImage, setQrImage] = useState<string | null>(null)
  const [name, setName] = useState('Wall display')
  const [labels, setLabels] = useState<Record<number, string>>({})
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [error, setError] = useState('')
  const [mismatch, setMismatch] = useState<number[]>([])

  const reload = async () => {
    const listed = await api.listTimerDisplays()
    setRows(listed.displays || [])
    setApprovals(listed.approvals)
    const nextLabels: Record<number, string> = {}
    for (const row of listed.displays || []) nextLabels[row.id] = row.name
    if (listed.approvals?.encryptedData && encryptionKeyManager.getKey()) {
      try {
        const record = await decryptWorkspace(listed.approvals.encryptedData, encryptionKeyManager.getKey()!) as ApprovalRecord
        for (const device of record.devices || []) {
          if (device?.name) nextLabels[device.id] = device.name
        }
        setZone(record.timeZone)
        const bad = (listed.displays || [])
          .filter((row: DisplayRow) => row.confirmedAt && row.publicKey && !record.devices.some((d) => d.id === row.id && d.publicKey === row.publicKey))
          .map((row: DisplayRow) => row.id)
        setMismatch(bad)
      } catch {
        setError('The approval record could not be opened. Pair displays again if the encryption key changed.')
      }
    }
    setLabels(nextLabels)
  }

  useEffect(() => { reload().catch(() => setError('Could not load displays')) }, [])

  useEffect(() => {
    if (!qrDisplayId) return
    const id = window.setInterval(() => {
      api.listTimerDisplays().then(async (listed) => {
        const waiting = (listed.displays || []).find((row: DisplayRow) => row.id === qrDisplayId && !row.confirmedAt && row.publicKey)
        if (!waiting || !listed.approvals?.encryptedData || !encryptionKeyManager.getKey()) return
        const record = await decryptWorkspace(listed.approvals.encryptedData, encryptionKeyManager.getKey()!) as ApprovalRecord
        const check = await checkCode(waiting.publicKey, record.publisherPublicKey)
        setQrPending({ id: waiting.id, publicKey: waiting.publicKey, check })
      }).catch(() => {})
    }, 2000)
    return () => window.clearInterval(id)
  }, [qrDisplayId])

  const ensureRecord = async (extra?: ApprovalRecord['devices'][number]): Promise<ApprovalRecord> => {
    const password = encryptionKeyManager.getKey()
    if (!password) throw new Error('Unlock Tigement before pairing a display')
    if (approvals?.encryptedData) {
      const record = await decryptWorkspace(approvals.encryptedData, password) as ApprovalRecord
      if (extra && !record.devices.some((d) => d.id === extra.id)) record.devices.push(extra)
      record.timeZone = zone
      return record
    }
    const signing = await generateSigningKeyPair()
    return {
      counter: 0,
      prevHash: '',
      publisherPublicKey: signing.publicKey,
      publisherPrivateKey: signing.privateKey,
      projectionMacKey: await generateMacKey(),
      timeZone: zone,
      devices: extra ? [extra] : [],
    }
  }

  const claim = async () => {
    setError('')
    if (!approvals?.encryptedData) {
      const created = await ensureRecord()
      await sealApprovals(created, null)
      await reload()
    }
    const entered = code.trim().toUpperCase()
    const claimed = await api.claimTimerDisplay(entered, name.trim() || 'Display')
    const record = await decryptWorkspace((await api.listTimerDisplays()).approvals.encryptedData, encryptionKeyManager.getKey()!) as ApprovalRecord
    const check = await checkCode(claimed.publicKey, record.publisherPublicKey)
    setCodePending({ id: claimed.id, publicKey: claimed.publicKey, check, code: entered })
  }

  const confirm = async (target: { id: number; publicKey: string }) => {
    const record = await ensureRecord({ id: target.id, name: name || 'Display', publicKey: target.publicKey })
    record.counter = approvals ? record.counter + 1 : 0
    if (approvals) {
      const { approvalHash } = await import('../utils/timerDisplayProtocol')
      const previous = await decryptWorkspace(approvals.encryptedData, encryptionKeyManager.getKey()!) as ApprovalRecord
      record.prevHash = await approvalHash(previous)
      record.counter = previous.counter + 1
    }
    await sealApprovals(record, approvals?.ciphertextHash ?? null)
    await api.confirmTimerDisplay(target.id, name.trim() || 'Display')
    if (codePending?.id === target.id) {
      setCodePending(null)
      setCode('')
    }
    if (qrPending?.id === target.id || qrDisplayId === target.id) {
      setQrPending(null)
      setQrDisplayId(null)
      setQrUrl(null)
      setQrImage(null)
    }
    await publishTimerSnapshots()
    await reload()
  }

  const startQr = async () => {
    if (!approvals?.encryptedData) {
      const created = await ensureRecord()
      await sealApprovals(created, null)
      await reload()
    }
    const secret = crypto.randomUUID() + crypto.randomUUID()
    const hash = await sha256OfSecret(secret)
    const created = await api.createTimerDisplay(name || 'Display', hash)
    setQrDisplayId(created.id)
    setQrPending(null)
    const url = `${location.origin}/timer-display#p.${secret}`
    setQrUrl(url)
    setQrImage(await QRCode.toDataURL(url))
  }

  const rename = async (id: number) => {
    const nextName = (labels[id] || '').trim()
    if (!nextName) return
    if (!approvals?.encryptedData || !encryptionKeyManager.getKey()) {
      await api.renameTimerDisplay(id, nextName)
      return
    }
    const previous = await decryptWorkspace(approvals.encryptedData, encryptionKeyManager.getKey()!) as ApprovalRecord
    const current = previous.devices.find((device) => device.id === id)
    if (current?.name === nextName) return
    await api.renameTimerDisplay(id, nextName)
    const record: ApprovalRecord = { ...previous, devices: previous.devices.map((device) => device.id === id ? { ...device, name: nextName } : device) }
    const { approvalHash } = await import('../utils/timerDisplayProtocol')
    record.prevHash = await approvalHash(previous)
    record.counter = previous.counter + 1
    await sealApprovals(record, approvals.ciphertextHash)
    await reload()
  }

  const saveZone = async () => {
    if (!approvals?.encryptedData) return
    const record = await ensureRecord()
    const { approvalHash } = await import('../utils/timerDisplayProtocol')
    const previous = await decryptWorkspace(approvals.encryptedData, encryptionKeyManager.getKey()!) as ApprovalRecord
    record.prevHash = await approvalHash(previous)
    record.counter = previous.counter + 1
    record.timeZone = zone
    await sealApprovals(record, approvals.ciphertextHash)
    await publishTimerSnapshots()
    await reload()
  }

  return (
    <div className="border-t pt-4">
      <h3 className="text-lg font-semibold text-gray-800 mb-3">Timer Display</h3>
      <div className="bg-gray-50 p-4 rounded border border-gray-200 space-y-4">
        <p className="text-sm text-gray-700">Show the timer on another device. The display receives only the current day and the next day, and it cannot open the rest of your workspace.</p>
        <p className="text-sm text-gray-800 bg-white border border-gray-200 rounded px-3 py-2">On the display, open <span className="font-mono break-all">{`${window.location.origin}/timer-display`}</span></p>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <label className="block text-sm text-gray-800">Display name
          <input className="mt-1 w-full border border-gray-300 rounded px-3 py-2 bg-white" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm text-gray-800">Code shown on the display
          <input className="mt-1 w-full border border-gray-300 rounded px-3 py-2 bg-white font-mono tracking-widest" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} />
        </label>
        <div className="flex gap-2">
          <button className="px-4 py-2 bg-sky-600 text-white rounded" onClick={() => claim().catch((e) => setError(e.message || 'Could not claim that code'))}>Pair with code</button>
          <button className="px-4 py-2 border border-gray-300 bg-white rounded" onClick={() => startQr().catch((e) => setError(e.message || 'Could not create a QR code'))}>Show QR instead</button>
        </div>
        {qrUrl && qrImage && (
          <div className="bg-white p-3 rounded border">
            <img src={qrImage} alt="Pairing QR code" width={180} height={180} />
            <p className="text-xs text-gray-600 mt-2">Copying the link stores a single-use secret in clipboard history until it expires or is used.</p>
            <button className="text-sm underline" onClick={() => navigator.clipboard.writeText(qrUrl)}>Copy link</button>
          </div>
        )}
        {codePending && (
          <div className="bg-white p-3 rounded border">
            <p className="text-sm">Check code for the display that showed {codePending.code}</p>
            <p className="text-3xl font-mono tracking-widest">{codePending.check}</p>
            <button className="mr-2 px-3 py-1 bg-green-700 text-white rounded" onClick={() => confirm(codePending).catch((e) => setError(e.message || 'Could not confirm'))}>Confirm</button>
            <button className="px-3 py-1 border rounded" onClick={() => api.rejectTimerDisplay(codePending.id).then(() => setCodePending(null))}>Reject</button>
          </div>
        )}
        {qrPending && (
          <div className="bg-white p-3 rounded border">
            <p className="text-sm">Check code for the display that scanned the QR</p>
            <p className="text-3xl font-mono tracking-widest">{qrPending.check}</p>
            <button className="mr-2 px-3 py-1 bg-green-700 text-white rounded" onClick={() => confirm(qrPending).catch((e) => setError(e.message || 'Could not confirm'))}>Confirm</button>
            <button className="px-3 py-1 border rounded" onClick={() => api.rejectTimerDisplay(qrPending.id).then(() => { setQrPending(null); setQrDisplayId(null); setQrUrl(null); setQrImage(null) })}>Reject</button>
          </div>
        )}
        <label className="block text-sm text-gray-800">Time zone used by every display
          <input className="mt-1 w-full border border-gray-300 rounded px-3 py-2 bg-white" value={zone} onChange={(e) => setZone(e.target.value)} />
        </label>
        <button className="text-sm text-sky-800 underline" onClick={() => saveZone().catch((e) => setError(e.message || 'Could not save the time zone'))}>Save time zone</button>
        <ul className="space-y-2">
          {rows.filter((row) => row.confirmedAt).map((row) => (
            <li key={row.id} className="bg-white border border-gray-200 rounded px-3 py-3 text-sm">
              <div className="flex gap-2 items-center">
                <input
                  className="flex-1 border border-gray-300 rounded px-2 py-1"
                  aria-label="Display name"
                  value={labels[row.id] ?? row.name}
                  onChange={(e) => setLabels((current) => ({ ...current, [row.id]: e.target.value }))}
                  onBlur={() => rename(row.id).catch((e) => setError(e.message || 'Could not rename the display'))}
                />
                <button className="text-red-700" onClick={() => api.revokeTimerDisplay(row.id).then(reload)}>Revoke</button>
              </div>
              <p className="text-xs text-gray-500 mt-1">Last seen {row.lastSeenAt ? new Date(row.lastSeenAt).toLocaleString() : 'never'}</p>
              {mismatch.includes(row.id) && <p className="text-xs text-red-700 mt-1">The stored key no longer matches the key you approved. This display will not receive new schedules.</p>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
