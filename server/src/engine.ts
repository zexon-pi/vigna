import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  applyMappings,
  type AggregateActionConfig,
  type ApprovalActionConfig,
  type CodeActionConfig,
  ConditionActionConfig,
  DelayActionConfig,
  type EmailTriggerConfig,
  Execution,
  FileActionConfig,
  FilterActionConfig,
  type FormatterActionConfig,
  HttpActionConfig,
  LoopActionConfig,
  ManualTriggerConfig,
  MergeActionConfig,
  NodeExecutionResult,
  PluginNodeConfig,
  type RssTriggerConfig,
  type SetActionConfig,
  type SplitOutActionConfig,
  StopActionConfig,
  SubWorkflowActionConfig,
  SwitchActionConfig,
  TriggerNodeType,
  VignaAiActionConfig,
  WebhookResponseActionConfig,
  Workflow,
  WorkflowNode,
} from '@automate/shared';
import { validateNodeConfig } from './validation.js';
import { runInIsolatedProcess } from './sandbox.js';
import { redactSecretsDeep } from './crypto.js';
import { safeFetch } from './urlGuard.js';

function getSuggestedFix(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('api key') || lower.includes('token') || lower.includes('required')) {
    return 'Check Parameters or select a Saved Credential for this node.';
  }
  if (lower.includes('json')) {
    return 'Verify JSON syntax in your payload, headers, or body fields.';
  }
  if (lower.includes('timed out')) {
    return 'Optimize your script or remove infinite loops (timeout limit exceeded).';
  }
  if (lower.includes('fetch') || lower.includes('network') || lower.includes('enotfound')) {
    return 'Verify the target URL is reachable and properly formatted.';
  }
  return 'Inspect the Input JSON and node Parameters, then use Retry Node.';
}
import type { PluginRegistry } from './plugins/registry.js';
import type { CredentialsStore } from './credentials.js';
import type { MemoryStore } from './memory.js';
import type { Storage } from './storage.js';
import type { EnvStore } from './env.js';

export interface ExecutionServices {
  pluginRegistry?: PluginRegistry;
  credentialsStore?: CredentialsStore;
  memoryStore?: MemoryStore;
  storage?: Storage;
  envStore?: EnvStore;
  /** Environment variables of the workflow owner, resolved before execution. */
  envVars?: Record<string, string>;
  /** Owner used for credential and plugin scoping. */
  ownerId?: string;
  /** Workspace whose shared credentials may be resolved. */
  workspaceId?: string;
  dataDir?: string;
  onNodeProgress?: (nodeId: string, status: 'running' | 'success' | 'error') => void;
}

function resolveEnvVars(services?: ExecutionServices): Record<string, string> | undefined {
  return services?.envVars ?? services?.envStore?.getMap();
}

/**
 * Credential data for a node, or undefined when the run may not use it.
 *
 * Never resolve another tenant's credential, even by a guessed id. Ownerless
 * credentials are instance-wide by design; workspace credentials are usable by
 * every run of a workflow in that workspace.
 */
async function resolveScopedCredential(
  credentialId: string | undefined,
  services?: ExecutionServices
): Promise<Record<string, string> | undefined> {
  if (!credentialId || !services?.credentialsStore) return undefined;
  const cred = await services.credentialsStore.get(credentialId);
  if (!cred) return undefined;
  const ownedByRun = !cred.userId || cred.userId === services.ownerId;
  const inWorkspace = Boolean(
    cred.workspaceId && services.workspaceId && cred.workspaceId === services.workspaceId
  );
  return ownedByRun || inWorkspace ? cred.data : undefined;
}

export function getByPath(obj: unknown, dotPath: string): unknown {
  if (!dotPath) return obj;
  return dotPath.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

export function interpolateTemplate(
  template: string,
  data: unknown,
  envVars?: Record<string, string>
): string {
  return template.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_match, expr: string) => {
    const key = expr.trim();
    if (key.startsWith('env.') && envVars) {
      return envVars[key.slice(4)] ?? '';
    }
    const val = getByPath(data, key);
    if (val === undefined || val === null) return '';
    return typeof val === 'object' ? JSON.stringify(val) : String(val);
  });
}

function evaluateCondition(input: unknown, config: ConditionActionConfig): boolean {
  const actual = getByPath(input, config.field);
  const expected = config.value;

  switch (config.operator) {
    case 'equals':
      return String(actual) === expected;
    case 'not_equals':
      return String(actual) !== expected;
    case 'contains':
      return typeof actual === 'string'
        ? actual.includes(expected)
        : Array.isArray(actual)
          ? actual.includes(expected)
          : false;
    case 'gt':
      return Number(actual) > Number(expected);
    case 'lt':
      return Number(actual) < Number(expected);
    case 'exists':
      return actual !== undefined && actual !== null && actual !== '';
    default:
      return false;
  }
}

