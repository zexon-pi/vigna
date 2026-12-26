import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, getAuthToken, setAuthToken } from '../src/api';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe('API client', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('round-trips the auth token in storage', () => {
    expect(getAuthToken()).toBeNull();
    setAuthToken('tok-123');
    expect(getAuthToken()).toBe('tok-123');
    setAuthToken(null);
    expect(getAuthToken()).toBeNull();
  });

  it('sends the bearer token and parses JSON responses', async () => {
    setAuthToken('tok-123');
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify([{ id: 'wf-1' }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const workflows = await api.listWorkflows();

    expect(workflows).toEqual([{ id: 'wf-1' }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/workflows');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-123');
  });

  it('clears the stored token on 401 and surfaces the server error', async () => {
    setAuthToken('expired');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'Session expired' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          })
      )
    );

    await expect(api.listWorkflows()).rejects.toThrow('Session expired');
    expect(getAuthToken()).toBeNull();
  });

  it('keeps the token on non-auth failures and falls back to a status message', async () => {
    setAuthToken('valid');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not json', { status: 500 }))
    );

    await expect(api.listWorkflows()).rejects.toThrow('Request failed (500)');
    expect(getAuthToken()).toBe('valid');
  });

  it('streams Ollama pull progress and completion events in pullAiModel', async () => {
    setAuthToken('valid');
    const encoder = new TextEncoder();
    const sse =
      'event: progress\ndata: {"model":"qwen2.5:1.5b","status":"downloading","total":100,"completed":50,"percent":50}\n\n' +
      'event: complete\ndata: {"model":"qwen2.5:1.5b","status":"success","baseUrl":"http://localhost:11434","installedModels":["qwen2.5:1.5b"]}\n\n';

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(sse));
              controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      ),
    );

    const events: Array<{ status: string; percent?: number }> = [];
    const res = await api.pullAiModel('qwen2.5:1.5b', (p) => events.push(p));
    expect(events).toEqual([
      { model: 'qwen2.5:1.5b', status: 'downloading', total: 100, completed: 50, percent: 50 },
    ]);
    expect(res.status).toBe('success');
    expect(res.installedModels).toEqual(['qwen2.5:1.5b']);
  });
});
