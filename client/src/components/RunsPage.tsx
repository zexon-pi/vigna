import { useMemo, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Clock, Copy, Play, RotateCcw, Search, ShieldAlert } from 'lucide-react';
import type { Execution, Workflow } from '@automate/shared';

interface RunsPageProps {
  workflows: Workflow[];
  executions: Execution[];
  onRefresh: () => Promise<void>;
  onReplay: (execId: string) => Promise<void>;
  onApprove: (execId: string) => Promise<void>;
  onReject: (execId: string) => Promise<void>;
  onOpenWorkflow: (workflowId: string) => void;
}

type RunFilter = 'all' | 'success' | 'error' | 'waiting_approval' | 'running';

export function RunsPage({
  workflows,
  executions,
  onRefresh,
  onReplay,
  onApprove,
  onReject,
  onOpenWorkflow,
}: RunsPageProps) {
  const [filter, setFilter] = useState<RunFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(executions[0]?.id ?? null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyJson = async (key: string, payload: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setActionError('Could not copy the result. Please copy it manually.');
    }
  };

  const wfNameFor = (wfId: string) =>
    workflows.find((w) => w.id === wfId)?.name || 'Workflow';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return executions.filter((ex) => {
      if (filter !== 'all' && ex.status !== filter) return false;
      if (!q) return true;
      return (
        wfNameFor(ex.workflowId).toLowerCase().includes(q) ||
        ex.id.toLowerCase().includes(q)
      );
    });
  }, [executions, filter, query, workflows]);

  const selected = filtered.find((e) => e.id === selectedId) ?? filtered[0] ?? null;

  const runAction = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    setActionError('');
    try {
      await fn();
    } catch {
      setActionError('The action could not be completed. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="vigna-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">Workflow Runs</h1>
          <p className="vigna-page__subtitle">
            Inspect execution traces, replay runs, and handle approval checkpoints.
          </p>
        </div>
        <button
          type="button"
          className="vigna-btn-outline"
          style={{ flex: '0 0 auto' }}
          disabled={busyId === 'refresh'}
          onClick={() => void runAction('refresh', onRefresh)}
        >
          Refresh Runs
        </button>
      </div>

      {actionError && <p className="vigna-action-error" role="alert">{actionError}</p>}

      <div className="vigna-search-bar">
        <Search size={15} />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search runs by workflow name or execution ID..."
          aria-label="Search runs"
        />
      </div>

      <div className="vigna-pills" role="tablist" aria-label="Run status filters">
        {(
          [
            ['all', 'All'],
            ['success', 'Success'],
            ['error', 'Errors'],
            ['waiting_approval', 'Waiting Approval'],
            ['running', 'Running'],
          ] as Array<[RunFilter, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            className={`vigna-pill ${filter === id ? 'is-active' : ''}`}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="vigna-models-layout">
        {/* Left: Runs List */}
        <aside className="vigna-models-list">
          {filtered.map((ex) => {
            const isActive = selected?.id === ex.id;
            return (
              <button
                key={ex.id}
                type="button"
                className={`vigna-provider-item ${isActive ? 'is-active' : ''}`}
                onClick={() => setSelectedId(ex.id)}
              >
                {ex.status === 'error' ? (
                  <AlertCircle size={17} style={{ color: '#f87171', flexShrink: 0 }} />
                ) : ex.status === 'waiting_approval' ? (
                  <ShieldAlert size={17} style={{ color: '#facc15', flexShrink: 0 }} />
                ) : ex.status === 'running' ? (
                  <Clock size={17} style={{ color: '#c9ff3c', flexShrink: 0 }} />
                ) : (
                  <CheckCircle2 size={17} style={{ color: '#10b981', flexShrink: 0 }} />
                )}
                <div className="vigna-provider-item__info">
                  <strong>{wfNameFor(ex.workflowId)}</strong>
                  <span>
                    {new Date(ex.startedAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · {ex.nodeResults.length} steps
                  </span>
                </div>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="vigna-empty-state">No workflow runs match this filter.</div>
          )}
        </aside>

        {/* Right: Trace Details */}
        <section className="vigna-models-detail">
          {selected ? (
            <div className="vigna-card">
              <div className="vigna-model-hero">
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>{wfNameFor(selected.workflowId)}</h2>
                  <p className="vigna-page__subtitle vigna-mono">
                    ID: {selected.id} · Trigger: {selected.triggerType}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="vigna-btn-outline"
                    style={{ flex: '0 0 auto' }}
                    onClick={() => onOpenWorkflow(selected.workflowId)}
                  >
                    <Play size={12} style={{ marginRight: 5 }} /> Open Workflow
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busyId === selected.id}
                    onClick={() => void runAction(selected.id, () => onReplay(selected.id))}
                  >
                    <RotateCcw size={13} />
                    <span>{busyId === selected.id ? 'Replaying...' : 'Replay'}</span>
                  </button>
                </div>
              </div>

              {selected.status === 'waiting_approval' && (
                <div className="vigna-approval-bar">
                  <span>This execution is paused for human approval.</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busyId === selected.id}
                      onClick={() => void runAction(selected.id, () => onApprove(selected.id))}
                    >
                      Approve &amp; Continue
                    </button>
                    <button
                      type="button"
                      className="vigna-btn-subtle"
                      disabled={busyId === selected.id}
                      onClick={() => void runAction(selected.id, () => onReject(selected.id))}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

              <div className="vigna-trace-list">
                {(() => {
                  const totalRunMs = Math.max(
                    1,
                    selected.nodeResults.reduce((acc, item) => acc + Math.max(1, item.durationMs || 0), 0),
                  );
                  return selected.nodeResults.map((nr, idx) => {
                    const stepKey = `${nr.nodeId}-${idx}`;
                    const pct = Math.max(4, Math.round(((nr.durationMs || 0) / totalRunMs) * 100));
                    return (
                      <div key={stepKey} className="vigna-trace-item">
                        <div className="vigna-trace-item__head">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            {nr.status === 'error' ? (
                              <AlertCircle size={14} style={{ color: '#f87171' }} />
                            ) : (
                              <CheckCircle2 size={14} style={{ color: '#10b981' }} />
                            )}
                            <strong>{nr.nodeLabel}</strong>
                            <span className="vigna-badge-pill">{nr.kind}</span>
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span className="vigna-mono" style={{ fontSize: 11, color: '#9ca6a0' }}>
                              {nr.durationMs}ms ({pct}%)
                            </span>
                            {nr.output !== undefined && (
                              <button
                                type="button"
                                className="vigna-copy-btn"
                                onClick={() => void handleCopyJson(stepKey, nr.output)}
                                title="Copy JSON output"
                              >
                                {copiedKey === stepKey ? <Check size={12} /> : <Copy size={12} />}
                                <span>{copiedKey === stepKey ? 'Copied' : 'Copy'}</span>
                              </button>
                            )}
                          </span>
                        </div>
                        <div className="vigna-step-bar-track" aria-hidden="true">
                          <div
                            className={`vigna-step-bar-fill ${nr.status === 'error' ? 'is-err' : ''}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                        {nr.error && <div className="vigna-error-banner">{nr.error}</div>}
                        {nr.output !== undefined && (
                          <pre className="vigna-test-reply">
                            {JSON.stringify(nr.output, null, 2)}
                          </pre>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          ) : (
            <div className="vigna-card">
              <div className="vigna-empty-state">Select a run on the left to inspect its trace.</div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
