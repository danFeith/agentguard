/**
 * Database layer — uses the built-in `node:sqlite` module (stable in Node 24).
 * No native compilation required; ships with Node ≥ 22.5.
 */
// node:sqlite is available in Node 22+; @types/node ≥ 22 includes the types.
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import type { Policy } from './types';

const DB_PATH = process.env.DB_PATH || path.join(process.cwd(), 'agentguard.db');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any; // DatabaseSync — typed as any to avoid @types/node version mismatch

export function getDb(): DatabaseSync {
  if (!db) {
    db = new DatabaseSync(DB_PATH);
    initSchema();
    runMigrations();
    seedDefaultPolicies();
  }
  return db as DatabaseSync;
}

function initSchema(): void {
  db.exec(`PRAGMA journal_mode = WAL`);
  db.exec(`PRAGMA foreign_keys = ON`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS action_events (
      id          TEXT PRIMARY KEY,
      actor_id    TEXT NOT NULL,
      actor_name  TEXT NOT NULL,
      actor_type  TEXT NOT NULL CHECK(actor_type IN ('HUMAN', 'AGENT')),
      repository  TEXT NOT NULL,
      action_type TEXT NOT NULL,
      payload     TEXT NOT NULL,
      risk_score  INTEGER NOT NULL,
      risk_level  TEXT NOT NULL CHECK(risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
      decision    TEXT NOT NULL CHECK(decision IN ('ALLOW','BLOCK','PENDING_APPROVAL','APPROVED','REJECTED')),
      reasoning   TEXT NOT NULL,
      matched_policy TEXT,
      approved_by TEXT,
      approved_at TEXT,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS agents (
      id           TEXT PRIMARY KEY,
      adapter_type TEXT NOT NULL DEFAULT 'unknown',
      enabled      INTEGER NOT NULL DEFAULT 1,
      first_seen   TEXT NOT NULL,
      last_seen    TEXT NOT NULL,
      event_count  INTEGER NOT NULL DEFAULT 0
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS custom_providers (
      id             TEXT PRIMARY KEY,
      name           TEXT NOT NULL,
      description    TEXT NOT NULL DEFAULT '',
      enabled        INTEGER NOT NULL DEFAULT 1,
      shell_commands TEXT NOT NULL DEFAULT '[]',
      rules          TEXT NOT NULL DEFAULT '[]',
      created_at     TEXT NOT NULL,
      updated_at     TEXT NOT NULL
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS policies (
      id              TEXT PRIMARY KEY,
      name            TEXT NOT NULL,
      description     TEXT NOT NULL,
      action_pattern  TEXT NOT NULL,
      actor_type      TEXT NOT NULL,
      risk_threshold  INTEGER NOT NULL DEFAULT 0,
      decision        TEXT NOT NULL CHECK(decision IN ('ALLOW','BLOCK','REQUIRE_APPROVAL')),
      enabled         INTEGER NOT NULL DEFAULT 1,
      priority        INTEGER NOT NULL DEFAULT 0,
      created_at      TEXT NOT NULL
    )
  `);
}

/**
 * Additive migrations — run after initSchema.
 * Each ALTER TABLE is wrapped in try/catch: SQLite throws if the column
 * already exists, which we safely ignore.
 */
function runMigrations(): void {
  // ── action_events columns ──────────────────────────────────────────────────
  const eventColumns: [string, string][] = [
    ['possible_ai_assisted',  'INTEGER NOT NULL DEFAULT 0'],
    ['ai_confidence_score',   'INTEGER NOT NULL DEFAULT 0'],
    ['detection_signals',     "TEXT NOT NULL DEFAULT '[]'"],
    ['github_pr_number',      'INTEGER'],
    ['github_commit_sha',     'TEXT'],
    ['github_status_posted',  'INTEGER NOT NULL DEFAULT 0'],
    ['pending_request',       'TEXT'],
    ['proxy_response',        'TEXT'],
  ];

  for (const [col, def] of eventColumns) {
    try {
      db.exec(`ALTER TABLE action_events ADD COLUMN ${col} ${def}`);
    } catch (_) {
      // column already exists — safe to ignore
    }
  }

  // ── agents table: recreate if old credential-broker schema is present ────────
  // The old schema had a required `name` column which breaks INSERT OR IGNORE.
  // Detect it via PRAGMA and recreate (old rows have no useful data).
  const agentCols = db.prepare('PRAGMA table_info(agents)')
    .all() as { name: string }[];
  const hasOldSchema = agentCols.some((c) => c.name === 'name');
  if (hasOldSchema) {
    db.exec('DROP TABLE IF EXISTS agents');
    db.exec(`
      CREATE TABLE agents (
        id           TEXT PRIMARY KEY,
        adapter_type TEXT NOT NULL DEFAULT 'unknown',
        enabled      INTEGER NOT NULL DEFAULT 1,
        first_seen   TEXT NOT NULL DEFAULT '',
        last_seen    TEXT NOT NULL DEFAULT '',
        event_count  INTEGER NOT NULL DEFAULT 0
      )
    `);
    console.log('[DB] Recreated agents table with v2 schema');
  }
}

function seedDefaultPolicies(): void {
  const existing = db.prepare('SELECT COUNT(*) as count FROM policies').get() as { count: number };
  if (existing.count > 0) return;

  const now = new Date().toISOString();

  const defaults: Omit<Policy, 'createdAt'>[] = [
    {
      id: uuidv4(),
      name: 'Block agent force pushes',
      description: 'Agents are never allowed to force push to any branch. This is a hard security boundary.',
      actionPattern: 'force_push',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'BLOCK',
      enabled: true,
      priority: 100,
    },
    {
      id: uuidv4(),
      name: 'Block agent merges to main',
      description: 'Agents cannot merge pull requests directly to main/master without human approval.',
      actionPattern: 'pr_merge',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'BLOCK',
      enabled: true,
      priority: 90,
    },
    {
      id: uuidv4(),
      name: 'Require approval for agent PR approvals',
      description: 'When an agent approves a pull request, a human must also confirm before it takes effect.',
      actionPattern: 'pr_approve',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'REQUIRE_APPROVAL',
      enabled: true,
      priority: 80,
    },
    {
      id: uuidv4(),
      name: 'Require approval for agent branch deletion',
      description: 'Branch deletions by agents require human sign-off to prevent accidental data loss.',
      actionPattern: 'branch_delete',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'REQUIRE_APPROVAL',
      enabled: true,
      priority: 80,
    },
    {
      id: uuidv4(),
      name: 'Require approval for agent repo settings changes',
      description: 'Repository settings modifications by agents require human approval.',
      actionPattern: 'repo_settings',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'REQUIRE_APPROVAL',
      enabled: true,
      priority: 70,
    },
    {
      id: uuidv4(),
      name: 'Block all critical risk actions',
      description: 'Any action with a risk score of 90 or above is blocked by default, regardless of actor.',
      actionPattern: '*',
      actorType: 'ANY',
      riskThreshold: 90,
      decision: 'BLOCK',
      enabled: true,
      priority: 50,
    },
    {
      id: uuidv4(),
      name: 'Allow agent PR comments',
      description: 'Agents are permitted to post comments on pull requests without approval.',
      actionPattern: 'pr_comment',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'ALLOW',
      enabled: true,
      priority: 60,
    },
    {
      id: uuidv4(),
      name: 'Allow agent issue comments',
      description: 'Agents are permitted to post comments on issues without approval.',
      actionPattern: 'issue_comment',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'ALLOW',
      enabled: true,
      priority: 60,
    },
  ];

  const insert = db.prepare(`
    INSERT INTO policies
      (id, name, description, action_pattern, actor_type, risk_threshold, decision, enabled, priority, created_at)
    VALUES
      (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const policy of defaults) {
    insert.run(
      policy.id,
      policy.name,
      policy.description,
      policy.actionPattern,
      policy.actorType,
      policy.riskThreshold,
      policy.decision,
      policy.enabled ? 1 : 0,
      policy.priority,
      now
    );
  }

  console.log(`[DB] Seeded ${defaults.length} default policies`);
}

export default getDb;
