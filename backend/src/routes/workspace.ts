import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { requireScopes } from '../middleware/scopes';
import { applyWorkspaceTimerMac, HttpError } from '../services/timerDisplayAccess';

const router = Router();

const saveWorkspaceSchema = z.object({
  encryptedData: z.string(),
  version: z.number().int().positive(),
  clientId: z.string().max(255).optional(),
  timerProjectionMac: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

// Get workspace data
router.get('/', authMiddleware, requireScopes('workspace:read'), async (req: AuthRequest, res) => {
  try {
    const result = await query(
      'SELECT encrypted_data, version, updated_at FROM workspaces WHERE user_id = $1',
      [req.user!.id]
    );
    
    if (result.rows.length === 0) {
      return res.json({ data: null, version: 0 });
    }
    
    const workspace = result.rows[0];
    res.json({
      data: workspace.encrypted_data,
      version: workspace.version,
      updatedAt: workspace.updated_at,
    });
  } catch (error) {
    console.error('Get workspace error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Save workspace data (upsert)
router.post('/', authMiddleware, requireScopes('workspace:write'), async (req: AuthRequest, res) => {
  try {
    const { encryptedData, version, clientId, timerProjectionMac } = saveWorkspaceSchema.parse(req.body);
    
    // Validate encrypted data size (empty workspace still encrypts to ~200-300 bytes minimum)
    // Reject suspiciously small data that might indicate corruption or empty state
    const encryptedBytes = Buffer.byteLength(encryptedData, 'utf8');
    if (encryptedBytes < 100) {
      console.error(`Invalid encrypted data size: ${encryptedBytes} bytes (too small)`)
      return res.status(400).json({ 
        error: 'Invalid encrypted data: data size is too small. This might indicate corrupted or empty data.' 
      });
    }

    await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT version FROM workspaces WHERE user_id = $1',
        [req.user!.id]
      );
      if (existing.rows.length > 0) {
        const currentVersion = existing.rows[0].version;
        if (version <= currentVersion) {
          throw new HttpError(409, 'Version conflict', {
            error: 'Version conflict',
            currentVersion,
            message: 'Your local data is outdated. Please sync first.',
          });
        }
        const updateResult = await client.query(
          'UPDATE workspaces SET encrypted_data = $1, version = $2, updated_at = NOW(), last_client_id = COALESCE($3, last_client_id) WHERE user_id = $4 AND version = $5',
          [encryptedData, version, clientId ?? null, req.user!.id, currentVersion]
        );
        if (updateResult.rowCount === 0) {
          throw new HttpError(409, 'Version conflict', {
            error: 'Version conflict',
            currentVersion,
            message: 'Your local data is outdated. Please sync first.',
          });
        }
      } else {
        await client.query(
          'INSERT INTO workspaces (user_id, encrypted_data, version, last_client_id) VALUES ($1, $2, $3, $4)',
          [req.user!.id, encryptedData, version, clientId ?? null]
        );
      }
      await applyWorkspaceTimerMac(client, req.user!.id, version, timerProjectionMac);
    });
    
    res.json({ success: true, version });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid input', details: error.errors });
    }
    if (error instanceof HttpError) {
      return res.status(error.status).json(error.body);
    }
    console.error('Save workspace error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Check version (for sync)
router.get('/version', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const result = await query(
      'SELECT version, updated_at, last_client_id FROM workspaces WHERE user_id = $1',
      [req.user!.id]
    );
    
    if (result.rows.length === 0) {
      return res.json({ version: 0, updatedAt: null, lastClientId: null });
    }
    
    res.json({
      version: result.rows[0].version,
      updatedAt: result.rows[0].updated_at,
      lastClientId: result.rows[0].last_client_id,
    });
  } catch (error) {
    console.error('Check version error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;

