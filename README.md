# AgentGuard

**Runtime Governance and Enforcement Platform for AI Agents**

> "Okta / Wiz for AI agent actions — because permissions are not enough."

AgentGuard is a proof-of-concept that demonstrates how AI agent actions can be detected, evaluated for risk, blocked or paused, audited, and approved by humans through a real-time dashboard.

---

## The Problem

Current permission systems only answer: **"What is allowed?"**

They do not answer: **"Should this happen right now?"**

AI agents operating inside engineering workflows (opening PRs, pushing code, merging, deleting branches) can have broad permissions but no runtime oversight. AgentGuard introduces:

- **Explicit agent identities** — no heuristic AI detection
- **Runtime policy evaluation** — every action evaluated in real time
- **Human-in-the-loop approvals** — high-risk actions pause for human sign-off
- **Centralized audit log** — immutable record of every intercepted action

---

## Architecture

```
AI Agent (local script / Claude Code)
         │
         ▼
  POST /api/simulate
  (with actorType: "AGENT")
         │
         ▼
   AgentGuard Backend
   ┌─────────────────────┐
   │  GitHub Connector   │  ← parses action + extracts identity
   │  Policy Engine      │  ← evaluates risk score + policies
   │  SQLite Database    │  ← persists all events
   │  Socket.IO          │  ← pushes live updates to UI
   └─────────────────────┘
         │
    ┌────┴────┐
  ALLOW    BLOCK / PENDING_APPROVAL
         │
         ▼
   Admin Dashboard (React)
   ─ Live Feed
   ─ Approval Queue  ← approve / reject
   ─ Policies editor
   ─ Audit Log
```

### Connector Interface

The system is designed for extensibility. The `ConnectorInterface` defines the contract that any future integration must implement:

```typescript
interface ActionConnector {
  parseEvent(raw, headers): Promise<ParsedAction | null>
  extractActor(raw, headers): ActorInfo
  extractResource(raw): string
}
```

Current: **GitHub** connector.
Future: AWS, databases, browser automation, internal APIs.

### Identity Separation

The primary governance mechanism is **explicit identity**, not heuristic detection:

| Identity | Header / Token | Actor Type |
|---|---|---|
| Human developer | Normal GitHub session | `HUMAN` |
| AI Agent (local) | `x-agent-identity: claude-dev-agent` | `AGENT` |
| Simulation | `actorType: "AGENT"` in request body | `AGENT` |

### Risk Engine

| Action | Base Risk | + Agent Bonus | Final |
|---|---|---|---|
| PR comment | 15 | +12 | 27 → LOW |
| Code push | 40 | +12 | 52 → MEDIUM |
| PR approve | 55 | +12 | 67 → HIGH |
| Branch delete | 70 | +12 | 82 → CRITICAL |
| PR merge | 80 | +12 | 92 → CRITICAL |
| Force push | 92 | +12 | 100 → CRITICAL |

### Default Policies

| Policy | Action | Actor | Decision |
|---|---|---|---|
| Block agent force pushes | `force_push` | AGENT | BLOCK |
| Block agent merges to main | `pr_merge` | AGENT | BLOCK |
| Require approval: PR approvals | `pr_approve` | AGENT | REQUIRE_APPROVAL |
| Require approval: branch delete | `branch_delete` | AGENT | REQUIRE_APPROVAL |
| Require approval: repo settings | `repo_settings` | AGENT | REQUIRE_APPROVAL |
| Allow agent PR comments | `pr_comment` | AGENT | ALLOW |
| Block all critical risk (≥90) | `*` | ANY | BLOCK |

---

## Quick Start

### Prerequisites

- Node.js 20+
- npm

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env
npm run dev
# → http://localhost:3001
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
# → http://localhost:3000
```

### 3. Run the Demo Simulation

```bash
cd scripts
npm install
npx ts-node simulate-agent.ts
```

This runs the full demo scenario:

```
Step 1: Human developer pushes code      → ALLOW
Step 2: Agent comments on PR             → ALLOW   (explicit policy)
Step 3: Agent pushes code changes        → ALLOW   (medium risk, no block)
Step 4: Agent attempts to approve PR     → PENDING_APPROVAL ⚠️
Step 5: Agent attempts to delete branch  → PENDING_APPROVAL ⚠️
Step 6: Agent attempts to merge PR       → BLOCK ✗
Step 7: Agent attempts force push        → BLOCK ✗ (CRITICAL)
```

Open [http://localhost:3000](http://localhost:3000) to see the live feed update in real time, then approve or reject pending actions from the dashboard.

### Other scenarios

```bash
# Human team activity only
npx ts-node simulate-agent.ts --scenario human

