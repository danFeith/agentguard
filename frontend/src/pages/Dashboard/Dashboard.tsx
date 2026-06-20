import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useSocket } from '../../hooks/useSocket';
import { RiskBadge, DecisionBadge, ActorBadge } from '../../components/Badge/Badge';
import type { DashboardStats, ActionEvent } from '../../types';
import styles from './Dashboard.module.css';

export default function Dashboard() {
  const [stats, setStats]   = useState<DashboardStats | null>(null);
  const [recent, setRecent] = useState<ActionEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [s, evts] = await Promise.all([
        api.events.stats(),
        api.events.list({ limit: 5 }),
      ]);
      setStats(s);
      setRecent(evts.events);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useSocket({
    onNewEvent:    () => load(),
    onStatsUpdate: () => load(),
    onEventUpdate: () => load(),
  });

  if (loading) return <div className={styles.loading}>Loading…</div>;

  const blockRate = stats && stats.totalActions > 0
    ? Math.round((stats.blockedActions / stats.totalActions) * 100)
    : 0;

  const agentRate = stats && stats.totalActions > 0
    ? Math.round((stats.agentActions / stats.totalActions) * 100)
    : 0;

  return (
    <div className={styles.page}>
      {/* Header */}
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Dashboard</h1>
          <p className={styles.subtitle}>Runtime governance overview for AI agent activity</p>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.livePill}>
            <span className={styles.liveDot} />
            Live
          </span>
        </div>
      </div>

      {/* Concept Banner */}
      <div className={styles.conceptBanner}>
        <LockIcon />
        <div>
          <strong>Identity-aware enforcement</strong>
          <span> — Permissions are not enough. AgentGuard evaluates <em>should this happen right now?</em> in real-time.</span>
        </div>
      </div>

      {/* Stat Cards */}
      {stats && (
        <div className={styles.statsGrid}>
          <StatCard
            label="Total Actions"
            value={stats.totalActions}
            icon={<ActivityIcon />}
            color="primary"
          />
          <StatCard
            label="Allowed"
            value={stats.allowedActions}
            icon={<CheckIcon />}
            color="success"
          />
          <StatCard
            label="Blocked"
            value={stats.blockedActions}
            icon={<BlockIcon />}
            color="danger"
            sub={`${blockRate}% block rate`}
          />
          <StatCard
            label="Pending Approval"
            value={stats.pendingApprovals}
            icon={<ClockIcon />}
            color="warning"
            link="/approvals"
            linkLabel="Review queue"
          />
          <StatCard
            label="Agent Actions"
            value={stats.agentActions}
            icon={<RobotIcon />}
            color="indigo"
            sub={`${agentRate}% of total`}
          />
          <StatCard
            label="Human Actions"
            value={stats.humanActions}
            icon={<PersonIcon />}
            color="info"
          />
          <StatCard
            label="AI-Flagged Actions"
            value={stats.suspiciousAiActions}
            icon={<BotAlertIcon />}
            color="amber"
            sub="Behavioral anomalies"
          />
          <StatCard
            label="Avg AI Confidence"
            value={stats.avgAiConfidenceScore}
            icon={<ScanIcon />}
            color="orange"
            sub={stats.suspiciousAiActions > 0 ? 'Among flagged events' : 'No flagged events'}
            valueSuffix="%"
          />
        </div>
      )}

      {/* Two-column lower */}
      <div className={styles.lower}>
        {/* Recent Events */}
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Recent Activity</h2>
            <Link to="/live-feed" className={styles.cardLink}>View all</Link>
          </div>
          {recent.length === 0 ? (
            <EmptyState message="No events yet. Run the simulation script to generate activity." />
          ) : (
            <div className={styles.eventList}>
              {recent.map((evt) => (
                <div key={evt.id} className={styles.eventRow}>
                  <div className={styles.eventLeft}>
                    <ActorBadge type={evt.actorType} name={evt.actorName} />
                    <span className={styles.eventAction}>{formatAction(evt.actionType)}</span>
                    <span className={styles.eventRepo}>{evt.repository}</span>
                  </div>
                  <div className={styles.eventRight}>
                    <RiskBadge level={evt.riskLevel} score={evt.riskScore} />
                    <DecisionBadge decision={evt.decision} />
                    <span className={styles.eventTime}>{timeAgo(evt.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Active Agents */}
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Active Agents</h2>
          </div>
          {!stats || stats.recentAgentIds.length === 0 ? (
            <EmptyState message="No agent activity detected yet." />
          ) : (
            <div className={styles.agentList}>
              {stats.recentAgentIds.map((agentId) => (
                <div key={agentId} className={styles.agentRow}>
                  <span className={styles.agentIcon}>🤖</span>
                  <div>
                    <div className={styles.agentId}>{agentId}</div>
                    <div className={styles.agentType}>AI Agent Identity</div>
                  </div>
                  <span className={styles.agentPill}>AGENT</span>
                </div>
              ))}
            </div>
          )}

          <div className={styles.identityNote}>
            <InfoIcon />
            <div>
              <strong>Identity Separation</strong>
              <p>Humans and agents use separate credentials. All agent actions carry an explicit identity marker — no heuristics needed.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatCard({
  label, value, icon, color, sub, link, linkLabel, valueSuffix,
}: {
  label: string; value: number; icon: React.ReactNode; color: string;
  sub?: string; link?: string; linkLabel?: string; valueSuffix?: string;
}) {
  return (
    <div className={[styles.statCard, styles[`card_${color}`]].join(' ')}>
      <div className={styles.statTop}>
        <span className={styles.statIcon}>{icon}</span>
        <span className={styles.statLabel}>{label}</span>
      </div>
      <div className={styles.statValue}>{value.toLocaleString()}{valueSuffix}</div>
      {sub && <div className={styles.statSub}>{sub}</div>}
      {link && linkLabel && (
        <Link to={link} className={styles.statLink}>{linkLabel} →</Link>
      )}
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return <div className={styles.empty}>{message}</div>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatAction(t: string) {
  return t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function LockIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>;
}
function ActivityIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>;
}
function CheckIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>;
}
function BlockIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>;
}
function ClockIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>;
}
function RobotIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M12 3v4m-3 4h6M8 15h.01M16 15h.01"/><path d="M9 7H5a2 2 0 0 0-2 2v2m20-2a2 2 0 0 0-2-2h-4"/></svg>;
}
function PersonIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>;
}
function InfoIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>;
}
function BotAlertIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7H3a7 7 0 0 1 7-7h1V5.73A2 2 0 0 1 10 4a2 2 0 0 1 2-2z"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/><line x1="9" y1="18" x2="9" y2="18"/><line x1="15" y1="18" x2="15" y2="18"/><line x1="12" y1="11" x2="12" y2="14"/></svg>;
}
function ScanIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="8" y1="12" x2="16" y2="12"/></svg>;
}
