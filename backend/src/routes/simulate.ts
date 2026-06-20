/**
 * Simulation endpoint — lets local scripts and the demo scenario inject
 * action events without needing a real GitHub webhook or App.
 *
 * POST /api/simulate
 * {
 *   "actorId":    "claude-dev-agent",
 *   "actorName":  "Claude Dev Agent",
 *   "actorType":  "AGENT",
 *   "repository": "acme-corp/backend-api",
 *   "actionType": "pr_merge",
 *   "payload":    { "prNumber": 42, "prTitle": "Add payment processing" }
 * }
 */

import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../core/database';
import { policyEngine } from '../policy/PolicyEngine';
import { detectionEngine } from '../detection/BehavioralDetectionEngine';
import { emitNewEvent, emitStatsUpdate } from '../core/socket';
import { rowToEvent } from '../utils/mapper';
import type { Policy, SimulateRequest } from '../core/types';
import type { RecentEvent } from '../detection/BehavioralDetectionEngine';

const router = Router();

router.post('/', (req: Request, res: Response) => {
  const body = req.body as SimulateRequest;

  // ── Validate required fields ─────────────────────────────────────────────
  const { actorId, actorName, actorType, repository, actionType } = body;
  if (!actorId || !actorName || !actorType || !repository || !actionType) {
    res.status(400).json({
      error: 'actorId, actorName, actorType, repository, and actionType are required',
    });
    return;
  }

  if (!['HUMAN', 'AGENT'].includes(actorType)) {
    res.status(400).json({ error: 'actorType must be HUMAN or AGENT' });
    return;
  }

  const db = getDb();

  // ── Load current policies ────────────────────────────────────────────────
  const policyRows = db.prepare(
    'SELECT * FROM policies WHERE enabled = 1 ORDER BY priority DESC'
  ).all() as Record<string, unknown>[];

  const policies: Policy[] = policyRows.map((r) => ({
    id:            r.id as string,
    name:          r.name as string,
    description:   r.description as string,
    actionPattern: r.action_pattern as string,
    actorType:     r.actor_type as Policy['actorType'],
    riskThreshold: r.risk_threshold as number,
    decision:      r.decision as Policy['decision'],
    enabled:       (r.enabled as number) === 1,
    priority:      r.priority as number,
    createdAt:     r.created_at as string,
  }));

  // ── Recent events for behavioral detection ────────────────────────────────
  const windowStart = new Date(Date.now() - 5 * 60_000).toISOString();
  const recentRows = db.prepare(`
    SELECT actor_id as actorId, action_type as actionType, repository, created_at as createdAt
    FROM action_events
    WHERE actor_id = ? AND created_at > ?
    ORDER BY created_at DESC LIMIT 30
  `).all(actorId, windowStart) as unknown as RecentEvent[];

  // ── Behavioral detection ──────────────────────────────────────────────────
  const detection = detectionEngine.analyze({
    actionType,
    actorId,
    actorType,
    repository,
    payload:      body.payload ?? {},
    recentEvents: recentRows,
  });

  // ── Evaluate against policy engine ───────────────────────────────────────
  const result = policyEngine.evaluate(actionType, actorType, body.payload ?? {}, policies);

  // ── Persist event ────────────────────────────────────────────────────────
  const now = new Date().toISOString();
  const id  = uuidv4();

  db.prepare(`
    INSERT INTO action_events (
      id, actor_id, actor_name, actor_type, repository, action_type, payload,
      risk_score, risk_level, decision, reasoning, matched_policy,
      possible_ai_assisted, ai_confidence_score, detection_signals,
      github_pr_number, github_commit_sha, github_status_posted,
      approved_by, approved_at, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,NULL,NULL,?,?)
  `).run(
    id, actorId, actorName, actorType, repository, actionType,
    JSON.stringify(body.payload ?? {}),
    result.riskScore, result.riskLevel, result.decision, result.reasoning,
    result.matchedPolicyId,
    detection.possibleAiAssisted ? 1 : 0,
    detection.confidenceScore,
    JSON.stringify(detection.signals),
    null, // github_pr_number — not available in simulation
    null, // github_commit_sha — not available in simulation
    now, now
  );

  // ── Emit realtime update ─────────────────────────────────────────────────
  const row = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(id) as Record<string, unknown>;
  const event = rowToEvent(row);
  emitNewEvent(event);
  emitStatsUpdate();

  // ── Respond with decision ────────────────────────────────────────────────
  res.status(201).json({
    eventId:            id,
    decision:           result.decision,
    riskScore:          result.riskScore,
    riskLevel:          result.riskLevel,
    reasoning:          result.reasoning,
    matchedPolicyId:    result.matchedPolicyId,
    matchedPolicyName:  result.matchedPolicyName,
    possibleAiAssisted: detection.possibleAiAssisted,
    aiConfidenceScore:  detection.confidenceScore,
    detectionSignals:   detection.signals,
    event,
  });
});

// ─── GET /api/simulate/actions — list known action types + risk scores ────────

router.get('/actions', (_req: Request, res: Response) => {
  res.json(policyEngine.getKnownActions());
});

export { router as simulateRouter };
