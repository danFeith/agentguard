# Setting Up Real GitHub Integration

## Two Operating Modes

AgentGuard supports two integration modes. **Proxy mode is the recommended approach** because it provides true enforcement — actions are blocked before they reach GitHub.

| Mode | How it works | Blocking | Setup |
|---|---|---|---|
| **Proxy** | Agent calls AgentGuard instead of `api.github.com` | ✅ True pre-action blocking | Configure agent `baseUrl` |
| **Webhook** | GitHub sends event copies after the fact | ⚠️ Merge-only (via status checks) | GitHub webhook config |

---

## Mode A — Proxy (Recommended)

The agent is configured to route all GitHub API calls through AgentGuard. AgentGuard evaluates each request *before* forwarding it to GitHub.

```
Agent  →  POST /github-proxy/repos/:owner/:repo/pulls/1/merge
                        │
                  AgentGuard evaluates
                        │
          ┌─────────────┼──────────────────┐
        ALLOW          BLOCK          PENDING
          │              │                 │
     forwarded        403 returned    202 returned
     to GitHub        to agent        agent polls
     (transparent)    (never          until human
                      reaches GH)     approves
```

### Agent Configuration

```typescript
import { Octokit } from '@octokit/rest';

const octokit = new Octokit({
  baseUrl: 'http://localhost:3001/github-proxy',  // point at AgentGuard, not GitHub
  auth:    'any-string',                           // AgentGuard uses its own GITHUB_TOKEN
  headers: {
    'X-Agent-Identity': 'my-agent-name',           // marks traffic as AGENT actor type
    'X-Actor-Id':       'my-agent-name',
    'X-Actor-Name':     'My Agent v1',
  },
});

// All calls now go through AgentGuard governance first
await octokit.pulls.merge({ owner, repo, pull_number: 42 });
// → If policy says BLOCK: throws 403 with governance reasoning
// → If policy says PENDING_APPROVAL: returns 202 with pollUrl
// → If policy says ALLOW: GitHub response returned transparently
```

### Polling for PENDING_APPROVAL

```typescript
// When you get a 202, poll until resolved:
const { eventId, pollUrl } = response.data.governance;

let result;
do {
  await new Promise(r => setTimeout(r, 3000)); // wait 3s
  result = await fetch(pollUrl).then(r => r.json());
} while (result.status === 'pending');

if (result.status === 'approved') {
  console.log('Action approved, GitHub response:', result.githubResponse);
} else {
  console.log('Action rejected by human reviewer');
}
```

### Mapped GitHub API Endpoints

| GitHub API call | Action type | Default policy |
|---|---|---|
| `PUT /repos/:owner/:repo/pulls/:n/merge` | `pr_merge` | BLOCK (agent) |
| `POST /repos/:owner/:repo/pulls/:n/reviews` (APPROVE) | `pr_approve` | REQUIRE_APPROVAL |
| `DELETE /repos/:owner/:repo/git/refs/:ref` | `branch_delete` | REQUIRE_APPROVAL |
| `PATCH /repos/:owner/:repo/git/refs/:ref` (force=true) | `force_push` | BLOCK |
| `PATCH /repos/:owner/:repo/git/refs/:ref` | `code_push` | ALLOW |
| `POST /repos/:owner/:repo/git/refs` | `code_push` | ALLOW |
| `POST /repos/:owner/:repo/issues/:n/comments` | `issue_comment` | ALLOW |
| `PATCH /repos/:owner/:repo` | `repo_settings` | REQUIRE_APPROVAL |

Unrecognized endpoints are forwarded transparently.

### Required .env for Proxy Mode

```env
GITHUB_TOKEN=ghp_your_token_here   # AgentGuard uses this to forward allowed calls
DASHBOARD_URL=http://localhost:3001
```

The agent does NOT need its own GitHub credentials — AgentGuard holds the only token. This is the recommended security model: revoke the agent's direct GitHub access entirely.

---

## Mode B — Webhook (Observe + Merge Blocking)

This guide walks you through connecting AgentGuard to a real GitHub repository so that:
- Incoming webhooks are parsed and governed in real time
- GitHub status checks are posted on commits/PRs (blocking merges for BLOCK/PENDING decisions)
- PR comments are posted with governance decisions and detection signals

---

## Prerequisites

- A GitHub account with a repository you can configure
- ngrok (or any tunnel tool) to expose your local backend
- Node.js 22+ (for `node:sqlite` built-in)
- A copy of this repo with both services running (`backend` on port 3001, `frontend` on port 3000)

---

## Step 1 — Create a GitHub Personal Access Token

1. Go to **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens**
2. Click **Generate new token**
3. Set the following:
   - **Repository access**: Only select repositories → choose your target repo
   - **Permissions → Repository permissions**:
     - `Commit statuses` → Read and write
     - `Pull requests` → Read and write
