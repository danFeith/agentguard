/**
 * GET    /api/providers           — list all providers (built-in + custom)
 * POST   /api/providers           — create a custom provider
 * PUT    /api/providers/:id       — update a custom provider
 * DELETE /api/providers/:id       — delete a custom provider
 *
 * After any write, the ProviderRegistry is hot-reloaded so new rules take
 * effect immediately without restarting the backend.
 */

import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../core/database';
import { providerRegistry } from '../providers/ProviderRegistry';
import type { ProviderRule } from '../providers/ProviderRegistry';

const router = Router();

// ─── Helpers ──────────────────────────────────────────────────────────────────

function rowToConfig(row: Record<string, unknown>) {
  return {
    id:            row.id as string,
    name:          row.name as string,
    description:   row.description as string,
    enabled:       (row.enabled as number) === 1,
    shellCommands: JSON.parse(row.shell_commands as string) as string[],
    rules:         JSON.parse(row.rules as string) as ProviderRule[],
    createdAt:     row.created_at as string,
    updatedAt:     row.updated_at as string,
    type:          'custom' as const,
  };
}

// ─── GET /api/providers ───────────────────────────────────────────────────────

router.get('/', (_req: Request, res: Response) => {
  // Built-in providers (from code)
  const builtIn = providerRegistry.getAll().map((p) => ({
    id:            p.id,
    name:          p.name,
    description:   `Built-in ${p.name} provider`,
    enabled:       true,
    shellCommands: Array.from(p.shellCommands),
    rules:         Object.entries(p.actionRiskScores).map(([actionType, riskScore]) => ({
      pattern:     '',      // pattern is compiled code, not stored as string
      actionType,
      riskScore,
      description: '',
    })),
    createdAt:     '',
    updatedAt:     '',
    type:          'builtin' as const,
  }));

  // Custom providers (from DB)
  const db   = getDb();
  const rows = db.prepare(
    'SELECT * FROM custom_providers ORDER BY created_at ASC'
  ).all() as Record<string, unknown>[];
  const custom = rows.map(rowToConfig);

  res.json([...builtIn, ...custom]);
});

// ─── POST /api/providers ──────────────────────────────────────────────────────

router.post('/', (req: Request, res: Response) => {
  const body = req.body as {
    name?: string;
    description?: string;
    shellCommands?: string[];
    rules?: ProviderRule[];
  };

  if (!body.name?.trim()) {
    res.status(400).json({ error: 'name is required' });
    return;
  }

  const db  = getDb();
  const now = new Date().toISOString();
  const id  = uuidv4();

  db.prepare(`
    INSERT INTO custom_providers (id, name, description, enabled, shell_commands, rules, created_at, updated_at)
    VALUES (?, ?, ?, 1, ?, ?, ?, ?)
  `).run(
    id,
    body.name.trim(),
    (body.description ?? '').trim(),
    JSON.stringify(body.shellCommands ?? []),
    JSON.stringify(body.rules ?? []),
    now, now
  );

  providerRegistry.loadCustomProviders(db);

  const row = db.prepare('SELECT * FROM custom_providers WHERE id = ?')
    .get(id) as Record<string, unknown>;
  res.status(201).json(rowToConfig(row));
});

// ─── PUT /api/providers/:id ───────────────────────────────────────────────────

router.put('/:id', (req: Request, res: Response) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM custom_providers WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }

  const body = req.body as {
    name?: string;
    description?: string;
    enabled?: boolean;
    shellCommands?: string[];
    rules?: ProviderRule[];
  };

  const now = new Date().toISOString();

  db.prepare(`
    UPDATE custom_providers
    SET name = ?, description = ?, enabled = ?, shell_commands = ?, rules = ?, updated_at = ?
    WHERE id = ?
  `).run(
    (body.name ?? existing.name as string).trim(),
    (body.description ?? existing.description as string).trim(),
    body.enabled !== undefined ? (body.enabled ? 1 : 0) : (existing.enabled as number),
    JSON.stringify(body.shellCommands ?? JSON.parse(existing.shell_commands as string)),
    JSON.stringify(body.rules ?? JSON.parse(existing.rules as string)),
    now,
    req.params.id
  );

  providerRegistry.loadCustomProviders(db);

  const row = db.prepare('SELECT * FROM custom_providers WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;
  res.json(rowToConfig(row));
});

// ─── DELETE /api/providers/:id ────────────────────────────────────────────────

router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM custom_providers WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }

  db.prepare('DELETE FROM custom_providers WHERE id = ?').run(req.params.id);
  providerRegistry.loadCustomProviders(db);

  res.json({ deleted: true, id: req.params.id });
});

export { router as providersRouter };