async function runSingleNode(
  node: WorkflowNode,
  input: unknown,
  services?: ExecutionServices
): Promise<{ output: unknown; branch?: string; stop?: boolean }> {
  if (node.data.pinnedOutput !== undefined) {
    return { output: structuredClone(node.data.pinnedOutput) };
  }

  const { kind, credentialId } = node.data;
  const configObj = { ...((node.data.config ?? {}) as Record<string, unknown>) };
  let effectiveInput = input;

  if (node.data.mappings && node.data.mappings.length > 0) {
    const mapped = applyMappings(input, node.data.mappings);
    const baseObj =
      input && typeof input === 'object' && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : {};
    effectiveInput = { ...baseObj, ...mapped };
    for (const [k, v] of Object.entries(mapped)) {
      if (configObj[k] === undefined || configObj[k] === '') {
        configObj[k] = v;
      }
    }
  }

  const scopedCredential = await resolveScopedCredential(credentialId, services);
  if (scopedCredential) {
    Object.assign(configObj, scopedCredential);
  }

  // Validate against the effective config so vault-resolved credentials
  // satisfy required fields just like inline values did.
  const validationErrors = validateNodeConfig({
    ...node,
    data: { ...node.data, config: configObj as unknown as typeof node.data.config },
  });
  if (validationErrors.length > 0) {
    throw new Error(validationErrors.join('; '));
  }

  const config = configObj as unknown as typeof node.data.config;

  if (kind.startsWith('plugin:')) {
    if (!services?.pluginRegistry) {
      throw new Error('Plugin registry is not configured');
    }
    const pluginId = kind.slice('plugin:'.length);
    const envVars = resolveEnvVars(services);
    const output = await services.pluginRegistry.executePlugin(
      pluginId,
      config as PluginNodeConfig,
      effectiveInput,
      (tpl, d) => interpolateTemplate(tpl, d, envVars),
      services.memoryStore,
      async (toolNode, toolInput) => {
        const res = await runSingleNode(toolNode as WorkflowNode, toolInput, services);
        return res.output;
      },
      services.ownerId
    );
    return { output };
  }

  input = effectiveInput;

  switch (kind) {
    case 'trigger:manual': {
      if (input !== undefined) return { output: input };
      const manualCfg = config as ManualTriggerConfig;
      if (manualCfg.payloadJson?.trim()) {
        return { output: JSON.parse(manualCfg.payloadJson) };
      }
      return { output: { triggeredAt: new Date().toISOString() } };
    }

    case 'trigger:webhook':
    case 'trigger:cron':
    case 'trigger:chat': {
      return { output: input ?? { triggeredAt: new Date().toISOString() } };
    }

    case 'trigger:email': {
      const emailCfg = config as EmailTriggerConfig;
      const payload =
        input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
      return {
        output: {
          inboxAlias: emailCfg.inboxAlias || 'inbox',
          from: payload.from ?? 'sender@example.com',
          subject: payload.subject ?? '(No Subject)',
          text: payload.text ?? payload.body ?? '',
          receivedAt: payload.receivedAt ?? new Date().toISOString(),
        },
      };
    }

    case 'trigger:rss': {
      const rssCfg = config as RssTriggerConfig;
      const feedUrl = String(rssCfg.feedUrl || '').trim();
      if (!feedUrl) {
        return { output: input ?? { items: [], count: 0 } };
      }
      const maxItems = Math.max(1, Math.min(25, Number(rssCfg.maxItems || 5)));
      const res = await fetch(feedUrl);
      if (!res.ok) {
        throw new Error(`RSS feed fetch failed (${res.status})`);
      }
      const xml = await res.text();
      const blocks = [
        ...xml.matchAll(/<item>([\s\S]*?)<\/item>/g),
        ...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g),
      ].slice(0, maxItems);
      const items = blocks.map((m) => {
        const b = m[1];
        const title = b.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() ?? '';
        const link =
          b.match(/<link[^>]*href=["']([^"']+)["']/)?.[1] ??
          b.match(/<link>([\s\S]*?)<\/link>/)?.[1]?.trim() ??
          '';
        const published =
          b.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim() ??
          b.match(/<published>([\s\S]*?)<\/published>/)?.[1]?.trim() ??
          '';
        return { title, link, published };
      });
      return {
        output: {
          feedUrl,
          count: items.length,
          items,
          latest: items[0] ?? null,
          body: items.map((i) => `${i.title} (${i.link})`).join('\n'),
        },
      };
    }

    case 'action:http': {
      const httpCfg = config as HttpActionConfig;
      const envVars = resolveEnvVars(services);
      const url = interpolateTemplate(httpCfg.url, input, envVars);
      const headers: Record<string, string> = httpCfg.headersJson?.trim()
        ? JSON.parse(interpolateTemplate(httpCfg.headersJson, input, envVars))
        : {};

      const init: RequestInit = {
        method: httpCfg.method,
        headers,
      };

      if (!['GET', 'HEAD'].includes(httpCfg.method) && httpCfg.bodyJson?.trim()) {
        init.body = interpolateTemplate(httpCfg.bodyJson, input, envVars);
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
      }

      // User-supplied URLs may not reach loopback, private or metadata hosts.
      const res = await safeFetch(url, init);
      const text = await res.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // Keep raw text when response is not JSON
      }

      return {
        output: {
          status: res.status,
          ok: res.ok,
          data: parsed,
        },
      };
    }

    case 'action:code': {
      const codeCfg = config as CodeActionConfig;
      const output = await runInIsolatedProcess(
        codeCfg.code,
        { input: input ?? {} },
        2500
      );
      return { output };
    }

    case 'action:condition': {
      const condCfg = config as ConditionActionConfig;
      const passed = evaluateCondition(input, condCfg);
      return {
        output: input,
        branch: passed ? 'true' : 'false',
      };
    }

    case 'action:delay': {
      const delayCfg = config as DelayActionConfig;
      const ms = Math.max(0, Math.min(Number(delayCfg.delayMs) || 0, 30000));
      await new Promise((resolve) => setTimeout(resolve, ms));
      return { output: input };
    }

    case 'action:formatter': {
      const fmt = config as FormatterActionConfig;
      const rawVal = fmt.field ? getByPath(input, fmt.field) : input;
      const strVal = rawVal !== undefined && rawVal !== null ? String(rawVal) : '';
      let formatted: unknown = strVal;

      if (fmt.mode === 'text') {
        if (fmt.operation === 'uppercase') formatted = strVal.toUpperCase();
        else if (fmt.operation === 'lowercase') formatted = strVal.toLowerCase();
        else if (fmt.operation === 'trim') formatted = strVal.trim();
        else if (fmt.operation === 'replace') {
          formatted = strVal.split(fmt.arg1 ?? '').join(fmt.arg2 ?? '');
        } else if (fmt.operation === 'split') {
          formatted = strVal.split(fmt.arg1 || ',').map((s) => s.trim());
        }
      } else if (fmt.mode === 'date') {
        const d = strVal ? new Date(strVal) : new Date();
        if (Number.isNaN(d.getTime())) throw new Error(`Invalid date value: ${strVal}`);
        if (fmt.operation === 'date_only') formatted = d.toISOString().slice(0, 10);
        else if (fmt.operation === 'timestamp') formatted = d.getTime();
        else formatted = d.toISOString();
      } else if (fmt.mode === 'number') {
        const num = Number(strVal);
        const arg = Number(fmt.arg1 || 0);
        if (Number.isNaN(num)) throw new Error(`Invalid number value: ${strVal}`);
        if (fmt.operation === 'round') formatted = Math.round(num);
        else if (fmt.operation === 'add') formatted = num + arg;
        else if (fmt.operation === 'multiply') formatted = num * arg;
        else formatted = num;
      }

      const baseObj =
        input && typeof input === 'object' && !Array.isArray(input)
          ? { ...(input as Record<string, unknown>) }
          : { value: input };
      const outKey = fmt.outputField?.trim() || 'formatted';
      return { output: { ...baseObj, [outKey]: formatted } };
    }

    case 'action:set': {
      const setCfg = config as SetActionConfig;
      const envVars = resolveEnvVars(services);
      const rawJson = interpolateTemplate(setCfg.fieldsJson || '{}', input, envVars);
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const baseObj =
        !setCfg.keepOnlySet && input && typeof input === 'object' && !Array.isArray(input)
          ? (input as Record<string, unknown>)
          : {};
      return { output: { ...baseObj, ...parsed } };
    }

    case 'action:split-out': {
      const splitCfg = config as SplitOutActionConfig;
      const raw = splitCfg.fieldToSplit ? getByPath(input, splitCfg.fieldToSplit) : input;
      const items = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
      return { output: { items, count: items.length, first: items[0] ?? null } };
    }

    case 'action:aggregate': {
      const aggCfg = config as AggregateActionConfig;
      const source = Array.isArray(input)
        ? input
        : Array.isArray((input as Record<string, unknown> | undefined)?.items)
          ? ((input as Record<string, unknown>).items as unknown[])
          : input !== undefined
            ? [input]
            : [];
      const collected = aggCfg.fieldToAggregate
        ? source.map((item) => getByPath(item, aggCfg.fieldToAggregate))
        : source;
      const outKey = aggCfg.outputField?.trim() || 'items';
      return { output: { [outKey]: collected, count: collected.length } };
    }

    case 'action:vigna-ai': {
      const aiCfg = config as VignaAiActionConfig;
      const aiInput = aiCfg.inputField ? getByPath(input, aiCfg.inputField) : input;
      const text = aiInput !== undefined && aiInput !== null ? String(aiInput) : '';
      const outKey = aiCfg.outputField?.trim() || 'vignaAiOutput';

      let result: unknown;
      switch (aiCfg.operation) {
        case 'summarize': {
          const sentences = text
            .split(/[.!?]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          result = sentences.slice(0, 3).join('. ') + (sentences.length > 3 ? '...' : '');
          break;
        }
        case 'extract': {
          const emails = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
          const phones = text.match(/\+?\d[\d\s()-]{7,}\d/g) ?? [];
          const urls = text.match(/https?:\/\/[^\s]+/g) ?? [];
          result = { emails, phones, urls };
          break;
        }
        case 'classify': {
          const lower = text.toLowerCase();
          let category = 'general';
          if (/urgent|asap|immediately|critical/.test(lower)) category = 'urgent';
          else if (/billing|invoice|payment|charge/.test(lower)) category = 'billing';
          else if (/support|help|issue|bug|error/.test(lower)) category = 'support';
          else if (/sales|price|quote|buy/.test(lower)) category = 'sales';
          result = { category, confidence: 'medium' };
          break;
        }
        case 'draft': {
          result = `Subject: Re: Your Request\n\nHello,\n\nThank you for reaching out. Here is a draft response based on your input:\n\n${text.slice(0, 300)}\n\nBest regards,\nVIGNA AI`;
          break;
        }
        case 'translate': {
          const target = aiCfg.targetLanguage || 'en';
          const translations: Record<string, Record<string, string>> = {
            es: { hello: 'hola', thank: 'gracias', yes: 'sí', no: 'no', help: 'ayuda' },
            fr: { hello: 'bonjour', thank: 'merci', yes: 'oui', no: 'non', help: 'aide' },
            de: { hello: 'hallo', thank: 'danke', yes: 'ja', no: 'nein', help: 'hilfe' },
          };
          const dict = translations[target] || translations.en;
          let translated = text.toLowerCase();
          for (const [en, word] of Object.entries(dict)) {
            translated = translated.replace(new RegExp(en, 'g'), word);
          }
          result = { targetLanguage: target, translated };
          break;
        }
        default:
          result = text;
      }

      const baseObj =
        input && typeof input === 'object' && !Array.isArray(input)
          ? { ...(input as Record<string, unknown>) }
          : { value: input };
      return { output: { ...baseObj, [outKey]: result } };
    }

    case 'action:loop': {
      const loopCfg = config as LoopActionConfig;
      const raw = loopCfg.itemsField ? getByPath(input, loopCfg.itemsField) : input;
      const items = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
      return {
        output: {
          items,
          count: items.length,
          first: items[0],
        },
      };
    }

    case 'action:merge': {
      const mergeCfg = config as MergeActionConfig;
      if (mergeCfg.mode === 'combine' && Array.isArray(input)) {
        return {
          output: Object.assign(
            {},
            ...input.filter((x) => x && typeof x === 'object')
          ),
        };
      }
      return {
        output: Array.isArray(input) ? { merged: input } : { merged: [input] },
      };
    }

    case 'action:filter': {
      const filterCfg = config as FilterActionConfig;
      const raw = filterCfg.itemsField ? getByPath(input, filterCfg.itemsField) : input;
      const arr = Array.isArray(raw) ? raw : [];
      const matched = arr.filter((item) =>
        evaluateCondition(item, {
          field: filterCfg.field,
          operator: filterCfg.operator,
          value: filterCfg.value,
        })
      );
      return { output: { items: matched, count: matched.length } };
    }

    case 'action:switch': {
      const switchCfg = config as SwitchActionConfig;
      const actual = String(getByPath(input, switchCfg.field) ?? '');
      let branch = 'default';
      if (switchCfg.case1 && actual === switchCfg.case1) branch = 'case1';
      else if (switchCfg.case2 && actual === switchCfg.case2) branch = 'case2';
      return { output: input, branch };
    }

    case 'action:subworkflow': {
      const subCfg = config as SubWorkflowActionConfig;
      if (!services?.storage) {
        throw new Error('Storage is not available for Sub-Workflow execution');
      }
      const targetWf = await services.storage.getWorkflow(subCfg.workflowId);
      if (!targetWf) {
        throw new Error(`Sub-workflow "${subCfg.workflowId}" not found`);
      }
      const triggerNode = targetWf.nodes.find((n) => n.data.kind.startsWith('trigger:'));
      const subExec = await executeWorkflow(
        targetWf,
        (triggerNode?.data.kind as TriggerNodeType) ?? 'trigger:manual',
        input,
        triggerNode?.id,
        services
      );
      if (subExec.status === 'error') {
        throw new Error(subExec.error || 'Sub-workflow failed');
      }
      const lastResult = subExec.nodeResults[subExec.nodeResults.length - 1];
      return { output: lastResult?.output ?? input };
    }

    case 'action:file': {
      const fileCfg = config as FileActionConfig;
      const safeName = path.basename(fileCfg.filename || 'data.txt');
      const filesDir = path.join(services?.dataDir || process.cwd(), 'files');
      await fs.mkdir(filesDir, { recursive: true });
      const targetPath = path.join(filesDir, safeName);
      if (fileCfg.operation === 'write') {
        const rawContent =
          fileCfg.content !== undefined
            ? interpolateTemplate(fileCfg.content, input)
            : typeof input === 'string'
              ? input
              : JSON.stringify(input, null, 2);
        await fs.writeFile(targetPath, rawContent, 'utf-8');
        return { output: { written: true, filename: safeName, bytes: rawContent.length } };
      }
      const text = await fs.readFile(targetPath, 'utf-8');
      try {
        return { output: { filename: safeName, data: JSON.parse(text) } };
      } catch {
        return { output: { filename: safeName, data: text } };
      }
    }

    case 'action:webhook-response': {
      const respCfg = config as WebhookResponseActionConfig;
      const envVars = resolveEnvVars(services);
      const body = interpolateTemplate(respCfg.body || '{}', input, envVars);
      return {
        output: {
          __webhookResponse: {
            statusCode: Number(respCfg.statusCode) || 200,
            contentType: respCfg.contentType || 'application/json',
            body,
          },
        },
      };
    }

    case 'ui:sticky-note': {
      return { output: input };
    }

    case 'action:stop': {
      const stopCfg = config as StopActionConfig;
      if (stopCfg.status === 'error') {
        throw new Error(stopCfg.reason || 'Workflow stopped with error');
      }
      return {
        output: { stopped: true, reason: stopCfg.reason || 'Workflow stopped' },
        stop: true,
      };
    }

    default:
      throw new Error(`Unsupported node kind: ${String(kind)}`);
  }
}

