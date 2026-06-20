/**
 * GET  /api/agents        — list all agents detected by AgentGuard
 * PATCH /api/agents/:id   — toggle enabled / disabled (kill switch)
 *
 * Agents are never manually registered. They appear automatically the first
 * time they call /api/hook-eval. The CISO gets full visibility of every agent
 * operating in the organization and can disable any of them with one click.
 */

import { Router, Request, Response } from 'express';
import { getDb } from '../core/database';

const router = Router();

// ─── GET /api/agents ──────────────────────────────────────────────────────────

router.get('/', (_req: Request, res: Response) => {
  const db   = getDb();
  const rows = db.prepare(`
    SELECT id, adapter_type, enabled, first_seen, last_seen, event_count
    FROM agents
    ORDER BY last_seen DESC
  `).all() as Record<string, unknown>[];

  res.json(rows.map(rowToAgent));
});

// ─── PATCH /api/agents/:id ────────────────────────────────────────────────────

router.patch('/:id', (req: Request, res: Response) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM agents WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Agent not found' });
    return;
  }

  const { enabled } = req.body as { enabled?: boolean };

  if (enabled !== undefined) {
    db.prepare('UPDATE agents SET enabled = ? WHERE id = ?')
      .run(enabled ? 1 : 0, req.params.id);
  }

  const updated = db.prepare('SELECT * FROM agents WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;

  console.log(`[Agents] ${req.params.id} → ${enabled ? 'enabled' : 'disabled'}`);
  res.json(rowToAgent(updated));
});

// ─── Mapper ───────────────────────────────────────────────────────────────────

function rowToAgent(r: Record<string, unknown>) {
  return {
    id:          r.id          as string,
    adapterType: r.adapter_type as string,
    enabled:     (r.enabled as number) === 1,
    firstSeen:   r.first_seen  as string,
    lastSeen:    r.last_seen   as string,
    eventCount:  r.event_count as number,
  };
}

export { router as agentsRouter };
