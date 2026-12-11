/** Device-local storage for the timer display. Secrets are not placed in localStorage. */

import {
  decryptFromDisplay,
  type TimerProjection,
} from './timerDisplayProtocol'

const DB = 'tigement-timer-display'
const STORE = 'kv'
const PREFS_KEY = 'tigement_timer_display_prefs'

export interface DisplayPrefs {
  sound: boolean
  visual: boolean
  volume: number
  wake: boolean
  upcomingCount: number
  appearance: 'system' | 'light' | 'dark'
}

export const defaultPrefs: DisplayPrefs = {
  sound: true,
  visual: true,
  volume: 0.3,
  wake: true,
  upcomingCount: 2,
  appearance: 'system',
}

export function loadPrefs(): DisplayPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return defaultPrefs
    return { ...defaultPrefs, ...JSON.parse(raw) }
  } catch {
    return defaultPrefs
  }
}

export function savePrefs(prefs: DisplayPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(key)
    req.onsuccess = () => resolve((req.result as T) ?? null)
    req.onerror = () => reject(req.error)
  })
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function saveDisplayKey(privateKey: CryptoKey, publisherPublicKey: string) {
  await idbSet('privateKey', privateKey)
  await idbSet('publisherPublicKey', publisherPublicKey)
}

export async function loadDisplayKey(): Promise<{ privateKey: CryptoKey; publisherPublicKey: string } | null> {
  const privateKey = await idbGet<CryptoKey>('privateKey')
  const publisherPublicKey = await idbGet<string>('publisherPublicKey')
  if (!privateKey || !publisherPublicKey) return null
  return { privateKey, publisherPublicKey }
}

export async function saveAcceptedSnapshot(record: {
  projection: TimerProjection
  sequence: number
  signature: string
  ciphertext: string
}) {
  await idbSet('accepted', record)
}

export async function loadAcceptedSnapshot(): Promise<{
  projection: TimerProjection
  sequence: number
  signature: string
  ciphertext: string
} | null> {
  return idbGet('accepted')
}

export async function readCachedProjection(privateKey: CryptoKey | null): Promise<TimerProjection | null> {
  const cached = await loadAcceptedSnapshot()
  if (!cached || !privateKey) return cached?.projection ?? null
  try {
    const plain = await decryptFromDisplay(privateKey, cached.ciphertext)
    return JSON.parse(plain) as TimerProjection
  } catch {
    return cached.projection
  }
}