const cancelledWorkflows = new Set<string>();
const activeRuns = new Map<string, number>();

/**
 * Ask a currently running in-process execution to stop. Returns false when
 * nothing is running, so a stale request can never cancel a future run.
 */
export function cancelWorkflowExecution(workflowId: string): boolean {
  if (!activeRuns.get(workflowId)) return false;
  cancelledWorkflows.add(workflowId);
  return true;
}

function consumeCancellation(workflowId: string): boolean {
  return cancelledWorkflows.delete(workflowId);
}

/** Run a node with an optional, per-node timeout (`config.timeoutMs`). */
function runNodeWithTimeout(
  node: WorkflowNode,
  input: unknown,
  services?: ExecutionServices
): Promise<{ output: unknown; branch?: string; stop?: boolean }> {
  const cfg = (node.data.config ?? {}) as Record<string, unknown>;
  const timeoutMs = Number(cfg.timeoutMs);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return runSingleNode(node, input, services);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Node "${node.data.label}" timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    runSingleNode(node, input, services).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Runs a loop node's downstream subgraph once per item and returns the
 * aggregated output plus the ids that belong to the loop body. Shared by the
 * real executor and the step debugger so both behave identically.
 */
async function runLoopBody(
  workflow: Workflow,
  node: WorkflowNode,
  output: unknown,
  services?: ExecutionServices
): Promise<{ output: unknown; bodyNodeIds: string[] }> {
  const loopOutEdges = workflow.edges.filter((e) => e.source === node.id);
  if (loopOutEdges.length === 0) return { output, bodyNodeIds: [] };

  const loopPayload = output as { items?: unknown[]; count?: number };
  const items = Array.isArray(loopPayload.items) ? loopPayload.items : [];
  const nodeMap = new Map(workflow.nodes.map((n) => [n.id, n]));
  const itemResults: unknown[] = [];
  const incomingCount = new Map<string, number>();
  for (const edge of workflow.edges) {
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
  }

  // Collect the loop body so the main traversal skips it.
  const subQueue = loopOutEdges.map((e) => e.target);
  const bodyNodeIds: string[] = [];
  const seen = new Set<string>();
  while (subQueue.length > 0) {
    const sid = subQueue.shift()!;
    if (seen.has(sid)) continue;
    seen.add(sid);
    bodyNodeIds.push(sid);
    for (const edge of workflow.edges) {
      if (edge.source === sid) subQueue.push(edge.target);
    }
  }

  for (let idx = 0; idx < items.length; idx++) {
    const itemInput = {
      item: items[idx],
      index: idx,
      total: items.length,
      ...(items[idx] && typeof items[idx] === 'object' ? (items[idx] as object) : {}),
    };
    const mergeLists = new Map<string, unknown[]>();
    const forcedMerges = new Set<string>();
    const iq: Array<{ nodeId: string; input: unknown }> = loopOutEdges.map((e) => ({
      nodeId: e.target,
      input: itemInput,
    }));
    const iv = new Set<string>();
    let lastItemOut: unknown = itemInput;
    while (true) {
      while (iq.length > 0) {
        if (consumeCancellation(workflow.id)) {
          throw new Error('Execution cancelled by user');
        }
        const ic = iq.shift()!;
        const sn = nodeMap.get(ic.nodeId);
        if (!sn) continue;
        let nodeInput = ic.input;
        if (sn.data.kind === 'action:merge' && !forcedMerges.has(sn.id)) {
          if (iv.has(sn.id)) continue;
          const list = mergeLists.get(sn.id) ?? [];
          list.push(nodeInput);
          mergeLists.set(sn.id, list);
          if (list.length < (incomingCount.get(sn.id) ?? 1) && iq.length > 0) continue;
          nodeInput = list.length === 1 ? list[0] : list;
          mergeLists.delete(sn.id);
        }
        if (iv.has(ic.nodeId)) continue;
        iv.add(ic.nodeId);
        const sRes = await runNodeWithTimeout(sn, nodeInput, services);
        lastItemOut = sRes.output;
        if (!sRes.stop) {
          for (const edge of workflow.edges) {
            if (edge.source === sn.id) {
              iq.push({ nodeId: edge.target, input: sRes.output });
            }
          }
        }
      }
      const pending = [...mergeLists.keys()].filter((id) => !iv.has(id));
      if (pending.length === 0) break;
      for (const id of pending) {
        const list = mergeLists.get(id) ?? [];
        mergeLists.delete(id);
        forcedMerges.add(id);
        iq.push({ nodeId: id, input: list });
      }
    }
    itemResults.push(lastItemOut);
  }

  return {
    output: { items, count: items.length, results: itemResults },
    bodyNodeIds,
  };
}

async function enrichAgentInput(
  workflow: Workflow,
  node: WorkflowNode,
  nodeMap: Map<string, WorkflowNode>,
  baseInput: unknown,
  services?: ExecutionServices
): Promise<unknown> {
  if (node.data.kind !== 'plugin:ai-agent') return baseInput;

  const baseObj: Record<string, unknown> =
    baseInput && typeof baseInput === 'object' && !Array.isArray(baseInput)
      ? { ...(baseInput as Record<string, unknown>) }
      : { data: baseInput };

  const modelEdge = workflow.edges.find(
    (e) => e.target === node.id && e.targetHandle === 'model'
  );
  const modelNode = modelEdge ? nodeMap.get(modelEdge.source) : undefined;
  if (modelNode && modelNode.data.kind.startsWith('plugin:')) {
    let modelConfig = { ...(modelNode.data.config as Record<string, unknown>) };
    // Same tenant scoping as a normal node: an agent must never borrow a
    // credential id that belongs to another tenant.
    const modelCredential = await resolveScopedCredential(modelNode.data.credentialId, services);
    if (modelCredential) modelConfig = { ...modelConfig, ...modelCredential };
    baseObj.__agentModel = {
      provider: modelNode.data.kind.slice('plugin:'.length),
      config: modelConfig,
    };
  }

  const memEdge = workflow.edges.find(
    (e) => e.target === node.id && e.targetHandle === 'memory'
  );
  const memNode = memEdge ? nodeMap.get(memEdge.source) : undefined;
  if (memNode && memNode.data.kind === 'plugin:simple-memory') {
    const cfg = memNode.data.config as Record<string, unknown>;
    baseObj.__agentMemory = {
      sessionId: interpolateTemplate(String(cfg.sessionId || 'default-session'), baseObj),
      windowLength: Number(cfg.windowLength || 6),
    };
  }

  const toolEdges = workflow.edges.filter(
    (e) => e.target === node.id && e.targetHandle === 'tool'
  );
  const tools = toolEdges
    .map((e) => nodeMap.get(e.source))
    .filter((n): n is WorkflowNode => Boolean(n))
    .map((n) => ({ label: n.data.label, kind: n.data.kind, node: n }));
  if (tools.length > 0) {
    baseObj.__agentTools = tools;
  }

  return baseObj;
}

export async function executeSingleNode(
  workflow: Workflow,
  nodeId: string,
  input: unknown,
  services?: ExecutionServices
): Promise<NodeExecutionResult> {
  const nodeMap = new Map(workflow.nodes.map((n) => [n.id, n]));
  const node = nodeMap.get(nodeId);
  if (!node) {
    throw new Error(`Node "${nodeId}" not found`);
  }
  const nodeStart = new Date();
  try {
    const enriched = await enrichAgentInput(workflow, node, nodeMap, input, services);
    const { output, branch } = await runSingleNode(node, enriched, services);
    const nodeEnd = new Date();
    return {
      nodeId: node.id,
      nodeLabel: node.data.label,
      kind: node.data.kind,
      status: 'success',
      startedAt: nodeStart.toISOString(),
      finishedAt: nodeEnd.toISOString(),
      durationMs: nodeEnd.getTime() - nodeStart.getTime(),
      input,
      output,
      branch: branch as 'true' | 'false' | undefined,
    };
  } catch (err) {
    const nodeEnd = new Date();
    return {
      nodeId: node.id,
      nodeLabel: node.data.label,
      kind: node.data.kind,
      status: 'error',
      startedAt: nodeStart.toISOString(),
      finishedAt: nodeEnd.toISOString(),
      durationMs: nodeEnd.getTime() - nodeStart.getTime(),
      input,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function executeWorkflow(
  workflow: Workflow,
  triggerType: TriggerNodeType,
  initialPayload?: unknown,
  startNodeId?: string,
  servicesOrRegistry?: ExecutionServices | PluginRegistry
): Promise<Execution> {
  const services: ExecutionServices | undefined =
    servicesOrRegistry && 'executePlugin' in servicesOrRegistry
      ? { pluginRegistry: servicesOrRegistry }
      : servicesOrRegistry;
  const startedAt = new Date();
  const execution: Execution = {
    id: `exec-${crypto.randomUUID().slice(0, 8)}`,
    workflowId: workflow.id,
    workflowName: workflow.name,
    triggerType,
    status: 'running',
    startedAt: startedAt.toISOString(),
    nodeResults: [],
  };

  const triggerNode = startNodeId
    ? workflow.nodes.find((n) => n.id === startNodeId)
    : workflow.nodes.find((n) => n.data.kind === triggerType);

  if (!triggerNode) {
    const finishedAt = new Date();
    execution.status = 'error';
    execution.error = `No trigger node found for "${triggerType}"`;
    execution.finishedAt = finishedAt.toISOString();
    execution.durationMs = finishedAt.getTime() - startedAt.getTime();
    return execution;
  }

  const nodeMap = new Map(workflow.nodes.map((n) => [n.id, n]));
  const queue: Array<{ nodeId: string; input: unknown }> = [
    { nodeId: triggerNode.id, input: initialPayload },
  ];
  const forcedMerges = new Set<string>();
  const visited = new Set<string>();
  const mergeInputs = new Map<string, unknown[]>();
  const incomingCount = new Map<string, number>();
  for (const edge of workflow.edges) {
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
  }

  activeRuns.set(workflow.id, (activeRuns.get(workflow.id) ?? 0) + 1);
  try {
    let halted = false;
    let cancelled = false;
    while (true) {
      while (queue.length > 0) {
        if (consumeCancellation(workflow.id)) {
          cancelled = true;
          halted = true;
          break;
        }
        const current = queue.shift()!;
        const node = nodeMap.get(current.nodeId);
        if (!node) continue;

        if (node.data.kind === 'action:merge' && !forcedMerges.has(node.id)) {
          // Wait for every branch, but never drop the merge: if the other
          // branches cannot arrive, the outer loop flushes it with the
          // inputs that did.
          if (visited.has(node.id)) continue;
          const list = mergeInputs.get(node.id) ?? [];
          list.push(current.input);
          mergeInputs.set(node.id, list);
          const expected = incomingCount.get(node.id) ?? 1;
          if (list.length < expected && queue.length > 0) {
            continue;
          }
          current.input = list.length === 1 ? list[0] : list;
          mergeInputs.delete(node.id);
        }

      if (visited.has(current.nodeId)) continue;
      visited.add(current.nodeId);

      if (node.data.kind === 'action:approval') {
        const appCfg = (node.data.config ?? {}) as ApprovalActionConfig;
        const msg = interpolateTemplate(
          appCfg.message || 'Approval required to continue',
          current.input,
          resolveEnvVars(services)
        );
        execution.status = 'waiting_approval';
        execution.pendingApproval = {
          nodeId: node.id,
          nodeLabel: node.data.label,
          message: msg,
          input: current.input,
        };
        break;
      }

      const nodeStart = new Date();
      services?.onNodeProgress?.(node.id, 'running');
      const maxRetries = Math.max(0, Math.min(Number(node.data.retryCount) || 0, 3));
      try {
        const nodeInput = await enrichAgentInput(
          workflow,
          node,
          nodeMap,
          current.input,
          services
        );
        let attempt = 0;
        let lastErr: unknown;
        let resultData: { output: unknown; branch?: string; stop?: boolean } | undefined;
        while (attempt <= maxRetries) {
          try {
            resultData = await runNodeWithTimeout(node, nodeInput, services);
            break;
          } catch (err) {
            lastErr = err;
            attempt++;
            if (attempt <= maxRetries) {
              await new Promise((r) => setTimeout(r, 150));
            }
          }
        }
        if (!resultData) throw lastErr;
        let { output } = resultData;
        const { branch, stop } = resultData;

        // True For-Each iteration when action:loop has downstream nodes
        if (node.data.kind === 'action:loop') {
          const loop = await runLoopBody(workflow, node, output, services);
          for (const id of loop.bodyNodeIds) visited.add(id);
          output = loop.output;
        }

        const nodeEnd = new Date();
        services?.onNodeProgress?.(node.id, 'success');

        const result: NodeExecutionResult = {
          nodeId: node.id,
          nodeLabel: node.data.label,
          kind: node.data.kind,
          status: 'success',
          attempt: attempt + 1,
          retriesUsed: attempt,
          startedAt: nodeStart.toISOString(),
          finishedAt: nodeEnd.toISOString(),
          durationMs: nodeEnd.getTime() - nodeStart.getTime(),
          input: redactSecretsDeep(current.input),
          mappedInput:
            node.data.mappings && node.data.mappings.length > 0
              ? (redactSecretsDeep(applyMappings(current.input, node.data.mappings)) as Record<
                  string,
                  unknown
                >)
              : undefined,
          output: redactSecretsDeep(output),
          branch: branch as 'true' | 'false' | undefined,
        };
        execution.nodeResults.push(result);

        if (stop) {
          // A Stop node ends the whole run: drop any branches still queued.
          queue.length = 0;
          halted = true;
          break;
        }

        if (node.data.kind !== 'action:loop') {
          const outgoing = workflow.edges.filter((e) => {
            if (e.source !== node.id) return false;
            if (branch && e.sourceHandle) {
              return e.sourceHandle === branch;
            }
            if (branch && !e.sourceHandle) {
              return branch === 'true' || branch === 'default';
            }
            return true;
          });

          for (const edge of outgoing) {
            queue.push({ nodeId: edge.target, input: output });
          }
        }
      } catch (err) {
        const nodeEnd = new Date();
        services?.onNodeProgress?.(node.id, 'error');
        const message = err instanceof Error ? err.message : String(err);
        const stack = err instanceof Error ? err.stack : undefined;
        execution.nodeResults.push({
          nodeId: node.id,
          nodeLabel: node.data.label,
          kind: node.data.kind,
          status: 'error',
          attempt: maxRetries + 1,
          retriesUsed: maxRetries,
          startedAt: nodeStart.toISOString(),
          finishedAt: nodeEnd.toISOString(),
          durationMs: nodeEnd.getTime() - nodeStart.getTime(),
          input: redactSecretsDeep(current.input),
          error: message,
          errorStack: stack,
          suggestedFix: getSuggestedFix(message),
        });
        execution.status = 'error';
        execution.error = `Node "${node.data.label}" failed: ${message}`;
        break;
      }
      }

      if (halted || execution.status !== 'running') break;

      // Flush joins whose remaining branches can no longer arrive (for
      // example a condition that only routes one side into the merge).
      const pending = [...mergeInputs.keys()].filter((id) => !visited.has(id));
      if (pending.length === 0) break;
      for (const id of pending) {
        const list = mergeInputs.get(id) ?? [];
        mergeInputs.delete(id);
        forcedMerges.add(id);
        queue.push({ nodeId: id, input: list });
      }
    }

    if (cancelled) {
      execution.status = 'error';
      execution.error = 'Execution cancelled by user';
    } else if (execution.status === 'running') {
      execution.status = 'success';
    }
  } finally {
    const remaining = (activeRuns.get(workflow.id) ?? 1) - 1;
    if (remaining > 0) activeRuns.set(workflow.id, remaining);
    else activeRuns.delete(workflow.id);
    const finishedAt = new Date();
    execution.finishedAt = finishedAt.toISOString();
    execution.durationMs = finishedAt.getTime() - startedAt.getTime();
  }

  if (
    execution.status === 'error' &&
    workflow.errorWorkflowId &&
    workflow.errorWorkflowId !== workflow.id &&
    services?.storage
  ) {
    const errWf = await services.storage.getWorkflow(workflow.errorWorkflowId);
    if (errWf) {
      const errTrigger = errWf.nodes.find((n) => n.data.kind.startsWith('trigger:'));
      const errExec = await executeWorkflow(
        errWf,
        (errTrigger?.data.kind as TriggerNodeType) ?? 'trigger:manual',
        {
          failedWorkflowId: workflow.id,
          failedWorkflowName: workflow.name,
          executionId: execution.id,
          error: execution.error,
        },
        errTrigger?.id,
        { ...services, storage: undefined }
      );
      await services.storage.saveExecution(errExec);
    }
  }

  return execution;
}

export async function resumeApprovalExecution(
  execution: Execution,
  workflow: Workflow,
  approved: boolean,
  comment?: string,
  services?: ExecutionServices
): Promise<Execution> {
  if (execution.status !== 'waiting_approval' || !execution.pendingApproval) {
    throw new Error('Execution is not waiting for approval');
  }

  const pending = execution.pendingApproval;
  const now = new Date();

  if (!approved) {
    execution.nodeResults.push({
      nodeId: pending.nodeId,
      nodeLabel: pending.nodeLabel,
      kind: 'action:approval',
      status: 'error',
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      durationMs: 0,
      input: pending.input,
      error: comment || 'Rejected by human',
    });
    execution.status = 'error';
    execution.error = comment || 'Rejected by human';
    execution.pendingApproval = undefined;
    execution.finishedAt = now.toISOString();
    return execution;
  }

  const approvedOutput = {
    ...(pending.input && typeof pending.input === 'object' ? (pending.input as object) : {}),
    approved: true,
    approvalComment: comment || '',
    approvedAt: now.toISOString(),
  };

  execution.nodeResults.push({
    nodeId: pending.nodeId,
    nodeLabel: pending.nodeLabel,
    kind: 'action:approval',
    status: 'success',
    startedAt: now.toISOString(),
    finishedAt: now.toISOString(),
    durationMs: 0,
    input: pending.input,
    output: approvedOutput,
  });
  execution.pendingApproval = undefined;
  execution.status = 'running';

  const outgoing = workflow.edges.filter((e) => e.source === pending.nodeId);
  const nodeMap = new Map(workflow.nodes.map((n) => [n.id, n]));
  const queue: Array<{ nodeId: string; input: unknown }> = outgoing.map((e) => ({
    nodeId: e.target,
    input: approvedOutput,
  }));
  const visited = new Set<string>(execution.nodeResults.map((r) => r.nodeId));

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.nodeId)) continue;
    visited.add(current.nodeId);
    const node = nodeMap.get(current.nodeId);
    if (!node) continue;

    const nStart = new Date();
    try {
      const res = await runSingleNode(node, current.input, services);
      const nEnd = new Date();
      execution.nodeResults.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        kind: node.data.kind,
        status: 'success',
        startedAt: nStart.toISOString(),
        finishedAt: nEnd.toISOString(),
        durationMs: nEnd.getTime() - nStart.getTime(),
        input: current.input,
        output: res.output,
      });
      if (!res.stop) {
        for (const e of workflow.edges) {
          if (e.source === node.id) {
            queue.push({ nodeId: e.target, input: res.output });
          }
        }
      }
    } catch (err) {
      const nEnd = new Date();
      const msg = err instanceof Error ? err.message : String(err);
      execution.nodeResults.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        kind: node.data.kind,
        status: 'error',
        startedAt: nStart.toISOString(),
        finishedAt: nEnd.toISOString(),
        durationMs: nEnd.getTime() - nStart.getTime(),
        input: current.input,
        error: msg,
      });
      execution.status = 'error';
      execution.error = msg;
      break;
    }
  }

  if (execution.status === 'running') {
    execution.status = 'success';
  }
  execution.finishedAt = new Date().toISOString();
  return execution;
}