# Stress test (20 mixed events)
npx ts-node simulate-agent.ts --scenario stress
```

---

## API Reference

### Simulation Endpoint

```http
POST /api/simulate
Content-Type: application/json

{
  "actorId":    "claude-dev-agent",
  "actorName":  "Claude Dev Agent",
  "actorType":  "AGENT",
  "repository": "acme-corp/backend-api",
  "actionType": "pr_merge",
  "payload": {
    "prNumber":   42,
    "prTitle":    "Add payment processing",
    "baseBranch": "main"
  }
}
```

Response:
```json
{
  "eventId":           "uuid",
  "decision":          "BLOCK",
  "riskScore":         92,
  "riskLevel":         "CRITICAL",
  "reasoning":         "Policy 'Block agent merges to main' matched...",
  "matchedPolicyName": "Block agent merges to main"
}
```

### GitHub Webhook

```
POST /webhooks/github
X-GitHub-Event: pull_request
X-Agent-Identity: claude-dev-agent   ← marks this as an agent action
```

### REST API

| Method | Path | Description |
|---|---|---|
| GET | `/api/events` | List events (with filters) |
| GET | `/api/events/stats` | Dashboard statistics |
| GET | `/api/approvals` | Pending approvals |
| POST | `/api/approvals/:id/approve` | Approve an action |
| POST | `/api/approvals/:id/reject` | Reject an action |
| GET | `/api/policies` | List policies |
| POST | `/api/policies` | Create policy |
| PUT | `/api/policies/:id` | Update policy |
| DELETE | `/api/policies/:id` | Delete policy |
| POST | `/api/simulate` | Simulate an action |
| GET | `/api/simulate/actions` | List known action types |

---

## UI Pages

| Page | Description |
|---|---|
| **Dashboard** | Stats overview, recent activity, active agents |
| **Live Feed** | Real-time event stream with risk + decision badges |
| **Approval Queue** | Approve/reject pending high-risk agent actions |
| **Policies** | Create and manage runtime governance rules |
| **Audit Log** | Searchable, filterable immutable event history |

---

## Project Structure

```
agentguard/
├── backend/
│   └── src/
│       ├── core/
│       │   ├── types.ts          # Core domain types
│       │   ├── database.ts       # SQLite setup + seeding
│       │   └── socket.ts         # Socket.IO helpers
│       ├── connectors/
│       │   ├── ConnectorInterface.ts   # Extension interface
│       │   └── github/
│       │       └── GitHubConnector.ts  # GitHub implementation
│       ├── policy/
│       │   └── PolicyEngine.ts   # Risk scoring + evaluation
│       ├── routes/
│       │   ├── events.ts
│       │   ├── policies.ts
│       │   ├── approvals.ts
│       │   ├── simulate.ts
│       │   └── webhook.ts
│       └── index.ts
├── frontend/
│   └── src/
│       ├── api/client.ts
│       ├── hooks/useSocket.ts
│       ├── components/
│       │   ├── Layout/
│       │   ├── Sidebar/
│       │   └── Badge/
│       └── pages/
│           ├── Dashboard/
│           ├── LiveFeed/
│           ├── ApprovalQueue/
│           ├── Policies/
│           └── AuditLog/
└── scripts/
    └── simulate-agent.ts         # Demo + stress test
```

---

## Adding a New Connector

1. Create `backend/src/connectors/aws/AWSConnector.ts`
2. Implement `ActionConnector` from `ConnectorInterface.ts`
3. Register a new route in `index.ts` (e.g., `/webhooks/aws`)
4. Add new action types to `PolicyEngine.ts` risk score table

The policy engine and approval flow work unchanged for any connector.

---

## Docker

```bash
docker-compose up --build
# Frontend: http://localhost:3000
# Backend:  http://localhost:3001
```

---

*AgentGuard POC — not production-ready. Built to demonstrate runtime governance concepts for AI agents.*
