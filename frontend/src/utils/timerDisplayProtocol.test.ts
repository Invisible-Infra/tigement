import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  acceptApproval,
  bannerState,
  bootFromCache,
  buildProjection,
  checkCode,
  displayView,
  encryptForDisplay,
  generateDisplayKeyPair,
  generateMacKey,
  generateSigningKeyPair,
  projectionMac,
  signSnapshot,
  signedMessage,
  verifySnapshot,
  decryptFromDisplay,
  type ApprovalRecord,
} from './timerDisplayProtocol.ts'

const notebook = { id: 'n', type: 'notebook', title: 'Private notes' }
const today = {
  id: 'd1',
  type: 'day',
  date: '2026-12-11',
  startTime: '09:00',
  tasks: [{ id: 't', title: 'Focus', duration: 25, notebook: '**Bold** note', notes: 'secret note', deadline: '2026-12-20' }],
}
const undated = {
  id: 'u',
  type: 'day',
  startTime: '18:00',
  tasks: [{ id: 'u1', title: 'Evening', duration: 20 }],
}

test('projection keeps only the timer fields for today, tomorrow, and undated days', () => {
  const now = new Date('2026-12-11T12:00:00.000Z')
  const projection = buildProjection([today, undated, notebook, { ...today, id: 'old', date: '2026-12-01' }], now, 'Europe/Prague')
  assert.equal(projection.validThrough, '2026-12-12')
  assert.equal(projection.days.length, 2)
  assert.equal(projection.days[0].tasks[0].notebook, '**Bold** note')
  assert.equal(JSON.stringify(projection).includes('secret note'), false)
  assert.equal(JSON.stringify(projection).includes('Private notes'), false)
  assert.equal(JSON.stringify(projection).includes('deadline'), false)
})

test('an ended window hides undated tasks', () => {
  const projection = buildProjection([today, undated], new Date('2026-12-11T12:00:00.000Z'), 'Europe/Prague')
  const view = displayView({
    projection,
    now: new Date('2026-12-13T00:00:00.000Z'),
    scheduleCurrent: true,
  })
  assert.equal(view.windowEnded, true)
  assert.equal(view.title, 'Schedule window ended')
  assert.equal(view.title.includes('Evening'), false)
})

test('approval versions extend the pinned hash and reject a rollback', async () => {
  const signing = await generateSigningKeyPair()
  const first: ApprovalRecord = {
    counter: 0,
    prevHash: '',
    publisherPublicKey: signing.publicKey,
    publisherPrivateKey: signing.privateKey,
    projectionMacKey: await generateMacKey(),
    timeZone: 'Europe/Prague',
    devices: [],
  }
  const pin = await acceptApproval(first, null)
  assert.ok(pin)
  const same = await acceptApproval(first, pin)
  assert.deepEqual(same, pin)
  const next: ApprovalRecord = { ...first, counter: 1, prevHash: pin!.hash, timeZone: 'Europe/Prague' }
  const advanced = await acceptApproval(next, pin)
  assert.equal(advanced?.counter, 1)
  const rolled = await acceptApproval({ ...first, counter: 0, prevHash: '' }, advanced)
  assert.equal(rolled, null)
})

test('snapshots verify before decrypt and a MAC does not reveal the title', async () => {
  const signing = await generateSigningKeyPair()
  const display = await generateDisplayKeyPair()
  const macKey = await generateMacKey()
  const projection = buildProjection([today], new Date('2026-12-11T12:00:00.000Z'), 'Europe/Prague')
  const mac = await projectionMac(macKey, projection)
  assert.equal(mac.includes('Focus'), false)
  const ciphertext = await encryptForDisplay(display.publicKey, JSON.stringify(projection))
  const message = signedMessage({
    sequence: 1,
    validThrough: projection.validThrough,
    timeZone: projection.timeZone,
    approvalsTipHash: 'aa'.repeat(32),
    ciphertext,
  })
  const signature = await signSnapshot(signing.privateKey, message)
  assert.equal(await verifySnapshot(signing.publicKey, message, signature), true)
  assert.equal(await verifySnapshot(signing.publicKey, message + 'x', signature), false)
  const plain = await decryptFromDisplay(display.privateKey, ciphertext)
  assert.equal(JSON.parse(plain).days[0].tasks[0].title, 'Focus')
  const code = await checkCode(display.publicKey, signing.publicKey)
  assert.equal(code.length, 6)
})

test('banners separate connectivity from freshness and a cached boot still shows the task', () => {
  const offline = bannerState({
    pollOk: false,
    scheduleCurrent: false,
    windowEnded: false,
    untrusted: false,
    clockChecked: false,
    skewMinutes: null,
    soundWanted: true,
    audioRunning: false,
  })
  assert.equal(offline.connectivity, true)
  assert.equal(offline.freshness, false)
  assert.equal(offline.soundBlocked, true)
  const pending = bannerState({
    pollOk: true,
    scheduleCurrent: false,
    windowEnded: false,
    untrusted: false,
    clockChecked: true,
    skewMinutes: 0,
    soundWanted: false,
    audioRunning: false,
  })
  assert.equal(pending.connectivity, false)
  assert.equal(pending.freshness, true)
  assert.equal(pending.soundBlocked, false)
  const projection = buildProjection([today], new Date('2026-12-11T12:00:00.000Z'), 'Europe/Prague')
  const booted = bootFromCache({
    projection,
    deviceNowMs: Date.parse('2026-12-11T08:10:00.000Z'),
    fetchFailed: true,
  })
  assert.equal(booted.title, 'Focus')
  assert.equal(booted.connectivity, true)
})
