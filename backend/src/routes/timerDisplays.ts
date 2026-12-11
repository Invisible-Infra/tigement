/**
 * Premium timer-display management. JWT or a decrypt-capable API token.
 * The server stores ciphertext and public keys. It does not see schedule titles.
 */

import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireScopes, hasScope } from '../middleware/scopes';
import {
  DISPLAY_CAP,
  MAX_SNAPSHOT_BYTES,
  HttpError,
  expireAbandonedPairings,
  failureCount,
  noteFailure,
  refreshAttestation,
  sha256hex,
} from '../services/timerDisplayAccess';

const router = Router();

const macSchema = z.string().regex(/^[a-f0-9]{64}$/);

function requireJwt(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.authType !== 'jwt') {
    return res.status(403).json({ error: 'Account session required' });
  }
  next();
}

function requireDecryptCapable(readOrWrite: 'read' | 'write') {
  const scope = readOrWrite === 'read' ? 'workspace:read' : 'workspace:write';
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (req.authType === 'jwt') return next();
    if (req.authType === 'api_token' && req.apiToken?.wrappedDek && hasScope(req, scope)) return next();
    return res.status(403).json({ error: 'Decryption-capable access required' });
  };
}

async function requirePremium(req: AuthRequest, res: Response): Promise<boolean> {
  const { userHasActivePremium } = await import('../services/timerDisplayAccess');
  const ok = await userHasActivePremium(req.user!.id);
  if (!ok) {
    res.status(403).json({ error: 'Timer display requires an active premium subscription' });
    return false;
  }
  return true;
}