4. Click **Generate token** and copy it

> Alternatively, use a Classic PAT with `repo` scope if fine-grained tokens cause issues.

---

## Step 2 — Configure the Backend `.env`

```bash
cd backend
cp .env.example .env
```

Edit `.env` and fill in:

```env
GITHUB_TOKEN=ghp_your_token_here
GITHUB_WEBHOOK_SECRET=pick-a-random-secret-string-32chars
DASHBOARD_URL=https://your-ngrok-subdomain.ngrok-free.app
```

The `DASHBOARD_URL` is used as the target URL in GitHub status check details links.

---

## Step 3 — Expose the Backend with ngrok

```bash
# Install ngrok if needed: https://ngrok.com/download
ngrok http 3001
```

Copy the HTTPS forwarding URL (e.g. `https://abc123.ngrok-free.app`).

Update your `.env`:
```env
DASHBOARD_URL=https://abc123.ngrok-free.app
```

---

## Step 4 — Configure the GitHub Webhook

1. Go to your repo → **Settings → Webhooks → Add webhook**
2. Fill in:
   - **Payload URL**: `https://abc123.ngrok-free.app/webhooks/github`
   - **Content type**: `application/json`
   - **Secret**: the value you put in `GITHUB_WEBHOOK_SECRET`
   - **Which events?**: Select individual events:
     - ✅ Pull requests
     - ✅ Pushes
     - ✅ Pull request reviews
     - ✅ Issue comments
     - ✅ Pull request review comments
3. Click **Add webhook**

GitHub will send a `ping` event. The backend will ignore it gracefully.

---

## Step 5 — Set Up Branch Protection (enables merge blocking)

For status checks to actually block merges on `main`:

1. Go to your repo → **Settings → Branches → Add branch protection rule**
2. Branch name pattern: `main` (or `master`)
3. Enable:
   - ✅ **Require status checks to pass before merging**
   - Search for and add: `AgentGuard / governance`
   - ✅ **Require branches to be up to date before merging**
4. Save

Once a commit is pushed, AgentGuard posts a status to `AgentGuard / governance`. If the decision is BLOCK or PENDING_APPROVAL, the status will be `failure` or `pending`, preventing the merge button from turning green.

---

## Step 6 — Mark Agent Actions

To have GitHub webhook events classified as `AGENT` (not `HUMAN`), the webhook payload needs to originate from an agent identity. There are two ways:

### Option A: x-agent-identity Header

If you control the tool sending the webhook (e.g., a custom script or GitHub Action), add:
```
X-Agent-Identity: claude-dev-agent
```

The backend's `GitHubConnector` reads this header and marks the event as `AGENT`.

### Option B: Actor Name Pattern

The connector also checks if the GitHub username contains:
- `[bot]` suffix (GitHub Apps)
- `bot`, `agent`, or `automation` in the username

These are automatically classified as `AGENT`.

> **Tip for demos**: Create a test branch, push a commit, open a PR, and approve it rapidly from a script — the behavioral detection engine will flag the velocity spike and approve+merge sequence.

---

## Step 7 — Start the Services

```bash
# Terminal 1: Backend
cd backend
npm install
npm run dev

# Terminal 2: Frontend
cd frontend
npm install
npm run dev

# Terminal 3: ngrok (must be running)
ngrok http 3001
```

---

## Verifying It Works

1. Open a PR in your configured repo
2. Watch the AgentGuard dashboard at `http://localhost:3000`
3. The webhook should appear in the Live Feed within seconds
4. For AGENT-classified events: check the PR on GitHub for a `AgentGuard / governance` status check
5. For BLOCK decisions: the merge button should be disabled (red × status)

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Webhook shows 401 | Signature mismatch — verify `GITHUB_WEBHOOK_SECRET` matches GitHub config |
| Status check not appearing | Check `GITHUB_TOKEN` has `commit statuses` write permission |
| Events classified as HUMAN instead of AGENT | Add `X-Agent-Identity` header or use a bot account |
| ngrok session expired | Restart ngrok and update `DASHBOARD_URL` in `.env`, then restart the backend |
| `Cannot find module '@octokit/rest'` | Run `npm install` in the `backend/` directory |

---

## Demo Flow (Automated)

The simulation script doesn't use real GitHub webhooks but demonstrates all governance decisions locally:

```bash
cd scripts
npm install
npx ts-node simulate-agent.ts            # default demo scenario
npx ts-node simulate-agent.ts --scenario stress   # 20 mixed events
npx ts-node simulate-agent.ts --scenario human    # human-only activity
```

For real GitHub demo: use the simulation script to seed the UI, then trigger real webhook events from your repo to show the GitHub status check flow.
