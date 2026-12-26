import type {
  AuditLogEntry,
  Credential,
  EnvVariable,
  Execution,
  NodeExecutionResult,
  PluginDefinition,
  TeamRole,
  User,
  Workflow,
  WorkflowVersion,
  Workspace,
  WorkspaceMember,
} from '@automate/shared';

const TOKEN_KEY = 'automate_token';

export class ApiError extends Error {
  status: number;
  mfaRequired: boolean;

  constructor(message: string, status: number, mfaRequired = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.mfaRequired = mfaRequired;
  }
}

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (!res.ok) {
    // An expired or revoked session must not leave a dead token in storage.
    if (res.status === 401) setAuthToken(null);
    const body = await res.json().catch(() => ({}));
    throw new ApiError(
      (body as { error?: string }).error || `Request failed (${res.status})`,
      res.status,
      Boolean((body as { mfaRequired?: boolean }).mfaRequired)
    );
  }
  return res.json() as Promise<T>;
}

export const api = {
  getGoogleAuthStatus: () =>
    request<{ configured: boolean }>('/api/auth/google/status'),
  listWorkflows: () => request<Workflow[]>('/api/workflows'),
  createWorkflow: (wf: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<Workflow>('/api/workflows', { method: 'POST', body: JSON.stringify(wf) }),
  generateWorkflow: (prompt: string, model?: string) =>
    request<Workflow>('/api/workflows/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt, ...(model ? { model } : {}) }),
    }),
  getAiStatus: () =>
    request<{
      defaultModel: string;
      models: Array<{ alias: string; name: string; freeTier: boolean }>;
      configuredProvider: string | null;
      hasCloudFallback: boolean;
      reachable?: boolean;
      provider?: string | null;
      activeModel?: string | null;
      installedModels?: string[];
      probeError?: string;
    }>('/api/ai/status'),
  pullAiModel: async (
    model: string,
    onProgress: (progress: {
      model: string;
      status: string;
      digest?: string;
      total?: number;
      completed?: number;
      percent?: number;
    }) => void,
    credentialId?: string,
    signal?: AbortSignal,
  ): Promise<{ model: string; status: 'success'; baseUrl: string; installedModels?: string[] }> => {
    const token = getAuthToken();
    const res = await fetch('/api/ai/models/pull', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ model, ...(credentialId ? { credentialId } : {}) }),
      signal,
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error((errBody as { error?: string }).error || `Pull failed (${res.status})`);
    }
    if (!res.body) {
      throw new Error('Streaming response body is unavailable');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let completedPayload: {
      model: string;
      status: 'success';
      baseUrl: string;
      installedModels?: string[];
    } | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const chunk of parts) {
        const eventMatch = chunk.match(/^event:\s*(.+)$/m);
        const dataMatch = chunk.match(/^data:\s*(.+)$/m);
        if (!eventMatch || !dataMatch) continue;
        const eventName = eventMatch[1].trim();
        const parsed = JSON.parse(dataMatch[1]);
        if (eventName === 'progress') {
          onProgress(parsed);
        } else if (eventName === 'error') {
          throw new Error(parsed.error || 'Model pull failed');
        } else if (eventName === 'complete') {
          completedPayload = parsed;
        }
      }
    }
    if (!completedPayload) {
      throw new Error('Model pull stream ended without completion');
    }
    return completedPayload;
  },
  getAiUsage: () =>
    request<{
      tokensUsed: number;
      tokenLimit: number;
      costUsd: number;
      costLimitUsd: number;
    }>('/api/ai/usage'),
  getAiModels: (credentialId: string, refresh = false) =>
    request<{
      count: number;
      provider: 'openai' | 'anthropic' | 'gemini' | 'nvidia';
      models: Array<{
        id: string;
        name: string;
        provider: string;
        description: string;
        contextLength: number;
      }>;
    }>(`/api/ai/models?credentialId=${encodeURIComponent(credentialId)}${refresh ? '&refresh=true' : ''}`),
  chatWithModel: (
    credentialId: string,
    modelId: string,
    messages: Array<{ role: 'user' | 'assistant'; content: string }>
  ) => request<{ reply: string }>('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ credentialId, modelId, messages }),
  }),
  askVignaSpecialAI: (message: string, context?: string, model?: string) =>
    request<{ reply: string }>('/api/ai/assist', {
      method: 'POST',
      body: JSON.stringify({
        messages: [{ role: 'user', content: `${context ? `Vigna context (secrets removed):\n${context}\n\n` : ''}${message}` }],
        ...(model ? { model } : {}),
      }),
    }),
  validateWorkflow: (workflowId: string, model?: string) =>
    request<{ reply: string; workflowId: string }>('/api/ai/validate', {
      method: 'POST',
      body: JSON.stringify({ workflowId, ...(model ? { model } : {}) }),
    }),
  fixWorkflow: (workflowId: string, executionId?: string, model?: string) =>
    request<{
      reply: string;
      workflowId: string;
      fixedWorkflow?: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>;
    }>('/api/ai/fix', {
      method: 'POST',
      body: JSON.stringify({
        workflowId,
        ...(executionId ? { executionId } : {}),
        ...(model ? { model } : {}),
      }),
    }),
  getWorkflowTips: (workflowId: string, model?: string) =>
    request<{ reply: string; workflowId: string }>('/api/ai/tips', {
      method: 'POST',
      body: JSON.stringify({ workflowId, ...(model ? { model } : {}) }),
    }),
  modifyWorkflow: (workflowId: string, instruction: string, model?: string) =>
    request<{
      workflowId: string;
      usedAi: boolean;
      modifiedWorkflow: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'>;
    }>('/api/ai/modify', {
      method: 'POST',
      body: JSON.stringify({ workflowId, instruction, ...(model ? { model } : {}) }),
    }),
  saveWorkflow: (wf: Workflow) =>
    request<Workflow>(`/api/workflows/${wf.id}`, { method: 'PUT', body: JSON.stringify(wf) }),
  deleteWorkflow: (id: string) =>
    request<{ deleted: boolean }>(`/api/workflows/${id}`, { method: 'DELETE' }),
  toggleWorkflow: (id: string) =>
    request<Workflow>(`/api/workflows/${id}/toggle`, { method: 'POST' }),
  runWorkflow: (id: string, payload?: unknown) =>
    request<Execution>(`/api/workflows/${id}/run`, {
      method: 'POST',
      body: JSON.stringify(payload !== undefined ? { payload } : {}),
    }),
  listExecutions: (workflowId?: string) =>
    request<Execution[]>(
      workflowId ? `/api/executions?workflowId=${encodeURIComponent(workflowId)}` : '/api/executions'
    ),
  listPlugins: () => request<PluginDefinition[]>('/api/plugins'),
  createPlugin: (
    plugin: Omit<PluginDefinition, 'id' | 'builtIn' | 'enabled'> & { id?: string }
  ) =>
    request<PluginDefinition>('/api/plugins', {
      method: 'POST',
      body: JSON.stringify(plugin),
    }),
  togglePlugin: (id: string) =>
    request<PluginDefinition>(`/api/plugins/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
    }),
  deletePlugin: (id: string) =>
    request<{ deleted: boolean }>(`/api/plugins/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listCredentials: () => request<Credential[]>('/api/credentials'),
  createCredential: (cred: Omit<Credential, 'id' | 'createdAt'> & { id?: string }) =>
    request<Credential>('/api/credentials', {
      method: 'POST',
      body: JSON.stringify(cred),
    }),
  deleteCredential: (id: string) =>
    request<{ deleted: boolean }>(`/api/credentials/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  rotateCredential: (id: string, data: Record<string, unknown>, name?: string) =>
    request<Credential>(`/api/credentials/${encodeURIComponent(id)}/rotate`, {
      method: 'POST',
      body: JSON.stringify({ data, name }),
    }),
  testNode: (workflowId: string, nodeId: string, input?: unknown) =>
    request<NodeExecutionResult>(
      `/api/workflows/${encodeURIComponent(workflowId)}/test-node/${encodeURIComponent(nodeId)}`,
      { method: 'POST', body: JSON.stringify({ input }) }
    ),
  pollWebhookTest: (slug: string) =>
    request<{ received: boolean; payload: unknown }>(
      `/api/webhook-test/${encodeURIComponent(slug)}`
    ),
  getInsights: () =>
    request<{
      totalExecutions: number;
      succeeded: number;
      failed: number;
      successRate: number;
      avgDurationMs: number;
      activeWorkflows: number;
      totalWorkflows: number;
      byWorkflow: Array<{
        id: string;
        name: string;
        active: boolean;
        totalRuns: number;
        successCount: number;
        errorCount: number;
      }>;
    }>('/api/insights'),
  register: (email: string, name: string, password: string) =>
    request<{ user: User; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, name, password }),
    }),
  login: (email: string, password: string, code?: string) =>
    request<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...(code ? { code } : {}) }),
    }),
  requestPasswordReset: (email: string) =>
    request<{ ok: boolean }>('/api/auth/password-reset/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  confirmPasswordReset: (token: string, password: string) =>
    request<{ ok: boolean }>('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    }),
  verifyEmail: (token: string) =>
    request<{ ok: boolean; user: User }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  resendVerification: () =>
    request<{ ok: boolean; alreadyVerified?: boolean }>('/api/auth/verify-email/resend', {
      method: 'POST',
    }),
  mfaStatus: () => request<{ enabled: boolean }>('/api/auth/mfa/status'),
  setupMfa: () =>
    request<{ secret: string; otpauthUrl: string }>('/api/auth/mfa/setup', { method: 'POST' }),
  enableMfa: (code: string) =>
    request<{ ok: boolean; recoveryCodes: string[] }>('/api/auth/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  disableMfa: (password: string) =>
    request<{ ok: boolean }>('/api/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  me: () => request<{ user: User }>('/api/auth/me'),
  listOAuthProviders: () =>
    request<Array<{ id: string; configured: boolean; clientIdEnv: string; clientSecretEnv: string }>>(
      '/api/oauth/providers'
    ),
  listEnvVars: () => request<EnvVariable[]>('/api/env'),
  setEnvVar: (key: string, value: string) =>
    request<EnvVariable>('/api/env', {
      method: 'POST',
      body: JSON.stringify({ key, value }),
    }),
  deleteEnvVar: (key: string) =>
    request<{ deleted: boolean }>(`/api/env/${encodeURIComponent(key)}`, {
      method: 'DELETE',
    }),
  approveExecution: (id: string, comment?: string) =>
    request<Execution>(`/api/executions/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),
  rejectExecution: (id: string, comment?: string) =>
    request<Execution>(`/api/executions/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    }),
  startDebug: (workflowId: string, payload?: unknown) =>
    request<Execution>(`/api/workflows/${encodeURIComponent(workflowId)}/debug/start`, {
      method: 'POST',
      body: JSON.stringify(payload !== undefined ? { payload } : {}),
    }),
  stepDebug: (executionId: string) =>
    request<Execution>(`/api/executions/${encodeURIComponent(executionId)}/debug/step`, {
      method: 'POST',
    }),
  continueDebug: (executionId: string) =>
    request<Execution>(`/api/executions/${encodeURIComponent(executionId)}/debug/continue`, {
      method: 'POST',
    }),
  stopDebug: (executionId: string) =>
    request<Execution>(`/api/executions/${encodeURIComponent(executionId)}/debug/stop`, {
      method: 'POST',
    }),
  retryFailedNode: (executionId: string, nodeId: string) =>
    request<Execution>(
      `/api/executions/${encodeURIComponent(executionId)}/retry-node/${encodeURIComponent(nodeId)}`,
      { method: 'POST' }
    ),
  runWorkflowStream: async (
    id: string,
    onProgress: (nodeId: string, status: 'running' | 'success' | 'error') => void,
    payload?: unknown
  ): Promise<Execution> => {
    const token = getAuthToken();
    const res = await fetch(`/api/workflows/${encodeURIComponent(id)}/run-stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload !== undefined ? { payload } : {}),
    });
    if (!res.ok || !res.body) {
      throw new Error(`Stream failed (${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalExec: Execution | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const chunk of parts) {
        const eventMatch = chunk.match(/^event:\s*(.+)$/m);
        const dataMatch = chunk.match(/^data:\s*(.+)$/m);
        if (!eventMatch || !dataMatch) continue;
        const eventName = eventMatch[1].trim();
        const parsed = JSON.parse(dataMatch[1]);
        if (eventName === 'progress') {
          onProgress(parsed.nodeId, parsed.status);
        } else if (eventName === 'complete') {
          finalExec = parsed as Execution;
        }
      }
    }
    if (!finalExec) throw new Error('Stream ended without completion event');
    return finalExec;
  },
  shareWorkflow: (id: string, isPublic = true) =>
    request<Workflow>(`/api/workflows/${encodeURIComponent(id)}/share`, {
      method: 'POST',
      body: JSON.stringify({ isPublic }),
    }),
  getSharedWorkflow: (token: string) =>
    request<Workflow>(`/api/shared/${encodeURIComponent(token)}`),
  cloneSharedWorkflow: (token: string, workspaceId?: string) =>
    request<Workflow>(`/api/shared/${encodeURIComponent(token)}/clone`, {
      method: 'POST',
      body: JSON.stringify({ workspaceId }),
    }),
  listWorkspaces: () => request<Workspace[]>('/api/workspaces'),
  createWorkspace: (name: string) =>
    request<Workspace>('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  listWorkspaceMembers: (workspaceId: string) =>
    request<WorkspaceMember[]>(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`),
  addWorkspaceMember: (workspaceId: string, email: string, role: TeamRole) =>
    request<WorkspaceMember>(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
      method: 'POST',
      body: JSON.stringify({ email, role }),
    }),
  removeWorkspaceMember: (workspaceId: string, memberId: string) =>
    request<{ deleted: boolean }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    ),
  listWorkflowVersions: (workflowId: string) =>
    request<WorkflowVersion[]>(`/api/workflows/${encodeURIComponent(workflowId)}/versions`),
  restoreWorkflowVersion: (workflowId: string, versionId: string) =>
    request<Workflow>(
      `/api/workflows/${encodeURIComponent(workflowId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' }
    ),
  replayExecution: (executionId: string) =>
    request<Execution>(`/api/executions/${encodeURIComponent(executionId)}/replay`, {
      method: 'POST',
    }),
  listAuditLogs: () => request<AuditLogEntry[]>('/api/audit-logs'),
  logoutAll: () =>
    request<{ token: string }>('/api/auth/logout-all', { method: 'POST' }),
};
