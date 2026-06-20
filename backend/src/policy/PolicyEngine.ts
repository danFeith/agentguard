import { minimatch } from 'minimatch';
import type {
  ActionEvent,
  ActorType,
  Decision,
  Policy,
  PolicyEvalResult,
  RiskLevel,
} from '../core/types';

// ─── Base Risk Scores by Action Type ─────────────────────────────────────────

const ACTION_RISK_SCORES: Record<string, number> = {
  pr_comment:                  15,
  issue_comment:               15,
  pr_review_comment:           20,
  pr_create:                   25,
  pr_close:                    35,
  code_push:                   40,
  pr_approve:                  55,
  workflow_run:                55,
  webhook_create:              60,
  credential_request_github:   60,
  branch_delete:               70,
  pr_merge:                    80,
  credential_request:          65,  // generic credential request
  credential_request_postgres: 80,  // database — high risk
  repo_settings:               85,
  credential_request_aws:      90,  // cloud infra — critical
  force_push:                  92,
  secret_access:               97,
};

const DEFAULT_RISK_SCORE = 40;

// ─── Actor Type Modifier ──────────────────────────────────────────────────────
// AGENT actions carry extra risk because they lack human judgment.

const ACTOR_RISK_BONUS: Record<ActorType, number> = {
  AGENT: 12,
  HUMAN: 0,
};

// ─── Risk Level Thresholds ────────────────────────────────────────────────────

