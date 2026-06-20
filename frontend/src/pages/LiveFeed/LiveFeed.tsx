import { useEffect, useState, useCallback, useRef } from 'react';
import { api } from '../../api/client';
import { useSocket } from '../../hooks/useSocket';
import { RiskBadge, DecisionBadge, ActorBadge } from '../../components/Badge/Badge';
import { AiSuspicionBadge, AiSuspicionPanel } from '../../components/AiSuspicion/AiSuspicion';
import type { ActionEvent } from '../../types';
import styles from './LiveFeed.module.css';

export default function LiveFeed() {
  const [events, setEvents] = useState<ActionEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [newIds, setNewIds]   = useState<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const data = await api.events.list({ limit: 100 });
    setEvents(data.events);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  useSocket({
    onNewEvent: (evt) => {
      setEvents((prev) => [evt, ...prev.slice(0, 99)]);
      setNewIds((prev) => new Set(prev).add(evt.id));
      setTimeout(() => {
        setNewIds((prev) => {
          const next = new Set(prev);
          next.delete(evt.id);
          return next;
        });
      }, 2500);
    },
    onEventUpdate: (evt) => {
      setEvents((prev) => prev.map((e) => (e.id === evt.id ? evt : e)));
    },
  });

  if (loading) return <div className={styles.loading}>Loading…</div>;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Live Activity Feed</h1>
          <p className={styles.subtitle}>Real-time stream of all intercepted agent and human actions</p>
        </div>
        <div className={styles.livePill}>
          <span className={styles.liveDot} />
          Streaming live
        </div>
      </div>

      <div className={styles.feed} ref={listRef}>
        {events.length === 0 ? (
          <div className={styles.empty}>
            <div className={styles.emptyIcon}>📡</div>
            <h3>Waiting for events…</h3>
            <p>Run the simulation script to generate activity:</p>
            <code className={styles.emptyCmd}>cd scripts && npx ts-node simulate-agent.ts</code>
          </div>
        ) : (
          events.map((evt) => (
            <EventCard
              key={evt.id}
              event={evt}
              isNew={newIds.has(evt.id)}
            />
          ))
        )}
      </div>
    </div>
  );
}

function EventCard({ event: evt, isNew }: { event: ActionEvent; isNew: boolean }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className={[
        styles.card,
        isNew ? styles.cardNew : '',
        evt.decision === 'BLOCK' ? styles.cardBlocked : '',
        evt.decision === 'PENDING_APPROVAL' ? styles.cardPending : '',
      ].join(' ')}
    >
      <div className={styles.cardMain} onClick={() => setExpanded((v) => !v)}>
        {/* Time */}
        <div className={styles.time} title={evt.createdAt}>
          {formatTime(evt.createdAt)}
        </div>

        {/* Actor */}
        <ActorBadge type={evt.actorType} name={evt.actorName} />

        {/* Action */}
        <div className={styles.action}>
          {formatAction(evt.actionType)}
        </div>

        {/* Repo */}
        <div className={styles.repo}>{evt.repository}</div>

        {/* Risk */}
        <RiskBadge level={evt.riskLevel} score={evt.riskScore} />

        {/* AI suspicion */}
        <AiSuspicionBadge score={evt.aiConfidenceScore} possible={evt.possibleAiAssisted} />

        {/* Decision */}
        <DecisionBadge decision={evt.decision} />

        {/* Chevron */}
        <span className={[styles.chevron, expanded ? styles.chevronOpen : ''].join(' ')}>
          ›
        </span>
      </div>

      {/* Expanded details */}
      {expanded && (
        <div className={styles.details}>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Reasoning</span>
            <span className={styles.detailValue}>{evt.reasoning}</span>
          </div>
          {evt.matchedPolicy && (
            <div className={styles.detailRow}>
              <span className={styles.detailLabel}>Matched Policy</span>
              <span className={[styles.detailValue, styles.mono].join(' ')}>{evt.matchedPolicy}</span>
            </div>
          )}
          {evt.approvedBy && (
            <div className={styles.detailRow}>
              <span className={styles.detailLabel}>
                {evt.decision === 'APPROVED' ? 'Approved by' : 'Rejected by'}
              </span>
              <span className={styles.detailValue}>{evt.approvedBy} at {formatTime(evt.approvedAt!)}</span>
            </div>
          )}
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>AI Detection</span>
            <div className={styles.detailValue}>
              <AiSuspicionPanel
                score={evt.aiConfidenceScore}
                possible={evt.possibleAiAssisted}
                signals={evt.detectionSignals ?? []}
              />
            </div>
          </div>
          {evt.githubCommitSha && (
            <div className={styles.detailRow}>
              <span className={styles.detailLabel}>Commit SHA</span>
              <span className={[styles.detailValue, styles.mono].join(' ')}>
                {evt.githubCommitSha}
                {evt.githubStatusPosted && (
                  <span className={styles.ghStatusTag}> · GitHub status posted</span>
                )}
              </span>
            </div>
          )}
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Payload</span>
            <pre className={styles.payload}>{JSON.stringify(evt.payload, null, 2)}</pre>
          </div>
          <div className={styles.detailRow}>
            <span className={styles.detailLabel}>Event ID</span>
            <span className={[styles.detailValue, styles.mono].join(' ')}>{evt.id}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function formatAction(t: string) {
  return t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}
