import { useState } from 'react';
import type { DetectionSignal, SuspicionLevel } from '../../types';
import styles from './AiSuspicion.module.css';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getSuspicionLevel(score: number): SuspicionLevel {
  if (score >= 80) return 'critical';
  if (score >= 60) return 'high';
  if (score >= 35) return 'medium';
  if (score >= 10) return 'low';
  return 'none';
}

function getSuspicionLabel(score: number): string {
  const labels: Record<SuspicionLevel, string> = {
    none:     'No AI Suspicion',
    low:      'Low Suspicion',
    medium:   'Possible AI-Assisted',
    high:     'Likely AI-Assisted',
    critical: 'Suspicious AI Behavior',
  };
  return labels[getSuspicionLevel(score)];
}

// ─── Badge (inline use in event rows) ────────────────────────────────────────

interface AiSuspicionBadgeProps {
  score: number;
  possible: boolean;
}

export function AiSuspicionBadge({ score, possible }: AiSuspicionBadgeProps) {
  if (!possible) return null;

  const level = getSuspicionLevel(score);
  return (
    <span className={[styles.badge, styles[`level_${level}`]].join(' ')}>
      ⚡ {getSuspicionLabel(score)} · {score}%
    </span>
  );
}

// ─── Full panel (detail / approval queue) ────────────────────────────────────

interface AiSuspicionPanelProps {
  score: number;
  possible: boolean;
  signals: DetectionSignal[];
}

export function AiSuspicionPanel({ score, possible, signals }: AiSuspicionPanelProps) {
  const [expanded, setExpanded] = useState(false);

  if (!possible && signals.length === 0) {
    return (
      <div className={[styles.panel, styles.panelClean].join(' ')}>
        <span className={styles.cleanIcon}>✓</span>
        <span className={styles.cleanLabel}>No behavioral anomalies detected</span>
      </div>
    );
  }

  const level = getSuspicionLevel(score);
  const label = getSuspicionLabel(score);

  return (
    <div className={[styles.panel, styles[`panel_${level}`]].join(' ')}>
      <div className={styles.panelHeader} onClick={() => setExpanded((v) => !v)}>
        <div className={styles.panelLeft}>
          <span className={styles.panelIcon}>⚡</span>
          <span className={styles.panelLabel}>{label}</span>
          <span className={styles.panelScore}>{score}% confidence</span>
        </div>
        <div className={styles.panelRight}>
          <div className={styles.scoreBar}>
            <div
              className={[styles.scoreBarFill, styles[`fill_${level}`]].join(' ')}
              style={{ width: `${score}%` }}
            />
          </div>
          {signals.length > 0 && (
            <button className={styles.toggle}>
              {signals.length} signal{signals.length !== 1 ? 's' : ''} {expanded ? '▲' : '▼'}
            </button>
          )}
        </div>
      </div>

      {expanded && signals.length > 0 && (
        <ul className={styles.signalList}>
          {signals.map((s, i) => (
            <li key={i} className={styles.signalItem}>
              <span className={styles.signalWeight}>+{s.weight}</span>
              <span className={styles.signalType}>{s.type.replace(/_/g, ' ')}</span>
              <span className={styles.signalDesc}>{s.description}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
