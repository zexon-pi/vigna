/**
 * VIGNA AI — server-side LLM integration for workflow generation.
 *
 * Tries endpoints in order (Ollama → OpenRouter → Groq) with auto-failover.
 * Falls back gracefully when no model server is reachable.
 * No browser downloads, no hardcoded API keys.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PluginDefinition, Workflow } from '@automate/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ModelEndpoint {
  provider: 'ollama' | 'openai-compatible';
  baseUrl: string;
  modelId: string;
  apiKeyEnv?: string;
  freeTier?: boolean;
  /** Per-endpoint budget. Local models cold-start slowly, cloud APIs do not. */
  timeoutMs?: number;
  /**
   * Extra request body fields for this endpoint, e.g.
   * `{ chat_template_kwargs: { enable_thinking: false } }` so a reasoning model
   * spends its token budget on the answer instead of on hidden thinking.
   */
  extraBody?: Record<string, unknown>;
}

const OLLAMA_KEEP_ALIVE = '30m';
const OLLAMA_NUM_CTX = Number(process.env.VIGNA_OLLAMA_NUM_CTX) || 8192;

export interface ModelEntry {
  alias: string;
  name: string;
  license: string;
  endpoints: ModelEndpoint[];
}

export interface ModelsCatalog {
  defaultModel: string;
  timeoutMs: number;
  models: ModelEntry[];
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiChatOptions {
  modelAlias?: string;
  timeoutMs?: number;
  temperature?: number;
  maxTokens?: number;
  credentialOnly?: boolean;
  localOnly?: boolean;
  credential?: { provider: 'gemini' | 'openai' | 'anthropic'; apiKey: string };
}

export function isLocalOnlyAiMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.VIGNA_AI_LOCAL_ONLY ?? '').trim().toLowerCase() === 'true';
}

// ─── Catalog Loading ──────────────────────────────────────────────────────────

let _catalog: ModelsCatalog | null = null;

export function resetModelsCatalogCache(): void {
  _catalog = null;
}

function applyCatalogEnvOverrides(catalog: ModelsCatalog): ModelsCatalog {
  const ollamaBaseUrl = process.env.VIGNA_OLLAMA_BASE_URL?.trim();
  const ollamaModel = process.env.VIGNA_OLLAMA_MODEL?.trim();
  const customAiUrl = process.env.VIGNA_AI_URL?.trim();

  const cloned: ModelsCatalog = {
    ...catalog,
    models: catalog.models.map((model) => {
      const endpoints = model.endpoints.map((endpoint) => {
        if (endpoint.provider !== 'ollama') return { ...endpoint };
        return {
          ...endpoint,
          ...(ollamaBaseUrl ? { baseUrl: ollamaBaseUrl.replace(/\/+$/, '') } : {}),
          ...(ollamaModel && model.alias === catalog.defaultModel ? { modelId: ollamaModel } : {}),
        };
      });

      if (customAiUrl) {
        endpoints.unshift({
          provider: 'openai-compatible',
          baseUrl: customAiUrl.replace(/\/+$/, ''),
          modelId: ollamaModel || 'vigna-core',
          apiKeyEnv: process.env.VIGNA_AI_API_KEY ? 'VIGNA_AI_API_KEY' : undefined,
          freeTier: true,
        });
      }

      return { ...model, endpoints };
    }),
  };

  return cloned;
}

