import express, { type ErrorRequestHandler, type Express, type Request } from 'express';
import crypto from 'node:crypto';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './db.js';
import { Storage } from './storage.js';
import { executeWorkflow, type ExecutionServices } from './engine.js';
import { CronScheduler } from './scheduler.js';
import { PluginRegistry } from './plugins/registry.js';
import { CredentialsStore } from './credentials.js';
import { MemoryStore } from './memory.js';
import { UserStore } from './auth.js';
import { EnvStore } from './env.js';
import { ExecutionQueue } from './queue.js';
import { createRateLimiter } from './rateLimit.js';
import { WorkspaceStore } from './workspaces.js';
import { AiUsageStore } from './aiUsage.js';
import { verifyTokenPayload } from './auth.js';
import { AuthTokenStore, MfaStore, accountRoutes } from './account.js';
import { createEmailSender, type EmailSender } from './email.js';
import { FailureNotifier, defaultSlackSender, type SlackSender } from './notifications.js';
import { createWorkflowAccess } from './http/access.js';
import { createCorsPolicy } from './http/security.js';
import { scrubStoredSecrets } from './secrets.js';
import { deriveKey } from './crypto.js';
import { assertSandboxPolicy } from './sandbox.js';
import type { RouteDeps } from './routes/deps.js';
import { workflowRoutes } from './routes/workflows.js';
import { executionRoutes } from './routes/executions.js';
import { aiRoutes } from './routes/ai.js';
import { authRoutes } from './routes/auth.js';
import { resourceRoutes } from './routes/resources.js';
import { workspaceRoutes } from './routes/workspaces.js';
import { integrationRoutes } from './routes/integrations.js';

export interface AppContext {
  app: Express;
  db: DatabaseSync;
  storage: Storage;
  scheduler: CronScheduler;
  pluginRegistry: PluginRegistry;
  credentialsStore: CredentialsStore;
  memoryStore: MemoryStore;
  userStore: UserStore;
  envStore: EnvStore;
  queue: ExecutionQueue;
  workspaces: WorkspaceStore;
  aiUsage: AiUsageStore;
}

