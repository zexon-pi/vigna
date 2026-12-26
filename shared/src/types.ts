export type TriggerNodeType =
  | 'trigger:manual'
  | 'trigger:webhook'
  | 'trigger:cron'
  | 'trigger:chat'
  | 'trigger:rss'
  | 'trigger:email'
  | 'trigger:file'
  | 'trigger:database';

export type ActionNodeType =
  | 'action:http'
  | 'action:code'
  | 'action:condition'
  | 'action:delay'
  | 'action:loop'
  | 'action:merge'
  | 'action:filter'
  | 'action:switch'
  | 'action:subworkflow'
  | 'action:file'
  | 'action:webhook-response'
  | 'action:stop'
  | 'action:approval'
  | 'action:formatter'
  | 'action:set'
  | 'action:split-out'
  | 'action:aggregate'
  | 'action:vigna-ai'
  | 'ui:sticky-note';

export type PluginNodeType = `plugin:${string}`;

export type NodeKind = TriggerNodeType | ActionNodeType | PluginNodeType;

export interface ManualTriggerConfig {
  payloadJson?: string;
}

export interface WebhookTriggerConfig {
  slug: string;
  method?: 'ALL' | 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Name of an owner environment variable holding the HMAC signing secret. */
  secretEnv?: string;
}

export interface CronTriggerConfig {
  expression: string;
}

export interface RssTriggerConfig {
  feedUrl: string;
  maxItems?: number;
}

export interface EmailTriggerConfig {
  inboxAlias: string;
  subjectFilter?: string;
}

export interface FileTriggerConfig {
  /** Path (relative to the workflow's files directory) to read when triggered. */
  filename: string;
}

export interface DatabaseTriggerConfig {
  /** Path to a local SQLite database file. */
  databasePath: string;
  /** SQL SELECT query to run when triggered. */
  query: string;
}

export interface FormatterActionConfig {
  mode: 'text' | 'date' | 'number';
  operation: string;
  field: string;
  arg1?: string;
  arg2?: string;
  outputField?: string;
}

export interface SetActionConfig {
  fieldsJson: string;
  keepOnlySet?: boolean;
}

export interface SplitOutActionConfig {
  fieldToSplit: string;
}

export interface AggregateActionConfig {
  fieldToAggregate: string;
  outputField?: string;
}

export interface VignaAiActionConfig {
  operation: 'summarize' | 'extract' | 'classify' | 'draft' | 'translate';
  inputField: string;
  outputField: string;
  targetLanguage?: string;
}

export interface HttpActionConfig {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headersJson?: string;
  bodyJson?: string;
}

export interface CodeActionConfig {
  code: string;
}

export interface ConditionActionConfig {
  field: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'exists';
  value: string;
}

export interface DelayActionConfig {
  delayMs: number;
}

export interface LoopActionConfig {
  itemsField: string;
}

export interface MergeActionConfig {
  mode: 'append' | 'combine';
}

export interface FilterActionConfig {
  itemsField: string;
  mode?: 'condition' | 'semantic';
  topicField?: string;
  topic?: string;
  threshold?: number;
  field: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'exists';
  value: string;
}

export interface SwitchActionConfig {
  field: string;
  case1: string;
  case2: string;
}

export interface SubWorkflowActionConfig {
  workflowId: string;
}

export interface FileActionConfig {
  operation: 'read' | 'write';
  filename: string;
  content?: string;
}

export interface WebhookResponseActionConfig {
  statusCode: number;
  contentType: string;
  body: string;
}

export interface StickyNoteConfig {
  text: string;
  color: string;
}

export interface StopActionConfig {
  reason?: string;
  status?: 'success' | 'error';
}

export interface ApprovalActionConfig {
  message: string;
}

export interface EnvVariable {
  key: string;
  value: string;
  updatedAt: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  emailVerified?: boolean;
}

export interface Credential {
  id: string;
  userId?: string;
  workspaceId?: string;
  name: string;
  provider: string;
  data: Record<string, string>;
  createdAt: string;
  lastUsedAt?: string;
}

export type PluginFieldType = 'text' | 'password' | 'textarea' | 'select' | 'number';

export interface PluginField {
  key: string;
  label: string;
  type: PluginFieldType;
  placeholder?: string;
  defaultValue?: string | number;
  options?: string[];
  required?: boolean;
}

