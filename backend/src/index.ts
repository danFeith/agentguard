import 'dotenv/config';
import http from 'http';
import express from 'express';
import cors from 'cors';

import { initSocket } from './core/socket';
import { getDb } from './core/database';
import { eventsRouter }   from './routes/events';
import { policiesRouter } from './routes/policies';
import { approvalsRouter } from './routes/approvals';
import { simulateRouter } from './routes/simulate';
import { agentsRouter }   from './routes/agents';
import { hookEvalRouter } from './routes/hookEval';

// ─── Provider registration ────────────────────────────────────────────────────
// Register all built-in providers at startup.
// Adding a new third party = import its provider and call registry.register().

import { providerRegistry }   from './providers/ProviderRegistry';
import { GitHubProvider }     from './providers/github/GitHubProvider';
import { ConfluenceProvider } from './providers/confluence/ConfluenceProvider';
import { providersRouter }    from './routes/providers';

providerRegistry.register(GitHubProvider);
providerRegistry.register(ConfluenceProvider);

const PORT        = parseInt(process.env.PORT ?? '3001', 10);
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? 'http://localhost:3000';

const app    = express();
const server = http.createServer(app);

// ─── Middleware ───────────────────────────────────────────────────────────────

app.use(cors({ origin: CORS_ORIGIN, credentials: true }));
app.use(express.json({ limit: '1mb' }));

// ─── Initialize DB + Socket.IO ────────────────────────────────────────────────

const db = getDb();                          // ensures schema + seed on startup
providerRegistry.loadCustomProviders(db);    // hot-load custom providers from DB
initSocket(server);

// ─── Routes ───────────────────────────────────────────────────────────────────

app.use('/api/events',    eventsRouter);
app.use('/api/policies',  policiesRouter);
app.use('/api/approvals', approvalsRouter);
app.use('/api/simulate',  simulateRouter);
app.use('/api/agents',    agentsRouter);
app.use('/api/providers', providersRouter);
app.use('/api/hook-eval', hookEvalRouter); // hooks adapter endpoint — called by agentguard-hook binary

// ─── Health ───────────────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString() });
});

// ─── Start ────────────────────────────────────────────────────────────────────

server.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════════╗
║         AgentGuard Backend  v1.0.0           ║
║  Runtime governance for AI agent actions     ║
╚══════════════════════════════════════════════╝

  → API:        http://localhost:${PORT}/api
  → Agents:     http://localhost:${PORT}/api/agents
  → Providers:  http://localhost:${PORT}/api/providers
  → Hook Eval:  http://localhost:${PORT}/api/hook-eval  ← agentguard-hook
  → Health:     http://localhost:${PORT}/health
  → CORS:       ${CORS_ORIGIN}
  → Built-in:   ${providerRegistry.getAll().map(p => p.name).join(', ')}
`);
});

export default app;
