import type { NodeConfig, NodeKind } from '@automate/shared';
import { Clock, Database, FileText, Mail, MessageSquare, Play, Rss, Webhook } from 'lucide-react';

export interface NodeTemplate {
  kind: NodeKind;
  category: 'trigger' | 'action' | 'ai';
  label: string;
  description: string;
  accent: string;
  icon?: React.ComponentType<any>;
  defaultConfig: () => NodeConfig;
}

const TriggerIcons: Record<string, React.ComponentType<any>> = {
  'trigger:manual': Play,
  'trigger:webhook': Webhook,
  'trigger:cron': Clock,
  'trigger:chat': MessageSquare,
  'trigger:rss': Rss,
  'trigger:email': Mail,
  'trigger:file': FileText,
  'trigger:database': Database,
};

export const NODE_TEMPLATES: NodeTemplate[] = [
  {
    kind: 'trigger:manual',
    category: 'trigger',
    label: 'Manual Trigger',
    description: 'Run workflow on demand with optional JSON',
    accent: '#f97316',
    icon: TriggerIcons['trigger:manual'],
    defaultConfig: () => ({
      payloadJson: '{\n  "hello": "world"\n}',
    }),
  },
  {
    kind: 'trigger:webhook',
    category: 'trigger',
    label: 'Webhook',
    description: 'Start workflow from an HTTP request',
    accent: '#10b981',
    icon: TriggerIcons['trigger:webhook'],
    defaultConfig: () => ({
      slug: `hook-${Math.random().toString(36).slice(2, 6)}`,
      method: 'POST',
    }),
  },
  {
    kind: 'trigger:cron',
    category: 'trigger',
    label: 'Cron Schedule',
    description: 'Run automatically on a cron schedule',
    accent: '#8b5cf6',
    icon: TriggerIcons['trigger:cron'],
    defaultConfig: () => ({
      expression: '*/5 * * * *',
    }),
  },
  {
    kind: 'trigger:chat',
    category: 'trigger',
    label: 'Chat Trigger',
    description: 'Start workflow when a chat message is received',
    accent: '#a855f7',
    icon: TriggerIcons['trigger:chat'],
    defaultConfig: () => ({}),
  },
  {
    kind: 'trigger:rss',
    category: 'trigger',
    label: 'RSS Feed Trigger',
    description: 'Fetch and parse any RSS or Atom feed',
    accent: '#f59e0b',
    icon: TriggerIcons['trigger:rss'],
    defaultConfig: () => ({
      feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw',
      maxItems: 5,
    }),
  },
  {
    kind: 'trigger:email',
    category: 'trigger',
    label: 'Email Trigger',
    description: 'Trigger workflow on incoming email payload',
    accent: '#06b6d4',
    icon: TriggerIcons['trigger:email'],
    defaultConfig: () => ({
      inboxAlias: `inbox-${Math.random().toString(36).slice(2, 6)}`,
      subjectFilter: '',
    }),
  },
  {
    kind: 'trigger:file',
    category: 'trigger',
    label: 'File Trigger',
    description: 'Read a file and start the workflow with its contents',
    accent: '#64748b',
    icon: TriggerIcons['trigger:file'],
    defaultConfig: () => ({
      filename: 'input.json',
    }),
  },
  {
    kind: 'trigger:database',
    category: 'trigger',
    label: 'Database Trigger',
    description: 'Run a SQL query and start the workflow with the rows',
    accent: '#0ea5e9',
    icon: TriggerIcons['trigger:database'],
    defaultConfig: () => ({
      databasePath: 'data.db',
      query: 'SELECT * FROM items LIMIT 10',
    }),
  },
  {
    kind: 'action:formatter',
    category: 'action',
    label: 'Formatter',
    description: 'Format text, dates, or numbers without code',
    accent: '#14b8a6',
    defaultConfig: () => ({
      mode: 'text',
      operation: 'uppercase',
      field: 'title',
      outputField: 'formatted',
    }),
  },
  {
    kind: 'action:set',
    category: 'action',
    label: 'Edit Fields (Set)',
    description: 'Set or rename JSON fields without writing code',
    accent: '#0ea5e9',
    defaultConfig: () => ({
      fieldsJson: '{\n  "status": "processed",\n  "title": "{{title}}"\n}',
      keepOnlySet: false,
    }),
  },
  {
    kind: 'action:split-out',
    category: 'action',
    label: 'Split Out',
    description: 'Split an array field into individual items',
    accent: '#6366f1',
    defaultConfig: () => ({
      fieldToSplit: 'items',
    }),
  },
  {
    kind: 'action:aggregate',
    category: 'action',
    label: 'Aggregate',
    description: 'Combine items or fields into a single list',
    accent: '#8b5cf6',
    defaultConfig: () => ({
      fieldToAggregate: '',
      outputField: 'items',
    }),
  },
  {
    kind: 'action:vigna-ai',
    category: 'ai',
    label: 'VIGNA AI',
    description: 'Built-in AI: summarize, extract, classify, draft, or translate',
    accent: '#8b5cf6',
    defaultConfig: () => ({
      operation: 'summarize',
      inputField: '',
      outputField: 'vignaAiOutput',
    }),
  },
  {
    kind: 'action:http',
    category: 'action',
    label: 'HTTP Request',
    description: 'Call any REST API with {{template}} vars',
    accent: '#3b82f6',
    defaultConfig: () => ({
      method: 'GET',
      url: 'https://jsonplaceholder.typicode.com/todos/1',
      headersJson: '{}',
      bodyJson: '',
    }),
  },
  {
    kind: 'action:code',
    category: 'action',
    label: 'JS Code',
    description: 'Transform input data with JavaScript',
    accent: '#eab308',
    defaultConfig: () => ({
      code: 'return {\n  ...input,\n  processed: true\n};',
    }),
  },
  {
    kind: 'action:condition',
    category: 'action',
    label: 'Condition (If)',
    description: 'Route to true or false branch',
    accent: '#ec4899',
    defaultConfig: () => ({
      field: 'status',
      operator: 'equals',
      value: '200',
    }),
  },
  {
    kind: 'action:delay',
    category: 'action',
    label: 'Delay',
    description: 'Pause execution for N milliseconds',
    accent: '#06b6d4',
    defaultConfig: () => ({
      delayMs: 500,
    }),
  },
  {
    kind: 'action:loop',
    category: 'action',
    label: 'Loop Over Items',
    description: 'Split an array field into items for processing',
    accent: '#14b8a6',
    defaultConfig: () => ({
      itemsField: 'items',
    }),
  },
  {
    kind: 'action:merge',
    category: 'action',
    label: 'Merge',
    description: 'Combine data from multiple inputs',
    accent: '#6366f1',
    defaultConfig: () => ({
      mode: 'append',
    }),
  },
  {
    kind: 'action:filter',
    category: 'action',
    label: 'Filter Items',
    description: 'Keep only items in an array that match a rule',
    accent: '#0ea5e9',
    defaultConfig: () => ({
      itemsField: 'items',
      mode: 'condition',
      field: 'status',
      operator: 'equals',
      value: 'active',
    }),
  },
  {
    kind: 'action:switch',
    category: 'action',
    label: 'Switch (Router)',
    description: 'Route flow to Case 1, Case 2, or Default',
    accent: '#f59e0b',
    defaultConfig: () => ({
      field: 'type',
      case1: 'order',
      case2: 'refund',
    }),
  },
  {
    kind: 'action:subworkflow',
    category: 'action',
    label: 'Execute Workflow',
    description: 'Call another saved workflow as a step',
    accent: '#a855f7',
    defaultConfig: () => ({
      workflowId: '',
    }),
  },
  {
    kind: 'action:file',
    category: 'action',
    label: 'Read / Write File',
    description: 'Read or write JSON/text files in server data/files',
    accent: '#64748b',
    defaultConfig: () => ({
      operation: 'write',
      filename: 'output.json',
      content: '{{reply}}',
    }),
  },
  {
    kind: 'action:webhook-response',
    category: 'action',
    label: 'Respond to Webhook',
    description: 'Return a custom HTTP status & JSON/HTML body to the caller',
    accent: '#10b981',
    defaultConfig: () => ({
      statusCode: 200,
      contentType: 'application/json',
      body: '{\n  "ok": true,\n  "result": "{{reply}}"\n}',
    }),
  },
  {
    kind: 'ui:sticky-note',
    category: 'action',
    label: 'Sticky Note',
    description: 'Add a colored note on the canvas to document your flow',
    accent: '#eab308',
    defaultConfig: () => ({
      text: 'Add notes here for your team...',
      color: '#fef08a',
    }),
  },
  {
    kind: 'action:stop',
    category: 'action',
    label: 'Stop Workflow',
    description: 'Halt this branch cleanly or stop with an error',
    accent: '#ef4444',
    defaultConfig: () => ({
      status: 'success',
      reason: 'Completed early',
    }),
  },
  {
    kind: 'action:approval',
    category: 'action',
    label: 'Human Approval',
    description: 'Pause execution until a human approves or rejects',
    accent: '#f59e0b',
    defaultConfig: () => ({
      message: 'Please review and approve to continue',
    }),
  },
];

export function getTemplate(kind: NodeKind): NodeTemplate {
  return NODE_TEMPLATES.find((t) => t.kind === kind) ?? NODE_TEMPLATES[0];
}
