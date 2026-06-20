import type { ActionEvent, Agent, CustomProvider, DashboardStats, EventsResponse, Policy, ProviderRule } from '../types';

const BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? res.statusText);
  }
  return res.json() as Promise<T>;
}

// ─── Events ───────────────────────────────────────────────────────────────────

export interface EventFilters {
  actorType?: string;
  decision?:  string;
  riskLevel?: string;
  search?:    string;
  limit?:     number;
  offset?:    number;
}

export const api = {
  events: {
    list:  (filters: EventFilters = {}) => {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v !== undefined && v !== '') params.set(k, String(v));
      });
      return request<EventsResponse>(`/events?${params}`);
    },
    get:   (id: string) => request<ActionEvent>(`/events/${id}`),
    stats: ()           => request<DashboardStats>('/events/stats'),
  },

  policies: {
    list:   ()                          => request<Policy[]>('/policies'),
    get:    (id: string)                => request<Policy>(`/policies/${id}`),
    create: (data: Partial<Policy>)     => request<Policy>('/policies', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Policy>) =>
      request<Policy>(`/policies/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string)                => request<void>(`/policies/${id}`, { method: 'DELETE' }),
  },

  approvals: {
    list:    ()                                              => request<ActionEvent[]>('/approvals'),
    approve: (id: string, approvedBy = 'admin')              =>
      request<ActionEvent>(`/approvals/${id}/approve`, { method: 'POST', body: JSON.stringify({ approvedBy }) }),
    reject:  (id: string, rejectedBy = 'admin')              =>
      request<ActionEvent>(`/approvals/${id}/reject`,  { method: 'POST', body: JSON.stringify({ rejectedBy }) }),
  },

  simulate: {
    run: (data: {
      actorId: string;
      actorName: string;
      actorType: 'HUMAN' | 'AGENT';
      repository: string;
      actionType: string;
      payload?: Record<string, unknown>;
    }) => request<{ eventId: string; decision: string; riskScore: number; riskLevel: string; reasoning: string; event: ActionEvent }>(
      '/simulate', { method: 'POST', body: JSON.stringify(data) }
    ),
    actions: () => request<Array<{ actionType: string; baseRiskScore: number; riskLevel: string }>>('/simulate/actions'),
  },

  // ── Agents ─────────────────────────────────────────────────────────────────
  // Agents are auto-registered on first hook call — no manual POST needed.

  agents: {
    list:   () => request<Agent[]>('/agents'),
    toggle: (id: string, enabled: boolean) =>
      request<Agent>(`/agents/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
  },

  // ── Providers ──────────────────────────────────────────────────────────────

  providers: {
    list: () => request<CustomProvider[]>('/providers'),
    create: (data: { name: string; description?: string; shellCommands?: string[]; rules?: ProviderRule[] }) =>
      request<CustomProvider>('/providers', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: { name?: string; description?: string; enabled?: boolean; shellCommands?: string[]; rules?: ProviderRule[] }) =>
      request<CustomProvider>(`/providers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => request<{ deleted: boolean; id: string }>(`/providers/${id}`, { method: 'DELETE' }),
  },
};