router.post('/', authMiddleware, requireJwt, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requirePremium(req, res))) return;
    const body = z.object({
      name: z.string().trim().min(1).max(80),
      pairingTokenHash: z.string().regex(/^[a-f0-9]{64}$/),
    }).parse(req.body);

    await expireAbandonedPairings();
    const count = await query(
      `SELECT COUNT(*)::int AS n FROM timer_displays
       WHERE user_id = $1 AND confirmed_at IS NOT NULL AND revoked_at IS NULL`,
      [req.user!.id]
    );
    if (count.rows[0].n >= DISPLAY_CAP) {
      return res.status(409).json({ error: 'Display limit reached' });
    }

    const inserted = await query(
      `INSERT INTO timer_displays (user_id, name, pairing_token_hash, pairing_expires_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '15 minutes')
       RETURNING id, name, pairing_expires_at`,
      [req.user!.id, body.name, body.pairingTokenHash]
    );
    res.status(201).json({
      id: inserted.rows[0].id,
      name: inserted.rows[0].name,
      expiresAt: inserted.rows[0].pairing_expires_at,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    if ((error as { code?: string }).code === '23505') {
      return res.status(409).json({ error: 'Pairing token already exists' });
    }
    console.error('Create timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/claim', authMiddleware, requireJwt, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requirePremium(req, res))) return;
    const body = z.object({
      code: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{8}$/),
      name: z.string().trim().min(1).max(80).optional(),
    }).parse(req.body);
    const userKey = `claim-user:${req.user!.id}`;
    const ipKey = `claim-ip:${req.ip}`;
    if (failureCount(userKey) >= 5 || failureCount(ipKey) >= 30) {
      return res.status(429).json({ error: 'Too many pairing attempts' });
    }

    const claimed = await query(
      `UPDATE timer_displays
       SET user_id = $1, redeemed_at = NOW(), name = COALESCE($3, NULLIF(name, ''), 'Display')
       WHERE short_code_hash = $2
         AND user_id IS NULL
         AND redeemed_at IS NULL
         AND revoked_at IS NULL
         AND pairing_expires_at > NOW()
       RETURNING id, name, public_key`,
      [req.user!.id, sha256hex(body.code), body.name ?? null]
    );
    const owned = claimed.rows.length > 0 ? claimed : await query(
      `UPDATE timer_displays
       SET name = COALESCE($3, name)
       WHERE short_code_hash = $2 AND user_id = $1
         AND confirmed_at IS NULL AND revoked_at IS NULL
         AND pairing_expires_at > NOW()
       RETURNING id, name, public_key`,
      [req.user!.id, sha256hex(body.code), body.name ?? null]
    );
    if (owned.rows.length === 0) {
      noteFailure(userKey, 5, 60 * 60 * 1000);
      noteFailure(ipKey, 30, 60 * 60 * 1000);
      return res.status(410).json({ error: 'Pairing code is invalid, expired, or already used' });
    }
    const approvals = await query(
      'SELECT publisher_public_key FROM timer_display_approvals WHERE user_id = $1',
      [req.user!.id]
    );
    res.json({
      id: owned.rows[0].id,
      name: owned.rows[0].name,
      publicKey: owned.rows[0].public_key,
      publisherPublicKey: approvals.rows[0]?.publisher_public_key ?? null,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    console.error('Claim timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/', authMiddleware, requireScopes('workspace:read'), requireDecryptCapable('read'), async (req: AuthRequest, res: Response) => {
  try {
    await expireAbandonedPairings();
    const displays = await query(
      `SELECT id, name, public_key, created_at, last_seen_at, confirmed_at, revoked_at, pairing_expires_at, projection_mac, snapshot_sequence, valid_through
       FROM timer_displays
       WHERE user_id = $1 AND revoked_at IS NULL
       ORDER BY created_at`,
      [req.user!.id]
    );
    const approvals = await query(
      'SELECT encrypted_data, ciphertext_hash, publisher_public_key FROM timer_display_approvals WHERE user_id = $1',
      [req.user!.id]
    );
    const status = await query(
      'SELECT workspace_version, projection_mac, attested FROM timer_display_status WHERE user_id = $1',
      [req.user!.id]
    );
    res.json({
      displays: displays.rows.map((row) => ({
        id: row.id,
        name: row.name,
        publicKey: row.public_key,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        confirmedAt: row.confirmed_at,
        expiresAt: row.pairing_expires_at,
        projectionMac: row.projection_mac,
        sequence: row.snapshot_sequence,
        validThrough: row.valid_through,
      })),
      approvals: approvals.rows[0]
        ? {
            encryptedData: approvals.rows[0].encrypted_data,
            ciphertextHash: approvals.rows[0].ciphertext_hash,
            publisherPublicKey: approvals.rows[0].publisher_public_key,
          }
        : null,
      status: status.rows[0]
        ? {
            workspaceVersion: status.rows[0].workspace_version,
            projectionMac: status.rows[0].projection_mac,
            attested: status.rows[0].attested,
          }
        : null,
    });
  } catch (error) {
    console.error('List timer displays error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/approvals', authMiddleware, requireScopes('workspace:write'), requireDecryptCapable('write'), async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requirePremium(req, res))) return;
    const body = z.object({
      encryptedData: z.string().min(1).max(500_000),
      expectedCiphertextHash: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
      publisherPublicKey: z.string().min(1).max(500),
    }).parse(req.body);
    const ciphertextHash = sha256hex(body.encryptedData);

    const saved = await withTransaction(async (client) => {
      if (body.expectedCiphertextHash === null) {
        const inserted = await client.query(
          `INSERT INTO timer_display_approvals (user_id, encrypted_data, ciphertext_hash, publisher_public_key)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (user_id) DO NOTHING
           RETURNING ciphertext_hash`,
          [req.user!.id, body.encryptedData, ciphertextHash, body.publisherPublicKey]
        );
        if (inserted.rows.length === 0) throw new HttpError(409, 'Approval record already exists');
        return inserted.rows[0];
      }
      const updated = await client.query(
        `UPDATE timer_display_approvals
         SET encrypted_data = $1, ciphertext_hash = $2, publisher_public_key = $3, updated_at = NOW()
         WHERE user_id = $4 AND ciphertext_hash = $5
         RETURNING ciphertext_hash`,
        [body.encryptedData, ciphertextHash, body.publisherPublicKey, req.user!.id, body.expectedCiphertextHash]
      );
      if (updated.rows.length === 0) throw new HttpError(409, 'Approval record changed');
      return updated.rows[0];
    });
    res.json({ ciphertextHash: saved.ciphertext_hash });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    if (error instanceof HttpError) return res.status(error.status).json(error.body);
    console.error('Save timer display approvals error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/:id/name', authMiddleware, requireJwt, async (req: AuthRequest, res: Response) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const body = z.object({ name: z.string().trim().min(1).max(80) }).parse(req.body);
    const updated = await query(
      `UPDATE timer_displays SET name = $1
       WHERE id = $2 AND user_id = $3 AND revoked_at IS NULL
       RETURNING id, name`,
      [body.name, id, req.user!.id]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Display not found' });
    res.json({ id: updated.rows[0].id, name: updated.rows[0].name });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    console.error('Rename timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/:id/confirm', authMiddleware, requireJwt, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requirePremium(req, res))) return;
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const body = z.object({ name: z.string().trim().min(1).max(80).optional() }).parse(req.body ?? {});
    const confirmed = await withTransaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [req.user!.id]);
      const count = await client.query(
        `SELECT COUNT(*)::int AS n FROM timer_displays
         WHERE user_id = $1 AND confirmed_at IS NOT NULL AND revoked_at IS NULL`,
        [req.user!.id]
      );
      if (count.rows[0].n >= DISPLAY_CAP) throw new HttpError(409, 'Display limit reached');
      const updated = await client.query(
        `UPDATE timer_displays
         SET confirmed_at = NOW(), name = COALESCE($3, name)
         WHERE id = $1 AND user_id = $2 AND confirmed_at IS NULL AND revoked_at IS NULL
           AND redeemed_at IS NOT NULL AND public_key IS NOT NULL
           AND (pairing_expires_at IS NULL OR pairing_expires_at > NOW())
         RETURNING id`,
        [id, req.user!.id, body.name ?? null]
      );
      if (updated.rows.length === 0) throw new HttpError(409, 'Display cannot be confirmed');
      return updated.rows[0];
    });
    res.json({ id: confirmed.id, confirmed: true });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    if (error instanceof HttpError) return res.status(error.status).json(error.body);
    console.error('Confirm timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/:id/reject', authMiddleware, requireJwt, async (req: AuthRequest, res: Response) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const updated = await query(
      `UPDATE timer_displays
       SET revoked_at = NOW(), session_token_hash = NULL
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND confirmed_at IS NULL
       RETURNING id`,
      [id, req.user!.id]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Display not found' });
    res.json({ id: updated.rows[0].id, rejected: true });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    console.error('Reject timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.delete('/:id', authMiddleware, requireJwt, async (req: AuthRequest, res: Response) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const updated = await query(
      `UPDATE timer_displays
       SET revoked_at = NOW(), session_token_hash = NULL, encrypted_snapshot = NULL, snapshot_signature = NULL
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [id, req.user!.id]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Display not found' });
    res.json({ id: updated.rows[0].id, revoked: true });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    console.error('Revoke timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

const snapshotItem = z.object({
  id: z.number().int().positive(),
  expectedSequence: z.number().int().min(0),
  sequence: z.number().int().positive(),
  encryptedSnapshot: z.string().min(1),
  signature: z.string().min(1).max(2000),
  validThrough: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  projectionMac: macSchema,
  workspaceVersion: z.number().int().positive(),
  timeZone: z.string().min(1).max(80),
  approvalsTipHash: z.string().regex(/^[a-f0-9]{64}$/),
});

router.post('/attest', authMiddleware, requireScopes('workspace:write'), requireDecryptCapable('write'), async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requirePremium(req, res))) return;
    const body = z.object({
      workspaceVersion: z.number().int().nonnegative(),
      projectionMac: macSchema,
    }).parse(req.body);
    const workspace = await query('SELECT version FROM workspaces WHERE user_id = $1', [req.user!.id]);
    const current = workspace.rows[0]?.version ?? 0;
    if (current !== body.workspaceVersion) {
      return res.status(409).json({ error: 'Workspace version does not match', currentVersion: current });
    }
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO timer_display_status (user_id, workspace_version, projection_mac, attested)
         VALUES ($1, $2, $3, FALSE)
         ON CONFLICT (user_id) DO UPDATE SET
           workspace_version = EXCLUDED.workspace_version,
           projection_mac = EXCLUDED.projection_mac,
           updated_at = NOW()`,
        [req.user!.id, body.workspaceVersion, body.projectionMac]
      );
      await refreshAttestation(client, req.user!.id);
    });
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    console.error('Attest timer display error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/snapshots', authMiddleware, requireScopes('workspace:write'), requireDecryptCapable('write'), async (req: AuthRequest, res: Response) => {
  try {
    if (!(await requirePremium(req, res))) return;
    const body = z.object({ displays: z.array(snapshotItem).min(1).max(DISPLAY_CAP) }).parse(req.body);
    for (const item of body.displays) {
      if (item.sequence !== item.expectedSequence + 1) {
        return res.status(400).json({ error: 'Sequence must advance by one' });
      }
      if (Buffer.byteLength(item.encryptedSnapshot, 'utf8') > MAX_SNAPSHOT_BYTES) {
        return res.status(413).json({ error: 'Snapshot is too large' });
      }
    }

    const results = await withTransaction(async (client) => {
      const out: { id: number; sequence: number }[] = [];
      for (const item of body.displays) {
        const updated = await client.query(
          `UPDATE timer_displays SET
             encrypted_snapshot = $1,
             snapshot_signature = $2,
             snapshot_sequence = $3,
             valid_through = $4,
             projection_mac = $5,
             workspace_version = $6,
             time_zone = $7,
             approvals_tip_hash = $8
           WHERE id = $9 AND user_id = $10 AND revoked_at IS NULL AND confirmed_at IS NOT NULL
             AND snapshot_sequence = $11
             AND (workspace_version IS NULL OR workspace_version <= $6)
           RETURNING id, snapshot_sequence`,
          [
            item.encryptedSnapshot,
            item.signature,
            item.sequence,
            item.validThrough,
            item.projectionMac,
            item.workspaceVersion,
            item.timeZone,
            item.approvalsTipHash,
            item.id,
            req.user!.id,
            item.expectedSequence,
          ]
        );
        if (updated.rows.length > 0) {
          out.push({ id: updated.rows[0].id, sequence: updated.rows[0].snapshot_sequence });
          continue;
        }
        const current = await client.query(
          `SELECT snapshot_sequence, projection_mac, workspace_version, revoked_at, confirmed_at
           FROM timer_displays WHERE id = $1 AND user_id = $2`,
          [item.id, req.user!.id]
        );
        const row = current.rows[0];
        const same =
          row &&
          row.revoked_at == null &&
          row.confirmed_at != null &&
          row.projection_mac === item.projectionMac &&
          row.workspace_version === item.workspaceVersion &&
          row.snapshot_sequence === item.sequence;
        if (same) {
          out.push({ id: item.id, sequence: row.snapshot_sequence });
          continue;
        }
        throw new HttpError(409, 'Snapshot is older than the stored schedule', { id: item.id });
      }
      await refreshAttestation(client, req.user!.id);
      return out;
    });
    res.json({ displays: results });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid input' });
    if (error instanceof HttpError) return res.status(error.status).json(error.body);
    console.error('Publish timer snapshots error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
