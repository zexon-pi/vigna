import { useEffect, useMemo, useState } from 'react';
import { Activity, CheckCircle2, Clock, ExternalLink, RefreshCw, RotateCcw, X, XCircle } from 'lucide-react';
import type { Execution } from '@automate/shared';
import { api } from '../api';

interface ActivityModalProps {
  onSelectWorkflow: (workflowId: string) => void;
  onReplayed?: (exec: Execution) => void;
  onClose: () => void;
}

type StatusFilter = 'all' | 'success' | 'error' | 'waiting_approval';

export function ActivityModal({ onSelectWorkflow, onReplayed, onClose }: ActivityModalProps) {
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [replayingId, setReplayingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const list = await api.listExecutions();
      setExecutions(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return executions.filter((e) => {
      if (filter !== 'all' && e.status !== filter) return false;
      if (q && !e.workflowName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [executions, filter, search]);

  const statusBadge = (status: Execution['status']) => {
    if (status === 'success') return <CheckCircle2 size={14} className="wf-status--ok" />;
    if (status === 'error') return <XCircle size={14} className="wf-status--err" />;
    return <Clock size={14} style={{ color: '#f59e0b' }} />;
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            <Activity size={18} />
            <span>Global Execution Activity ({executions.length})</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn--ghost" onClick={() => void load()} title="Refresh">
              <RefreshCw size={14} />
            </button>
            <button type="button" className="btn btn--ghost" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="modal__body">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <input
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by workflow name..."
            />
            {(['all', 'success', 'error', 'waiting_approval'] as StatusFilter[]).map((s) => (
              <button
                key={s}
                type="button"
                className={`chip ${filter === s ? 'chip--active' : ''}`}
                onClick={() => setFilter(s)}
              >
                {s === 'waiting_approval' ? 'Approvals' : s[0].toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="panel-empty">Loading executions…</div>
          ) : filtered.length === 0 ? (
            <div className="panel-empty">No matching executions found.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
              {filtered.map((exec) => (
                <div
                  key={exec.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    background: 'var(--panel-alt)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    {statusBadge(exec.status)}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{exec.workflowName}</div>
                      <div className="cred-row__meta">
                        {exec.triggerType.replace('trigger:', '')} · {exec.durationMs ?? 0}ms ·{' '}
                        {new Date(exec.startedAt).toLocaleString()}
                      </div>
                      {exec.error && (
                        <div style={{ color: '#ef4444', fontSize: 12, marginTop: 2 }}>{exec.error}</div>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      disabled={replayingId === exec.id}
                      onClick={async () => {
                        setReplayingId(exec.id);
                        try {
                          const replayed = await api.replayExecution(exec.id);
                          setExecutions((prev) => [replayed, ...prev]);
                          onReplayed?.(replayed);
                        } finally {
                          setReplayingId(null);
                        }
                      }}
                    >
                      <RotateCcw size={13} />
                      {replayingId === exec.id ? 'Replaying…' : 'Replay'}
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => {
                        onSelectWorkflow(exec.workflowId);
                        onClose();
                      }}
                    >
                      <ExternalLink size={13} /> Open
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
