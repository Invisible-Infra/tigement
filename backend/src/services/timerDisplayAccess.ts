import crypto from 'crypto';
import type { PoolClient } from 'pg';
import type { Request, Response } from 'express';
import { query } from '../db';

export const DISPLAY_CAP = 10;
export const MAX_SNAPSHOT_BYTES = 1_000_000;
export const COOKIE_NAME = 'td_session';
const SESSION_MAX_AGE = 400 * 24 * 60 * 60;
const POLL_LIMIT = 40;
const POLL_WINDOW_MS = 60_000;
const LAST_SEEN_MS = 5 * 60_000;

export function sha256hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function randomSecret(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomShortCode(): string {
  const buf = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
  return code;
}

export function privateNoStore(res: Response): void {
  res.set('Cache-Control', 'private, no-store');
  res.set('Vary', 'Cookie');
}

/** DATE columns come back as local Date objects. The signature uses YYYY-MM-DD. */
export function formatDay(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('=') || '');
  }
  return null;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const forwarded = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const secure = req.secure || proto === 'https' || req.hostname === 'localhost';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/api/timer-display',
    `Max-Age=${SESSION_MAX_AGE}`,
  ];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

/** Active premium, including the payment_settings grace period. */
export async function userHasActivePremium(userId: number, db: { query: typeof query } = { query }): Promise<boolean> {
  const subResult = await db.query(
    `SELECT s.plan, s.status, s.expires_at,
            COALESCE((SELECT premium_grace_period_days FROM payment_settings WHERE id = 1 LIMIT 1), 3) as grace_days
     FROM subscriptions s
     WHERE s.user_id = $1
     ORDER BY s.started_at DESC LIMIT 1`,
    [userId]
  );
  if (subResult.rows.length === 0 || subResult.rows[0].plan !== 'premium') return false;
  const sub = subResult.rows[0];
  if (sub.status === 'active') return true;
  if (sub.status !== 'expired' && sub.status !== 'cancelled') return false;
  const graceDays = sub.grace_days || 3;
  const expiresAt = sub.expires_at ? new Date(sub.expires_at) : null;
  if (!expiresAt) return false;
  const graceEnd = new Date(expiresAt);
  graceEnd.setDate(graceEnd.getDate() + graceDays);
  return new Date() <= graceEnd;
}

export async function expireAbandonedPairings(db: { query: PoolClient['query'] | typeof query } = { query }): Promise<void> {
  await db.query(
    `DELETE FROM timer_displays
     WHERE confirmed_at IS NULL
       AND pairing_expires_at IS NOT NULL
       AND pairing_expires_at < NOW()`
  );
}

/**
 * Record the timer projection MAC in the same transaction as a workspace save.
 * A missing MAC (older API clients) clears attestation so the display cannot
 * report the previous snapshot as current.
 */
export async function applyWorkspaceTimerMac(
  client: PoolClient,
  userId: number,
  workspaceVersion: number,
  mac: string | undefined,
): Promise<void> {
  if (mac === undefined) {
    await client.query(
      `INSERT INTO timer_display_status (user_id, workspace_version, projection_mac, attested)
       VALUES ($1, $2, NULL, FALSE)
       ON CONFLICT (user_id) DO UPDATE SET
         workspace_version = EXCLUDED.workspace_version,
         attested = FALSE,
         updated_at = NOW()`,
      [userId, workspaceVersion]
    );
    return;
  }

  const displays = await client.query(
    `SELECT projection_mac FROM timer_displays
     WHERE user_id = $1 AND confirmed_at IS NOT NULL AND revoked_at IS NULL`,
    [userId]
  );
  const allMatch = displays.rows.every((row) => row.projection_mac === mac);
  await client.query(
    `INSERT INTO timer_display_status (user_id, workspace_version, projection_mac, attested)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET
       workspace_version = EXCLUDED.workspace_version,
       projection_mac = EXCLUDED.projection_mac,
       attested = EXCLUDED.attested,
       updated_at = NOW()`,
    [userId, workspaceVersion, mac, allMatch]
  );
}

export async function refreshAttestation(client: PoolClient, userId: number): Promise<void> {
  await client.query(
    `UPDATE timer_display_status s SET
       attested = NOT EXISTS (
         SELECT 1 FROM timer_displays d
         WHERE d.user_id = s.user_id
           AND d.confirmed_at IS NOT NULL
           AND d.revoked_at IS NULL
           AND d.projection_mac IS DISTINCT FROM s.projection_mac
       ),
       updated_at = NOW()
     WHERE s.user_id = $1 AND s.projection_mac IS NOT NULL`,
    [userId]
  );
}

const pollBuckets = new Map<string, { count: number; resetAt: number }>();

export function allowPoll(sessionHash: string): boolean {
  const now = Date.now();
  const bucket = pollBuckets.get(sessionHash);
  if (!bucket || bucket.resetAt < now) {
    pollBuckets.set(sessionHash, { count: 1, resetAt: now + POLL_WINDOW_MS });
    return true;
  }
  if (bucket.count >= POLL_LIMIT) return false;
  bucket.count += 1;
  return true;
}

const failBuckets = new Map<string, { count: number; resetAt: number }>();

export function noteFailure(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = failBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    failBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

export function failureCount(key: string): number {
  const bucket = failBuckets.get(key);
  if (!bucket || bucket.resetAt < Date.now()) return 0;
  return bucket.count;
}

export async function touchLastSeen(id: number, lastSeen: Date | null): Promise<void> {
  if (lastSeen && Date.now() - new Date(lastSeen).getTime() < LAST_SEEN_MS) return;
  await query('UPDATE timer_displays SET last_seen_at = NOW() WHERE id = $1', [id]);
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public body: Record<string, unknown> = { error: message }) {
    super(message);
  }
}
