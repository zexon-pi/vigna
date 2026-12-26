import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { WebhookTriggerConfig, Workflow } from '@automate/shared';
import { executeWorkflow } from '../engine.js';
import { getRequestUserId } from '../http/requestAuth.js';
import type { RouteDeps } from './deps.js';

export interface IntegrationOptions {
  webhookRateLimiter: RequestHandler;
  emailRateLimiter: RequestHandler;
  webhookTestEvents: Map<string, unknown>;
}

export function integrationRoutes(
  { storage, servicesFor, envStore }: RouteDeps,
  { webhookRateLimiter, emailRateLimiter, webhookTestEvents }: IntegrationOptions
): Router {
  const router = Router();

  router.get('/api/webhook-test/:slug', async (req, res) => {
    // Captured payloads contain caller headers and bodies, so scope lookups
    // strictly to workflows belonging to the authenticated caller.
    const reqUserId = getRequestUserId(req);
    const visible = (await storage.listWorkflows(reqUserId)).filter(
      (wf) => (reqUserId ? wf.userId === reqUserId : !wf.userId && !wf.workspaceId)
    );
    const matchingWorkflow = visible.find((wf) =>
      wf.nodes.some(
        (node) =>
          node.data.kind === 'trigger:webhook' &&
          String((node.data.config as { slug?: string }).slug ?? '') === req.params.slug
      )
    );
    if (!matchingWorkflow) {
      res.json({ received: false, payload: null });
      return;
    }
    const key = `${matchingWorkflow.userId ?? 'anon'}:${req.params.slug}`;
    const payload = webhookTestEvents.get(key);
    res.json({ received: payload !== undefined, payload: payload ?? null });
  });

  router.all('/webhook/:slug', webhookRateLimiter, async (req, res) => {
    const slug = String(req.params.slug);
    const payload = {
      method: req.method,
      headers: req.headers,
      query: req.query,
      body: req.body,
      receivedAt: new Date().toISOString(),
    };

    const workflows = await storage.listAllWorkflows();
    const matched: Array<{ workflow: Workflow; nodeId: string }> = [];
    for (const wf of workflows) {
      if (!wf.active) continue;
      for (const node of wf.nodes) {
        if (node.data.kind !== 'trigger:webhook') continue;
        const cfg = node.data.config as WebhookTriggerConfig;
        const methodMatch = !cfg.method || cfg.method === 'ALL' || cfg.method === req.method;
        if (cfg.slug === slug && methodMatch) {
          matched.push({ workflow: wf, nodeId: node.id });
        }
      }
    }

    if (matched.length === 0) {
      res.status(404).json({
        error: `No active webhook found for "${slug}" (${req.method})`,
        capturedForTest: false,
      });
      return;
    }

    // Triggers that name a signing secret require a fresh, signed request:
    // HMAC over "timestamp.nonce.body" plus a one-hour nonce receipt table.
    const rawBody: Buffer = Buffer.isBuffer((req as { rawBody?: Buffer }).rawBody)
      ? ((req as { rawBody?: Buffer }).rawBody as Buffer)
      : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));
    const requireSecret =
      process.env.WEBHOOK_REQUIRE_SECRET === 'true' ||
      (process.env.NODE_ENV === 'production' && process.env.WEBHOOK_REQUIRE_SECRET !== 'false');
    for (const { workflow, nodeId } of matched) {
      const node = workflow.nodes.find((n) => n.id === nodeId);
      const secretEnv = (node?.data.config as WebhookTriggerConfig | undefined)?.secretEnv;
      if (!secretEnv) {
        if (requireSecret) {
          res.status(401).json({
            error: 'This deployment requires a signing secret (secretEnv) on webhook triggers',
          });
          return;
        }
        continue;
      }
      const secret = envStore.getMap(workflow.userId)[secretEnv];
      if (!secret) {
        res.status(500).json({ error: `Webhook secret "${secretEnv}" is not configured` });
        return;
      }
      const timestamp = req.get('x-vigna-timestamp');
      const nonce = req.get('x-vigna-nonce');
      if (!timestamp || !nonce) {
        res.status(401).json({
          error: 'Signed webhooks require x-vigna-timestamp and x-vigna-nonce headers',
        });
        return;
      }
      const parsedTs = Number(timestamp);
      const tsMs = parsedTs < 1e12 ? parsedTs * 1000 : parsedTs;
      if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
        res.status(401).json({ error: 'Stale webhook timestamp' });
        return;
      }
      const provided = String(
        req.get('x-vigna-signature') ?? req.get('x-hub-signature-256') ?? ''
      )
        .replace(/^sha256=/, '')
        .trim();
      const expected = crypto
        .createHmac('sha256', secret)
        .update(`${timestamp}.${nonce}.${rawBody.toString('utf8')}`)
        .digest('hex');
      const actualBuf = Buffer.from(provided, 'hex');
      const expectedBuf = Buffer.from(expected, 'hex');
      const valid =
        actualBuf.length > 0 &&
        actualBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(actualBuf, expectedBuf);
      if (!valid) {
        res.status(401).json({ error: 'Invalid webhook signature' });
        return;
      }
      if (!storage.recordWebhookReceipt(`${workflow.id}:${nonce}`)) {
        res.status(409).json({ error: 'Webhook replay detected' });
        return;
      }
    }

    // Store test payload only after signature & replay verification succeeds,
    // scoped per workflow owner so tenants cannot read each other's payloads.
    for (const { workflow } of matched) {
      webhookTestEvents.set(`${workflow.userId ?? 'anon'}:${slug}`, payload);
      while (webhookTestEvents.size > 500) {
        const oldest = webhookTestEvents.keys().next().value;
        if (oldest === undefined) break;
        webhookTestEvents.delete(oldest);
      }
    }

    const executions = await Promise.all(
      matched.map(async ({ workflow, nodeId }) => {
        const exec = await executeWorkflow(
          workflow,
          'trigger:webhook',
          payload,
          nodeId,
          servicesFor(workflow.userId, workflow.workspaceId)
        );
        await storage.saveExecution(exec);
        return exec;
      })
    );

    const lastOutput = executions[0]?.nodeResults[executions[0].nodeResults.length - 1]?.output as
      | { __webhookResponse?: { statusCode: number; contentType: string; body: string } }
      | undefined;

    if (lastOutput?.__webhookResponse) {
      const custom = lastOutput.__webhookResponse;
      res.status(custom.statusCode).type(custom.contentType).send(custom.body);
      return;
    }

    res.json({
      ok: true,
      triggered: executions.length,
      // Only a run summary: node output can contain tenant data and this
      // endpoint is reachable without authentication.
      executions: executions.map((e) => ({
        id: e.id,
        status: e.status,
        durationMs: e.durationMs,
      })),
    });
  });

  router.post('/api/email-trigger/:alias', emailRateLimiter, async (req, res) => {
    const alias = String(req.params.alias).trim().toLowerCase();
    const workflows = await storage.listAllWorkflows();
    const matched = workflows.filter(
      (wf) =>
        wf.active &&
        wf.nodes.some(
          (n) =>
            n.data.kind === 'trigger:email' &&
            String((n.data.config as { inboxAlias?: string }).inboxAlias || '')
              .trim()
              .toLowerCase() === alias
        )
    );
    if (matched.length === 0) {
      res.status(404).json({ error: `No active workflow listening on email alias "${alias}"` });
      return;
    }
    const results: Array<{ workflowId: string; executionId: string; status: string }> = [];
    for (const wf of matched) {
      const triggerNode = wf.nodes.find((n) => n.data.kind === 'trigger:email')!;
      const subjectFilter = String(
        (triggerNode.data.config as { subjectFilter?: string }).subjectFilter || ''
      ).trim();
      const subject = String(req.body?.subject || '');
      if (subjectFilter && !subject.toLowerCase().includes(subjectFilter.toLowerCase())) {
        continue;
      }
      const exec = await executeWorkflow(
        wf,
        'trigger:email',
        { ...req.body, receivedAt: new Date().toISOString() },
        triggerNode.id,
        servicesFor(wf.userId, wf.workspaceId)
      );
      await storage.saveExecution(exec);
      results.push({ workflowId: wf.id, executionId: exec.id, status: exec.status });
    }
    res.json({ triggered: results.length, executions: results });
  });

  return router;
}
