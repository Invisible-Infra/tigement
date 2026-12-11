/**
 * Timer display authorization, freshness, and isolation.
 * Requires DATABASE_URL and the project Postgres. A missing database fails the test.
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { test } from 'node:test'
import express from 'express'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { query } from '../db'
import timerDisplays from './timerDisplays'
import timerDisplayDevice from './timerDisplayDevice'
import workspaceRoutes from './workspace'

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required; timer display tests do not skip a missing database')
}
if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'timer-display-test-secret'
if (!process.env.JWT_REFRESH_SECRET) process.env.JWT_REFRESH_SECRET = 'timer-display-test-refresh'

const MAC = 'ab'.repeat(32)
const blob = 'x'.repeat(120)

test('timer display access, freshness, and device cap', async () => {
  const sql = fs.readFileSync(path.join(__dirname, '../db/migrations/049_timer_displays.sql'), 'utf8')
  await query(sql)

  const stamp = crypto.randomBytes(6).toString('hex')
  const email = `timer-display-${stamp}@example.test`
  const otherEmail = `timer-display-other-${stamp}@example.test`
  const freeEmail = `timer-display-free-${stamp}@example.test`
  const created = await query(
    `INSERT INTO users (email, password_hash) VALUES ($1, 'x'), ($2, 'x'), ($3, 'x') RETURNING id, email`,
    [email, otherEmail, freeEmail]
  )
  const userId = created.rows.find((row: { email: string }) => row.email === email).id as number
  const otherId = created.rows.find((row: { email: string }) => row.email === otherEmail).id as number
  const freeId = created.rows.find((row: { email: string }) => row.email === freeEmail).id as number
  await query(
    `INSERT INTO subscriptions (user_id, plan, status) VALUES ($1, 'premium', 'active'), ($2, 'premium', 'active'), ($3, 'free', 'active')`,
    [userId, otherId, freeId]
  )
  await query(
    `INSERT INTO workspaces (user_id, encrypted_data, version) VALUES ($1, $2, 1)`,
    [userId, blob]
  )

  const app = express()
  app.use(express.json())
  app.use('/api/timer-displays', timerDisplays)
  app.use('/api/timer-display', timerDisplayDevice)
  app.use('/api/workspace', workspaceRoutes)
  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test port')
  const base = `http://127.0.0.1:${address.port}`
  const tokenFor = (id: number, email: string) => jwt.sign({ id, email }, process.env.JWT_SECRET!, { expiresIn: '1h' })
  const auth = (id: number, email: string) => ({ Authorization: `Bearer ${tokenFor(id, email)}`, 'Content-Type': 'application/json' })

  const call = async (method: string, url: string, headers: Record<string, string> = {}, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, text, headers: res.headers, json: text ? JSON.parse(text) : null }
  }

  try {
    const secret = crypto.randomBytes(32).toString('base64url')
    const pairingTokenHash = crypto.createHash('sha256').update(secret).digest('hex')
    const createdDisplay = await call('POST', '/api/timer-displays', auth(userId, email), { name: 'Wall', pairingTokenHash })
    assert.equal(createdDisplay.status, 201)
    const again = await call('POST', '/api/timer-display/redeem', { 'Content-Type': 'application/json' }, { pairingSecret: secret, publicKey: 'display-key' })
    assert.equal(again.status, 200)
    const cookie = again.headers.getSetCookie().find((line) => line.startsWith('td_session='))!.split(';')[0]
    assert.match(again.headers.getSetCookie().join(';'), /HttpOnly/)
    assert.match(again.headers.getSetCookie().join(';'), /Path=\/api\/timer-display/)
    const reused = await call('POST', '/api/timer-display/redeem', { 'Content-Type': 'application/json' }, { pairingSecret: secret, publicKey: 'other-key' })
    assert.equal(reused.status, 410)

    const freeCreate = await call('POST', '/api/timer-displays', auth(freeId, freeEmail), { name: 'Nope', pairingTokenHash: crypto.createHash('sha256').update('nope').digest('hex') })
    assert.equal(freeCreate.status, 403)

    const otherConfirm = await call('POST', `/api/timer-displays/${createdDisplay.json.id}/confirm`, auth(otherId, otherEmail))
    assert.notEqual(otherConfirm.status, 200)

    const approvals = await call('PUT', '/api/timer-displays/approvals', auth(userId, email), {
      encryptedData: 'cipher-approvals-' + stamp,
      expectedCiphertextHash: null,
      publisherPublicKey: 'publisher-key',
    })
    assert.equal(approvals.status, 200)
    const rolled = await call('PUT', '/api/timer-displays/approvals', auth(userId, email), {
      encryptedData: 'replaced-approvals',
      expectedCiphertextHash: crypto.createHash('sha256').update('not-the-hash').digest('hex'),
      publisherPublicKey: 'publisher-key',
    })
    assert.equal(rolled.status, 409)
    const listed = await call('GET', '/api/timer-displays', auth(userId, email))
    assert.equal(listed.json.approvals.encryptedData, 'cipher-approvals-' + stamp)
    assert.equal(listed.json.approvals.encryptedData.includes('task title'), false)

    const confirmed = await call('POST', `/api/timer-displays/${createdDisplay.json.id}/confirm`, auth(userId, email))
    assert.equal(confirmed.status, 200)

    const snapshot = {
      id: createdDisplay.json.id,
      expectedSequence: 0,
      sequence: 1,
      encryptedSnapshot: 'ciphertext-not-a-title',
      signature: 'sig',
      validThrough: '2026-12-12',
      projectionMac: MAC,
      workspaceVersion: 1,
      timeZone: 'Europe/Prague',
      approvalsTipHash: 'cd'.repeat(32),
    }
    const published = await call('PUT', '/api/timer-displays/snapshots', auth(userId, email), { displays: [snapshot] })
    assert.equal(published.status, 200)
    const attested = await call('POST', '/api/timer-displays/attest', auth(userId, email), { workspaceVersion: 1, projectionMac: MAC })
    assert.equal(attested.status, 200)

    const poll = await call('GET', '/api/timer-display/snapshot', { Cookie: cookie })
    assert.equal(poll.status, 200)
    assert.equal(poll.json.scheduleCurrent, true)
    assert.equal(poll.headers.get('cache-control'), 'private, no-store')
    assert.equal(poll.headers.get('vary'), 'Cookie')
    assert.equal(JSON.stringify(poll.json).includes('notebook'), false)
    const etag = poll.headers.get('etag')
    const cached = await fetch(base + '/api/timer-display/snapshot', { headers: { Cookie: cookie, 'If-None-Match': etag! } })
    assert.equal(cached.status, 304)
    assert.equal(cached.headers.get('cache-control'), 'private, no-store')
    assert.equal(await cached.text(), '')

    const stranger = await call('PUT', '/api/timer-displays/snapshots', auth(otherId, otherEmail), { displays: [{ ...snapshot, expectedSequence: 1, sequence: 2 }] })
    assert.notEqual(stranger.status, 200)
    const still = await call('GET', '/api/timer-display/snapshot', { Cookie: cookie, 'If-None-Match': etag! })
    assert.equal(still.status, 304)

    const conflict = await call('PUT', '/api/timer-displays/snapshots', auth(userId, email), {
      displays: [{ ...snapshot, expectedSequence: 0, sequence: 1, projectionMac: 'ef'.repeat(32) }],
    })
    assert.equal(conflict.status, 409)
    const unchanged = await call('GET', '/api/timer-display/snapshot', { Cookie: cookie })
    assert.equal(unchanged.json.encryptedSnapshot, 'ciphertext-not-a-title')
    assert.equal(unchanged.json.sequence, 1)

    const saved = await call('POST', '/api/workspace', auth(userId, email), { encryptedData: blob, version: 2 })
    assert.equal(saved.status, 200)
    const stale = await call('GET', '/api/timer-display/snapshot', { Cookie: cookie })
    assert.equal(stale.json.scheduleCurrent, false)
    assert.equal(stale.json.encryptedSnapshot, 'ciphertext-not-a-title')
    const repaired = await call('POST', '/api/timer-displays/attest', auth(userId, email), { workspaceVersion: 2, projectionMac: MAC })
    assert.equal(repaired.status, 200)
    const currentAgain = await call('GET', '/api/timer-display/snapshot', { Cookie: cookie })
    assert.equal(currentAgain.json.scheduleCurrent, true)

    const workspaceWithCookie = await call('GET', '/api/workspace', { Cookie: cookie })
    assert.equal(workspaceWithCookie.status, 401)
    assert.equal(workspaceWithCookie.text.includes('ciphertext-not-a-title'), false)

    const prefix = 'Tok' + stamp
    const tokenHash = await bcrypt.hash(prefix, 4)
    const lookup = crypto.createHash('sha256').update(prefix).digest('hex')
    await query(
      `INSERT INTO api_tokens (user_id, name, token_hash, scopes, token_lookup_hash) VALUES ($1, 'read', $2, $3, $4)`,
      [userId, tokenHash, ['workspace:read'], lookup]
    )
    const apiToken = `tig.${prefix}.not-a-key`
    const denied = await call('GET', '/api/timer-displays', { Authorization: `Bearer ${apiToken}` })
    assert.equal(denied.status, 403)

    await query(`UPDATE subscriptions SET status = 'expired', expires_at = NOW() - INTERVAL '30 days' WHERE user_id = $1`, [userId])
    const ended = await fetch(base + '/api/timer-display/snapshot', { headers: { Cookie: cookie, 'If-None-Match': currentAgain.headers.get('etag')! } })
    const endedBody = await ended.text()
    assert.equal(ended.status, 403)
    assert.equal(ended.headers.get('cache-control'), 'private, no-store')
    assert.equal(endedBody.includes('ciphertext'), false)
    await query(`UPDATE subscriptions SET status = 'active', expires_at = NULL WHERE user_id = $1`, [userId])

    const revoked = await call('DELETE', `/api/timer-displays/${createdDisplay.json.id}`, auth(userId, email))
    assert.equal(revoked.status, 200)
    const afterRevoke = await fetch(base + '/api/timer-display/snapshot', { headers: { Cookie: cookie, 'If-None-Match': '"1.1"' } })
    const revokeBody = await afterRevoke.text()
    assert.equal(afterRevoke.status, 401)
    assert.equal(revokeBody.includes('ciphertext'), false)

    for (let i = 0; i < 9; i++) {
      await query(
        `INSERT INTO timer_displays (user_id, name, public_key, confirmed_at, redeemed_at, session_token_hash)
         VALUES ($1, $2, 'k', NOW(), NOW(), $3)`,
        [userId, 'filled-' + i, crypto.randomBytes(16).toString('hex')]
      )
    }
    const extraA = await query(
      `INSERT INTO timer_displays (user_id, name, public_key, redeemed_at, pairing_expires_at, session_token_hash)
       VALUES ($1, 'a', 'k', NOW(), NOW() + INTERVAL '10 minutes', $2) RETURNING id`,
      [userId, crypto.randomBytes(16).toString('hex')]
    )
    const extraB = await query(
      `INSERT INTO timer_displays (user_id, name, public_key, redeemed_at, pairing_expires_at, session_token_hash)
       VALUES ($1, 'b', 'k', NOW(), NOW() + INTERVAL '10 minutes', $2) RETURNING id`,
      [userId, crypto.randomBytes(16).toString('hex')]
    )
    const both = await Promise.all([
      call('POST', `/api/timer-displays/${extraA.rows[0].id}/confirm`, auth(userId, email)),
      call('POST', `/api/timer-displays/${extraB.rows[0].id}/confirm`, auth(userId, email)),
    ])
    const statuses = both.map((item) => item.status).sort()
    assert.deepEqual(statuses, [200, 409])

    const expired = await query(
      `INSERT INTO timer_displays (user_id, name, pairing_expires_at) VALUES ($1, 'old', NOW() - INTERVAL '1 minute') RETURNING id`,
      [userId]
    )
    await call('GET', '/api/timer-displays', auth(userId, email))
    const gone = await query('SELECT id FROM timer_displays WHERE id = $1', [expired.rows[0].id])
    assert.equal(gone.rows.length, 0)
  } finally {
    await query('DELETE FROM users WHERE id = ANY($1::int[])', [[userId, otherId, freeId]])
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()))
  }
})
