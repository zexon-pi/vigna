import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Bell, BrainCircuit, LayoutTemplate, Play, Plus, Search, Sparkles } from 'lucide-react';
import type { Execution, PluginDefinition, User, Workflow } from '@automate/shared';
import { api } from '../api';
import { dailyRunCounts, runsInPeriod, workflowRunStatus } from '../dashboardMetrics';

interface PulseDashboardProps {
  currentUser: User | null;
  workflows: Workflow[];
  executions: Execution[];
  plugins: PluginDefinition[];
  onOpenWorkflow: (workflowId: string) => void;
  onRunWorkflow: (workflowId: string) => Promise<void>;
  onQuickGenerate: (prompt: string) => Promise<void>;
  onCreateWorkflow: () => void;
  onOpenVignaAi: () => void;
  onOpenTemplates: () => void;
  onOpenAiModels: () => void;
  onWatchLiveRuns: () => void;
  onOpenPlugins: () => void;
  onOpenAuth: () => void;
}

type Period = 'Daily' | 'Weekly' | 'Monthly';
type ChartTab = 'Tokens' | 'Cost' | 'Latency';
type StatusFilter = 'All' | 'Running' | 'Idle' | 'Error';
type PipelinePreset = 'ai-agent' | 'branching' | 'scheduled-etl' | 'webhook-deliver';

const PIPELINE_PRESETS: Record<
  PipelinePreset,
  {
    label: string;
    prompt: string;
    nodes: Array<{ id: string; x: number; y: number; w: number; label: string; accent: string }>;
    paths: string[];
  }
> = {
  'webhook-deliver': {
    label: 'Webhook → AI',
    prompt: 'When a webhook arrives, analyze with Vigna AI and deliver to Slack',
    nodes: [
      { id: 'n1', x: 18, y: 37, w: 60, label: 'Webhook', accent: '#10b981' },
      { id: 'n2', x: 174, y: 10, w: 72, label: 'Vigna AI', accent: '#c9ff3c' },
      { id: 'n3', x: 174, y: 64, w: 72, label: 'Vault', accent: '#9ca6a0' },
      { id: 'n4', x: 342, y: 37, w: 60, label: 'Deliver', accent: '#10b981' },
    ],
    paths: [
      'M 78 55 C 125 55, 130 28, 174 28',
      'M 78 55 C 125 55, 130 82, 174 82',
      'M 246 28 C 294 28, 298 55, 342 55',
      'M 246 82 C 294 82, 298 55, 342 55',
    ],
  },
  'ai-agent': {
    label: 'AI Agent',
    prompt: 'Build an AI Agent with memory and HTTP tool calling',
    nodes: [
      { id: 'n1', x: 16, y: 37, w: 56, label: 'Chat', accent: '#a78bfa' },
      { id: 'n2', x: 132, y: 37, w: 74, label: 'AI Agent', accent: '#c9ff3c' },
      { id: 'n3', x: 256, y: 10, w: 68, label: 'Memory', accent: '#38bdf8' },
      { id: 'n4', x: 256, y: 64, w: 68, label: 'Tools', accent: '#10b981' },
      { id: 'n5', x: 356, y: 37, w: 52, label: 'Reply', accent: '#c9ff3c' },
    ],
    paths: [
      'M 72 55 L 132 55',
      'M 206 55 C 230 55, 232 28, 256 28',
      'M 206 55 C 230 55, 232 82, 256 82',
      'M 324 28 C 340 28, 340 55, 356 55',
    ],
  },
  branching: {
    label: 'Branch Router',
    prompt: 'When an event arrives, check condition and route to Slack or Email',
    nodes: [
      { id: 'n1', x: 18, y: 37, w: 60, label: 'Trigger', accent: '#f59e0b' },
      { id: 'n2', x: 146, y: 37, w: 74, label: 'If / Else', accent: '#c9ff3c' },
      { id: 'n3', x: 300, y: 10, w: 96, label: 'True → Slack', accent: '#10b981' },
      { id: 'n4', x: 300, y: 64, w: 96, label: 'False → Email', accent: '#f87171' },
    ],
    paths: [
      'M 78 55 L 146 55',
      'M 220 55 C 258 55, 260 28, 300 28',
      'M 220 55 C 258 55, 260 82, 300 82',
    ],
  },
  'scheduled-etl': {
    label: 'Scheduled ETL',
    prompt: 'Every hour, fetch records from API, transform fields, and save to Notion',
    nodes: [
      { id: 'n1', x: 14, y: 37, w: 54, label: 'Cron', accent: '#a78bfa' },
      { id: 'n2', x: 112, y: 37, w: 68, label: 'Fetch API', accent: '#38bdf8' },
      { id: 'n3', x: 224, y: 37, w: 74, label: 'Transform', accent: '#c9ff3c' },
      { id: 'n4', x: 342, y: 37, w: 64, label: 'Database', accent: '#10b981' },
    ],
    paths: [
      'M 68 55 L 112 55',
      'M 180 55 L 224 55',
      'M 298 55 L 342 55',
    ],
  },
};

