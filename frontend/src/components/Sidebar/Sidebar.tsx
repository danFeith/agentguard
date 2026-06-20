import { NavLink } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useSocket } from '../../hooks/useSocket';
import styles from './Sidebar.module.css';

const navItems = [
  { to: '/dashboard', label: 'Dashboard',      icon: <GridIcon /> },
  { to: '/live-feed', label: 'Live Feed',      icon: <ActivityIcon />, live: true },
  { to: '/approvals', label: 'Approval Queue', icon: <ShieldIcon />,  badge: true },
  { to: '/agents',    label: 'Agents',         icon: <RobotIcon /> },
  { to: '/providers', label: 'Providers',      icon: <PlugIcon /> },
  { to: '/policies',  label: 'Policies',       icon: <ScrollIcon /> },
  { to: '/audit',     label: 'Audit Log',      icon: <ClipboardIcon /> },
];

export default function Sidebar() {
  const [pendingCount, setPendingCount] = useState(0);

  const fetchPending = async () => {
    try {
      const stats = await api.events.stats();
      setPendingCount(stats.pendingApprovals);
    } catch (_) {
      // ignore
    }
  };

  useEffect(() => { fetchPending(); }, []);

  useSocket({
    onStatsUpdate: fetchPending,
    onEventUpdate: fetchPending,
  });

  return (
    <aside className={styles.sidebar}>
      {/* Logo */}
      <div className={styles.logo}>
        <ShieldLockIcon />
        <div>
          <div className={styles.logoTitle}>AgentGuard</div>
          <div className={styles.logoSub}>Runtime Governance</div>
        </div>
      </div>

      {/* Navigation */}
      <nav className={styles.nav}>
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              [styles.navItem, isActive ? styles.navItemActive : ''].join(' ')
            }
          >
            <span className={styles.navIcon}>{item.icon}</span>
            <span className={styles.navLabel}>{item.label}</span>
            {item.live && <span className={styles.liveDot} />}
            {item.badge && pendingCount > 0 && (
              <span className={styles.badge}>{pendingCount}</span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Footer */}
      <div className={styles.footer}>
        <div className={styles.footerNote}>
          <span className={styles.footerDot} />
          <span>GitHub Connector Active</span>
        </div>
        <div className={styles.footerVersion}>v1.0.0 POC</div>
      </div>
    </aside>
  );
}

// ─── Icons (inline SVG) ───────────────────────────────────────────────────────

function ShieldLockIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
      <rect x="9" y="11" width="6" height="5" rx="1"/>
      <circle cx="12" cy="10" r="1" fill="currentColor"/>
    </svg>
  );
}

function GridIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
      <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
    </svg>
  );
}

function ActivityIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
    </svg>
  );
}

function ScrollIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/>
      <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>
    </svg>
  );
}

function ClipboardIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>
    </svg>
  );
}

function PlugIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22v-5M9 8V2M15 8V2M9 8h6a4 4 0 0 1 0 8h-6a4 4 0 0 1 0-8zM12 17v-4"/>
    </svg>
  );
}

function RobotIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="10" rx="2"/>
      <path d="M12 3v4m-3 4h6M8 15h.01M16 15h.01"/>
      <path d="M9 7H5a2 2 0 0 0-2 2v2m20-2a2 2 0 0 0-2-2h-4"/>
    </svg>
  );
}