export async function createApp(
  dataDir: string,
  options: { emailSender?: EmailSender; sendSlack?: SlackSender } = {}
): Promise<AppContext> {
  // Fail fast: production must have a usable encryption key before serving any
  // request, instead of failing later on the first credential read or write.
  deriveKey();
  // Customer code must not run on the host in production unless the operator
  // explicitly accepted that risk.
  assertSandboxPolicy();
  const db = await openDatabase(dataDir);

  const storage = new Storage(dataDir, db);
  await storage.init();

  const pluginRegistry = new PluginRegistry(dataDir);
  await pluginRegistry.init();

  const credentialsStore = new CredentialsStore(dataDir, db);
  await credentialsStore.init();

  const memoryStore = new MemoryStore(dataDir, db);
  await memoryStore.init();

  const userStore = new UserStore(db);
  const envStore = new EnvStore(db);
  const workspaces = new WorkspaceStore(db);
  const queue = new ExecutionQueue(db, 3);
  const aiUsage = new AiUsageStore(db);
  const authTokens = new AuthTokenStore(db);
  const mfa = new MfaStore(db);
  const sendEmail = options.emailSender ?? createEmailSender();
  const notifier = new FailureNotifier({
    storage,
    userStore,
    sendEmail,
    sendSlack: options.sendSlack ?? defaultSlackSender,
  });
  storage.onExecutionSaved = (execution) => {
    if (execution.status === 'error') void notifier.executionFailed(execution);
    else if (execution.status === 'success') void notifier.executionSucceeded(execution);
  };
  queue.setDeadLetterHandler((job) => {
    void notifier.deadLetter(job.workflowId, job.error ?? 'unknown error');
  });

  const services: ExecutionServices = {
    pluginRegistry,
    credentialsStore,
    memoryStore,
    storage,
    envStore,
    dataDir,
  };

  // A run resolves {{env.*}} from the workflow owner, never from the caller.
  const servicesFor = (ownerId?: string, workspaceId?: string): ExecutionServices => ({
    ...services,
    ownerId,
    workspaceId,
    envVars: envStore.getMap(ownerId),
  });

  queue.setDefaultRunner(async (workflowId) => {
    const workflow = await storage.getWorkflow(workflowId);
    if (!workflow) throw new Error(`Workflow ${workflowId} not found`);
    const triggerNode =
      workflow.nodes.find((n) => n.data.kind === 'trigger:manual') ??
      workflow.nodes.find((n) => n.data.kind.startsWith('trigger:'));
    const exec = await executeWorkflow(
      workflow,
      (triggerNode?.data.kind ?? 'trigger:manual') as never,
      undefined,
      triggerNode?.id,
      servicesFor(workflow.userId, workflow.workspaceId)
    );
    await storage.saveExecution(exec);
    return exec.id;
  });
  queue.recover();

  const scheduler = new CronScheduler(async (workflow, nodeId) => {
    const fresh = (await storage.getWorkflow(workflow.id)) ?? workflow;
    if (!fresh.active) return;
    const execution = await executeWorkflow(
      fresh,
      'trigger:cron',
      { scheduledAt: new Date().toISOString() },
      nodeId,
      servicesFor(fresh.userId, fresh.workspaceId)
    );
    await storage.saveExecution(execution);
  });

  // One-time secret scrubbing: skip if already applied via schema_migrations.
  const alreadyScrubbed = db
    .prepare("SELECT 1 FROM schema_migrations WHERE version = 99")
    .get() as { version?: number } | undefined;
  let scrubbed: { workflows: number; versions: number } | undefined;
  if (!alreadyScrubbed) {
    scrubbed = await scrubStoredSecrets(storage, credentialsStore, pluginRegistry);
    if (scrubbed.workflows > 0 || scrubbed.versions > 0) {
      console.log(
        `[security] moved inline secrets to the vault: ${scrubbed.workflows} workflows, ${scrubbed.versions} versions`
      );
    }
    try {
      db.exec("BEGIN IMMEDIATE");
      db.prepare(
        "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)"
      ).run(99, new Date().toISOString());
      db.exec("COMMIT");
    } catch {
      try {
        db.exec("ROLLBACK");
      } catch {
        // Ignore rollback errors.
      }
    }
  }// Execution history is capped so SQLite cannot grow without bound.
  const retentionDays = Number(process.env.EXECUTION_RETENTION_DAYS ?? 30);
  const keepPerWorkflow = Number(
    process.env.EXECUTION_RETENTION_PER_WORKFLOW ?? 200
  );
  const pruneExecutions = () => {
    try {
      const removed = storage.pruneExecutions({
        olderThanDays: Number.isFinite(retentionDays) ? retentionDays : 30,
        keepPerWorkflow: Number.isFinite(keepPerWorkflow) ? keepPerWorkflow : 200,
      });
      if (removed > 0) console.log(`[retention] pruned ${removed} executions`);
    } catch (err) {
      console.error(
        '[retention] prune failed:',
        err instanceof Error ? err.message : err
      );
    }
  };
  pruneExecutions();
  setInterval(pruneExecutions, 6 * 60 * 60 * 1000).unref();

  scheduler.syncAll(await storage.listWorkflows());

  const deps: RouteDeps = {
    storage,
    scheduler,
    pluginRegistry,
    credentialsStore,
    envStore,
    workspaces,
    queue,
    userStore,
    aiUsage,
    authTokens,
    mfa,
    sendEmail,
    servicesFor,
    canAccessWorkflow: createWorkflowAccess(workspaces),
  };

  const app = express();
  app.disable('x-powered-by');
  // Security headers. A pragmatic CSP that keeps the Vite bundle working
  // (inline styles are required by Tailwind) while blocking inline scripts and
  // cross-origin injection.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://www.google.com'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
      hsts:
        process.env.NODE_ENV === 'production'
          ? { maxAge: 15_552_000, includeSubDomains: true, preload: false }
          : false,
    })
  );
  const corsPolicy = createCorsPolicy();
  app.use(corsPolicy.originGuard);
  app.use(corsPolicy.corsMiddleware);
  app.use(
    express.json({
      limit: '2mb',
      // Keep the raw bytes so webhook triggers can verify HMAC signatures.
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    })
  );

  // One structured line per request, with a correlation id for support.
  app.use((req, res, next) => {
    const startedAt = Date.now();
    const requestId = crypto.randomUUID().slice(0, 8);
    res.setHeader('x-request-id', requestId);
    res.on('finish', () => {
      if (req.path === '/api/health') return;
      console.log(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'info',
          requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          ms: Date.now() - startedAt,
        })
      );
    });
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/ready', (_req, res) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      res.json({ ok: true, queued: queue.getStats().queued });
    } catch (err) {
      res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Lightweight metrics endpoint for self-hosters (Prometheus-style JSON).
  // In production, require METRICS_SECRET or restrict to loopback callers.
  app.get('/metrics', async (req, res) => {
    const metricsSecret = (process.env.METRICS_SECRET ?? '').trim();
    if (metricsSecret) {
      const auth = req.get('authorization');
      const bearer = auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
      const provided = (req.get('x-metrics-secret') ?? bearer).trim();
      const a = Buffer.from(provided);
      const b = Buffer.from(metricsSecret);
      if (!provided || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Unauthorized metrics access' });
        return;
      }
    } else if (process.env.NODE_ENV === 'production') {
      const ip = req.ip ?? req.socket.remoteAddress ?? '';
      const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
      if (!isLoopback) {
        res.status(403).json({ error: 'Metrics endpoint is restricted to internal/loopback access' });
        return;
      }
    }
    const mem = process.memoryUsage();
    res.json({
      uptimeSec: Math.round(process.uptime()),
      memory: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal,
      },
      queue: queue.getStats(),
      workflows: (await storage.listWorkflows()).length,
    });
  });

  // Resolve the bearer token once and reject tokens whose session version was
  // revoked (logout-all, future password changes).
  app.use((req, _res, next) => {
    const auth = req.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : undefined;
    const claims = token ? verifyTokenPayload(token) : null;
    let userId: string | undefined;
    if (claims) {
      const version = userStore.getTokenVersion(claims.uid);
      if (version !== undefined && version === claims.ver) userId = claims.uid;
    }
    const authed = req as Request & { authChecked?: boolean; authUserId?: string };
    authed.authChecked = true;
    authed.authUserId = userId;
    next();
  });

  const authRateLimiter = createRateLimiter({
    db,
    windowMs: 60_000,
    max: Number(process.env.AUTH_RATE_LIMIT || 10),
  });

  app.use(workflowRoutes(deps));
  app.use(executionRoutes(deps));
  app.use(
    aiRoutes(deps, {
      aiRateLimiter: createRateLimiter({
        db,
        windowMs: 60_000,
        max: Number(process.env.AI_RATE_LIMIT || 20),
      }),
    })
  );
  app.use(resourceRoutes(deps));
  app.use(authRoutes(deps, { authRateLimiter }));
  app.use(accountRoutes(deps, { throttle: authRateLimiter }));
  app.use(workspaceRoutes(deps));
  app.use(
    integrationRoutes(deps, {
      webhookRateLimiter: createRateLimiter({
        db,
        windowMs: 60_000,
        max: Number(process.env.WEBHOOK_RATE_LIMIT || 60),
      }),
      emailRateLimiter: createRateLimiter({
        db,
        windowMs: 60_000,
        max: Number(process.env.EMAIL_RATE_LIMIT || 60),
      }),
      webhookTestEvents: new Map<string, unknown>(),
    })
  );

  const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: 'error',
        method: req.method,
        path: req.path,
        error: message,
      })
    );
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(errorHandler);

  // Serve the built React frontend in production when client/dist exists.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(here, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(
      '/assets',
      express.static(path.join(clientDist, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(clientDist, { maxAge: 0 }));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/webhook/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return {
    app,
    db,
    storage,
    scheduler,
    pluginRegistry,
    credentialsStore,
    memoryStore,
    userStore,
    envStore,
    queue,
    workspaces,
    aiUsage,
  };
}

