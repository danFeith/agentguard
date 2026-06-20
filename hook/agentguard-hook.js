#!/usr/bin/env node
/**
 * agentguard-hook
 *
 * Lightweight client that runs on the developer's machine.
 * It sits between Claude Code (or any other agent) and AgentGuard backend.
 *
 * ─── Mode A: Claude Code hooks (default) ────────────────────────────────────
 *
 *   Claude Code writes a JSON hook event to stdin before every tool call.
 *   This script reads it, asks AgentGuard whether to allow/block/hold,
 *   and writes back the Claude Code hook output format on stdout.
 *
 *   Configured in ~/.claude/settings.json:
 *   {
 *     "hooks": {
 *       "PreToolUse": [
 *         { "hooks": [{ "type": "command", "command": "agentguard-hook --agent=claude-code" }] }
 *       ]
 *     }
 *   }
 *
 * ─── Mode B: Shell wrapper (Cursor, Copilot, any terminal agent) ────────────
 *
 *   Called as a wrapper around a specific CLI tool (gh, git, etc.).
 *   On block: prints an error and exits 1 (which the wrapper passes back).
 *   On allow: exits 0 and the caller runs the real command.
 *
 *   Usage:
 *     agentguard-hook --mode=wrapper --agent=cursor --command="gh pr merge 42"
 *
 * ─── Environment variables ───────────────────────────────────────────────────
 *
 *   AGENTGUARD_URL        Backend URL. Default: http://localhost:3001
 *   AGENTGUARD_AGENT_ID   Agent identifier. Default: claude-code
 *   AGENTGUARD_TIMEOUT_MS Max ms to wait for backend. Default: 5000
 */

'use strict';

const { execSync }    = require('child_process');
const http            = require('http');
const https           = require('https');
const path            = require('path');

// ─── Config ───────────────────────────────────────────────────────────────────

const AGENTGUARD_URL = process.env.AGENTGUARD_URL ?? 'http://localhost:3001';
const TIMEOUT_MS     = parseInt(process.env.AGENTGUARD_TIMEOUT_MS ?? '5000', 10);

// Parse CLI flags: --agent=claude-code  --mode=wrapper  --command="..."
const flags = {};
for (const arg of process.argv.slice(2)) {
  const m = arg.match(/^--([a-z-]+)(?:=(.*))?$/);
  if (m) flags[m[1]] = m[2] ?? true;
}

const AGENT_ID = flags['agent'] ?? process.env.AGENTGUARD_AGENT_ID ?? 'claude-code';
const MODE     = flags['mode']  ?? 'hooks';   // 'hooks' | 'wrapper'

// ─── Fast-path patterns ───────────────────────────────────────────────────────
// Commands that match these patterns MAY be dangerous → call the backend.
// Everything else is allowed immediately without a network round-trip.

const DANGEROUS_PATTERNS = [
  /\bgh\s+pr\s+merge\b/,
  /\bgh\s+pr\s+review\b.*(?:--approve|-a)\b/,
  /\bgh\s+pr\s+create\b/,
  /\bgh\s+pr\s+close\b/,
  /\bgh\s+repo\s+(?:edit|delete|rename|transfer|archive)\b/,
  /\bgh\s+secret\s+(?:set|remove|delete)\b/,
  /\bgh\s+workflow\s+run\b/,
  /\bgh\s+release\s+(?:create|delete)\b/,
  /\bgh\s+api\b.*(?:--method|-X)\s+(?:POST|PUT|PATCH|DELETE)\b/i,
  /\bgit\s+push\b/,
];

const DANGEROUS_FILE_PATTERNS = [
  /(?:^|\/)\.env(\.[a-z]+)?$/i,
  /\.github\/workflows\//i,
  /\.github\/CODEOWNERS/i,
];

function isBashCommandDangerous(command) {
  if (!command) return false;
  return DANGEROUS_PATTERNS.some(p => p.test(command));
}

function isFileWriteDangerous(filePath) {
  if (!filePath) return false;
  return DANGEROUS_FILE_PATTERNS.some(p => p.test(filePath));
}

// ─── Developer identity helpers ───────────────────────────────────────────────

