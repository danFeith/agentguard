/**
 * GitHubProvider
 *
 * Classifies tool calls that involve GitHub operations.
 *
 * Supported tool types:
 *   Bash  → gh CLI commands and git push operations
 *   Write → file writes to .github/ workflows, .env files
 *   Edit  → same as Write
 *
 * Adding new gh/git patterns: add a rule to GH_RULES or GIT_RULES below.
 * Adding new file patterns: add a rule to FILE_RULES below.
 * Adding new risk scores: add an entry to actionRiskScores.
 */

import type { AgentGuardProvider, ClassifiedAction, HookContext } from '../ProviderInterface';

// ─── Rule definitions ─────────────────────────────────────────────────────────

interface BashRule {
  /** Regex matched against the full bash command string */
  pattern: RegExp;
  actionType: string;
  /** Extract structured payload fields from the command */
  extract: (cmd: string, match: RegExpMatchArray) => Record<string, unknown>;
}

interface FileRule {
  /** Matched against the file path (lowercased) */
  pattern: RegExp;
  actionType: string;
}

// gh CLI rules — ordered from most specific to least specific
const GH_RULES: BashRule[] = [
  // ── PR operations ──────────────────────────────────────────────────────────
  {
    pattern: /\bgh\s+pr\s+merge\b/,
    actionType: 'pr_merge',
    extract: (cmd) => ({
      prNumber:    extractInt(cmd, /\bgh\s+pr\s+merge\s+(\d+)/),
      mergeMethod: /--squash\b/.test(cmd) ? 'squash' : /--rebase\b/.test(cmd) ? 'rebase' : 'merge',
      deleteBranch: /--delete-branch\b/.test(cmd),
      rawCommand:  cmd,
    }),
  },
  {
    pattern: /\bgh\s+pr\s+review\b.*--approve\b|\bgh\s+pr\s+review\b.*-a\b/,
    actionType: 'pr_approve',
    extract: (cmd) => ({
      prNumber:   extractInt(cmd, /\bgh\s+pr\s+review\s+(\d+)/),
      rawCommand: cmd,
    }),
  },
  {
    pattern: /\bgh\s+pr\s+review\b.*--request-changes\b/,
    actionType: 'pr_review',
    extract: (cmd) => ({
      prNumber:   extractInt(cmd, /\bgh\s+pr\s+review\s+(\d+)/),
      event:      'REQUEST_CHANGES',
      rawCommand: cmd,
    }),
  },
  {
    pattern: /\bgh\s+pr\s+create\b/,
    actionType: 'pr_create',
    extract: (cmd) => ({
      isDraft:    /--draft\b|-d\b/.test(cmd),
      rawCommand: cmd,
    }),
  },
  {
    pattern: /\bgh\s+pr\s+close\b/,
    actionType: 'pr_close',
    extract: (cmd) => ({
      prNumber:   extractInt(cmd, /\bgh\s+pr\s+close\s+(\d+)/),
      rawCommand: cmd,
    }),
  },
  {
    pattern: /\bgh\s+pr\s+comment\b/,
    actionType: 'pr_comment',
    extract: (cmd) => ({
      prNumber:   extractInt(cmd, /\bgh\s+pr\s+comment\s+(\d+)/),
      rawCommand: cmd,
    }),
  },

  // ── Repository operations ──────────────────────────────────────────────────
  {
    pattern: /\bgh\s+repo\s+(edit|delete|rename|transfer|archive)\b/,
    actionType: 'repo_settings',
    extract: (cmd, match) => ({
      operation:  match[1],
      rawCommand: cmd,
    }),
  },

  // ── Secrets ────────────────────────────────────────────────────────────────
  {
    pattern: /\bgh\s+secret\s+(set|remove|delete)\b/,
    actionType: 'secret_access',
    extract: (cmd, match) => ({
      operation:  match[1],
      secretName: extractToken(cmd, /\bgh\s+secret\s+(?:set|remove|delete)\s+(\S+)/),
      rawCommand: cmd,
    }),
  },

  // ── Workflows ──────────────────────────────────────────────────────────────
  {
    pattern: /\bgh\s+workflow\s+run\b/,
    actionType: 'workflow_run',
    extract: (cmd) => ({
      workflow:   extractToken(cmd, /\bgh\s+workflow\s+run\s+(\S+)/),
      rawCommand: cmd,
    }),
  },
  {
    pattern: /\bgh\s+workflow\s+(enable|disable)\b/,
    actionType: 'workflow_run',
    extract: (cmd, match) => ({
      operation:  match[1],
      rawCommand: cmd,
    }),
  },

  // ── Releases ───────────────────────────────────────────────────────────────
  {
    pattern: /\bgh\s+release\s+create\b/,
    actionType: 'release_create',
    extract: (cmd) => ({
      tag:        extractToken(cmd, /\bgh\s+release\s+create\s+(\S+)/),
      rawCommand: cmd,
    }),
  },
  {
    pattern: /\bgh\s+release\s+delete\b/,
    actionType: 'release_delete',
    extract: (cmd) => ({
      tag:        extractToken(cmd, /\bgh\s+release\s+delete\s+(\S+)/),
      rawCommand: cmd,
    }),
  },

  // ── Direct API writes ──────────────────────────────────────────────────────
  // gh api --method POST|PUT|PATCH|DELETE ...
  {
    pattern: /\bgh\s+api\b.*(?:--method|-X)\s+(?:POST|PUT|PATCH|DELETE)\b/i,
    actionType: 'github_api_write',
    extract: (cmd) => ({
      method:     extractToken(cmd, /(?:--method|-X)\s+(\S+)/i)?.toUpperCase(),
      path:       extractToken(cmd, /\bgh\s+api\s+(\S+)/),
      rawCommand: cmd,
    }),
  },
];

