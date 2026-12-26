import crypto from 'node:crypto';
import express from 'express';
import { getSandboxQueueStats, runInIsolatedProcess } from './sandbox.js';

const PORT = Number(process.env.PORT ?? 3002);
const SECRET = (process.env.SANDBOX_RUNNER_SECRET ?? '').trim();

if (process.env.NODE_ENV === 'production' && !SECRET) {
  throw new Error('SANDBOX_RUNNER_SECRET must be set in production for sandbox-runner');
}

function verifySecret(headerValue: string | undefined): boolean {
  if (!SECRET) return true;
  if (!headerValue) return false;
  const a = Buffer.from(headerValue);
  const b = Buffer.from(SECRET);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, runtime: 'quickjs-wasm', queue: getSandboxQueueStats() });
});

app.post('/execute', async (req, res) => {
  if (!verifySecret(req.get('x-sandbox-secret'))) {
    res.status(401).json({ ok: false, error: 'Unauthorized sandbox caller' });
    return;
  }

  const { code, input, config, isPlugin, timeoutMs } = (req.body ?? {}) as {
    code?: unknown;
    input?: unknown;
    config?: unknown;
    isPlugin?: boolean;
    timeoutMs?: number;
  };

  if (typeof code !== 'string') {
    res.status(400).json({ ok: false, error: 'code must be a string' });
    return;
  }

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const result = await runInIsolatedProcess(
      code,
      { input: input ?? {}, config: config ?? {}, isPlugin: Boolean(isPlugin) },
      typeof timeoutMs === 'number' ? timeoutMs : 2500,
      { signal: controller.signal }
    );
    res.json({ ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes('Sandbox queue full') ? 429 : 400;
    res.status(status).json({ ok: false, error: message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[sandbox-runner] listening on 0.0.0.0:${PORT} (QuickJS Wasm isolated worker)`);
});
