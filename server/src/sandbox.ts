import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MAX_CODE_CHARS = 200_000;
const MAX_INPUT_BYTES = 512 * 1024;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MAX_TIMEOUT_MS = 10_000;

/**
 * Tenant code (action:code and custom plugin handlers) is untrusted. Three
 * backends can run it:
 *
 *  - `remote`  — a dedicated, isolated sandbox-runner container (no DB/secrets,
 *                read-only rootfs, no egress, non-root) running QuickJS Wasm.
 *                Recommended for Docker Compose production (no Docker socket).
 *  - `docker`  — a hardened, throwaway container per job (requires Docker CLI).
 *  - `process` — a stripped-env child process running QuickJS Wasm. Safe for
 *                local development; production refuses it unless explicitly opted in.
 */
export type SandboxBackend = 'remote' | 'docker' | 'process';

function normalizeBackend(value: string | undefined): SandboxBackend | undefined {
  const normalized = (value ?? '').trim().toLowerCase();
  if (normalized === 'remote') return 'remote';
  if (normalized === 'docker') return 'docker';
  if (normalized === 'process') return 'process';
  return undefined;
}

/**
 * The backend that will actually run tenant code. Production defaults to
 * `remote` if `SANDBOX_RUNNER_URL` is configured, else `docker`. Development
 * defaults to `process` (QuickJS Wasm in a stripped-env child process).
 */
export function sandboxBackend(env: NodeJS.ProcessEnv = process.env): SandboxBackend {
  const explicit = normalizeBackend(env.SANDBOX_BACKEND);
  if (explicit) return explicit;
  if (env.NODE_ENV === 'production') {
    return env.SANDBOX_RUNNER_URL?.trim() ? 'remote' : 'docker';
  }
  return 'process';
}

function memoryLimitMb(env: NodeJS.ProcessEnv = process.env): number {
  const configured = Number(env.SANDBOX_MEMORY_MB ?? 128);
  if (!Number.isFinite(configured)) return 128;
  return Math.min(Math.max(Math.floor(configured), 32), 1024);
}

function cpuLimit(env: NodeJS.ProcessEnv = process.env): string {
  const configured = Number(env.SANDBOX_CPU_LIMIT ?? 0.5);
  if (!Number.isFinite(configured)) return '0.5';
  return String(Math.min(Math.max(configured, 0.1), 4));
}

function maxConcurrency(env: NodeJS.ProcessEnv = process.env): number {
  const configured = Number(env.SANDBOX_MAX_CONCURRENCY ?? 4);
  if (!Number.isFinite(configured)) return 4;
  return Math.min(Math.max(Math.floor(configured), 1), 32);
}

function maxQueueSize(env: NodeJS.ProcessEnv = process.env): number {
  const configured = Number(env.SANDBOX_MAX_QUEUE ?? 64);
  if (!Number.isFinite(configured)) return 64;
  return Math.min(Math.max(Math.floor(configured), 1), 512);
}

function dockerImage(env: NodeJS.ProcessEnv = process.env): string {
  return (env.SANDBOX_DOCKER_IMAGE ?? 'node:24-alpine').trim() || 'node:24-alpine';
}

/**
 * Egress policy. `none` is the only safe default: tenant code gets no network
 * at all. Anything else has to be an explicit operator decision (a dedicated
 * Docker network with its own filtering proxy, or `bridge` for full internet).
 */
function dockerNetwork(env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env.SANDBOX_DOCKER_NETWORK ?? 'none').trim() || 'none';
  // Reject anything that looks like extra CLI flags.
  if (!/^[a-zA-Z0-9_.-]+$/.test(configured)) {
    throw new Error(`SANDBOX_DOCKER_NETWORK is not a valid Docker network name: ${configured}`);
  }
  return configured;
}

/**
 * Fail fast on a configuration that would run untrusted code directly on the
 * host in production. Returns the effective backend for logging.
 */
