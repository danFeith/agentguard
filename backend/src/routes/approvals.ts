import { Router, Request, Response } from 'express';
import { getDb } from '../core/database';
import { emitEventUpdate, emitStatsUpdate } from '../core/socket';
import { rowToEvent } from '../utils/mapper';

const router = Router();

// ─── GET /api/approvals (pending queue) ───────────────────────────────────────

router.get('/', (_req: Request, res: Response) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM action_events
    WHERE decision = 'PENDING_APPROVAL'
    ORDER BY created_at ASC
  `).all() as Record<string, unknown>[];

  res.json(rows.map(rowToEvent));
});

// ─── GET /api/approvals/:id/status  (hook polling endpoint) ───────────────────
// Agents that received PENDING_APPROVAL from the hook poll here to learn the outcome.

router.get('/:id/status', (req: Request, res: Response) => {
  const db  = getDb();
  const row = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Event not found' });
    return;
  }

  const decision = row.decision as string;

  if (decision === 'PENDING_APPROVAL') {
    res.json({ status: 'pending', eventId: req.params.id });
    return;
  }

  if (decision === 'APPROVED') {
    res.json({ status: 'approved', eventId: req.params.id });
    return;
  }

  if (decision === 'REJECTED') {
    res.json({
      status:  'rejected',
      eventId: req.params.id,
      reason:  row.reasoning as string,
    });
    return;
  }

  res.json({ status: decision.toLowerCase(), eventId: req.params.id });
});

// ─── POST /api/approvals/:id/approve ─────────────────────────────────────────

router.post('/:id/approve', async (req: Request, res: Response) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Event not found' });
    return;
  }

  if (existing.decision !== 'PENDING_APPROVAL') {
    res.status(409).json({ error: `Event is not pending approval (current: ${existing.decision})` });
    return;
  }

  const approvedBy = (req.body as { approvedBy?: string }).approvedBy ?? 'admin';
  const now        = new Date().toISOString();

  db.prepare(`
    UPDATE action_events
    SET decision = 'APPROVED', approved_by = ?, approved_at = ?, updated_at = ?
    WHERE id = ?
  `).run(approvedBy, now, now, req.params.id);

  const updated = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;

  const event = rowToEvent(updated);
  emitEventUpdate(event);
  emitStatsUpdate();

  res.json(event);
});

// ─── POST /api/approvals/:id/reject ──────────────────────────────────────────

router.post('/:id/reject', async (req: Request, res: Response) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Event not found' });
    return;
  }

  if (existing.decision !== 'PENDING_APPROVAL') {
    res.status(409).json({ error: `Event is not pending approval (current: ${existing.decision})` });
    return;
  }

  const rejectedBy = (req.body as { rejectedBy?: string }).rejectedBy ?? 'admin';
  const now        = new Date().toISOString();

  db.prepare(`
    UPDATE action_events
    SET decision = 'REJECTED', approved_by = ?, approved_at = ?, updated_at = ?
    WHERE id = ?
  `).run(rejectedBy, now, now, req.params.id);

  const updated = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(req.params.id) as Record<string, unknown>;

  const event = rowToEvent(updated);
  emitEventUpdate(event);
  emitStatsUpdate();

  res.json(event);
});

export { router as approvalsRouter };
