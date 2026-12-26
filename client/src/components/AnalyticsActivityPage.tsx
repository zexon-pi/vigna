import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Gauge, Sparkles, Timer, TrendingUp } from 'lucide-react';
import type { AuditLogEntry, Execution, Workflow } from '@automate/shared';
import { api } from '../api';

interface AnalyticsActivityPageProps {
  workflows: Workflow[];
  executions: Execution[];
  onOpenRuns: () => void;
}

type MetricTab = 'success' | 'volume' | 'latency';
type StreamTab = 'all' | 'executions' | 'audit';

export function AnalyticsActivityPage({
  workflows,
  executions,
  onOpenRuns,
}: AnalyticsActivityPageProps) {
  const [insights, setInsights] = useState<Awaited<ReturnType<typeof api.getInsights>> | null>(null);
  const [aiUsage, setAiUsage] = useState<{
    tokensUsed: number;
    tokenLimit: number;
    costUsd: number;
    costLimitUsd: number;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [days, setDays] = useState<7 | 30>(30);
  const [metricTab, setMetricTab] = useState<MetricTab>('success');
  const [streamTab, setStreamTab] = useState<StreamTab>('all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [traceView, setTraceView] = useState<'pipeline' | 'waterfall'>('pipeline');

  useEffect(() => {
    void api.getInsights().then(setInsights).catch(() => {});
    void api.listAuditLogs().then(setAuditLogs).catch(() => {});
    void api.getAiUsage().then(setAiUsage).catch(() => {});
  }, []);

  const chartBuckets = useMemo(() => {
    const count = 12;
    const now = Date.now();
    const bucketMs = (days * 86_400_000) / count;
    const raw = Array.from({ length: count }, (_, i) => {
      const start = now - (count - i) * bucketMs;
      const end = start + bucketMs;
      const slice = executions.filter((e) => {
        const t = new Date(e.startedAt).getTime();
        return t >= start && t < end;
      });
      const ok = slice.filter((e) => e.status === 'success').length;
      const err = slice.filter((e) => e.status === 'error').length;
      const avgMs =
        slice.length > 0
          ? Math.round(
              slice.reduce((sum, e) => {
                const fin = e.finishedAt ? new Date(e.finishedAt).getTime() : Date.now();
                return sum + Math.max(20, fin - new Date(e.startedAt).getTime());
              }, 0) / slice.length
            )
          : 0;
      const val =
        metricTab === 'success'
          ? slice.length > 0
            ? Math.round((ok / slice.length) * 100)
            : null
          : metricTab === 'volume'
            ? slice.length
            : avgMs;
      return {
        label: new Date(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        ok,
        err,
        total: slice.length,
        avgMs,
        val,
      };
    });

    const maxVal =
      metricTab === 'success' ? 100 : Math.max(1, ...raw.map((b) => b.val ?? 0));
    const w = 680;
    const h = 160;
    const pts = raw.map((b, i) => ({
      ...b,
      x: (i / (count - 1)) * w,
      y: h - 18 - ((b.val ?? 0) / maxVal) * (h - 36),
    }));
    const line = pts
      .map((p, i) => p.val === null ? '' :
        `${i === 0 || pts[i - 1].val === null ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const area = pts.every((p) => p.val !== null) ? `${line} L ${w} ${h} L 0 ${h} Z` : '';
    return { pts, line, area, w, h };
  }, [executions, days, metricTab]);

  const workflowLeaderboard = useMemo(() => {
    return workflows
      .map((wf) => {
        const runs = executions.filter((e) => e.workflowId === wf.id);
        const ok = runs.filter((e) => e.status === 'success').length;
        const rate = runs.length > 0 ? Math.round((ok / runs.length) * 100) : null;
        const avgMs =
          runs.length > 0
            ? Math.round(
                runs.reduce((s, e) => {
                  const fin = e.finishedAt ? new Date(e.finishedAt).getTime() : Date.now();
                  return s + Math.max(20, fin - new Date(e.startedAt).getTime());
                }, 0) / runs.length
              )
            : 0;
        return { id: wf.id, name: wf.name, runs: runs.length, rate, avgMs, nodes: wf.nodes.length };
      })
      .sort((a, b) => b.runs - a.runs)
      .slice(0, 5);
  }, [workflows, executions]);

  const nodeBreakdown = useMemo(() => {
    const map = new Map<string, { kind: string; count: number; totalMs: number; errors: number }>();
    for (const ex of executions) {
      for (const nr of ex.nodeResults) {
        const entry = map.get(nr.kind) ?? { kind: nr.kind, count: 0, totalMs: 0, errors: 0 };
        entry.count += 1;
        entry.totalMs += nr.durationMs || 0;
        if (nr.status === 'error') entry.errors += 1;
        map.set(nr.kind, entry);
      }
    }
    return [...map.values()]
      .map((e) => ({ ...e, avgMs: Math.round(e.totalMs / Math.max(1, e.count)) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [executions]);

  const totalStepsCompleted = useMemo(
    () =>
      executions.reduce(
        (sum, ex) => sum + ex.nodeResults.filter((n) => n.status === 'success').length,
        0
      ),
    [executions]
  );

  const latencyPercentiles = useMemo(() => {
    const durs = executions
      .map((e) => {
        if (typeof e.durationMs === 'number') return e.durationMs;
        if (!e.finishedAt) return null;
        return Math.max(10, new Date(e.finishedAt).getTime() - new Date(e.startedAt).getTime());
      })
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    if (durs.length === 0) return { p50: 0, p95: 0, max: 0 };
    const p50 = durs[Math.floor(durs.length * 0.5)] ?? 0;
    const p95 = durs[Math.min(durs.length - 1, Math.floor(durs.length * 0.95))] ?? 0;
    const max = durs[durs.length - 1] ?? 0;
    return { p50, p95, max };
  }, [executions]);

  const hourlyDistribution = useMemo(() => {
    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }));
    for (const ex of executions) {
      const hr = new Date(ex.startedAt).getHours();
      if (hours[hr]) hours[hr].count += 1;
    }
    const max = Math.max(1, ...hours.map((h) => h.count));
    return hours.map((h) => ({ ...h, pct: Math.round((h.count / max) * 100) }));
  }, [executions]);

  const triggerBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ex of executions) {
      counts.set(ex.triggerType, (counts.get(ex.triggerType) || 0) + 1);
    }
    const total = executions.length || 1;
    return [...counts.entries()]
      .map(([type, count]) => ({ type, count, pct: Math.round((count / total) * 100) }))
      .sort((a, b) => b.count - a.count);
  }, [executions]);

  const recentErrors = useMemo(() => {
    const list: Array<{ wfName: string; nodeLabel: string; error: string; time: string }> = [];
    for (const ex of executions) {
      if (ex.status !== 'error') continue;
      const wfName = workflows.find((w) => w.id === ex.workflowId)?.name || 'Workflow';
      const failedNode = ex.nodeResults.find((n) => n.status === 'error');
      list.push({
        wfName,
        nodeLabel: failedNode?.nodeLabel || 'Workflow step',
        error: failedNode?.error || 'Execution failed',
        time: new Date(ex.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
      if (list.length >= 4) break;
    }
    return list;
  }, [executions, workflows]);

  const estimatedHoursSaved = ((totalStepsCompleted * 2) / 60).toFixed(1);

  const successRate = insights
    ? `${insights.successRate.toFixed(1)}%`
    : executions.length > 0
      ? `${((executions.filter((e) => e.status === 'success').length / executions.length) * 100).toFixed(1)}%`
      : '—';

  const avgDuration = insights
    ? insights.avgDurationMs >= 1000
      ? `${(insights.avgDurationMs / 1000).toFixed(1)}s`
      : `${Math.round(insights.avgDurationMs)}ms`
    : '—';

  const handleExport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      windowDays: days,
      insights,
      aiUsage,
      workflowLeaderboard,
      nodeBreakdown,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vigna-analytics-${days}d.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activePoint = hoveredIdx !== null ? chartBuckets.pts[hoveredIdx] : chartBuckets.pts[chartBuckets.pts.length - 1];
  const traceExecution =
    executions.find((e) => e.id === selectedRunId) ?? executions[0] ?? null;

  return (
    <div className="vigna-page">
      <div className="vigna-page__header">
        <div>
          <h1 className="vigna-page__title">Insights &amp; Telemetry</h1>
          <p className="vigna-page__subtitle">
            Real-time performance analytics, bottleneck detection, and audit stream.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select
            className="field-input"
            style={{ width: 140 }}
            value={days}
            onChange={(e) => setDays(Number(e.target.value) as 7 | 30)}
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
          <button
            type="button"
            className="vigna-btn-outline"
            style={{ flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={handleExport}
          >
            <Download size={13} /> Export JSON
          </button>
        </div>
      </div>

      {/* 4-Column Telemetry KPI Strip */}
      <div className="vigna-analytics-kpis">
        <div className="vigna-card vigna-kpi-card">
          <div className="vigna-kpi-card__top">
            <span className="vigna-page__subtitle">Success Rate</span>
            <TrendingUp size={15} style={{ color: '#c9ff3c' }} />
          </div>
          <div className="vigna-card__kpi" style={{ color: '#c9ff3c' }}>
            {successRate}
          </div>
          <div className="vigna-kpi-sub">{executions.filter((e) => e.status === 'error').length} failed runs</div>
        </div>

        <div className="vigna-card vigna-kpi-card">
          <div className="vigna-kpi-card__top">
            <span className="vigna-page__subtitle">Total Executions</span>
            <Gauge size={15} style={{ color: '#10b981' }} />
          </div>
          <div className="vigna-card__kpi">{insights?.totalExecutions ?? executions.length}</div>
          <div className="vigna-kpi-sub">
            P50: {latencyPercentiles.p50}ms · P95: {latencyPercentiles.p95}ms
          </div>
        </div>

        <div className="vigna-card vigna-kpi-card">
          <div className="vigna-kpi-card__top">
            <span className="vigna-page__subtitle">Est. Time Saved</span>
            <Timer size={15} style={{ color: '#38bdf8' }} />
          </div>
          <div className="vigna-card__kpi">{estimatedHoursSaved}h</div>
          <div className="vigna-kpi-sub">{totalStepsCompleted} automated steps</div>
        </div>

        <div className="vigna-card vigna-kpi-card">
          <div className="vigna-kpi-card__top">
            <span className="vigna-page__subtitle">Daily AI Spend</span>
            <Sparkles size={15} style={{ color: '#a78bfa' }} />
          </div>
          <div className="vigna-card__kpi">
            {aiUsage ? `$${aiUsage.costUsd.toFixed(3)}` : '$0.00'}
          </div>
          <div className="vigna-kpi-sub">
            {aiUsage ? `${aiUsage.tokensUsed.toLocaleString()} tokens used` : 'Local / free tier'}
          </div>
        </div>
      </div>

      {/* Live Execution Pipeline Topology + Waterfall Flamegraph */}
      {traceExecution && traceExecution.nodeResults.length > 0 && (() => {
        const totalRunMs = Math.max(
          1,
          traceExecution.nodeResults.reduce((acc, n) => acc + Math.max(1, n.durationMs || 0), 0),
        );
        const slowestMs = Math.max(...traceExecution.nodeResults.map((n) => n.durationMs || 0));
        let runningOffset = 0;

        return (
          <div className="vigna-card">
            <div className="vigna-chart-header" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong style={{ fontSize: 13 }}>Live Execution Pipeline Trace</strong>
                <div className="vigna-page__subtitle">
                  Step-by-step animated flow &amp; waterfall flamegraph ({totalRunMs}ms total)
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div className="pulse-segmented">
                  <button
                    type="button"
                    className={`pulse-segmented__btn ${traceView === 'pipeline' ? 'is-active' : ''}`}
                    onClick={() => setTraceView('pipeline')}
                  >
                    Pipeline
                  </button>
                  <button
                    type="button"
                    className={`pulse-segmented__btn ${traceView === 'waterfall' ? 'is-active' : ''}`}
                    onClick={() => setTraceView('waterfall')}
                  >
                    Waterfall
                  </button>
                </div>
                <select
                  className="field-input"
                  style={{ width: 230, fontSize: 12 }}
                  value={traceExecution.id}
                  onChange={(e) => setSelectedRunId(e.target.value)}
                >
                  {executions.slice(0, 12).map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {(workflows.find((w) => w.id === ex.workflowId)?.name || 'Workflow')} ({ex.status})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {traceView === 'pipeline' ? (
              <div className="vigna-exec-pipeline">
                {traceExecution.nodeResults.map((nr, i) => (
                  <div key={`${nr.nodeId}-${i}`} className="vigna-exec-pipeline__step">
                    <div className={`vigna-exec-node ${nr.status === 'error' ? 'is-err' : 'is-ok'}`}>
                      <span className="vigna-exec-node__title">{nr.nodeLabel}</span>
                      <span className="vigna-exec-node__meta">
                        {nr.kind} · {nr.durationMs}ms
                      </span>
                    </div>
                    {i < traceExecution.nodeResults.length - 1 && (
                      <div className="vigna-exec-connector" aria-hidden="true">
                        <span className="vigna-exec-packet" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="vigna-waterfall">
                {traceExecution.nodeResults.map((nr, i) => {
                  const dur = Math.max(1, nr.durationMs || 0);
                  const leftPct = (runningOffset / totalRunMs) * 100;
                  const widthPct = Math.max(2, (dur / totalRunMs) * 100);
                  runningOffset += dur;
                  const pctOfRun = Math.round((dur / totalRunMs) * 100);
                  const isSlowest = traceExecution.nodeResults.length > 1 && (nr.durationMs || 0) === slowestMs && slowestMs > 0;
                  const tone =
                    nr.status === 'error'
                      ? 'is-err'
                      : nr.kind.startsWith('trigger:')
                        ? 'is-trigger'
                        : nr.kind.includes('ai') || nr.kind.includes('llm') || nr.kind.includes('openai')
                          ? 'is-ai'
                          : 'is-ok';

                  return (
                    <div key={`${nr.nodeId}-wf-${i}`} className="vigna-waterfall__row">
                      <div className="vigna-waterfall__label">
                        <span className="vigna-waterfall__name">{nr.nodeLabel}</span>
                        <span className="vigna-waterfall__kind">
                          {nr.kind}
                          {isSlowest && <span className="vigna-waterfall__slowest">SLOWEST</span>}
                        </span>
                      </div>
                      <div className="vigna-waterfall__track">
                        <div
                          className={`vigna-waterfall__bar ${tone}`}
                          style={{ left: `${Math.min(98, leftPct)}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                          title={`${nr.nodeLabel}: ${nr.durationMs}ms (${pctOfRun}%)`}
                        />
                      </div>
                      <div className="vigna-waterfall__meta vigna-mono">
                        {nr.durationMs}ms · {pctOfRun}%
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Interactive Multi-Metric Telemetry Chart */}
      <div className="vigna-card">
        <div className="vigna-chart-header">
          <div>
            <strong style={{ fontSize: 14 }}>Execution Telemetry</strong>
            {activePoint && (
              <div className="vigna-page__subtitle">
                {activePoint.label}:{' '}
                <strong style={{ color: '#c9ff3c' }}>
                  {metricTab === 'success'
                    ? activePoint.val === null ? 'No runs' : `${activePoint.val}%`
                    : metricTab === 'volume'
                      ? `${activePoint.val} runs`
                      : `${activePoint.val}ms`}
                </strong>{' '}
                ({activePoint.ok} ok · {activePoint.err} failed)
              </div>
            )}
          </div>

          <div className="pulse-segmented">
            {(
              [
                ['success', 'Success Rate'],
                ['volume', 'Throughput'],
                ['latency', 'Latency'],
              ] as Array<[MetricTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`pulse-segmented__btn ${metricTab === id ? 'is-active' : ''}`}
                onClick={() => setMetricTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${chartBuckets.w} ${chartBuckets.h}`}
          style={{ width: '100%', height: 170, display: 'block', marginTop: 10 }}
          preserveAspectRatio="none"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id="telemetryGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#c9ff3c" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={chartBuckets.area} fill="url(#telemetryGrad)" />
          <path d={chartBuckets.line} fill="none" stroke="#c9ff3c" strokeWidth="2.4" />
          {chartBuckets.pts.map((p, i) => (
            <g key={i} onMouseEnter={() => setHoveredIdx(i)} style={{ cursor: 'crosshair' }}>
              <rect x={p.x - 24} y={0} width={48} height={chartBuckets.h} fill="transparent" />
              {p.val !== null && <circle
                cx={p.x}
                cy={p.y}
                r={hoveredIdx === i ? 5.5 : 3}
                fill={hoveredIdx === i ? '#c9ff3c' : '#10b981'}
              />}
            </g>
          ))}
        </svg>
      </div>

      {/* Leaderboard + Node Latency Breakdown */}
      <div className="vigna-models-subgrid">
        <div className="vigna-card">
          <strong style={{ fontSize: 13 }}>Workflow Performance Leaderboard</strong>
          <div className="vigna-dist-list">
            {workflowLeaderboard.map((wf) => (
              <div key={wf.id} className="vigna-dist-row">
                <div className="vigna-dist-row__meta">
                  <span>{wf.name}</span>
                  <span style={{ color: '#9ca6a0' }}>
                    {wf.runs} runs · {wf.rate === null ? 'No result' : `${wf.rate}% ok`} · {wf.avgMs}ms
                  </span>
                </div>
                <div className="vigna-dist-bar">
                  <div className="vigna-dist-bar__fill" style={{ width: `${wf.rate ?? 0}%` }} />
                </div>
              </div>
            ))}
            {workflowLeaderboard.length === 0 && (
              <div className="vigna-table-empty">No workflows available yet.</div>
            )}
          </div>
        </div>

        <div className="vigna-card">
          <strong style={{ fontSize: 13 }}>Step &amp; Bottleneck Breakdown</strong>
          <div className="vigna-dist-list">
            {nodeBreakdown.map((nb) => (
              <div key={nb.kind} className="vigna-activity-row">
                <span className="vigna-mono" style={{ fontSize: 12 }}>
                  {nb.kind}
                </span>
                <span style={{ fontSize: 12, color: nb.errors > 0 ? '#f87171' : '#10b981' }}>
                  {nb.count}x · {nb.avgMs}ms avg {nb.errors > 0 ? `· ${nb.errors} err` : ''}
                </span>
              </div>
            ))}
            {nodeBreakdown.length === 0 && (
              <div className="vigna-table-empty">Run a workflow to see per-node latency stats.</div>
            )}
          </div>
        </div>
      </div>

      {/* 24-Hour Peak Traffic + Trigger Breakdown & Error Inspector */}
      <div className="vigna-models-subgrid">
        <div className="vigna-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <strong style={{ fontSize: 13 }}>24-Hour Execution Traffic</strong>
            <span style={{ fontSize: 11, color: '#9ca6a0' }}>Max: {latencyPercentiles.max}ms</span>
          </div>
          <div className="vigna-hourly-bars">
            {hourlyDistribution.map((h) => (
              <div
                key={h.hour}
                className="vigna-hourly-col"
                title={`${String(h.hour).padStart(2, '0')}:00 — ${h.count} run${h.count === 1 ? '' : 's'}`}
              >
                <div className="vigna-hourly-bar" style={{ height: `${Math.max(8, h.pct)}%` }} />
                {h.hour % 6 === 0 && <span>{h.hour}h</span>}
              </div>
            ))}
          </div>
        </div>

        <div className="vigna-card">
          <strong style={{ fontSize: 13 }}>Trigger Sources &amp; Failure Diagnostics</strong>
          <div className="vigna-dist-list">
            {triggerBreakdown.map((t) => (
              <div key={t.type} className="vigna-dist-row">
                <div className="vigna-dist-row__meta">
                  <span className="vigna-mono">{t.type}</span>
                  <span>
                    {t.count} ({t.pct}%)
                  </span>
                </div>
                <div className="vigna-dist-bar">
                  <div className="vigna-dist-bar__fill" style={{ width: `${t.pct}%` }} />
                </div>
              </div>
            ))}
            {recentErrors.map((err, i) => (
              <div key={i} className="vigna-error-banner" style={{ marginTop: 4 }}>
                <strong>{err.wfName}</strong> ({err.nodeLabel} · {err.time}): {err.error}
              </div>
            ))}
            {triggerBreakdown.length === 0 && recentErrors.length === 0 && (
              <div className="vigna-table-empty">No trigger or failure telemetry recorded yet.</div>
            )}
          </div>
        </div>
      </div>

      {/* Recent Activity & Audit Stream */}
      <div className="vigna-card">
        <div className="pulse-card__top" style={{ marginBottom: 12, alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <strong style={{ fontSize: 13 }}>Activity &amp; Audit Stream</strong>
            <div className="pulse-status-filters" style={{ marginTop: 0 }}>
              {(['all', 'executions', 'audit'] as StreamTab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`pulse-status-chip ${streamTab === t ? 'is-active' : ''}`}
                  onClick={() => setStreamTab(t)}
                >
                  {t === 'all' ? 'All' : t === 'executions' ? 'Executions' : 'Audit'}
                </button>
              ))}
            </div>
          </div>
          <button type="button" className="pulse-link-btn" onClick={onOpenRuns}>
            View All Runs →
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(streamTab === 'all' || streamTab === 'executions') &&
            executions.slice(0, 8).map((ex) => {
              const wfName = workflows.find((w) => w.id === ex.workflowId)?.name || 'Workflow';
              const isErr = ex.status === 'error';
              return (
                <div key={ex.id} className="vigna-activity-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {isErr ? (
                      <AlertCircle size={15} style={{ color: '#f87171' }} />
                    ) : (
                      <CheckCircle2 size={15} style={{ color: '#10b981' }} />
                    )}
                    <span style={{ fontSize: 13 }}>
                      <strong>{wfName}</strong> — {isErr ? 'Execution failed' : `Completed ${ex.nodeResults.length} steps`}
                    </span>
                  </div>
                  <span style={{ fontSize: 11, color: '#9ca6a0' }}>
                    {new Date(ex.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              );
            })}
          {(streamTab === 'all' || streamTab === 'audit') &&
            auditLogs.slice(0, 5).map((log) => (
              <div key={log.id} className="vigna-activity-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <CheckCircle2 size={15} style={{ color: '#c9ff3c' }} />
                  <span style={{ fontSize: 13 }}>
                    <strong>{log.action}</strong> {log.resourceType} ({log.resourceId})
                  </span>
                </div>
                <span style={{ fontSize: 11, color: '#9ca6a0' }}>
                  {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          {executions.length === 0 && auditLogs.length === 0 && (
            <div className="vigna-table-empty">No recent activity recorded yet.</div>
          )}
        </div>
      </div>
    </div>
  );
}
