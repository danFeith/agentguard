import { useEffect, useState, useCallback } from 'react';
import { api } from '../../api/client';
import type { CustomProvider, Policy, ProviderRule } from '../../types';
import styles from './Providers.module.css';

// ─── Provider ↔ Policy matching (shared with Policies page) ──────────────────

function globMatch(pattern: string, str: string): boolean {
  if (pattern === '*') return true;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  try { return new RegExp(`^${escaped}$`).test(str); } catch { return pattern === str; }
}

function policiesForProvider(provider: CustomProvider, policies: Policy[]): Policy[] {
  const actionTypes = provider.rules.map((r) => r.actionType).filter(Boolean);
  return policies.filter((policy) =>
    policy.actionPattern === '*' ||
    actionTypes.some((at) => globMatch(policy.actionPattern, at))
  );
}

// ─── Blank form state ─────────────────────────────────────────────────────────

const BLANK_FORM = {
  name:          '',
  description:   '',
  shellCommands: '',   // comma-separated string in the form
  rules:         [] as ProviderRule[],
};

const BLANK_RULE: ProviderRule = {
  pattern:     '',
  actionType:  '',
  riskScore:   50,
  description: '',
};

// ─── Component ────────────────────────────────────────────────────────────────

export default function Providers() {
  const [providers, setProviders] = useState<CustomProvider[]>([]);
  const [policies,  setPolicies]  = useState<Policy[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState<string | null>(null);

  // Form state
  const [showForm,  setShowForm]  = useState(false);
  const [editId,    setEditId]    = useState<string | null>(null);
  const [form,      setForm]      = useState(BLANK_FORM);
  const [saving,    setSaving]    = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Expanded provider details
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // ── Load ───────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    try {
      const [providerData, policyData] = await Promise.all([
        api.providers.list(),
        api.policies.list(),
      ]);
      setProviders(providerData);
      setPolicies(policyData);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // ── Form helpers ───────────────────────────────────────────────────────────

  function openCreate() {
    setEditId(null);
    setForm(BLANK_FORM);
    setFormError(null);
    setShowForm(true);
  }

  function openEdit(p: CustomProvider) {
    setEditId(p.id);
    setForm({
      name:          p.name,
      description:   p.description,
      shellCommands: p.shellCommands.join(', '),
      rules:         p.rules.map((r) => ({ ...r })),
    });
    setFormError(null);
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditId(null);
    setForm(BLANK_FORM);
    setFormError(null);
  }

  async function handleSave() {
    if (!form.name.trim()) { setFormError('Name is required'); return; }
    if (form.rules.length === 0) { setFormError('Add at least one rule'); return; }
    for (const r of form.rules) {
      if (!r.pattern.trim())   { setFormError('Each rule needs a pattern'); return; }
      if (!r.actionType.trim()) { setFormError('Each rule needs an action type'); return; }
      if (r.riskScore < 0 || r.riskScore > 100) { setFormError('Risk score must be 0–100'); return; }
      try { new RegExp(r.pattern); } catch (_) { setFormError(`Invalid regex: ${r.pattern}`); return; }
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name:          form.name.trim(),
        description:   form.description.trim(),
        shellCommands: form.shellCommands.split(',').map((s) => s.trim()).filter(Boolean),
        rules:         form.rules,
      };
      if (editId) {
        const updated = await api.providers.update(editId, payload);
        setProviders((prev) => prev.map((p) => (p.id === editId ? updated : p)));
      } else {
        const created = await api.providers.create(payload);
        setProviders((prev) => [...prev, created]);
      }
      closeForm();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(p: CustomProvider) {
    try {
      const updated = await api.providers.update(p.id, { enabled: !p.enabled });
      setProviders((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDelete(p: CustomProvider) {
    if (!window.confirm(`Delete provider "${p.name}"? This cannot be undone.`)) return;
    try {
      await api.providers.delete(p.id);
      setProviders((prev) => prev.filter((x) => x.id !== p.id));
      if (editId === p.id) closeForm();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // ── Rule helpers ───────────────────────────────────────────────────────────

  function addRule() {
    setForm((f) => ({ ...f, rules: [...f.rules, { ...BLANK_RULE }] }));
  }

  function removeRule(idx: number) {
    setForm((f) => ({ ...f, rules: f.rules.filter((_, i) => i !== idx) }));
  }

  function updateRule(idx: number, patch: Partial<ProviderRule>) {
    setForm((f) => ({
      ...f,
      rules: f.rules.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    }));
  }

  // ── Expand toggle ──────────────────────────────────────────────────────────

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading) return <div className={styles.loading}>Loading…</div>;

  const builtIn = providers.filter((p) => p.type === 'builtin');
  const custom  = providers.filter((p) => p.type === 'custom');

  return (
    <div className={styles.page}>
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Providers</h1>
          <p className={styles.subtitle}>
            Extend AgentGuard to govern any third-party tool — Confluence, AWS, Jira, and more.
            Each provider defines which shell commands and regex patterns trigger governance rules.
          </p>
        </div>
        <button className={styles.addBtn} onClick={openCreate}>
          <PlusIcon size={14} /> Add Provider
        </button>
      </div>

      {error && <div className={styles.errorBanner}>{error}</div>}

      {/* ── Built-in providers ─────────────────────────────────────────── */}
      {builtIn.length > 0 && (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Built-in Providers</h2>
          <div className={styles.cardList}>
            {builtIn.map((p) => (
              <ProviderCard
                key={p.id}
                provider={p}
                policies={policiesForProvider(p, policies)}
                expanded={expanded.has(p.id)}
                onExpand={() => toggleExpand(p.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── Custom providers ───────────────────────────────────────────── */}
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Custom Providers</h2>
        {custom.length === 0 ? (
          <div className={styles.empty}>
            <PlugIcon size={32} />
            <p>No custom providers yet.</p>
            <p className={styles.emptyHint}>
              Click "Add Provider" to define rules for Confluence, Jira, AWS CLI,
              or any other tool your agents use.
            </p>
          </div>
        ) : (
          <div className={styles.cardList}>
            {custom.map((p) => (
              <ProviderCard
                key={p.id}
                provider={p}
                policies={policiesForProvider(p, policies)}
                expanded={expanded.has(p.id)}
                onExpand={() => toggleExpand(p.id)}
                onEdit={() => openEdit(p)}
                onToggle={() => handleToggle(p)}
                onDelete={() => handleDelete(p)}
              />
            ))}
          </div>
        )}
      </section>

      {/* ── Create / Edit form ─────────────────────────────────────────── */}
      {showForm && (
        <div className={styles.overlay} onClick={(e) => { if (e.target === e.currentTarget) closeForm(); }}>
          <div className={styles.modal}>
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle}>{editId ? 'Edit Provider' : 'New Provider'}</h2>
              <button className={styles.closeBtn} onClick={closeForm}><XIcon size={16} /></button>
            </div>

            <div className={styles.modalBody}>
              {formError && <div className={styles.formError}>{formError}</div>}

              {/* Name */}
              <label className={styles.label}>
                Name <span className={styles.required}>*</span>
                <input
                  className={styles.input}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Confluence"
                />
              </label>

              {/* Description */}
              <label className={styles.label}>
                Description
                <input
                  className={styles.input}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. Governs Confluence CLI operations"
                />
              </label>

              {/* Shell commands */}
              <label className={styles.label}>
                Shell commands <span className={styles.hint}>(comma-separated — leave blank to match any command)</span>
                <input
                  className={styles.input}
                  value={form.shellCommands}
                  onChange={(e) => setForm((f) => ({ ...f, shellCommands: e.target.value }))}
                  placeholder="e.g. confluence, cfn"
                />
              </label>

              {/* Rules */}
              <div className={styles.rulesSection}>
                <div className={styles.rulesHeader}>
                  <span className={styles.label} style={{ marginBottom: 0 }}>
                    Rules <span className={styles.required}>*</span>
                  </span>
                  <button className={styles.addRuleBtn} onClick={addRule}>
                    <PlusIcon size={12} /> Add Rule
                  </button>
                </div>

                {form.rules.length === 0 && (
                  <p className={styles.noRules}>No rules yet — add at least one rule to classify commands.</p>
                )}

                {form.rules.map((rule, idx) => (
                  <div key={idx} className={styles.ruleRow}>
                    <div className={styles.ruleFields}>
                      <label className={styles.ruleLabel}>
                        Regex pattern
                        <input
                          className={styles.input}
                          value={rule.pattern}
                          onChange={(e) => updateRule(idx, { pattern: e.target.value })}
                          placeholder="e.g. create.*page|publish"
                        />
                      </label>
                      <label className={styles.ruleLabel}>
                        Action type
                        <input
                          className={styles.input}
                          value={rule.actionType}
                          onChange={(e) => updateRule(idx, { actionType: e.target.value })}
                          placeholder="e.g. confluence_publish"
                        />
                      </label>
                      <label className={styles.ruleLabel}>
                        Risk score (0–100)
                        <input
                          className={styles.input}
                          type="number"
                          min={0}
                          max={100}
                          value={rule.riskScore}
                          onChange={(e) => updateRule(idx, { riskScore: Number(e.target.value) })}
                        />
                      </label>
                      <label className={styles.ruleLabel}>
                        Description
                        <input
                          className={styles.input}
                          value={rule.description ?? ''}
                          onChange={(e) => updateRule(idx, { description: e.target.value })}
                          placeholder="Optional"
                        />
                      </label>
                    </div>
                    <button
                      className={styles.removeRuleBtn}
                      onClick={() => removeRule(idx)}
                      title="Remove rule"
                    >
                      <XIcon size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button className={styles.cancelBtn} onClick={closeForm}>Cancel</button>
              <button className={styles.saveBtn} onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : editId ? 'Save Changes' : 'Create Provider'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── ProviderCard ─────────────────────────────────────────────────────────────

function ProviderCard({
  provider,
  policies,
  expanded,
  onExpand,
  onEdit,
  onToggle,
  onDelete,
}: {
  provider:  CustomProvider;
  policies:  Policy[];
  expanded:  boolean;
  onExpand:  () => void;
  onEdit?:   () => void;
  onToggle?: () => void;
  onDelete?: () => void;
}) {
  const isCustom = provider.type === 'custom';

  return (
    <div className={[styles.card, !provider.enabled ? styles.cardDisabled : ''].join(' ')}>
      <div className={styles.cardHeader}>
        <div className={styles.cardLeft}>
          <span className={styles.providerIcon}><PlugIcon size={16} /></span>
          <div>
            <div className={styles.cardName}>{provider.name}</div>
            {provider.description && (
              <div className={styles.cardDesc}>{provider.description}</div>
            )}
          </div>
        </div>

        <div className={styles.cardActions}>
          {/* Built-in badge or enabled toggle */}
          {isCustom ? (
            <button
              className={[styles.toggle, provider.enabled ? styles.toggleOn : styles.toggleOff].join(' ')}
              onClick={onToggle}
              title={provider.enabled ? 'Click to disable' : 'Click to enable'}
            >
              {provider.enabled ? 'Enabled' : 'Disabled'}
            </button>
          ) : (
            <span className={styles.builtinBadge}>Built-in</span>
          )}

          {/* Shell commands chips */}
          {provider.shellCommands.length > 0 && (
            <div className={styles.cmdChips}>
              {provider.shellCommands.map((cmd) => (
                <code key={cmd} className={styles.cmdChip}>{cmd}</code>
              ))}
            </div>
          )}

          {/* Rules count + expand */}
          <button className={styles.expandBtn} onClick={onExpand}>
            {provider.rules.length} rule{provider.rules.length !== 1 ? 's' : ''}
            <ChevronIcon size={14} rotated={expanded} />
          </button>

          {/* Edit / Delete (custom only) */}
          {isCustom && (
            <>
              <button className={styles.iconBtn} onClick={onEdit} title="Edit">
                <EditIcon size={14} />
              </button>
              <button className={[styles.iconBtn, styles.iconBtnDanger].join(' ')} onClick={onDelete} title="Delete">
                <TrashIcon size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Expanded: rules + policies */}
      {expanded && (
        <>
          {/* Rules table */}
          {provider.rules.length > 0 && (
            <div className={styles.rulesTable}>
              <div className={styles.rulesTableHeader}>
                <span>Pattern</span>
                <span>Action Type</span>
                <span>Risk Score</span>
                <span>Description</span>
              </div>
              {provider.rules.map((r, i) => (
                <div key={i} className={styles.rulesTableRow}>
                  <code className={styles.rulePattern}>{r.pattern || '—'}</code>
                  <span className={styles.ruleAction}>{r.actionType}</span>
                  <span className={[
                    styles.ruleScore,
                    r.riskScore >= 80 ? styles.scoreCritical :
                    r.riskScore >= 60 ? styles.scoreHigh :
                    r.riskScore >= 40 ? styles.scoreMedium : styles.scoreLow,
                  ].join(' ')}>{r.riskScore}</span>
                  <span className={styles.ruleDesc}>{r.description || '—'}</span>
                </div>
              ))}
            </div>
          )}

          {/* Related policies */}
          <div className={styles.relatedPolicies}>
            <div className={styles.relatedPoliciesHeader}>
              <PolicyIcon size={12} />
              Governing Policies
              <span className={styles.relatedCount}>{policies.length}</span>
            </div>

            {policies.length === 0 ? (
              <div className={styles.relatedEmpty}>
                No policies govern this provider's actions yet.{' '}
                <a href="/#/policies" className={styles.relatedLink}>Create one on the Policies page.</a>
              </div>
            ) : (
              <div className={styles.relatedPolicyList}>
                {policies.map((p) => (
                  <div key={p.id} className={[styles.relatedPolicyRow, !p.enabled ? styles.relatedPolicyDisabled : ''].join(' ')}>
                    <div className={styles.relatedPolicyLeft}>
                      <code className={styles.relatedPattern}>{p.actionPattern}</code>
                      <span className={styles.relatedName}>{p.name}</span>
                    </div>
                    <div className={styles.relatedPolicyRight}>
                      <span className={[styles.relatedDecision, styles[`relDecision_${p.decision.toLowerCase().replace('_','')}`]].join(' ')}>
                        {formatDecision(p.decision)}
                      </span>
                      <span className={styles.relatedActor}>{p.actorType}</span>
                      {!p.enabled && <span className={styles.relatedDisabledBadge}>disabled</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function formatDecision(d: string) {
  const map: Record<string, string> = { ALLOW: 'Allow', BLOCK: 'Block', REQUIRE_APPROVAL: 'Require Approval' };
  return map[d] ?? d;
}

function PolicyIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/>
      <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
    </svg>
  );
}

function PlusIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14M5 12h14"/>
    </svg>
  );
}

function XIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6 6 18M6 6l12 12"/>
    </svg>
  );
}

function PlugIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22v-5M9 8V2M15 8V2M9 8h6a4 4 0 0 1 0 8h-6a4 4 0 0 1 0-8zM12 17v-4"/>
    </svg>
  );
}

function ChevronIcon({ size = 16, rotated }: { size?: number; rotated?: boolean }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      style={{ transform: rotated ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}
    >
      <path d="m6 9 6 6 6-6"/>
    </svg>
  );
}

function EditIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
    </svg>
  );
}

function TrashIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6"/>
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
      <path d="M10 11v6M14 11v6"/>
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
    </svg>
  );
}
