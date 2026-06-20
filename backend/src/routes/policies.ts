import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../core/database';
import type { Policy } from '../core/types';

const router = Router();

// ─── Helpers ──────────────────────────────────────────────────────────────────

function rowToPolicy(row: Record<string, unknown>): Policy {
  return {
    id:             row.id as string,
    name:           row.name as string,
    description:    row.description as string,
    actionPattern:  row.action_pattern as string,
    actorType:      row.actor_type as Policy['actorType'],
    riskThreshold:  row.risk_threshold as number,
    decision:       row.decision as Policy['decision'],
    enabled:        (row.enabled as number) === 1,
    priority:       row.priority as number,
    createdAt:      row.created_at as string,
  };
}

// ─── GET /api/policies ────────────────────────────────────────────────────────

router.get('/', (_req: Request, res: Response) => {
  const db = getDb();
  const rows = db.prepare(
    'SELECT * FROM policies ORDER BY priority DESC, created_at ASC'
  ).all() as Record<string, unknown>[];

  res.json(rows.map(rowToPolicy));
});

// ─── GET /api/policies/:id ────────────────────────────────────────────────────

router.get('/:id', (req: Request, res: Response) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM policies WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Policy not found' });
    return;
  }
  res.json(rowToPolicy(row));
});

// ─── POST /api/policies ───────────────────────────────────────────────────────

router.post('/', (req: Request, res: Response) => {
  const { name, description, actionPattern, actorType, riskThreshold, decision, priority } = req.body as Partial<Policy>;

  if (!name || !actionPattern || !actorType || !decision) {
    res.status(400).json({ error: 'name, actionPattern, actorType, and decision are required' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  const id = uuidv4();

  db.prepare(`
    INSERT INTO policies
      (id, name, description, action_pattern, actor_type, risk_threshold, decision, enabled, priority, created_at)
    VALUES
      (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    name,
    description ?? '',
    actionPattern,
    actorType,
    riskThreshold ?? 0,
    decision,
    priority ?? 0,
    now
  );

  const row = db.prepare('SELECT * FROM policies WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json(rowToPolicy(row));
});

// ─── PUT /api/policies/:id ────────────────────────────────────────────────────

router.put('/:id', (req: Request, res: Response) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM policies WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Policy not found' });
    return;
  }

  const body = req.body as Partial<Policy>;
  const updates: Record<string, unknown> = {};

  if (body.name          !== undefined) updates.name           = body.name;
  if (body.description   !== undefined) updates.description    = body.description;
  if (body.actionPattern !== undefined) updates.action_pattern = body.actionPattern;
  if (body.actorType     !== undefined) updates.actor_type     = body.actorType;
  if (body.riskThreshold !== undefined) updates.risk_threshold = body.riskThreshold;
  if (body.decision      !== undefined) updates.decision       = body.decision;
  if (body.enabled       !== undefined) updates.enabled        = body.enabled ? 1 : 0;
  if (body.priority      !== undefined) updates.priority       = body.priority;

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: 'No valid fields to update' });
    return;
  }

  const setClauses = Object.keys(updates).map((k) => `${k} = ?`).join(', ');
  const values     = Object.values(updates) as (string | number | null)[];

  db.prepare(`UPDATE policies SET ${setClauses} WHERE id = ?`)
    .run(...values, req.params.id);

  const row = db.prepare('SELECT * FROM policies WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;

  res.json(rowToPolicy(row));
});

// ─── DELETE /api/policies/:id ─────────────────────────────────────────────────

router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb();
  const result = db.prepare('DELETE FROM policies WHERE id = ?').run(req.params.id);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Policy not found' });
    return;
  }
  res.status(204).send();
});

export { router as policiesRouter };
