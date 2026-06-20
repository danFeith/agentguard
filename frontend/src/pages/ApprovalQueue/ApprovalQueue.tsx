import { useEffect, useState, useCallback } from 'react';
import { api } from '../../api/client';
import { useSocket } from '../../hooks/useSocket';
import { RiskBadge, ActorBadge } from '../../components/Badge/Badge';
import { AiSuspicionPanel } from '../../components/AiSuspicion/AiSuspicion';
import type { ActionEvent } from '../../types';
import styles from './ApprovalQueue.module.css';

export default function ApprovalQueue() {
  const [pending, setPending]     = useState<ActionEvent[]>([]);
  const [loading, setLoading]     = useState(true);
  const [working, setWorking]     = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<{ id: string; decision: 'APPROVED' | 'REJECTED' } | null>(null);

  const load = useCallback(async () => {
    const data = await api.approvals.list();
    setPending(data);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  useSocket({
    onNewEvent:    (e) => { if (e.decision === 'PENDING_APPROVAL') setPending((p) => [e, ...p]); },
    onEventUpdate: (e) => { setPending((p) => p.filter((x) => x.id !== e.id)); },
  });

  const handleApprove = async (id: string) => {
    setWorking(id);
    try {
      await api.approvals.approve(id);
      setLastAction({ id, decision: 'APPROVED' });
      setPending((p) => p.filter((e) => e.id !== id));
    } finally {
      setWorking(null);
    }
  };

  const handleReject = async (id: string) => {
    setWorking(id);
    try {
      await api.approvals.reject(id);
      setLastAction({ id, decision: 'REJECTED' });
      setPending((p) => p.filter((e) => e.id !== id));
    } finally {
      setWorking(null);
    }
  };

  if (loading) return <div className={styles.loading}>Loading…</div>;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Approval Queue</h1>
          <p className={styles.subtitle}>
            Agent actions that require human sign-off before proceeding
          </p>
        </div>
        {pending.length > 0 && (
          <div className={styles.countBadge}>
            {pending.length} pending
          </div>
        )}
      </div>

      {/* Philosophy note */}
      <div className={styles.philNote}>
        <KeyIcon />
        <div>
          <strong>Permissions are not enough</strong>
          <span> — An agent may <em>have permission</em> to approve a PR or delete a branch,
          but AgentGuard asks: <em>should it happen right now?</em>
          Human judgment is the final gate for high-risk actions.</span>
        </div>
      </div>

      {/* Last action toast */}
      {lastAction && (
        <div className={[
          styles.toast,
          lastAction.decision === 'APPROVED' ? styles.toastApproved : styles.toastRejected,
        ].join(' ')}>
          {lastAction.decision === 'APPROVED'
            ? '✓ Action approved and logged to audit trail.'
            : '✗ Action rejected and logged to audit trail.'}
        </div>
      )}

      {/* Queue */}
      {pending.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyIcon}>✓</div>
          <h3>All clear</h3>
          <p>No actions awaiting approval. The queue is empty.</p>
        </div>
      ) : (
        <div className={styles.queue}>
          {pending.map((evt) => (
            <ApprovalCard
              key={evt.id}
              event={evt}
              working={working === evt.id}
              onApprove={() => handleApprove(evt.id)}
              onReject={() => handleReject(evt.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Approval Card ────────────────────────────────────────────────────────────

function ApprovalCard({
  event: evt,
  working,
  onApprove,
  onReject,
}: {
  event: ActionEvent;
  working: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className={styles.card}>
      <div className={styles.cardTop}>
        <div className={styles.cardMeta}>
          <ActorBadge type={evt.actorType} name={evt.actorName} />
          <span className={styles.actionLabel}>{formatAction(evt.actionType)}</span>
          <span className={styles.repo}>{evt.repository}</span>
        </div>
        <div className={styles.cardBadges}>
          <RiskBadge level={evt.riskLevel} score={evt.riskScore} />
        </div>
      </div>

      <div className={styles.cardBody}>
        <div className={styles.reasoning}>{evt.reasoning}</div>

        <AiSuspicionPanel
          score={evt.aiConfidenceScore}
          possible={evt.possibleAiAssisted}
          signals={evt.detectionSignals ?? []}
        />

        {Object.keys(evt.payload).length > 0 && (
          <div className={styles.payloadGrid}>
            {Object.entries(evt.payload)
              .filter(([, v]) => v !== null && v !== undefined)
              .slice(0, 6)
              .map(([k, v]) => (
                <div key={k} className={styles.payloadItem}>
                  <span className={styles.payloadKey}>{k}</span>
                  <span className={styles.payloadVal}>{String(v)}</span>
                </div>
              ))}
          </div>
        )}
      </div>

      <div className={styles.cardFooter}>
        <span className={styles.time}>{new Date(evt.createdAt).toLocaleString()}</span>
        <div className={styles.actions}>
          <button
            className={styles.btnReject}
            onClick={onReject}
            disabled={working}
          >
            {working ? '…' : 'Reject'}
          </button>
          <button
            className={styles.btnApprove}
            onClick={onApprove}
            disabled={working}
          >
            {working ? '…' : 'Approve'}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatAction(t: string) {
  return t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function KeyIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>;
}
