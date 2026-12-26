import type { PluginDefinition, Workflow, WorkflowEdge, WorkflowNode } from '@automate/shared';
import { runVignaAiChat, buildVignaAiContext } from './vignaAi.js';

const X_STEP = 300;
const Y_STEP = 170;

export function generateWorkflowFromPrompt(
  prompt: string
): Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> {
  const lower = prompt.toLowerCase();
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];

  // 1. Determine Trigger
  let triggerNode: WorkflowNode;
  if (/\b(rss|feed)\b/.test(lower)) {
    triggerNode = {
      id: 'g1',
      type: 'workflowNode',
      position: { x: 80, y: 160 },
      data: {
        label: 'RSS Feed Trigger',
        kind: 'trigger:rss',
        config: { feedUrl: 'https://example.com/feed.xml', maxItems: 5 },
      },
    };
  } else if (/\b(email|inbox)\b/.test(lower)) {
    triggerNode = {
      id: 'g1',
      type: 'workflowNode',
      position: { x: 80, y: 160 },
      data: {
        label: 'Email Trigger',
        kind: 'trigger:email',
        config: { inboxAlias: 'inbox', subjectFilter: '' },
      },
    };
  } else if (
    /\b(cron|every|schedule|daily|morning|hourly|weekly)\b/.test(lower)
  ) {
    const expr =
      /\b(daily|morning)\b/.test(lower)
        ? '0 9 * * *'
        : /\b(hourly)\b/.test(lower)
          ? '0 * * * *'
          : /\b(weekly)\b/.test(lower)
            ? '0 9 * * 1'
            : '*/5 * * * *';
    triggerNode = {
      id: 'g1',
      type: 'workflowNode',
      position: { x: 80, y: 160 },
      data: {
        label: expr === '0 9 * * *' ? 'Daily at 9 AM' : 'Every 5 Minutes',
        kind: 'trigger:cron',
        config: { expression: expr },
      },
    };
  } else if (/\b(webhook)\b/.test(lower)) {
    triggerNode = {
      id: 'g1',
      type: 'workflowNode',
      position: { x: 80, y: 160 },
      data: {
        label: 'Webhook Trigger',
        kind: 'trigger:webhook',
        config: { slug: 'incoming', method: 'POST' },
      },
    };
  } else if (/\b(chat|assistant|message)\b/.test(lower)) {
    triggerNode = {
      id: 'g1',
      type: 'workflowNode',
      position: { x: 80, y: 160 },
      data: {
        label: 'When chat message received',
        kind: 'trigger:chat',
        config: {},
      },
    };
  } else {
    triggerNode = {
      id: 'g1',
      type: 'workflowNode',
      position: { x: 80, y: 160 },
      data: {
        label: 'Manual Trigger',
        kind: 'trigger:manual',
        config: { payloadJson: '{\n  "message": "Hello from Automate"\n}' },
      },
    };
  }
  nodes.push(triggerNode);

  // 2. Determine middle & output steps in order of appearance
  const stepCandidates: Array<{ idx: number; node: Omit<WorkflowNode, 'position'> }> = [];

  const addIfFound = (
    keywords: string[] | RegExp,
    node: Omit<WorkflowNode, 'position'>
  ) => {
    let bestIdx = -1;
    const kws = Array.isArray(keywords) ? keywords : [keywords.source];
    for (const kw of kws) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const match = new RegExp(`\\b${escaped}\\b`, 'i').exec(lower);
      if (match && (bestIdx === -1 || match.index < bestIdx)) {
        bestIdx = match.index;
      }
    }
    if (bestIdx !== -1) {
      stepCandidates.push({ idx: bestIdx, node });
    }
  };

  const isYouTube = /\byoutube\b/i.test(lower);
  if (isYouTube) {
    addIfFound(['youtube', 'fetch', 'api'], {
      id: 'g-youtube',
      type: 'workflowNode',
      data: {
        label: 'YouTube',
        kind: 'plugin:youtube',
        config: {
          action: 'latest_videos',
          target: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
          apiKey: '',
          maxResults: 5,
        },
      },
    });
  } else if (triggerNode.data.kind !== 'trigger:rss' && /\b(fetch|api|http|url|endpoint)\b/.test(lower)) {
    stepCandidates.push({
      idx: lower.search(/\bfetch|\bapi|\bhttp|\burl|\bendpoint/),
      node: {
        id: 'g-http',
        type: 'workflowNode',
        data: {
          label: 'HTTP Request',
          kind: 'action:http',
          config: {
            method: 'GET',
            url: 'https://jsonplaceholder.typicode.com/todos/1',
            headersJson: '{}',
            bodyJson: '',
          },
        },
      },
    });
  }

  if (/\b(filter|keep|only)\b/.test(lower)) {
    addIfFound(['filter', 'keep', 'only'], {
      id: 'g-filter',
      type: 'workflowNode',
      data: {
        label: 'Filter Items',
        kind: 'action:filter',
        config: { itemsField: 'items', field: 'active', operator: 'equals', value: 'true' },
      },
    });
  }

  if (/\b(loop|for each|for each item|iterate)\b/.test(lower)) {
    addIfFound(['loop', 'for each', 'iterate'], {
      id: 'g-loop',
      type: 'workflowNode',
      data: {
        label: 'Loop Over Items',
        kind: 'action:loop',
        config: { itemsField: 'items' },
      },
    });
  }

  // AI / LLM steps (provider chosen by keyword; fallback Gemini)
  const aiProvider = (() => {
    if (/\bollama\b/.test(lower)) return 'ollama';
    if (/\b(openai|chatgpt|gpt)\b/.test(lower)) return 'openai';
    if (/\b(claude|anthropic)\b/.test(lower)) return 'anthropic';
    return 'gemini';
  })();

  const wantsAI =
    /\b(summarize|summary|ai|llm|gemini|claude|openai|gpt|ollama|anthropic|rewrite|draft|generate text)\b/.test(
      lower
    );
  if (wantsAI) {
    const aiNode =
      aiProvider === 'ollama'
        ? {
            id: 'g-ollama',
            type: 'workflowNode',
            data: {
              label: 'Ollama (Local AI)',
              kind: 'plugin:ollama',
              config: {
                baseUrl: 'http://localhost:11434',
                model: 'qwen2.5:1.5b',
                prompt: '{{body}}',
              },
            },
          }
        : aiProvider === 'openai'
          ? {
              id: 'g-openai',
              type: 'workflowNode',
              data: {
                label: 'OpenAI / ChatGPT',
                kind: 'plugin:openai',
                config: { model: 'gpt-4o-mini', apiKey: '', prompt: '{{body}}' },
              },
            }
          : aiProvider === 'anthropic'
            ? {
                id: 'g-claude',
                type: 'workflowNode',
                data: {
                  label: 'Anthropic Claude',
                  kind: 'plugin:anthropic',
                  config: {
                    model: 'claude-sonnet-4-20250514',
                    apiKey: '',
                    prompt: '{{body}}',
                  },
                },
              }
            : {
                id: 'g-gemini',
                type: 'workflowNode',
                data: {
                  label: 'Google Gemini',
                  kind: 'plugin:gemini',
                  config: {
                    model: 'gemini-2.5-flash',
                    apiKey: '',
                    systemPrompt: 'Summarize clearly and concisely.',
                    prompt: '{{body}}',
                  },
                },
              };
    stepCandidates.push({
      idx: lower.search(/\bsummarize|\bsummary|\bai\b|\bllm\b|\bgemini|\bclaude|\bopenai|\bgpt|\bollama|\banthropic|\brewrite|\bdraft|\bgenerate text/),
      node: aiNode as Omit<WorkflowNode, 'position'>,
    });
  }

  if (/\b(discord)\b/.test(lower)) {
    addIfFound(['discord'], {
      id: 'g-discord',
      type: 'workflowNode',
      data: {
        label: 'Discord Webhook',
        kind: 'plugin:discord',
        config: { webhookUrl: '', username: 'Automate Bot', content: '{{reply}}' },
      },
    });
  }

  if (/\b(slack)\b/.test(lower)) {
    addIfFound(['slack'], {
      id: 'g-slack',
      type: 'workflowNode',
      data: {
        label: 'Slack Webhook',
        kind: 'plugin:slack',
        config: { webhookUrl: '', text: '{{reply}}' },
      },
    });
  }

  if (/\b(telegram)\b/.test(lower)) {
    addIfFound(['telegram'], {
      id: 'g-telegram',
      type: 'workflowNode',
      data: {
        label: 'Telegram Bot',
        kind: 'plugin:telegram',
        config: { botToken: '', chatId: '', text: '{{reply}}' },
      },
    });
  }

  if (/\b(email|resend|send mail)\b/.test(lower)) {
    addIfFound(['email', 'resend', 'send mail'], {
      id: 'g-resend',
      type: 'workflowNode',
      data: {
        label: 'Email (Resend)',
        kind: 'plugin:resend',
        config: {
          apiKey: '',
          from: 'Automate <onboarding@resend.dev>',
          to: '',
          subject: 'Automation Update',
          html: '<p>{{reply}}</p>',
        },
      },
    });
  }

  if (/\b(file|save|csv|json|write)\b/.test(lower)) {
    addIfFound(['file', 'save', 'csv', 'json', 'write'], {
      id: 'g-file',
      type: 'workflowNode',
      data: {
        label: 'Write File',
        kind: 'action:file',
        config: { operation: 'write', filename: 'output.json', content: '{{reply}}' },
      },
    });
  }

  if (/\b(condition|if|branch|route)\b/.test(lower)) {
    addIfFound(['condition', 'if', 'branch', 'route'], {
      id: 'g-condition',
      type: 'workflowNode',
      data: {
        label: 'Condition (If)',
        kind: 'action:condition',
        config: { field: 'status', operator: 'equals', value: '200' },
      },
    });
  }

  if (/\b(delay|wait|pause)\b/.test(lower)) {
    addIfFound(['delay', 'wait', 'pause'], {
      id: 'g-delay',
      type: 'workflowNode',
      data: {
        label: 'Delay',
        kind: 'action:delay',
        config: { delayMs: 1000 },
      },
    });
  }

  if (/\b(merge|combine|join)\b/.test(lower)) {
    addIfFound(['merge', 'combine', 'join'], {
      id: 'g-merge',
      type: 'workflowNode',
      data: {
        label: 'Merge',
        kind: 'action:merge',
        config: { mode: 'append' },
      },
    });
  }

  stepCandidates.sort((a, b) => a.idx - b.idx);

  // De-duplicate by node id (keep first occurrence)
  const seenIds = new Set<string>();
  const uniqueSteps = stepCandidates.filter((c) => {
    if (seenIds.has(c.node.id)) return false;
    seenIds.add(c.node.id);
    return true;
  });

  let row = 0;
  let prevId = triggerNode.id;
  uniqueSteps.forEach((item, i) => {
    const y = 160 + (row % 3) * Y_STEP;
    row += 1;
    const node: WorkflowNode = {
      ...item.node,
      position: { x: 80 + (i + 1) * X_STEP, y },
    };
    nodes.push(node);
    edges.push({
      id: `eg-${prevId}-${node.id}`,
      source: prevId,
      target: node.id,
    });
    prevId = node.id;
  });

  const cleanTitle = prompt.trim().slice(0, 42) || 'Generated Workflow';
  return {
    name: cleanTitle.length < prompt.trim().length ? `${cleanTitle}...` : cleanTitle,
    description: prompt.trim(),
    active: false,
    nodes,
    edges,
  };
}

