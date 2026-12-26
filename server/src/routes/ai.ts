import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { PluginDefinition, Workflow } from '@automate/shared';
import {
  generateWorkflowWithAi,
  modifyWorkflowWithAi,
  parseWorkflowFromAiText,
} from '../generator.js';
import {
  buildVignaAiContext,
  getVignaAiConfig,
  isLocalOnlyAiMode,
  probeVignaAi,
  pullOllamaModel,
  resolveApprovedOllamaBaseUrl,
  runVignaAiChat,
  validateOllamaModelName,
  type AiContextOptions,
} from '../vignaAi.js';
import type { CredentialsStore } from '../credentials.js';
import { getRequestUserId } from '../http/requestAuth.js';
import { extractInlineSecrets } from '../secrets.js';
import { safeFetch } from '../urlGuard.js';
import type { RouteDeps } from './deps.js';

async function getVignaProviderCredential(
  credentialsStore: CredentialsStore,
  userId: string | undefined
): Promise<{ id: string; provider: 'gemini' | 'openai' | 'anthropic'; apiKey: string } | undefined> {
  try {
    const credential = (await credentialsStore.list(userId)).find(
      (item) =>
        ['gemini', 'openai', 'anthropic'].includes(item.provider) &&
        Boolean(item.data.apiKey?.trim())
    );
    if (!credential || !['gemini', 'openai', 'anthropic'].includes(credential.provider)) {
      return undefined;
    }
    return {
      id: credential.id,
      provider: credential.provider as 'gemini' | 'openai' | 'anthropic',
      apiKey: credential.data.apiKey,
    };
  } catch {
    return undefined;
  }
}

const aiUnavailableMessage = (): string =>
  isLocalOnlyAiMode()
    ? 'Local-only AI mode is enabled (VIGNA_AI_LOCAL_ONLY=true), but Ollama is unavailable.'
    : 'Vigna Special AI is unavailable right now.';

export interface AiRouteOptions {
  /** Shared limiter so a public instance cannot be drained through the AI routes. */
  aiRateLimiter?: RequestHandler;
}