export function startDebugSession(
  workflow: Workflow,
  triggerType: TriggerNodeType,
  initialPayload?: unknown,
  startNodeId?: string
): Execution {
  const triggerNode = startNodeId
    ? workflow.nodes.find((n) => n.id === startNodeId)
    : workflow.nodes.find((n) => n.data.kind === triggerType);

  if (!triggerNode) {
    throw new Error(`No trigger node found for "${triggerType}"`);
  }

  return {
    id: `exec-${crypto.randomUUID().slice(0, 8)}`,
    workflowId: workflow.id,
    workflowName: workflow.name,
    triggerType,
    status: 'paused',
    startedAt: new Date().toISOString(),
    nodeResults: [],
    checkpoint: {
      queue: [{ nodeId: triggerNode.id, input: initialPayload }],
      visited: [],
      mergeInputs: {},
    },
  };
}

export async function stepDebugSession(
  execution: Execution,
  workflow: Workflow,
  services?: ExecutionServices
): Promise<Execution> {
  if (!execution.checkpoint || execution.checkpoint.queue.length === 0) {
    execution.status = execution.status === 'error' ? 'error' : 'success';
    execution.checkpoint = undefined;
    execution.finishedAt = new Date().toISOString();
    return execution;
  }

  const nodeMap = new Map(workflow.nodes.map((n) => [n.id, n]));
  const incomingCount = new Map<string, number>();
  for (const edge of workflow.edges) {
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
  }

  const visited = new Set(execution.checkpoint.visited);
  const mergeInputs = new Map<string, unknown[]>(
    Object.entries(execution.checkpoint.mergeInputs)
  );
  const queue = [...execution.checkpoint.queue];

  const forcedMerges = new Set<string>();
  while (queue.length > 0) {
    if (consumeCancellation(workflow.id)) {
      execution.status = 'error';
      execution.error = 'Execution cancelled by user';
      execution.checkpoint = undefined;
      execution.finishedAt = new Date().toISOString();
      return execution;
    }
    const current = queue.shift()!;
    const node = nodeMap.get(current.nodeId);
    if (!node) continue;

    if (node.data.kind === 'action:merge' && !forcedMerges.has(node.id)) {
      if (visited.has(node.id)) continue;
      const list = mergeInputs.get(node.id) ?? [];
      list.push(current.input);
      mergeInputs.set(node.id, list);
      const expected = incomingCount.get(node.id) ?? 1;
      if (list.length < expected && queue.length > 0) {
        continue;
      }
      current.input = list.length === 1 ? list[0] : list;
      mergeInputs.delete(node.id);
    }

    if (visited.has(current.nodeId)) continue;
    visited.add(current.nodeId);

    if (node.data.kind === 'action:approval') {
      const appCfg = (node.data.config ?? {}) as ApprovalActionConfig;
      const msg = interpolateTemplate(
                  appCfg.message || 'Approval required to continue',
          current.input,
          resolveEnvVars(services)
        );
        execution.status = 'waiting_approval';
        execution.pendingApproval = {
          nodeId: node.id,
          nodeLabel: node.data.label,
          message: msg,
          input: redactSecretsDeep(current.input),
        };
      execution.checkpoint = {
        queue,
        visited: Array.from(visited),
        mergeInputs: Object.fromEntries(mergeInputs),
      };
      return execution;
    }

    const nodeStart = new Date();
    const maxRetries = Math.max(0, Math.min(Number(node.data.retryCount) || 0, 3));
    try {
      const nodeInput = await enrichAgentInput(workflow, node, nodeMap, current.input, services);
      let attempt = 0;
      let lastErr: unknown;
      let resultData: { output: unknown; branch?: string; stop?: boolean } | undefined;
      while (attempt <= maxRetries) {
        try {
          resultData = await runNodeWithTimeout(node, nodeInput, services);
          break;
        } catch (err) {
          lastErr = err;
          attempt++;
          if (attempt <= maxRetries) {
            await new Promise((r) => setTimeout(r, 150));
          }
        }
      }
      if (!resultData) throw lastErr;
      const { output, branch, stop } = resultData;
      // Keep the debugger's loop semantics identical to a real run.
      let finalOutput = output;
      if (node.data.kind === 'action:loop') {
        const loop = await runLoopBody(workflow, node, finalOutput, services);
        for (const id of loop.bodyNodeIds) visited.add(id);
        finalOutput = loop.output;
      }
      const nodeEnd = new Date();

      execution.nodeResults.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        kind: node.data.kind,
        status: 'success',
        attempt: attempt + 1,
        retriesUsed: attempt,
        startedAt: nodeStart.toISOString(),
        finishedAt: nodeEnd.toISOString(),
        durationMs: nodeEnd.getTime() - nodeStart.getTime(),
        input: redactSecretsDeep(current.input),
        mappedInput:
          node.data.mappings && node.data.mappings.length > 0
            ? (redactSecretsDeep(applyMappings(current.input, node.data.mappings)) as Record<
                string,
                unknown
              >)
            : undefined,
        output: redactSecretsDeep(finalOutput),
        branch: branch as 'true' | 'false' | undefined,
      });

      if (stop) {
        queue.length = 0;
      } else {
        const outgoing = workflow.edges.filter((e) => {
          if (e.source !== node.id) return false;
          if (branch && e.sourceHandle) return e.sourceHandle === branch;
          if (branch && !e.sourceHandle) return branch === 'true' || branch === 'default';
          return true;
        });
        for (const edge of outgoing) {
          queue.push({ nodeId: edge.target, input: finalOutput });
        }
      }
    } catch (err) {
      const nodeEnd = new Date();
      const message = err instanceof Error ? err.message : String(err);
      const stack = err instanceof Error ? err.stack : undefined;
      execution.nodeResults.push({
        nodeId: node.id,
        nodeLabel: node.data.label,
        kind: node.data.kind,
        status: 'error',
        attempt: maxRetries + 1,
        retriesUsed: maxRetries,
        startedAt: nodeStart.toISOString(),
        finishedAt: nodeEnd.toISOString(),
        durationMs: nodeEnd.getTime() - nodeStart.getTime(),
        input: redactSecretsDeep(current.input),
        error: message,
        errorStack: stack,
        suggestedFix: getSuggestedFix(message),
      });
      execution.status = 'error';
      execution.error = `Node "${node.data.label}" failed: ${message}`;
      execution.checkpoint = {
        queue,
        visited: Array.from(visited),
        mergeInputs: Object.fromEntries(mergeInputs),
      };
      execution.finishedAt = nodeEnd.toISOString();
      return execution;
    }

    if (queue.length === 0) {
      // Advance a stalled join before declaring the session finished.
      const pending = [...mergeInputs.entries()].filter(([id]) => !visited.has(id));
      if (pending.length > 0) {
        for (const [id, list] of pending) {
          mergeInputs.delete(id);
          forcedMerges.add(id);
          queue.push({ nodeId: id, input: list });
        }
        // Run the join in this step, keeping the forced marker alive.
        continue;
      }
      execution.status = 'success';
      execution.checkpoint = undefined;
      execution.finishedAt = new Date().toISOString();
    } else {
      execution.status = 'paused';
      execution.checkpoint = {
        queue,
        visited: Array.from(visited),
        mergeInputs: Object.fromEntries(mergeInputs),
      };
    }
    return execution;
  }

  execution.status = 'success';
  execution.checkpoint = undefined;
  execution.finishedAt = new Date().toISOString();
  return execution;
}