export function loadModelsCatalog(): ModelsCatalog {
  if (_catalog) return _catalog;

  // Look for models.json alongside the compiled output or in server/
  const candidates = [
    path.resolve(__dirname, '../models.json'),
    path.resolve(__dirname, '../../models.json'),
    path.resolve(process.cwd(), 'models.json'),
    path.resolve(process.cwd(), 'server/models.json'),
  ];

  let loaded: ModelsCatalog | null = null;
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const raw = fs.readFileSync(p, 'utf-8');
        loaded = JSON.parse(raw) as ModelsCatalog;
        break;
      } catch {
        // malformed — try next
      }
    }
  }

  // Built-in minimal fallback so the server always starts
  if (!loaded) {
    loaded = {
      defaultModel: 'vigna-core',
      timeoutMs: 10000,
      models: [
        {
          alias: 'vigna-core',
          name: 'VIGNA Core',
          license: 'Apache-2.0 (Qwen2.5)',
          endpoints: [
            {
              provider: 'ollama',
              baseUrl: 'http://localhost:11434',
              modelId: 'qwen2.5:1.5b',
              freeTier: true,
            },
            {
              provider: 'openai-compatible',
              baseUrl: 'https://integrate.api.nvidia.com/v1',
              modelId: 'nvidia/nemotron-3.5-bolt-e4b',
              apiKeyEnv: 'NVIDIA_API_KEY',
              freeTier: true,
              timeoutMs: 20000,
            },
            {
              provider: 'openai-compatible',
              baseUrl: 'https://integrate.api.nvidia.com/v1',
              modelId: 'nvidia/nemotron-3.5-lightning-30b-a3b',
              apiKeyEnv: 'NVIDIA_API_KEY',
              freeTier: true,
              timeoutMs: 25000,
            },
          ],
        },
      ],
    };
  }

  _catalog = applyCatalogEnvOverrides(loaded);
  return _catalog;
}

export function getVignaAiConfig(): {
  defaultModel: string;
  models: Array<{ alias: string; name: string; freeTier: boolean }>;
  timeoutMs: number;
  hasCloudFallback: boolean;
  cloudKeyCount: number;
  localOnly: boolean;
} {
  const catalog = loadModelsCatalog();
  const localOnly = isLocalOnlyAiMode();
  return {
    defaultModel: catalog.defaultModel,
    timeoutMs: catalog.timeoutMs,
    cloudKeyCount: localOnly ? 0 : countConfiguredApiKeys(),
    localOnly,
    hasCloudFallback:
      !localOnly &&
      catalog.models.some((m) =>
        m.endpoints.some((e) => e.provider === 'openai-compatible' && endpointHasRequiredAuth(e))
      ),
    models: catalog.models.map((m) => ({
      alias: m.alias,
      name: m.name,
      freeTier: m.endpoints.some((e) => Boolean(e.freeTier)),
    })),
  };
}

// ─── Availability Probe & Warm-up ────────────────────────────────────────────

export interface VignaAiProbe {
  /** True when at least one endpoint can actually serve a request. */
  reachable: boolean;
  provider: 'ollama' | 'cloud' | null;
  /** Model id the default alias would use. */
  model: string | null;
  /** Models the local Ollama server currently has pulled. */
  installedModels: string[];
  error?: string;
}

let _probeCache: { at: number; value: VignaAiProbe } | null = null;
const PROBE_TTL_MS = 10_000;

function cloudFallbackAvailable(): boolean {
  if (isLocalOnlyAiMode()) return false;
  return loadModelsCatalog().models.some((model) =>
    model.endpoints.some(
      (endpoint) => endpoint.provider === 'openai-compatible' && endpointHasRequiredAuth(endpoint)
    )
  );
}

/**
 * Check whether the configured model server answers. Cached briefly so the
 * status route can be polled without hammering Ollama.
 */