// ─── AI-powered generation (with rule-based fallback) ─────────────────────────

function extractJsonObject(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start !== -1 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}

const TRIGGER_KINDS = new Set([
  'trigger:manual',
  'trigger:webhook',
  'trigger:cron',
  'trigger:chat',
  'trigger:rss',
  'trigger:email',
]);

const ACTION_KINDS = new Set([
  'action:http',
  'action:code',
  'action:condition',
  'action:delay',
  'action:loop',
  'action:merge',
  'action:filter',
  'action:switch',
  'action:subworkflow',
  'action:file',
  'action:webhook-response',
  'action:stop',
  'action:approval',
  'action:formatter',
  'action:set',
  'action:split-out',
  'action:aggregate',
  'action:vigna-ai',
]);

/** Kinds small models invent, mapped to the real node that implements them. */
const MODEL_KIND_ALIASES: Record<string, string> = {
  slack: 'plugin:slack',
  'slack-post': 'plugin:slack',
  'post-to-slack': 'plugin:slack',
  'send-slack': 'plugin:slack',
  'slack-message': 'plugin:slack',
  discord: 'plugin:discord',
  'discord-post': 'plugin:discord',
  'post-to-discord': 'plugin:discord',
  'send-discord': 'plugin:discord',
  telegram: 'plugin:telegram',
  'send-telegram': 'plugin:telegram',
  email: 'plugin:resend',
  'send-email': 'plugin:resend',
  'email-send': 'plugin:resend',
  mail: 'plugin:resend',
  http: 'action:http',
  'http-request': 'action:http',
  fetch: 'action:http',
  request: 'action:http',
  'api-call': 'action:http',
  code: 'action:code',
  js: 'action:code',
  javascript: 'action:code',
  condition: 'action:condition',
  if: 'action:condition',
  branch: 'action:condition',
  delay: 'action:delay',
  wait: 'action:delay',
  sleep: 'action:delay',
  loop: 'action:loop',
  foreach: 'action:loop',
  filter: 'action:filter',
  merge: 'action:merge',
  switch: 'action:switch',
  file: 'action:file',
  'write-file': 'action:file',
  'read-file': 'action:file',
  stop: 'action:stop',
  end: 'action:stop',
  respond: 'action:webhook-response',
  ai: 'action:vigna-ai',
  llm: 'action:vigna-ai',
  summarize: 'action:vigna-ai',
};