export interface PluginDefinition {
  id: string;
  name: string;
  description: string;
  accent: string;
  category: string;
  iconUrl?: string;
  builtIn: boolean;
  enabled: boolean;
  fields: PluginField[];
  /** Tenant that created a custom plugin. Absent on built-ins and legacy rows. */
  ownerId?: string;
  /** JavaScript handler body for custom plugins: receives (config, input, fetch) */
  handlerCode?: string;
  /** Declared capabilities, e.g. network:http, fs:read, env:read. Undeclared access is denied. */
  capabilities?: string[];
}

export type PluginNodeConfig = Record<string, string | number | boolean | undefined>;

export type NodeConfig =
  | ManualTriggerConfig
  | WebhookTriggerConfig
  | CronTriggerConfig
  | RssTriggerConfig
  | EmailTriggerConfig
  | FileTriggerConfig
  | DatabaseTriggerConfig
  | FormatterActionConfig
  | SetActionConfig
  | SplitOutActionConfig
  | AggregateActionConfig
  | VignaAiActionConfig
  | HttpActionConfig
  | CodeActionConfig
  | ConditionActionConfig
  | DelayActionConfig
  | LoopActionConfig
  | MergeActionConfig
  | FilterActionConfig
  | SwitchActionConfig
  | SubWorkflowActionConfig
  | FileActionConfig
  | WebhookResponseActionConfig
  | StickyNoteConfig
  | StopActionConfig
  | ApprovalActionConfig
  | PluginNodeConfig;

export type SchemaFieldType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'object'
  | 'array'
  | 'null'
  | 'unknown';

export interface SchemaField {
  path: string;
  name: string;
  type: SchemaFieldType;
  sample?: unknown;
  required?: boolean;
  children?: SchemaField[];
}

export interface FieldMappingRule {
  id: string;
  sourcePath: string;
  targetField: string;
  sourceType?: SchemaFieldType;
}

export interface WorkflowNodeData {
  label: string;
  kind: NodeKind;
  config: NodeConfig;
  credentialId?: string;
  retryCount?: number;
  pinnedOutput?: unknown;
  mappings?: FieldMappingRule[];
  [key: string]: unknown;
}

export interface WorkflowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: WorkflowNodeData;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  label?: string;
}

export type PlanTier = 'free' | 'pro' | 'team';
export type TeamRole = 'owner' | 'editor' | 'viewer';

export interface Workspace {
  id: string;
  name: string;
  plan: PlanTier;
  ownerId: string;
  createdAt: string;
  role?: TeamRole;
}

export interface WorkspaceMember {
  workspaceId: string;
  userId: string;
  email: string;
  name: string;
  role: TeamRole;
  joinedAt: string;
}

export interface UsageSummary {
  plan: PlanTier;
  executionsUsed: number;
  executionsLimit: number;
  workflowsUsed: number;
  workflowsLimit: number;
}

export interface WorkflowVersion {
  id: string;
  workflowId: string;
  version: number;
  name: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  createdBy?: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId?: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: string;
  createdAt: string;
}

export interface Workflow {
  id: string;
  userId?: string;
  workspaceId?: string;
  folder?: string;
  shareToken?: string;
  isPublic?: boolean;
  name: string;
  description?: string;
  active: boolean;
  errorWorkflowId?: string;
  /** Per-workflow opt-in for failure alerts. Channels use server-level config. */
  notifyOnFailure?: { email?: boolean; slack?: boolean };
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  createdAt: string;
  updatedAt: string;
}

export type ExecutionStatus =
  | 'running'
  | 'success'
  | 'error'
  | 'waiting_approval'
  | 'paused';

export interface PendingApproval {
  nodeId: string;
  nodeLabel: string;
  message: string;
  input: unknown;
}

export interface DebugCheckpoint {
  queue: Array<{ nodeId: string; input: unknown }>;
  visited: string[];
  mergeInputs: Record<string, unknown[]>;
}

export interface NodeExecutionResult {
  nodeId: string;
  nodeLabel: string;
  kind: NodeKind;
  status: 'pending' | 'running' | 'success' | 'error' | 'skipped' | 'waiting_approval';
  attempt?: number;
  retriesUsed?: number;
  iterationIndex?: number;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  input: unknown;
  mappedInput?: Record<string, unknown>;
  output?: unknown;
  error?: string;
  errorStack?: string;
  suggestedFix?: string;
  branch?: 'true' | 'false';
}

export interface Execution {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerType: TriggerNodeType;
  status: ExecutionStatus;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  nodeResults: NodeExecutionResult[];
  pendingApproval?: PendingApproval;
  checkpoint?: DebugCheckpoint;
  error?: string;
}
