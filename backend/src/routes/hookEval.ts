/**
 * POST /api/hook-eval
 *
 * Central evaluation endpoint called by every AgentGuard adapter
 * (Claude Code hooks, shell wrappers, MCP server, etc.).
 *
 * Request body:
 * {
 *   hook_event_name: string,          // 'PreToolUse'
 *   tool_name:       string,          // 'Bash' | 'Write' | 'Edit' | 'mcp__...'
 *   tool_input:      unknown,         // raw tool input from Claude Code
 *   session_id:      string,
 *   agent_id:        string,          // 'claude-code' | 'cursor' | 'copilot'
 *   adapter_type:    string,          // 'claude-code-hooks' | 'shell-wrapper' | 'mcp'
 *   developer_id?:   string,          // 'dan@company.com' (best-effort)
 *   repository?:     string,          // 'owner/repo' (best-effort)
 *   cwd?:            string,
 * }
 *
 * Response (all outcomes):
 * {
 *   decision:     'ALLOW' | 'BLOCK' | 'PENDING_APPROVAL',
 *   reasoning:    string,
 *   risk_score:   number,
 *   risk_level:   string,
 *   event_id:     string,
 *   action_type?: string,             // present when a provider classified the event
 *   provider?:    string,
 *   // Only for PENDING_APPROVAL:
 *   approval_url?: string,
 *   poll_url?:     string,
 * }
 */

import { Router, Request, Response } from 'express';
import { v4 as uuidv4 }              from 'uuid';
import { getDb }                     from '../core/database';
import { policyEngine }              from '../policy/PolicyEngine';
import { detectionEngine }           from '../detection/BehavioralDetectionEngine';
import { emitNewEvent, emitStatsUpdate } from '../core/socket';
import { rowToEvent }                from '../utils/mapper';
import { providerRegistry }          from '../providers/ProviderRegistry';
import type { Policy }               from '../core/types';
import type { HookContext }          from '../providers/ProviderInterface';
import type { RecentEvent }          from '../detection/BehavioralDetectionEngine';

const router = Router();

// ─── POST /api/hook-eval ──────────────────────────────────────────────────────