// git CLI rules
const GIT_RULES: BashRule[] = [
  // Force push (must come before regular push)
  {
    pattern: /\bgit\s+push\b.*(?:--force\b|-f\b|--force-with-lease\b)/,
    actionType: 'force_push',
    extract: (cmd) => ({
      remote:     extractPushRemote(cmd),
      branch:     extractPushBranch(cmd),
      rawCommand: cmd,
    }),
  },
  // Delete branch via push: git push origin :branch  OR  git push origin --delete branch
  {
    pattern: /\bgit\s+push\b.*(?:\s:[^/\s]|--delete\b|-d\s)/,
    actionType: 'branch_delete',
    extract: (cmd) => ({
      branch:
        extractToken(cmd, /\s:([^/\s]+)/) ??
        extractToken(cmd, /(?:--delete|-d)\s+(\S+)/),
      rawCommand: cmd,
    }),
  },
  // Regular push
  {
    pattern: /\bgit\s+push\b/,
    actionType: 'code_push',
    extract: (cmd) => ({
      remote:     extractPushRemote(cmd),
      branch:     extractPushBranch(cmd),
      rawCommand: cmd,
    }),
  },
];

// File write rules (matched against lowercased path)
const FILE_RULES: FileRule[] = [
  { pattern: /(?:^|\/)\.(env)(\.[a-z]+)?$/,                  actionType: 'env_file_write'           },
  { pattern: /\.github\/workflows\/.*\.(yml|yaml)$/,          actionType: 'workflow_file_write'      },
  { pattern: /\.github\/CODEOWNERS$/,                         actionType: 'github_config_write'      },
  { pattern: /\.github\/(?:settings|branch-protection)\.yml/, actionType: 'github_config_write'      },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function extractInt(cmd: string, pattern: RegExp): number | null {
  const m = cmd.match(pattern);
  return m ? parseInt(m[1], 10) : null;
}

function extractToken(cmd: string, pattern: RegExp): string | null {
  return cmd.match(pattern)?.[1] ?? null;
}

function extractPushRemote(cmd: string): string | null {
  // git push [opts] <remote> [refspec]  — remote is first non-flag token after 'push'
  const tokens = cmd.replace(/git\s+push/, '').trim().split(/\s+/);
  return tokens.find(t => !t.startsWith('-')) ?? null;
}

function extractPushBranch(cmd: string): string | null {
  // git push [opts] <remote> <branch>  — branch is second non-flag token
  const tokens = cmd.replace(/git\s+push/, '').trim().split(/\s+/);
  const nonFlags = tokens.filter(t => !t.startsWith('-'));
  return nonFlags[1] ?? null;
}

/**
 * Split compound bash commands on &&, ||, ; and newlines,
 * returning individual sub-commands.
 */
function splitCompoundCommand(raw: string): string[] {
  return raw.split(/&&|\|\||;|\n/).map(s => s.trim()).filter(Boolean);
}

// ─── Provider implementation ──────────────────────────────────────────────────

export const GitHubProvider: AgentGuardProvider = {
  id:   'github',
  name: 'GitHub',
  shellCommands: ['gh', 'git'],

  classify(context: HookContext): ClassifiedAction | null {
    const { toolName, toolInput } = context;

    // ── Bash tool ────────────────────────────────────────────────────────────
    if (toolName === 'Bash') {
      const command = (toolInput as Record<string, unknown>)?.command;
      if (typeof command !== 'string') return null;

      // Split on && etc. — classify the first dangerous sub-command found
      for (const sub of splitCompoundCommand(command)) {
        const result = classifyBashCommand(sub, context);
        if (result) return result;
      }
      return null;
    }

    // ── Write / Edit tool ─────────────────────────────────────────────────────
    if (toolName === 'Write' || toolName === 'Edit') {
      const input = toolInput as Record<string, unknown>;
      const filePath = (input?.file_path ?? input?.path ?? '') as string;
      if (!filePath) return null;

      const lower = filePath.toLowerCase();
      for (const rule of FILE_RULES) {
        if (rule.pattern.test(lower)) {
          return {
            actionType: rule.actionType,
            provider:   'github',
            resource:   context.repository,
            payload:    { path: filePath },
          };
        }
      }
      return null;
    }

    return null;
  },

  actionRiskScores: {
    // PR operations
    pr_comment:            15,
    pr_create:             25,
    pr_close:              35,
    pr_review:             35,
    pr_approve:            55,
    pr_merge:              80,
    // Code / branch
    code_push:             40,
    branch_delete:         70,
    force_push:            92,
    // Repo / infra
    repo_settings:         85,
    workflow_run:          55,
    workflow_file_write:   70,
    github_config_write:   60,
    release_create:        50,
    release_delete:        75,
    // Sensitive
    env_file_write:        85,
    secret_access:         97,
    github_api_write:      65,
  },
};

// ─── Private helpers ──────────────────────────────────────────────────────────

function classifyBashCommand(cmd: string, context: HookContext): ClassifiedAction | null {
  const base = cmd.trimStart().split(/\s+/)[0];

  if (base === 'gh') {
    for (const rule of GH_RULES) {
      const match = cmd.match(rule.pattern);
      if (match) {
        return {
          actionType: rule.actionType,
          provider:   'github',
          resource:   context.repository,
          payload:    rule.extract(cmd, match),
        };
      }
    }
  }

  if (base === 'git') {
    for (const rule of GIT_RULES) {
      const match = cmd.match(rule.pattern);
      if (match) {
        return {
          actionType: rule.actionType,
          provider:   'github',
          resource:   context.repository,
          payload:    rule.extract(cmd, match),
        };
      }
    }
  }

  return null;
}
