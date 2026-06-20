/**
 * Centralized row-to-domain-object mapper.
 * All routes import rowToEvent from here so new fields only need to be added once.
 */

import type { ActionEvent, DetectionSignal } from '../core/types';

export function rowToEvent(row: Record<string, unknown>): ActionEvent {
  return {
    id:            row.id as string,
    actorId:       row.actor_id as string,
    actorName:     row.actor_name as string,
    actorType:     row.actor_type as ActionEvent['actorType'],
    repository:    row.repository as string,
    actionType:    row.action_type as string,
    payload:       JSON.parse(row.payload as string),
    riskScore:     row.risk_score as number,
    riskLevel:     row.risk_level as ActionEvent['riskLevel'],
    decision:      row.decision as ActionEvent['decision'],
    reasoning:     row.reasoning as string,
    matchedPolicy: (row.matched_policy as string) ?? null,
    approvedBy:    (row.approved_by as string) ?? null,
    approvedAt:    (row.approved_at as string) ?? null,
    // Behavioral detection
    possibleAiAssisted:  (row.possible_ai_assisted as number) === 1,
    aiConfidenceScore:   (row.ai_confidence_score as number) ?? 0,
    detectionSignals:    JSON.parse((row.detection_signals as string) ?? '[]') as DetectionSignal[],
    // GitHub-specific
    githubPrNumber:      (row.github_pr_number as number) ?? null,
    githubCommitSha:     (row.github_commit_sha as string) ?? null,
    githubStatusPosted:  (row.github_status_posted as number) === 1,
    createdAt:     row.created_at as string,
    updatedAt:     row.updated_at as string,
  };
}