/** Resolve a model-declared kind to a real one, or null when it is unusable. */
function resolveNodeKind(value: string, knownPluginIds?: Set<string>): string | null {
  const kind = value.trim().toLowerCase();
  if (!kind) return null;
  if (TRIGGER_KINDS.has(kind) || ACTION_KINDS.has(kind)) return kind;
  if (kind.startsWith('plugin:')) {
    if (!knownPluginIds) return kind;
    const id = kind.slice('plugin:'.length);
    if (knownPluginIds.has(id)) return kind;
    // Tolerate spelling drift such as plugin:googleSheets / plugin:Google-Sheets.
    const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const match = [...knownPluginIds].find((pluginId) => squash(pluginId) === squash(id));
    return match ? `plugin:${match}` : null;
  }
  // Accept a wrong-family prefix, e.g. "action:email" -> plugin:resend.
  const prefixed = /^(?:trigger|action|plugin):(.+)$/.exec(kind);
  const alias = MODEL_KIND_ALIASES[kind] ?? (prefixed ? MODEL_KIND_ALIASES[prefixed[1]] : undefined);
  if (!alias) return null;
  if (alias.startsWith('plugin:') && knownPluginIds) {
    return knownPluginIds.has(alias.slice('plugin:'.length)) ? alias : null;
  }
  return alias;
}

