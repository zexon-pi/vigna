import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { Execution, NodeExecutionResult } from '@automate/shared';

interface ExecutionPanelProps {
  executions: Execution[];
  onRefresh: () => void;
  onApprove?: (execId: string) => Promise<void>;
  onReject?: (execId: string) => Promise<void>;
  onRetryNode?: (execId: string, nodeId: string) => Promise<void>;
  onReplay?: (execId: string) => Promise<void>;
  onAiFix?: (execId: string) => void;
}

function statusIcon(status: string) {
  if (status === 'success') return <CheckCircle2 size={13} className="wf-status--ok" />;
  if (status === 'waiting_approval') return <Clock size={13} style={{ color: '#f59e0b' }} />;
  if (status === 'error') return <XCircle size={13} className="wf-status--err" />;
  if (status === 'running') return <Clock size={13} />;
  return <Clock size={13} />;
}

function statusDot(status: string) {
  const base = 'exec-step-card__status-dot';
  if (status === 'success') return `${base} exec-step-card__status-dot--success`;
  if (status === 'error') return `${base} exec-step-card__status-dot--error`;
  if (status === 'running') return `${base} exec-step-card__status-dot--running`;
  if (status === 'waiting_approval') return `${base} exec-step-card__status-dot--waiting`;
  return `${base} exec-step-card__status-dot--waiting`;
}

