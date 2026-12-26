import { useEffect, useState } from 'react';
import { BarChart3, X } from 'lucide-react';
import { api } from '../api';

interface InsightsModalProps {
  onClose: () => void;
}

export function InsightsModal({ onClose }: InsightsModalProps) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getInsights>> | null>(
    null
  );

  useEffect(() => {
    void api.getInsights().then(setData);
  }, []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal__header">
          <div className="modal__title">
            <BarChart3 size={18} />
            <span>Insights &amp; Analytics</span>
          </div>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="modal__body">
          {!data ? (
            <div className="panel-empty">Loading insights...</div>
          ) : (
            <>
              <div className="insights-stats">
                <div className="stat-card">
                  <div className="stat-card__label">Total Runs</div>
                  <div className="stat-card__val">{data.totalExecutions}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card__label">Success Rate</div>
                  <div className="stat-card__val stat-card__val--ok">
                    {data.successRate}%
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-card__label">Avg Duration</div>
                  <div className="stat-card__val">{data.avgDurationMs}ms</div>
                </div>
                <div className="stat-card">
                  <div className="stat-card__label">Active Workflows</div>
                  <div className="stat-card__val">
                    {data.activeWorkflows} / {data.totalWorkflows}
                  </div>
                </div>
              </div>

              <div className="insights-table">
                {data.byWorkflow.map((wf) => (
                  <div key={wf.id} className="cred-row">
                    <div>
                      <div className="cred-row__name">
                        {wf.active ? '● ' : '○ '}
                        {wf.name}
                      </div>
                      <div className="cred-row__meta">
                        {wf.totalRuns} run(s) · {wf.successCount} ok · {wf.errorCount} failed
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