function normalizeGeneratedWorkflow(
  parsed: {
    name?: unknown;
    description?: unknown;
    nodes?: unknown[];
    edges?: unknown[];
  },
  prompt: string,
  knownPluginIds?: Set<string>
): Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> | null {
  if (!Array.isArray(parsed.nodes) || parsed.nodes.length === 0) return null;

  const nodes: WorkflowNode[] = [];
  for (let i = 0; i < parsed.nodes.length; i++) {
    const raw = parsed.nodes[i] as Partial<WorkflowNode> & {
      data?: Partial<WorkflowNode['data']>;
    };
    const declaredKind = typeof raw?.data?.kind === 'string' ? raw.data.kind.trim() : '';
    const declaredType = typeof raw?.type === 'string' ? raw.type.trim() : '';
    // Small models often put the category ("action") in data.kind and the real
    // kind ("action:vigna-ai") in node.type, or invent names like
    // "action:post-to-slack". Resolve both to a real node, or reject the reply.
    const kind =
      resolveNodeKind(declaredKind, knownPluginIds) ??
      resolveNodeKind(declaredType, knownPluginIds);
    if (!kind) return null;

    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `g${i + 1}`;
    const label =
      typeof raw.data?.label === 'string' && raw.data.label.trim()
        ? raw.data.label.trim()
        : kind;
    const posX =
      typeof raw.position?.x === 'number' && Number.isFinite(raw.position.x)
        ? raw.position.x
        : 80 + i * X_STEP;
    const posY =
      typeof raw.position?.y === 'number' && Number.isFinite(raw.position.y)
        ? raw.position.y
        : 160;
    const config =
      raw.data?.config && typeof raw.data.config === 'object' && !Array.isArray(raw.data.config)
        ? ({ ...raw.data.config } as Record<string, unknown>)
        : {};
    // Some model replies emit these as objects; the node configs expect JSON
    // strings, so stringify before they reach validation or execution.
    for (const key of ['headersJson', 'bodyJson', 'payloadJson', 'fieldsJson']) {
      const value = config[key];
      if (value !== undefined && value !== null && typeof value !== 'string') {
        try {
          config[key] = JSON.stringify(value);
        } catch {
          delete config[key];
        }
      }
    }

    nodes.push({
      id,
      type: 'workflowNode',
      position: { x: posX, y: posY },
      data: {
        label,
        kind: kind as WorkflowNode['data']['kind'],
        config,
        ...(typeof raw.data?.credentialId === 'string' && raw.data.credentialId
          ? { credentialId: raw.data.credentialId }
          : {}),
      },
    });
  }

  // A workflow must start at a trigger node, otherwise it can never run.
  if (!nodes[0].data.kind.startsWith('trigger:')) return null;

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: WorkflowEdge[] = [];
  if (Array.isArray(parsed.edges)) {
    for (let idx = 0; idx < parsed.edges.length; idx++) {
      const edge = parsed.edges[idx] as Partial<WorkflowEdge>;
      const source = typeof edge?.source === 'string' ? edge.source : '';
      const target = typeof edge?.target === 'string' ? edge.target : '';
      if (!nodeIds.has(source) || !nodeIds.has(target)) continue;
      edges.push({
        id: typeof edge.id === 'string' && edge.id.trim() ? edge.id : `eg-${idx + 1}`,
        source,
        target,
        ...(typeof edge.sourceHandle === 'string' ? { sourceHandle: edge.sourceHandle } : {}),
        ...(typeof edge.targetHandle === 'string' ? { targetHandle: edge.targetHandle } : {}),
      });
    }
  }

  // Ensure sequential wiring if the model omitted valid edges across multiple nodes
  if (edges.length === 0 && nodes.length > 1) {
    for (let i = 0; i < nodes.length - 1; i++) {
      edges.push({
        id: `eg-${nodes[i].id}-${nodes[i + 1].id}`,
        source: nodes[i].id,
        target: nodes[i + 1].id,
      });
    }
  }

  const cleanTitle = prompt.trim().slice(0, 42) || 'Generated Workflow';
  const fallbackTitle =
    cleanTitle.length < prompt.trim().length ? `${cleanTitle}...` : cleanTitle;

  return {
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : fallbackTitle,
    description:
      typeof parsed.description === 'string' && parsed.description.trim()
        ? parsed.description.trim()
        : prompt.trim(),
    active: false,
    nodes,
    edges,
  };
}

