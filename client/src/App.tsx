import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type OnConnectStartParams,
  type XYPosition,
} from '@xyflow/react';
import {
  Activity,
  BarChart3,
  BrainCircuit,
  Bug,
  Clock,
  Copy,
  Download,
  Folder,
  LayoutGrid,
  LayoutTemplate,
  Lightbulb,
  LogIn,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Play,
  Plus,
  Puzzle,
  Redo2,
  Save,
  Settings2,
  Share2,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  WandSparkles,
  Power,
  Pause,
  Volume2,
  VolumeX,
  Home,
  Workflow as WorkflowIcon,
  Database,
  Globe,
  Presentation,
  Search,
  Zap,
} from 'lucide-react';
import type {
  Credential,
  Execution,
  FieldMappingRule,
  NodeConfig,
  NodeKind,
  PluginDefinition,
  PluginNodeConfig,
  User,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
} from '@automate/shared';
import { api, getAuthToken, setAuthToken } from './api';
import { isAiModelPlugin } from './pluginGroups';
import { NODE_TEMPLATES, getTemplate } from './nodeTemplates';
import { WORKFLOW_TEMPLATES, type WorkflowTemplate } from './templates';
import { WorkflowNodeCard, type CanvasNodeData } from './components/WorkflowNodeCard';
import { NodeInspector } from './components/NodeInspector';
import { ExecutionPanel } from './components/ExecutionPanel';
import { WhatHappensNextDrawer } from './components/WhatHappensNextDrawer';
import { CredentialsModal } from './components/CredentialsModal';
import { ChatDrawer } from './components/ChatDrawer';
import { InsightsModal } from './components/InsightsModal';
import { GenerateModal } from './components/GenerateModal';
import { PluginIcon } from './components/PluginIcon';
import { AuthModal } from './components/AuthModal';
import { EnvModal } from './components/EnvModal';
import { ShareTeamModal } from './components/ShareTeamModal';
import type { CopilotMode } from './components/AiCopilotModal';
import { CommandPalette } from './components/CommandPalette';
import { WorkflowSettingsModal } from './components/WorkflowSettingsModal';
import { ActivityModal } from './components/ActivityModal';
import { NodeLibrarySidebar } from './components/NodeLibrarySidebar';
import { Mascot, type MascotState } from './components/Mascot';
import { WorkflowCanvasBackground } from './components/WorkflowCanvasBackground';

const PluginsModal = lazy(() => import('./components/PluginsModal').then((m) => ({ default: m.PluginsModal })));
const AiCopilotModal = lazy(() => import('./components/AiCopilotModal').then((m) => ({ default: m.AiCopilotModal })));
const SlidesModal = lazy(() => import('./components/SlidesModal').then((m) => ({ default: m.SlidesModal })));
const VisualizeStudio = lazy(() => import('./components/VisualizeStudio').then((m) => ({ default: m.VisualizeStudio })));
const PulseDashboard = lazy(() => import('./components/PulseDashboard').then((m) => ({ default: m.PulseDashboard })));
const RunsPage = lazy(() => import('./components/RunsPage').then((m) => ({ default: m.RunsPage })));
const IntegrationsPage = lazy(() => import('./components/IntegrationsPage').then((m) => ({ default: m.IntegrationsPage })));
const AiModelsPage = lazy(() => import('./components/AiModelsPage').then((m) => ({ default: m.AiModelsPage })));
const VignaAiPage = lazy(() => import('./components/VignaAiPage').then((m) => ({ default: m.VignaAiPage })));
const TemplatesPage = lazy(() => import('./components/TemplatesPage').then((m) => ({ default: m.TemplatesPage })));
const VariablesCredentialsPage = lazy(() => import('./components/VariablesCredentialsPage').then((m) => ({ default: m.VariablesCredentialsPage })));
const ShareTeamPage = lazy(() => import('./components/ShareTeamPage').then((m) => ({ default: m.ShareTeamPage })));
const AnalyticsActivityPage = lazy(() => import('./components/AnalyticsActivityPage').then((m) => ({ default: m.AnalyticsActivityPage })));
import { getThemeVariant, setThemeVariant, applyThemeVariant, THEME_VARIANTS } from './theme';
import { soundCues, setSoundMuted, isSoundMuted } from './sound';

const nodeTypes = {
  workflowNode: WorkflowNodeCard,
};