export async function continueDebugSession(
  execution: Execution,
  workflow: Workflow,
  services?: ExecutionServices
): Promise<Execution> {
  while (execution.status === 'paused' && execution.checkpoint?.queue.length) {
    await stepDebugSession(execution, workflow, services);
  }
  return execution;
}

export async function retryFailedNode(
  execution: Execution,
  workflow: Workflow,
  nodeId: string,
  services?: ExecutionServices
): Promise<Execution> {
  const failedIdx = [...execution.nodeResults]
    .reverse()
    .findIndex((r) => r.nodeId === nodeId && r.status === 'error');
  if (failedIdx === -1) {
    throw new Error(`No failed execution found for node "${nodeId}"`);
  }
  const actualIdx = execution.nodeResults.length - 1 - failedIdx;
  const failedEntry = execution.nodeResults[actualIdx];

  const visited = execution.nodeResults
    .slice(0, actualIdx)
    .map((r) => r.nodeId);

  execution.nodeResults = execution.nodeResults.slice(0, actualIdx);
  execution.status = 'paused';
  execution.error = undefined;
  execution.finishedAt = undefined;
  execution.checkpoint = {
    queue: [{ nodeId, input: failedEntry.input }],
    visited,
    mergeInputs: {},
  };

  return continueDebugSession(execution, workflow, services);
}
