import { Router } from 'express';
import type { TeamRole } from '@automate/shared';
import { getRequestUserId } from '../http/requestAuth.js';
import type { RouteDeps } from './deps.js';

export function workspaceRoutes({ workspaces }: RouteDeps): Router {
  const router = Router();

  router.get('/api/workspaces', (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId) {
      res.json([]);
      return;
    }
    res.json(workspaces.listForUser(userId));
  });

  router.post('/api/workspaces', (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Sign in required to create a workspace' });
      return;
    }
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Workspace name is required' });
      return;
    }
    res.status(201).json(workspaces.create(name, userId, workspaces.getUserPlan(userId)));
  });

  router.get('/api/workspaces/:id/members', (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId || !workspaces.getMemberRole(req.params.id, userId)) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    res.json(workspaces.listMembers(req.params.id));
  });

  router.post('/api/workspaces/:id/members', (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId || workspaces.getMemberRole(req.params.id, userId) !== 'owner') {
      res.status(403).json({ error: 'Only workspace owners can add members' });
      return;
    }
    try {
      const role = (['owner', 'editor', 'viewer'].includes(req.body?.role)
        ? req.body.role
        : 'editor') as TeamRole;
      const member = workspaces.addMemberByEmail(
        req.params.id,
        String(req.body?.email || ''),
        role
      );
      res.status(201).json(member);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete('/api/workspaces/:id/members/:memberId', (req, res) => {
    const userId = getRequestUserId(req);
    if (!userId || workspaces.getMemberRole(req.params.id, userId) !== 'owner') {
      res.status(403).json({ error: 'Only workspace owners can remove members' });
      return;
    }
    res.json({ deleted: workspaces.removeMember(req.params.id, req.params.memberId) });
  });

  // Billing and plan tiers were removed: VIGNA is free and open source, so
  // there is no plan to purchase and no quota to enforce. Both removed routes
  // answer 410 so an old client fails clearly instead of silently ignoring it.
  for (const method of ['get', 'post'] as const) {
    router[method]('/api/billing/usage', (_req, res) => {
      res.status(410).json({ error: 'Usage plans were removed; VIGNA is free and open source' });
    });
    router[method]('/api/billing/upgrade', (_req, res) => {
      res.status(410).json({ error: 'Plans were removed; VIGNA is free and open source' });
    });
  }

  return router;
}
