/**
 * BehavioralDetectionEngine
 *
 * Detects suspicious AI-assisted operational behavior using behavioral signals.
 *
 * IMPORTANT: This is NOT guaranteed AI detection.
 * It surfaces patterns consistent with automated/AI-driven activity.
 * The output is a probabilistic "AI-assisted suspicion score", not a binary verdict.
 *
 * Signals analyzed:
 *   1. Explicit agent identity header / credential
 *   2. Action velocity spike (rapid sequential actions)
 *   3. Approve → merge sequence within a short window
 *   4. Rapid PR lifecycle (open → approve → merge in < 5 min)
 *   5. Repetitive comment posting
 *   6. Automated action chains (diverse action types, same actor, short window)
 *   7. Off-hours automation patterns
 */

export type SignalType =
  | 'EXPLICIT_AGENT_IDENTITY'
  | 'VELOCITY_SPIKE'
  | 'APPROVE_MERGE_SEQUENCE'
  | 'RAPID_PR_LIFECYCLE'
  | 'REPETITIVE_COMMENTS'
  | 'AUTOMATED_ACTION_CHAIN'
  | 'OFF_HOURS_AUTOMATION';

export interface DetectionSignal {
  type: SignalType;
  description: string;
  weight: number;
}

export interface DetectionResult {
  possibleAiAssisted: boolean;
  confidenceScore: number;    // 0–100
  signals: DetectionSignal[];
  explanation: string;
}

export interface RecentEvent {
  actorId: string;
  actionType: string;
  repository: string;
  createdAt: string;
}

export type SuspicionLevel = 'none' | 'low' | 'medium' | 'high' | 'critical';

export function getSuspicionLevel(score: number): SuspicionLevel {
  if (score >= 80) return 'critical';
  if (score >= 60) return 'high';
  if (score >= 35) return 'medium';
  if (score >= 10) return 'low';
  return 'none';
}

export function getSuspicionLabel(score: number): string {
  const level = getSuspicionLevel(score);
  const labels: Record<SuspicionLevel, string> = {
    none:     'No Suspicion',
    low:      'Low Suspicion',
    medium:   'Possible AI-Assisted',
    high:     'Likely AI-Assisted',
    critical: 'Suspicious AI Behavior',
  };
  return labels[level];
}

// ─── Engine ───────────────────────────────────────────────────────────────────

