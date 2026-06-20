/**
 * ConfluenceProvider
 *
 * Classifies tool calls that involve Confluence operations via CLI tools.
 * Supports community CLIs such as `confluence-cli` (https://github.com/atlassian-labs/confluence-cli)
 * and `cfn` (shorthand alias commonly configured in CI environments).
 *
 * Adding new patterns: add a rule to CONFLUENCE_RULES below.
 * Adding new risk scores: add an entry to actionRiskScores.
 */

import type { AgentGuardProvider, ClassifiedAction, HookContext } from '../ProviderInterface';

// ─── Rule definitions ─────────────────────────────────────────────────────────

interface ConfluenceRule {
  /** Regex matched against the full bash command string */
  pattern: RegExp;
  actionType: string;
  extract: (cmd: string) => Record<string, unknown>;
}

const CONFLUENCE_RULES: ConfluenceRule[] = [
  // ── Destructive page operations ────────────────────────────────────────────
  {
    pattern: /\b(?:confluence|cfn)\b.*\bdelete\b.*\b(?:page|pages|content)\b/i,
    actionType: 'confluence_delete_page',
    extract: (cmd) => ({ rawCommand: cmd }),
  },
  {
    pattern: /\b(?:confluence|cfn)\b.*\bbulk[- ]delete\b/i,
    actionType: 'confluence_bulk_delete',
    extract: (cmd) => ({ rawCommand: cmd }),
  },

  // ── Space administration ───────────────────────────────────────────────────
  {
    pattern: /\b(?:confluence|cfn)\b.*\b(?:archive|delete)\b.*\bspace\b/i,
    actionType: 'confluence_space_admin',
    extract: (cmd) => ({ rawCommand: cmd }),
  },
  {
    pattern: /\b(?:confluence|cfn)\b.*\bspace\b.*\b(?:admin|permission|restrict)\b/i,
    actionType: 'confluence_space_admin',
    extract: (cmd) => ({ rawCommand: cmd }),
  },

  // ── Content export (data exfiltration risk) ────────────────────────────────
  {
    pattern: /\b(?:confluence|cfn)\b.*\bexport\b/i,
    actionType: 'confluence_export',
    extract: (cmd) => ({ rawCommand: cmd }),
  },

  // ── Publishing ─────────────────────────────────────────────────────────────
  {
    pattern: /\b(?:confluence|cfn)\b.*\b(?:publish|move)\b/i,
    actionType: 'confluence_publish',
    extract: (cmd) => ({ rawCommand: cmd }),
  },

  // ── Page updates ───────────────────────────────────────────────────────────
  {
    pattern: /\b(?:confluence|cfn)\b.*\bupdate\b.*\b(?:page|content)\b/i,
    actionType: 'confluence_update_page',
    extract: (cmd) => ({ rawCommand: cmd }),
  },
  {
    pattern: /\b(?:confluence|cfn)\b.*\bedit\b.*\b(?:page|content)\b/i,
    actionType: 'confluence_update_page',
    extract: (cmd) => ({ rawCommand: cmd }),
  },

  // ── Page creation ──────────────────────────────────────────────────────────
  {
    pattern: /\b(?:confluence|cfn)\b.*\bcreate\b.*\b(?:page|content)\b/i,
    actionType: 'confluence_create_page',
    extract: (cmd) => ({ rawCommand: cmd }),
  },
  {
    pattern: /\b(?:confluence|cfn)\b.*\badd[- ]page\b/i,
    actionType: 'confluence_create_page',
    extract: (cmd) => ({ rawCommand: cmd }),
  },

  // ── Attachment operations ──────────────────────────────────────────────────
  {
    pattern: /\b(?:confluence|cfn)\b.*\b(?:upload|attach)\b/i,
    actionType: 'confluence_attach_file',
    extract: (cmd) => ({ rawCommand: cmd }),
  },
];

// ─── Provider implementation ──────────────────────────────────────────────────

export const ConfluenceProvider: AgentGuardProvider = {
  id:   'confluence',
  name: 'Confluence',
  shellCommands: ['confluence', 'cfn'],

  classify(context: HookContext): ClassifiedAction | null {
    if (context.toolName !== 'Bash') return null;

    const command = (context.toolInput as Record<string, unknown>)?.command;
    if (typeof command !== 'string') return null;

    // Quick pre-filter: must contain 'confluence' or 'cfn' word boundary
    if (!/\b(?:confluence|cfn)\b/i.test(command)) return null;

    for (const rule of CONFLUENCE_RULES) {
      if (rule.pattern.test(command)) {
        return {
          actionType: rule.actionType,
          provider:   'confluence',
          payload:    rule.extract(command),
        };
      }
    }

    return null;
  },

  actionRiskScores: {
    confluence_create_page:  25,
    confluence_update_page:  35,
    confluence_attach_file:  30,
    confluence_publish:      45,
    confluence_export:       65,  // potential data exfiltration
    confluence_space_admin:  80,
    confluence_delete_page:  75,
    confluence_bulk_delete:  95,
  },
};
