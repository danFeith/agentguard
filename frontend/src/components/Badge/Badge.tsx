import type { Decision, RiskLevel, ActorType } from '../../types';
import styles from './Badge.module.css';

// ─── Risk Badge ───────────────────────────────────────────────────────────────

interface RiskBadgeProps {
  level: RiskLevel;
  score?: number;
}

export function RiskBadge({ level, score }: RiskBadgeProps) {
  return (
    <span className={[styles.badge, styles[`risk_${level.toLowerCase()}`]].join(' ')}>
      {level}{score !== undefined ? ` · ${score}` : ''}
    </span>
  );
}

// ─── Decision Badge ───────────────────────────────────────────────────────────

interface DecisionBadgeProps {
  decision: Decision;
}

export function DecisionBadge({ decision }: DecisionBadgeProps) {
  const labels: Record<Decision, string> = {
    ALLOW:            'Allowed',
    BLOCK:            'Blocked',
    PENDING_APPROVAL: 'Pending Approval',
    APPROVED:         'Approved',
    REJECTED:         'Rejected',
  };

  return (
    <span className={[styles.badge, styles[`decision_${decision.toLowerCase()}`]].join(' ')}>
      {labels[decision]}
    </span>
  );
}

// ─── Actor Badge ──────────────────────────────────────────────────────────────

interface ActorBadgeProps {
  type: ActorType;
  name?: string;
}

export function ActorBadge({ type, name }: ActorBadgeProps) {
  return (
    <span className={[styles.badge, styles[`actor_${type.toLowerCase()}`]].join(' ')}>
      {type === 'AGENT' ? '🤖' : '👤'} {name ?? type}
    </span>
  );
}