function formatRelTime(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export function PulseDashboard({
  currentUser,
  workflows,
  executions,
  plugins,
  onOpenWorkflow,
  onRunWorkflow,
  onQuickGenerate,
  onCreateWorkflow,
  onOpenVignaAi,
  onOpenTemplates,
  onOpenAiModels,
  onWatchLiveRuns,
  onOpenPlugins,
  onOpenAuth,
}: PulseDashboardProps) {
  const [period, setPeriod] = useState<Period>('Daily');
  const [chartTab, setChartTab] = useState<ChartTab>('Tokens');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [query, setQuery] = useState('');
  const [runningWfId, setRunningWfId] = useState<string | null>(null);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [pipelinePreset, setPipelinePreset] = useState<PipelinePreset>('webhook-deliver');
  const [aiUsage, setAiUsage] = useState<{
    tokensUsed: number;
    tokenLimit: number;
    costUsd: number;
    costLimitUsd: number;
  } | null>(null);
  const [insights, setInsights] = useState<{
    totalExecutions: number;
    successRate: number;
    avgDurationMs: number;
  } | null>(null);

  useEffect(() => {
    void api.getInsights().then(setInsights).catch(() => {});
    if (currentUser) {
      void api.getAiUsage().then(setAiUsage).catch(() => {});
    } else {
      setAiUsage(null);
    }
  }, [currentUser, executions.length]);

  const activeWorkflows = useMemo(() => workflows.filter((w) => w.active), [workflows]);

  const stats = useMemo(() => {
    const days = period === 'Daily' ? 1 : period === 'Weekly' ? 7 : 30;
    const baseExecs = runsInPeriod(executions, days);
    const okCount = baseExecs.filter((e) => e.status === 'success').length;
    const errCount = baseExecs.filter((e) => e.status === 'error').length;
    const total = baseExecs.length;
    const successRate =
      total > 0
        ? ((okCount / total) * 100).toFixed(1)
        : '0.0';
    const goalPct = total > 0 ? Math.min(100, Math.round((okCount / Math.max(total, 1)) * 100)) : 0;
    return { total, okCount, errCount, successRate, goalPct };
  }, [executions, period]);

  const filteredWorkflows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workflows.filter((w) => !q || w.name.toLowerCase().includes(q));
  }, [workflows, query]);

  const agentCards = useMemo(() => {
    const colors = ['#c9ff3c', '#93c5fd', '#fed7aa', '#fca5a5'];
    return filteredWorkflows
      .map((wf, idx) => {
        const wfExecs = executions.filter((e) => e.workflowId === wf.id);
        const lastExec = [...wfExecs].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
        const status = workflowRunStatus(wfExecs);
        return {
          wf,
          initial: (wf.name.trim()[0] || 'W').toUpperCase(),
          color: colors[idx % colors.length],
          status,
          runsCount: wfExecs.length,
          nodeCount: wf.nodes.length,
          lastTime: lastExec?.startedAt
            ? new Date(lastExec.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Ready',
        };
      })
      .filter((c) => statusFilter === 'All' || c.status === statusFilter);
  }, [filteredWorkflows, executions, statusFilter]);

  const categoryDist = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of plugins) {
      if (!p.enabled) continue;
      counts.set(p.category, (counts.get(p.category) || 0) + 1);
    }
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((acc, [, v]) => acc + v, 0) || 1;
    const top = entries.slice(0, 3).map(([name, count]) => ({
      name,
      pct: Math.round((count / total) * 100),
    }));
    const topSum = top.reduce((a, b) => a + b.pct, 0);
    if (entries.length > 3) {
      top.push({ name: 'Other', pct: Math.max(0, 100 - topSum) });
    }
    return top;
  }, [plugins]);

  const chartPoints = useMemo(() => {
    const days = 7;
    const counts = chartTab !== 'Latency' ? dailyRunCounts(executions, days) : Array.from({ length: days }, (_, i) => {
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      dayStart.setDate(dayStart.getDate() - (days - 1 - i));
      const dayEnd = new Date(dayStart.getTime() + 86_400_000);
      const dayExecs = executions.filter((e) => {
        const t = new Date(e.startedAt).getTime();
        return t >= dayStart.getTime() && t < dayEnd.getTime();
      });
      if (chartTab === 'Latency') {
        const completed = dayExecs.filter((e) => e.finishedAt &&
          Number.isFinite(Date.parse(e.finishedAt)) && Date.parse(e.finishedAt) >= Date.parse(e.startedAt));
        const avgMs = completed.length > 0
          ? completed.reduce((sum, e) => sum + Date.parse(e.finishedAt!) - Date.parse(e.startedAt), 0) / completed.length
          : 0;
        return Math.round(avgMs) || 0;
      }
      return dayExecs.length;
    });
    const max = Math.max(...counts, 1);
    const w = 260;
    const h = 92;
    const pts = counts.map((v, i) => ({
      x: (i / (days - 1)) * w,
      y: h - 10 - (v / max) * (h - 24),
      val: v,
    }));
    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaD = `${lineD} L ${w} ${h} L 0 ${h} Z`;
    return { pts, lineD, areaD, peak: pts[pts.length - 1] };
  }, [executions, chartTab]);

  const heatmapCells = useMemo(() => {
    const cells: Array<{ level: number; label: string }> = [];
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    for (let i = 29; i >= 0; i--) {
      const start = now.getTime() - i * 86_400_000;
      const end = start + 86_400_000;
      const count = executions.filter((e) => {
        const t = new Date(e.startedAt).getTime();
        return t >= start && t < end;
      }).length;
      const dateLabel = new Date(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
      cells.push({ level, label: `${dateLabel}: ${count} run${count === 1 ? '' : 's'}` });
    }
    return cells;
  }, [executions]);

  const todayStr = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  const firstName = currentUser?.name?.split(' ')[0] || 'Builder';
  const avatarInitial = (firstName[0] || 'V').toUpperCase();

  const gaugeRadius = 56;
  const gaugeCirc = Math.PI * gaugeRadius;
  const gaugePct = Math.max(0, Math.min(100, Number(stats.successRate)));
  const gaugeOffset = gaugeCirc * (1 - gaugePct / 100);
  const successLabel = stats.total > 0 ? `${stats.successRate}%` : '—';

  const ringRadius = 42;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - stats.goalPct / 100);

  const chartHeadline =
    chartTab === 'Tokens'
      ? aiUsage
        ? `${aiUsage.tokensUsed.toLocaleString()} / ${aiUsage.tokenLimit.toLocaleString()}`
        : `${executions.length} runs`
      : chartTab === 'Cost'
        ? aiUsage
          ? `$${aiUsage.costUsd.toFixed(3)} / $${aiUsage.costLimitUsd.toFixed(2)}`
      : 'Unavailable'
        : insights
          ? `${Math.round(insights.avgDurationMs)}ms avg`
          : '—';

  async function generateWorkflow(prompt: string) {
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setGenerationError('');
    try {
      await onQuickGenerate(prompt.trim());
      setQuickPrompt('');
    } catch {
      setGenerationError('Could not generate the workflow. Your prompt is still here so you can try again.');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="pulse-dash">
      {/* Top greeting & controls */}
      <div className="pulse-dash__header">
        <div>
          <h1 className="pulse-dash__title">
            Hi, {firstName}! Your workflows are ready today
          </h1>
          <div className="pulse-dash__subtitle">
            <span className="pulse-dot pulse-dot--lime" />
            <span>
              {todayStr} · {activeWorkflows.length} active workflow{activeWorkflows.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        <div className="pulse-dash__controls">
          <div className="pulse-search">
            <Search size={14} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search workflows..."
              aria-label="Search workflows"
            />
          </div>

          <div className="pulse-segmented" role="tablist" aria-label="Time period">
            {(['Daily', 'Weekly', 'Monthly'] as Period[]).map((p) => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={period === p}
                className={`pulse-segmented__btn ${period === p ? 'is-active' : ''}`}
                onClick={() => setPeriod(p)}
              >
                {p}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="pulse-icon-btn"
            onClick={onWatchLiveRuns}
            title="View execution logs"
            aria-label="View execution logs"
          >
            <Bell size={15} />
          </button>

          <button
            type="button"
            className="pulse-avatar-btn"
            onClick={onOpenAuth}
            title={currentUser ? `Signed in as ${currentUser.email}` : 'Sign in'}
          >
            {avatarInitial}
          </button>
        </div>
      </div>

      {/* Quick Actions Strip */}
      <div className="pulse-quick-actions">
        <button type="button" className="pulse-qa-btn is-primary" onClick={onCreateWorkflow}>
          <Plus size={14} />
          <span>New Workflow</span>
        </button>
        <button type="button" className="pulse-qa-btn" onClick={onOpenVignaAi}>
          <Sparkles size={14} style={{ color: '#c9ff3c' }} />
          <span>Build with Vigna AI</span>
        </button>
        <button type="button" className="pulse-qa-btn" onClick={onOpenTemplates}>
          <LayoutTemplate size={14} style={{ color: '#10b981' }} />
          <span>Templates</span>
        </button>
        <button type="button" className="pulse-qa-btn" onClick={onOpenAiModels}>
          <BrainCircuit size={14} style={{ color: '#a78bfa' }} />
          <span>34 AI Providers</span>
        </button>
        <button
          type="button"
          className="pulse-qa-btn"
          onClick={() =>
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))
          }
          title="Open Command Deck (Ctrl+K)"
        >
          <span className="vigna-kbd-pill">Ctrl+K</span>
          <span>Command Deck</span>
        </button>
        <div className="pulse-telemetry-strip">
          <span className="pulse-dot pulse-dot--lime" />
          <span>AES Vault · SSRF Guard · {plugins.length} Plugins</span>
        </div>
      </div>

      {/* Live Engine Telemetry HUD */}
      <div className="pulse-hud-bar" aria-label="Live engine telemetry">
        <div className="pulse-hud-item">
          <span className="pulse-dot pulse-dot--mint" />
          <span className="pulse-hud-label">Engine</span>
          <strong className="pulse-hud-val" style={{ color: '#10b981' }}>ONLINE</strong>
        </div>
        <div className="pulse-hud-item">
          <span className="pulse-hud-label">Active Flows</span>
          <strong className="pulse-hud-val">{activeWorkflows.length} / {workflows.length}</strong>
        </div>
        <div className="pulse-hud-item">
          <span className="pulse-hud-label">Avg Latency</span>
          <strong className="pulse-hud-val vigna-mono">
            {insights?.avgDurationMs ? `${Math.round(insights.avgDurationMs)}ms` : '—'}
          </strong>
        </div>
        <div className="pulse-hud-item">
          <span className="pulse-hud-label">Success Rate</span>
          <strong className="pulse-hud-val" style={{ color: '#c9ff3c' }}>{successLabel}</strong>
        </div>
        <div className="pulse-hud-item">
          <span className="pulse-hud-label">Latest Run</span>
          <strong className="pulse-hud-val">
            {executions[0] ? `${executions[0].status.toUpperCase()} (${executions[0].nodeResults.length} steps)` : 'Ready'}
          </strong>
        </div>
      </div>

      {/* Live Neural Pipeline Visualizer + Pipeline Type Switcher */}
      <section className="pulse-neural-pipeline" aria-label="Live automation pipeline">
        <div className="pulse-neural-pipeline__info">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
            <span className="pulse-neural-badge" style={{ marginBottom: 0 }}>LIVE ENGINE</span>
            <div className="pulse-status-filters" style={{ marginTop: 0 }}>
              {(Object.keys(PIPELINE_PRESETS) as PipelinePreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`pulse-status-chip ${pipelinePreset === key ? 'is-active' : ''}`}
                  aria-pressed={pipelinePreset === key}
                  onClick={() => setPipelinePreset(key)}
                >
                  {PIPELINE_PRESETS[key].label}
                </button>
              ))}
            </div>
          </div>
          <strong>Turn plain English into real-time executable workflows</strong>
          <p>
            Triggers stream through VIGNA&apos;s sandboxed engine, AI router, and {plugins.length}+ integrations with millisecond tracing.
          </p>
          <form
            className="pulse-quick-gen-form"
            onSubmit={(e) => {
              e.preventDefault();
              void generateWorkflow(quickPrompt);
            }}
          >
            <input
              type="text"
              value={quickPrompt}
              aria-label="Describe the workflow to generate"
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder={PIPELINE_PRESETS[pipelinePreset].prompt}
              disabled={generating}
            />
            <button
              type="button"
              className="vigna-btn-subtle"
              disabled={generating}
              onClick={() => void generateWorkflow(PIPELINE_PRESETS[pipelinePreset].prompt)}
              title="Build this preset pipeline"
            >
              Use Preset
            </button>
            <button type="submit" className="pulse-qa-btn is-primary" disabled={generating || !quickPrompt.trim()}>
              <Sparkles size={13} />
              <span>{generating ? 'Building...' : 'Generate'}</span>
            </button>
          </form>
          {generationError && <p className="pulse-generation-error" role="alert">{generationError}</p>}
        </div>
        <div className="pulse-neural-pipeline__viz" aria-hidden="true">
          <svg viewBox="0 0 420 110" className="pulse-neural-svg">
            <defs>
              <linearGradient id="pipeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.4" />
                <stop offset="50%" stopColor="#c9ff3c" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0.4" />
              </linearGradient>
            </defs>
            {PIPELINE_PRESETS[pipelinePreset].paths.map((d, i) => (
              <path key={`b-${pipelinePreset}-${i}`} d={d} className="pulse-pipe-base" />
            ))}
            {PIPELINE_PRESETS[pipelinePreset].paths.map((d, i) => (
              <path
                key={`f-${pipelinePreset}-${i}`}
                d={d}
                pathLength={100}
                className={`pulse-pipe-flow delay-${i % 4}`}
              />
            ))}
            {PIPELINE_PRESETS[pipelinePreset].nodes.map((node, index) => (
              <g key={`${pipelinePreset}-${node.id}`} transform={`translate(${node.x},${node.y})`}>
                <g className="motion-pipeline-node" style={{ animationDelay: `${index * 70}ms` }}>
                <rect
                  width={node.w}
                  height="36"
                  rx="10"
                  fill="#131614"
                  stroke={node.accent}
                  strokeOpacity={node.accent === '#c9ff3c' ? 0.9 : 0.5}
                />
                <text
                  x={node.w / 2}
                  y="22"
                  textAnchor="middle"
                  fill={node.accent === '#c9ff3c' ? '#c9ff3c' : '#e2e8e4'}
                  fontSize="10"
                  fontWeight="600"
                >
                  {node.label}
                </text>
                </g>
              </g>
            ))}
          </svg>
        </div>
      </section>

      {/* Main 2-column grid */}
      <div className="pulse-dash__grid">
        <div className="pulse-dash__main">
          {/* Hero Electric Lime Card */}
          <section className="pulse-hero">
            <div className="pulse-hero__rings" aria-hidden="true" />
            <div className="pulse-hero__left">
              <div className="pulse-hero__kicker">
                Workflow runs ({period.toLowerCase()})
              </div>
              <div className="pulse-hero__value">{stats.total.toLocaleString()}</div>
              <div className="pulse-hero__delta">
                <ArrowUpRight size={13} />
                <span>{workflows.length} total workflows · {plugins.filter((p) => p.enabled).length} plugins enabled</span>
              </div>
              <button type="button" className="pulse-hero__cta" onClick={onWatchLiveRuns}>
                <span>Watch live runs</span>
                <span className="pulse-hero__cta-circle">
                  <Play size={11} fill="currentColor" />
                </span>
              </button>
            </div>

            <div className="pulse-hero__ring-wrap">
              <svg width="112" height="112" viewBox="0 0 112 112">
                <circle
                  cx="56"
                  cy="56"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(11, 13, 12, 0.14)"
                  strokeWidth="9"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={ringRadius}
                  fill="none"
                  stroke="#0b0d0c"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                  transform="rotate(-90 56 56)"
                />
              </svg>
              <div className="pulse-hero__ring-label">
                <strong>{stats.goalPct}%</strong>
                <span>success goal</span>
              </div>
            </div>
          </section>

          {/* Middle 3 analytics cards */}
          <div className="pulse-mid-grid">
            <section className="pulse-card">
              <div className="pulse-card__top">
                <div>
                  <div className="pulse-card__big" style={{ fontSize: 18 }}>
                    {chartHeadline}
                  </div>
                  <div className="pulse-card__sub">
                    {chartTab === 'Tokens'
                      ? aiUsage
                        ? 'Daily AI token budget'
                        : 'Sign in for AI token budget'
                      : chartTab === 'Cost'
                        ? 'Daily AI spend'
                        : 'Average run latency'}
                  </div>
                </div>
              </div>
              <div className="pulse-mini-tabs">
                {(['Tokens', 'Cost', 'Latency'] as ChartTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={`pulse-mini-tab ${chartTab === tab ? 'is-active' : ''}`}
                    aria-pressed={chartTab === tab}
                    onClick={() => setChartTab(tab)}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <div className="pulse-card__sub">{chartTab === 'Latency' ? 'Daily average · 7 days' : 'Daily runs · 7 days'}</div>
              <div className="pulse-area-chart" aria-hidden="true">
                <svg viewBox="0 0 260 96" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="limeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#c9ff3c" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#c9ff3c" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>
                  <path d={chartPoints.areaD} fill="url(#limeAreaGrad)" />
                  <path d={chartPoints.lineD} fill="none" stroke="#c9ff3c" strokeWidth="2.2" />
                  <circle cx={chartPoints.peak.x} cy={chartPoints.peak.y} r="4" fill="#c9ff3c" />
                </svg>
              </div>
            </section>

            <section className="pulse-card pulse-card--center">
              <div className="pulse-card__header-left">
                <div className="pulse-card__title">Success Rate</div>
                <div className="pulse-card__sub">Last 7 days</div>
              </div>
              <div className="pulse-gauge">
                <svg width="144" height="84" viewBox="0 0 144 84">
                  <path
                    d="M 16 74 A 56 56 0 0 1 128 74"
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="12"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 16 74 A 56 56 0 0 1 128 74"
                    fill="none"
                    stroke="#c9ff3c"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray={gaugeCirc}
                    strokeDashoffset={gaugeOffset}
                  />
                </svg>
                <div className="pulse-gauge__value">{successLabel}</div>
                <div className="pulse-card__sub">of runs succeeded</div>
              </div>
              <div className="pulse-gauge__legend">
                <span>
                  <i className="pulse-dot pulse-dot--lime" /> {stats.okCount} ok
                </span>
                <span>
                  <i className="pulse-dot pulse-dot--red" /> {stats.errCount} failed
                </span>
              </div>
            </section>

            <section className="pulse-card">
              <div className="pulse-card__title">Runs Activity</div>
              <div className="pulse-card__sub">Last 30 days</div>
              <div className="pulse-heatmap-days">
                <span>S</span>
                <span>M</span>
                <span>T</span>
                <span>W</span>
                <span>T</span>
                <span>F</span>
              </div>
              <div className="pulse-heatmap-grid">
                {heatmapCells.map((cell, idx) => (
                  <div
                    key={idx}
                    className={`pulse-heatmap-cell lvl-${cell.level}`}
                    title={cell.label}
                  />
                ))}
              </div>
              <div className="pulse-heatmap-legend">
                <span>Less</span>
                <i className="pulse-heatmap-cell lvl-0" />
                <i className="pulse-heatmap-cell lvl-1" />
                <i className="pulse-heatmap-cell lvl-2" />
                <i className="pulse-heatmap-cell lvl-4" />
                <span>More</span>
              </div>
            </section>
          </div>

          {/* Bottom 4 cards */}
          <div className="pulse-bot-grid">
            {agentCards.slice(0, 3).map((card, idx) => {
              const stroke = card.status === 'Error' ? '#f87171' : idx === 0 ? '#c9ff3c' : '#94a3b8';
              const counts = dailyRunCounts(executions.filter((run) => run.workflowId === card.wf.id));
              const max = Math.max(1, ...counts);
              const spark = counts.map((count, day) =>
                `${day === 0 ? 'M' : 'L'} ${(day / (counts.length - 1) * 156).toFixed(1)} ${(38 - count / max * 30).toFixed(1)}`
              ).join(' ');
              return (
                <button
                  key={card.wf.id}
                  type="button"
                  className="pulse-card pulse-spark-card"
                  onClick={() => onOpenWorkflow(card.wf.id)}
                >
                  <div className="pulse-spark-card__top">
                    <span className="pulse-badge" style={{ background: card.color }}>
                      {card.initial}
                    </span>
                    <span className="pulse-spark-card__name">{card.wf.name}</span>
                    <span className="pulse-spark-card__time">{card.lastTime}</span>
                  </div>
                  <div className="pulse-spark-card__metric">
                    <strong>{card.runsCount}</strong> <span>runs · {card.nodeCount} nodes</span>
                  </div>
                  <div className={`pulse-spark-card__status ${card.status === 'Error' ? 'is-err' : 'is-ok'}`}>
                    {card.status === 'Error' ? '▼ Needs attention' : card.status === 'Running' ? '▲ Active' : '● Ready'}
                  </div>
                  <svg viewBox="0 0 160 44" className="pulse-spark-svg">
                    <path d={spark} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
              );
            })}

            <section className="pulse-card pulse-dist-card">
              <div className="pulse-card__top">
                <div>
                  <div className="pulse-card__title">Plugin Distribution</div>
                  <div className="pulse-card__sub">Enabled integrations</div>
                </div>
                <button type="button" className="pulse-link-btn" onClick={onOpenPlugins}>
                  Manage
                </button>
              </div>
              <div className="pulse-dist-list">
                {categoryDist.length === 0 && <div className="pulse-empty">No enabled integrations.</div>}
                {categoryDist.map((item) => (
                  <div key={item.name} className="pulse-dist-row">
                    <div className="pulse-dist-row__meta">
                      <span>{item.name}</span>
                      <span>{item.pct}%</span>
                    </div>
                    <div className="pulse-dist-bar">
                      <div className="pulse-dist-bar__fill" style={{ width: `${item.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* Right Column: Active Workflows (with 1-click run & filter) + Live Activity */}
        <aside className="pulse-right-col">
          <section className="pulse-card">
            <div className="pulse-card__top">
              <div className="pulse-card__title">Workflows ({agentCards.length})</div>
              <button
                type="button"
                className="pulse-link-btn"
                onClick={() => workflows[0] && onOpenWorkflow(workflows[0].id)}
              >
                Open Editor
              </button>
            </div>
            <div className="pulse-status-filters">
              {(['All', 'Running', 'Idle', 'Error'] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`pulse-status-chip ${statusFilter === st ? 'is-active' : ''}`}
                  aria-pressed={statusFilter === st}
                  onClick={() => setStatusFilter(st)}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="pulse-agent-list">
              {agentCards.slice(0, 6).map((c) => (
                <div key={c.wf.id} className="pulse-agent-row">
                  <button
                    type="button"
                    className="pulse-agent-row__main"
                    onClick={() => onOpenWorkflow(c.wf.id)}
                  >
                    <span className="pulse-badge" style={{ background: c.color }}>
                      {c.initial}
                    </span>
                    <div className="pulse-agent-row__info">
                      <strong>{c.wf.name}</strong>
                      <span>{c.nodeCount} steps · {c.runsCount} runs</span>
                    </div>
                  </button>
                  <span className={`pulse-status-pill is-${c.status.toLowerCase()}`}>
                    {c.status}
                  </span>
                  <button
                    type="button"
                    className="pulse-run-mini"
                    title="Run workflow now"
                    disabled={runningWfId === c.wf.id}
                    onClick={() => {
                      setRunningWfId(c.wf.id);
                      void onRunWorkflow(c.wf.id).finally(() => setRunningWfId(null));
                    }}
                  >
                    <Play size={11} fill="currentColor" />
                  </button>
                </div>
              ))}
              {agentCards.length === 0 && (
                <div className="pulse-empty">No workflows match this filter.</div>
              )}
            </div>
          </section>

          <section className="pulse-card">
            <div className="pulse-live-heading">
              <span className="pulse-dot pulse-dot--lime" />
              <span>SYSTEM SECURITY RADAR</span>
            </div>
            <div className="pulse-radar-grid">
              <div className="pulse-radar-item">
                <span>AES-256 Vault</span>
                <strong style={{ color: '#10b981' }}>Active</strong>
              </div>
              <div className="pulse-radar-item">
                <span>SSRF Guard</span>
                <strong style={{ color: '#10b981' }}>Enforced</strong>
              </div>
              <div className="pulse-radar-item">
                <span>Sandbox</span>
                <strong style={{ color: '#c9ff3c' }}>Isolated</strong>
              </div>
              <div className="pulse-radar-item">
                <span>AI Providers</span>
                <strong style={{ color: '#c9ff3c' }}>34 Ready</strong>
              </div>
            </div>
          </section>

          <section className="pulse-card">
            <div className="pulse-live-heading">
              <span className="pulse-dot pulse-dot--lime" />
              <span>LIVE ACTIVITY</span>
            </div>
            <div className="pulse-feed">
              {executions.slice(0, 6).map((ex) => {
                const wfName = workflows.find((w) => w.id === ex.workflowId)?.name || 'Workflow';
                return (
                  <div key={ex.id} className="pulse-feed__item">
                    <span
                      className={`pulse-feed__name ${ex.status === 'error' ? 'is-err' : 'is-ok'}`}
                    >
                      {wfName}
                    </span>{' '}
                    {ex.status === 'error'
                      ? 'failed during execution'
                      : ex.status === 'success'
                        ? `completed ${ex.nodeResults.length} steps`
                        : ex.status === 'waiting_approval'
                          ? 'is waiting for approval'
                          : ex.status === 'paused'
                            ? 'is paused'
                            : 'is running'}
                    <span className="pulse-feed__time"> · {formatRelTime(ex.startedAt)}</span>
                  </div>
                );
              })}
              {executions.length === 0 && (
                <div className="pulse-empty">Run a workflow to see live activity here.</div>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
