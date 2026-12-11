/**
 * Device-facing timer display routes. Authenticated by the display session cookie only.
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../db';
import {
  allowPoll,
  noteFailure,
  formatDay,
  privateNoStore,
  randomSecret,
  randomShortCode,
  readCookie,
  setSessionCookie,
  sha256hex,
  touchLastSeen,
  userHasActivePremium,
  COOKIE_NAME,
} from '../services/timerDisplayAccess';

const router = Router();

router.use((req, res, next) => {
  privateNoStore(res);
  next();
});

router.post('/pairing-codes', async (req: Request, res: Response) => {
  try {
    if (!noteFailure(`pair-ip:${req.ip}`, 20, 60 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many pairing codes' });
    }
    const body = z.object({
      publicKey: z.string().min(1).max(500),
      name: z.string().trim().min(1).max(80).optional(),
    }).parse(req.body);

    const code = randomShortCode();
    const session = randomSecret();
    const inserted = await query(
      `INSERT INTO timer_displays
         (name, short_code_hash, public_key, session_token_hash, pairing_expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '15 minutes')
       RETURNING id`,
      [body.name || 'Display', sha256hex(code), body.publicKey, sha256hex(session)]
    );
    setSessionCookie(req, res, session);
    res.status(201).json({ code, displayId: inserted.rows[0].id });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    if ((error as { code?: string }).code === '23505') {
      return res.status(409).json({ error: 'Pairing code collision, retry' });
    }
    console.error('Create pairing code error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/redeem', async (req: Request, res: Response) => {
  try {
    if (!noteFailure(`redeem-ip:${req.ip}`, 30, 60 * 60 * 1000)) {
      return res.status(429).json({ error: 'Too many redeem attempts' });
    }
    const body = z.object({
      pairingSecret: z.string().min(20).max(200),
      publicKey: z.string().min(1).max(500),
    }).parse(req.body);
    const session = randomSecret();
    const redeemed = await query(
      `UPDATE timer_displays
       SET public_key = $1, redeemed_at = NOW(), session_token_hash = $2
       WHERE pairing_token_hash = $3
         AND redeemed_at IS NULL
         AND revoked_at IS NULL
         AND pairing_expires_at > NOW()
       RETURNING id`,
      [body.publicKey, sha256hex(session), sha256hex(body.pairingSecret)]
    );
    if (redeemed.rows.length === 0) {
      return res.status(410).json({ error: 'Pairing link is invalid, expired, or already used' });
    }
    setSessionCookie(req, res, session);
    res.json({ displayId: redeemed.rows[0].id, pending: true });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    console.error('Redeem timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/snapshot', async (req: Request, res: Response) => {
  const session = readCookie(req, COOKIE_NAME);
  if (!session) return res.status(401).json({ error: 'Display session required' });
  const sessionHash = sha256hex(session);
  if (!allowPoll(sessionHash)) return res.status(429).json({ error: 'Too many requests' });

  const found = await query(
    `SELECT d.id, d.user_id, d.confirmed_at, d.revoked_at, d.public_key,
            d.encrypted_snapshot, d.snapshot_signature, d.snapshot_sequence,
            d.valid_through, d.time_zone, d.approvals_tip_hash, d.projection_mac,
            d.last_seen_at, d.pairing_expires_at,
            s.projection_mac AS accepted_mac, s.attested,
            a.publisher_public_key
     FROM timer_displays d
     LEFT JOIN timer_display_status s ON s.user_id = d.user_id
     LEFT JOIN timer_display_approvals a ON a.user_id = d.user_id
     WHERE d.session_token_hash = $1`,
    [sessionHash]
  );
  if (found.rows.length === 0 || found.rows[0].revoked_at) {
    return res.status(401).json({ error: 'Display access ended' });
  }
  const row = found.rows[0];
  if (!row.user_id) {
    if (row.pairing_expires_at && new Date(row.pairing_expires_at) < new Date()) {
      return res.status(401).json({ error: 'Pairing expired' });
    }
    res.set('ETag', '"pending"');
    return res.json({
      status: 'pending',
      scheduleCurrent: false,
      publisherPublicKey: null,
      displayPublicKey: row.public_key,
    });
  }
  if (!(await userHasActivePremium(row.user_id))) {
    return res.status(403).json({ error: 'Premium subscription has ended', code: 'premium_expired' });
  }

  const pending = !row.confirmed_at;
  if (pending && row.pairing_expires_at && new Date(row.pairing_expires_at) < new Date()) {
    return res.status(401).json({ error: 'Pairing expired' });
  }

  const scheduleCurrent = !pending
    && row.attested === true
    && !!row.accepted_mac
    && row.projection_mac === row.accepted_mac;
  const etag = pending ? '"pending"' : `"${row.snapshot_sequence}.${scheduleCurrent ? 1 : 0}"`;
  res.set('ETag', etag);
  const inm = req.headers['if-none-match'];
  if (!pending && inm === etag) {
    await touchLastSeen(row.id, row.last_seen_at);
    return res.status(304).end();
  }

  await touchLastSeen(row.id, row.last_seen_at);
  if (pending) {
    return res.json({
      status: 'pending',
      scheduleCurrent: false,
      publisherPublicKey: row.publisher_public_key,
      displayPublicKey: row.public_key,
    });
  }

  res.json({
    status: 'ready',
    scheduleCurrent,
    encryptedSnapshot: row.encrypted_snapshot,
    signature: row.snapshot_signature,
    sequence: row.snapshot_sequence,
    validThrough: formatDay(row.valid_through),
    timeZone: row.time_zone,
    approvalsTipHash: row.approvals_tip_hash,
    publisherPublicKey: row.publisher_public_key,
  });
});

export default router;