export class BehavioralDetectionEngine {
  /**
   * Analyze a single incoming action in the context of recent activity.
   * Returns a detection result with confidence score and individual signals.
   */
  analyze(params: {
    actionType: string;
    actorId: string;
    actorType: 'HUMAN' | 'AGENT';
    repository: string;
    payload: Record<string, unknown>;
    agentIdentityHeader?: string;
    recentEvents: RecentEvent[];
  }): DetectionResult {
    const { actionType, actorId, actorType, repository, payload, agentIdentityHeader, recentEvents } = params;
    const now = Date.now();
    const signals: DetectionSignal[] = [];

    // ── Signal 1: Explicit agent identity ─────────────────────────────────────
    if (agentIdentityHeader || actorType === 'AGENT') {
      const source = agentIdentityHeader
        ? `x-agent-identity: "${agentIdentityHeader}"`
        : 'actor registered as AGENT identity';
      signals.push({
        type: 'EXPLICIT_AGENT_IDENTITY',
        description: `Explicit AI agent marker present — ${source}`,
        weight: 80,
      });
    }

    // ── Signal 2: Velocity spike ───────────────────────────────────────────────
    // 3+ actions from the same actor within the last 60 seconds
    const last60sEvents = recentEvents.filter(
      (e) => e.actorId === actorId && now - new Date(e.createdAt).getTime() < 60_000
    );
    if (last60sEvents.length >= 3) {
      const bonus = Math.min((last60sEvents.length - 3) * 5, 20);
      signals.push({
        type: 'VELOCITY_SPIKE',
        description: `${last60sEvents.length + 1} actions in the last 60 seconds — abnormal velocity for human activity`,
        weight: 30 + bonus,
      });
    }

    // ── Signal 3: Approve → merge sequence ────────────────────────────────────
    // PR merge following a PR approval from the same actor within 2 minutes
    if (actionType === 'pr_merge') {
      const recentApproval = recentEvents.find(
        (e) =>
          e.actorId === actorId &&
          e.actionType === 'pr_approve' &&
          e.repository === repository &&
          now - new Date(e.createdAt).getTime() < 180_000 // 3 min window
      );
      if (recentApproval) {
        const deltaS = Math.round((now - new Date(recentApproval.createdAt).getTime()) / 1000);
        signals.push({
          type: 'APPROVE_MERGE_SEQUENCE',
          description: `PR approved and merge initiated ${deltaS}s later — approve+merge sequence is a strong AI automation indicator`,
          weight: 50,
        });
      }
    }

    // ── Signal 4: Rapid PR lifecycle ──────────────────────────────────────────
    // PR created, approved, and merged within 5 minutes
    if (actionType === 'pr_merge') {
      const prCreate = recentEvents.find(
        (e) =>
          e.actorId === actorId &&
          e.actionType === 'pr_create' &&
          e.repository === repository &&
          now - new Date(e.createdAt).getTime() < 300_000 // 5 min window
      );
      if (prCreate) {
        const ageMin = Math.round((now - new Date(prCreate.createdAt).getTime()) / 60_000);
        signals.push({
          type: 'RAPID_PR_LIFECYCLE',
          description: `PR created ${ageMin} minute(s) ago — extremely rapid lifecycle inconsistent with human review`,
          weight: 40,
        });
      }
    }

    // ── Signal 5: Repetitive comments ─────────────────────────────────────────
    // 3+ comments from same actor within 2 minutes
    if (actionType === 'pr_comment' || actionType === 'issue_comment') {
      const recentComments = recentEvents.filter(
        (e) =>
          e.actorId === actorId &&
          (e.actionType === 'pr_comment' || e.actionType === 'issue_comment') &&
          now - new Date(e.createdAt).getTime() < 120_000
      );
      if (recentComments.length >= 2) {
        signals.push({
          type: 'REPETITIVE_COMMENTS',
          description: `${recentComments.length + 1} comments in 2 minutes — rapid comment posting pattern typical of automated agents`,
          weight: 20,
        });
      }
    }

    // ── Signal 6: Automated action chain ──────────────────────────────────────
    // Multiple *different* action types from the same actor within 30 seconds
    const last30sActions = recentEvents
      .filter((e) => e.actorId === actorId && now - new Date(e.createdAt).getTime() < 30_000)
      .map((e) => e.actionType);
    const uniqueActionTypes = new Set([...last30sActions, actionType]);
    if (uniqueActionTypes.size >= 3) {
      signals.push({
        type: 'AUTOMATED_ACTION_CHAIN',
        description: `${uniqueActionTypes.size} different action types (${[...uniqueActionTypes].join(', ')}) executed within 30 seconds`,
        weight: 25,
      });
    }

    // ── Signal 7: Off-hours automation ────────────────────────────────────────
    const hour = new Date().getHours();
    if (hour < 6 || hour >= 23) {
      signals.push({
        type: 'OFF_HOURS_AUTOMATION',
        description: `Action performed at ${hour}:00 — outside typical working hours`,
        weight: 10,
      });
    }

    // ── Score ─────────────────────────────────────────────────────────────────
    const rawScore = signals.reduce((sum, s) => sum + s.weight, 0);
    const confidenceScore = Math.min(100, rawScore);
    const possibleAiAssisted = confidenceScore >= 35;

    return {
      possibleAiAssisted,
      confidenceScore,
      signals,
      explanation: this.buildExplanation(signals, confidenceScore),
    };
  }

  private buildExplanation(signals: DetectionSignal[], score: number): string {
    if (signals.length === 0) {
      return 'No suspicious behavioral signals detected. Action appears consistent with normal human activity.';
    }
    const level = getSuspicionLabel(score);
    const topSignal = [...signals].sort((a, b) => b.weight - a.weight)[0];
    return `${level} (${score}/100). Primary indicator: ${topSignal.description}`;
  }
}

export const detectionEngine = new BehavioralDetectionEngine();
