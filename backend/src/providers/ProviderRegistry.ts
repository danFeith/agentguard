/**
 * ProviderRegistry
 *
 * Singleton registry for all AgentGuard providers — both built-in (TypeScript
 * code, registered at startup) and custom (JSON rules stored in the DB,
 * loaded/reloaded at runtime without a server restart).
 *
 * Usage:
 *   // At startup — register built-in providers and load custom ones
 *   registry.register(GitHubProvider);
 *   registry.loadCustomProviders(getDb());
 *
 *   // After any custom provider CRUD via the API:
 *   registry.loadCustomProviders(getDb());   // hot-reload, no restart needed
 *
 *   // At eval time
 *   const result = registry.classify(context);   // ClassifiedAction | null
 */

import type { AgentGuardProvider, ClassifiedAction, HookContext } from './ProviderInterface';

// ─── Custom provider types ────────────────────────────────────────────────────

export interface ProviderRule {
  /** Regex string matched against the Bash command (case-insensitive) */
  pattern: string;
  /** Governed action type emitted when the pattern matches */
  actionType: string;
  /** Base risk score (0–100) used by PolicyEngine for this action */
  riskScore: number;
  /** Optional human-readable description */
  description?: string;
}

export interface CustomProviderConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  /** CLI tools that gate rule evaluation, e.g. ['confluence-cli'] */
  shellCommands: string[];
  rules: ProviderRule[];
  createdAt: string;
  updatedAt: string;
}

// ─── Dynamic provider factory ─────────────────────────────────────────────────

function buildDynamicProvider(config: CustomProviderConfig): AgentGuardProvider {
  // Pre-compile regexes once at load time
  const compiledRules = config.rules.map((r) => ({
    ...r,
    regex: new RegExp(r.pattern, 'i'),
  }));

  const actionRiskScores: Record<string, number> = {};
  for (const r of config.rules) {
    actionRiskScores[r.actionType] = r.riskScore;
  }

  return {
    id:               config.id,
    name:             config.name,
    shellCommands:    config.shellCommands,
    actionRiskScores: Object.freeze(actionRiskScores),

    classify(context: HookContext): ClassifiedAction | null {
      if (!config.enabled) return null;

      if (context.toolName === 'Bash') {
        const command = (context.toolInput as Record<string, string>)?.command ?? '';

        // If shellCommands are defined, at least one must appear in the command
        if (config.shellCommands.length > 0) {
          const matched = config.shellCommands.some((cmd) =>
            new RegExp(`\\b${cmd}\\b`, 'i').test(command)
          );
          if (!matched) return null;
        }

        // Apply rules in order — first match wins
        for (const rule of compiledRules) {
          if (rule.regex.test(command)) {
            return {
              actionType:    rule.actionType,
              provider:      config.id,
              payload:       { command },
              riskScoreHint: rule.riskScore,
            };
          }
        }
      }

      return null;
    },
  };
}

// ─── Registry ─────────────────────────────────────────────────────────────────

class ProviderRegistry {
  /** Built-in providers (TypeScript code, registered at startup) */
  private providers: Map<string, AgentGuardProvider> = new Map();

  /** Custom providers built from DB configs (hot-reloadable) */
  private customProviders: Map<string, AgentGuardProvider> = new Map();

  /** Raw configs kept so the admin API can return structured data */
  private customConfigs: Map<string, CustomProviderConfig> = new Map();

  // ── Built-in ──────────────────────────────────────────────────────────────

  register(provider: AgentGuardProvider): void {
    this.providers.set(provider.id, provider);
    console.log(
      `[ProviderRegistry] Registered provider: ${provider.name}` +
      ` (id=${provider.id}, commands=[${provider.shellCommands.join(', ')}])`
    );
  }

  // ── Custom (DB-backed) ────────────────────────────────────────────────────

  /**
   * Load or hot-reload all custom providers from the database.
   * Call at startup and after any CRUD operation on custom providers.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  loadCustomProviders(db: any): void {
    const rows = db.prepare(
      'SELECT * FROM custom_providers ORDER BY created_at ASC'
    ).all() as Record<string, unknown>[];

    this.customProviders.clear();
    this.customConfigs.clear();

    for (const row of rows) {
      const config: CustomProviderConfig = {
        id:            row.id as string,
        name:          row.name as string,
        description:   row.description as string,
        enabled:       (row.enabled as number) === 1,
        shellCommands: JSON.parse(row.shell_commands as string) as string[],
        rules:         JSON.parse(row.rules as string) as ProviderRule[],
        createdAt:     row.created_at as string,
        updatedAt:     row.updated_at as string,
      };
      this.customConfigs.set(config.id, config);
      this.customProviders.set(config.id, buildDynamicProvider(config));
    }

    console.log(`[ProviderRegistry] Loaded ${rows.length} custom provider(s)`);
  }

  // ── Classification ────────────────────────────────────────────────────────

  /** Try built-in providers first, then custom. Returns first match or null. */
  classify(context: HookContext): ClassifiedAction | null {
    for (const p of this.providers.values()) {
      const r = p.classify(context);
      if (r) return r;
    }
    for (const p of this.customProviders.values()) {
      const r = p.classify(context);
      if (r) return r;
    }
    return null;
  }

  // ── Introspection ─────────────────────────────────────────────────────────

  getAll(): AgentGuardProvider[] {
    return Array.from(this.providers.values());
  }

  getCustomConfigs(): CustomProviderConfig[] {
    return Array.from(this.customConfigs.values());
  }

  get(id: string): AgentGuardProvider | undefined {
    return this.providers.get(id);
  }

  getMergedRiskScores(): Record<string, number> {
    const merged: Record<string, number> = {};
    for (const p of this.providers.values()) Object.assign(merged, p.actionRiskScores);
    for (const p of this.customProviders.values()) Object.assign(merged, p.actionRiskScores);
    return merged;
  }

  getShellCommands(): string[] {
    const commands = new Set<string>();
    for (const p of this.providers.values()) for (const cmd of p.shellCommands) commands.add(cmd);
    for (const p of this.customProviders.values()) for (const cmd of p.shellCommands) commands.add(cmd);
    return Array.from(commands);
  }
}

export const providerRegistry = new ProviderRegistry();
