import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Clock,
  Code2,
  FileText,
  Filter,
  GitBranch,
  GitFork,
  GitMerge,
  Database,
  Globe,
  Hourglass,
  Layers,
  Mail,
  MessageSquare,
  Pin,
  Play,
  Puzzle,
  Reply,
  Repeat,
  Rss,
  Sparkles,
  Square,
  StickyNote,
  UserCheck,
  Webhook,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import type {
  ApprovalActionConfig,
  ConditionActionConfig,
  CronTriggerConfig,
  DelayActionConfig,
  FileActionConfig,
  FilterActionConfig,
  HttpActionConfig,
  LoopActionConfig,
  NodeKind,
  StickyNoteConfig,
  StopActionConfig,
  SwitchActionConfig,
  VignaAiActionConfig,
  WebhookResponseActionConfig,
  WebhookTriggerConfig,
  WorkflowNodeData,
} from '@automate/shared';
import { getTemplate } from '../nodeTemplates';
import { PluginIcon } from './PluginIcon';

export interface CanvasNodeData extends WorkflowNodeData {
  lastStatus?: 'running' | 'success' | 'error' | 'skipped';
  lastDurationMs?: number;
  pluginAccent?: string;
  pluginIconUrl?: string;
  isConnectingSource?: boolean;
  isDragging?: boolean;
  onQuickAdd?: (sourceNodeId: string, sourceHandle?: string) => void;
}

function NodeIcon({ kind }: { kind: NodeKind }) {
  if (kind.startsWith('plugin:')) {
    return <Puzzle size={15} />;
  }
  switch (kind) {
    case 'trigger:manual':
      return <Play size={15} />;
    case 'trigger:webhook':
      return <Webhook size={15} />;
    case 'trigger:cron':
      return <Clock size={15} />;
    case 'trigger:chat':
      return <MessageSquare size={15} />;
    case 'trigger:rss':
      return <Rss size={15} />;
    case 'trigger:email':
      return <Mail size={15} />;
    case 'trigger:file':
      return <FileText size={15} />;
    case 'trigger:database':
      return <Database size={15} />;
    case 'action:http':
      return <Globe size={15} />;
    case 'action:code':
      return <Code2 size={15} />;
    case 'action:condition':
      return <GitBranch size={15} />;
    case 'action:delay':
      return <Hourglass size={15} />;
    case 'action:loop':
      return <Repeat size={15} />;
    case 'action:vigna-ai':
      return <Sparkles size={15} />;
    case 'action:merge':
      return <GitMerge size={15} />;
    case 'action:filter':
      return <Filter size={15} />;
    case 'action:switch':
      return <GitFork size={15} />;
    case 'action:subworkflow':
      return <Layers size={15} />;
    case 'action:file':
      return <FileText size={15} />;
    case 'action:webhook-response':
      return <Reply size={15} />;
    case 'ui:sticky-note':
      return <StickyNote size={15} />;
    case 'action:stop':
      return <Square size={15} />;
    case 'action:approval':
      return <UserCheck size={15} />;
  }
}