function getDeveloperId(cwd) {
  try {
    return execSync('git config user.email', {
      cwd:      cwd ?? process.cwd(),
      timeout:  500,
      stdio:    ['ignore', 'pipe', 'ignore'],
    }).toString().trim() || undefined;
  } catch {
    return process.env.USER ? `${process.env.USER}@${process.env.HOSTNAME ?? 'local'}` : undefined;
  }
}

function getRepository(cwd) {
  try {
    const remoteUrl = execSync('git remote get-url origin', {
      cwd:     cwd ?? process.cwd(),
      timeout: 500,
      stdio:   ['ignore', 'pipe', 'ignore'],
    }).toString().trim();

    // https://github.com/owner/repo.git  OR  git@github.com:owner/repo.git
    const match =
      remoteUrl.match(/github\.com[/:](.+?)(?:\.git)?$/) ??
      remoteUrl.match(/github\.com\/(.+?)(?:\.git)?$/);
    return match?.[1] ?? undefined;
  } catch {
    return undefined;
  }
}

// ─── HTTP helper ──────────────────────────────────────────────────────────────

function postJson(urlStr, body) {
  return new Promise((resolve, reject) => {
    const url       = new URL(urlStr);
    const payload   = JSON.stringify(body);
    const transport = url.protocol === 'https:' ? https : http;

    const req = transport.request(
      {
        hostname: url.hostname,
        port:     url.port || (url.protocol === 'https:' ? 443 : 80),
        path:     url.pathname + url.search,
        method:   'POST',
        headers:  {
          'Content-Type':   'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        let data = '';
        res.on('data', chunk => (data += chunk));
        res.on('end', () => {
          try { resolve(JSON.parse(data)); }
          catch { resolve({ decision: 'ALLOW', reasoning: 'Non-JSON response from AgentGuard' }); }
        });
      }
    );

    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy();
      reject(new Error('AgentGuard backend timeout'));
    });

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

// ─── Evaluate via AgentGuard backend ─────────────────────────────────────────

async function evaluate(toolName, toolInput, sessionId, cwd) {
  const developerId = getDeveloperId(cwd);
  const repository  = getRepository(cwd);

  const requestBody = {
    hook_event_name: 'PreToolUse',
    tool_name:       toolName,
    tool_input:      toolInput,
    session_id:      sessionId ?? `session-${Date.now()}`,
    agent_id:        AGENT_ID,
    adapter_type:    MODE === 'wrapper' ? 'shell-wrapper' : 'claude-code-hooks',
    developer_id:    developerId,
    repository,
    cwd,
  };

  return postJson(`${AGENTGUARD_URL}/api/hook-eval`, requestBody);
}

// ─── Claude Code hook output format ──────────────────────────────────────────

function buildHookOutput(hookEventName, decision, reasoning, eventId, approvalUrl, pollUrl) {
  if (decision === 'ALLOW') {
    return {};   // Empty object = allow, no message
  }

  if (decision === 'BLOCK') {
    return {
      hookSpecificOutput: {
        hookEventName,
        permissionDecision:       'deny',
        permissionDecisionReason: `AgentGuard blocked this action.\n\nReason: ${reasoning}\nEvent ID: ${eventId}`,
      },
    };
  }

  if (decision === 'PENDING_APPROVAL') {
    return {
      hookSpecificOutput: {
        hookEventName,
        permissionDecision:       'deny',
        permissionDecisionReason: [
          'AgentGuard: This action requires human approval before it can proceed.',
          '',
          `Reason: ${reasoning}`,
          `Event ID: ${eventId}`,
          `Approval dashboard: ${approvalUrl ?? AGENTGUARD_URL + '/#/approvals'}`,
          '',
          'Once approved, retry the operation.',
        ].join('\n'),
      },
    };
  }

  return {};  // Default: allow
}

// ─── Mode A: Claude Code hooks ────────────────────────────────────────────────

async function runHooksMode() {
  // Read the full hook event JSON from stdin
  let rawInput = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    rawInput += chunk;
  }

  let hookEvent;
  try {
    hookEvent = JSON.parse(rawInput);
  } catch {
    // Malformed input — allow and log
    process.stderr.write('[agentguard-hook] Failed to parse hook event JSON\n');
    process.stdout.write('{}\n');
    return;
  }

  const hookEventName = hookEvent.hook_event_name ?? 'PreToolUse';
  const toolName      = hookEvent.tool_name        ?? '';
  const toolInput     = hookEvent.tool_input        ?? {};
  const sessionId     = hookEvent.session_id        ?? '';
  const cwd           = hookEvent.cwd               ?? process.cwd();

  // ── Fast path: skip obviously safe operations ────────────────────────────
  const shouldEvaluate = (() => {
    if (toolName === 'Bash') {
      return isBashCommandDangerous(toolInput?.command ?? '');
    }
    if (toolName === 'Write' || toolName === 'Edit') {
      const filePath = toolInput?.file_path ?? toolInput?.path ?? '';
      return isFileWriteDangerous(filePath);
    }
    if (toolName?.startsWith('mcp__')) {
      return true;  // Always evaluate MCP tool calls
    }
    return false;
  })();

  if (!shouldEvaluate) {
    process.stdout.write('{}\n');
    return;
  }

  // ── Evaluate with AgentGuard ─────────────────────────────────────────────
  let result;
  try {
    result = await evaluate(toolName, toolInput, sessionId, cwd);
  } catch (err) {
    // Backend unreachable — fail open with a warning
    process.stderr.write(`[agentguard-hook] Backend unreachable: ${err.message}\n`);
    process.stdout.write('{}\n');
    return;
  }

  const output = buildHookOutput(
    hookEventName,
    result.decision,
    result.reasoning,
    result.event_id,
    result.approval_url,
    result.poll_url,
  );

  process.stdout.write(JSON.stringify(output) + '\n');
}

// ─── Mode B: Shell wrapper ────────────────────────────────────────────────────

async function runWrapperMode() {
  const command = flags['command'];
  if (!command) {
    process.stderr.write('[agentguard-hook] --command is required in wrapper mode\n');
    process.exit(0);  // Fail open
  }

  const cwd = flags['cwd'] ?? process.cwd();

  // Fast path
  if (!isBashCommandDangerous(command)) {
    process.exit(0);
  }

  let result;
  try {
    result = await evaluate('Bash', { command }, undefined, cwd);
  } catch (err) {
    process.stderr.write(`[agentguard-hook] Backend unreachable: ${err.message}\n`);
    process.exit(0);  // Fail open
  }

  if (result.decision === 'ALLOW') {
    process.exit(0);
  }

  if (result.decision === 'BLOCK') {
    process.stderr.write([
      '',
      '╔══════════════════════════════════════════════════════════════╗',
      '║             AgentGuard — Action Blocked                      ║',
      '╚══════════════════════════════════════════════════════════════╝',
      '',
      `  Command: ${command}`,
      `  Reason:  ${result.reasoning}`,
      `  Risk:    ${result.risk_score}/100 (${result.risk_level})`,
      `  Event:   ${result.event_id}`,
      '',
    ].join('\n'));
    process.exit(1);
  }

  if (result.decision === 'PENDING_APPROVAL') {
    process.stderr.write([
      '',
      '╔══════════════════════════════════════════════════════════════╗',
      '║          AgentGuard — Pending Human Approval                 ║',
      '╚══════════════════════════════════════════════════════════════╝',
      '',
      `  Command:  ${command}`,
      `  Reason:   ${result.reasoning}`,
      `  Event ID: ${result.event_id}`,
      `  Approve:  ${result.approval_url ?? AGENTGUARD_URL + '/#/approvals'}`,
      '',
      '  Retry the command after a human approves it in the dashboard.',
      '',
    ].join('\n'));
    process.exit(1);
  }

  process.exit(0);  // Unknown decision — fail open
}

// ─── Entry point ─────────────────────────────────────────────────────────────

(async () => {
  try {
    if (MODE === 'wrapper') {
      await runWrapperMode();
    } else {
      await runHooksMode();
    }
  } catch (err) {
    process.stderr.write(`[agentguard-hook] Unexpected error: ${err.message}\n`);
    // Always fail open — governance must never block the developer's work
    // due to an infrastructure failure in AgentGuard itself
    if (MODE === 'wrapper') {
      process.exit(0);
    } else {
      process.stdout.write('{}\n');
    }
  }
})();
