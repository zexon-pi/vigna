import { useEffect, useMemo, useState } from 'react';
import { Activity, BarChart3, CheckCircle2, ChevronRight, CircleAlert, Clock3, Database, Eye, Focus, Gauge, Layers3, Pause, Play, Presentation, ShieldCheck, Sparkles, X, Zap } from 'lucide-react';
import type { Execution, Workflow, WorkflowNode } from '@automate/shared';

type VisualizeStudioProps = { workflow: Workflow; executions: Execution[]; selectedNode: WorkflowNode | null; onClose: () => void; onFocusMode: () => void };
type View = 'overview' | 'playback' | 'storyboard' | 'flight' | 'data';

const groupFor = (node: WorkflowNode) => {
  const kind = node.data.kind;
  if (kind.startsWith('trigger:')) return 'Intake';
  if (kind.includes('condition') || kind.includes('transform') || kind.includes('code')) return 'Shape data';
  if (kind.includes('ai') || kind.includes('vigna')) return 'AI processing';
  if (kind.startsWith('action:')) return 'Integrations';
  return 'Workflow steps';
};

export function VisualizeStudio({ workflow, executions, selectedNode, onClose, onFocusMode }: VisualizeStudioProps) {
  const [view, setView] = useState<View>('overview');
  const [playing, setPlaying] = useState(false);
  const [playIndex, setPlayIndex] = useState(0);
  const nodes = workflow.nodes ?? [];
  const latest = executions[0];
  const successRuns = executions.filter((run) => run.status === 'success').length;
  const successRate = executions.length ? Math.round((successRuns / executions.length) * 100) : 100;
  const groups = useMemo(() => {
    const map = new Map<string, WorkflowNode[]>();
    nodes.forEach((node) => { const group = groupFor(node); map.set(group, [...(map.get(group) ?? []), node]); });
    return [...map.entries()];
  }, [nodes]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setPlayIndex((index) => index >= Math.max(nodes.length - 1, 0) ? 0 : index + 1), 900);
    return () => window.clearInterval(timer);
  }, [playing, nodes.length]);

  const tabs: Array<{ id: View; label: string; icon: typeof Activity }> = [
    { id: 'overview', label: 'Health', icon: Gauge },
    { id: 'playback', label: 'Playback', icon: Play },
    { id: 'storyboard', label: 'Storyboard', icon: Presentation },
    { id: 'flight', label: 'Flight path', icon: Layers3 },
    { id: 'data', label: 'Data preview', icon: Database },
  ];

  return <div className="visualize-overlay" role="dialog" aria-modal="true" aria-label="VIGNA Visualize Studio">
    <div className="visualize-backdrop" onClick={onClose} />
    <section className="visualize-studio">
      <header className="visualize-header"><div className="visualize-title"><div className="visualize-title__icon"><Sparkles size={17} /></div><div><strong>Visualize Studio</strong><span>{workflow.name} · make the workflow legible</span></div></div><div className="visualize-header__actions"><button type="button" className="visualize-btn visualize-btn--ghost" onClick={onFocusMode}><Focus size={14} /> Focus canvas</button><button type="button" className="visualize-close" onClick={onClose} aria-label="Close Visualize Studio"><X size={18} /></button></div></header>
      <nav className="visualize-tabs">{tabs.map(({ id, label, icon: Icon }) => <button type="button" key={id} className={view === id ? 'visualize-tab visualize-tab--active' : 'visualize-tab'} onClick={() => setView(id)}><Icon size={14} /> {label}</button>)}</nav>
      <main className="visualize-body">
        {view === 'overview' && <>
          <div className="visualize-hero"><div><div className="visualize-kicker"><Activity size={13} /> WORKFLOW HEALTH</div><h1>See the system, not just the steps.</h1><p>Use this visual layer to explain, debug, and share how {workflow.name} moves work forward.</p></div><div className="health-orb"><strong>{successRate}%</strong><span>success rate</span></div></div>
          <div className="health-grid"><div className="health-card health-card--mint"><CheckCircle2 size={17} /><div><strong>{successRate}%</strong><span>Successful runs</span></div></div><div className="health-card"><Zap size={17} /><div><strong>{nodes.length}</strong><span>Workflow steps</span></div></div><div className="health-card"><Clock3 size={17} /><div><strong>{latest?.durationMs ? `${(latest.durationMs / 1000).toFixed(1)}s` : '—'}</strong><span>Last runtime</span></div></div><div className="health-card"><ShieldCheck size={17} /><div><strong>{workflow.active ? 'Active' : 'Draft'}</strong><span>Trigger status</span></div></div></div>
          <section className="visualize-section"><div className="visualize-section__heading"><div><span className="visualize-kicker">SWIMLANES</span><h2>Where work happens</h2></div><span className="visualize-caption">{groups.length} functional areas</span></div><div className="swimlanes">{groups.map(([group, groupNodes]) => <div className="swimlane" key={group}><div className="swimlane__label"><span>{group}</span><small>{groupNodes.length} step{groupNodes.length === 1 ? '' : 's'}</small></div><div className="swimlane__nodes">{groupNodes.map((node) => <div className="swimlane-node" key={node.id}><span className="swimlane-node__dot" /><strong>{node.data.label}</strong><small>{node.data.kind}</small></div>)}</div></div>)}</div></section>
        </>}
        {view === 'playback' && <section className="visualize-view"><div className="visualize-view__heading"><div><span className="visualize-kicker"><Play size={12} /> EXECUTION PLAYBACK</span><h2>Watch the workflow run</h2><p>Replay the path a run takes through every node.</p></div><button type="button" className="visualize-btn visualize-btn--mint" onClick={() => setPlaying((value) => !value)}>{playing ? <><Pause size={14} /> Pause replay</> : <><Play size={14} /> Play replay</>}</button></div><div className="playback-track">{nodes.map((node, index) => <div className={`playback-step ${index === playIndex ? 'playback-step--active' : index < playIndex ? 'playback-step--done' : ''}`} key={node.id}><div className="playback-step__line" /><div className="playback-step__marker">{index < playIndex ? <CheckCircle2 size={14} /> : index === playIndex ? <Zap size={14} /> : <span>{index + 1}</span>}</div><div className="playback-step__card"><strong>{node.data.label}</strong><small>{index === playIndex ? 'Running now' : index < playIndex ? 'Completed' : node.data.kind}</small></div></div>)}</div><div className="playback-footer"><span><span className="status-dot status-dot--mint" /> {playing ? 'Replay in progress' : 'Ready to replay'}</span><span>Step {Math.min(playIndex + 1, nodes.length)} of {nodes.length}</span></div></section>}
        {view === 'storyboard' && <section className="visualize-view"><div className="visualize-view__heading"><div><span className="visualize-kicker"><Presentation size={12} /> AI-GENERATED STORYBOARD</span><h2>Explain the workflow in six beats</h2><p>A presentation-ready narrative for demos, onboarding, and team reviews.</p></div><button type="button" className="visualize-btn visualize-btn--mint" onClick={() => setView('flight')}><Eye size={14} /> Preview flow</button></div><div className="storyboard-grid">{[['01','The goal','Turn a repeatable business process into an observable automation.'],['02','The trigger',nodes[0]?.data.label ?? 'An event starts the workflow.'],['03','The decisions',nodes.filter((node) => node.data.kind.includes('condition')).map((node) => node.data.label).join(', ') || 'Rules shape the path.'],['04','The intelligence',nodes.find((node) => node.data.kind.includes('ai'))?.data.label ?? 'AI adds context where it matters.'],['05','The action',nodes[nodes.length - 1]?.data.label ?? 'The system completes the work.'],['06','The outcome',workflow.active ? 'A live workflow ready for the next event.' : 'A reviewable workflow ready to activate.']].map(([number,title,body]) => <article className="story-card" key={number}><span>{number}</span><h3>{title}</h3><p>{body}</p></article>)}</div></section>}
        {view === 'flight' && <section className="visualize-view"><div className="visualize-view__heading"><div><span className="visualize-kicker"><Layers3 size={12} /> FLIGHT PATH</span><h2>From trigger to outcome</h2><p>A clean view for sharing the automation with anyone.</p></div><div className="flight-legend"><span><i className="legend-dot legend-dot--mint" /> trigger</span><span><i className="legend-dot legend-dot--violet" /> intelligence</span><span><i className="legend-dot legend-dot--orange" /> action</span></div></div><div className="flight-path">{nodes.map((node, index) => <div className="flight-node-wrap" key={node.id}><div className={`flight-node ${node.data.kind.startsWith('trigger:') ? 'flight-node--mint' : node.data.kind.includes('ai') ? 'flight-node--violet' : 'flight-node--orange'}`}><small>{String(index + 1).padStart(2, '0')}</small><strong>{node.data.label}</strong><span>{groupFor(node)}</span></div>{index < nodes.length - 1 && <ChevronRight className="flight-arrow" size={19} />}</div>)}</div><div className="approval-callout"><ShieldCheck size={17} /><div><strong>Human checkpoints stay visible</strong><span>{nodes.filter((node) => node.data.kind.includes('approval')).length || 0} approval step(s) detected in this path.</span></div></div></section>}
        {view === 'data' && <section className="visualize-view"><div className="visualize-view__heading"><div><span className="visualize-kicker"><Database size={12} /> DATA PREVIEW</span><h2>{selectedNode ? selectedNode.data.label : 'Select a workflow step'}</h2><p>Inspect the shape of the data moving through the selected node.</p></div></div>{selectedNode ? <div className="data-preview"><div className="data-preview__bar"><span className="status-dot status-dot--mint" /> Sample output <small>{selectedNode.data.kind}</small></div><pre>{JSON.stringify(selectedNode.data.config ?? { status: 'ready', message: 'Select a node to inspect its configured fields.' }, null, 2)}</pre><div className="data-fields"><span><BarChart3 size={13} /> Fields map to the next step</span><span><CircleAlert size={13} /> Preview uses configured sample data</span></div></div> : <div className="data-empty"><Database size={24} /><strong>Choose a node on the canvas first</strong><span>Then reopen Visualize Studio to inspect its input and output shape.</span></div>}</section>}
      </main>
    </section>
  </div>;
}