export function assertSandboxPolicy(env: NodeJS.ProcessEnv = process.env): SandboxBackend {
  const backend = sandboxBackend(env);
  if (env.NODE_ENV !== 'production') return backend;
  if (backend === 'process' && env.SANDBOX_ALLOW_HOST_EXECUTION !== 'true') {
    throw new Error(
      'Refusing to run customer code in a host process in production. ' +
        'Set SANDBOX_BACKEND=docker (recommended), or SANDBOX_ALLOW_HOST_EXECUTION=true to accept the risk.'
    );
  }
  return backend;
}

function resolveWorkerPath(): string {
  const local = path.resolve(__dirname, 'sandboxWorker.mjs');
  if (fs.existsSync(local)) return local;
  return path.resolve(__dirname, '..', 'src', 'sandboxWorker.mjs');
}

/** Docker sees forward-slash paths even on Windows hosts. */
function toDockerPath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

/**
 * The full `docker run` argument list. Exported so the hardening flags are
 * covered by tests instead of being trusted by inspection.
 */
export function dockerSandboxArgs(options: {
  containerName: string;
  workerPath: string;
  env?: NodeJS.ProcessEnv;
}): string[] {
  const env = options.env ?? process.env;
  const mem = memoryLimitMb(env);
  const args = [
    'run',
    '--rm',
    '--interactive',
    '--name',
    options.containerName,
    // Egress control: no network unless the operator opted into a named one.
    `--network=${dockerNetwork(env)}`,
    // Immutable filesystem plus a small scratch directory.
    '--read-only',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,nodev,size=16m',
    // Drop every capability and forbid regaining any.
    '--cap-drop=ALL',
    '--security-opt',
    'no-new-privileges',
    // Resource ceilings so one workflow cannot exhaust the host.
    `--memory=${mem}m`,
    `--memory-swap=${mem}m`,
    '--cpus',
    cpuLimit(env),
    '--pids-limit',
    '64',
    // Unprivileged user; the worker script is the only mount and it is read-only.
    '--user',
    '65534:65534',
    '--volume',
    `${toDockerPath(options.workerPath)}:/worker.mjs:ro`,
    '--entrypoint',
    'node',
    dockerImage(env),
    '--disallow-code-generation-from-strings',
    `--max-old-space-size=${mem}`,
    '/worker.mjs',
  ];
  return args;
}

// Bounded queue for sandboxed executions so bursts queue with backpressure
// instead of spawning unbounded workers or leaking slots on timeout/cancel.
let activeWorkers = 0;
interface Waiter {
  grant: () => void;
  cancel: (reason: Error) => void;
}
const waiting: Waiter[] = [];

export function getSandboxQueueStats(): {
  active: number;
  waiting: number;
  maxConcurrency: number;
  maxQueue: number;
} {
  return {
    active: activeWorkers,
    waiting: waiting.length,
    maxConcurrency: maxConcurrency(),
    maxQueue: maxQueueSize(),
  };
}

function acquireSlot(queueTimeoutMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new Error('Sandbox execution cancelled'));
  }
  if (activeWorkers < maxConcurrency()) {
    activeWorkers += 1;
    return Promise.resolve();
  }
  const limit = maxQueueSize();
  if (waiting.length >= limit) {
    return Promise.reject(new Error(`Sandbox queue full (${limit} pending)`));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      const idx = waiting.indexOf(waiter);
      if (idx >= 0) waiting.splice(idx, 1);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Sandbox execution cancelled'));
    };

    const waiter: Waiter = {
      grant: () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        activeWorkers += 1;
        resolve();
      },
      cancel: (reason: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(reason);
      },
    };

    timer = setTimeout(() => {
      waiter.cancel(new Error(`Sandbox queue timed out after ${queueTimeoutMs}ms`));
    }, queueTimeoutMs);

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    waiting.push(waiter);
  });
}