router.post('/', async (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;

  // ── Extract fields ─────────────────────────────────────────────────────────
  const hookEventName = (body.hook_event_name as string) ?? 'PreToolUse';
  const toolName      = (body.tool_name      as string) ?? '';
  const toolInput     = body.tool_input;
  const sessionId     = (body.session_id     as string) ?? uuidv4();
  const agentId       = (body.agent_id       as string) ?? 'unknown-agent';
  const adapterType   = (body.adapter_type   as string) ?? 'unknown';
  const developerId   = (body.developer_id   as string | undefined);
  const repository    = (body.repository     as string | undefined) ?? '';
  const cwd           = (body.cwd            as string | undefined);

  // Actor identity: prefer developer email, fall back to agent+session
  const actorId   = developerId ?? `${agentId}@${sessionId.slice(0, 8)}`;
  const actorName = developerId
    ? `${developerId} via ${agentId}`
    : agentId;

  const context: HookContext = {
    toolName, toolInput, sessionId,
    agentId, adapterType: adapterType as HookContext['adapterType'],
    developerId, repository: repository || undefined, cwd,
  };

  // ── Agent registry: auto-discover + kill switch ────────────────────────────
  const db  = getDb();
  const now = new Date().toISOString();

  // First call from this agent? Register it. Otherwise update activity.
  db.prepare(`
    INSERT OR IGNORE INTO agents (id, adapter_type, enabled, first_seen, last_seen, event_count)
    VALUES (?, ?, 1, ?, ?, 0)
  `).run(agentId, adapterType, now, now);

  db.prepare(`
    UPDATE agents SET last_seen = ?, event_count = event_count + 1, adapter_type = ?
    WHERE id = ?
  `).run(now, adapterType, agentId);

  const agentRow = db.prepare('SELECT enabled FROM agents WHERE id = ?')
    .get(agentId) as { enabled: number } | undefined;

  if (agentRow?.enabled === 0) {
    console.log(`[HookEval] BLOCKED — agent "${agentId}" is disabled`);
    res.json({
      decision:   'BLOCK',
      reasoning:  `Agent "${agentId}" has been disabled by an administrator. Contact your security team to re-enable it.`,
      risk_score: 100,
      risk_level: 'CRITICAL',
      event_id:   null,
    });
    return;
  }

  // ── Classify via provider registry ────────────────────────────────────────
  const classified = providerRegistry.classify(context);

  if (!classified) {
    // No provider recognised this event — fast-path ALLOW with no DB write
    // (keeps latency near-zero for the vast majority of benign tool calls)
    res.json({
      decision:   'ALLOW',
      reasoning:  'No provider matched this tool call — permitted by default.',
      risk_score: 0,
      risk_level: 'LOW',
      event_id:   null,
    });
    return;
  }

  const { actionType, provider, payload } = classified;
  const resolvedRepo = classified.resource ?? repository ?? 'unknown/unknown';

  // ── Check for recent human approval (retry-after-approval flow) ───────────
  // When an agent retries an action that a human already approved in the
  // dashboard (within the last 10 minutes), allow it without re-evaluating.
  const APPROVAL_WINDOW_MINUTES = 10;
  const approvalCutoff = new Date(Date.now() - APPROVAL_WINDOW_MINUTES * 60_000).toISOString();

  const recentApproval = db.prepare(`
    SELECT id FROM action_events
    WHERE actor_id   = ?
      AND action_type = ?
      AND decision    = 'APPROVED'
      AND updated_at  > ?
    ORDER BY updated_at DESC LIMIT 1
  `).get(actorId, actionType, approvalCutoff) as Record<string, unknown> | undefined;

  if (recentApproval) {
    console.log(`[HookEval] ${actorId} → ${actionType} — retry allowed (human approved event ${recentApproval.id})`);
    res.json({
      decision:    'ALLOW',
      reasoning:   `Action was approved by a human administrator within the last ${APPROVAL_WINDOW_MINUTES} minutes (event ${recentApproval.id}).`,
      risk_score:  0,
      risk_level:  'LOW',
      event_id:    recentApproval.id,
      action_type: actionType,
      provider,
    });
    return;
  }

  // ── Load active policies ───────────────────────────────────────────────────
  const policyRows = db.prepare(
    'SELECT * FROM policies WHERE enabled = 1 ORDER BY priority DESC'
  ).all() as Record<string, unknown>[];

  const policies: Policy[] = policyRows.map((r) => ({
    id:            r.id            as string,
    name:          r.name          as string,
    description:   r.description   as string,
    actionPattern: r.action_pattern as string,
    actorType:     r.actor_type     as Policy['actorType'],
    riskThreshold: r.risk_threshold as number,
    decision:      r.decision       as Policy['decision'],
    enabled:       (r.enabled as number) === 1,
    priority:      r.priority       as number,
    createdAt:     r.created_at     as string,
  }));

  // ── Recent events for behavioral analysis ─────────────────────────────────
  const windowStart = new Date(Date.now() - 5 * 60_000).toISOString();
  const recentRows  = db.prepare(`
    SELECT actor_id as actorId, action_type as actionType, repository, created_at as createdAt
    FROM action_events
    WHERE actor_id = ? AND created_at > ?
    ORDER BY created_at DESC LIMIT 30
  `).all(actorId, windowStart) as unknown as RecentEvent[];

  // ── Behavioral detection ───────────────────────────────────────────────────
  const detection = detectionEngine.analyze({
    actionType,
    actorId,
    actorType:           'AGENT',
    repository:          resolvedRepo,
    payload,
    agentIdentityHeader: agentId,
    recentEvents:        recentRows,
  });

  // ── Policy evaluation ──────────────────────────────────────────────────────
  const evalResult = policyEngine.evaluate(
    actionType, 'AGENT', payload, policies, classified.riskScoreHint
  );

  // ── Persist event ──────────────────────────────────────────────────────────
  const id  = uuidv4();

  // For PENDING_APPROVAL we store the full hook context so it can be
  // shown in the dashboard and executed or dismissed by a human.
  const pendingRequest = evalResult.decision === 'PENDING_APPROVAL'
    ? JSON.stringify({ tool_name: toolName, tool_input: toolInput, agent_id: agentId, cwd })
    : null;

  db.prepare(`
    INSERT INTO action_events (
      id, actor_id, actor_name, actor_type, repository, action_type, payload,
      risk_score, risk_level, decision, reasoning, matched_policy,
      possible_ai_assisted, ai_confidence_score, detection_signals,
      github_pr_number, github_commit_sha, github_status_posted,
      pending_request, proxy_response,
      approved_by, approved_at, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,0,?,NULL,NULL,NULL,?,?)
  `).run(
    id, actorId, actorName, 'AGENT', resolvedRepo, actionType,
    JSON.stringify({ ...payload, _provider: provider, _agentId: agentId, _adapterType: adapterType }),
    evalResult.riskScore, evalResult.riskLevel, evalResult.decision,
    evalResult.reasoning, evalResult.matchedPolicyId,
    detection.possibleAiAssisted ? 1 : 0,
    detection.confidenceScore,
    JSON.stringify(detection.signals),
    pendingRequest,
    now, now,
  );

  // ── Emit real-time update ──────────────────────────────────────────────────
  const row = db.prepare('SELECT * FROM action_events WHERE id = ?')
    .get(id) as Record<string, unknown>;
  emitNewEvent(rowToEvent(row));
  emitStatsUpdate();

  console.log(
    `[HookEval] ${actorId} (${agentId}/${adapterType}) → ${actionType} on ${resolvedRepo} → ${evalResult.decision}`
  );

  // ── Build response ─────────────────────────────────────────────────────────
  const baseResponse = {
    decision:    evalResult.decision,
    reasoning:   evalResult.reasoning,
    risk_score:  evalResult.riskScore,
    risk_level:  evalResult.riskLevel,
    event_id:    id,
    action_type: actionType,
    provider,
  };

  if (evalResult.decision === 'ALLOW') {
    res.json(baseResponse);
    return;
  }

  if (evalResult.decision === 'BLOCK') {
    res.json(baseResponse);
    return;
  }

  if (evalResult.decision === 'PENDING_APPROVAL') {
    const dashboardUrl = (process.env.DASHBOARD_URL ?? 'http://localhost:3000').replace(/\/$/, '');
    const backendUrl   = (process.env.BACKEND_URL   ?? 'http://localhost:3001').replace(/\/$/, '');
    res.json({
      ...baseResponse,
      approval_url: `${dashboardUrl}/#/approvals`,
      poll_url:     `${backendUrl}/api/approvals/${id}/status`,
    });
    return;
  }

  res.status(500).json({ error: 'Unexpected governance state' });
});

export { router as hookEvalRouter };
