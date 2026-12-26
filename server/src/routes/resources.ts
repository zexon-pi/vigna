import { Router } from 'express';
import { canAccessResource } from '../http/access.js';
import { getRequestUserId, requireUserId } from '../http/requestAuth.js';
import { redactRecord } from '../crypto.js';
import type { RouteDeps } from './deps.js';

export function resourceRoutes({
  pluginRegistry,
  credentialsStore,
  envStore,
  queue,
  workspaces,
}: RouteDeps): Router {
  const router = Router();

  // --- Environment variables (per user) ---
  router.get('/api/env', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    res.json(envStore.list(userId).map((v) => ({ ...v, value: '••••••••' })));
  });

  router.post('/api/env', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const key = String(req.body?.key || '').trim();
    const value = String(req.body?.value ?? '');
    if (!key) {
      res.status(400).json({ error: 'Key is required' });
      return;
    }
    res.status(201).json(envStore.set(userId, key, value));
  });

  router.delete('/api/env/:key', (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    res.json({ deleted: envStore.delete(userId, req.params.key) });
  });

  // --- Plugins ---
  router.get('/api/plugins', async (req, res) => {
    res.json(await pluginRegistry.listPlugins(getRequestUserId(req)));
  });

  router.post('/api/plugins', async (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Plugin name is required (max 80 chars)' });
      return;
    }
    if (body.handlerCode !== undefined && (typeof body.handlerCode !== 'string' || body.handlerCode.length > 50_000)) {
      res.status(400).json({ error: 'handlerCode must be a string <= 50,000 characters' });
      return;
    }
    if (body.fields !== undefined && !Array.isArray(body.fields)) {
      res.status(400).json({ error: 'fields must be an array' });
      return;
    }
    if (body.capabilities !== undefined && !Array.isArray(body.capabilities)) {
      res.status(400).json({ error: 'capabilities must be an array' });
      return;
    }
    const sanitized = {
      id: typeof body.id === 'string' ? body.id.trim().slice(0, 64) : '',
      name,
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 300) : 'Custom workflow plugin',
      category: typeof body.category === 'string' ? body.category.trim().slice(0, 40) : 'Custom',
      accent: typeof body.accent === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.accent) ? body.accent : '#10b981',
      fields: Array.isArray(body.fields) ? body.fields.slice(0, 30) : [],
      ...(typeof body.handlerCode === 'string' ? { handlerCode: body.handlerCode } : {}),
      ...(Array.isArray(body.capabilities) ? { capabilities: body.capabilities.slice(0, 20) } : {}),
    };
    res.status(201).json(await pluginRegistry.addCustomPlugin(sanitized, userId));
  });

  router.post('/api/plugins/:id/toggle', async (req, res) => {
    if (!requireUserId(req, res)) return;
    const updated = await pluginRegistry.togglePlugin(
      req.params.id,
      getRequestUserId(req)
    );
    if (!updated) {
      res.status(404).json({ error: 'Plugin not found' });
      return;
    }
    res.json(updated);
  });

  router.delete('/api/plugins/:id', async (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const deleted = await pluginRegistry.deleteCustomPlugin(req.params.id, userId);
    if (!deleted) {
      res.status(404).json({ error: 'Custom plugin not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // --- Credentials ---
  router.get('/api/credentials', async (req, res) => {
    const userId = getRequestUserId(req);
    const workspaceIds = userId ? workspaces.listForUser(userId).map((w) => w.id) : [];
    const list = await credentialsStore.list(userId, workspaceIds);
    const visible = userId ? list : list.filter((c) => !c.userId);
    res.json(visible.map((c) => ({ ...c, data: redactRecord(c.data) })));
  });

  router.post('/api/credentials', async (req, res) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    let workspaceId = (req.body as { workspaceId?: string }).workspaceId;
    const credentialId = typeof req.body?.id === 'string' ? req.body.id : undefined;
    let existingWorkspaceId: string | undefined;
    if (credentialId) {
      const existing = await credentialsStore.get(credentialId);
      if (!existing) {
        res.status(404).json({ error: 'Credential not found' });
        return;
      }
      existingWorkspaceId = existing.workspaceId;
      workspaceId ??= existingWorkspaceId;
    }
    if (workspaceId) {
      const role = workspaces.getMemberRole(workspaceId, userId);
      if (!role || (role !== 'owner' && role !== 'editor')) {
        res.status(403).json({ error: 'You are not allowed to modify credentials in this workspace' });
        return;
      }
    }
    if (credentialId) {
      const existing = await credentialsStore.get(credentialId);
      if (!existing) {
        res.status(404).json({ error: 'Credential not found' });
        return;
      }
      const workspaceRole =
        existing.workspaceId
          ? workspaces.getMemberRole(existing.workspaceId, userId)
          : null;
      if (
        (existing.userId && existing.userId !== userId) ||
        (!existing.userId && !existing.workspaceId) ||
        (existing.workspaceId && (!workspaceRole || (workspaceRole !== 'owner' && workspaceRole !== 'editor')))
      ) {
        res.status(403).json({ error: 'You are not allowed to modify this credential' });
        return;
      }
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim() : '';
    if (!name || !provider || typeof req.body?.data !== 'object' || req.body.data === null) {
      res.status(400).json({ error: 'Name, provider, and credential data are required' });
      return;
    }
    const saved = await credentialsStore.save({
      id: credentialId,
      name,
      provider,
      data: req.body.data,
      userId,
      workspaceId,
    });
    res.status(201).json({ ...saved, data: redactRecord(saved.data) });
  });

  router.post('/api/credentials/:id/rotate', async (req, res) => {
    const existing = await credentialsStore.get(req.params.id);
    const reqUserId = requireUserId(req, res);
    if (!reqUserId) return;
    if (!existing) {
      res.status(404).json({ error: 'Credential not found' });
      return;
    }
    const workspaceRole = existing.workspaceId
      ? workspaces.getMemberRole(existing.workspaceId, reqUserId)
      : null;
    if (
      (existing.userId && existing.userId !== reqUserId) ||
      (existing.workspaceId && (!workspaceRole || (workspaceRole !== 'owner' && workspaceRole !== 'editor')))
    ) {
      res.status(403).json({ error: 'You are not allowed to modify this credential' });
      return;
    }
    if (typeof req.body?.data !== 'object' || req.body.data === null) {
      res.status(400).json({ error: 'New credential data is required' });
      return;
    }
    const saved = await credentialsStore.save({
      id: existing.id,
      name: typeof req.body?.name === 'string' ? req.body.name : existing.name,
      provider: existing.provider,
      data: req.body.data,
      userId: existing.userId,
      workspaceId: existing.workspaceId,
    });
    res.json({ ...saved, data: redactRecord(saved.data) });
  });

  router.delete('/api/credentials/:id', async (req, res) => {
    const existing = await credentialsStore.get(req.params.id);
    const reqUserId = requireUserId(req, res);
    if (!reqUserId) return;
    const workspaceRole =
      existing?.workspaceId && reqUserId
        ? workspaces.getMemberRole(existing.workspaceId, reqUserId)
        : null;
    if (
      !existing ||
      (!existing.userId && !existing.workspaceId) ||
      (existing.userId && existing.userId !== reqUserId) ||
      (existing.workspaceId && (!workspaceRole || (workspaceRole !== 'owner' && workspaceRole !== 'editor')))
    ) {
      res.status(404).json({ error: 'Credential not found' });
      return;
    }
    await credentialsStore.delete(req.params.id);
    res.json({ deleted: true });
  });

  // --- Execution queue ---
  router.get('/api/queue', (req, res) => {
    res.json(queue.getStats(getRequestUserId(req)));
  });

  router.post('/api/queue/:id/retry', (req, res) => {
    const job = queue.retry(req.params.id, getRequestUserId(req));
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    res.json(job);
  });

  router.get('/api/queue/:jobId', (req, res) => {
    const job = queue.getJob(req.params.jobId);
    if (!job || !canAccessResource(job.userId, getRequestUserId(req))) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    res.json(job);
  });

  return router;
}
