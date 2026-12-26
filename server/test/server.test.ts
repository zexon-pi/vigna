import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp, type AppContext } from '../src/app.js';
import { backupDatabase, restoreDatabase } from '../src/backup.js';
import { decryptSecret, encryptSecret } from '../src/crypto.js';
import { assertSafeUrl } from '../src/urlGuard.js';
import {
  getVignaAiConfig,
  pullOllamaModel,
  resetModelsCatalogCache,
  resolveApprovedOllamaBaseUrl,
  runVignaAiChat,
  validateOllamaModelName,
} from '../src/vignaAi.js';
import { getSandboxQueueStats, runInIsolatedProcess } from '../src/sandbox.js';

describe('VIGNA server security & API integration', () => {
  let ctx: AppContext;
  let tmpDir: string;
  let baseUrl: string;
  let httpServer: ReturnType<AppContext['app']['listen']>;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vigna-server-test-'));
    ctx = await createApp(tmpDir);
    await new Promise<void>((resolve) => {
      httpServer = ctx.app.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    ctx?.scheduler?.stopAll?.();
    await new Promise<void>((resolve) => {
      if (httpServer) httpServer.close(() => resolve());
      else resolve();
    });
    ctx?.db?.close();
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('encrypts and decrypts secrets with AES-256-GCM', () => {
    const key = 'test-master-secret-for-vitest';
    const cipher = encryptSecret('sk-live-secret-token', key);
    expect(cipher.startsWith('enc:v1:')).toBe(true);
    expect(cipher).not.toContain('sk-live-secret-token');
    expect(decryptSecret(cipher, key)).toBe('sk-live-secret-token');
    expect(() => decryptSecret(cipher, 'wrong-secret')).toThrow();
  });

  it('blocks loopback, metadata, and non-HTTP URLs in assertSafeUrl', async () => {
    await expect(assertSafeUrl('http://127.0.0.1:8080/hook')).rejects.toThrow();
    await expect(assertSafeUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow();
    await expect(assertSafeUrl('file:///etc/passwd')).rejects.toThrow();
    await expect(assertSafeUrl('https://1.1.1.1')).resolves.toBeUndefined();
  });

  it('serves /api/health, /api/plugins, and /api/workflows', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status?: string; ok?: boolean };
    expect(Boolean(health.ok ?? health.status)).toBe(true);

    const pluginsRes = await fetch(`${baseUrl}/api/plugins`);
    expect(pluginsRes.status).toBe(200);
    const plugins = (await pluginsRes.json()) as unknown[];
    expect(Array.isArray(plugins)).toBe(true);
    expect(plugins.length).toBeGreaterThan(0);

    const wfRes = await fetch(`${baseUrl}/api/workflows`);
    expect(wfRes.status).toBe(200);
    const workflows = (await wfRes.json()) as unknown[];
    expect(Array.isArray(workflows)).toBe(true);
  });

  it('validates Ollama model names and restricts endpoints to approved hosts', () => {
    expect(validateOllamaModelName('qwen2.5:1.5b')).toBe('qwen2.5:1.5b');
    expect(() => validateOllamaModelName('../bad')).toThrow();
    expect(() => validateOllamaModelName('bad model')).toThrow();

    expect(resolveApprovedOllamaBaseUrl('http://localhost:11434')).toBe('http://localhost:11434');
    expect(resolveApprovedOllamaBaseUrl('http://ollama:11434')).toBe('http://ollama:11434');
    expect(() => resolveApprovedOllamaBaseUrl('http://169.254.169.254')).toThrow();
  });

  it('streams NDJSON Ollama pull progress, prevents duplicate pulls, and handles errors', async () => {
    const encoder = new TextEncoder();
    const ndjson = [
      JSON.stringify({ status: 'pulling manifest' }),
      JSON.stringify({ status: 'downloading', total: 100, completed: 50 }),
      JSON.stringify({ status: 'downloading', total: 100, completed: 100 }),
      JSON.stringify({ status: 'success' }),
    ].join('\n') + '\n';

    const originalFetch = globalThis.fetch;
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(encoder.encode(ndjson));
                controller.close();
              },
            }),
            { status: 200 },
          ),
        ),
      );

      const seen: Array<{ status: string; percent?: number }> = [];
      const result = await pullOllamaModel({
        model: 'qwen2.5:1.5b',
        baseUrl: 'http://localhost:11434',
        onProgress: (p) => seen.push({ status: p.status, percent: p.percent }),
      });

      expect(result.status).toBe('success');
      expect(seen.some((s) => s.percent === 50)).toBe(true);
      expect(seen.some((s) => s.percent === 100)).toBe(true);

      // Duplicate concurrent pull check
      let releaseFirst!: () => void;
      vi.stubGlobal(
        'fetch',
        vi.fn(
          () =>
            new Promise<Response>((resolve) => {
              releaseFirst = () =>
                resolve(
                  new Response(JSON.stringify({ status: 'success' }) + '\n', { status: 200 }),
                );
            }),
        ),
      );
      const first = pullOllamaModel({ model: 'llama3.2:3b', baseUrl: 'http://localhost:11434' });
      await expect(
        pullOllamaModel({ model: 'llama3.2:3b', baseUrl: 'http://localhost:11434' }),
      ).rejects.toThrow(/already being downloaded/i);
      releaseFirst();
      await first;

      // Disk space error mapping
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify({ error: 'write /root/.ollama: no space left on device' }) + '\n', {
            status: 200,
          }),
        ),
      );
      await expect(
        pullOllamaModel({ model: 'mistral:7b', baseUrl: 'http://localhost:11434' }),
      ).rejects.toThrow(/Insufficient disk space/i);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('requires authentication on POST /api/ai/models/pull', async () => {
    const res = await fetch(`${baseUrl}/api/ai/models/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'qwen2.5:1.5b' }),
    });
    expect(res.status).toBe(401);
  });

  it('handles 1, 4, 5, and 10 concurrent sandbox runs, queue timeouts, cancellation, and worker cleanup', async () => {
    const makeCode = (n: number) => `return { val: (input.base || 0) + ${n} };`;

    // 1 run
    const one = (await runInIsolatedProcess(makeCode(1), { input: { base: 10 } }, 5000)) as { val: number };
    expect(one.val).toBe(11);

    // 4 concurrent runs
    const four = (await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        runInIsolatedProcess(makeCode(i), { input: { base: 10 } }, 5000),
      ),
    )) as Array<{ val: number }>;
    expect(four.map((r) => r.val)).toEqual([10, 11, 12, 13]);

    // 5 concurrent runs (exceeds default concurrency=4, queues cleanly)
    const five = (await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        runInIsolatedProcess(makeCode(i), { input: { base: 20 } }, 5000),
      ),
    )) as Array<{ val: number }>;
    expect(five.map((r) => r.val)).toEqual([20, 21, 22, 23, 24]);

    // 10 concurrent runs
    const ten = (await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        runInIsolatedProcess(makeCode(i), { input: { base: 30 } }, 8000),
      ),
    )) as Array<{ val: number }>;
    expect(ten.length).toBe(10);

    // Queue timeout test: saturate all 4 slots with slow workers, then expect queued 5th to time out
    const slowHolders = Array.from({ length: 4 }, () =>
      runInIsolatedProcess(
        'const end = Date.now() + 450; while (Date.now() < end) {} return { ok: true };',
        { input: {} },
        5000,
      ),
    );
    await expect(
      runInIsolatedProcess('return { ok: true };', { input: {} }, 2500, { queueTimeoutMs: 60 }),
    ).rejects.toThrow(/queue timed out/i);

    // Cancellation while queued
    const ac = new AbortController();
    const queuedCancel = runInIsolatedProcess(
      'return { ok: true };',
      { input: {} },
      2500,
      { queueTimeoutMs: 5000, signal: ac.signal },
    );
    ac.abort();
    await expect(queuedCancel).rejects.toThrow(/cancelled/i);

    await Promise.allSettled(slowHolders);

    // Worker failure cleanup check
    await expect(
      runInIsolatedProcess('throw new Error("boom");', { input: {} }, 2500),
    ).rejects.toThrow(/boom/);

    const stats = getSandboxQueueStats();
    expect(stats.active).toBe(0);
    expect(stats.waiting).toBe(0);
  });

  it('revokes prior bearer tokens via POST /api/auth/logout-all', async () => {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `logout-${Date.now()}@test.local`,
        name: 'Logout Tester',
        password: 'StrongPassword123!',
      }),
    });
    expect(reg.status).toBe(201);
    const { token } = (await reg.json()) as { token: string };

    const logoutAll = await fetch(`${baseUrl}/api/auth/logout-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logoutAll.status).toBe(200);

    const meAfter = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(meAfter.status).toBe(401);
  });

  it('blocks host/env/fs/prototype-escape attempts inside QuickJS Wasm sandbox', async () => {
    await expect(
      runInIsolatedProcess('return process.env;', { input: {} }, 2500)
    ).rejects.toThrow();

    await expect(
      runInIsolatedProcess(
        'return input.constructor.constructor("return process")();',
        { input: { probe: 1 } },
        2500
      )
    ).rejects.toThrow();

    await expect(
      runInIsolatedProcess('return require("node:fs").readFileSync("/etc/passwd", "utf8");', { input: {} }, 2500)
    ).rejects.toThrow();

    await expect(
      runInIsolatedProcess('return typeof fetch;', { input: {} }, 2500)
    ).resolves.toBe('undefined');

    await expect(
      runInIsolatedProcess('while (true) {}', { input: {} }, 250)
    ).rejects.toThrow();
  });

  it('enforces VIGNA_AI_LOCAL_ONLY=true and never falls back to cloud providers', async () => {
    const prevLocalOnly = process.env.VIGNA_AI_LOCAL_ONLY;
    const prevOpenRouter = process.env.OPENROUTER_API_KEY;
    const prevGroq = process.env.GROQ_API_KEY;
    const prevOllama = process.env.VIGNA_OLLAMA_BASE_URL;

    process.env.VIGNA_AI_LOCAL_ONLY = 'true';
    process.env.OPENROUTER_API_KEY = 'sk-or-test-key';
    process.env.GROQ_API_KEY = 'gsk-test-key';
    process.env.VIGNA_OLLAMA_BASE_URL = 'http://127.0.0.1:1';
    resetModelsCatalogCache();

    const calledUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      calledUrls.push(String(input));
      throw new Error('connect ECONNREFUSED 127.0.0.1:1');
    });

    try {
      const cfg = getVignaAiConfig();
      expect(cfg.localOnly).toBe(true);
      expect(cfg.hasCloudFallback).toBe(false);

      const reply = await runVignaAiChat(
        [{ role: 'user', content: 'hello' }],
        {
          localOnly: false, // Attempted override must be ignored
          credential: { provider: 'openai', apiKey: 'sk-user-key' },
        }
      );
      expect(reply).toBeNull();
      expect(calledUrls.every((u) => u.startsWith('http://127.0.0.1:1'))).toBe(true);
      expect(calledUrls.some((u) => u.includes('openrouter') || u.includes('groq') || u.includes('openai'))).toBe(false);
    } finally {
      fetchSpy.mockRestore();
      if (prevLocalOnly === undefined) delete process.env.VIGNA_AI_LOCAL_ONLY;
      else process.env.VIGNA_AI_LOCAL_ONLY = prevLocalOnly;
      if (prevOpenRouter === undefined) delete process.env.OPENROUTER_API_KEY;
      else process.env.OPENROUTER_API_KEY = prevOpenRouter;
      if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroq;
      if (prevOllama === undefined) delete process.env.VIGNA_OLLAMA_BASE_URL;
      else process.env.VIGNA_OLLAMA_BASE_URL = prevOllama;
      resetModelsCatalogCache();
    }
  });

  it('isolates webhook test events per user and requires valid HMAC before storing', async () => {
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `hook-a-${Date.now()}@test.local`,
        name: 'User A',
        password: 'StrongPassword123!',
      }),
    });
    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `hook-b-${Date.now()}@test.local`,
        name: 'User B',
        password: 'StrongPassword123!',
      }),
    });
    const userA = (await regA.json()) as { token: string; user: { id: string } };
    const userB = (await regB.json()) as { token: string; user: { id: string } };

    const slug = `shared-slug-${Date.now()}`;
    const secret = 'webhook-signing-secret-123';
    ctx.envStore.set(userA.user.id, 'HOOK_SECRET', secret);

    const makeWorkflow = (userId: string, withSecret: boolean, active = true) => ({
      name: `Hook WF ${userId}`,
      active,
      nodes: [
        {
          id: 't1',
          type: 'trigger',
          position: { x: 0, y: 0 },
          data: {
            kind: 'trigger:webhook',
            label: 'Webhook',
            config: withSecret
              ? { slug, method: 'POST', secretEnv: 'HOOK_SECRET' }
              : { slug, method: 'POST' },
          },
        },
      ],
      edges: [],
    });

    const wfARes = await fetch(`${baseUrl}/api/workflows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.token}` },
      body: JSON.stringify(makeWorkflow(userA.user.id, true)),
    });
    expect(wfARes.status).toBe(201);

    const wfBRes = await fetch(`${baseUrl}/api/workflows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB.token}` },
      body: JSON.stringify(makeWorkflow(userB.user.id, false, false)),
    });
    expect(wfBRes.status).toBe(201);

    // Unsigned request must be rejected and not populate User A's test event
    const unsigned = await fetch(`${baseUrl}/webhook/${slug}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: 'forged' }),
    });
    expect(unsigned.status).toBe(401);

    const checkABefore = await fetch(`${baseUrl}/api/webhook-test/${slug}`, {
      headers: { Authorization: `Bearer ${userA.token}` },
    });
    expect(await checkABefore.json()).toEqual({ received: false, payload: null });

    // Validly signed request succeeds and is visible ONLY to User A, not User B
    const rawBody = JSON.stringify({ orderId: 999, token: 'sensitive-payload' });
    const ts = String(Date.now());
    const nonce = crypto.randomUUID();
    const sig = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${nonce}.${rawBody}`)
      .digest('hex');

    const signed = await fetch(`${baseUrl}/webhook/${slug}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-vigna-timestamp': ts,
        'x-vigna-nonce': nonce,
        'x-vigna-signature': `sha256=${sig}`,
      },
      body: rawBody,
    });
    expect(signed.status).toBe(200);

    const checkA = (await (
      await fetch(`${baseUrl}/api/webhook-test/${slug}`, {
        headers: { Authorization: `Bearer ${userA.token}` },
      })
    ).json()) as { received: boolean; payload: { body: { orderId: number } } | null };
    expect(checkA.received).toBe(true);
    expect(checkA.payload?.body?.orderId).toBe(999);

    const checkB = await (
      await fetch(`${baseUrl}/api/webhook-test/${slug}`, {
        headers: { Authorization: `Bearer ${userB.token}` },
      })
    ).json();
    expect(checkB).toEqual({ received: false, payload: null });
  });

  it('protects /metrics with METRICS_SECRET and verifies backup/restore round-trip', async () => {
    const prevSecret = process.env.METRICS_SECRET;
    process.env.METRICS_SECRET = 'metrics-test-secret';
    try {
      const unauth = await fetch(`${baseUrl}/metrics`);
      expect(unauth.status).toBe(401);

      const auth = await fetch(`${baseUrl}/metrics`, {
        headers: { 'x-metrics-secret': 'metrics-test-secret' },
      });
      expect(auth.status).toBe(200);
    } finally {
      if (prevSecret === undefined) delete process.env.METRICS_SECRET;
      else process.env.METRICS_SECRET = prevSecret;
    }

    const backupPath = await backupDatabase(ctx.db, tmpDir, 3);
    expect(fs.existsSync(backupPath)).toBe(true);
    const restoredPath = path.join(tmpDir, 'restored-automate.db');
    await restoreDatabase(backupPath, restoredPath);
    expect(fs.existsSync(restoredPath)).toBe(true);
  });
});
