import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout/Layout';
import Dashboard     from './pages/Dashboard/Dashboard';
import LiveFeed      from './pages/LiveFeed/LiveFeed';
import ApprovalQueue from './pages/ApprovalQueue/ApprovalQueue';
import Agents        from './pages/Agents/Agents';
import Providers     from './pages/Providers/Providers';
import Policies      from './pages/Policies/Policies';
import AuditLog      from './pages/AuditLog/AuditLog';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="live-feed" element={<LiveFeed />} />
        <Route path="approvals" element={<ApprovalQueue />} />
        <Route path="agents"     element={<Agents />} />
        <Route path="providers"  element={<Providers />} />
        <Route path="policies"   element={<Policies />} />
        <Route path="audit"     element={<AuditLog />} />
      </Route>
    </Routes>
  );
}