export function aiRoutes(
  { storage, scheduler, pluginRegistry, credentialsStore, canAccessWorkflow, aiUsage, workspaces }: RouteDeps,
  { aiRateLimiter }: AiRouteOptions = {}
): Router {
  const router = Router();
  const aiLimit: RequestHandler[] = aiRateLimiter ? [aiRateLimiter] : [];

  const enabledPlugins = async (req: Request) =>
    (await pluginRegistry.listPlugins(getRequestUserId(req))).filter(
      (plugin) => plugin.enabled
    );

  /** Returns the user id, null for anonymous, or false after sending a 429. */
  const requireAiBudget = (req: Request, res: Response): string | null | false => {
    const userId = getRequestUserId(req);
    if (!userId) return null;
    const budget = aiUsage.snapshot(userId);
    if (!budget.allowed) {
      res.status(429).json({
        error: `Daily AI budget reached (${budget.tokensUsed}/${budget.tokenLimit} tokens, $${budget.costUsd.toFixed(2)}/$${budget.costLimitUsd.toFixed(2)}). Try again tomorrow or raise AI_DAILY_TOKEN_LIMIT.`,
      });
      return false;
    }
    return userId;
  };

  const recordAiUsage = (
    userId: string | null,
    provider: string,
    messages: Array<{ content: string }>,
    reply: string | null | undefined
  ) => {
    if (!userId || !reply) return;
    aiUsage.record({
      userId,
      provider,
      promptChars: messages.reduce((sum, message) => sum + message.content.length, 0),
      completionChars: reply.length,
    });
  };

  router.post('/api/workflows/generate', ...aiLimit, async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const model = req.body?.model ? String(req.body.model) : undefined;
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    const userId = getRequestUserId(req);
    if (userId) {
      const budget = aiUsage.snapshot(userId);
      if (!budget.allowed) {
        res.status(429).json({
          error: `Daily AI budget reached (${budget.tokensUsed}/${budget.tokenLimit} tokens). Try again tomorrow or raise AI_DAILY_TOKEN_LIMIT.`,
        });
        return;
      }
    }
    const availablePlugins = await enabledPlugins(req);
    const credential = await getVignaProviderCredential(credentialsStore, userId);
    const generated = await generateWorkflowWithAi(prompt, model, availablePlugins, credential);
    if (userId) {
      aiUsage.record({
        userId,
        provider: credential?.provider ?? 'vigna',
        promptChars: prompt.length,
        completionChars: JSON.stringify(generated).length,
      });
    }
    if (credential) {
      const modelKind = `plugin:${credential.provider}`;
      generated.nodes = generated.nodes.map((node) =>
        node.data.kind === modelKind
          ? { ...node, data: { ...node.data, credentialId: credential.id } }
          : node
      );
    }
    const { workflow: clean } = await extractInlineSecrets(
      { ...generated, userId } as Workflow,
      credentialsStore,
      pluginRegistry,
      userId
    );
    const saved = await storage.saveWorkflow({ ...clean, userId });
    scheduler.syncWorkflow(saved);
    res.status(201).json(saved);
  });

  router.get('/api/ai/status', async (req, res) => {
    const credential = await getVignaProviderCredential(
      credentialsStore,
      getRequestUserId(req)
    );
    const probe = await probeVignaAi();
    res.json({
      ...getVignaAiConfig(),
      configuredProvider: credential?.provider ?? null,
      reachable: probe.reachable,
      provider: probe.provider,
      activeModel: probe.model,
      installedModels: probe.installedModels,
      ...(probe.error ? { probeError: probe.error } : {}),
    });
  });

  router.post('/api/ai/assist', ...aiLimit, async (req, res) => {
    const { messages, model, workflowId, errorContext, task = 'assist' } = req.body as {
      messages?: Array<{ role: string; content: string }>;
      model?: string;
      workflowId?: string;
      errorContext?: AiContextOptions['lastError'];
      task?: 'assist' | 'validate' | 'fix' | 'tips';
    };
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'messages array is required' });
      return;
    }

    const budgetUser = requireAiBudget(req, res);
    if (budgetUser === false) return;

    let workflow: Workflow | undefined;
    if (workflowId) {
      workflow = await storage.getWorkflow(workflowId);
    }

    const context: AiContextOptions = {
      plugins: (await enabledPlugins(req)) as PluginDefinition[],
      workflow,
      lastError: errorContext,
      task,
    };
    const withSystem = [
      { role: 'system' as const, content: buildVignaAiContext(context) },
      ...messages.map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      })),
    ];
    const credential = await getVignaProviderCredential(
      credentialsStore,
      getRequestUserId(req)
    );
    const reply = await runVignaAiChat(withSystem, {
      modelAlias: model,
      credential,
      timeoutMs: 90000,
    });
    if (!reply) {
      res.status(503).json({
        error:
          'Vigna Special AI is unavailable right now. Check that Vigna’s AI service is running, then try again.',
      });
      return;
    }
    recordAiUsage(budgetUser, credential?.provider ?? 'vigna', withSystem, reply);
    res.json({ reply });
  });

  router.post('/api/ai/validate', ...aiLimit, async (req, res) => {
    const { workflowId, model } = req.body as { workflowId?: string; model?: string };
    if (!workflowId) {
      res.status(400).json({ error: 'workflowId is required' });
      return;
    }
    const workflow = await storage.getWorkflow(workflowId);
    if (!workflow) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }

    const budgetUser = requireAiBudget(req, res);
    if (budgetUser === false) return;

    const context: AiContextOptions = {
      plugins: (await enabledPlugins(req)) as PluginDefinition[],
      workflow,
      task: 'validate',
    };
    const withSystem = [
      { role: 'system' as const, content: buildVignaAiContext(context) },
      {
        role: 'user' as const,
        content:
          'Please validate this workflow and report any configuration errors, missing fields, invalid expressions, disconnected nodes, or other issues with clear fixes.',
      },
    ];
    const credential = await getVignaProviderCredential(
      credentialsStore,
      getRequestUserId(req)
    );
    const reply = await runVignaAiChat(withSystem, {
      modelAlias: model,
      credential,
      timeoutMs: 60000,
    });
    if (!reply) {
      res.status(503).json({ error: aiUnavailableMessage() });
      return;
    }
    recordAiUsage(budgetUser, credential?.provider ?? 'vigna', withSystem, reply);
    res.json({ reply, workflowId });
  });

  router.post('/api/ai/fix', ...aiLimit, async (req, res) => {
    const { workflowId, executionId, model } = req.body as {
      workflowId?: string;
      executionId?: string;
      model?: string;
    };
    if (!workflowId) {
      res.status(400).json({ error: 'workflowId is required' });
      return;
    }
    const workflow = await storage.getWorkflow(workflowId);
    if (!workflow) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }

    const budgetUser = requireAiBudget(req, res);
    if (budgetUser === false) return;

    let errorContext: AiContextOptions['lastError'] | undefined;
    if (executionId) {
      const exec = await storage.getExecution(executionId);
      if (exec) {
        errorContext = {
          nodeResults: exec.nodeResults.map((r) => ({
            nodeId: r.nodeId,
            nodeLabel: r.nodeLabel,
            kind: r.kind,
            status: r.status,
            output: r.output,
            error: r.error,
            suggestedFix: r.suggestedFix,
          })),
        };
        const failed = exec.nodeResults.find((r) => r.status === 'error');
        if (failed) {
          errorContext.nodeId = failed.nodeId;
          errorContext.nodeLabel = failed.nodeLabel;
          errorContext.nodeKind = failed.kind;
          errorContext.errorMessage = failed.error;
          errorContext.suggestedFix = failed.suggestedFix;
        }
      }
    }

    const context: AiContextOptions = {
      plugins: (await enabledPlugins(req)) as PluginDefinition[],
      workflow,
      lastError: errorContext,
      task: 'fix',
    };
    const withSystem = [
      { role: 'system' as const, content: buildVignaAiContext(context) },
      {
        role: 'user' as const,
        content:
          'This workflow failed during execution. Please analyze the errors and output a corrected, complete workflow JSON that fixes all issues. Return ONLY the raw JSON.',
      },
    ];
    const credential = await getVignaProviderCredential(
      credentialsStore,
      getRequestUserId(req)
    );
    const reply = await runVignaAiChat(withSystem, {
      modelAlias: model,
      credential,
      timeoutMs: 60000,
    });
    if (!reply) {
      res.status(503).json({ error: aiUnavailableMessage() });
      return;
    }
    recordAiUsage(budgetUser, credential?.provider ?? 'vigna', withSystem, reply);
    const fixedWorkflow = parseWorkflowFromAiText(reply, workflow.description || workflow.name);
    res.json({ reply, workflowId, ...(fixedWorkflow ? { fixedWorkflow } : {}) });
  });

  router.post('/api/ai/tips', ...aiLimit, async (req, res) => {
    const { workflowId, model } = req.body as { workflowId?: string; model?: string };
    if (!workflowId) {
      res.status(400).json({ error: 'workflowId is required' });
      return;
    }
    const workflow = await storage.getWorkflow(workflowId);
    if (!workflow) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }

    const budgetUser = requireAiBudget(req, res);
    if (budgetUser === false) return;

    const context: AiContextOptions = {
      plugins: (await enabledPlugins(req)) as PluginDefinition[],
      workflow,
      task: 'tips',
    };
    const withSystem = [
      { role: 'system' as const, content: buildVignaAiContext(context) },
      {
        role: 'user' as const,
        content:
          'Review this workflow and suggest specific improvements: error handling, retry strategies, data transformations, credential usage, performance, and security. Be concrete and actionable.',
      },
    ];
    const credential = await getVignaProviderCredential(
      credentialsStore,
      getRequestUserId(req)
    );
    const reply = await runVignaAiChat(withSystem, {
      modelAlias: model,
      credential,
      timeoutMs: 60000,
    });
    if (!reply) {
      res.status(503).json({ error: aiUnavailableMessage() });
      return;
    }
    recordAiUsage(budgetUser, credential?.provider ?? 'vigna', withSystem, reply);
    res.json({ reply, workflowId });
  });

  router.post('/api/ai/modify', ...aiLimit, async (req, res) => {
    const { workflowId, instruction, model } = req.body as {
      workflowId?: string;
      instruction?: string;
      model?: string;
    };
    if (!workflowId || !instruction?.trim()) {
      res.status(400).json({ error: 'workflowId and instruction are required' });
      return;
    }
    const workflow = await storage.getWorkflow(workflowId);
    if (!workflow || !canAccessWorkflow(workflow, getRequestUserId(req))) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }

    const budgetUser = requireAiBudget(req, res);
    if (budgetUser === false) return;

    const availablePlugins = await enabledPlugins(req);
    const credential = await getVignaProviderCredential(
      credentialsStore,
      getRequestUserId(req)
    );
    const result = await modifyWorkflowWithAi(
      workflow,
      instruction.trim(),
      model,
      availablePlugins as PluginDefinition[],
      credential
    );
    if (budgetUser) {
      aiUsage.record({
        userId: budgetUser,
        provider: credential?.provider ?? 'vigna',
        promptChars: instruction.length,
        completionChars: JSON.stringify(result.workflow).length,
      });
    }
    res.json({ workflowId, usedAi: result.usedAi, modifiedWorkflow: result.workflow });
  });

  router.get('/api/ai/usage', (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required to read AI usage' });
      return;
    }
    res.json(aiUsage.snapshot(userId));
  });

  router.get('/api/ai/models', async (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required to list provider models' });
      return;
    }
    const credentialId = String(req.query.credentialId || '').trim();
    if (!credentialId) {
      res.status(400).json({ error: 'credentialId query parameter is required' });
      return;
    }
    const workspaceIds = workspaces.listForUser(userId).map((w) => w.id);
    const cred = (await credentialsStore.list(userId, workspaceIds)).find(
      (c) => c.id === credentialId
    );
    if (!cred) {
      res.status(404).json({ error: 'Credential not found' });
      return;
    }

    const provider = cred.provider.replace(/^model-/, '');
    const apiKey = String(cred.data.apiKey || '').trim();
    if (!apiKey && provider !== 'ollama') {
      res.status(400).json({ error: 'Credential is missing apiKey' });
      return;
    }

    try {
      let models: Array<{ id: string; name: string; provider: string; description: string; contextLength: number }> = [];

      if (provider === 'gemini') {
        const r = await safeFetch(
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(apiKey)}`
        );
        const data = (await r.json()) as {
          models?: Array<{ name?: string; displayName?: string; description?: string; inputTokenLimit?: number }>;
          error?: { message?: string };
        };
        if (!r.ok) throw new Error(data.error?.message || `Gemini API error (${r.status})`);
        models = (data.models ?? []).map((m) => {
          const id = String(m.name || '').replace(/^models\//, '');
          return {
            id,
            name: m.displayName || id,
            provider,
            description: m.description || 'Google Gemini model',
            contextLength: Number(m.inputTokenLimit || 0),
          };
        });
      } else if (provider === 'anthropic') {
        const r = await safeFetch('https://api.anthropic.com/v1/models?limit=100', {
          headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        });
        const data = (await r.json()) as {
          data?: Array<{ id: string; display_name?: string }>;
          error?: { message?: string };
        };
        if (!r.ok) throw new Error(data.error?.message || `Anthropic API error (${r.status})`);
        models = (data.data ?? []).map((m) => ({
          id: m.id,
          name: m.display_name || m.id,
          provider,
          description: 'Anthropic Claude model',
          contextLength: 200000,
        }));
      } else if (provider === 'ollama') {
        const base = String(cred.data.baseUrl || process.env.VIGNA_OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/$/, '');
        const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(10_000) });
        const data = (await r.json()) as { models?: Array<{ name: string; details?: { parameter_size?: string } }> };
        if (!r.ok) throw new Error(`Ollama error (${r.status})`);
        models = (data.models ?? []).map((m) => ({
          id: m.name,
          name: m.name,
          provider,
          description: m.details?.parameter_size ? `Local Ollama (${m.details.parameter_size})` : 'Local Ollama model',
          contextLength: 32768,
        }));
      } else {
        const openAiUrls: Record<string, string> = {
          openai: 'https://api.openai.com/v1/models',
          nvidia: 'https://integrate.api.nvidia.com/v1/models',
          openrouter: 'https://openrouter.ai/api/v1/models',
          groq: 'https://api.groq.com/openai/v1/models',
          mistral: 'https://api.mistral.ai/v1/models',
          deepseek: 'https://api.deepseek.com/v1/models',
          'xai-grok': 'https://api.x.ai/v1/models',
          together: 'https://api.together.xyz/v1/models',
          fireworks: 'https://api.fireworks.ai/inference/v1/models',
          cerebras: 'https://api.cerebras.ai/v1/models',
          sambanova: 'https://api.sambanova.ai/v1/models',
          cohere: 'https://api.cohere.com/v1/models',
          huggingface: 'https://router.huggingface.co/v1/models',
          'alibaba-qwen': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models',
          moonshot: 'https://api.moonshot.ai/v1/models',
          'zhipu-glm': 'https://open.bigmodel.cn/api/paas/v4/models',
          minimax: 'https://api.minimaxi.chat/v1/models',
          'yi-01ai': 'https://api.01.ai/v1/models',
          baichuan: 'https://api.baichuan-ai.com/v1/models',
          ai21: 'https://api.ai21.com/studio/v1/models',
          novita: 'https://api.novita.ai/v3/openai/models',
          deepinfra: 'https://api.deepinfra.com/v1/openai/models',
          hyperbolic: 'https://api.hyperbolic.xyz/v1/models',
          featherless: 'https://api.featherless.ai/v1/models',
          lepton: 'https://llama3-70b.lepton.run/api/v1/models',
          upstage: 'https://api.upstage.ai/v1/solar/models',
        };
        const url = openAiUrls[provider];
        if (!url) {
          res.status(400).json({ error: `Unsupported model provider: ${provider}` });
          return;
        }
        const r = await safeFetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
        const raw = (await r.json()) as
          | Array<{ id: string; display_name?: string; description?: string; context_length?: number }>
          | { data?: Array<{ id: string; name?: string; description?: string; context_length?: number }>; error?: { message?: string } };
        if (!r.ok) {
          const msg = !Array.isArray(raw) ? raw.error?.message : undefined;
          throw new Error(msg || `${provider} API error (${r.status})`);
        }
        const list = Array.isArray(raw) ? raw : (raw.data ?? []);
        models = list.map((m) => ({
          id: m.id,
          name: ('name' in m && m.name) || ('display_name' in m && m.display_name) || m.id,
          provider,
          description: m.description || `${provider} model`,
          contextLength: Number(m.context_length || 0),
        }));
      }

      res.json({ count: models.length, provider, models });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/ai/chat', aiLimit[0], async (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required' });
      return;
    }
    const { credentialId, modelId, messages } = req.body as {
      credentialId?: string;
      modelId?: string;
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };
    if (!credentialId || !modelId || !Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'credentialId, modelId, and messages are required' });
      return;
    }
    const workspaceIds = workspaces.listForUser(userId).map((w) => w.id);
    const cred = (await credentialsStore.list(userId, workspaceIds)).find(
      (c) => c.id === credentialId
    );
    if (!cred) {
      res.status(404).json({ error: 'Credential not found' });
      return;
    }
    const provider = cred.provider.replace(/^model-/, '');
    const apiKey = String(cred.data.apiKey || '').trim();
    const lastPrompt = messages[messages.length - 1]?.content ?? '';

    try {
      let reply = '';
      if (provider === 'gemini') {
        const r = await safeFetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: messages.map((m) => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content }],
              })),
            }),
          }
        );
        const data = (await r.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string };
        };
        if (!r.ok) throw new Error(data.error?.message || `Gemini error (${r.status})`);
        reply = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      } else if (provider === 'anthropic') {
        const r = await safeFetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({ model: modelId, max_tokens: 1024, messages }),
        });
        const data = (await r.json()) as { content?: Array<{ text?: string }>; error?: { message?: string } };
        if (!r.ok) throw new Error(data.error?.message || `Anthropic error (${r.status})`);
        reply = data.content?.[0]?.text ?? '';
      } else {
        const baseUrls: Record<string, string> = {
          openai: 'https://api.openai.com/v1',
          nvidia: 'https://integrate.api.nvidia.com/v1',
          openrouter: 'https://openrouter.ai/api/v1',
          groq: 'https://api.groq.com/openai/v1',
          mistral: 'https://api.mistral.ai/v1',
          deepseek: 'https://api.deepseek.com/v1',
          'xai-grok': 'https://api.x.ai/v1',
          together: 'https://api.together.xyz/v1',
          perplexity: 'https://api.perplexity.ai',
          fireworks: 'https://api.fireworks.ai/inference/v1',
          cerebras: 'https://api.cerebras.ai/v1',
          sambanova: 'https://api.sambanova.ai/v1',
          huggingface: 'https://router.huggingface.co/v1',
          'alibaba-qwen': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
          moonshot: 'https://api.moonshot.ai/v1',
          'zhipu-glm': 'https://open.bigmodel.cn/api/paas/v4',
          minimax: 'https://api.minimaxi.chat/v1',
          'yi-01ai': 'https://api.01.ai/v1',
          baichuan: 'https://api.baichuan-ai.com/v1',
          ai21: 'https://api.ai21.com/studio/v1',
          novita: 'https://api.novita.ai/v3/openai',
          deepinfra: 'https://api.deepinfra.com/v1/openai',
          hyperbolic: 'https://api.hyperbolic.xyz/v1',
          featherless: 'https://api.featherless.ai/v1',
          lepton: 'https://llama3-70b.lepton.run/api/v1',
          upstage: 'https://api.upstage.ai/v1/solar',
        };
        const base = baseUrls[provider];
        if (!base) throw new Error(`Unsupported chat provider: ${provider}`);
        const r = await safeFetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: modelId, messages }),
        });
        const data = (await r.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          error?: { message?: string };
        };
        if (!r.ok) throw new Error(data.error?.message || `${provider} error (${r.status})`);
        reply = data.choices?.[0]?.message?.content ?? '';
      }

      aiUsage.record({
        userId,
        provider,
        promptChars: lastPrompt.length,
        completionChars: reply.length,
      });
      res.json({ reply });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/ai/models/pull', aiLimit[0], async (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required to install local models' });
      return;
    }

    const { model: rawModel, credentialId } = req.body as {
      model?: string;
      credentialId?: string;
    };

    let model: string;
    try {
      model = validateOllamaModelName(String(rawModel || ''));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid model name' });
      return;
    }

    let baseUrl: string;
    try {
      let credBase: string | undefined;
      if (credentialId) {
        const workspaceIds = workspaces.listForUser(userId).map((w) => w.id);
        const cred = (await credentialsStore.list(userId, workspaceIds)).find(
          (c) => c.id === credentialId
        );
        if (!cred) {
          res.status(404).json({ error: 'Credential not found' });
          return;
        }
        const provider = cred.provider.replace(/^model-/, '');
        if (provider !== 'ollama') {
          res.status(400).json({ error: 'Model pulling is only supported for local Ollama credentials' });
          return;
        }
        credBase = cred.data.baseUrl ? String(cred.data.baseUrl) : undefined;
      }
      baseUrl = resolveApprovedOllamaBaseUrl(credBase);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid Ollama endpoint' });
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const controller = new AbortController();
    let closed = false;
    req.on('close', () => {
      closed = true;
      controller.abort();
    });

    const sendEvent = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const result = await pullOllamaModel({
        model,
        baseUrl,
        signal: controller.signal,
        onProgress: (progress) => sendEvent('progress', progress),
      });
      const probe = await probeVignaAi(true);
      sendEvent('complete', {
        ...result,
        installedModels: probe.installedModels,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const statusCode = (err as Error & { statusCode?: number }).statusCode;
      sendEvent('error', { error: msg, ...(statusCode ? { statusCode } : {}) });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