function getSubtitle(data: CanvasNodeData): string {
  switch (data.kind) {
    case 'trigger:manual':
      return 'Click Run to start';
    case 'trigger:webhook': {
      const cfg = data.config as WebhookTriggerConfig;
      return `${cfg.method || 'ALL'} /webhook/${cfg.slug}`;
    }
    case 'trigger:cron': {
      const cfg = data.config as CronTriggerConfig;
      return `Cron: ${cfg.expression}`;
    }
    case 'trigger:chat':
      return 'When chat message received';
    case 'trigger:rss': {
      const cfg = data.config as { feedUrl?: string; maxItems?: number };
      return `RSS: ${cfg.feedUrl || 'feed'}`;
    }
    case 'trigger:email': {
      const cfg = data.config as { inboxAlias?: string };
      return `Email: ${cfg.inboxAlias || 'inbox'}`;
    }
    case 'trigger:file': {
      const cfg = data.config as { filename?: string };
      return `File: ${cfg.filename || 'input'}`;
    }
    case 'trigger:database': {
      const cfg = data.config as { query?: string };
      return `DB: ${(cfg.query || 'query').slice(0, 40)}`;
    }
    case 'action:http': {
      const cfg = data.config as HttpActionConfig;
      return `${cfg.method} ${cfg.url}`;
    }
    case 'action:code':
      return 'JavaScript transform';
    case 'action:condition': {
      const cfg = data.config as ConditionActionConfig;
      return `${cfg.field} ${cfg.operator} ${cfg.value}`;
    }
    case 'action:delay': {
      const cfg = data.config as DelayActionConfig;
      return `Wait ${cfg.delayMs}ms`;
    }
    case 'action:loop': {
      const cfg = data.config as LoopActionConfig;
      return `Loop over ${cfg.itemsField || 'items'}`;
    }
    case 'action:vigna-ai': {
      const cfg = data.config as VignaAiActionConfig;
      return `VIGNA AI: ${cfg.operation}`;
    }
    case 'action:merge':
      return 'Merge inputs';
    case 'action:filter': {
      const cfg = data.config as FilterActionConfig;
      if (cfg.mode === 'semantic') {
        return `AI relevance filter (${cfg.topicField || cfg.topic || 'query'}, score ${cfg.threshold ?? 75}+)`;
      }
      return `Filter ${cfg.itemsField || 'items'} (${cfg.field})`;
    }
    case 'action:switch': {
      const cfg = data.config as SwitchActionConfig;
      return `Switch on ${cfg.field || 'field'}`;
    }
    case 'action:subworkflow':
      return 'Run sub-workflow';
    case 'action:file': {
      const cfg = data.config as FileActionConfig;
      return `${cfg.operation === 'read' ? 'Read' : 'Write'} ${cfg.filename || 'file'}`;
    }
    case 'action:webhook-response': {
      const cfg = data.config as WebhookResponseActionConfig;
      return `HTTP ${cfg.statusCode || 200}`;
    }
    case 'ui:sticky-note':
      return 'Canvas note';
    case 'action:stop': {
      const cfg = data.config as StopActionConfig;
      return cfg.reason || 'Stop workflow';
    }
    case 'action:approval': {
      const cfg = data.config as ApprovalActionConfig;
      return cfg.message || 'Wait for human approval';
    }
    default:
      return data.kind.startsWith('plugin:')
        ? `Plugin: ${data.kind.slice('plugin:'.length)}`
        : String(data.kind);
  }
}