function releaseSlot(): void {
  activeWorkers = Math.max(0, activeWorkers - 1);
  while (waiting.length > 0 && activeWorkers < maxConcurrency()) {
    const next = waiting.shift();
    if (next) {
      next.grant();
      break;
    }
  }
}

interface SpawnedWorker {
  child: ReturnType<typeof spawn>;
  /** Best-effort cleanup of a still-running container. */
  cleanup?: () => void;
}

function startWorker(backend: SandboxBackend): SpawnedWorker {
  if (backend === 'docker') {
    const containerName = `vigna-sandbox-${crypto.randomUUID().slice(0, 8)}`;
    const env = process.env;
    const args = dockerSandboxArgs({
      containerName,
      workerPath: resolveWorkerPath(),
      env,
    });
    const child = spawn('docker', args, { env: {}, stdio: ['pipe', 'pipe', 'pipe'] });
    return {
      child,
      cleanup: () => {
        // The CLI can die while the container keeps running; kill it by name.
        const killer = spawn('docker', ['kill', containerName], {
          env: {},
          stdio: 'ignore',
        });
        killer.on('error', () => {});
      },
    };
  }

  const workerPath = resolveWorkerPath();
  const child = spawn(
    process.execPath,
    [
      '--disallow-code-generation-from-strings',
      `--max-old-space-size=${memoryLimitMb()}`,
      workerPath,
    ],
    {
      env: {}, // Strip all host environment secrets
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );
  return { child };
}

async function runRemoteWorker(
  code: string,
  payload: { input: unknown; config?: unknown; isPlugin?: boolean },
  timeoutMs: number,
  signal?: AbortSignal
): Promise<unknown> {
  const runnerUrl = (process.env.SANDBOX_RUNNER_URL ?? '').trim().replace(/\/+$/, '');
  if (!runnerUrl) {
    throw new Error('SANDBOX_RUNNER_URL must be configured when SANDBOX_BACKEND=remote');
  }
  if (signal?.aborted) {
    throw new Error('Sandbox execution cancelled');
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs + 2000);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const secret = (process.env.SANDBOX_RUNNER_SECRET ?? '').trim();
    if (secret) headers['x-sandbox-secret'] = secret;

    const res = await fetch(`${runnerUrl}/execute`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        code,
        input: payload.input ?? {},
        config: payload.config ?? {},
        isPlugin: Boolean(payload.isPlugin),
        timeoutMs,
      }),
      signal: controller.signal,
    });

    const data = (await res.json()) as { ok?: boolean; result?: unknown; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Sandbox runner returned HTTP ${res.status}`);
    }
    return data.result;
  } catch (err) {
    if (signal?.aborted) {
      throw new Error('Sandbox execution cancelled');
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Sandbox execution timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function runWorker(
  backend: SandboxBackend,
  code: string,
  payload: { input: unknown; config?: unknown; isPlugin?: boolean },
  timeoutMs: number,
  signal?: AbortSignal
): Promise<unknown> {
  if (backend === 'remote') {
    return runRemoteWorker(code, payload, timeoutMs, signal);
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Sandbox execution cancelled'));
      return;
    }
    const { child, cleanup } = startWorker(backend);

    let stdout = '';
    let stderr = '';
    let settled = false;

    const killChild = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Already gone.
      }
      cleanup?.();
    };

    const onAbort = () => {
      killChild();
      finish(() => reject(new Error('Sandbox execution cancelled')));
    };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      killChild();
      finish(() => reject(new Error(`Sandbox execution timed out after ${timeoutMs}ms`)));
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
      if (Buffer.byteLength(stdout, 'utf-8') > MAX_OUTPUT_BYTES) {
        killChild();
        finish(() => reject(new Error('Sandbox output exceeded the 1 MB limit')));
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
      if (stderr.length > MAX_OUTPUT_BYTES) stderr = stderr.slice(0, MAX_OUTPUT_BYTES);
    });

    child.on('error', (err) => {
      // A missing docker binary is a configuration error, never a reason to
      // silently fall back to host execution.
      const hint =
        backend === 'docker'
          ? ' (is Docker installed and running? set SANDBOX_BACKEND=process only for local development)'
          : '';
      finish(() => reject(new Error(`${err.message}${hint}`)));
    });

    child.on('close', (exitCode) => {
      finish(() => {
        try {
          const parsed = JSON.parse(stdout) as {
            ok: boolean;
            result?: unknown;
            error?: string;
          };
          if (!parsed.ok) {
            reject(new Error(parsed.error || 'Sandbox execution failed'));
            return;
          }
          resolve(parsed.result);
        } catch {
          reject(
            new Error(
              stderr.trim() || `Sandbox worker exited with code ${exitCode ?? 'unknown'}`
            )
          );
        }
      });
    });

    const payloadJson = JSON.stringify({
      code,
      input: payload.input ?? {},
      config: payload.config ?? {},
      isPlugin: Boolean(payload.isPlugin),
      timeoutMs,
    });
    child.stdin?.write(payloadJson);
    child.stdin?.end();
  });
}

export async function runInIsolatedProcess(
  code: string,
  payload: { input: unknown; config?: unknown; isPlugin?: boolean },
  timeoutMs = 2500,
  options?: { queueTimeoutMs?: number; signal?: AbortSignal }
): Promise<unknown> {
  if (code.length > MAX_CODE_CHARS) {
    throw new Error('Sandbox code is too large');
  }
  if (Buffer.byteLength(JSON.stringify(payload.input ?? {}), 'utf-8') > MAX_INPUT_BYTES) {
    throw new Error('Sandbox input is too large');
  }
  const timeout = Math.min(Math.max(Math.floor(timeoutMs), 100), MAX_TIMEOUT_MS);
  const queueTimeout = Math.min(
    Math.max(Math.floor(options?.queueTimeoutMs ?? Math.max(timeout * 4, 15_000)), 50),
    60_000
  );
  const backend = assertSandboxPolicy();

  await acquireSlot(queueTimeout, options?.signal);
  try {
    return await runWorker(backend, code, payload, timeout, options?.signal);
  } finally {
    releaseSlot();
  }
}

export interface SandboxProbe {
  backend: SandboxBackend;
  available: boolean;
  detail: string;
}

/**
 * Boot-time check so a misconfigured deployment fails loudly instead of
 * discovering the problem when a workflow first runs code.
 */
export async function probeSandboxBackend(
  env: NodeJS.ProcessEnv = process.env
): Promise<SandboxProbe> {
  let backend: SandboxBackend;
  try {
    backend = assertSandboxPolicy(env);
  } catch (err) {
    return {
      backend: 'process',
      available: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  if (backend === 'process') {
    return {
      backend,
      available: true,
      detail: 'host process with QuickJS Wasm (development isolation)',
    };
  }
  if (backend === 'remote') {
    const runnerUrl = (env.SANDBOX_RUNNER_URL ?? '').trim().replace(/\/+$/, '');
    if (!runnerUrl) {
      return { backend, available: false, detail: 'SANDBOX_RUNNER_URL is not configured' };
    }
    try {
      const res = await fetch(`${runnerUrl}/health`, { signal: AbortSignal.timeout(3000) });
      return {
        backend,
        available: res.ok,
        detail: res.ok ? `remote sandbox-runner (${runnerUrl})` : `sandbox-runner HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        backend,
        available: false,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }
  return new Promise((resolve) => {
    const child = spawn('docker', ['version', '--format', '{{.Server.Version}}'], {
      env: {},
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve({ backend, available: false, detail: 'docker did not answer within 5s' });
    }, 5000);
    child.stdout?.on('data', (chunk: Buffer) => (out += chunk.toString('utf-8')));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ backend, available: false, detail: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        backend,
        available: code === 0,
        detail:
          code === 0
            ? `docker ${out.trim()} (network=${dockerNetwork(env)})`
            : 'docker is not running',
      });
    });
  });
}