/**
 * Parse and normalize a workflow JSON object from raw LLM output.
 */
export function parseWorkflowFromAiText(
  aiText: string,
  fallbackPrompt = 'Workflow',
  knownPluginIds?: Set<string>
): Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> | null {
  try {
    const json = extractJsonObject(aiText);
    const parsed = JSON.parse(json) as {
      name?: unknown;
      description?: unknown;
      nodes?: unknown[];
      edges?: unknown[];
    };
    return normalizeGeneratedWorkflow(parsed, fallbackPrompt, knownPluginIds);
  } catch {
    return null;
  }
}

/**
 * Generate a workflow using an LLM. If no model server is reachable or the
 * response cannot be parsed, falls back to `generateWorkflowFromPrompt`.
 */
export async function generateWorkflowWithAi(
  prompt: string,
  modelAlias?: string,
  plugins?: PluginDefinition[],
  credential?: { provider: 'gemini' | 'openai' | 'anthropic'; apiKey: string }
): Promise<Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>> {
  const systemPrompt = buildVignaAiContext({ plugins, task: 'generate' });
  const knownPluginIds = plugins ? new Set(plugins.map((p) => p.id)) : undefined;
  const firstTurn = [
    { role: 'system' as const, content: systemPrompt },
    { role: 'user' as const, content: prompt },
  ];

  let aiText: string | null = null;
  try {
    aiText = await runVignaAiChat(firstTurn, {
      modelAlias,
      timeoutMs: 90000,
      maxTokens: 2048,
      credential,
    });
  } catch {
    // unexpected error — fall through to rule-based
  }

  if (aiText) {
    const normalized = parseWorkflowFromAiText(aiText, prompt, knownPluginIds);
    if (normalized) {
      console.log('[VignaAI] generate: model produced the workflow');
      return normalized;
    }
    console.warn(
      '[VignaAI] generate: model reply could not be parsed as a workflow; reply head:',
      JSON.stringify(aiText.slice(0, 1500))
    );

    // Small models sometimes emit broken JSON or start with a plugin node.
    // One corrective retry is much cheaper than discarding the whole reply.
    try {
      const repaired = await runVignaAiChat(
        [
          ...firstTurn,
          { role: 'assistant' as const, content: aiText },
          {
            role: 'user' as const,
            content:
              'That reply was rejected: it was not valid JSON, or node g1 was not a trigger:* kind. Reply again with ONLY raw JSON (no prose, no code fence), valid JSON syntax, and node g1 as trigger:manual, trigger:webhook or trigger:cron.',
          },
        ],
        { modelAlias, timeoutMs: 90000, maxTokens: 2048, credential, temperature: 0.1 }
      );
      const repairedWorkflow = repaired
        ? parseWorkflowFromAiText(repaired, prompt, knownPluginIds)
        : null;
      if (repairedWorkflow) {
        console.log('[VignaAI] generate: model produced the workflow after one retry');
        return repairedWorkflow;
      }
    } catch {
      // fall through to rule-based
    }
  }

  // Fallback: instant rule-based generation
  console.warn('[VignaAI] generate: fell back to the rule-based generator');
  return generateWorkflowFromPrompt(prompt);
}

