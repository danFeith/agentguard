import { useEffect, useState, useCallback } from 'react';
import { api } from '../../api/client';
import type { EventFilters } from '../../api/client';
import { RiskBadge, DecisionBadge, ActorBadge } from '../../components/Badge/Badge';
import type { ActionEvent } from '../../types';
import styles from './AuditLog.module.css';

const PAGE_SIZE = 25;

export default function AuditLog() {
  const [events, setEvents]   = useState<ActionEvent[]>([]);
  const [total, setTotal]     = useState(0);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset]   = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  const [filters, setFilters] = useState<EventFilters>({
    actorType: '',
    decision:  '',
    riskLevel: '',
    search:    '',
  });

  const load = useCallback(async (f: EventFilters, off: number) => {
    setLoading(true);
    try {
      const data = await api.events.list({ ...f, limit: PAGE_SIZE, offset: off });
      setEvents(data.events);
      setTotal(data.total);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(filters, offset);
  }, [load, filters, offset]);

  const updateFilter = (k: keyof EventFilters, v: string) => {
    setOffset(0);
    setFilters((f) => ({ ...f, [k]: v }));
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Audit Log</h1>
          <p className={styles.subtitle}>Immutable record of every intercepted action</p>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.totalBadge}>{total.toLocaleString()} records</span>
        </div>
      </div>

      {/* Filters */}
      <div className={styles.filters}>
        <input
          className={styles.searchInput}
          placeholder="Search actor, repo, action, reasoning…"
          value={filters.search ?? ''}
          onChange={(e) => updateFilter('search', e.target.value)}
        />
        <select
          className={styles.select}
          value={filters.actorType ?? ''}
          onChange={(e) => updateFilter('actorType', e.target.value)}
        >
          <option value="">All Actors</option>
          <option value="AGENT">Agent</option>
          <option value="HUMAN">Human</option>
        </select>
        <select
          className={styles.select}
          value={filters.decision ?? ''}
          onChange={(e) => updateFilter('decision', e.target.value)}
        >
          <option value="">All Decisions</option>
          <option value="ALLOW">Allowed</option>
          <option value="BLOCK">Blocked</option>
          <option value="PENDING_APPROVAL">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
        <select
          className={styles.select}
          value={filters.riskLevel ?? ''}
          onChange={(e) => updateFilter('riskLevel', e.target.value)}
        >
          <option value="">All Risk Levels</option>
          <option value="LOW">Low</option>
          <option value="MEDIUM">Medium</option>
          <option value="HIGH">High</option>
          <option value="CRITICAL">Critical</option>
        </select>
      </div>

      {/* Table */}
      <div className={styles.table}>
        <div className={styles.tableHead}>
          <div className={styles.c_time}>Timestamp</div>
          <div className={styles.c_actor}>Actor</div>
          <div className={styles.c_action}>Action</div>
          <div className={styles.c_repo}>Repository</div>
          <div className={styles.c_risk}>Risk</div>
          <div className={styles.c_decision}>Decision</div>
        </div>

        {loading ? (
          <div className={styles.loadingRow}>Loading…</div>
        ) : events.length === 0 ? (
          <div className={styles.emptyRow}>No events match your filters.</div>
        ) : (
          events.map((evt) => (
            <>
              <div
                key={evt.id}
                className={[
                  styles.row,
                  expanded === evt.id ? styles.rowExpanded : '',
                  evt.decision === 'BLOCK' ? styles.rowBlocked : '',
                ].join(' ')}
                onClick={() => setExpanded(expanded === evt.id ? null : evt.id)}
              >
                <div className={styles.c_time}>
                  <span className={styles.time}>{formatDate(evt.createdAt)}</span>
                </div>
                <div className={styles.c_actor}>
                  <ActorBadge type={evt.actorType} name={evt.actorName} />
                </div>
                <div className={styles.c_action}>
                  <span className={styles.action}>{formatAction(evt.actionType)}</span>
                </div>
                <div className={styles.c_repo}>
                  <span className={styles.repo}>{evt.repository}</span>
                </div>
                <div className={styles.c_risk}>
                  <RiskBadge level={evt.riskLevel} score={evt.riskScore} />
                </div>
                <div className={styles.c_decision}>
                  <DecisionBadge decision={evt.decision} />
                </div>
              </div>

              {expanded === evt.id && (
                <div key={`${evt.id}-exp`} className={styles.expandedRow}>
                  <div className={styles.expandedGrid}>
                    <div className={styles.expandedSection}>
                      <div className={styles.expandedLabel}>Reasoning</div>
                      <div className={styles.expandedText}>{evt.reasoning}</div>
                    </div>
                    {evt.approvedBy && (
                      <div className={styles.expandedSection}>
                        <div className={styles.expandedLabel}>
                          {evt.decision === 'APPROVED' ? 'Approved by' : 'Rejected by'}
                        </div>
                        <div className={styles.expandedText}>
                          {evt.approvedBy} · {formatDate(evt.approvedAt!)}
                        </div>
                      </div>
                    )}
                    <div className={styles.expandedSection}>
                      <div className={styles.expandedLabel}>Event ID</div>
                      <div className={styles.expandedMono}>{evt.id}</div>
                    </div>
                    <div className={styles.expandedSection}>
                      <div className={styles.expandedLabel}>Payload</div>
                      <pre className={styles.expandedPayload}>{JSON.stringify(evt.payload, null, 2)}</pre>
                    </div>
                  </div>
                </div>
              )}
            </>
          ))
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className={styles.pagination}>
          <span className={styles.pageInfo}>
            Page {currentPage} of {totalPages} · {total} total
          </span>
          <div className={styles.pageButtons}>
            <button
              className={styles.pageBtn}
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              ← Previous
            </button>
            <button
              className={styles.pageBtn}
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function formatAction(t: string) {
  return t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
}
