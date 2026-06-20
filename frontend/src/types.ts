export type ActorType = 'HUMAN' | 'AGENT';
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type Decision  = 'ALLOW' | 'BLOCK' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export type SuspicionLevel = 'none' | 'low' | 'medium' | 'high' | 'critical';

export interface DetectionSignal {
  type: string;
  description: string;
  weight: number;
}

export interface ActionEvent {
  id:            string;
  actorId:       string;
  actorName:     string;
  actorType:     ActorType;
  repository:    string;
  actionType:    string;
  payload:       Record<string, unknown>;
  riskScore:     number;
  riskLevel:     RiskLevel;
  decision:      Decision;
  reasoning:     string;
  matchedPolicy: string | null;
  approvedBy:    string | null;
  approvedAt:    string | null;

  // Behavioral AI detection
  possibleAiAssisted:  boolean;
  aiConfidenceScore:   number;        // 0–100
  detectionSignals:    DetectionSignal[];

  // GitHub-specific (populated from real webhooks)
  githubPrNumber:      number | null;
  githubCommitSha:     string | null;
  githubStatusPosted:  boolean;

  createdAt: string;
  updatedAt: string;
}

export interface Policy {
  id:            string;
  name:          string;
  description:   string;
  actionPattern: string;
  actorType:     ActorType | 'ANY';
  riskThreshold: number;
  decision:      'ALLOW' | 'BLOCK' | 'REQUIRE_APPROVAL';
  enabled:       boolean;
  priority:      number;
  createdAt:     string;
}

export interface DashboardStats {
  totalActions:         number;
  allowedActions:       number;
  blockedActions:       number;
  pendingApprovals:     number;
  agentActions:         number;
  humanActions:         number;
  recentAgentIds:       string[];
  // AI detection
  suspiciousAiActions:  number;
  avgAiConfidenceScore: number;
}

export interface EventsResponse {
  events: ActionEvent[];
  total:  number;
  limit:  number;
  offset: number;
}

// ─── Custom Providers ─────────────────────────────────────────────────────────

export interface ProviderRule {
  pattern:      string;   // regex matched against the Bash command
  actionType:   string;   // governed action type emitted on match
  riskScore:    number;   // 0–100
  description?: string;
}

export interface CustomProvider {
  id:            string;
  name:          string;
  description:   string;
  enabled:       boolean;
  shellCommands: string[];   // CLI tools that gate rule evaluation
  rules:         ProviderRule[];
  createdAt:     string;
  updatedAt:     string;
  type:          'builtin' | 'custom';
}

// ─── Agent Identity ───────────────────────────────────────────────────────────
// Agents are auto-registered on first contact with AgentGuard.
// No manual registration needed — they appear as they connect.

export interface Agent {
  id:          string;   // the agent_id string (e.g. "claude-code")
  adapterType: string;   // "claude-code-hooks" | "shell-wrapper" | etc.
  enabled:     boolean;  // kill switch
  firstSeen:   string;   // ISO timestamp
  lastSeen:    string;   // ISO timestamp
  eventCount:  number;   // total hook calls processed
}
