// ─── Core Domain Types ────────────────────────────────────────────────────────

export type ActorType = 'HUMAN' | 'AGENT';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type Decision =
  | 'ALLOW'
  | 'BLOCK'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED';

// ─── Behavioral Detection ─────────────────────────────────────────────────────

export interface DetectionSignal {
  type: string;
  description: string;
  weight: number;
}

// ─── Action Event ─────────────────────────────────────────────────────────────

export interface ActionEvent {
  id: string;
  actorId: string;
  actorName: string;
  actorType: ActorType;
  repository: string;
  actionType: string;
  payload: Record<string, unknown>;
  riskScore: number;
  riskLevel: RiskLevel;
  decision: Decision;
  reasoning: string;
  matchedPolicy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;

  // Behavioral detection results
  possibleAiAssisted: boolean;
  aiConfidenceScore: number;        // 0–100
  detectionSignals: DetectionSignal[];

  // GitHub-specific (populated from real webhooks)
  githubPrNumber: number | null;
  githubCommitSha: string | null;
  githubStatusPosted: boolean;

  createdAt: string;
  updatedAt: string;
}

// ─── Policy ───────────────────────────────────────────────────────────────────

export interface Policy {
  id: string;
  name: string;
  description: string;
  /** Glob pattern or exact match for actionType, e.g. "pr_*" or "force_push" */
  actionPattern: string;
  /** Which actor type this policy applies to — or 'ANY' */
  actorType: ActorType | 'ANY';
  /** Minimum risk score for this policy to trigger; 0 = always match on pattern */
  riskThreshold: number;
  decision: 'ALLOW' | 'BLOCK' | 'REQUIRE_APPROVAL';
  enabled: boolean;
  /** Higher priority wins when multiple policies match */
  priority: number;
  createdAt: string;
}

// ─── Policy Evaluation Result ─────────────────────────────────────────────────

export interface PolicyEvalResult {
  decision: Decision;
  riskScore: number;
  riskLevel: RiskLevel;
  reasoning: string;
  matchedPolicyId: string | null;
  matchedPolicyName: string | null;
}

// ─── Connector Interface (extensible for future connectors) ───────────────────

export interface ActorInfo {
  id: string;
  name: string;
  type: ActorType;
}

export interface ParsedAction {
  actorId: string;
  actorName: string;
  actorType: ActorType;
  repository: string;
  actionType: string;
  payload: Record<string, unknown>;
  // Populated by connectors that support PR events
  githubPrNumber?: number;
  githubCommitSha?: string;
}

// ─── Dashboard Stats ──────────────────────────────────────────────────────────

export interface DashboardStats {
  totalActions: number;
  allowedActions: number;
  blockedActions: number;
  pendingApprovals: number;
  agentActions: number;
  humanActions: number;
  recentAgentIds: string[];
  // AI detection
  suspiciousAiActions: number;
  avgAiConfidenceScore: number;
}

// ─── Agent Identity ───────────────────────────────────────────────────────────

export interface Agent {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

// ─── Issued Credentials ───────────────────────────────────────────────────────

export interface IssuedCredential {
  id: string;
  agentId: string;
  agentName: string;
  service: string;
  scope: string;
  tokenHash: string;
  expiresAt: string;
  revoked: boolean;
  revokedAt: string | null;
  revokedBy: string | null;
  decision: Decision;
  riskScore: number;
  approvedBy: string | null;
  createdAt: string;
}

export interface CredentialResponse {
  status: 'issued' | 'blocked' | 'pending_approval' | 'agent_not_found' | 'agent_disabled' | 'service_unavailable';
  credentialId?: string;
  /** Only present when status === 'issued' */
  token?: string;
  expiresAt?: string;
  reasoning: string;
  riskScore: number;
  pollUrl?: string;
}

// ─── Simulation Request ───────────────────────────────────────────────────────

export interface SimulateRequest {
  actorId: string;
  actorName: string;
  actorType: ActorType;
  repository: string;
  actionType: string;
  payload?: Record<string, unknown>;
}
