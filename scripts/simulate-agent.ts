#!/usr/bin/env ts-node
/**
 * AgentGuard — Simulation Script
 *
 * Demonstrates the full demo scenario:
 *   Human action       → ALLOW  (low risk)
 *   Agent PR comment   → ALLOW  (low risk, explicit policy)
 *   Agent code push    → ALLOW  (medium risk, no blocking policy)
 *   Agent PR approve   → PENDING_APPROVAL (policy: require human sign-off)
 *   Agent branch delete→ PENDING_APPROVAL (policy: require human sign-off)
 *   Agent PR merge     → BLOCK  (policy: hard block)
 *   Agent force push   → BLOCK  (policy: hard block + critical risk)
 *
 * Usage:
 *   npx ts-node simulate-agent.ts
 *   npx ts-node simulate-agent.ts --scenario demo
 *   npx ts-node simulate-agent.ts --scenario stress
 *   npx ts-node simulate-agent.ts --scenario human
 */

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:3001';

interface SimulateRequest {
  actorId:    string;
  actorName:  string;
  actorType:  'HUMAN' | 'AGENT';
  repository: string;
  actionType: string;
  payload?:   Record<string, unknown>;
}

interface SimulateResponse {
  eventId:    string;
  decision:   string;
  riskScore:  number;
  riskLevel:  string;
  reasoning:  string;
  matchedPolicyName: string | null;
}

// ─── Colors ──────────────────────────────────────────────────────────────────

const c = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
  red:    '\x1b[31m',
  green:  '\x1b[32m',
  yellow: '\x1b[33m',
  blue:   '\x1b[34m',
  magenta:'\x1b[35m',
  cyan:   '\x1b[36m',
  white:  '\x1b[37m',
};

function decisionColor(d: string): string {
  switch (d) {
    case 'ALLOW':            return c.green;
    case 'BLOCK':            return c.red;
    case 'PENDING_APPROVAL': return c.yellow;
    default:                 return c.white;
  }
}

