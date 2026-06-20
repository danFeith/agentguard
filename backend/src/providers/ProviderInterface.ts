/**
 * AgentGuard Provider Interface
 *
 * Every third-party integration (GitHub, AWS, Kubernetes, …) implements this
 * interface. The ProviderRegistry uses it to classify tool calls without
 * knowing anything about the underlying service.
 *
 * Adding a new third party = one new file that implements AgentGuardProvider.
 * No changes needed anywhere else.
 */

// ─── Inbound context from the hook event ──────────────────────────────────────

export interface HookContext {
  /** MCP / built-in tool name: 'Bash', 'Write', 'Edit', 'mcp__github__...' */
  toolName: string;
  /** Raw tool input (shape depends on toolName) */
  toolInput: unknown;
  /** Unique Claude Code session identifier */
  sessionId: string;
  /** Which AI agent fired this event: 'claude-code', 'cursor', 'copilot' */
  agentId: string;
  /** Adapter type used to capture this event */
  adapterType: 'claude-code-hooks' | 'shell-wrapper' | 'mcp';
  /** Developer email from git config (best-effort) */
  developerId?: string;
  /** Resolved 'owner/repo' from git remote in cwd (best-effort) */
  repository?: string;
  /** Working directory at time of tool call */
  cwd?: string;
}

// ─── Outbound classification result ───────────────────────────────────────────

export interface ClassifiedAction {
  /** Governed action type, e.g. 'pr_merge', 'branch_delete', 'secret_access' */
  actionType: string;
  /** Provider that classified this action, e.g. 'github' */
  provider: string;
  /**
   * Primary resource being acted on.
   * GitHub  → 'owner/repo'
   * AWS     → 'bucket-name' or 'arn:...'
   * K8s     → 'namespace/resource-name'
   */
  resource?: string;
  /** Structured details for the audit log and policy evaluation */
  payload: Record<string, unknown>;
  /**
   * Optional base risk score from the provider's rule definition.
   * When set, PolicyEngine uses this instead of its built-in ACTION_RISK_SCORES map.
   * Custom (DB-backed) providers always set this. Built-in providers leave it undefined.
   */
  riskScoreHint?: number;
}

// ─── Provider contract ────────────────────────────────────────────────────────

export interface AgentGuardProvider {
  /** Unique identifier, e.g. 'github'. Used as a namespace in logs. */
  readonly id: string;
  /** Human-readable name, e.g. 'GitHub'. Shown in the dashboard. */
  readonly name: string;
  /**
   * CLI tools this provider owns.
   * Used by the shell-wrapper adapter to know which binaries to intercept.
   * e.g. ['gh', 'git'] for GitHub.
   */
  readonly shellCommands: readonly string[];

  /**
   * Attempt to classify a hook event into a governed action.
   * Returns null if this provider doesn't recognise the event.
   * Called for every hook event; implementations must be fast (< 1 ms).
   */
  classify(context: HookContext): ClassifiedAction | null;

  /**
   * Risk scores for this provider's action types.
   * Merged into PolicyEngine's ACTION_RISK_SCORES at startup so that
   * new providers don't require changes to the PolicyEngine.
   */
  readonly actionRiskScores: Readonly<Record<string, number>>;
}