function getRiskLevel(score: number): RiskLevel {
  if (score >= 80) return 'CRITICAL';
  if (score >= 60) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

// ─── Policy Engine ────────────────────────────────────────────────────────────

export class PolicyEngine {
  /**
   * Evaluate a (not-yet-persisted) action against the provided policies.
   * Returns the enforcement decision, risk metadata, and reasoning.
   */
  evaluate(
    actionType: string,
    actorType: ActorType,
    _payload: Record<string, unknown>,
    policies: Policy[],
    baseRiskOverride?: number
  ): PolicyEvalResult {
    // 1. Calculate risk score
    // baseRiskOverride is set by custom (DB-backed) providers so their rule's
    // risk score is used instead of the built-in ACTION_RISK_SCORES map.
    const baseScore = baseRiskOverride ?? ACTION_RISK_SCORES[actionType] ?? DEFAULT_RISK_SCORE;
    const bonus = ACTOR_RISK_BONUS[actorType];
    const riskScore = Math.min(100, baseScore + bonus);
    const riskLevel = getRiskLevel(riskScore);

    // 2. Find matching policies sorted by priority (highest first)
    const matchingPolicies = policies
      .filter((p) => p.enabled && this.matchesPolicy(actionType, actorType, riskScore, p))
      .sort((a, b) => b.priority - a.priority);

    // 3. Apply highest-priority matching policy
    if (matchingPolicies.length > 0) {
      const policy = matchingPolicies[0];
      const decision = this.policyDecisionToDecision(policy.decision);
      return {
        decision,
        riskScore,
        riskLevel,
        reasoning: this.buildReasoning(actionType, actorType, riskScore, policy),
        matchedPolicyId: policy.id,
        matchedPolicyName: policy.name,
      };
    }

    // 4. Default fallback — no explicit policy matched
    const fallbackDecision = this.defaultDecision(riskScore, actorType);
    return {
      decision: fallbackDecision,
      riskScore,
      riskLevel,
      reasoning: this.defaultReasoning(actionType, actorType, riskScore, fallbackDecision),
      matchedPolicyId: null,
      matchedPolicyName: null,
    };
  }

  private matchesPolicy(
    actionType: string,
    actorType: ActorType,
    riskScore: number,
    policy: Policy
  ): boolean {
    // Check actor type
    if (policy.actorType !== 'ANY' && policy.actorType !== actorType) return false;

    // Check action pattern (glob or exact)
    const actionMatches =
      policy.actionPattern === '*' ||
      policy.actionPattern === actionType ||
      minimatch(actionType, policy.actionPattern);

    if (!actionMatches) return false;

    // Check risk threshold (0 means always match on pattern alone)
    if (policy.riskThreshold > 0 && riskScore < policy.riskThreshold) return false;

    return true;
  }

  private policyDecisionToDecision(policyDecision: Policy['decision']): Decision {
    switch (policyDecision) {
      case 'ALLOW': return 'ALLOW';
      case 'BLOCK': return 'BLOCK';
      case 'REQUIRE_APPROVAL': return 'PENDING_APPROVAL';
    }
  }

  private defaultDecision(riskScore: number, actorType: ActorType): Decision {
    if (riskScore >= 85) return 'BLOCK';
    if (riskScore >= 60 && actorType === 'AGENT') return 'PENDING_APPROVAL';
    if (riskScore >= 80) return 'PENDING_APPROVAL';
    return 'ALLOW';
  }

  private buildReasoning(
    actionType: string,
    actorType: ActorType,
    riskScore: number,
    policy: Policy
  ): string {
    const parts: string[] = [
      `Policy "${policy.name}" matched (priority ${policy.priority}).`,
      `Action "${actionType}" by ${actorType} actor carries a risk score of ${riskScore}/100.`,
    ];

    if (policy.decision === 'BLOCK') {
      parts.push('This action is explicitly blocked — it will not proceed.');
    } else if (policy.decision === 'REQUIRE_APPROVAL') {
      parts.push('A human administrator must approve or reject this action before it proceeds.');
    } else {
      parts.push('Action is explicitly permitted by policy.');
    }

    return parts.join(' ');
  }

  private defaultReasoning(
    actionType: string,
    actorType: ActorType,
    riskScore: number,
    decision: Decision
  ): string {
    const base = `No explicit policy matched. Action "${actionType}" by ${actorType} scored ${riskScore}/100.`;

    switch (decision) {
      case 'BLOCK':
        return `${base} Automatically blocked — risk score exceeds the critical threshold.`;
      case 'PENDING_APPROVAL':
        return `${base} Escalated for human approval — agent action exceeds medium-risk threshold.`;
      default:
        return `${base} Action permitted by default.`;
    }
  }

  /**
   * Returns the current risk breakdown for an action (used for display / simulation).
   */
  getRiskBreakdown(actionType: string, actorType: ActorType): {
    baseScore: number;
    actorBonus: number;
    finalScore: number;
    riskLevel: RiskLevel;
    actionExists: boolean;
  } {
    const baseScore = ACTION_RISK_SCORES[actionType] ?? DEFAULT_RISK_SCORE;
    const actorBonus = ACTOR_RISK_BONUS[actorType];
    const finalScore = Math.min(100, baseScore + actorBonus);
    return {
      baseScore,
      actorBonus,
      finalScore,
      riskLevel: getRiskLevel(finalScore),
      actionExists: actionType in ACTION_RISK_SCORES,
    };
  }

  /** All known action types with their base risk scores */
  getKnownActions(): Array<{ actionType: string; baseRiskScore: number; riskLevel: RiskLevel }> {
    return Object.entries(ACTION_RISK_SCORES).map(([actionType, score]) => ({
      actionType,
      baseRiskScore: score,
      riskLevel: getRiskLevel(score),
    }));
  }
}

// Singleton instance
export const policyEngine = new PolicyEngine();

// Export for use in building ActionEvent from evaluation result
export function buildActionEvent(
  partial: Omit<ActionEvent, 'riskScore' | 'riskLevel' | 'decision' | 'reasoning' | 'matchedPolicy'>,
  result: PolicyEvalResult
): ActionEvent {
  return {
    ...partial,
    riskScore: result.riskScore,
    riskLevel: result.riskLevel,
    decision: result.decision,
    reasoning: result.reasoning,
    matchedPolicy: result.matchedPolicyId,
  };
}