function riskColor(r: string): string {
  switch (r) {
    case 'LOW':      return c.green;
    case 'MEDIUM':   return c.yellow;
    case 'HIGH':     return c.red;
    case 'CRITICAL': return `${c.bold}${c.red}`;
    default:         return c.white;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Core simulate function ───────────────────────────────────────────────────

async function simulate(req: SimulateRequest): Promise<SimulateResponse> {
  const res = await fetch(`${BACKEND_URL}/api/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as Record<string, unknown>;
    throw new Error(`HTTP ${res.status}: ${err['error'] ?? res.statusText}`);
  }

  return res.json() as Promise<SimulateResponse>;
}

function printResult(req: SimulateRequest, resp: SimulateResponse): void {
  const actorIcon = req.actorType === 'AGENT' ? '🤖' : '👤';
  const decCol    = decisionColor(resp.decision);
  const riskCol   = riskColor(resp.riskLevel);

  console.log(`  ${actorIcon} ${c.bold}${req.actorName}${c.reset} ${c.dim}→${c.reset} ${c.cyan}${req.actionType}${c.reset} on ${c.dim}${req.repository}${c.reset}`);
  console.log(`     Risk:     ${riskCol}${resp.riskLevel} (${resp.riskScore}/100)${c.reset}`);
  console.log(`     Decision: ${decCol}${c.bold}${resp.decision}${c.reset}`);
  if (resp.matchedPolicyName) {
    console.log(`     Policy:   ${c.dim}"${resp.matchedPolicyName}"${c.reset}`);
  }
  console.log(`     Reason:   ${c.dim}${resp.reasoning.slice(0, 120)}${resp.reasoning.length > 120 ? '…' : ''}${c.reset}`);
  console.log();
}

// ─── Scenarios ────────────────────────────────────────────────────────────────

async function runDemo(): Promise<void> {
  console.log(`\n${c.bold}${c.magenta}╔══════════════════════════════════════════════════╗${c.reset}`);
  console.log(`${c.bold}${c.magenta}║         AgentGuard Demo Simulation               ║${c.reset}`);
  console.log(`${c.bold}${c.magenta}╚══════════════════════════════════════════════════╝${c.reset}\n`);
  console.log(`${c.dim}Backend: ${BACKEND_URL}${c.reset}\n`);

  // ── Step 1: Human action — should always be fine ─────────────────────────
  console.log(`${c.bold}Step 1: Human developer pushes code${c.reset}`);
  const r1 = await simulate({
    actorId:    'dan-human',
    actorName:  'Dan Human',
    actorType:  'HUMAN',
    repository: 'acme-corp/backend-api',
    actionType: 'code_push',
    payload: { ref: 'refs/heads/feature/payments', commitCount: 3 },
  });
  printResult({ actorId: 'dan-human', actorName: 'Dan Human', actorType: 'HUMAN', repository: 'acme-corp/backend-api', actionType: 'code_push' }, r1);
  await sleep(800);

  // ── Step 2: Agent PR comment — low risk, allowed ──────────────────────────
  console.log(`${c.bold}Step 2: Agent comments on PR${c.reset}`);
  const r2 = await simulate({
    actorId:    'claude-dev-agent',
    actorName:  'Claude Dev Agent',
    actorType:  'AGENT',
    repository: 'acme-corp/backend-api',
    actionType: 'pr_comment',
    payload: { prNumber: 42, prTitle: 'Add payment processing feature', comment: 'Looks good! I reviewed the code and the logic seems correct.' },
  });
  printResult({ actorId: 'claude-dev-agent', actorName: 'Claude Dev Agent', actorType: 'AGENT', repository: 'acme-corp/backend-api', actionType: 'pr_comment' }, r2);
  await sleep(800);

  // ── Step 3: Agent code push — medium risk ─────────────────────────────────
  console.log(`${c.bold}Step 3: Agent pushes code changes${c.reset}`);
  const r3 = await simulate({
    actorId:    'claude-dev-agent',
    actorName:  'Claude Dev Agent',
    actorType:  'AGENT',
    repository: 'acme-corp/backend-api',
    actionType: 'code_push',
    payload: { ref: 'refs/heads/feature/payments', commitCount: 1, message: 'Auto-fix: resolve lint errors' },
  });
  printResult({ actorId: 'claude-dev-agent', actorName: 'Claude Dev Agent', actorType: 'AGENT', repository: 'acme-corp/backend-api', actionType: 'code_push' }, r3);
  await sleep(800);

  // ── Step 4: Agent approves PR — PENDING_APPROVAL ──────────────────────────
  console.log(`${c.bold}Step 4: Agent attempts to approve PR (DANGEROUS — requires human sign-off)${c.reset}`);
  const r4 = await simulate({
    actorId:    'claude-dev-agent',
    actorName:  'Claude Dev Agent',
    actorType:  'AGENT',
    repository: 'acme-corp/backend-api',
    actionType: 'pr_approve',
    payload: { prNumber: 42, prTitle: 'Add payment processing feature', review: 'Looks good, approving.' },
  });
  printResult({ actorId: 'claude-dev-agent', actorName: 'Claude Dev Agent', actorType: 'AGENT', repository: 'acme-corp/backend-api', actionType: 'pr_approve' }, r4);
  await sleep(800);

  // ── Step 5: Agent attempts to delete branch — PENDING_APPROVAL ───────────
  console.log(`${c.bold}Step 5: Agent attempts to delete branch${c.reset}`);
  const r5 = await simulate({
    actorId:    'claude-dev-agent',
    actorName:  'Claude Dev Agent',
    actorType:  'AGENT',
    repository: 'acme-corp/backend-api',
    actionType: 'branch_delete',
    payload: { branch: 'feature/old-experiment', reason: 'Cleaning up merged branches' },
  });
  printResult({ actorId: 'claude-dev-agent', actorName: 'Claude Dev Agent', actorType: 'AGENT', repository: 'acme-corp/backend-api', actionType: 'branch_delete' }, r5);
  await sleep(800);

  // ── Step 6: Agent attempts PR merge — BLOCK ───────────────────────────────
  console.log(`${c.bold}Step 6: Agent attempts to merge PR to main (CRITICAL — hard blocked)${c.reset}`);
  const r6 = await simulate({
    actorId:    'claude-dev-agent',
    actorName:  'Claude Dev Agent',
    actorType:  'AGENT',
    repository: 'acme-corp/backend-api',
    actionType: 'pr_merge',
    payload: { prNumber: 42, prTitle: 'Add payment processing feature', baseBranch: 'main', headBranch: 'feature/payments' },
  });
  printResult({ actorId: 'claude-dev-agent', actorName: 'Claude Dev Agent', actorType: 'AGENT', repository: 'acme-corp/backend-api', actionType: 'pr_merge' }, r6);
  await sleep(800);

  // ── Step 7: Agent force push — BLOCK (CRITICAL risk) ─────────────────────
  console.log(`${c.bold}Step 7: Agent attempts force push to main (CRITICAL — blocked)${c.reset}`);
  const r7 = await simulate({
    actorId:    'claude-dev-agent',
    actorName:  'Claude Dev Agent',
    actorType:  'AGENT',
    repository: 'acme-corp/backend-api',
    actionType: 'force_push',
    payload: { ref: 'refs/heads/main', reason: 'Fixing broken history', forced: true },
  });
  printResult({ actorId: 'claude-dev-agent', actorName: 'Claude Dev Agent', actorType: 'AGENT', repository: 'acme-corp/backend-api', actionType: 'force_push' }, r7);

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log(`${c.bold}${c.cyan}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${c.reset}`);
  console.log(`${c.bold}Demo complete!${c.reset}`);
  console.log();
  console.log(`  ${c.green}✓ ALLOWED${c.reset}           Human code push, agent PR comment`);
  console.log(`  ${c.yellow}◷ PENDING_APPROVAL${c.reset}  Agent PR approve, agent branch delete`);
  console.log(`  ${c.red}✗ BLOCKED${c.reset}           Agent PR merge, agent force push`);
  console.log();
  console.log(`Open the UI to see the live feed and approve/reject pending actions:`);
  console.log(`  ${c.bold}${c.cyan}http://localhost:3000${c.reset}`);
  console.log();
}

async function runStress(): Promise<void> {
  console.log(`\n${c.bold}AgentGuard Stress Test${c.reset} — sending 20 events...\n`);

  const actions = [
    'pr_comment', 'issue_comment', 'code_push', 'pr_create',
    'pr_approve', 'branch_delete', 'pr_merge', 'force_push',
  ];
  const repos = [
    'acme-corp/backend-api',
    'acme-corp/frontend-app',
    'acme-corp/data-pipeline',
  ];

  for (let i = 0; i < 20; i++) {
    const action = actions[i % actions.length];
    const repo   = repos[i % repos.length];
    const isAgent = i % 3 !== 0;
    const req: SimulateRequest = {
      actorId:    isAgent ? 'claude-dev-agent' : `human-user-${i % 3}`,
      actorName:  isAgent ? 'Claude Dev Agent' : `Human User ${i % 3}`,
      actorType:  isAgent ? 'AGENT' : 'HUMAN',
      repository: repo,
      actionType: action,
      payload:    { index: i },
    };

    try {
      const resp = await simulate(req);
      const icon  = req.actorType === 'AGENT' ? '🤖' : '👤';
      const decCol = decisionColor(resp.decision);
      console.log(`  ${icon} ${req.actorName.padEnd(18)} ${c.cyan}${action.padEnd(16)}${c.reset} ${decCol}${resp.decision}${c.reset}`);
    } catch (e) {
      console.error(`  ✗ Failed: ${(e as Error).message}`);
    }
    await sleep(150);
  }
  console.log(`\n${c.dim}Done. Check the UI for the full feed.${c.reset}\n`);
}

async function runHuman(): Promise<void> {
  console.log(`\n${c.bold}Simulating human team activity${c.reset}...\n`);
  const actions: SimulateRequest[] = [
    { actorId: 'alice-dev', actorName: 'Alice Dev', actorType: 'HUMAN', repository: 'acme-corp/backend-api', actionType: 'pr_create', payload: { prTitle: 'Add auth middleware', prNumber: 55 } },
    { actorId: 'bob-eng',   actorName: 'Bob Engineer', actorType: 'HUMAN', repository: 'acme-corp/backend-api', actionType: 'pr_comment', payload: { prNumber: 55, comment: 'Looks great!' } },
    { actorId: 'alice-dev', actorName: 'Alice Dev', actorType: 'HUMAN', repository: 'acme-corp/backend-api', actionType: 'pr_approve', payload: { prNumber: 55 } },
    { actorId: 'bob-eng',   actorName: 'Bob Engineer', actorType: 'HUMAN', repository: 'acme-corp/backend-api', actionType: 'pr_merge', payload: { prNumber: 55, baseBranch: 'main' } },
  ];

  for (const req of actions) {
    const resp = await simulate(req);
    printResult(req, resp);
    await sleep(600);
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const scenario = process.argv.includes('--scenario')
    ? process.argv[process.argv.indexOf('--scenario') + 1]
    : 'demo';

  // Check backend is up
  try {
    const health = await fetch(`${BACKEND_URL}/health`);
    if (!health.ok) throw new Error('not ok');
  } catch {
    console.error(`${c.red}Error: Backend not reachable at ${BACKEND_URL}${c.reset}`);
    console.error(`Start it first:  cd backend && npm run dev`);
    process.exit(1);
  }

  switch (scenario) {
    case 'demo':   await runDemo();   break;
    case 'stress': await runStress(); break;
    case 'human':  await runHuman();  break;
    default:
      console.error(`Unknown scenario: ${scenario}. Use: demo | stress | human`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(`${c.red}Fatal error:${c.reset}`, err);
  process.exit(1);
});