export function WorkflowNodeCard({ id, data, selected }: NodeProps) {
  const nodeData = data as CanvasNodeData;
  const tpl = getTemplate(nodeData.kind);
  const accent = nodeData.pluginAccent || tpl.accent;
  const isTrigger = nodeData.kind.startsWith('trigger:');
  const isPlugin = nodeData.kind.startsWith('plugin:');
  const isCondition = nodeData.kind === 'action:condition';
  const isSwitch = nodeData.kind === 'action:switch';
  const isAiAgent = nodeData.kind === 'plugin:ai-agent';
  const isSticky = nodeData.kind === 'ui:sticky-note';

  if (isSticky) {
    const stickyCfg = nodeData.config as StickyNoteConfig;
    return (
      <div
        className={`wf-sticky ${selected ? 'wf-node--selected' : ''}`}
        style={{ backgroundColor: stickyCfg.color || '#fef08a' }}
      >
        <div className="wf-sticky__title">{nodeData.label}</div>
        <div className="wf-sticky__text">{stickyCfg.text}</div>
      </div>
    );
  }

  return (
    <div
      className={`wf-node ${isAiAgent ? 'wf-node--agent' : ''} ${nodeData.lastStatus === 'running' ? 'wf-node--running' : ''} ${nodeData.lastStatus === 'success' ? 'wf-node--success' : ''} ${nodeData.lastStatus === 'error' ? 'wf-node--error' : ''} ${selected ? 'wf-node--selected' : ''} ${nodeData.isConnectingSource ? 'wf-node--connecting-source' : ''} ${nodeData.isDragging ? 'wf-node--dragging' : ''}`}
      style={{ '--node-accent': accent } as React.CSSProperties}
    >
      {!isTrigger && (
        <Handle type="target" position={Position.Left} className="wf-handle" />
      )}

      <div className="wf-node__header">
        {isPlugin ? (
          <PluginIcon
            name={nodeData.label}
            accent={accent}
            iconUrl={nodeData.pluginIconUrl}
            size={22}
          />
        ) : (
          <span className="wf-node__icon" style={{ backgroundColor: accent }}>
            <NodeIcon kind={nodeData.kind} />
          </span>
        )}
        <span className="wf-node__badge">
          {isTrigger ? 'Trigger' : isPlugin ? 'Plugin' : 'Action'}
        </span>
        {nodeData.pinnedOutput !== undefined && (
          <Pin size={12} style={{ color: '#f97316' }} />
        )}
        {typeof nodeData.lastDurationMs === 'number' && (
          <span
            className={`wf-latency-pill ${
              nodeData.lastStatus === 'error'
                ? 'is-err'
                : nodeData.lastDurationMs > 500
                  ? 'is-slow'
                  : 'is-ok'
            }`}
            title={`Last execution duration: ${nodeData.lastDurationMs}ms`}
          >
            {nodeData.lastDurationMs}ms
          </span>
        )}
        {nodeData.lastStatus === 'success' && (
          <CheckCircle2 size={14} className="wf-status--ok" />
        )}
        {nodeData.lastStatus === 'error' && (
          <XCircle size={14} className="wf-status--err" />
        )}
      </div>

      <div className="wf-node__title">{nodeData.label}</div>
      <div className="wf-node__subtitle" title={getSubtitle(nodeData)}>
        {getSubtitle(nodeData)}
      </div>

      {isCondition ? (
        <>
          <Handle
            type="source"
            id="true"
            position={Position.Right}
            style={{ top: '34%' }}
            className="wf-handle wf-handle--true"
          />
          <span className="wf-branch-label wf-branch-label--true">true</span>
          {nodeData.onQuickAdd && (
            <button
              type="button"
              className="wf-quick-add wf-quick-add--true"
              title="Add step to true branch"
              onClick={(e) => {
                e.stopPropagation();
                nodeData.onQuickAdd?.(id, 'true');
              }}
            >
              +
            </button>
          )}
          <Handle
            type="source"
            id="false"
            position={Position.Right}
            style={{ top: '72%' }}
            className="wf-handle wf-handle--false"
          />
          <span className="wf-branch-label wf-branch-label--false">false</span>
          {nodeData.onQuickAdd && (
            <button
              type="button"
              className="wf-quick-add wf-quick-add--false"
              title="Add step to false branch"
              onClick={(e) => {
                e.stopPropagation();
                nodeData.onQuickAdd?.(id, 'false');
              }}
            >
              +
            </button>
          )}
        </>
      ) : isSwitch ? (
        <>
          <Handle
            type="source"
            id="case1"
            position={Position.Right}
            style={{ top: '25%' }}
            className="wf-handle"
          />
          <Handle
            type="source"
            id="case2"
            position={Position.Right}
            style={{ top: '52%' }}
            className="wf-handle"
          />
          <Handle
            type="source"
            id="default"
            position={Position.Right}
            style={{ top: '79%' }}
            className="wf-handle"
          />
        </>
      ) : (
        <>
          <Handle type="source" position={Position.Right} className="wf-handle" />
          {nodeData.onQuickAdd && (
            <button
              type="button"
              className="wf-quick-add"
              title="Add next step"
              onClick={(e) => {
                e.stopPropagation();
                nodeData.onQuickAdd?.(id);
              }}
            >
              +
            </button>
          )}
        </>
      )}
      {isAiAgent && (
        <div className="agent-subhandles">
          <div className="agent-subhandle" style={{ left: '20%' }}>
            <Handle
              type="target"
              id="model"
              position={Position.Bottom}
              className="wf-handle wf-handle--sub"
            />
            <span className="agent-subhandle__label">Chat Model*</span>
          </div>
          <div className="agent-subhandle" style={{ left: '54%' }}>
            <Handle
              type="target"
              id="memory"
              position={Position.Bottom}
              className="wf-handle wf-handle--sub"
            />
            <span className="agent-subhandle__label">Memory</span>
          </div>
          <div className="agent-subhandle" style={{ left: '82%' }}>
            <Handle
              type="target"
              id="tool"
              position={Position.Bottom}
              className="wf-handle wf-handle--sub"
            />
            <span className="agent-subhandle__label">Tool</span>
          </div>
        </div>
      )}
    </div>
  );
}
