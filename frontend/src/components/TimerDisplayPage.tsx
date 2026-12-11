import { useCallback, useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import './TimerDisplayNote.css'
import {
  bannerState,
  bootFromCache,
  checkCode,
  correctedNow,
  decryptFromDisplay,
  displayView,
  generateDisplayKeyPair,
  signedMessage,
  verifySnapshot,
  type TimerProjection,
} from '../utils/timerDisplayProtocol'
import { loadDisplayKey, loadPrefs, saveAcceptedSnapshot, saveDisplayKey, savePrefs, type DisplayPrefs } from '../utils/timerDisplayStore'

type Phase = 'boot' | 'code' | 'confirm' | 'timer' | 'ended' | 'premium'

export function TimerDisplayPage() {
  const [phase, setPhase] = useState<Phase>('boot')
  const [code, setCode] = useState('')
  const [check, setCheck] = useState('')
  const [message, setMessage] = useState('')
  const [prefs, setPrefs] = useState<DisplayPrefs>(loadPrefs)
  const [panel, setPanel] = useState(false)
  const [inverted, setInverted] = useState(false)
  const [notePreview, setNotePreview] = useState<{ title: string; note: string | null } | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  const [projection, setProjection] = useState<TimerProjection | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [pollOk, setPollOk] = useState(true)
  const [scheduleCurrent, setScheduleCurrent] = useState(false)
  const [untrusted, setUntrusted] = useState(false)
  const [clockChecked, setClockChecked] = useState(false)
  const [skew, setSkew] = useState<number | null>(null)
  const [audioRunning, setAudioRunning] = useState(false)
  const [httpsNeeded, setHttpsNeeded] = useState(false)
  const audioRef = useRef<AudioContext | null>(null)
  const keyRef = useRef<CryptoKey | null>(null)
  const etagRef = useRef('')
  const publisherRef = useRef<string>('')
  const sequenceRef = useRef(0)
  const notifiedRef = useRef<string>('')
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

  const view = projection
    ? displayView({ projection, now, scheduleCurrent, upcomingCount: prefs.upcomingCount })
    : bootFromCache({ projection: null, deviceNowMs: now.getTime(), fetchFailed: !pollOk })
  const dark = prefs.appearance === 'dark' || (prefs.appearance === 'system' && systemDark)

  const banners = bannerState({
    pollOk,
    scheduleCurrent,
    windowEnded: view.windowEnded,
    untrusted,
    clockChecked,
    skewMinutes: skew,
    soundWanted: prefs.sound,
    audioRunning,
  })

  const playBeeps = useCallback(async (volume: number) => {
    const ctx = audioRef.current
    if (!ctx) return false
    if (ctx.state !== 'running') {
      try { await ctx.resume() } catch { return false }
    }
    if (ctx.state !== 'running') return false
    setAudioRunning(true)
    const beep = (delay: number) => {
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      oscillator.connect(gain)
      gain.connect(ctx.destination)
      oscillator.frequency.value = 800
      oscillator.type = 'sine'
      const start = ctx.currentTime + delay
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(volume, start + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.01, start + 0.2)
      oscillator.start(start)
      oscillator.stop(start + 0.2)
    }
    beep(0); beep(0.25); beep(0.5)
    return true
  }, [])

  const enableSound = useCallback(async () => {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    if (!audioRef.current) audioRef.current = new Ctx()
    const ok = await playBeeps(0.0001)
    setAudioRunning(ok && audioRef.current?.state === 'running')
  }, [playBeeps])

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
      return
    }
    void document.documentElement.requestFullscreen?.()
  }

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => setSystemDark(media.matches)
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])

  const flash = useCallback(() => {
    let step = 0
    const tick = () => {
      if (step >= 6) {
        setInverted(false)
        return
      }
      setInverted(step % 2 === 0)
      step += 1
      window.setTimeout(tick, 140)
    }
    tick()
  }, [])

  useEffect(() => {
    let stop = false
    ;(async () => {
      if (window.location.hash) {
        const secret = window.location.hash.startsWith('#p.') ? window.location.hash.slice(3) : ''
        history.replaceState(null, '', '/timer-display')
        if (secret) {
          const pair = await generateDisplayKeyPair()
          keyRef.current = pair.privateKey
          const res = await fetch('/api/timer-display/redeem', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pairingSecret: secret, publicKey: pair.publicKey }),
          })
          if (!res.ok) {
            setMessage('This pairing link has already been used or has expired.')
            setPhase('ended')
            return
          }
          setPhase('confirm')
          return
        }
      }
      const stored = await loadDisplayKey()
      if (stored) {
        keyRef.current = stored.privateKey
        publisherRef.current = stored.publisherPublicKey
        const cached = await import('../utils/timerDisplayStore').then((m) => m.loadAcceptedSnapshot())
        if (cached) {
          setProjection(cached.projection)
          sequenceRef.current = cached.sequence
          setPhase('timer')
        }
      }
      if (stop) return
      if (!stored && phase === 'boot') {
        if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
          setHttpsNeeded(true)
        }
        const pair = await generateDisplayKeyPair()
        keyRef.current = pair.privateKey
        const res = await fetch('/api/timer-display/pairing-codes', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ publicKey: pair.publicKey }),
        })
        if (!res.ok) {
          setMessage('Could not start pairing.')
          setPhase('ended')
          return
        }
        const body = await res.json()
        setCode(body.code)
        setPhase('code')
      }
    })().catch(() => {
      setMessage('This display could not start.')
      setPhase('ended')
    })
    return () => { stop = true }
  }, [])

  const acceptPayload = useCallback(async (body: Record<string, unknown>, headerDate: string | null) => {
    const corrected = correctedNow(Date.now(), headerDate)
    setNow(corrected.now)
    setClockChecked(corrected.checked)
    setSkew(corrected.skewMinutes)
    setPollOk(true)
    if (body.status === 'pending') {
      setScheduleCurrent(false)
      const publisher = String(body.publisherPublicKey || '')
      const displayKey = String(body.displayPublicKey || '')
      if (publisher && displayKey) setCheck(await checkCode(displayKey, publisher))
      if (publisher) publisherRef.current = publisher
      if (publisher && keyRef.current) await saveDisplayKey(keyRef.current, publisher)
      setPhase(publisher ? 'confirm' : 'code')
      return
    }
    if (!body.encryptedSnapshot || !body.signature) {
      setScheduleCurrent(body.scheduleCurrent === true)
      setPhase('timer')
      return
    }
    const sequence = Number(body.sequence || 0)
    if (sequence < sequenceRef.current) {
      setPhase('timer')
      return
    }
    setScheduleCurrent(body.scheduleCurrent === true)
    if (sequence === sequenceRef.current) {
      setUntrusted(false)
      setPhase('timer')
      return
    }
    const message = signedMessage({
      sequence,
      validThrough: String(body.validThrough || ''),
      timeZone: String(body.timeZone || ''),
      approvalsTipHash: String(body.approvalsTipHash || ''),
      ciphertext: String(body.encryptedSnapshot),
    })
    const ok = publisherRef.current
      ? await verifySnapshot(publisherRef.current, message, String(body.signature))
      : false
    if (!ok || !keyRef.current) {
      setUntrusted(true)
      setPhase('timer')
      return
    }
    setUntrusted(false)
    const plain = await decryptFromDisplay(keyRef.current, String(body.encryptedSnapshot))
    const projection = JSON.parse(plain) as TimerProjection
    sequenceRef.current = sequence
    setProjection(projection)
    await saveAcceptedSnapshot({
      projection,
      sequence,
      signature: String(body.signature),
      ciphertext: String(body.encryptedSnapshot),
    })
    if (publisherRef.current) await saveDisplayKey(keyRef.current, publisherRef.current)
    setPhase('timer')
  }, [])

  useEffect(() => {
    if (phase === 'boot' || phase === 'ended' || phase === 'premium') return
    let timer = 0
    let stopped = false
    const poll = async () => {
      try {
        const res = await fetch('/api/timer-display/snapshot', {
          credentials: 'include',
          headers: etagRef.current ? { 'If-None-Match': etagRef.current } : {},
        })
        const etag = res.headers.get('ETag')
        if (etag) etagRef.current = etag
        if (res.status === 429) {
          setPollOk(true)
          return
        }
        if (res.status === 401) {
          setPollOk(true)
          setMessage('Access to this display has ended.')
          setProjection(null)
          setPhase('ended')
          return
        }
        if (res.status === 403) {
          setPollOk(true)
          setMessage('Premium has ended. This display will resume if the subscription returns.')
          setPhase('premium')
          return
        }
        if (res.status === 304) {
          const corrected = correctedNow(Date.now(), res.headers.get('Date'))
          setNow(corrected.now)
          setClockChecked(corrected.checked)
          setSkew(corrected.skewMinutes)
          setPollOk(true)
          return
        }
        if (!res.ok) throw new Error('poll failed')
        await acceptPayload(await res.json(), res.headers.get('Date'))
      } catch {
        setPollOk(false)
        setClockChecked(false)
        if (projection) setPhase('timer')
      } finally {
        if (!stopped) timer = window.setTimeout(poll, 2000)
      }
    }
    poll()
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [phase, acceptPayload])

  useEffect(() => {
    if (!view.title || view.empty) return
    const key = `${view.title}:${utcMinute(now)}`
    if (view.remaining === '0:00' && notifiedRef.current !== key) {
      notifiedRef.current = key
      if (prefsRef.current.sound) void playBeeps(prefsRef.current.volume)
      if (prefsRef.current.visual) flash()
    }
  }, [view.title, view.remaining, view.empty, now, playBeeps, flash])

  useEffect(() => {
    if (!prefs.wake || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    const acquire = () => {
      navigator.wakeLock?.request('screen').then((l) => { lock = l }).catch(() => {})
    }
    acquire()
    const onVis = () => { if (document.visibilityState === 'visible') acquire() }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); lock?.release() }
  }, [prefs.wake])

  const updatePrefs = (next: DisplayPrefs) => {
    setPrefs(next)
    savePrefs(next)
  }

  return (
    <div
      className={`${dark ? 'theme-dark' : 'theme-light'} min-h-screen bg-[var(--color-background)] text-[var(--color-text)] flex flex-col`}
      style={inverted ? { filter: 'invert(1)' } : undefined}
      onClick={() => { if (prefs.sound) void enableSound() }}
    >
      {httpsNeeded && <p className="bg-amber-700 text-white text-center p-2">Open this page over HTTPS so the display session can be stored.</p>}
      {banners.connectivity && <p className="bg-amber-800 text-white text-center p-3">Can't reach Tigement. The schedule on screen may be outdated.</p>}
      {banners.freshness && phase === 'timer' && (
        <p className="bg-sky-800 text-white text-center p-3">Connected. The latest schedule has not been published yet.</p>
      )}
      {banners.untrusted && <p className="bg-red-800 text-white text-center p-3">An update was ignored because it was not signed by an authorized publisher.</p>}
      {banners.clockSkew && <p className="bg-slate-700 text-white text-center p-2">{banners.clockSkew}</p>}
      {banners.clockUnchecked && phase === 'timer' && <p className="bg-slate-700 text-white text-center p-2">The device clock has not been checked.</p>}
      {banners.soundBlocked && (
        <button className="bg-amber-500 text-black text-center p-4 text-xl" onClick={(e) => { e.stopPropagation(); void enableSound() }}>
          Sound is blocked by the browser. Tap here to enable it.
        </button>
      )}
      <main className="flex-1 flex flex-col items-center justify-center gap-8 p-8 text-center">
        {phase === 'code' && (
          <>
            <h1 className="text-3xl">Pair this display</h1>
            <p className="text-7xl tracking-widest font-mono">{code}</p>
            <p>Enter this code in Tigement on a signed-in device. No camera or link is required.</p>
          </>
        )}
        {phase === 'confirm' && (
          <>
            <h1 className="text-3xl">Confirm this display</h1>
            <p className="text-6xl tracking-widest font-mono">{check || '…'}</p>
            <p>Compare this code with the code in your Tigement account, then confirm there.</p>
          </>
        )}
        {(phase === 'timer' || phase === 'boot') && (
          <>
            {view.windowEnded && (
              <p className="text-2xl max-w-3xl">This display's saved schedule has ended. It will resume when one of your signed-in devices or the API planner is online.</p>
            )}
            <p className="text-4xl font-mono tabular-nums text-[var(--color-text-secondary)]">{view.clock}</p>
            <div>
              {view.start && <p className="text-2xl font-mono tabular-nums text-[var(--color-text-secondary)]">{view.start}</p>}
              {view.empty ? (
                <h1 className="text-5xl md:text-7xl font-semibold mt-2">{view.title}</h1>
              ) : (
                <button type="button" className="text-5xl md:text-7xl font-semibold mt-2 cursor-pointer" onClick={(e) => { e.stopPropagation(); setNotePreview({ title: view.title, note: view.note }) }}>{view.title}</button>
              )}
            </div>
            {view.remaining && (
              <p className="text-7xl md:text-8xl font-mono tabular-nums">{view.remaining}</p>
            )}
            {view.upcoming.length > 0 && (
              <ul className="w-full max-w-3xl text-left space-y-3">
                {view.upcoming.map((item) => (
                  <li key={`${item.start}:${item.title}`} className="flex gap-6 items-baseline border-t border-[var(--color-border)] pt-3">
                    <span className="font-mono tabular-nums text-2xl text-[var(--color-text-secondary)] w-24 shrink-0">{item.start}</span>
                    <button type="button" className="text-2xl text-left cursor-pointer" onClick={(e) => { e.stopPropagation(); setNotePreview({ title: item.title, note: item.note }) }}>{item.title}</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {(phase === 'ended' || phase === 'premium') && <h1 className="text-4xl">{message}</h1>}
      </main>
      {notePreview && (
        <NotePreview title={notePreview.title} note={notePreview.note} onClose={() => setNotePreview(null)} />
      )}
      <div className="absolute top-4 right-4 flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
        {fullscreen && (
          <button type="button" className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm" onClick={toggleFullscreen}>Exit</button>
        )}
        <button type="button" className="text-sm text-[var(--color-text-secondary)]" onClick={() => setPanel((v) => !v)}>Settings</button>
      </div>
      {panel && (
        <div className="absolute top-14 right-4 bg-[var(--color-surface)] text-[var(--color-text)] border border-[var(--color-border)] p-4 rounded w-80 text-left space-y-3 shadow-[var(--shadow-md)]" onClick={(e) => e.stopPropagation()}>
          <label className="block text-sm">Appearance
            <select className="mt-1 w-full border border-[var(--color-border)] bg-[var(--color-background)] rounded px-2 py-1" value={prefs.appearance} onChange={(e) => updatePrefs({ ...prefs, appearance: e.target.value as DisplayPrefs['appearance'] })}>
              <option value="system">Match this device</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="block text-sm">Upcoming tasks
            <input className="mt-1 w-full border border-[var(--color-border)] bg-[var(--color-background)] rounded px-2 py-1" type="number" min={0} max={8} value={prefs.upcomingCount} onChange={(e) => updatePrefs({ ...prefs, upcomingCount: Math.max(0, Math.min(8, Number(e.target.value) || 0)) })} />
          </label>
          <label className="flex justify-between text-sm">Sound <input type="checkbox" checked={prefs.sound} onChange={(e) => updatePrefs({ ...prefs, sound: e.target.checked })} /></label>
          <label className="flex justify-between text-sm">Visual flash <input type="checkbox" checked={prefs.visual} onChange={(e) => updatePrefs({ ...prefs, visual: e.target.checked })} /></label>
          <label className="block text-sm">Volume
            <input type="range" min={0} max={1} step={0.05} value={prefs.volume} onChange={(e) => updatePrefs({ ...prefs, volume: Number(e.target.value) })} />
          </label>
          <div className="flex gap-4 text-sm">
            <button className="underline" onClick={async () => { const ok = await playBeeps(prefs.volume); if (!ok) setAudioRunning(false) }}>Test sound</button>
            <button className="underline" onClick={flash}>Test flash</button>
          </div>
          <label className="flex justify-between text-sm">Keep screen on <input type="checkbox" checked={prefs.wake} onChange={(e) => updatePrefs({ ...prefs, wake: e.target.checked })} /></label>
          <button type="button" className="underline text-sm" onClick={toggleFullscreen}>{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
        </div>
      )}
    </div>
  )
}

export function NotePreview({ title, note, onClose }: { title: string; note: string | null; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-6" onClick={(e) => { e.stopPropagation(); onClose() }}>
      <div role="dialog" aria-label={title} className="w-full max-w-3xl max-h-[80vh] overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-left shadow-[var(--shadow-md)]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-2xl font-semibold">{title}</h2>
          <button type="button" className="text-sm text-[var(--color-text-secondary)]" onClick={onClose}>Close</button>
        </div>
        {note ? (
          <div className="timer-note text-lg">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children }) => (
                  <a href={href} target="_blank" rel="noreferrer">{children}</a>
                ),
              }}
            >
              {note}
            </ReactMarkdown>
          </div>
        ) : (
          <p className="text-[var(--color-text-secondary)]">This task has no note.</p>
        )}
      </div>
    </div>
  )
}

function utcMinute(date: Date): string {
  return date.toISOString().slice(0, 16)
}