export function App() {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [plugins, setPlugins] = useState<PluginDefinition[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showPluginsModal, setShowPluginsModal] = useState(false);
  const [pluginsPanelView, setPluginsPanelView] = useState<'integrations' | 'ai'>('integrations');
  const [showCredentialsModal, setShowCredentialsModal] = useState(false);
  const [showEnvModal, setShowEnvModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showInsightsModal, setShowInsightsModal] = useState(false);
  const [liveNodeStatus, setLiveNodeStatus] = useState<
    Record<string, 'running' | 'success' | 'error'>
  >({});
  const [debugExec, setDebugExec] = useState<Execution | null>(null);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [copilotState, setCopilotState] = useState<{ mode: CopilotMode; executionId?: string } | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [showSlidesModal, setShowSlidesModal] = useState(false);
  const [showVisualizeStudio, setShowVisualizeStudio] = useState(false);
  const [activeSection, setActiveSection] = useState<'dashboard' | 'workflows' | 'runs' | 'integrations' | 'ai-models' | 'assistant' | 'templates' | 'variables' | 'team' | 'analytics'>('dashboard');
  const [focusMode, setFocusMode] = useState(false);
  const [workflowSearch, setWorkflowSearch] = useState('');
  const [nodeLibrarySearch, setNodeLibrarySearch] = useState('');
  const [folderFilter, setFolderFilter] = useState('__all__');
  const [aiReadyHint, setAiReadyHint] = useState('VIGNA Special AI');
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const [showTemplatesMenu, setShowTemplatesMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(false);
  const [stepTestOutputs, setStepTestOutputs] = useState<Record<string, unknown>>({});
  const [copiedNode, setCopiedNode] = useState<WorkflowNode | null>(null);
  const [undoStack, setUndoStack] = useState<Array<{ nodes: WorkflowNode[]; edges: WorkflowEdge[] }>>([]);
  const [redoStack, setRedoStack] = useState<Array<{ nodes: WorkflowNode[]; edges: WorkflowEdge[] }>>([]);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [quickAddTarget, setQuickAddTarget] = useState<{
    sourceNodeId: string;
    sourceHandle?: string;
  } | null>(null);
     const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
   const reactFlowInstanceRef = useRef<any>(null);
  const [rightTab, setRightTab] = useState<'configure' | 'executions'>('configure');
  const [pulseEdges, setPulseEdges] = useState(true);
  const [streamingWorkflowId, setStreamingWorkflowId] = useState<string | null>(null);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [canvasPrompt, setCanvasPrompt] = useState('');
  const [canvasGenerating, setCanvasGenerating] = useState(false);
  const [showPayloadModal, setShowPayloadModal] = useState(false);
  const [testPayloadText, setTestPayloadText] = useState(
    '{\n  "event": "user.signup",\n  "user": { "name": "Alex", "email": "alex@example.com" },\n  "plan": "pro"\n}',
  );
  const [payloadError, setPayloadError] = useState('');
  const [showApiModal, setShowApiModal] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
  const [showNodeFinder, setShowNodeFinder] = useState(false);
  const [nodeFinderQuery, setNodeFinderQuery] = useState('');
  const [showTraceScrubber, setShowTraceScrubber] = useState(false);
  const [traceStepIdx, setTraceStepIdx] = useState(0);
  const [showHealthPopover, setShowHealthPopover] = useState(false);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [aiProcessing, setAiProcessing] = useState(false);
  const [themeVariant, setThemeVariantState] = useState(getThemeVariant());
  const [soundMuted, setSoundMutedState] = useState(isSoundMuted());
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vigna:reduce-motion') === '1';
    } catch {
      return false;
    }
  });
  const [radialMenu, setRadialMenu] = useState<{ x: number; y: number } | null>(null);
  const [healthStatus, setHealthStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [canvasInteraction, setCanvasInteraction] = useState<{
    connectingFrom: OnConnectStartParams | null;
    draggingNodeId: string | null;
    dropActive: boolean;
  }>({ connectingFrom: null, draggingNodeId: null, dropActive: false });

  const mascotState: MascotState = running
    ? 'running'
    : aiProcessing
      ? 'thinking'
      : statusMsg === 'Run succeeded' || statusMsg === 'Retry succeeded'
        ? 'success'
        : statusMsg === 'Run failed' || statusMsg === 'Retry failed'
          ? 'failure'
          : statusMsg === 'Waiting for approval' ||
              executions.some((execution) => execution.status === 'waiting_approval')
            ? 'approval'
            : 'idle';

  const currentWorkflow = useMemo(
    () => workflows.find((w) => w.id === activeId) ?? null,
    [workflows, activeId]
  );

  const loadExecutions = useCallback(async (wfId: string) => {
    try {
      const list = await api.listExecutions(wfId);
      setExecutions(list);
    } catch (err) {
      setStatusMsg(`Failed to load executions: ${err instanceof Error ? err.message : String(err)}`);
      // ignore transient error
    }
  }, []);

  const reloadWorkspaceData = useCallback(async () => {
    const results = await Promise.allSettled([
      api.listWorkflows(),
      api.listPlugins(),
      api.listCredentials(),
    ]);
    if (results[0].status === 'fulfilled') setWorkflows(results[0].value);
    if (results[1].status === 'fulfilled') setPlugins(results[1].value);
    if (results[2].status === 'fulfilled') setCredentials(results[2].value);
    const wf = results[0].status === 'fulfilled' ? results[0].value : [];
    if (wf[0]) {
      setActiveId(wf[0].id);
      void loadExecutions(wf[0].id);
    }
    if (results[0].status === "rejected") {
      setStatusMsg("Failed to load workflows. Please refresh.");
    }
  }, [loadExecutions]);

  useEffect(() => {
    void (async () => {
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const googleToken = hashParams.get('auth_token');
      if (googleToken) {
        setAuthToken(googleToken);
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }
      let authedUser: User | null = null;
      if (getAuthToken()) {
        try {
          const { user } = await api.me();
          authedUser = user;
          setCurrentUser(user);
        } catch {
          setAuthToken(null);
        }
      }
      setAuthChecked(true);
      if (authedUser) {
        await reloadWorkspaceData();
      }
      api
        .getAiStatus()
        .then((status) => {
          if (status.configuredProvider) {
            setAiReadyHint(`VIGNA Special AI (${status.configuredProvider} connected)`);
          } else if (status.hasCloudFallback) {
            setAiReadyHint('VIGNA Special AI (Cloud free tier ready)');
          } else {
            setAiReadyHint('VIGNA Special AI (Local / smart fallback)');
          }
        })
        .catch(() => {
          // optional hint
        });
      const shareToken = new URLSearchParams(window.location.search).get('share');
      if (shareToken) {
        try {
          const cloned = await api.cloneSharedWorkflow(shareToken);
          setWorkflows((prev) => [cloned, ...prev]);
          setActiveId(cloned.id);
          setStatusMsg('Cloned shared workflow');
          window.history.replaceState({}, '', window.location.pathname);
        } catch {
          setStatusMsg('Shared link invalid or expired');
        }
      }
    })();
  }, [reloadWorkspaceData]);

  useEffect(() => {
    if (activeId) {
      setSelectedNodeId(null);
      void loadExecutions(activeId);
    }
  }, [activeId, loadExecutions]);

  useEffect(() => {
    applyThemeVariant();
    document.documentElement.setAttribute('data-theme', themeVariant);
  }, [themeVariant]);

  useEffect(() => {
    try {
      localStorage.setItem('vigna:reduce-motion', reducedMotion ? '1' : '0');
    } catch {
      /* ignore */
    }
    document.documentElement.classList.toggle('reduce-motion', reducedMotion);
  }, [reducedMotion]);

  const updateCurrentWorkflow = useCallback(
    (updater: (wf: Workflow) => Workflow, recordHistory = false) => {
      setWorkflows((prev) =>
        prev.map((w) => {
          if (w.id !== activeId) return w;
          if (recordHistory) {
            setUndoStack((u) => [...u.slice(-24), { nodes: w.nodes, edges: w.edges }]);
            setRedoStack([]);
          }
          return updater(w);
        })
      );
    },
    [activeId]
  );

  const handleUndo = useCallback(() => {
    if (!currentWorkflow || undoStack.length === 0) return;
    const prevSnapshot = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [
      ...r,
      { nodes: currentWorkflow.nodes, edges: currentWorkflow.edges },
    ]);
    updateCurrentWorkflow((wf) => ({ ...wf, ...prevSnapshot }));
  }, [currentWorkflow, undoStack, updateCurrentWorkflow]);

  const handleRedo = useCallback(() => {
    if (!currentWorkflow || redoStack.length === 0) return;
    const nextSnapshot = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [
      ...u,
      { nodes: currentWorkflow.nodes, edges: currentWorkflow.edges },
    ]);
    updateCurrentWorkflow((wf) => ({ ...wf, ...nextSnapshot }));
  }, [currentWorkflow, redoStack, updateCurrentWorkflow]);

  const handleAutoLayout = useCallback(() => {
    if (!currentWorkflow) return;
    const depthMap = new Map<string, number>();
    const visited = new Set<string>();
    const triggers = currentWorkflow.nodes.filter((n) => n.data.kind.startsWith('trigger:'));
    const queue: Array<{ id: string; depth: number }> = (
      triggers.length > 0 ? triggers : currentWorkflow.nodes.slice(0, 1)
    ).map((n) => ({ id: n.id, depth: 0 }));

    while (queue.length > 0) {
      const { id, depth } = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      if ((depthMap.get(id) ?? -1) >= depth) continue;
      depthMap.set(id, depth);
      for (const edge of currentWorkflow.edges) {
        if (edge.source === id) {
          queue.push({ id: edge.target, depth: depth + 1 });
        }
      }
    }

    const columns = new Map<number, WorkflowNode[]>();
    for (const n of currentWorkflow.nodes) {
      const col = depthMap.get(n.id) ?? 0;
      const list = columns.get(col) ?? [];
      list.push(n);
      columns.set(col, list);
    }

    const laidOut: WorkflowNode[] = [];
    for (const [col, list] of columns.entries()) {
      list.forEach((n, rowIdx) => {
        laidOut.push({
          ...n,
          position: { x: 80 + col * 290, y: 100 + rowIdx * 140 },
        });
      });
    }

    updateCurrentWorkflow((wf) => ({ ...wf, nodes: laidOut }), true);
    setStatusMsg('Layout updated');
    setTimeout(() => setStatusMsg(''), 1500);
  }, [currentWorkflow, updateCurrentWorkflow]);

  const latestExecution = executions[0] ?? debugExec;
  const isStreamingCurrentWorkflow = streamingWorkflowId !== null && streamingWorkflowId === currentWorkflow?.id;
  const nodeStatusMap = useMemo(() => {
    const map = new Map<string, 'running' | 'success' | 'error' | 'skipped'>();
    if (isStreamingCurrentWorkflow) {
      return new Map(Object.entries(liveNodeStatus));
    }
    if (latestExecution) {
      for (const r of latestExecution.nodeResults) {
        map.set(r.nodeId, r.status as 'running' | 'success' | 'error' | 'skipped');
      }
      if (latestExecution.status === 'paused' && latestExecution.checkpoint?.queue[0]) {
        map.set(latestExecution.checkpoint.queue[0].nodeId, 'running');
      }
    }
    return map;
  }, [latestExecution, liveNodeStatus, isStreamingCurrentWorkflow]);

  const pluginAccentMap = useMemo(
    () => new Map(plugins.map((p) => [`plugin:${p.id}`, p.accent])),
    [plugins]
  );

  const pluginIconMap = useMemo(
    () => new Map(plugins.map((p) => [`plugin:${p.id}`, p.iconUrl])),
    [plugins]
  );

  const nodeDurationMap = useMemo(() => {
    const map = new Map<string, number>();
    if (latestExecution) {
      for (const nr of latestExecution.nodeResults) {
        if (typeof nr.durationMs === 'number') {
          map.set(nr.nodeId, nr.durationMs);
        }
      }
    }
    return map;
  }, [latestExecution]);

  const flowNodes: Node<CanvasNodeData>[] = useMemo(() => {
    if (!currentWorkflow) return [];
    return currentWorkflow.nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        lastStatus: nodeStatusMap.get(n.id),
        lastDurationMs: nodeDurationMap.get(n.id),
        pluginAccent: pluginAccentMap.get(n.data.kind),
        pluginIconUrl: pluginIconMap.get(n.data.kind),
        isConnectingSource: canvasInteraction.connectingFrom?.nodeId === n.id,
        isDragging: canvasInteraction.draggingNodeId === n.id,
        onQuickAdd: (sourceNodeId: string, sourceHandle?: string) => {
          setQuickAddTarget({ sourceNodeId, sourceHandle });
        },
      },
    }));
  }, [currentWorkflow, nodeStatusMap, nodeDurationMap, pluginAccentMap, pluginIconMap, canvasInteraction]);

  const flowEdges: Edge[] = useMemo(() => {
    if (!currentWorkflow) return [];
    return currentWorkflow.edges.map((e) => {
      const targetErr = nodeStatusMap.get(e.target) === 'error' || nodeStatusMap.get(e.source) === 'error';
      const shouldAnimate = pulseEdges && !reducedMotion && isStreamingCurrentWorkflow &&
        nodeStatusMap.get(e.source) === 'success' && nodeStatusMap.get(e.target) === 'running';
      return {
        ...e,
        label: e.label || e.sourceHandle || undefined,
        animated: false,
        className: shouldAnimate ? 'vigna-edge--live' : undefined,
        style: targetErr
          ? { stroke: '#f87171', strokeWidth: 2 }
          : shouldAnimate
            ? { stroke: '#c9ff3c', strokeWidth: 1.8 }
            : { stroke: '#4b5563', strokeWidth: 1.5 },
      };
    });
  }, [currentWorkflow, pulseEdges, reducedMotion, isStreamingCurrentWorkflow, nodeStatusMap]);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      updateCurrentWorkflow((wf) => ({
        ...wf,
        nodes: applyNodeChanges(changes, wf.nodes as Node[]) as unknown as WorkflowNode[],
      }));
    },
    [updateCurrentWorkflow]
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      updateCurrentWorkflow((wf) => ({
        ...wf,
        edges: applyEdgeChanges(changes, wf.edges as Edge[]) as unknown as WorkflowEdge[],
      }));
    },
    [updateCurrentWorkflow]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      updateCurrentWorkflow((wf) => ({
        ...wf,
        edges: addEdge(
          {
            ...connection,
            label: connection.sourceHandle || undefined,
          },
          wf.edges as Edge[]
        ) as unknown as WorkflowEdge[],
      }));
      setCanvasInteraction((prev) => ({ ...prev, connectingFrom: null }));
      setStatusMsg('Connection added');
      window.setTimeout(() => setStatusMsg(''), 1200);
    },
    [updateCurrentWorkflow]
  );

  const handleConnectStart = useCallback(
    (_event: globalThis.MouseEvent | globalThis.TouchEvent, params: OnConnectStartParams) => {
      setCanvasInteraction((prev) => ({ ...prev, connectingFrom: params }));
    },
    []
  );

  const handleConnectEnd = useCallback(() => {
    setCanvasInteraction((prev) => ({ ...prev, connectingFrom: null }));
  }, []);

  const handleNodeDragStart = useCallback((_event: globalThis.MouseEvent | globalThis.TouchEvent, node: Node) => {
    setCanvasInteraction((prev) => ({ ...prev, draggingNodeId: node.id }));
  }, []);

  const handleNodeDragStop = useCallback((_event: globalThis.MouseEvent | globalThis.TouchEvent, node: Node) => {
    setCanvasInteraction((prev) => ({ ...prev, draggingNodeId: null }));
    setStatusMsg(`${node.data?.label ?? 'Node'} moved`);
    window.setTimeout(() => setStatusMsg(''), 900);
  }, []);

  const handlePaletteDragStart = useCallback((event: React.DragEvent, kind: NodeKind) => {
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData('application/x-vigna-node-kind', kind);
    event.dataTransfer.setData('text/plain', kind);
    setCanvasInteraction((prev) => ({ ...prev, dropActive: true }));
  }, []);

  const handleCanvasDragOver = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes('application/x-vigna-node-kind')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setCanvasInteraction((prev) => (prev.dropActive ? prev : { ...prev, dropActive: true }));
  }, []);

  const handleCanvasDrop = useCallback(
    (event: React.DragEvent) => {
      const kind = event.dataTransfer.getData('application/x-vigna-node-kind') as NodeKind;
      if (!kind || !currentWorkflow) return;
      event.preventDefault();
      const position = reactFlowInstanceRef.current?.screenToFlowPosition?.({
        x: event.clientX,
        y: event.clientY,
      }) as XYPosition | undefined;
      handleAddNode(kind, undefined, position);
      setCanvasInteraction((prev) => ({ ...prev, dropActive: false }));
      setStatusMsg('Step added to canvas');
      window.setTimeout(() => setStatusMsg(''), 1400);
    },
    [currentWorkflow]
  );

  const handleCanvasDragLeave = useCallback((event: React.DragEvent) => {
    if (event.currentTarget === event.target) {
      setCanvasInteraction((prev) => ({ ...prev, dropActive: false }));
    }
  }, []);

  const handleAddNode = (
    kind: NodeKind,
    connectFrom?: { sourceNodeId: string; sourceHandle?: string },
    droppedPosition?: XYPosition
  ) => {
    if (!currentWorkflow) return;
    const id = `n-${Date.now().toString(36)}`;
    const offset = currentWorkflow.nodes.length * 36;
    const sourceNode = connectFrom
      ? currentWorkflow.nodes.find((n) => n.id === connectFrom.sourceNodeId)
      : undefined;

    let label: string;
    let config: NodeConfig;

    if (kind.startsWith('plugin:')) {
      const pluginId = kind.slice('plugin:'.length);
      const plugin = plugins.find((p) => p.id === pluginId);
      label = plugin?.name ?? pluginId;
      const defaults: PluginNodeConfig = {};
      for (const f of plugin?.fields ?? []) {
        if (f.defaultValue !== undefined) defaults[f.key] = f.defaultValue;
      }
      config = defaults;
    } else {
      const tpl = getTemplate(kind);
      label = tpl.label;
      config = tpl.defaultConfig();
    }

    const position = droppedPosition ?? (sourceNode
      ? {
          x: sourceNode.position.x + 290,
          y:
            sourceNode.position.y +
            (connectFrom?.sourceHandle === 'false'
              ? 80
              : connectFrom?.sourceHandle === 'true'
                ? -60
                : 0),
        }
        : { x: 140 + (offset % 300), y: 120 + (offset % 180) });

    const newNode: WorkflowNode = {
      id,
      type: 'workflowNode',
      position,
      data: {
        label,
        kind,
        config,
      },
    };
    updateCurrentWorkflow((wf) => ({
      ...wf,
      nodes: [...wf.nodes, newNode],
      edges: connectFrom
        ? [
            ...wf.edges,
            {
              id: `e-${connectFrom.sourceNodeId}-${id}`,
              source: connectFrom.sourceNodeId,
              target: id,
              sourceHandle: connectFrom.sourceHandle ?? null,
              label: connectFrom.sourceHandle,
            },
          ]
        : wf.edges,
    }));
    setQuickAddTarget(null);
    setSelectedNodeId(id);
    setRightTab('configure');
    setShowRightPanel(true);
  };

  const handleUseTemplate = async (tpl: WorkflowTemplate) => {
    const created = await api.createWorkflow(tpl);
    setWorkflows((prev) => [created, ...prev]);
    setActiveId(created.id);
    setShowTemplatesMenu(false);
  };

  const handleUpdateNode = (
    nodeId: string,
    label: string,
    config: NodeConfig,
    meta?: {
      credentialId?: string;
      retryCount?: number;
      pinnedOutput?: unknown;
      mappings?: FieldMappingRule[];
    }
  ) => {
    updateCurrentWorkflow((wf) => ({
      ...wf,
      nodes: wf.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              data: {
                ...n.data,
                label,
                config,
                ...(meta ? meta : {}),
              },
            }
          : n
      ),
    }));
  };

  const handleDeleteNode = (nodeId: string) => {
    updateCurrentWorkflow((wf) => ({
      ...wf,
      nodes: wf.nodes.filter((n) => n.id !== nodeId),
      edges: wf.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
    }));
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const handleSave = async () => {
    if (!currentWorkflow) return;
    const saved = await api.saveWorkflow(currentWorkflow);
    setWorkflows((prev) => prev.map((w) => (w.id === saved.id ? saved : w)));
    setStatusMsg('Saved');
    setTimeout(() => setStatusMsg(''), 2000);
  };

  const handleExportPng = () => {
    if (!currentWorkflow) return;
    // Reuse SVG poster generation then rasterize to PNG
    const nodes = currentWorkflow.nodes;
    const edges = currentWorkflow.edges;
    const pad = 60;
    const xs = nodes.map((n) => n.position.x);
    const ys = nodes.map((n) => n.position.y);
    const minX = Math.min(...xs, 0) - pad;
    const minY = Math.min(...ys, 0) - pad;
    const maxX = Math.max(...xs.map((x, i) => x + 220), 200) + pad;
    const maxY = Math.max(...ys.map((y, i) => y + 80), 100) + pad;
    const w = maxX - minX;
    const h = maxY - minY;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const rects = nodes
      .map((n) => {
        const x = n.position.x - minX;
        const y = n.position.y - minY;
        const label = (n.data as { label?: string })?.label ?? n.id;
        return `<rect x="${x}" y="${y}" width="200" height="64" rx="12" fill="rgba(10,14,40,0.85)" stroke="#00f0ff" stroke-width="1.5"/>
<text x="${x + 12}" y="${y + 26}" fill="#e6f7ff" font-family="Orbitron,sans-serif" font-size="12" font-weight="700">${String(label).slice(0, 28)}</text>
<text x="${x + 12}" y="${y + 48}" fill="#7aa6c2" font-family="Rajdhani,sans-serif" font-size="11">${n.data.kind ?? ''}</text>`;
      })
      .join('\n');
    const lines = edges
      .map((e) => {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) return '';
        const x1 = s.position.x - minX + 200;
        const y1 = s.position.y - minY + 32;
        const x2 = t.position.x - minX;
        const y2 = t.position.y - minY + 32;
        return `<path d="M${x1},${y1} C${x1 + 60},${y1} ${x2 - 60},${y2} ${x2},${y2}" fill="none" stroke="#b04cff" stroke-width="2" stroke-dasharray="6 6"/>`;
      })
      .join('\n');
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="100%" height="100%" fill="#05071a"/>
  ${lines}
  ${rects}
</svg>`;
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const u = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = u;
        a.download = `${currentWorkflow.name || 'workflow'}.png`;
        a.click();
        URL.revokeObjectURL(u);
      }, 'image/png');
    };
    img.src = url;
  };

  const handleExportPoster = () => {
    if (!currentWorkflow) return;
    const nodes = currentWorkflow.nodes;
    const edges = currentWorkflow.edges;
    const pad = 60;
    const xs = nodes.map((n) => n.position.x);
    const ys = nodes.map((n) => n.position.y);
    const minX = Math.min(...xs, 0) - pad;
    const minY = Math.min(...ys, 0) - pad;
    const maxX = Math.max(...xs.map((x, i) => x + 220), 200) + pad;
    const maxY = Math.max(...ys.map((y, i) => y + 80), 100) + pad;
    const w = maxX - minX;
    const h = maxY - minY;
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const rects = nodes
      .map((n) => {
        const x = n.position.x - minX;
        const y = n.position.y - minY;
        const label = (n.data as { label?: string })?.label ?? n.id;
        return `<rect x="${x}" y="${y}" width="200" height="64" rx="12" fill="rgba(10,14,40,0.85)" stroke="#00f0ff" stroke-width="1.5"/>
<text x="${x + 12}" y="${y + 26}" fill="#e6f7ff" font-family="Orbitron,sans-serif" font-size="12" font-weight="700">${String(label).slice(0, 28)}</text>
<text x="${x + 12}" y="${y + 48}" fill="#7aa6c2" font-family="Rajdhani,sans-serif" font-size="11">${n.data.kind ?? ''}</text>`;
      })
      .join('\n');
    const lines = edges
      .map((e) => {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) return '';
        const x1 = s.position.x - minX + 200;
        const y1 = s.position.y - minY + 32;
        const x2 = t.position.x - minX;
        const y2 = t.position.y - minY + 32;
        return `<path d="M${x1},${y1} C${x1 + 60},${y1} ${x2 - 60},${y2} ${x2},${y2}" fill="none" stroke="#b04cff" stroke-width="2" stroke-dasharray="6 6"/>`;
      })
      .join('\n');
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#05071a"/>
      <stop offset="1" stop-color="#0a0e2a"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#bg)"/>
  ${lines}
  ${rects}
  <text x="16" y="${h - 16}" fill="#7aa6c2" font-family="Rajdhani,sans-serif" font-size="12">VIGNA · ${currentWorkflow.name}</text>
</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentWorkflow.name || 'workflow'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleActive = async () => {
    if (!currentWorkflow) return;
    await api.saveWorkflow(currentWorkflow);
    const updated = await api.toggleWorkflow(currentWorkflow.id);
    setWorkflows((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
  };

  const handleRun = async () => {
    if (!currentWorkflow || running) return;
    soundCues.start();
    setRunning(true);
    setLiveNodeStatus({});
    setStreamingWorkflowId(currentWorkflow.id);
    setDebugExec(null);
    try {
      await api.saveWorkflow(currentWorkflow);
      const exec = await api.runWorkflowStream(
        currentWorkflow.id,
        (nodeId, status) => {
          setLiveNodeStatus((prev) => ({ ...prev, [nodeId]: status }));
        }
      );
      setExecutions((prev) => [exec, ...prev]);
      setRightTab('executions');
      setShowRightPanel(true);
      setStatusMsg(
        exec.status === 'success'
          ? 'Run succeeded'
          : exec.status === 'waiting_approval'
            ? 'Waiting for approval'
            : 'Run failed'
      );
      if (exec.status === 'success') { soundCues.success(); setHealthStatus('success'); }
      else if (exec.status !== 'waiting_approval') { soundCues.error(); setHealthStatus('error'); }
      setTimeout(() => setStatusMsg(''), 2500);

    } catch (err) {
      soundCues.error();
      setHealthStatus('error');
      setStatusMsg(err instanceof Error ? err.message : 'Run failed');
    } finally {
      setStreamingWorkflowId(null);
      setLiveNodeStatus({});
      setRunning(false);
    }
  };

  const handleNewWorkflow = async () => {
    const created = await api.createWorkflow({
      name: `New Workflow ${workflows.length + 1}`,
      active: false,
      nodes: [
        {
          id: 'n1',
          type: 'workflowNode',
          position: { x: 100, y: 160 },
          data: {
            label: 'Manual Trigger',
            kind: 'trigger:manual',
            config: { payloadJson: '{\n  "message": "hello"\n}' },
          },
        },
      ],
      edges: [],
    });
    setWorkflows((prev) => [created, ...prev]);
    setActiveId(created.id);
  };

  const handleDeleteWorkflow = async () => {
    if (!currentWorkflow) return;
    await api.deleteWorkflow(currentWorkflow.id);
    const remaining = workflows.filter((w) => w.id !== currentWorkflow.id);
    setWorkflows(remaining);
    setActiveId(remaining[0]?.id ?? null);
  };

  const handleDuplicateWorkflow = async () => {
    if (!currentWorkflow) return;
    const created = await api.createWorkflow({
      name: `${currentWorkflow.name} (Copy)`,
      description: currentWorkflow.description,
      active: false,
      nodes: currentWorkflow.nodes,
      edges: currentWorkflow.edges,
    });
    setWorkflows((prev) => [created, ...prev]);
    setActiveId(created.id);
    setStatusMsg('Duplicated');
    setTimeout(() => setStatusMsg(''), 2000);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if (!isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (!isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedNode) {
        setCopiedNode(selectedNode);
        setStatusMsg('Copied step');
        setTimeout(() => setStatusMsg(''), 1200);
      } else if (!isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && copiedNode && currentWorkflow) {
        e.preventDefault();
        const newId = `n-${Date.now().toString(36)}`;
        const pasted: WorkflowNode = {
          ...copiedNode,
          id: newId,
          position: { x: copiedNode.position.x + 50, y: copiedNode.position.y + 50 },
          data: { ...copiedNode.data, label: `${copiedNode.data.label} (Copy)` },
        };
        updateCurrentWorkflow((wf) => ({ ...wf, nodes: [...wf.nodes, pasted] }), true);
        setSelectedNodeId(newId);
      } else if (!isEditing && (e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId) {
        e.preventDefault();
        handleDeleteNode(selectedNodeId);
      } else if (!isEditing && e.key === 'Tab' && activeSection === 'workflows' && selectedNodeId) {
        e.preventDefault();
        setQuickAddTarget({ sourceNodeId: selectedNodeId });
      } else if (!isEditing && selectedNodeId && currentWorkflow && (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const edges = currentWorkflow.edges;
        const candidates = e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? edges.filter((ed) => ed.source === selectedNodeId).map((ed) => ed.target)
          : edges.filter((ed) => ed.target === selectedNodeId).map((ed) => ed.source);
        if (candidates.length > 0) {
          const nextId = candidates[0];
          setSelectedNodeId(nextId);
          setRightTab('configure');
          setShowRightPanel(true);
          const rf = reactFlowInstanceRef.current;
          if (rf) {
            const node = rf.getNode?.(nextId);
            if (node) {
              const w = node.measured?.width ?? node.width ?? 200;
              const h = node.measured?.height ?? node.height ?? 80;
              rf.setCenter(node.position.x + w / 2, node.position.y + h / 2, {
                duration: 200,
                zoom: rf.getZoom?.() ?? 1,
              });
            } else {
              rf.fitView?.({ nodes: [{ id: nextId }], duration: 200 });
            }
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest(
        '.vigna-card, .vigna-tpl-card, .vigna-int-card, .pulse-card',
      ) as HTMLElement | null;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      card.style.setProperty('--my', `${e.clientY - rect.top}px`);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  const handleExportWorkflow = () => {
    if (!currentWorkflow) return;
    const blob = new Blob([JSON.stringify(currentWorkflow, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentWorkflow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportWorkflow = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<Workflow>;
      const created = await api.createWorkflow({
        name: parsed.name || file.name.replace(/\.json$/i, ''),
        description: parsed.description,
        active: false,
        nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
        edges: Array.isArray(parsed.edges) ? parsed.edges : [],
      });
      setWorkflows((prev) => [created, ...prev]);
      setActiveId(created.id);
      setStatusMsg('Imported');
      setTimeout(() => setStatusMsg(''), 2000);
    } finally {
      e.target.value = '';
    }
  };

  const selectedNode = useMemo(
    () => currentWorkflow?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [currentWorkflow, selectedNodeId]
  );

  const handleStartDebug = async () => {
    if (!currentWorkflow) return;
    await api.saveWorkflow(currentWorkflow);
    const exec = await api.startDebug(currentWorkflow.id);
    setDebugExec(exec);
    setExecutions((prev) => [exec, ...prev]);
    setStatusMsg('Debug started');
    setTimeout(() => setStatusMsg(''), 1500);
  };

  const handleStepDebug = async () => {
    if (!debugExec) return;
    const updated = await api.stepDebug(debugExec.id);
    setDebugExec(updated.status === 'paused' ? updated : null);
    setExecutions((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  const handleContinueDebug = async () => {
    if (!debugExec) return;
    const updated = await api.continueDebug(debugExec.id);
    setDebugExec(updated.status === 'paused' ? updated : null);
    setExecutions((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  const handleStopDebug = async () => {
    if (!debugExec) return;
    const updated = await api.stopDebug(debugExec.id);
    setDebugExec(null);
    setExecutions((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  };

  const handleRetryNode = async (execId: string, nodeId: string) => {
    const updated = await api.retryFailedNode(execId, nodeId);
    setExecutions((prev) => prev.map((e) => (e.id === execId ? updated : e)));
    setStatusMsg(updated.status === 'success' ? 'Retry succeeded' : 'Retry failed');
    setTimeout(() => setStatusMsg(''), 2000);
  };

  const { previousOutput, currentOutput, upstreamNodes, selectedTrace } = useMemo(() => {
    if (!selectedNode || !currentWorkflow) {
      return {
        previousOutput: undefined,
        currentOutput: undefined,
        upstreamNodes: [] as WorkflowNode[],
        selectedTrace: undefined,
      };
    }
    const currRes = [...(latestExecution?.nodeResults ?? [])]
      .reverse()
      .find((r) => r.nodeId === selectedNode.id);
    const incomingEdges = currentWorkflow.edges.filter((e) => e.target === selectedNode.id);
    const upNodes = incomingEdges
      .map((e) => currentWorkflow.nodes.find((n) => n.id === e.source))
      .filter((n): n is WorkflowNode => Boolean(n));
    const prevRes = incomingEdges[0]
      ? latestExecution?.nodeResults.find((r) => r.nodeId === incomingEdges[0].source)
      : undefined;
    return {
      previousOutput: prevRes?.output ?? currRes?.input,
      currentOutput: stepTestOutputs[selectedNode.id] ?? currRes?.output,
      upstreamNodes: upNodes,
      selectedTrace: currRes,
    };
  }, [selectedNode, currentWorkflow, latestExecution, stepTestOutputs]);

  if (!authChecked) {
    return (
      <div className="vigna-auth-gate">
        <div className="vigna-empty-state">Loading VIGNA workspace...</div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthModal
        standalone
        onSuccess={(user) => {
          setCurrentUser(user);
          void reloadWorkspaceData();
        }}
        onClose={() => {}}
      />
    );
  }

  return (
    <div className={`app-shell health--${healthStatus} ${showRightPanel ? 'has-right-panel' : ''} ${focusMode ? 'focus-mode' : ''} ${activeSection !== 'workflows' ? 'is-dashboard' : ''}`}>
      {activeSection === 'workflows' && (
      <header className="topbar">
        <div className="topbar__left">
          <div className="topbar__brand">
            <Mascot state={mascotState} variant="header" />
            <span>VIGNA</span>
          </div>

          <select
            className="field-input wf-select"
            value={activeId ?? ''}
            onChange={(e) => setActiveId(e.target.value)}
          >
            {workflows
              .filter((w) => {
                if (folderFilter !== '__all__' && (w.folder || '') !== folderFilter) return false;
                if (workflowSearch.trim() && !w.name.toLowerCase().includes(workflowSearch.trim().toLowerCase())) {
                  return false;
                }
                return true;
              })
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.active ? '● ' : '○ '}
                  {w.folder ? `[${w.folder}] ` : ''}
                  {w.name}
                </option>
              ))}
          </select>

          <button type="button" className="btn btn--ghost" onClick={handleNewWorkflow}>
            <Plus size={14} /> New
          </button>
        </div>

        {currentWorkflow && (
          <div className="topbar__center">
            <input
              className="wf-title-input"
              value={currentWorkflow.name}
              onChange={(e) =>
                updateCurrentWorkflow((wf) => ({ ...wf, name: e.target.value }))
              }
            />
            <button
              type="button"
              className={`status-toggle ${currentWorkflow.active ? 'status-toggle--on' : ''}`}
              onClick={handleToggleActive}
              title="Activate or deactivate Webhook & Cron triggers"
            >
              <Power size={12} />
              {currentWorkflow.active ? 'Active' : 'Inactive'}
            </button>
          </div>
        )}

        <div className="topbar__right">
          {statusMsg && (
            <span className="status-pill" role="status" aria-atomic="true">
              <Mascot state={mascotState} variant="notification" />
              <span>{statusMsg}</span>
            </span>
          )}

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportWorkflow(e)}
          />

          {currentWorkflow && (
            <>
              {executions.some((e) => e.status === 'waiting_approval') && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  style={{ color: '#f59e0b', borderColor: 'rgba(245, 158, 11, 0.45)' }}
                  onClick={() => {
                    setRightTab('executions');
                    setShowRightPanel(true);
                  }}
                  title="Review paused workflows waiting for human approval"
                >
                  <Clock size={14} /> Approvals (
                  {executions.filter((e) => e.status === 'waiting_approval').length})
                </button>
              )}

              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setRightTab('executions');
                  setShowRightPanel((v) => (rightTab === 'executions' ? !v : true));
                }}
              >
                Logs ({executions.length})
              </button>

              <button
                type="button"
                className="btn btn--ghost"
                onClick={handleSave}
                title="Save (Ctrl+S)"
              >
                <Save size={14} /> Save
              </button>

              <button
                type="button"
                className="btn btn--ghost export-poster-btn"
                onClick={handleExportPoster}
                title="Export workflow poster (SVG)"
              >
                <Download size={14} /> Poster
              </button>

              <button
                type="button"
                className="btn btn--primary"
                onClick={handleRun}
                disabled={running}
              >
                <Play size={14} /> {running ? 'Running...' : 'Execute'}
              </button>

              <div className="dropdown-wrap">
                <button
                  type="button"
                  className="btn btn--ghost icon-only"
                  onClick={() => setShowMoreMenu((v) => !v)}
                  title="More workflow actions"
                >
                  <MoreHorizontal size={15} />
                </button>
                {showMoreMenu && (
                  <div className="dropdown-menu dropdown-menu--right">
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        setCopilotState({ mode: 'modify' });
                      }}
                    >
                      <div className="dropdown-item__title">
                        <WandSparkles size={13} /> AI Modify Workflow
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        setCopilotState({ mode: 'validate' });
                      }}
                    >
                      <div className="dropdown-item__title">
                        <ShieldCheck size={13} /> AI Validate Workflow
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        setCopilotState({ mode: 'tips' });
                      }}
                    >
                      <div className="dropdown-item__title">
                        <Lightbulb size={13} /> AI Improvement Tips
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        setShowSettingsModal(true);
                      }}
                    >
                      <div className="dropdown-item__title">
                        <Folder size={13} /> Workflow Settings
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        void handleDuplicateWorkflow();
                      }}
                    >
                      <div className="dropdown-item__title">
                        <Copy size={13} /> Duplicate Workflow
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        importInputRef.current?.click();
                      }}
                    >
                      <div className="dropdown-item__title">
                        <Upload size={13} /> Import JSON
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setShowMoreMenu(false);
                        handleExportWorkflow();
                      }}
                    >
                      <div className="dropdown-item__title">
                        <Download size={13} /> Export JSON
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item dropdown-item--danger"
                      onClick={() => {
                        setShowMoreMenu(false);
                        void handleDeleteWorkflow();
                      }}
                    >
                      <div className="dropdown-item__title">
                        <Trash2 size={13} /> Delete Workflow
                      </div>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {currentUser ? (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                void api.logoutAll().catch(() => {});
                setAuthToken(null);
                setCurrentUser(null);
              }}
              title={`Signed in as ${currentUser.email} (Sign out & revoke active sessions)`}
            >
              <LogOut size={13} /> {currentUser.name}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setShowAuthModal(true)}
            >
              <LogIn size={13} /> Sign In
            </button>
          )}
        </div>
      </header>
      )}

      <div className={`workspace ${activeSection !== 'workflows' ? 'workspace--dashboard' : 'workspace--editor'} ${showRightPanel ? 'workspace--with-right' : ''} ${!currentWorkflow ? 'workspace--empty' : ''}`}>
        <aside className={`pulse-sidebar ${activeSection === 'workflows' ? 'is-compact' : ''}`} aria-label="Primary navigation">
          <div className="pulse-sidebar__brand">
            <span className="pulse-sidebar__logo">
              <Zap size={16} fill="currentColor" />
            </span>
            <span className="pulse-sidebar__title">VIGNA</span>
          </div>

          <button
            type="button"
            className="pulse-cmd-trigger"
            onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}
            title="Quick Command Palette (Ctrl+K)"
          >
            <Search size={13} />
            <span>Quick Jump...</span>
            <kbd>⌘K</kbd>
          </button>

          <nav className="pulse-sidebar__nav">
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'dashboard' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('dashboard')}
              title="Dashboard"
            >
              <LayoutGrid size={16} />
              <span>Dashboard</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'workflows' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('workflows')}
              title="Workflows"
            >
              <WorkflowIcon size={16} />
              <span>Workflows</span>
            </button>
            <button
              type="button"
              className="pulse-nav-item"
              onClick={() => {
                setActiveSection('workflows');
                setRightTab('executions');
                setShowRightPanel(true);
              }}
              title="Runs"
            >
              <Play size={16} />
              <span>Runs</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'analytics' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('analytics')}
              title="Analytics & Activity"
            >
              <BarChart3 size={16} />
              <span>Analytics</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'assistant' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('assistant')}
              title="Vigna Special AI"
            >
              <Sparkles size={16} />
              <span>Prompts</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'templates' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('templates')}
              title="Templates"
            >
              <LayoutTemplate size={16} />
              <span>Templates</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'integrations' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('integrations')}
              title="Integrations"
            >
              <Puzzle size={16} />
              <span>Integrations</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'ai-models' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('ai-models')}
              title="AI Models"
            >
              <BrainCircuit size={16} />
              <span>AI Models</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'variables' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('variables')}
              title="Variables & Credentials"
            >
              <Settings2 size={16} />
              <span>Variables</span>
            </button>
            <button
              type="button"
              className={`pulse-nav-item ${activeSection === 'team' ? 'is-active' : ''}`}
              onClick={() => setActiveSection('team')}
              title="Share & Team"
            >
              <Share2 size={16} />
              <span>Team</span>
            </button>
          </nav>

          <div className="pulse-sidebar__credits">
            <div className="pulse-sidebar__credits-label">Active plugins</div>
            <div className="pulse-sidebar__credits-val">
              {plugins.filter((p) => p.enabled).length} <span>enabled</span>
            </div>
            <div className="pulse-sidebar__credits-bar">
              <div
                style={{
                  width: `${Math.min(100, Math.max(12, Math.round((plugins.filter((p) => p.enabled).length / Math.max(1, plugins.length)) * 100 * 6)))}%`,
                }}
              />
            </div>
            <button
              type="button"
              className="pulse-sidebar__credits-btn"
              onClick={() => setActiveSection('ai-models')}
            >
              AI Models
            </button>
          </div>
        </aside>

        <Suspense fallback={<div className="vigna-page"><div className="vigna-empty-state">Loading view...</div></div>}>
        {activeSection === 'dashboard' ? (
          <PulseDashboard
            currentUser={currentUser}
            workflows={workflows}
            executions={executions}
            plugins={plugins}
            onOpenWorkflow={(wfId) => {
              setActiveId(wfId);
              setActiveSection('workflows');
            }}
            onRunWorkflow={async (wfId) => {
              const ex = await api.runWorkflow(wfId);
              setExecutions((prev) => [ex, ...prev]);
              setStatusMsg(ex.status === 'error' ? 'Workflow run failed' : 'Workflow executed');
              setTimeout(() => setStatusMsg(''), 2500);
            }}
            onQuickGenerate={async (prompt) => {
              const created = await api.generateWorkflow(prompt);
              setWorkflows((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
              setActiveId(created.id);
              setActiveSection('workflows');
              setStatusMsg(`Generated "${created.name}"`);
              setTimeout(() => setStatusMsg(''), 2500);
            }}
            onCreateWorkflow={() => {
              setActiveSection('workflows');
              void handleNewWorkflow();
            }}
            onOpenVignaAi={() => setActiveSection('assistant')}
            onOpenTemplates={() => setActiveSection('templates')}
            onOpenAiModels={() => setActiveSection('ai-models')}
            onWatchLiveRuns={() => {
              setActiveSection('workflows');
              setRightTab('executions');
              setShowRightPanel(true);
            }}
            onOpenPlugins={() => setActiveSection('integrations')}
            onOpenAuth={() => setShowAuthModal(true)}
          />
        ) : activeSection === 'integrations' ? (
          <IntegrationsPage
            plugins={plugins}
            isAuthenticated={Boolean(currentUser)}
            onRequestSignIn={() => setShowAuthModal(true)}
            onOpenCredentials={() => setShowCredentialsModal(true)}
            onToggle={async (id) => {
              const updated = await api.togglePlugin(id);
              setPlugins((prev) => prev.map((p) => (p.id === id ? updated : p)));
            }}
            onCreate={async (input) => {
              const created = await api.createPlugin(input);
              setPlugins((prev) => [...prev, created]);
            }}
            onDelete={async (id) => {
              await api.deletePlugin(id);
              setPlugins((prev) => prev.filter((p) => p.id !== id));
            }}
          />
        ) : activeSection === 'ai-models' ? (
          <AiModelsPage
            isAuthenticated={Boolean(currentUser)}
            onRequestSignIn={() => setShowAuthModal(true)}
            onCredentialSaved={(credential) =>
              setCredentials((previous) => [
                credential,
                ...previous.filter((item) => item.id !== credential.id),
              ])
            }
          />
        ) : activeSection === 'assistant' ? (
          <VignaAiPage
            helpContext={JSON.stringify({
              workflow: currentWorkflow
                ? {
                    id: currentWorkflow.id,
                    name: currentWorkflow.name,
                    nodeCount: currentWorkflow.nodes.length,
                  }
                : null,
            })}
            onApplyWorkflow={(created) => {
              setWorkflows((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
              setActiveId(created.id);
              setActiveSection('workflows');
              setStatusMsg(`Applied "${created.name}" to editor`);
              setTimeout(() => setStatusMsg(''), 2500);
            }}
          />
        ) : activeSection === 'templates' ? (
          <TemplatesPage
            onUseTemplate={async (tpl) => {
              await handleUseTemplate(tpl);
              setActiveSection('workflows');
            }}
          />
        ) : activeSection === 'variables' ? (
          <VariablesCredentialsPage
            credentials={credentials}
            isAuthenticated={Boolean(currentUser)}
            onRequestSignIn={() => setShowAuthModal(true)}
            onCredentialSaved={(cred) =>
              setCredentials((prev) => [cred, ...prev.filter((c) => c.id !== cred.id)])
            }
            onCredentialDeleted={(id) =>
              setCredentials((prev) => prev.filter((c) => c.id !== id))
            }
          />
        ) : activeSection === 'team' ? (
          <ShareTeamPage
            workflow={currentWorkflow}
            currentUser={currentUser}
            onWorkflowUpdated={(wf) =>
              setWorkflows((prev) => prev.map((w) => (w.id === wf.id ? wf : w)))
            }
            onOpenAuth={() => setShowAuthModal(true)}
          />
        ) : activeSection === 'runs' ? (
          <RunsPage
            workflows={workflows}
            executions={executions}
            onRefresh={async () => {
              const next = await api.listExecutions();
              setExecutions(next);
            }}
            onReplay={async (execId) => {
              const ex = await api.replayExecution(execId);
              setExecutions((prev) => [ex, ...prev]);
            }}
            onApprove={async (execId) => {
              const ex = await api.approveExecution(execId);
              setExecutions((prev) => prev.map((e) => (e.id === ex.id ? ex : e)));
            }}
            onReject={async (execId) => {
              const ex = await api.rejectExecution(execId);
              setExecutions((prev) => prev.map((e) => (e.id === ex.id ? ex : e)));
            }}
            onOpenWorkflow={(wfId) => {
              setActiveId(wfId);
              setActiveSection('workflows');
            }}
          />
        ) : activeSection === 'analytics' ? (
          <AnalyticsActivityPage
            workflows={workflows}
            executions={executions}
            onOpenRuns={() => {
              setActiveSection('workflows');
              setRightTab('executions');
              setShowRightPanel(true);
            }}
          />
        ) : (
        <>
        <NodeLibrarySidebar
          plugins={plugins}
          onAddNode={handleAddNode}
          onQuickAddStep={() => {
            const lastNode = currentWorkflow?.nodes[currentWorkflow.nodes.length - 1];
            setQuickAddTarget(
              lastNode ? { sourceNodeId: lastNode.id } : { sourceNodeId: '__canvas__' }
            );
          }}
          onDragStartNode={handlePaletteDragStart}
          onDragEndNode={() => setCanvasInteraction((prev) => ({ ...prev, dropActive: false }))}
          onOpenIntegrations={() => setActiveSection('integrations')}
        />

        <main
          className={`canvas-wrap ${canvasInteraction.connectingFrom ? 'canvas-wrap--connecting' : ''} ${canvasInteraction.draggingNodeId ? 'canvas-wrap--dragging' : ''} ${canvasInteraction.dropActive ? 'canvas-wrap--drop-active' : ''}`}
          onDragOver={handleCanvasDragOver}
          onDrop={handleCanvasDrop}
          onDragLeave={handleCanvasDragLeave}
        >
          <WorkflowCanvasBackground reducedMotion={reducedMotion} intensity={currentWorkflow?.nodes.length ? 0.42 : 0.85} />
          {currentWorkflow ? (
            <>
              <ReactFlow
                onInit={(instance) => {
                  reactFlowInstanceRef.current = instance;
                }}
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={nodeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onConnectStart={handleConnectStart}
                onConnectEnd={handleConnectEnd}
                onNodeDragStart={handleNodeDragStart}
                onNodeDragStop={handleNodeDragStop}
                onNodeClick={(_e, node) => {
                  setSelectedNodeId(node.id);
                  setSelectedEdgeId(null);
                  setRightTab('configure');
                  setShowRightPanel(true);
                }}
                onEdgeClick={(_e, edge) => {
                  setSelectedEdgeId(edge.id);
                  setSelectedNodeId(null);
                }}
                onPaneClick={() => {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                  setShowRightPanel(false);
                  setRadialMenu(null);
                }}
                onPaneContextMenu={(e) => {
                  e.preventDefault();
                  setRadialMenu({ x: e.clientX, y: e.clientY });
                }}
                fitView
                snapToGrid={snapToGrid}
                snapGrid={[24, 24]}
                colorMode="dark"
                onlyRenderVisibleElements
              >
                <Background gap={24} size={1.1} color="rgba(160, 195, 178, 0.14)" />
                <Controls />
                {showMiniMap && flowNodes.length > 0 && flowNodes.length <= 250 ? (
                  <MiniMap nodeColor="#3f3f46" maskColor="rgba(9, 9, 11, 0.72)" pannable zoomable />
                ) : null}
              </ReactFlow>

              {flowNodes.length === 0 && !canvasInteraction.dropActive && (
                <div className="canvas-start">
                  <div className="canvas-start__card">
                    <h2>Start your workflow</h2>
                    <p>Choose a trigger to decide when this workflow runs.</p>
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => setQuickAddTarget({ sourceNodeId: '__canvas__' })}
                    >
                      <Plus size={16} aria-hidden="true" /> Add first step
                    </button>
                  </div>
                </div>
              )}

              {/* Floating Glassmorphic Canvas Telemetry HUD */}
              <div className="canvas-telemetry-hud" role="region" aria-label="Workflow telemetry">
                <span className="canvas-hud-status">
                  <span className={`pulse-dot ${currentWorkflow.active ? 'pulse-dot--lime' : 'pulse-dot--mint'}`} />
                  <strong>{currentWorkflow.active ? 'LIVE' : 'DRAFT'}</strong>
                </span>
                <span className="canvas-hud-sep" />
                <span className="canvas-hud-metric">
                  {flowNodes.length} steps · {flowEdges.length} links
                </span>
                {latestExecution && (
                  <>
                    <span className="canvas-hud-sep" />
                    <span className="canvas-hud-metric vigna-mono">
                      Last: {latestExecution.nodeResults.reduce((a, n) => a + (n.durationMs || 0), 0)}ms
                    </span>
                  </>
                )}
                <span className="canvas-hud-sep" />
                <button
                  type="button"
                  className={`canvas-hud-btn ${pulseEdges ? 'is-active' : ''}`}
                  aria-pressed={pulseEdges}
                  onClick={() => setPulseEdges((v) => !v)}
                  title="Toggle animated data-flow pulse on edges"
                >
                  <Zap size={12} /> Pulse
                </button>
                <button
                  type="button"
                  className="canvas-hud-btn"
                  onClick={() => reactFlowInstanceRef.current?.fitView({ padding: 0.2, duration: 300 })}
                  title="Fit workflow to screen"
                >
                  Fit
                </button>
                <button
                  type="button"
                  className="canvas-hud-btn"
                  onClick={() => setCopilotState({ mode: 'modify' })}
                  title="Modify workflow with Vigna AI"
                >
                  <Sparkles size={12} /> AI Modify
                </button>
                <button
                  type="button"
                  className="canvas-hud-btn"
                  onClick={() => setCopilotState({ mode: 'validate' })}
                  title="Validate workflow with Vigna AI"
                >
                  <ShieldCheck size={12} /> Validate
                </button>
                <button
                  type="button"
                  className="canvas-hud-btn"
                  onClick={() => {
                    setPayloadError('');
                    setShowPayloadModal(true);
                  }}
                  title="Run workflow with a custom JSON test payload"
                >
                  <Play size={12} /> Test JSON
                </button>
                <button
                  type="button"
                  className="canvas-hud-btn"
                  onClick={() => setShowApiModal(true)}
                  title="Copy cURL, JavaScript, or Python trigger snippets"
                >
                  <Globe size={12} /> API
                </button>
                <button
                  type="button"
                  className={`canvas-hud-btn ${showNodeFinder ? 'is-active' : ''}`}
                  onClick={() => {
                    setShowNodeFinder((v) => !v);
                    setNodeFinderQuery('');
                  }}
                  title="Find and jump to any node on canvas"
                >
                  <Search size={12} /> Find
                </button>
                <button
                  type="button"
                  className={`canvas-hud-btn ${snapToGrid ? 'is-active' : ''}`}
                  onClick={() => setSnapToGrid((v) => !v)}
                  title="Toggle 24px snap-to-grid alignment"
                >
                  Snap
                </button>
                <button
                  type="button"
                  className={`canvas-hud-btn ${showMiniMap ? 'is-active' : ''}`}
                  onClick={() => setShowMiniMap((v) => !v)}
                  title="Toggle canvas minimap"
                >
                  Map
                </button>
                <button
                  type="button"
                  className="canvas-hud-btn"
                  onClick={() => handleAddNode('ui:sticky-note')}
                  title="Add a sticky note to the canvas"
                >
                  <Plus size={12} /> Note
                </button>
                {selectedNodeId && (
                  <>
                    <span className="canvas-hud-sep" />
                    <button
                      type="button"
                      className="canvas-hud-btn"
                      onClick={() => {
                        const src = currentWorkflow.nodes.find((n) => n.id === selectedNodeId);
                        if (!src) return;
                        const newId = `n-${Date.now().toString(36)}`;
                        const cloned: WorkflowNode = {
                          ...src,
                          id: newId,
                          position: { x: src.position.x + 48, y: src.position.y + 48 },
                          data: { ...src.data, label: `${src.data.label} (Copy)` },
                        };
                        updateCurrentWorkflow((wf) => ({ ...wf, nodes: [...wf.nodes, cloned] }));
                        setSelectedNodeId(newId);
                      }}
                      title="Duplicate selected node"
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      type="button"
                      className="canvas-hud-btn"
                      style={{ color: '#fca5a5', borderColor: 'rgba(248, 113, 113, 0.35)' }}
                      onClick={() => handleDeleteNode(selectedNodeId)}
                      title="Delete selected node"
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
              </div>

              {/* Top-Right Live Status & Mode Pill */}
              <div className="canvas-status-pill" role="region" aria-label="Canvas status and modes">
                {running ? (
                  <span className="canvas-hud-status" style={{ color: '#c9ff3c' }}>
                    <span className="pulse-dot pulse-dot--lime" /> Running...
                  </span>
                ) : latestExecution ? (
                  <button
                    type="button"
                    className="canvas-hud-btn"
                    onClick={() => {
                      setRightTab('executions');
                      setShowRightPanel(true);
                    }}
                    title="Open execution logs"
                  >
                    <Activity size={12} style={{ color: latestExecution.status === 'error' ? '#f87171' : '#10b981' }} />
                    <span>Logs</span>
                  </button>
                ) : null}
                {(() => {
                  const hasTrigger = currentWorkflow.nodes.some((n) => n.data.kind.startsWith('trigger:'));
                  const connectedIds = new Set<string>();
                  for (const e of currentWorkflow.edges) {
                    connectedIds.add(e.source);
                    connectedIds.add(e.target);
                  }
                  const orphanCount =
                    currentWorkflow.nodes.length <= 1
                      ? 0
                      : currentWorkflow.nodes.filter(
                          (n) => !n.data.kind.startsWith('ui:') && !connectedIds.has(n.id),
                        ).length;
                  const multiStep = currentWorkflow.nodes.length >= 2;
                  const lastRunOk = !latestExecution || latestExecution.status !== 'error';
                  const healthScore =
                    (hasTrigger ? 35 : 0) +
                    (orphanCount === 0 ? 30 : 0) +
                    (multiStep ? 20 : 0) +
                    (lastRunOk ? 15 : 0);
                  return (
                    <button
                      type="button"
                      className={`canvas-hud-btn ${showHealthPopover ? 'is-active' : ''}`}
                      style={{
                        color: healthScore >= 85 ? '#10b981' : healthScore >= 60 ? '#facc15' : '#f87171',
                      }}
                      onClick={() => setShowHealthPopover((v) => !v)}
                      title="Inspect real-time workflow health & structure"
                    >
                      <ShieldCheck size={12} /> {healthScore}%
                    </button>
                  );
                })()}
                {latestExecution && latestExecution.nodeResults.length > 0 && (
                  <button
                    type="button"
                    className={`canvas-hud-btn ${showTraceScrubber ? 'is-active' : ''}`}
                    onClick={() => {
                      setTraceStepIdx(0);
                      setShowTraceScrubber((v) => !v);
                    }}
                    title="Step through the latest execution trace on the canvas"
                  >
                    <Clock size={12} /> Replay
                  </button>
                )}
                <button
                  type="button"
                  className={`canvas-hud-btn ${focusMode ? 'is-active' : ''}`}
                  onClick={() => setFocusMode((v) => !v)}
                  title="Toggle distraction-free Zen Canvas mode"
                >
                  {focusMode ? 'Exit Zen' : 'Zen'}
                </button>
              </div>

              {showNodeFinder && (
                <div className="canvas-node-finder" role="region" aria-label="Find node on canvas">
                  <input
                    type="text"
                    className="field-input"
                    value={nodeFinderQuery}
                    onChange={(e) => setNodeFinderQuery(e.target.value)}
                    placeholder="Jump to node by name or type..."
                    autoFocus
                  />
                  <div className="canvas-node-finder__list">
                    {currentWorkflow.nodes
                      .filter((n) => {
                        const q = nodeFinderQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          n.data.label.toLowerCase().includes(q) ||
                          n.data.kind.toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 12)
                      .map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          className="canvas-node-finder__item"
                          onClick={() => {
                            setSelectedNodeId(n.id);
                            setRightTab('configure');
                            setShowRightPanel(true);
                            reactFlowInstanceRef.current?.fitView({
                              nodes: [{ id: n.id }],
                              duration: 350,
                              padding: 0.7,
                            });
                            setShowNodeFinder(false);
                          }}
                        >
                          <span>{n.data.label}</span>
                          <span className="vigna-badge-pill">{n.data.kind}</span>
                        </button>
                      ))}
                    {currentWorkflow.nodes.length === 0 && (
                      <div className="vigna-empty-state" style={{ padding: 10 }}>
                        No nodes in this workflow yet.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {showApiModal && (() => {
                const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4173';
                const endpoint = `${origin}/api/workflows/${currentWorkflow.id}/run`;
                const curlSnippet = `curl -X POST "${endpoint}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"input":{"event":"manual.api","message":"Hello VIGNA"}}'`;
                const jsSnippet = `const res = await fetch("${endpoint}", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify({ input: { event: "manual.api" } })\n});\nconst run = await res.json();`;
                const pySnippet = `import requests\nres = requests.post("${endpoint}", json={"input": {"event": "manual.api"}})\nprint(res.json())`;
                const copyCode = async (key: string, text: string) => {
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopiedSnippet(key);
                    setTimeout(() => setCopiedSnippet((p) => (p === key ? null : p)), 1800);
                  } catch {
                    // Clipboard blocked
                  }
                };
                return (
                  <div className="modal-backdrop" onClick={() => setShowApiModal(false)}>
                    <div
                      className="modal"
                      style={{ width: 'min(580px, calc(100vw - 32px))', padding: 20, maxHeight: '85vh', overflowY: 'auto' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <strong style={{ fontSize: 15 }}>Trigger via API / Webhook</strong>
                        <button type="button" className="btn btn--ghost" onClick={() => setShowApiModal(false)}>
                          Close
                        </button>
                      </div>
                      <p style={{ fontSize: 12, color: '#9ca6a0', margin: '0 0 12px' }}>
                        Endpoint for <strong>{currentWorkflow.name}</strong>:
                      </p>
                      <div className="vigna-api-url-bar vigna-mono">{endpoint}</div>

                      {[
                        { key: 'curl', title: 'cURL', code: curlSnippet },
                        { key: 'js', title: 'JavaScript (fetch)', code: jsSnippet },
                        { key: 'py', title: 'Python (requests)', code: pySnippet },
                      ].map((item) => (
                        <div key={item.key} style={{ marginTop: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                            <span style={{ fontSize: 12, fontWeight: 600, color: '#d1d9d4' }}>{item.title}</span>
                            <button
                              type="button"
                              className="vigna-copy-btn"
                              onClick={() => void copyCode(item.key, item.code)}
                            >
                              <Copy size={11} />
                              <span>{copiedSnippet === item.key ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                          <pre className="vigna-test-reply" style={{ margin: 0, fontSize: 11 }}>
                            {item.code}
                          </pre>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {showPayloadModal && (
                <div className="modal-backdrop" onClick={() => setShowPayloadModal(false)}>
                  <div
                    className="modal"
                    style={{ width: 'min(520px, calc(100vw - 32px))', padding: 20 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <strong style={{ fontSize: 15 }}>Test Workflow with Custom JSON</strong>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => setShowPayloadModal(false)}
                      >
                        Close
                      </button>
                    </div>
                    <p style={{ fontSize: 12, color: '#9ca6a0', margin: '0 0 10px' }}>
                      Inject a real JSON input payload into <strong>{currentWorkflow.name}</strong> and inspect the live trace.
                    </p>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                      <button
                        type="button"
                        className="canvas-hud-btn"
                        onClick={() =>
                          setTestPayloadText('{\n  "event": "webhook.received",\n  "message": "Summarize Q4 metrics and notify team"\n}')
                        }
                      >
                        Webhook Event
                      </button>
                      <button
                        type="button"
                        className="canvas-hud-btn"
                        onClick={() =>
                          setTestPayloadText('{\n  "prompt": "Draft a concise weekly status update",\n  "tone": "executive"\n}')
                        }
                      >
                        AI Prompt
                      </button>
                      <button
                        type="button"
                        className="canvas-hud-btn"
                        onClick={() =>
                          setTestPayloadText('{\n  "orderId": "ord_9481",\n  "amount": 149.00,\n  "currency": "USD"\n}')
                        }
                      >
                        Order Created
                      </button>
                    </div>
                    <textarea
                      className="field-input vigna-mono"
                      rows={7}
                      value={testPayloadText}
                      onChange={(e) => {
                        setTestPayloadText(e.target.value);
                        setPayloadError('');
                      }}
                      style={{ width: '100%', fontSize: 12, marginBottom: 10 }}
                    />
                    {payloadError && (
                      <div className="vigna-error-banner" style={{ marginBottom: 10 }}>
                        {payloadError}
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => setShowPayloadModal(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn--primary canvas-exec-btn"
                        disabled={running}
                        onClick={() => {
                          let parsed: unknown;
                          try {
                            parsed = testPayloadText.trim() ? JSON.parse(testPayloadText) : {};
                          } catch (err) {
                            setPayloadError(err instanceof Error ? err.message : 'Invalid JSON payload');
                            return;
                          }
                          setShowPayloadModal(false);
                          setRunning(true);
                          void api
                            .runWorkflow(currentWorkflow.id, parsed)
                            .then((ex) => {
                              setExecutions((prev) => [ex, ...prev]);
                              setRightTab('executions');
                              setShowRightPanel(true);
                              setStatusMsg(ex.status === 'error' ? 'Test payload run failed' : 'Test payload executed');
                              setTimeout(() => setStatusMsg(''), 2500);
                            })
                            .finally(() => setRunning(false));
                        }}
                      >
                        <Play size={13} /> Run with Payload
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {canvasInteraction.dropActive && (
                <div className="canvas-drop-hint" role="status">
                  <Plus size={15} /> Drop a step anywhere on the canvas
                </div>
              )}

              {aiProcessing && (
                <div className="ai-ghost-overlay">
                  <div className="ai-ghost-card" />
                  <div className="ai-ghost-card" />
                  <div className="ai-ghost-card" />
                </div>
              )}

              {showHealthPopover && (() => {
                const hasTrigger = currentWorkflow.nodes.some((n) => n.data.kind.startsWith('trigger:'));
                const connectedIds = new Set<string>();
                for (const e of currentWorkflow.edges) {
                  connectedIds.add(e.source);
                  connectedIds.add(e.target);
                }
                const orphanCount =
                  currentWorkflow.nodes.length <= 1
                    ? 0
                    : currentWorkflow.nodes.filter(
                        (n) => !n.data.kind.startsWith('ui:') && !connectedIds.has(n.id),
                      ).length;
                const multiStep = currentWorkflow.nodes.length >= 2;
                const lastRunOk = !latestExecution || latestExecution.status !== 'error';
                const checks = [
                  { label: 'Entry trigger configured', ok: hasTrigger },
                  { label: orphanCount === 0 ? 'All steps wired together' : `${orphanCount} disconnected node(s)`, ok: orphanCount === 0 },
                  { label: 'Multi-step pipeline (2+ nodes)', ok: multiStep },
                  { label: 'Latest run has no errors', ok: lastRunOk },
                ];
                return (
                  <div className="canvas-node-finder" style={{ left: 'auto', right: 14 }} role="region" aria-label="Workflow health audit">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <strong style={{ fontSize: 12 }}>Workflow Health Audit</strong>
                      <button type="button" className="canvas-hud-btn" onClick={() => setShowHealthPopover(false)}>
                        Close
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {checks.map((c) => (
                        <div key={c.label} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                          <span style={{ color: c.ok ? '#10b981' : '#f87171', fontWeight: 700 }}>
                            {c.ok ? '✓' : '✕'}
                          </span>
                          <span style={{ color: c.ok ? '#d1d9d4' : '#fca5a5' }}>{c.label}</span>
                        </div>
                      ))}
                    </div>
                    {checks.some((c) => !c.ok) && (
                      <button
                        type="button"
                        className="btn btn--primary canvas-exec-btn"
                        style={{ width: '100%', marginTop: 10, justifyContent: 'center' }}
                        onClick={() => {
                          setShowHealthPopover(false);
                          setCopilotState({ mode: 'modify' });
                        }}
                      >
                        <Sparkles size={13} /> Fix with Vigna AI
                      </button>
                    )}
                  </div>
                );
              })()}

              {showTraceScrubber && latestExecution && latestExecution.nodeResults.length > 0 && (() => {
                const steps = latestExecution.nodeResults;
                const safeIdx = Math.min(traceStepIdx, steps.length - 1);
                const step = steps[safeIdx];
                const jumpTo = (nextIdx: number) => {
                  const clamped = Math.max(0, Math.min(steps.length - 1, nextIdx));
                  setTraceStepIdx(clamped);
                  const target = steps[clamped];
                  if (target) {
                    setSelectedNodeId(target.nodeId);
                    reactFlowInstanceRef.current?.fitView({
                      nodes: [{ id: target.nodeId }],
                      duration: 300,
                      padding: 0.65,
                    });
                  }
                };
                return (
                  <div className="canvas-trace-scrubber" role="region" aria-label="Execution trace time travel">
                    <div className="canvas-trace-scrubber__head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Clock size={13} style={{ color: '#c9ff3c' }} />
                        <strong>
                          Step {safeIdx + 1}/{steps.length}: {step.nodeLabel}
                        </strong>
                        <span className="vigna-badge-pill">{step.durationMs}ms</span>
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="canvas-hud-btn" disabled={safeIdx === 0} onClick={() => jumpTo(safeIdx - 1)}>
                          Prev
                        </button>
                        <button type="button" className="canvas-hud-btn" disabled={safeIdx === steps.length - 1} onClick={() => jumpTo(safeIdx + 1)}>
                          Next
                        </button>
                        <button type="button" className="canvas-hud-btn" onClick={() => setShowTraceScrubber(false)}>
                          Close
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={steps.length - 1}
                      value={safeIdx}
                      onChange={(e) => jumpTo(Number(e.target.value))}
                      style={{ width: '100%', accentColor: '#c9ff3c', margin: '6px 0' }}
                    />
                    {step.output !== undefined && (
                      <pre className="vigna-test-reply" style={{ maxHeight: 90, fontSize: 11, margin: 0 }}>
                        {JSON.stringify(step.output, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })()}

              {flowNodes.length === 0 && !aiProcessing && (
                <div className="canvas-quickstart-pill" role="region" aria-label="Quick start actions">
                  <span className="canvas-hud-metric">Quick Start:</span>
                  <button
                    type="button"
                    className="canvas-hud-btn is-active"
                    onClick={() => handleAddNode('trigger:manual', undefined, { x: 240, y: 180 })}
                  >
                    <Play size={11} /> + Trigger
                  </button>
                  <button
                    type="button"
                    className="canvas-hud-btn"
                    onClick={() => handleAddNode('trigger:webhook', undefined, { x: 240, y: 180 })}
                  >
                    <Zap size={11} /> + Webhook
                  </button>
                  <button
                    type="button"
                    className="canvas-hud-btn"
                    onClick={() => handleAddNode('action:vigna-ai', undefined, { x: 240, y: 180 })}
                  >
                    <Sparkles size={11} /> + Vigna AI
                  </button>
                </div>
              )}

              {running && (
                <div className="canvas-exec-ticker" role="status" aria-live="polite">
                  <span className="pulse-dot pulse-dot--lime" />
                  <strong>Live Execution Theater</strong>
                  <span>Streaming nodes &amp; tracing latency...</span>
                  <div className="canvas-exec-ticker__bar" />
                </div>
              )}

              {selectedEdgeId && (() => {
                const edge = currentWorkflow.edges.find((e) => e.id === selectedEdgeId);
                if (!edge) return null;
                const srcNode = currentWorkflow.nodes.find((n) => n.id === edge.source);
                const tgtNode = currentWorkflow.nodes.find((n) => n.id === edge.target);
                const srcResult = latestExecution?.nodeResults.find((nr) => nr.nodeId === edge.source);
                return (
                  <div className="canvas-wire-inspector" role="region" aria-label="Wire data inspector">
                    <div className="canvas-wire-inspector__head">
                      <span>
                        <strong>{srcNode?.data.label || edge.source}</strong>
                        <span style={{ color: '#c9ff3c', margin: '0 6px' }}>→</span>
                        <strong>{tgtNode?.data.label || edge.target}</strong>
                      </span>
                      <button type="button" className="canvas-hud-btn" onClick={() => setSelectedEdgeId(null)}>
                        Close
                      </button>
                    </div>
                    {srcResult ? (
                      <>
                        <div className="vigna-page__subtitle" style={{ marginBottom: 6 }}>
                          Status: <strong style={{ color: srcResult.status === 'error' ? '#f87171' : '#10b981' }}>{srcResult.status}</strong> · {srcResult.durationMs}ms
                        </div>
                        <pre className="vigna-test-reply" style={{ maxHeight: 150, fontSize: 11, margin: 0 }}>
                          {JSON.stringify(srcResult.output ?? { ok: true }, null, 2)}
                        </pre>
                      </>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                        <span className="vigna-page__subtitle">Run workflow to inspect live payload across this wire.</span>
                        <button
                          type="button"
                          className="btn btn--primary canvas-exec-btn"
                          onClick={() => void handleRun()}
                        >
                          <Play size={12} /> Run Now
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Cursor-style Inline AI Canvas Bar */}
              <form
                className="canvas-inline-ai-bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = canvasPrompt.trim();
                  if (!q || canvasGenerating) return;
                  setCanvasGenerating(true);
                  const op =
                    currentWorkflow.nodes.length > 0
                      ? api.modifyWorkflow(currentWorkflow.id, q).then((res) => {
                          updateCurrentWorkflow((wf) => ({
                            ...wf,
                            nodes: res.modifiedWorkflow.nodes,
                            edges: res.modifiedWorkflow.edges,
                            name: res.modifiedWorkflow.name || wf.name,
                          }));
                          setStatusMsg('Workflow updated by Vigna AI');
                          setTimeout(() => setStatusMsg(''), 2500);
                        })
                      : api.generateWorkflow(q).then((created) => {
                          setWorkflows((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
                          setActiveId(created.id);
                          setStatusMsg(`Generated "${created.name}"`);
                          setTimeout(() => setStatusMsg(''), 2500);
                        });
                  void op.finally(() => {
                    setCanvasGenerating(false);
                    setCanvasPrompt('');
                  });
                }}
              >
                <Sparkles size={14} style={{ color: '#c9ff3c', flexShrink: 0 }} />
                <input
                  type="text"
                  value={canvasPrompt}
                  onChange={(e) => setCanvasPrompt(e.target.value)}
                  placeholder={
                    currentWorkflow.nodes.length > 0
                      ? 'Ask Vigna AI to edit this workflow (e.g. add Slack alert after AI)...'
                      : 'Describe a workflow to build directly on canvas...'
                  }
                />
                <button
                  type="submit"
                  className="canvas-hud-btn is-active"
                  disabled={canvasGenerating || !canvasPrompt.trim()}
                >
                  <WandSparkles size={12} />
                  <span>{canvasGenerating ? 'Thinking...' : 'Apply'}</span>
                </button>
              </form>

              <div className="canvas-floating-bar">
                <button
                  type="button"
                  className="btn btn--ghost canvas-chat-btn"
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  title="Undo (Ctrl+Z)"
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn--ghost canvas-chat-btn"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  title="Redo (Ctrl+Shift+Z)"
                >
                  <Redo2 size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn--ghost canvas-chat-btn"
                  onClick={handleAutoLayout}
                  title="Auto-Layout nodes"
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn--ghost canvas-chat-btn"
                  onClick={() => setShowChatDrawer((v) => !v)}
                >
                  <MessageSquare size={14} /> Open Chat
                </button>
                {debugExec && debugExec.status === 'paused' ? (
                  <>
                    <button
                      type="button"
                      className="btn btn--primary canvas-exec-btn"
                      onClick={handleStepDebug}
                    >
                      <SkipForward size={14} /> Step Next
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost canvas-chat-btn"
                      onClick={handleContinueDebug}
                    >
                      <Play size={14} /> Continue
                    </button>
                    <button
                      type="button"
                      className="btn btn--danger canvas-chat-btn"
                      onClick={handleStopDebug}
                    >
                      <Square size={13} /> Stop
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn--ghost canvas-chat-btn"
                      onClick={handleStartDebug}
                      title="Step-by-step debugger"
                    >
                      <Bug size={14} /> Debug
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary canvas-exec-btn"
                      onClick={handleRun}
                      disabled={running}
                    >
                      <Play size={14} /> {running ? 'Running Workflow...' : 'Execute Workflow'}
                    </button>
                  </>
                )}
              </div>

              {radialMenu && (
                <div
                  className="radial-menu"
                  style={{ left: radialMenu.x - 110, top: radialMenu.y - 110 }}
                >
                  <div
                    className="radial-menu__center"
                    onClick={() => setRadialMenu(null)}
                    title="Close"
                  >
                    ✕
                  </div>
                  {['trigger:manual', 'action:http', 'action:condition', 'action:vigna-ai', 'action:delay', 'action:code'].map((kind, i, arr) => {
                    const angle = (i / arr.length) * Math.PI * 2 - Math.PI / 2;
                    const r = 88;
                    const x = 110 + Math.cos(angle) * r - 23;
                    const y = 110 + Math.sin(angle) * r - 23;
                    const tpl = getTemplate(kind as never);
                    return (
                      <button
                        key={kind}
                        className="radial-menu__btn"
                        style={{ left: x, top: y }}
                        title={tpl.label}
                        onClick={() => {
                          handleAddNode(kind as never);
                          setRadialMenu(null);
                        }}
                      >
                        {tpl.label.slice(0, 6)}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <section className="welcome-panel" aria-labelledby="welcome-title">
              <div className="welcome-panel__eyebrow"><Sparkles size={14} /> Your automation workspace</div>
              <h1 id="welcome-title">Turn repetitive work into workflows.</h1>
              <p>Describe what starts the workflow and what you want to happen. VIGNA will map the steps so you can review and run them.</p>
              <div className="welcome-panel__actions">
                <button type="button" className="btn btn--primary" onClick={() => setShowGenerateModal(true)}>
                  <Sparkles size={15} /> Build with VIGNA AI
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setShowTemplatesMenu(true)}>
                  <LayoutTemplate size={15} /> Explore templates
                </button>
                <button type="button" className="welcome-panel__link" onClick={() => void handleNewWorkflow()}>
                  Start with a blank workflow <span aria-hidden="true">→</span>
                </button>
              </div>
              <div className="welcome-panel__steps" aria-label="How VIGNA works">
                <div><span>01</span><strong>Choose a trigger</strong><small>Webhook, schedule, or manual run</small></div>
                <div><span>02</span><strong>Shape the data</strong><small>Filter or transform what matters</small></div>
                <div><span>03</span><strong>Connect an integration</strong><small>Use one of {plugins.length} plugins</small></div>
              </div>
            </section>
          )}
        </main>

        {showRightPanel && (
          <aside className="right-panel">
            <div className="tabs">
              <button
                type="button"
                className={`tab ${rightTab === 'configure' ? 'tab--active' : ''}`}
                onClick={() => setRightTab('configure')}
              >
                Configure
              </button>
              <button
                type="button"
                className={`tab ${rightTab === 'executions' ? 'tab--active' : ''}`}
                onClick={() => {
                  setRightTab('executions');
                  if (activeId) void loadExecutions(activeId);
                }}
              >
                Executions ({executions.length})
              </button>
              <button
                type="button"
                className="tab-close"
                onClick={() => setShowRightPanel(false)}
                title="Close panel"
              >
                ×
              </button>
            </div>

            <div className="right-panel__body">
              {rightTab === 'configure' ? (
                <NodeInspector
                  node={selectedNode}
                  plugins={plugins}
                  credentials={credentials}
                  workflows={workflows}
                  upstreamNodes={upstreamNodes}
                  previousOutput={previousOutput}
                  currentOutput={currentOutput}
                  nodeTrace={selectedTrace}
                  executionId={latestExecution?.id}
                  onRunWorkflow={handleRun}
                  onRetryNode={handleRetryNode}
                  onTestStep={async (nodeId) => {
                    if (!currentWorkflow) return;
                    await api.saveWorkflow(currentWorkflow);
                    const res = await api.testNode(
                      currentWorkflow.id,
                      nodeId,
                      previousOutput
                    );
                    setStepTestOutputs((prev) => ({
                      ...prev,
                      [nodeId]: res.error ? { error: res.error } : res.output,
                    }));
                  }}
                  onChange={handleUpdateNode}
                  onDelete={handleDeleteNode}
                />
              ) : (
                <ExecutionPanel
                  executions={executions}
                  onRefresh={() => activeId && void loadExecutions(activeId)}
                  onRetryNode={handleRetryNode}
                  onAiFix={(execId) => setCopilotState({ mode: 'fix', executionId: execId })}
                  onReplay={async (execId) => {
                    const replayed = await api.replayExecution(execId);
                    setExecutions((prev) => [replayed, ...prev]);
                  }}
                  onApprove={async (execId) => {
                    const updated = await api.approveExecution(execId);
                    setExecutions((prev) =>
                      prev.map((e) => (e.id === execId ? updated : e))
                    );
                  }}
                  onReject={async (execId) => {
                    const updated = await api.rejectExecution(execId);
                    setExecutions((prev) =>
                      prev.map((e) => (e.id === execId ? updated : e))
                    );
                  }}
                />
              )}
            </div>
          </aside>
        )}
        </>
        )}
        </Suspense>
      </div>

      {quickAddTarget && (
        <WhatHappensNextDrawer
          plugins={plugins}
          onSelect={(kind) =>
            handleAddNode(
              kind,
              quickAddTarget.sourceNodeId === '__canvas__' ? undefined : quickAddTarget
            )
          }
          onClose={() => setQuickAddTarget(null)}
        />
      )}

      {showPluginsModal && (
        <PluginsModal
          plugins={plugins}
          view={pluginsPanelView}
          isAuthenticated={Boolean(currentUser)}
          onRequestSignIn={() => setShowAuthModal(true)}
          onCredentialSaved={(credential) =>
            setCredentials((previous) => [credential, ...previous.filter((item) => item.id !== credential.id)])
          }
          onClose={() => setShowPluginsModal(false)}
          onToggle={async (id) => {
            const updated = await api.togglePlugin(id);
            setPlugins((prev) => prev.map((p) => (p.id === id ? updated : p)));
          }}
          onCreate={async (input) => {
            const created = await api.createPlugin(input);
            setPlugins((prev) => [...prev, created]);
          }}
          onDelete={async (id) => {
            await api.deletePlugin(id);
            setPlugins((prev) => prev.filter((p) => p.id !== id));
          }}
        />
      )}
      {showCredentialsModal && (
        <CredentialsModal
          credentials={credentials}
          isAuthenticated={Boolean(currentUser)}
          onClose={() => setShowCredentialsModal(false)}
          onRequestSignIn={() => setShowAuthModal(true)}
          onRefresh={async () => {
            setCredentials(await api.listCredentials());
          }}
          onCreate={async (cred) => {
            const created = await api.createCredential(cred);
            setCredentials((prev) => [created, ...prev]);
          }}
          onDelete={async (id) => {
            await api.deleteCredential(id);
            setCredentials((prev) => prev.filter((c) => c.id !== id));
          }}
        />
      )}

      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onSuccess={(user) => {
            setCurrentUser(user);
            setShowAuthModal(false);
            void reloadWorkspaceData();
          }}
        />
      )}

      {showInsightsModal && (
        <InsightsModal onClose={() => setShowInsightsModal(false)} />
      )}

      {showEnvModal && <EnvModal onClose={() => setShowEnvModal(false)} />}

      {showShareModal && (
        <ShareTeamModal
          workflow={currentWorkflow}
          currentUser={currentUser}
          onWorkflowUpdated={(updated) =>
            setWorkflows((prev) => prev.map((w) => (w.id === updated.id ? updated : w)))
          }
          onOpenAuth={() => {
            setShowShareModal(false);
            setShowAuthModal(true);
          }}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {copilotState && currentWorkflow && (
        <AiCopilotModal
          mode={copilotState.mode}
          workflowId={currentWorkflow.id}
          workflowName={currentWorkflow.name}
          executionId={copilotState.executionId}
          onProcessingChange={setAiProcessing}
          onApplyFix={async (fixed) => {
            setUndoStack((u) => [
              ...u.slice(-24),
              { nodes: currentWorkflow.nodes, edges: currentWorkflow.edges },
            ]);
            setRedoStack([]);
            const updated: Workflow = {
              ...currentWorkflow,
              nodes: fixed.nodes,
              edges: fixed.edges,
            };
            const saved = await api.saveWorkflow(updated);
            setWorkflows((prev) => prev.map((w) => (w.id === saved.id ? saved : w)));
            setStatusMsg(copilotState.mode === 'modify' ? 'Applied AI changes' : 'Applied AI fix');
            setTimeout(() => setStatusMsg(''), 2000);
          }}
          onClose={() => setCopilotState(null)}
        />
      )}

      {showSettingsModal && currentWorkflow && (
        <WorkflowSettingsModal
          workflow={currentWorkflow}
          allWorkflows={workflows}
          onSave={async (patch) => {
            const updated: Workflow = { ...currentWorkflow, ...patch };
            const saved = await api.saveWorkflow(updated);
            setWorkflows((prev) => prev.map((w) => (w.id === saved.id ? saved : w)));
            setStatusMsg('Settings saved');
            setTimeout(() => setStatusMsg(''), 2000);
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showActivityModal && (
        <ActivityModal
          onSelectWorkflow={(wfId) => setActiveId(wfId)}
          onReplayed={(exec) => {
            if (exec.workflowId === activeId) {
              setExecutions((prev) => [exec, ...prev]);
            }
          }}
          onClose={() => setShowActivityModal(false)}
        />
      )}

      {showSlidesModal && currentWorkflow && (
        <SlidesModal workflow={currentWorkflow} onClose={() => setShowSlidesModal(false)} />
      )}
      {showVisualizeStudio && currentWorkflow && (
        <VisualizeStudio
          workflow={currentWorkflow}
          executions={executions}
          selectedNode={selectedNode}
          onClose={() => setShowVisualizeStudio(false)}
          onFocusMode={() => {
            setShowVisualizeStudio(false);
            setFocusMode((value) => !value);
          }}
        />
      )}

      {showGenerateModal && (
        <GenerateModal
          onClose={() => setShowGenerateModal(false)}
          onProcessingChange={setAiProcessing}
          helpContext={JSON.stringify({
            workflow: currentWorkflow
              ? {
                  name: currentWorkflow.name,
                  nodes: currentWorkflow.nodes.map((node) => ({ label: node.data.label, kind: node.data.kind })),
                  connections: currentWorkflow.edges.map((edge) => ({
                    from: currentWorkflow.nodes.find((node) => node.id === edge.source)?.data.label ?? edge.source,
                    to: currentWorkflow.nodes.find((node) => node.id === edge.target)?.data.label ?? edge.target,
                    input: edge.targetHandle ?? undefined,
                  })),
                }
              : null,
            latestError: executions.find((execution) => execution.status === 'error')
              ? {
                  message: executions.find((execution) => execution.status === 'error')?.error,
                  nodes: executions
                    .find((execution) => execution.status === 'error')
                    ?.nodeResults.filter((result) => result.status === 'error')
                    .map((result) => ({ node: result.nodeLabel, error: result.error, suggestion: result.suggestedFix })),
                }
              : null,
          })}
          onGenerate={async (prompt, model) => {
            const created = await api.generateWorkflow(prompt, model);
            setWorkflows((prev) => [created, ...prev]);
            setActiveId(created.id);
            setShowGenerateModal(false);
            setStatusMsg('Generated');
            setTimeout(() => setStatusMsg(''), 2000);
          }}
        />
      )}

      {showChatDrawer && currentWorkflow && (
        <ChatDrawer
          workflowName={currentWorkflow.name}
          onClose={() => setShowChatDrawer(false)}
          onSendMessage={async (message) => {
            setRunning(true);
            try {
              await api.saveWorkflow(currentWorkflow);
              const exec = await api.runWorkflow(currentWorkflow.id, { message });
              setExecutions((prev) => [exec, ...prev]);
              setStatusMsg(
                exec.status === 'success'
                  ? 'Run succeeded'
                  : exec.status === 'waiting_approval'
                    ? 'Waiting for approval'
                    : 'Run failed'
              );
              setTimeout(() => setStatusMsg(''), 2500);
              if (exec.error) return `Error: ${exec.error}`;
              const last = exec.nodeResults[exec.nodeResults.length - 1];
              const out = last?.output as { reply?: string } | undefined;
              if (out && typeof out === 'object' && 'reply' in out && out.reply) {
                return String(out.reply);
              }
              return JSON.stringify(last?.output ?? { ok: true }, null, 2);
            } finally {
              setRunning(false);
            }
          }}
        />
      )}
      <CommandPalette
        onAskAi={async (prompt) => {
          const created = await api.generateWorkflow(prompt);
          setWorkflows((prev) => [created, ...prev.filter((w) => w.id !== created.id)]);
          setActiveId(created.id);
          setActiveSection('workflows');
          setStatusMsg(`Generated "${created.name}"`);
          setTimeout(() => setStatusMsg(''), 2500);
        }}
        actions={[
          { id: 'nav-dashboard', category: 'Nav', label: 'Go to Dashboard', run: () => setActiveSection('dashboard') },
          { id: 'nav-workflows', category: 'Nav', label: 'Go to Workflow Editor', run: () => setActiveSection('workflows') },
          { id: 'nav-runs', category: 'Nav', label: 'Go to Runs & Traces', run: () => setActiveSection('runs') },
          { id: 'nav-analytics', category: 'Nav', label: 'Go to Insights & Telemetry', run: () => setActiveSection('analytics') },
          { id: 'nav-prompts', category: 'Nav', label: 'Go to Vigna Special AI', run: () => setActiveSection('assistant') },
          { id: 'nav-models', category: 'Nav', label: 'Go to AI Models & Providers', run: () => setActiveSection('ai-models') },
          { id: 'nav-integrations', category: 'Nav', label: 'Go to Integrations Marketplace', run: () => setActiveSection('integrations') },
          { id: 'nav-templates', category: 'Nav', label: 'Go to Templates Library', run: () => setActiveSection('templates') },
          { id: 'nav-variables', category: 'Nav', label: 'Go to Variables & Credentials', run: () => setActiveSection('variables') },
          { id: 'nav-team', category: 'Nav', label: 'Go to Share & Team', run: () => setActiveSection('team') },
          ...workflows.slice(0, 12).map((wf) => ({
            id: `wf-${wf.id}`,
            category: 'Workflow',
            label: `Open workflow: ${wf.name}`,
            hint: `${wf.nodes.length} nodes`,
            run: () => {
              setActiveId(wf.id);
              setActiveSection('workflows');
            },
          })),
          { id: 'save', category: 'Editor', label: 'Save workflow', hint: 'Ctrl+S', run: () => void handleSave() },
          { id: 'run', category: 'Editor', label: 'Run workflow', run: () => void handleRun() },
          { id: 'new', category: 'Editor', label: 'New workflow', run: () => void handleNewWorkflow() },
          { id: 'dup', category: 'Editor', label: 'Duplicate workflow', run: () => void handleDuplicateWorkflow() },
          { id: 'del', category: 'Editor', label: 'Delete workflow', run: () => void handleDeleteWorkflow() },
          { id: 'import', category: 'Editor', label: 'Import workflow JSON', run: () => importInputRef.current?.click() },
          { id: 'export', category: 'Editor', label: 'Export workflow JSON', run: () => handleExportWorkflow() },
          { id: 'poster', category: 'Export', label: 'Export poster SVG', run: () => handleExportPoster() },
          { id: 'png', category: 'Export', label: 'Export poster PNG', run: () => handleExportPng() },
          { id: 'slides', category: 'View', label: 'Open Slides workspace', run: () => setShowSlidesModal(true) },
          { id: 'visualize', category: 'View', label: 'Open Visualize Studio', run: () => setShowVisualizeStudio(true) },
          { id: 'undo', category: 'Editor', label: 'Undo', hint: 'Ctrl+Z', run: () => handleUndo() },
          { id: 'redo', category: 'Editor', label: 'Redo', hint: 'Ctrl+Shift+Z', run: () => handleRedo() },
          { id: 'layout', category: 'Editor', label: 'Auto-layout nodes', run: () => handleAutoLayout() },
          { id: 'debug', category: 'Debug', label: 'Start debugger', run: () => void handleStartDebug() },
          { id: 'step', category: 'Debug', label: 'Step debugger', run: () => void handleStepDebug() },
          { id: 'continue', category: 'Debug', label: 'Continue debugger', run: () => void handleContinueDebug() },
          { id: 'stopdebug', category: 'Debug', label: 'Stop debugger', run: () => void handleStopDebug() },
          { id: 'generate', category: 'AI', label: 'Open Vigna Special AI', run: () => setShowGenerateModal(true) },
          { id: 'plugins', category: 'View', label: 'Open Plugins', run: () => setShowPluginsModal(true) },
          { id: 'env', category: 'View', label: 'Open Variables', run: () => setShowEnvModal(true) },
          { id: 'share', category: 'View', label: 'Open Share & Team', run: () => setShowShareModal(true) },
          { id: 'insights', category: 'View', label: 'Open Insights', run: () => setShowInsightsModal(true) },
          { id: 'activity', category: 'View', label: 'Open Activity', run: () => setShowActivityModal(true) },
          { id: 'settings', category: 'Editor', label: 'Workflow Settings', run: () => setShowSettingsModal(true) },
          { id: 'chat', category: 'AI', label: 'Toggle Chat Drawer', run: () => setShowChatDrawer((v) => !v) },
          { id: 'rightpanel', category: 'Editor', label: 'Toggle Right Panel', run: () => setShowRightPanel((v) => !v) },
          { id: 'toggleactive', category: 'Editor', label: 'Toggle Workflow Active', run: () => void handleToggleActive() },
          { id: 'copilot-modify', category: 'AI', label: 'AI Modify Workflow', run: () => setCopilotState({ mode: 'modify' }) },
          { id: 'copilot-validate', category: 'AI', label: 'AI Validate Workflow', run: () => setCopilotState({ mode: 'validate' }) },
          { id: 'copilot-tips', category: 'AI', label: 'AI Improvement Tips', run: () => setCopilotState({ mode: 'tips' }) },
          { id: 'theme', category: 'System', label: 'Cycle Theme Variant', run: () => {
            const idx = THEME_VARIANTS.findIndex((t) => t.id === themeVariant);
            const next = THEME_VARIANTS[(idx + 1) % THEME_VARIANTS.length];
            setThemeVariantState(next.id);
            setThemeVariant(next.id);
          } },
          { id: 'sound', category: 'System', label: 'Toggle Sound Cues', run: () => {
            const next = !soundMuted;
            setSoundMutedState(next);
            setSoundMuted(next);
          } },
          { id: 'motion', category: 'System', label: 'Toggle Reduced Motion', run: () => setReducedMotion((v) => !v) },
        ]}
      />
    </div>
  );
}

