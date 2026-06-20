import { Router, Request, Response } from 'express';
import { getDb } from '../core/database';
import { rowToEvent } from '../utils/mapper';
import type { DashboardStats } from '../core/types';

const router = Router();

// ─── GET /api/events ──────────────────────────────────────────────────────────

router.get('/', (req: Request, res: Response) => {
  const db = getDb();

  const limit  = Math.min(parseInt(req.query.limit  as string) || 50, 200);
  const offset = parseInt(req.query.offset as string) || 0;

  const filters: string[] = [];
  const params: (string | number | null)[] = [];

  if (req.query.actorType) {
    filters.push('actor_type = ?');
    params.push(req.query.actorType as string);
  }
  if (req.query.decision) {
    filters.push('decision = ?');
    params.push(req.query.decision as string);
  }
  if (req.query.riskLevel) {
    filters.push('risk_level = ?');
    params.push(req.query.riskLevel as string);
  }
  if (req.query.repository) {
    filters.push('repository LIKE ?');
    params.push(`%${req.query.repository as string}%`);
  }
  if (req.query.actorId) {
    filters.push('actor_id = ?');
    params.push(req.query.actorId as string);
  }
  if (req.query.search) {
    const term = `%${req.query.search as string}%`;
    filters.push('(actor_name LIKE ? OR action_type LIKE ? OR repository LIKE ? OR reasoning LIKE ?)');
    params.push(term, term, term, term);
  }

  const where = filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT * FROM action_events
    ${where}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset) as Record<string, unknown>[];

  const total = (db.prepare(`SELECT COUNT(*) as count FROM action_events ${where}`)
    .get(...params) as { count: number }).count;

  res.json({
    events: rows.map(rowToEvent),
    total,
    limit,
    offset,
  });
});

// ─── GET /api/events/stats ────────────────────────────────────────────────────

router.get('/stats', (_req: Request, res: Response) => {
  const db = getDb();

  const totals = db.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN decision = 'ALLOW'            THEN 1 ELSE 0 END) as allowed,
      SUM(CASE WHEN decision = 'BLOCK'            THEN 1 ELSE 0 END) as blocked,
      SUM(CASE WHEN decision = 'PENDING_APPROVAL' THEN 1 ELSE 0 END) as pending,
      SUM(CASE WHEN actor_type = 'AGENT'          THEN 1 ELSE 0 END) as agent_actions,
      SUM(CASE WHEN actor_type = 'HUMAN'          THEN 1 ELSE 0 END) as human_actions,
      SUM(CASE WHEN possible_ai_assisted = 1      THEN 1 ELSE 0 END) as suspicious_ai,
      AVG(CASE WHEN possible_ai_assisted = 1      THEN ai_confidence_score ELSE NULL END) as avg_ai_score
    FROM action_events
  `).get() as Record<string, number>;

  const recentAgents = db.prepare(`
    SELECT DISTINCT actor_id FROM action_events
    WHERE actor_type = 'AGENT'
    ORDER BY created_at DESC
    LIMIT 5
  `).all() as { actor_id: string }[];

  const stats: DashboardStats = {
    totalActions:         totals.total         ?? 0,
    allowedActions:       totals.allowed       ?? 0,
    blockedActions:       totals.blocked       ?? 0,
    pendingApprovals:     totals.pending       ?? 0,
    agentActions:         totals.agent_actions ?? 0,
    humanActions:         totals.human_actions ?? 0,
    recentAgentIds:       recentAgents.map((r) => r.actor_id),
    suspiciousAiActions:  totals.suspicious_ai ?? 0,
    avgAiConfidenceScore: Math.round(totals.avg_ai_score ?? 0),
  };

  res.json(stats);
});

// ─── GET /api/events/:id ──────────────────────────────────────────────────────

router.get('/:id', (req: Request, res: Response) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Event not found' });
    return;
  }

  res.json(rowToEvent(row));
});

export { router as eventsRouter };
