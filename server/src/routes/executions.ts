import { Router, type Request, type Response } from 'express';
import {
  continueDebugSession,
  executeWorkflow,
  resumeApprovalExecution,
  retryFailedNode,
  startDebugSession,
  stepDebugSession,
} from '../engine.js';
import { getRequestUserId } from '../http/requestAuth.js';
import type { RouteDeps } from './deps.js';

export function executionRoutes({
  storage,
  servicesFor,
  canAccessWorkflow,
}: RouteDeps): Router {
  const router = Router();

  router.get('/api/executions', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const workflowId =
      typeof req.query.workflowId === 'string' ? req.query.workflowId : undefined;
    // Clamp so a hostile ?limit=999999999 cannot force a huge result set (and
    // a non-numeric value must not reach SQL as NaN).
    const requestedLimit = Number(req.query.limit);
    const allWorkflows = await storage.listWorkflows(reqUserId);
    const allowedWorkflows = reqUserId
      ? allWorkflows
      : allWorkflows.filter((w) => !w.userId && !w.workspaceId);
    const allowedIds = new Set(allowedWorkflows.map((w) => w.id));
    if (workflowId && !allowedIds.has(workflowId)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 200)
      : 50;
    const executions = await storage.listExecutions(workflowId, limit);
    res.json(executions.filter((e) => allowedIds.has(e.workflowId)));
  });

  const loadExecutionWorkflow = async (req: Request, res: Response) => {
    const exec = await storage.getExecution(String(req.params.id));
    if (!exec) {
      res.status(404).json({ error: 'Execution not found' });
      return undefined;
    }
    const wf = await storage.getWorkflow(exec.workflowId);
    if (!wf || !canAccessWorkflow(wf, getRequestUserId(req))) {
      res.status(404).json({ error: 'Execution not found' });
      return undefined;
    }
    return { exec, wf };
  };

  router.post('/api/executions/:id/approve', async (req, res) => {
    const loaded = await loadExecutionWorkflow(req, res);
    if (!loaded) return;
    const { exec, wf } = loaded;
    try {
      const updated = await resumeApprovalExecution(
        exec,
        wf,
        true,
        typeof req.body?.comment === 'string' ? req.body.comment : undefined,
        servicesFor(wf.userId, wf.workspaceId)
      );
      await storage.saveExecution(updated);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/executions/:id/reject', async (req, res) => {
    const loaded = await loadExecutionWorkflow(req, res);
    if (!loaded) return;
    const { exec, wf } = loaded;
    try {
      const updated = await resumeApprovalExecution(
        exec,
        wf,
        false,
        typeof req.body?.comment === 'string' ? req.body.comment : undefined,
        servicesFor(wf.userId, wf.workspaceId)
      );
      await storage.saveExecution(updated);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/executions/:id/replay', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const prev = await storage.getExecution(req.params.id);
    if (!prev) {
      res.status(404).json({ error: 'Execution not found' });
      return;
    }
    const workflow = await storage.getWorkflow(prev.workflowId);
    if (!workflow || !canAccessWorkflow(workflow, reqUserId)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const triggerNode =
      workflow.nodes.find((n) => n.data.kind === prev.triggerType) ??
      workflow.nodes.find((n) => n.data.kind.startsWith('trigger:'));
    const originalPayload = prev.nodeResults[0]?.input;
    const replayed = await executeWorkflow(
      workflow,
      prev.triggerType,
      originalPayload,
      triggerNode?.id,
      servicesFor(workflow.userId, workflow.workspaceId)
    );
    await storage.saveExecution(replayed);
    storage.recordAudit(
      'execution.replay',
      'execution',
      replayed.id,
      reqUserId,
      `Replayed ${prev.id}`
    );
    res.json(replayed);
  });

  // --- Node-by-Node Debugger & Retry Routes ---
  router.post('/api/workflows/:id/debug/start', async (req, res) => {
    const workflow = await storage.getWorkflow(req.params.id);
    if (!workflow || !canAccessWorkflow(workflow, getRequestUserId(req))) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const triggerNode =
      workflow.nodes.find((n) => n.data.kind === 'trigger:manual') ??
      workflow.nodes.find((n) => n.data.kind.startsWith('trigger:'));
    const triggerType = triggerNode?.data.kind ?? 'trigger:manual';
    const payload =
      req.body && Object.keys(req.body).length > 0 ? req.body.payload ?? req.body : undefined;
    try {
      const exec = startDebugSession(workflow, triggerType as never, payload, triggerNode?.id);
      await storage.saveExecution(exec);
      res.status(201).json(exec);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/executions/:id/debug/step', async (req, res) => {
    const loaded = await loadExecutionWorkflow(req, res);
    if (!loaded) return;
    const { exec, wf } = loaded;
    const updated = await stepDebugSession(exec, wf, servicesFor(wf.userId, wf.workspaceId));
    await storage.saveExecution(updated);
    res.json(updated);
  });

  router.post('/api/executions/:id/debug/continue', async (req, res) => {
    const loaded = await loadExecutionWorkflow(req, res);
    if (!loaded) return;
    const { exec, wf } = loaded;
    const updated = await continueDebugSession(exec, wf, servicesFor(wf.userId, wf.workspaceId));
    await storage.saveExecution(updated);
    res.json(updated);
  });

  router.post('/api/executions/:id/debug/stop', async (req, res) => {
    const loaded = await loadExecutionWorkflow(req, res);
    if (!loaded) return;
    const { exec } = loaded;
    exec.status = exec.status === 'error' ? 'error' : 'success';
    exec.checkpoint = undefined;
    exec.finishedAt = new Date().toISOString();
    await storage.saveExecution(exec);
    res.json(exec);
  });

  router.post('/api/executions/:id/retry-node/:nodeId', async (req, res) => {
    const loaded = await loadExecutionWorkflow(req, res);
    if (!loaded) return;
    const { exec, wf } = loaded;
    try {
      const updated = await retryFailedNode(exec, wf, req.params.nodeId, servicesFor(wf.userId, wf.workspaceId));
      await storage.saveExecution(updated);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/insights', async (req, res) => {
    const reqUserId = getRequestUserId(req);
    const [allWorkflows, allExecutions] = await Promise.all([
      storage.listWorkflows(reqUserId),
      storage.listExecutions(undefined, 200),
    ]);
    const workflows = reqUserId
      ? allWorkflows
      : allWorkflows.filter((w) => !w.userId && !w.workspaceId);
    const allowedIds = new Set(workflows.map((w) => w.id));
    const executions = allExecutions.filter((e) => allowedIds.has(e.workflowId));
    const total = executions.length;
    const succeeded = executions.filter((e) => e.status === 'success').length;
    const failed = executions.filter((e) => e.status === 'error').length;
    const avgDurationMs =
      total > 0
        ? Math.round(executions.reduce((sum, e) => sum + (e.durationMs ?? 0), 0) / total)
        : 0;

    const byWorkflow = workflows.map((wf) => {
      const wfExecs = executions.filter((e) => e.workflowId === wf.id);
      const wfOk = wfExecs.filter((e) => e.status === 'success').length;
      return {
        id: wf.id,
        name: wf.name,
        active: wf.active,
        totalRuns: wfExecs.length,
        successCount: wfOk,
        errorCount: wfExecs.length - wfOk,
      };
    });

    res.json({
      totalExecutions: total,
      succeeded,
      failed,
      successRate: total > 0 ? Math.round((succeeded / total) * 100) : 100,
      avgDurationMs,
      activeWorkflows: workflows.filter((w) => w.active).length,
      totalWorkflows: workflows.length,
      byWorkflow,
    });
  });

  router.get('/api/audit-logs', (req, res) => {
    res.json(storage.listAuditLogs(getRequestUserId(req), 50));
  });

  return router;
}