export async function probeVignaAi(force = false): Promise<VignaAiProbe> {
  if (!force && _probeCache && Date.now() - _probeCache.at < PROBE_TTL_MS) {
    return _probeCache.value;
  }

  const catalog = loadModelsCatalog();
  const model = resolveModel(catalog.defaultModel);
  const endpoint = model?.endpoints.find((e) => e.provider === 'ollama');
  const hasCloud = cloudFallbackAvailable();

  const value = await (async (): Promise<VignaAiProbe> => {
    if (!endpoint) {
      return {
        reachable: hasCloud,
        provider: hasCloud ? 'cloud' : null,
        model: model?.endpoints[0]?.modelId ?? null,
        installedModels: [],
        ...(hasCloud ? {} : { error: 'No model endpoint is configured' }),
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${endpoint.baseUrl}/api/tags`, { signal: controller.signal });
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      const installed = (data.models ?? [])
        .map((m) => m.name)
        .filter((name): name is string => Boolean(name));
      return {
        reachable: true,
        provider: 'ollama',
        model: endpoint.modelId,
        installedModels: installed,
        ...(installed.includes(endpoint.modelId)
          ? {}
          : { error: `Model ${endpoint.modelId} is not pulled on this Ollama server` }),
      };
    } catch (err) {
      return {
        reachable: hasCloud,
        provider: hasCloud ? 'cloud' : null,
        model: endpoint.modelId,
        installedModels: [],
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  })();

  _probeCache = { at: Date.now(), value };
  return value;
}

/**
 * Load the local model into memory at boot so the first user request is fast.
 * Fire-and-forget: never blocks or crashes startup.
 */
export async function warmUpVignaAi(): Promise<void> {
  const catalog = loadModelsCatalog();
  const endpoint = resolveModel(catalog.defaultModel)?.endpoints.find(
    (e) => e.provider === 'ollama'
  );
  if (!endpoint) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  const started = Date.now();
  try {
    const res = await fetch(`${endpoint.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: endpoint.modelId,
        prompt: '',
        stream: false,
        keep_alive: OLLAMA_KEEP_ALIVE,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    console.log(`[VignaAI] model ${endpoint.modelId} warmed up in ${Date.now() - started}ms`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[VignaAI] warm-up skipped: ${msg}`);
  } finally {
    clearTimeout(timer);
    _probeCache = null;
  }
}

// ─── Endpoint Resolution ──────────────────────────────────────────────────────

function resolveModel(alias: string): ModelEntry | undefined {
  const catalog = loadModelsCatalog();
  // Exact alias match first, then default
  return (
    catalog.models.find((m) => m.alias === alias) ??
    catalog.models.find((m) => m.alias === catalog.defaultModel) ??
    catalog.models[0]
  );
}

/**
 * Short names a key may be stored under. Hand-written .env files often use a
 * vendor word (`openrouter=…`, `nemotron=…`) instead of the canonical
 * `*_API_KEY` name, so accept both and never silently ignore a pasted key.
 */
const API_KEY_ENV_ALIASES: Record<string, string[]> = {
  OPENROUTER_API_KEY: ['openrouter', 'OPENROUTER_KEY'],
  NVIDIA_API_KEY: ['nemotron', 'NVIDIA_KEY', 'NVIDIA_NIM_API_KEY'],
  GROQ_API_KEY: ['groq'],
};

/** Every variable name accepted for one endpoint's key. */
function apiKeyEnvNames(apiKeyEnv: string): string[] {
  const lower = apiKeyEnv.toLowerCase();
  const names = new Set<string>([
    apiKeyEnv,
    `${apiKeyEnv}S`,
    lower,
    `${lower}s`,
    ...(API_KEY_ENV_ALIASES[apiKeyEnv.toUpperCase()] ?? []),
  ]);
  return [...names];
}

/**
 * All keys configured for an endpoint, in order.
 * Supports several keys in one variable (comma/space separated) as well as a
 * plural variable, e.g. OPENROUTER_API_KEY=key1,key2 or OPENROUTER_API_KEYS,
 * and the short lowercase form (`openrouter=…`, `nemotron=…`).
 */
export function getApiKeys(endpoint: ModelEndpoint): string[] {
  if (!endpoint.apiKeyEnv) return [];
  const raw = apiKeyEnvNames(endpoint.apiKeyEnv)
    .map((name) => process.env[name] ?? '')
    .join(',');
  const keys = raw
    .split(/[\s,;]+/)
    .map((key) => key.trim())
    .filter(Boolean);
  return [...new Set(keys)];
}

function endpointHasRequiredAuth(endpoint: ModelEndpoint): boolean {
  if (!endpoint.apiKeyEnv) return true;
  return getApiKeys(endpoint).length > 0;
}

/** Number of distinct cloud keys configured across the catalog (never the values). */
export function countConfiguredApiKeys(): number {
  const keys = new Set<string>();
  for (const model of loadModelsCatalog().models) {
    for (const endpoint of model.endpoints) {
      if (endpoint.apiKeyEnv) for (const key of getApiKeys(endpoint)) keys.add(key);
    }
  }
  return keys.size;
}

/** Round-robin cursor so consecutive requests start on different keys. */
const keyCursors = new Map<string, number>();

/** Rotating exhausted keys (auth, quota, rate limit, server errors) is worth a retry. */
function isRotatableFailure(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  if (!status) return true; // network failure / timeout
  return status === 401 || status === 402 || status === 403 || status === 408 || status === 429 || status >= 500;
}

// ─── Ollama Chat ──────────────────────────────────────────────────────────────

async function tryOllama(
  endpoint: ModelEndpoint,
  messages: ChatMessage[],
  opts: { timeoutMs: number; temperature: number; maxTokens: number }
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    const res = await fetch(`${endpoint.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: endpoint.modelId,
        messages,
        stream: false,
        // Keep the model resident so the next request skips a cold reload.
        keep_alive: OLLAMA_KEEP_ALIVE,
        options: {
          temperature: opts.temperature,
          num_predict: opts.maxTokens,
          // The VIGNA system prompt is large; the 4096 default would truncate it.
          num_ctx: OLLAMA_NUM_CTX,
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = (await res.json()) as { message?: { content?: string } };
    const text = data?.message?.content?.trim();
    if (!text) throw new Error('Empty response from Ollama');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// ─── OpenAI-compatible Chat ───────────────────────────────────────────────────

async function tryOpenAICompat(
  endpoint: ModelEndpoint,
  messages: ChatMessage[],
  opts: { timeoutMs: number; temperature: number; maxTokens: number }
): Promise<string> {
  const keys = getApiKeys(endpoint);
  if (endpoint.apiKeyEnv && keys.length === 0) {
    throw new Error(`No API key for env ${endpoint.apiKeyEnv}`);
  }

  // Fall back to a single keyless attempt (self-hosted OpenAI-compatible servers).
  const attempts = Math.max(keys.length, 1);
  const cursorKey = `${endpoint.baseUrl}|${endpoint.modelId}`;
  const start = keyCursors.get(cursorKey) ?? 0;
  let lastError: unknown;

  for (let i = 0; i < attempts; i++) {
    const apiKey = keys.length ? keys[(start + i) % keys.length] : undefined;
    try {
      const text = await requestOpenAICompat(endpoint, apiKey, messages, opts);
      if (keys.length > 1) keyCursors.set(cursorKey, (start + i + 1) % keys.length);
      return text;
    } catch (err) {
      lastError = err;
      // A bad model id or payload will fail on every key; stop early.
      if (!isRotatableFailure(err)) break;
    }
  }

  if (keys.length > 1) keyCursors.set(cursorKey, (start + 1) % keys.length);
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function requestOpenAICompat(
  endpoint: ModelEndpoint,
  apiKey: string | undefined,
  messages: ChatMessage[],
  opts: { timeoutMs: number; temperature: number; maxTokens: number }
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(`${endpoint.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...endpoint.extraBody,
        model: endpoint.modelId,
        messages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const err = await res.text().catch(() => '');
      throw Object.assign(new Error(`HTTP ${res.status}: ${err.slice(0, 200)}`), {
        status: res.status,
      });
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('Empty response');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function trySavedCredential(
  credential: NonNullable<AiChatOptions['credential']>,
  messages: ChatMessage[],
  opts: { timeoutMs: number; temperature: number; maxTokens: number }
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    let response: Response;
    if (credential.provider === 'gemini') {
      const systemText = messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n');
      const contents = messages
        .filter((message) => message.role !== 'system')
        .map((message) => ({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }],
        }));
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(credential.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
            contents,
            generationConfig: { temperature: opts.temperature, maxOutputTokens: opts.maxTokens },
          }),
          signal: controller.signal,
        }
      );
      if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim();
      if (!text) throw new Error('Empty response from Gemini');
      return text;
    }

    if (credential.provider === 'openai') {
      response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${credential.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages,
          temperature: opts.temperature,
          max_tokens: opts.maxTokens,
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}`);
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('Empty response from OpenAI');
      return text;
    }

    const systemText = messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n');
    const apiMessages = messages
      .filter((message) => message.role !== 'system')
      .map(({ role, content }) => ({ role, content }));
    response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': credential.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-5-haiku-latest',
        ...(systemText ? { system: systemText } : {}),
        messages: apiMessages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}`);
    const data = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = data.content?.filter((part) => part.type === 'text').map((part) => part.text ?? '').join('').trim();
    if (!text) throw new Error('Empty response from Anthropic');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// ─── Main Chat Entry Point ────────────────────────────────────────────────────

/**
 * Try model endpoints in order. Returns `null` if all fail (caller must fallback).
 */
export async function runVignaAiChat(
  messages: ChatMessage[],
  opts: AiChatOptions = {}
): Promise<string | null> {
  const catalog = loadModelsCatalog();
  const alias = opts.modelAlias ?? catalog.defaultModel;
  const model = resolveModel(alias);
  if (!model) return null;

  const localOnly = isLocalOnlyAiMode() || Boolean(opts.localOnly);
  const timeoutMs = opts.timeoutMs ?? catalog.timeoutMs ?? 10000;
  const temperature = opts.temperature ?? 0.3;
  const maxTokens = opts.maxTokens ?? 1024;
  const callOpts = { timeoutMs, temperature, maxTokens };

  if (!localOnly && opts.credential) {
    try {
      return await trySavedCredential(opts.credential, messages, callOpts);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[VignaAI] saved ${opts.credential.provider} credential failed: ${msg}`);
      if (opts.credentialOnly) return null;
    }
  }
  if (opts.credentialOnly) return null;

  const endpoints = localOnly
    ? model.endpoints.filter((endpoint) => endpoint.provider === 'ollama')
    : model.endpoints;

  for (const endpoint of endpoints) {
    if (endpoint.provider === 'openai-compatible' && !endpointHasRequiredAuth(endpoint)) {
      continue;
    }
    const endpointOpts = {
      ...callOpts,
      timeoutMs: endpoint.timeoutMs ?? callOpts.timeoutMs,
    };
    try {
      let result: string;
      if (endpoint.provider === 'ollama') {
        result = await tryOllama(endpoint, messages, endpointOpts);
      } else {
        result = await tryOpenAICompat(endpoint, messages, endpointOpts);
      }
      return result;
    } catch (err) {
      // log but keep trying
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[VignaAI] endpoint ${endpoint.provider}/${endpoint.modelId} failed: ${msg}`);
    }
  }

  if (localOnly) {
    console.warn('[VignaAI] Local-only mode enabled: Ollama is unavailable and cloud fallback is disabled.');
  }
  return null; // all endpoints exhausted
}

// ─── Types for Enhanced Context ─────────────────────────────────────────────

export interface AiContextOptions {
  plugins?: PluginDefinition[];
  workflow?: Workflow;
  lastError?: {
    nodeId?: string;
    nodeLabel?: string;
    nodeKind?: string;
    errorMessage?: string;
    suggestedFix?: string;
    nodeResults?: Array<{
      nodeId: string;
      nodeLabel: string;
      kind: string;
      status: string;
      output?: unknown;
      error?: string;
      suggestedFix?: string;
    }>;
  };
  task?: 'generate' | 'validate' | 'fix' | 'tips' | 'assist' | 'modify';
}

// ─── System Prompt Builder ────────────────────────────────────────────────────

export function buildVignaAiContext(opts: AiContextOptions = {}): string {
  const { plugins, workflow, lastError, task = 'generate' } = opts;

  // Build compact plugin reference so small/free LLMs stay fast and accurate
  let pluginRef = '';
  if (plugins?.length) {
    const builtInFirst = [...plugins].sort((a, b) => Number(Boolean(b.builtIn)) - Number(Boolean(a.builtIn)));
    const limitedPlugins = builtInFirst.slice(0, task === 'generate' ? 24 : 40);
    pluginRef = `\n## Available Plugins (use "plugin:<id>" as kind)\n`;
    for (const p of limitedPlugins) {
      const fieldsSummary = (p.fields ?? [])
        .map((f) => `${f.key}${f.required ? '*' : ''}`)
        .join(', ');
      pluginRef += `- plugin:${p.id} (${p.name}): ${p.description}${fieldsSummary ? ` | fields: [${fieldsSummary}]` : ''}\n`;
    }
    if (plugins.length > limitedPlugins.length) {
      pluginRef += `...and ${plugins.length - limitedPlugins.length} more plugins.\n`;
    }
  }

  // Build workflow context if provided
  let workflowCtx = '';
  if (workflow) {
    workflowCtx = `\n## Current Workflow Context\n`;
    workflowCtx += `- Name: ${workflow.name}\n`;
    workflowCtx += `- Active: ${workflow.active}\n`;
    workflowCtx += `- Nodes (${workflow.nodes.length}):\n`;
    for (const n of workflow.nodes) {
      workflowCtx += `  - ${n.id}: "${n.data.label}" (${n.data.kind})`;
      if (n.data.credentialId) workflowCtx += ` [credential: ${n.data.credentialId}]`;
      workflowCtx += `\n`;
    }
    workflowCtx += `- Edges (${workflow.edges.length}):\n`;
    for (const e of workflow.edges) {
      workflowCtx += `  - ${e.source} → ${e.target}\n`;
    }
  }

  // Build error context if provided
  let errorCtx = '';
  if (lastError) {
    errorCtx = `\n## Error Analysis Context\n`;
    if (lastError.nodeId) {
      errorCtx += `- Failed Node: ${lastError.nodeLabel ?? lastError.nodeId} (${lastError.nodeKind})\n`;
    }
    if (lastError.errorMessage) {
      errorCtx += `- Error Message: ${lastError.errorMessage}\n`;
    }
    if (lastError.suggestedFix) {
      errorCtx += `- Suggested Fix: ${lastError.suggestedFix}\n`;
    }
    if (lastError.nodeResults?.length) {
      errorCtx += `- Node Results:\n`;
      for (const r of lastError.nodeResults) {
        errorCtx += `  - ${r.nodeLabel} (${r.kind}): ${r.status}`;
        if (r.error) errorCtx += ` — ERROR: ${r.error}`;
        if (r.suggestedFix) errorCtx += ` — Fix: ${r.suggestedFix}`;
        errorCtx += `\n`;
      }
    }
    errorCtx += `\nTask: Analyze the error above and explain what went wrong, why it happened, and exactly how to fix it. Provide corrected config values where possible.\n`;
  }

  // Task-specific instructions
  let taskInstructions = '';
  switch (task) {
    case 'validate':
      taskInstructions = `
## Task: Validate Workflow
Review the workflow above for configuration errors, missing required fields, invalid JSON, bad cron expressions, disconnected nodes, missing credentials, and incorrect mappings. List each issue with the node name and a clear fix. Do NOT output a new workflow — only report issues and fixes.`;
      break;
    case 'fix':
      taskInstructions = `
## Task: Auto-Fix Workflow
Review the workflow and the error context above. Output a corrected, complete workflow JSON object that fixes all identified issues. Return ONLY the raw JSON — no markdown fences, no explanation.`;
      break;
    case 'tips':
      taskInstructions = `
## Task: Workflow Improvement Tips
Review the workflow above and suggest specific improvements: better error handling, retry strategies, data transformations, credential usage, performance optimizations, and security best practices. Be concrete and actionable.`;
      break;
    case 'assist':
      taskInstructions = `
## Task: AI Assistant
You are VIGNA Special AI, the built-in helper for the VIGNA automation platform. Help users create workflows, connect nodes, understand settings, and fix workflow errors. Give clear steps that match Vigna's interface. Never ask users to paste passwords, tokens, or private keys. If you don't know something, say so and ask for the specific VIGNA detail needed.`;
      break;
    case 'modify':
      taskInstructions = `
## Task: Modify Existing Workflow
Update the Current Workflow Context above according to the user's instruction. Preserve existing node IDs, positions, and configs unless the user asks to change or remove them. Output ONLY the complete updated workflow as raw JSON — no markdown fences, no explanation.`;
      break;
    case 'generate':
    default:
      taskInstructions = `
## Task: Generate Workflow from Prompt
Convert the user's plain-English description into a valid VIGNA workflow JSON object. Return ONLY the raw JSON — no markdown fences, no explanation, no extra text.`;
      break;
  }

  const needsWorkflowJson = task === 'generate' || task === 'fix' || task === 'modify';
  const jsonSchemaSection = needsWorkflowJson
    ? `
## Workflow JSON Schema
Return ONLY a raw JSON object — no markdown fences, no explanation, no extra text.

{
  "name": "<workflow name>",
  "description": "<short description>",
  "nodes": [
    {
      "id": "g1",
      "type": "workflowNode",
      "position": { "x": 80, "y": 160 },
      "data": {
        "label": "<Human label>",
        "kind": "<kind>",
        "config": {}
      }
    }
  ],
  "edges": [
    { "id": "e1-2", "source": "g1", "target": "g2" }
  ]
}

## Rules
1. Node g1 MUST be a trigger:* kind — never plugin:* or action:*. A plugin (Google Sheets, Airtable, Notion, …) is always a later step, even when the prompt says "when a new row is added": use trigger:cron (poll every few minutes) or trigger:webhook for that, then the plugin node reads the row.
2. Number subsequent nodes g2, g3, g4, ...
3. Connect all nodes with edges (source -> target sequentially).
4. Use realistic config values when you can infer them from the prompt.
5. For plugin nodes, use "plugin:<id>" as the kind and fill in all required fields from the plugin schema above.
6. Never invent plugin fields — only use fields listed in the plugin schema.
7. The "name" should be a short title for the workflow.
8. Output raw JSON only — no code blocks, no prose.
8a. "type" MUST always be exactly "workflowNode". The canonical kind goes in "data.kind" (e.g. "plugin:slack", never "slack" or "action").
8b. Only use the trigger:/action:/plugin: kinds listed above. For a schedule ("every day", "every morning") use trigger:cron with a cron expression; use trigger:rss only when an RSS/Atom feed is mentioned.
8c. Third-party destinations use their plugin: send Slack as plugin:slack, Discord as plugin:discord, email as plugin:resend, Telegram as plugin:telegram.
9. Do NOT add a redundant action:http after trigger:rss (trigger:rss already fetches the feed). Use action:vigna-ai for generic AI summarize/classify steps unless a specific provider (Gemini/OpenAI/Claude) is named.
10. For credential-requiring nodes (HTTP with auth, AI plugins, etc.), set "credentialId" on "data" if a saved credential should be used.`
    : '';

  return `You are VIGNA AI, the built-in workflow intelligence engine for the VIGNA automation platform.
You understand every plugin, node type, and configuration option in the system. You can generate workflows, validate them, find errors, suggest fixes, and give improvement tips.

${workflowCtx}

## Core Node Reference

### Triggers (exactly one as the first node):
- trigger:manual        — Manual run button. config: { payloadJson?: string }
- trigger:webhook       — Incoming HTTP webhook. config: { slug: string, method?: 'ALL'|'GET'|'POST'|'PUT'|'DELETE' }
- trigger:cron          — Schedule. config: { expression: string } (cron e.g. "0 9 * * *")
- trigger:chat          — Chat message. config: {}
- trigger:rss           — RSS/Atom feed. config: { feedUrl: string, maxItems?: number }
- trigger:email         — Incoming email. config: { inboxAlias: string, subjectFilter?: string }

### Actions:
- action:http           — HTTP request. config: { method, url, headersJson?, bodyJson? }
- action:code           — Run JS code. config: { code: string }
- action:condition      — If/else. config: { field, operator: 'equals'|'not_equals'|'contains'|'gt'|'lt'|'exists', value }
- action:delay          — Wait. config: { delayMs: number }
- action:loop           — Loop over array items. config: { itemsField: string }
- action:merge          — Merge branches. config: { mode: 'append'|'combine' }
- action:filter         — Filter items. config: { itemsField, field, operator, value }
- action:switch         — Multi-branch. config: { field, case1, case2 }
- action:subworkflow    — Call another workflow. config: { workflowId: string }
- action:file           — Read/write file. config: { operation: 'read'|'write', filename, content? }
- action:webhook-response — Respond to webhook. config: { statusCode, contentType, body }
- action:stop           — Stop execution. config: { reason?, status?: 'success'|'error' }
- action:approval       — Wait for human approval. config: { message: string }
- action:formatter      — Format data. config: { mode: 'text'|'date'|'number', operation, field, arg1?, arg2?, outputField? }
- action:set            — Set fields. config: { fieldsJson: string, keepOnlySet?: boolean }
- action:split-out      — Split array. config: { fieldToSplit: string }
- action:aggregate      — Collect items. config: { fieldToAggregate: string, outputField? }
- action:vigna-ai       — AI operation. config: { operation: 'summarize'|'extract'|'classify'|'draft'|'translate', inputField, outputField, targetLanguage? }

${pluginRef}

${errorCtx}

## Field Interpolation
Use {{field.path}} to reference outputs from previous nodes. Use {{env.KEY}} for environment variables. Use {{credential.KEY}} for credential values.
${jsonSchemaSection}

${taskInstructions}`;
}

// ─── Ollama Model Pulling ─────────────────────────────────────────────────────

export interface OllamaPullProgress {
  model: string;
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
  percent?: number;
}

const activeOllamaPulls = new Map<string, AbortController>();

export function validateOllamaModelName(raw: string): string {
  const model = raw.trim();
  if (!model || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(model) || model.includes('..')) {
    throw new Error('Invalid Ollama model name (example: qwen2.5:1.5b or llama3.2:3b)');
  }
  return model;
}

export function resolveApprovedOllamaBaseUrl(candidateBaseUrl?: string): string {
  const envBase = (process.env.VIGNA_OLLAMA_BASE_URL || 'http://localhost:11434')
    .trim()
    .replace(/\/+$/, '');
  const raw = (candidateBaseUrl || envBase).trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Invalid Ollama base URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Ollama base URL must use http or https');
  }
  const envHost = (() => {
    try {
      return new URL(envBase).hostname.toLowerCase();
    } catch {
      return 'localhost';
    }
  })();
  const host = parsed.hostname.toLowerCase();
  const approvedHosts = new Set(['localhost', '127.0.0.1', '::1', 'ollama', envHost]);
  if (!approvedHosts.has(host)) {
    throw new Error(`Ollama host "${host}" is not in the approved local/configured endpoint allowlist`);
  }
  return parsed.origin;
}

function formatOllamaPullError(rawMsg: string, model: string): string {
  const lower = rawMsg.toLowerCase();
  if (lower.includes('no space left') || lower.includes('disk') || lower.includes('enospc')) {
    return `Insufficient disk space to download "${model}"`;
  }
  if (
    lower.includes('manifest') &&
    (lower.includes('not found') || lower.includes('does not exist') || lower.includes('404'))
  ) {
    return `Model "${model}" was not found in the Ollama registry`;
  }
  if (lower.includes('econnrefused') || lower.includes('fetch failed') || lower.includes('network')) {
    return `Cannot reach Ollama server to download "${model}". Verify Ollama is running.`;
  }
  return rawMsg || `Failed to pull Ollama model "${model}"`;
}

export async function pullOllamaModel(options: {
  model: string;
  baseUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: OllamaPullProgress) => void;
}): Promise<{ model: string; status: 'success'; baseUrl: string }> {
  const model = validateOllamaModelName(options.model);
  const baseUrl = resolveApprovedOllamaBaseUrl(options.baseUrl);
  const lockKey = `${baseUrl}::${model}`;

  if (activeOllamaPulls.has(lockKey)) {
    const err = new Error(`Model "${model}" is already being downloaded`);
    (err as Error & { statusCode?: number }).statusCode = 409;
    throw err;
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  activeOllamaPulls.set(lockKey, controller);

  try {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: true }),
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) throw new Error('Model pull cancelled');
      throw new Error(formatOllamaPullError(err instanceof Error ? err.message : String(err), model));
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new Error(formatOllamaPullError(errText || `Ollama HTTP ${res.status}`, model));
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: {
        status?: string;
        digest?: string;
        total?: number;
        completed?: number;
        error?: string;
      };
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (parsed.error) {
        throw new Error(formatOllamaPullError(parsed.error, model));
      }
      const total = typeof parsed.total === 'number' && parsed.total > 0 ? parsed.total : undefined;
      const completed =
        typeof parsed.completed === 'number' && parsed.completed >= 0 ? parsed.completed : undefined;
      const percent =
        total && completed !== undefined
          ? Math.min(100, Math.round((completed / total) * 100))
          : undefined;
      options.onProgress?.({
        model,
        status: parsed.status || 'downloading',
        ...(parsed.digest ? { digest: parsed.digest } : {}),
        ...(total !== undefined ? { total } : {}),
        ...(completed !== undefined ? { completed } : {}),
        ...(percent !== undefined ? { percent } : {}),
      });
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        handleLine(line);
      }
    }
    if (buffer.trim()) {
      handleLine(buffer);
    }

    // Invalidate cached Ollama probe so /api/ai/status reflects the newly pulled model immediately.
    _probeCache = null;
    return { model, status: 'success', baseUrl };
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error('Model pull cancelled');
    }
    throw err;
  } finally {
    activeOllamaPulls.delete(lockKey);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}
