import { useEffect, useState, useCallback } from 'react';
import { api } from '../../api/client';
import type { Policy, CustomProvider } from '../../types';
import styles from './Policies.module.css';

// ─── Provider ↔ Policy matching ───────────────────────────────────────────────

/** Simple glob match: supports * (any sequence) and ? (any char) */
function globMatch(pattern: string, str: string): boolean {
  if (pattern === '*') return true;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  try {
    return new RegExp(`^${escaped}$`).test(str);
  } catch {
    return pattern === str;
  }
}

/** Returns providers whose action types match the policy's actionPattern */
function providersForPolicy(policy: Policy, providers: CustomProvider[]): CustomProvider[] {
  if (!providers.length) return [];
  return providers.filter((p) =>
    p.rules.some((r) => r.actionType && globMatch(policy.actionPattern, r.actionType))
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function Policies() {
  const [policies,  setPolicies]  = useState<Policy[]>([]);
  const [providers, setProviders] = useState<CustomProvider[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [editing,   setEditing]   = useState<Policy | null>(null);
  const [creating,  setCreating]  = useState(false);
  const [saving,    setSaving]    = useState(false);
  const [error,     setError]     = useState<string | null>(null);

  // Provider filter: null = show all
  const [providerFilter, setProviderFilter] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [policyData, providerData] = await Promise.all([
      api.policies.list(),
      api.providers.list(),
    ]);
    setPolicies(policyData);
    setProviders(providerData);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleToggle = async (policy: Policy) => {
    const updated = await api.policies.update(policy.id, { enabled: !policy.enabled });
    setPolicies((ps) => ps.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this policy?')) return;
    await api.policies.delete(id);
    setPolicies((ps) => ps.filter((p) => p.id !== id));
  };

  const handleSave = async (data: Partial<Policy>) => {
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        const updated = await api.policies.update(editing.id, data);
        setPolicies((ps) => ps.map((p) => (p.id === updated.id ? updated : p)));
        setEditing(null);
      } else {
        const created = await api.policies.create(data);
        setPolicies((ps) => [...ps, created].sort((a, b) => b.priority - a.priority));
        setCreating(false);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  // ── Filter logic ───────────────────────────────────────────────────────────

  const selectedProvider = providers.find((p) => p.id === providerFilter) ?? null;

  const filteredPolicies = providerFilter === null
    ? policies
    : policies.filter((policy) => {
        const matchedProviders = providersForPolicy(policy, providers);
        return matchedProviders.some((p) => p.id === providerFilter);
      });

  if (loading) return <div className={styles.loading}>Loading…</div>;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Policies</h1>
          <p className={styles.subtitle}>Define runtime governance rules for agent actions</p>
        </div>
        <button className={styles.btnCreate} onClick={() => setCreating(true)}>
          + New Policy
        </button>
      </div>

      {/* Info banner */}
      <div className={styles.infoBanner}>
        <div className={styles.infoGrid}>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>Pattern matching</span>
            <span className={styles.infoText}>Glob patterns supported: <code>pr_*</code>, <code>*_push</code>, <code>*</code></span>
          </div>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>Priority</span>
            <span className={styles.infoText}>Higher number wins when multiple policies match</span>
          </div>
          <div className={styles.infoItem}>
            <span className={styles.infoLabel}>Risk threshold</span>
            <span className={styles.infoText}>0 = match on action pattern alone</span>
          </div>
        </div>
      </div>

      {/* Provider filter bar */}
      <div className={styles.filterBar}>
        <button
          className={[styles.filterChip, providerFilter === null ? styles.filterChipActive : ''].join(' ')}
          onClick={() => setProviderFilter(null)}
        >
          All Providers
        </button>
        {providers.map((p) => (
          <button
            key={p.id}
            className={[styles.filterChip, providerFilter === p.id ? styles.filterChipActive : ''].join(' ')}
            onClick={() => setProviderFilter(p.id === providerFilter ? null : p.id)}
          >
            {p.name}
            {p.type === 'builtin' && <span className={styles.filterBuiltin}>built-in</span>}
          </button>
        ))}
        {selectedProvider && (
          <span className={styles.filterCount}>
            {filteredPolicies.length} polic{filteredPolicies.length !== 1 ? 'ies' : 'y'}
          </span>
        )}
      </div>

      {/* Policy Form Modal */}
      {(creating || editing) && (
        <PolicyForm
          initial={editing ?? undefined}
          providers={providers}
          saving={saving}
          error={error}
          onSave={handleSave}
          onCancel={() => { setEditing(null); setCreating(false); setError(null); }}
        />
      )}

      {/* Policy Table */}
      <div className={styles.table}>
        <div className={styles.tableHeader}>
          <div className={styles.col_name}>Policy</div>
          <div className={styles.col_pattern}>Pattern · Provider</div>
          <div className={styles.col_actor}>Actor</div>
          <div className={styles.col_decision}>Decision</div>
          <div className={styles.col_priority}>Priority</div>
          <div className={styles.col_status}>Status</div>
          <div className={styles.col_actions} />
        </div>

        {filteredPolicies.length === 0 && (
          <div className={styles.emptyFilter}>
            No policies match this provider's action types.
          </div>
        )}

        {filteredPolicies.map((policy) => {
          const matchedProviders = providersForPolicy(policy, providers);
          return (
            <div key={policy.id} className={[styles.row, !policy.enabled ? styles.rowDisabled : ''].join(' ')}>
              <div className={styles.col_name}>
                <div className={styles.policyName}>{policy.name}</div>
                <div className={styles.policyDesc}>{policy.description}</div>
              </div>

              <div className={styles.col_pattern}>
                <code className={styles.pattern}>{policy.actionPattern}</code>
                <div className={styles.patternProviders}>
                  {policy.actionPattern === '*' ? (
                    <span className={styles.providerChip + ' ' + styles.providerChipGlobal}>All providers</span>
                  ) : matchedProviders.length > 0 ? (
                    matchedProviders.map((p) => (
                      <span key={p.id} className={[styles.providerChip, styles[`provider_${p.id}`]].join(' ')}>
                        {p.name}
                      </span>
                    ))
                  ) : (
                    <span className={styles.providerChipUnknown}>No provider</span>
                  )}
                </div>
              </div>

              <div className={styles.col_actor}>
                <span className={[styles.actorChip, styles[`actor_${policy.actorType.toLowerCase()}`]].join(' ')}>
                  {policy.actorType}
                </span>
              </div>
              <div className={styles.col_decision}>
                <span className={[styles.decisionChip, styles[`decision_${policy.decision.toLowerCase().replace('_', '')}`]].join(' ')}>
                  {formatDecision(policy.decision)}
                </span>
              </div>
              <div className={styles.col_priority}>
                <span className={styles.priority}>{policy.priority}</span>
              </div>
              <div className={styles.col_status}>
                <button
                  className={[styles.toggle, policy.enabled ? styles.toggleOn : styles.toggleOff].join(' ')}
                  onClick={() => handleToggle(policy)}
                  title={policy.enabled ? 'Disable' : 'Enable'}
                >
                  {policy.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
              <div className={styles.col_actions}>
                <button className={styles.iconBtn} onClick={() => setEditing(policy)} title="Edit">
                  <EditIcon />
                </button>
                <button className={styles.iconBtn} onClick={() => handleDelete(policy.id)} title="Delete">
                  <TrashIcon />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Policy Form ──────────────────────────────────────────────────────────────

function PolicyForm({
  initial,
  providers,
  saving,
  error,
  onSave,
  onCancel,
}: {
  initial?: Policy;
  providers: CustomProvider[];
  saving: boolean;
  error: string | null;
  onSave: (data: Partial<Policy>) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Partial<Policy>>(
    initial ?? {
      name: '',
      description: '',
      actionPattern: '',
      actorType: 'AGENT',
      riskThreshold: 0,
      decision: 'REQUIRE_APPROVAL',
      priority: 50,
      enabled: true,
    }
  );
  const [pickerOpen, setPickerOpen] = useState(false);

  const set = (k: keyof Policy, v: unknown) =>
    setForm((f) => ({ ...f, [k]: v }));

  // Collect all action types grouped by provider
  const actionTypesByProvider = providers.map((p) => ({
    provider: p,
    actionTypes: p.rules.map((r) => r.actionType).filter(Boolean),
  })).filter((g) => g.actionTypes.length > 0);

  return (
    <div className={styles.modalOverlay}>
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h2>{initial ? 'Edit Policy' : 'New Policy'}</h2>
          <button className={styles.modalClose} onClick={onCancel}>✕</button>
        </div>

        {error && <div className={styles.formError}>{error}</div>}

        <div className={styles.formGrid}>
          <label className={styles.formField}>
            <span>Policy Name</span>
            <input
              value={form.name ?? ''}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Block agent force pushes"
              className={styles.input}
            />
          </label>

          <label className={styles.formField}>
            <span>Description</span>
            <input
              value={form.description ?? ''}
              onChange={(e) => set('description', e.target.value)}
              placeholder="Describe what this policy enforces…"
              className={styles.input}
            />
          </label>

          {/* Action Pattern + picker */}
          <div className={styles.formField}>
            <span>Action Pattern</span>
            <div className={styles.patternRow}>
              <input
                value={form.actionPattern ?? ''}
                onChange={(e) => set('actionPattern', e.target.value)}
                placeholder="force_push  or  pr_*  or  confluence_*  or  *"
                className={styles.input}
                style={{ fontFamily: 'var(--font-mono)', flex: 1 }}
              />
              <button
                type="button"
                className={styles.pickerToggle}
                onClick={() => setPickerOpen((v) => !v)}
                title="Pick an action type from a provider"
              >
                Browse…
              </button>
            </div>

            {pickerOpen && (
              <div className={styles.actionTypePicker}>
                {actionTypesByProvider.map(({ provider, actionTypes }) => (
                  <div key={provider.id} className={styles.pickerGroup}>
                    <div className={styles.pickerGroupLabel}>{provider.name}</div>
                    <div className={styles.pickerChips}>
                      {actionTypes.map((at) => (
                        <button
                          key={at}
                          type="button"
                          className={[
                            styles.pickerChip,
                            form.actionPattern === at ? styles.pickerChipSelected : '',
                          ].join(' ')}
                          onClick={() => { set('actionPattern', at); setPickerOpen(false); }}
                        >
                          {at}
                        </button>
                      ))}
                      {/* Wildcard shortcut for this provider */}
                      <button
                        type="button"
                        className={styles.pickerChipWild}
                        onClick={() => {
                          const prefix = actionTypes[0]?.split('_')[0] ?? provider.id;
                          set('actionPattern', `${prefix}_*`);
                          setPickerOpen(false);
                        }}
                        title={`Match all ${provider.name} actions`}
                      >
                        {actionTypes[0]?.split('_')[0] ?? provider.id}_* (all)
                      </button>
                    </div>
                  </div>
                ))}
                <div className={styles.pickerGroup}>
                  <div className={styles.pickerGroupLabel}>Global</div>
                  <div className={styles.pickerChips}>
                    <button
                      type="button"
                      className={[styles.pickerChip, form.actionPattern === '*' ? styles.pickerChipSelected : ''].join(' ')}
                      onClick={() => { set('actionPattern', '*'); setPickerOpen(false); }}
                    >
                      * (all actions)
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className={styles.formRow}>
            <label className={styles.formField}>
              <span>Actor Type</span>
              <select
                value={form.actorType ?? 'AGENT'}
                onChange={(e) => set('actorType', e.target.value)}
                className={styles.select}
              >
                <option value="AGENT">AGENT</option>
                <option value="HUMAN">HUMAN</option>
                <option value="ANY">ANY</option>
              </select>
            </label>

            <label className={styles.formField}>
              <span>Decision</span>
              <select
                value={form.decision ?? 'REQUIRE_APPROVAL'}
                onChange={(e) => set('decision', e.target.value)}
                className={styles.select}
              >
                <option value="ALLOW">Allow</option>
                <option value="REQUIRE_APPROVAL">Require Approval</option>
                <option value="BLOCK">Block</option>
              </select>
            </label>

            <label className={styles.formField}>
              <span>Priority</span>
              <input
                type="number"
                value={form.priority ?? 50}
                onChange={(e) => set('priority', parseInt(e.target.value))}
                className={styles.input}
                min={0} max={100}
              />
            </label>

            <label className={styles.formField}>
              <span>Risk Threshold</span>
              <input
                type="number"
                value={form.riskThreshold ?? 0}
                onChange={(e) => set('riskThreshold', parseInt(e.target.value))}
                className={styles.input}
                min={0} max={100}
              />
            </label>
          </div>
        </div>

        <div className={styles.modalFooter}>
          <button className={styles.btnCancel} onClick={onCancel}>Cancel</button>
          <button
            className={styles.btnSave}
            onClick={() => onSave(form)}
            disabled={saving}
          >
            {saving ? 'Saving…' : initial ? 'Save Changes' : 'Create Policy'}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatDecision(d: string) {
  const map: Record<string, string> = {
    ALLOW: 'Allow',
    BLOCK: 'Block',
    REQUIRE_APPROVAL: 'Require Approval',
  };
  return map[d] ?? d;
}

function EditIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>;
}

function TrashIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>;
}