// ─── AI-powered modification (with deterministic fallback) ───────────────────

export function modifyWorkflowFromInstruction(
  workflow: Workflow,
  instruction: string
): Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> {
  const lower = instruction.toLowerCase();
  const nodes = workflow.nodes.map((n) => ({ ...n, position: { ...n.position }, data: { ...n.data } }));
  const edges = workflow.edges.map((e) => ({ ...e }));

  const candidates: Array<{ pattern: RegExp; label: string; kind: WorkflowNode['data']['kind']; config: Record<string, unknown> }> = [
    { pattern: /\b(slack)\b/, label: 'Send to Slack', kind: 'plugin:slack', config: { channel: '#general', text: '{{summary}}' } },
    { pattern: /\b(discord)\b/, label: 'Post to Discord', kind: 'plugin:discord', config: { message: '{{summary}}' } },
    { pattern: /\b(telegram)\b/, label: 'Send Telegram', kind: 'plugin:telegram', config: { text: '{{summary}}' } },
    { pattern: /\b(email|resend|mail)\b/, label: 'Send Email', kind: 'plugin:resend', config: { to: 'team@example.com', subject: 'Workflow Update', body: '{{summary}}' } },
    { pattern: /\b(filter)\b/, label: 'Filter Items', kind: 'action:filter', config: { itemsField: 'items', field: 'status', operator: 'equals', value: 'active' } },
    { pattern: /\b(delay|wait)\b/, label: 'Wait 5s', kind: 'action:delay', config: { delayMs: 5000 } },
    { pattern: /\b(approval|approve)\b/, label: 'Human Approval', kind: 'action:approval', config: { message: 'Approve to continue workflow?' } },
    { pattern: /\b(summarize|ai|classify)\b/, label: 'VIGNA AI Step', kind: 'action:vigna-ai', config: { operation: 'summarize', inputField: 'data', outputField: 'summary' } },
  ];

  let prevId = nodes[nodes.length - 1]?.id;
  let lastX = nodes[nodes.length - 1]?.position.x ?? 80;
  const lastY = nodes[nodes.length - 1]?.position.y ?? 160;
  let added = 0;

  for (const cand of candidates) {
    if (!cand.pattern.test(lower)) continue;
    added += 1;
    lastX += X_STEP;
    const newId = `m${Date.now().toString(36).slice(-4)}_${added}`;
    nodes.push({
      id: newId,
      type: 'workflowNode',
      position: { x: lastX, y: lastY },
      data: {
        label: cand.label,
        kind: cand.kind,
        config: cand.config,
      },
    });
    if (prevId) {
      edges.push({ id: `em-${prevId}-${newId}`, source: prevId, target: newId });
    }
    prevId = newId;
  }

  return {
    name: workflow.name,
    description: workflow.description,
    folder: workflow.folder,
    errorWorkflowId: workflow.errorWorkflowId,
    active: workflow.active,
    nodes,
    edges,
  };
}

export async function modifyWorkflowWithAi(
  workflow: Workflow,
  instruction: string,
  modelAlias?: string,
  plugins?: PluginDefinition[],
  credential?: { provider: 'gemini' | 'openai' | 'anthropic'; apiKey: string }
): Promise<{
  workflow: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>;
  usedAi: boolean;
}> {
  const systemPrompt = buildVignaAiContext({ plugins, workflow, task: 'modify' });

  let aiText: string | null = null;
  try {
    aiText = await runVignaAiChat(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: instruction },
      ],
      { modelAlias, timeoutMs: 90000, maxTokens: 2048, credential }
    );
  } catch {
    // fall through to deterministic modifier
  }

  if (aiText) {
    const knownPluginIds = plugins ? new Set(plugins.map((p) => p.id)) : undefined;
    const parsed = parseWorkflowFromAiText(aiText, workflow.name, knownPluginIds);
    if (parsed) {
      return {
        workflow: {
          ...parsed,
          folder: workflow.folder,
          errorWorkflowId: workflow.errorWorkflowId,
          active: workflow.active,
        },
        usedAi: true,
      };
    }
  }

  return {
    workflow: modifyWorkflowFromInstruction(workflow, instruction),
    usedAi: false,
  };
}
