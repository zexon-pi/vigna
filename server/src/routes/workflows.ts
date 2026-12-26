import { Router } from 'express';
import crypto from 'node:crypto';
import type { Workflow } from '@automate/shared';
import { cancelWorkflowExecution, executeSingleNode, executeWorkflow } from '../engine.js';
import { validateWorkflow } from '../validation.js';
import {
  extractInlineSecrets,
  redactWorkflowForSharing,
  stripCredentials,
} from '../secrets.js';
import { getRequestUserId } from '../http/requestAuth.js';
import type { RouteDeps } from './deps.js';

const TRIGGER_TYPES =
  'trigger:manual' as const;

export function workflowRoutes({
  storage,
  scheduler,
  workspaces,
  queue,
  servicesFor,
  canAccessWorkflow,
  credentialsStore,
  pluginRegistry,
}: RouteDeps): Router {
  const router = Router();

  const findTrigger = (workflow: Workflow) =>
    workflow.nodes.find((n) => n.data.kind === 'trigger:manual') ??
    workflow.nodes.find((n) => n.data.kind.startsWith('trigger:'));

  router.post('/api/workflows/:id/cancel', async (req, res) => {
    const workflow = await storage.getWorkflow(req.params.id);
    if (!workflow || !canAccessWorkflow(workflow, getRequestUserId(req), true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    if (!cancelWorkflowExecution(workflow.id)) {
      res.status(409).json({ cancelling: false, error: 'Workflow is not running' });
      return;
    }
    res.json({ cancelling: true, workflowId: workflow.id });
  });

  router.get('/api/workflows', async (req, res) => {
    const userId = getRequestUserId(req);
    const workflows = await storage.listWorkflows(userId);
    // Anonymous callers only see instance-wide workflows, never tenant data.
    res.json(userId ? workflows : workflows.filter((w) => !w.userId && !w.workspaceId));
  });

  router.get('/api/workflows/:id', async (req, res) => {
    const workflow = await storage.getWorkflow(req.params.id);
    if (!workflow || !canAccessWorkflow(workflow, getRequestUserId(req))) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    res.json(workflow);
  });

  router.post('/api/workflows', async (req, res) => {
    const userId = getRequestUserId(req);
    const workspaceId =
      typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : undefined;
    if (workspaceId && (!userId || !workspaces.getMemberRole(workspaceId, userId))) {
      res.status(403).json({ error: 'You are not a member of this workspace' });
      return;
    }
    // Ownership always comes from the verified token, never from the request body.
    // A client-supplied id would upsert (and take over) an existing workflow, and
    // share state is only ever set through the share endpoint.
    const { id: _ignoredId, shareToken: _ignoredShare, isPublic: _ignoredPublic, ...body } =
      (req.body ?? {}) as Record<string, unknown>;
    const { workflow: clean } = await extractInlineSecrets(
      { ...body, userId, workspaceId } as Workflow,
      credentialsStore,
      pluginRegistry,
      // Workspace workflows run without a user context, so their secrets are
      // stored instance-side; personal workflows keep them owner-scoped.
      workspaceId ? undefined : userId
    );
    const saved = await storage.saveWorkflow({ ...clean, userId, workspaceId });
    storage.saveWorkflowVersion(saved, userId);
    storage.recordAudit('workflow.create', 'workflow', saved.id, userId, saved.name);
    scheduler.syncWorkflow(saved);
    res.status(201).json(saved);
  });

  router.put('/api/workflows/:id', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const existing = await storage.getWorkflow(req.params.id);
    if (existing && !canAccessWorkflow(existing, reqUserId, true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const nextWorkspaceId =
      req.body?.workspaceId !== undefined
        ? typeof req.body.workspaceId === 'string'
          ? req.body.workspaceId
          : undefined
        : existing?.workspaceId;
    if (nextWorkspaceId && (!reqUserId || !workspaces.getMemberRole(nextWorkspaceId, reqUserId))) {
      res.status(403).json({ error: 'You are not a member of this workspace' });
      return;
    }
    const ownerId = existing?.userId ?? (existing?.workspaceId ? undefined : reqUserId);
    const { workflow: clean } = await extractInlineSecrets(
      {
        ...req.body,
        id: req.params.id,
        userId: ownerId,
        workspaceId: nextWorkspaceId,
      } as Workflow,
      credentialsStore,
      pluginRegistry,
      ownerId
    );
    const saved = await storage.saveWorkflow({
      ...clean,
      id: req.params.id,
      userId: ownerId,
      workspaceId: nextWorkspaceId,
    });
    storage.saveWorkflowVersion(saved, reqUserId);
    storage.recordAudit('workflow.update', 'workflow', saved.id, reqUserId, saved.name);
    scheduler.syncWorkflow(saved);
    res.json(saved);
  });

  router.delete('/api/workflows/:id', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const existing = await storage.getWorkflow(req.params.id);
    if (!existing || !canAccessWorkflow(existing, reqUserId, true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    await storage.deleteWorkflow(req.params.id);
    storage.recordAudit('workflow.delete', 'workflow', req.params.id, reqUserId, existing.name);
    scheduler.syncAll(await storage.listWorkflows());
    res.json({ deleted: true });
  });

  router.post('/api/workflows/:id/toggle', async (req, res) => {
    const existing = await storage.getWorkflow(req.params.id);
    if (!existing || !canAccessWorkflow(existing, getRequestUserId(req), true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const updated: Workflow = await storage.saveWorkflow({
      ...existing,
      active: !existing.active,
    });
    scheduler.syncWorkflow(updated);
    res.json(updated);
  });

  router.post('/api/workflows/:id/share', async (req, res) => {
    const existing = await storage.getWorkflow(req.params.id);
    if (!existing || !canAccessWorkflow(existing, getRequestUserId(req), true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const isPublic = req.body?.isPublic !== undefined ? Boolean(req.body.isPublic) : true;
    // Unsharing revokes the link instead of leaving a live token behind.
    const shareToken = isPublic
      ? existing.shareToken || crypto.randomBytes(12).toString('hex')
      : undefined;
    const updated = await storage.saveWorkflow({ ...existing, isPublic, shareToken });
    res.json(updated);
  });

  router.get('/api/shared/:token', async (req, res) => {
    const workflow = await storage.getWorkflowByShareToken(req.params.token);
    if (!workflow) {
      res.status(404).json({ error: 'Shared workflow not found' });
      return;
    }
    const { userId: _u, workspaceId: _w, ...safeWorkflow } = workflow;
    res.json(redactWorkflowForSharing(safeWorkflow as Workflow));
  });

  router.post('/api/shared/:token/clone', async (req, res) => {
    const workflow = await storage.getWorkflowByShareToken(req.params.token);
    if (!workflow) {
      res.status(404).json({ error: 'Shared workflow not found' });
      return;
    }
    const reqUserId = getRequestUserId(req);
    const workspaceId =
      typeof req.body?.workspaceId === 'string' ? req.body.workspaceId : undefined;
    if (workspaceId && (!reqUserId || !workspaces.getMemberRole(workspaceId, reqUserId))) {
      res.status(403).json({ error: 'You are not a member of this workspace' });
      return;
    }
    // Credentials stay with the source owner; the clone must reconnect them.
    const safe = stripCredentials(workflow);
    const cloned = await storage.saveWorkflow({
      name: `${workflow.name} (Copy)`,
      description: workflow.description,
      active: false,
      nodes: safe.nodes,
      edges: safe.edges,
      userId: reqUserId,
      workspaceId,
      isPublic: false,
    });
    res.status(201).json(cloned);
  });

  router.get('/api/workflows/:id/versions', async (req, res) => {
    const wf = await storage.getWorkflow(req.params.id);
    if (!wf || !canAccessWorkflow(wf, getRequestUserId(req))) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    res.json(storage.listWorkflowVersions(wf.id));
  });

  router.post('/api/workflows/:id/versions/:versionId/restore', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const wf = await storage.getWorkflow(req.params.id);
    if (!wf || !canAccessWorkflow(wf, reqUserId, true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const ver = storage.getWorkflowVersion(req.params.versionId);
    if (!ver || ver.workflowId !== wf.id) {
      res.status(404).json({ error: 'Version not found' });
      return;
    }
    const { workflow: clean } = await extractInlineSecrets(
      { ...wf, name: ver.name, nodes: ver.nodes, edges: ver.edges },
      credentialsStore,
      pluginRegistry,
      wf.userId
    );
    const restored = await storage.saveWorkflow({ ...clean });
    storage.saveWorkflowVersion(restored, reqUserId);
    storage.recordAudit(
      'workflow.restore_version',
      'workflow',
      restored.id,
      reqUserId,
      `Restored v${ver.version}`
    );
    scheduler.syncWorkflow(restored);
    res.json(restored);
  });

  router.post('/api/workflows/:id/enqueue', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const workflow = await storage.getWorkflow(req.params.id);
    if (!workflow || !canAccessWorkflow(workflow, reqUserId, true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const triggerNode = findTrigger(workflow);
    const triggerType = triggerNode?.data.kind ?? TRIGGER_TYPES;
    const payload =
      req.body && Object.keys(req.body).length > 0 ? req.body.payload ?? req.body : undefined;
    const idempotencyKey =
      (typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key']
        : undefined) ??
      (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

    const job = queue.enqueue(
      workflow.id,
      async () => {
        const exec = await executeWorkflow(
          workflow,
          triggerType as never,
          payload,
          triggerNode?.id,
          servicesFor(workflow.userId, workflow.workspaceId)
        );
        await storage.saveExecution(exec);
        return exec.id;
      },
      { userId: reqUserId, idempotencyKey }
    );

    res.status(202).json(job);
  });

  router.post('/api/workflows/:id/validate', async (req, res) => {
    const stored = await storage.getWorkflow(req.params.id);
    const reqUserId = getRequestUserId(req);
    if (stored && !canAccessWorkflow(stored, reqUserId)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const wf = (req.body && req.body.nodes ? req.body : stored) as Workflow | undefined;
    if (!wf) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    res.json(validateWorkflow(wf));
  });

  router.post('/api/workflows/:id/run', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const workflow = await storage.getWorkflow(req.params.id);
    // Running mutates state and spends resources, so read-only members cannot
    // trigger it.
    if (!workflow || !canAccessWorkflow(workflow, reqUserId, true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const dailyLimit = Number(process.env.EXECUTION_DAILY_LIMIT || 0);
    if (dailyLimit > 0 && reqUserId) {
      const since = new Date();
      since.setUTCHours(0, 0, 0, 0);
      const used = await storage.countExecutionsForUserSince(reqUserId, since.toISOString());
      if (used >= dailyLimit) {
        res.status(429).json({ error: 'Daily execution quota reached', limit: dailyLimit, used });
        return;
      }
    }
    const idempotencyKey = req.get('idempotency-key')?.trim();
    if (idempotencyKey && idempotencyKey.length > 200) {
      res.status(400).json({ error: 'Idempotency-Key must be 200 characters or fewer' });
      return;
    }
    if (idempotencyKey) {
      const existing = storage.findIdempotentRun(workflow.id, idempotencyKey);
      if (existing?.executionId) {
        const replay = await storage.getExecution(existing.executionId);
        if (replay) {
          res.setHeader('Idempotent-Replay', 'true');
          res.json(replay);
          return;
        }
      }
      if (existing) {
        res.status(409).json({ error: 'A run with this Idempotency-Key is still in progress' });
        return;
      }
      if (!storage.reserveIdempotentRun(workflow.id, idempotencyKey, reqUserId)) {
        res.status(409).json({ error: 'A run with this Idempotency-Key is still in progress' });
        return;
      }
    }

    const triggerNode = findTrigger(workflow);
    const triggerType = triggerNode?.data.kind ?? TRIGGER_TYPES;
    const payload =
      req.body && Object.keys(req.body).length > 0 ? req.body.payload ?? req.body : undefined;

    try {
      const execution = await executeWorkflow(
        workflow,
        triggerType as never,
        payload,
        triggerNode?.id,
        servicesFor(workflow.userId, workflow.workspaceId)
      );
      await storage.saveExecution(execution);
      if (idempotencyKey) {
        storage.completeIdempotentRun(workflow.id, idempotencyKey, execution.id);
      }
      res.json(execution);
    } catch (err) {
      if (idempotencyKey) storage.releaseIdempotentRun(workflow.id, idempotencyKey);
      throw err;
    }
  });

  router.post('/api/workflows/:id/run-stream', async (req, res) => {
    const workflow = await storage.getWorkflow(req.params.id);
    if (!workflow || !canAccessWorkflow(workflow, getRequestUserId(req), true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }


    const reqUserId = getRequestUserId(req);
    const idempotencyKey = req.get('idempotency-key')?.trim();
    if (idempotencyKey && idempotencyKey.length > 200) {
      res.status(400).json({ error: 'Idempotency-Key must be 200 characters or fewer' });
      return;
    }
    if (idempotencyKey) {
      const existing = storage.findIdempotentRun(workflow.id, idempotencyKey);
      if (existing?.executionId) {
        const replay = await storage.getExecution(existing.executionId);
        if (replay) {
          res.setHeader('Idempotent-Replay', 'true');
          res.json(replay);
          return;
        }
      }
      if (existing) {
        res.status(409).json({ error: 'A run with this Idempotency-Key is still in progress' });
        return;
      }
      if (!storage.reserveIdempotentRun(workflow.id, idempotencyKey, reqUserId)) {
        res.status(409).json({ error: 'A run with this Idempotency-Key is still in progress' });
        return;
      }
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const triggerNode = findTrigger(workflow);
    const triggerType = triggerNode?.data.kind ?? TRIGGER_TYPES;
    const payload =
      req.body && Object.keys(req.body).length > 0 ? req.body.payload ?? req.body : undefined;

    const execution = await executeWorkflow(
      workflow,
      triggerType as never,
      payload,
      triggerNode?.id,
      {
        ...servicesFor(workflow.userId, workflow.workspaceId),
        onNodeProgress: (nodeId, status) => {
          sendEvent('progress', { nodeId, status });
        },
      }
    );
    await storage.saveExecution(execution);
      if (idempotencyKey) {
        storage.completeIdempotentRun(workflow.id, idempotencyKey, execution.id);
      }
    sendEvent('complete', execution);
    res.end();
  });

  router.post('/api/workflows/:id/test-node/:nodeId', async (req, res) => {
    const workflow = await storage.getWorkflow(req.params.id);
    if (!workflow || !canAccessWorkflow(workflow, getRequestUserId(req), true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    try {
      const result = await executeSingleNode(
        workflow,
        req.params.nodeId,
        req.body?.input,
        servicesFor(workflow.userId, workflow.workspaceId)
      );
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Workflow-as-code export: a portable, secret-free snapshot.
  router.get('/api/workflows/:id/export', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const wf = await storage.getWorkflow(req.params.id);
    if (!wf || !canAccessWorkflow(wf, reqUserId)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const safe = stripCredentials(wf);
    res.setHeader('Content-Disposition', `attachment; filename="${wf.name || 'workflow'}.json"`);
    res.json({ version: 1, exportedAt: new Date().toISOString(), workflow: safe });
  });

  // Import a previously exported workflow into the caller's account.
  router.post('/api/workflows/import', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    if (!reqUserId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const body = (req.body ?? {}) as { workflow?: Workflow };
    const incoming = body.workflow;
    if (!incoming || !incoming.name || !Array.isArray(incoming.nodes) || !Array.isArray(incoming.edges)) {
      res.status(400).json({ error: 'Invalid workflow payload' });
      return;
    }
    const workspaceId = typeof incoming.workspaceId === 'string' ? incoming.workspaceId : undefined;
    const { id: _ignoredId, ...incomingRest } = incoming;
    const { workflow: clean } = await extractInlineSecrets(
      {
        ...incomingRest,
        userId: reqUserId,
        workspaceId,
        isPublic: false,
        shareToken: undefined,
      } as Workflow,
      credentialsStore,
      pluginRegistry,
      reqUserId
    );
    const saved = await storage.saveWorkflow(clean);
    storage.recordAudit('workflow.import', 'workflow', saved.id, reqUserId, `Imported "${saved.name}"`);
    scheduler.syncWorkflow(saved);
    res.status(201).json(saved);
  });

  // Dry run: execute without persisting an execution record (for testing).
  router.post('/api/workflows/:id/dry-run', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const workflow = await storage.getWorkflow(req.params.id);
    if (!workflow || !canAccessWorkflow(workflow, reqUserId, true)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const triggerNode = findTrigger(workflow);
    const triggerType = triggerNode?.data.kind ?? TRIGGER_TYPES;
    const payload =
      req.body && Object.keys(req.body).length > 0 ? req.body.payload ?? req.body : undefined;
    const execution = await executeWorkflow(
      workflow,
      triggerType as never,
      payload,
      triggerNode?.id,
      servicesFor(workflow.userId, workflow.workspaceId)
    );
    execution.id = `dry-${execution.id}`;
    res.json(execution);
  });

  return router;
}
