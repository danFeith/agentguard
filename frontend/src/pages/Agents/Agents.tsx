import { useEffect, useState, useCallback } from 'react';
import { api } from '../../api/client';
import { useSocket } from '../../hooks/useSocket';
import type { Agent } from '../../types';
import styles from './Agents.module.css';

export default function Agents() {
  const [agents, setAgents]   = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const data = await api.agents.list();
    setAgents(data);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Refresh the agent list whenever any new hook event fires
  // (a new agent might have just appeared for the first time)
  useSocket({ onEventUpdate: load, onStatsUpdate: load });

  const handleToggle = async (agent: Agent) => {
    const updated = await api.agents.toggle(agent.id, !agent.enabled);
    setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  };

  const total    = agents.length;
  const active   = agents.filter((a) => a.enabled).length;
  const disabled = agents.filter((a) => !a.enabled).length;

  if (loading) return <div className={styles.loading}>Loading…</div>;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Agents</h1>
          <p className={styles.subtitle}>
            All AI agents detected across your organization — auto-discovered as they connect
          </p>
        </div>
      </div>

      {/* Stats */}
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statValue}>{total}</span>
          <span className={styles.statLabel}>Total Agents</span>
        </div>
        <div className={styles.stat}>
          <span className={[styles.statValue, styles.statActive].join(' ')}>{active}</span>
          <span className={styles.statLabel}>Active</span>
        </div>
        <div className={styles.stat}>
          <span className={[styles.statValue, styles.statDisabled].join(' ')}>{disabled}</span>
          <span className={styles.statLabel}>Disabled</span>
        </div>
      </div>

      {/* Table */}
      {agents.length === 0 ? (
        <div className={styles.empty}>
          <RobotIcon size={32} />
          <p>No agents detected yet.</p>
          <p className={styles.emptyHint}>
            Agents appear here automatically as they connect through AgentGuard.
            Run the hook setup on a developer machine to get started.
          </p>
        </div>
      ) : (
        <div className={styles.table}>
          <div className={styles.tableHeader}>
            <div className={styles.col_id}>Agent ID</div>
            <div className={styles.col_adapter}>Adapter</div>
            <div className={styles.col_events}>Events</div>
            <div className={styles.col_first}>First Seen</div>
            <div className={styles.col_last}>Last Seen</div>
            <div className={styles.col_status}>Status</div>
          </div>

          {agents.map((agent) => (
            <div
              key={agent.id}
              className={[styles.row, !agent.enabled ? styles.rowDisabled : ''].join(' ')}
            >
              <div className={styles.col_id}>
                <span className={styles.agentIcon}><RobotIcon size={14} /></span>
                <code className={styles.agentId}>{agent.id}</code>
              </div>

              <div className={styles.col_adapter}>
                <span className={styles.adapterChip}>{formatAdapter(agent.adapterType)}</span>
              </div>

              <div className={styles.col_events}>
                <span className={styles.eventCount}>{agent.eventCount.toLocaleString()}</span>
              </div>

              <div className={styles.col_first}>
                <span className={styles.timestamp}>{formatDate(agent.firstSeen)}</span>
              </div>

              <div className={styles.col_last}>
                <span className={styles.timestamp}>{formatDate(agent.lastSeen)}</span>
              </div>

              <div className={styles.col_status}>
                <button
                  className={[styles.toggle, agent.enabled ? styles.toggleOn : styles.toggleOff].join(' ')}
                  onClick={() => handleToggle(agent)}
                  title={agent.enabled ? 'Click to disable this agent' : 'Click to re-enable this agent'}
                >
                  {agent.enabled ? 'Active' : 'Disabled'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatAdapter(adapter: string): string {
  const map: Record<string, string> = {
    'claude-code-hooks': 'Claude Code',
    'shell-wrapper':     'Shell Wrapper',
    'mcp':               'MCP',
    'unknown':           'Unknown',
  };
  return map[adapter] ?? adapter;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month:  'short',
    day:    'numeric',
    hour:   '2-digit',
    minute: '2-digit',
  });
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function RobotIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="10" rx="2"/>
      <path d="M12 3v4m-3 4h6M8 15h.01M16 15h.01"/>
      <path d="M9 7H5a2 2 0 0 0-2 2v2m20-2a2 2 0 0 0-2-2h-4"/>
    </svg>
  );
}