function formatJson(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

export function ExecutionPanel({
  executions,
  onRefresh,
  onApprove,
  onReject,
  onRetryNode,
  onReplay,
  onAiFix,
}: ExecutionPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(
    executions[0]?.id ?? null
  );
  const [detailId, setDetailId] = useState<string | null>(null);

  const selectedExec = executions.find((e) => e.id === detailId);

  // Detail drill-down view
  if (detailId && selectedExec) {
    return (
      <div className="exec-detail">
        <div className="exec-detail__header">
          <div className="exec-detail__meta">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setDetailId(null)}
            >
              <ArrowLeft size={13} /> Back to runs
            </button>
            <span className="exec-detail__title">
              {selectedExec.workflowName}
            </span>
            <span className="exec-detail__subtitle">
              {selectedExec.triggerType.replace('trigger:', '')} · Run {selectedExec.id}
            </span>
          </div>
          <div className="exec-detail__status">
            {statusIcon(selectedExec.status)}
            <span>{selectedExec.status}</span>
            {selectedExec.status === 'error' && onAiFix && (
              <button
                type="button"
                className="btn btn--ghost"
                style={{ marginLeft: 8 }}
                onClick={() => onAiFix(selectedExec.id)}
              >
                <Sparkles size={13} /> Auto-Fix with AI
              </button>
            )}
          </div>
        </div>

        <div className="exec-detail__steps">
          {selectedExec.nodeResults.map((nr) => (
            <div key={nr.nodeId} className="exec-step-card">
              <div className="exec-step-card__header">
                <div className="exec-step-card__left">
                  <span className={statusDot(nr.status)} />
                  <div>
                    <div className="exec-step-card__name">{nr.nodeLabel}</div>
                    <div className="exec-step-card__kind">{nr.kind}</div>
                  </div>
                </div>
                <div className="exec-step-card__meta">
                  <span>{nr.status}</span>
                  <span>· {nr.durationMs}ms</span>
                  {nr.branch && <span>→ {nr.branch}</span>}
                </div>
              </div>

              <div className="exec-step-card__body">
                <div className="exec-step-card__section">
                  <span className="exec-step-card__section-label">Input</span>
                  <div className="exec-json-box">{formatJson(nr.input)}</div>
                </div>
                <div className="exec-step-card__section">
                  <span className="exec-step-card__section-label">Output</span>
                  <div className="exec-json-box">{formatJson(nr.output)}</div>
                </div>
                {nr.error && (
                  <div className="exec-step-card__section">
                    <span className="exec-step-card__section-label">Error</span>
                    <div className="exec-json-box exec-json--err">{nr.error}</div>
                  </div>
                )}
              </div>

              {nr.status === 'error' && onRetryNode && (
                <div className="exec-step-card__actions">
                  <button
                    type="button"
                    className="chip"
                    onClick={() => void onRetryNode(selectedExec.id, nr.nodeId)}
                  >
                    <RefreshCw size={12} /> Retry Step
                  </button>
                </div>
              )}
            </div>
          ))}

          {selectedExec.status === 'waiting_approval' && selectedExec.pendingApproval && onApprove && onReject && (
            <div className="exec-step-card">
              <div className="exec-step-card__header">
                <div className="exec-step-card__left">
                  <span className={statusDot('waiting_approval')} />
                  <div>
                    <div className="exec-step-card__name">
                      {selectedExec.pendingApproval.nodeLabel}
                    </div>
                    <div className="exec-step-card__kind">Human Approval</div>
                  </div>
                </div>
                <div className="exec-step-card__meta">Waiting</div>
              </div>
              <div className="exec-step-card__body">
                <div className="exec-step-card__section">
                  <span className="exec-step-card__section-label">Message</span>
                  <div className="exec-json-box">
                    {selectedExec.pendingApproval.message}
                  </div>
                </div>
              </div>
              <div className="exec-step-card__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void onApprove(selectedExec.id)}
                >
                  Approve &amp; Continue
                </button>
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={() => void onReject(selectedExec.id)}
                >
                  Reject
                </button>
              </div>
            </div>
          )}

          {onReplay && (
            <div className="exec-step-card__actions" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => void onReplay(selectedExec.id)}
              >
                <RefreshCw size={12} /> Replay Execution
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // List view
  return (
    <div className="exec-panel">
      <div className="exec-panel__toolbar">
        <span>{executions.length} recent run(s)</span>
        <button type="button" className="btn btn--ghost" onClick={onRefresh}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {executions.length === 0 ? (
        <div className="panel-empty">
          No executions yet. Click <strong>Run Now</strong> or send a webhook request to see logs here.
        </div>
      ) : (
        <div className="exec-list">
          {executions.map((exec) => {
            const isOpen = expandedId === exec.id;
            return (
              <div key={exec.id} className="exec-card">
                <button
                  type="button"
                  className="exec-card__header"
                  onClick={() =>
                    isOpen ? setExpandedId(null) : setDetailId(exec.id)
                  }
                >
                  <span className="exec-card__left">
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {statusIcon(exec.status)}
                    <span className="exec-card__trigger">
                      {exec.triggerType.replace('trigger:', '')}
                    </span>
                  </span>
                  <span className="exec-card__meta">
                    {exec.durationMs ?? 0}ms ·
                    {new Date(exec.startedAt).toLocaleTimeString()}
                  </span>
                  <Copy size={13} style={{ marginLeft: 8, color: 'var(--muted)' }} />
                </button>

                {isOpen && (
                  <div className="exec-card__body">
                    {exec.status === 'waiting_approval' && exec.pendingApproval && onApprove && onReject && (
                      <div className="approval-box">
                        <div className="approval-box__msg">
                          <strong>{exec.pendingApproval.nodeLabel}:</strong>{' '}
                          {exec.pendingApproval.message}
                        </div>
                        <div className="kv-footer" style={{ marginTop: 8 }}>
                          <button
                            type="button"
                            className="btn btn--primary"
                            onClick={() => void onApprove(exec.id)}
                          >
                            Approve &amp; Continue
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger"
                            onClick={() => void onReject(exec.id)}
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    )}
                    {exec.error && (
                      <div className="exec-error">
                        <div>{exec.error}</div>
                        {onAiFix && (
                          <button
                            type="button"
                            className="chip"
                            style={{ marginTop: 6 }}
                            onClick={() => onAiFix(exec.id)}
                          >
                            <Sparkles size={12} /> Auto-Fix with AI
                          </button>
                        )}
                      </div>
                    )}
                    {exec.nodeResults.map((nr) => (
                      <div key={nr.nodeId} className="exec-step">
                        <div className="exec-step__head">
                          <strong>{nr.nodeLabel}</strong>
                          <span className="exec-step__time">
                            {nr.status} ({nr.durationMs}ms)
                            {nr.branch ? ` → ${nr.branch}` : ''}
                          </span>
                        </div>
                        {nr.error ? (
                          <div>
                            <pre className="exec-json exec-json--err">{nr.error}</pre>
                            {onRetryNode && (
                              <button
                                type="button"
                                className="chip"
                                style={{ marginTop: 6 }}
                                onClick={() => void onRetryNode(exec.id, nr.nodeId)}
                              >
                                Retry Step
                              </button>
                            )}
                          </div>
                        ) : (
                          <pre className="exec-json">
                            {JSON.stringify(nr.output, null, 2)}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
