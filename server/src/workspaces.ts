import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { PlanTier, TeamRole, UsageSummary, Workspace, WorkspaceMember } from '@automate/shared';

export const PLAN_LIMITS: Record<PlanTier, { executions: number; workflows: number }> = {
  free: { executions: 100, workflows: 10 },
  pro: { executions: 5000, workflows: 100 },
  team: { executions: 25000, workflows: 1000 },
};

export class WorkspaceStore {
  constructor(private db: DatabaseSync) {}

  listForUser(userId: string): Workspace[] {
    const rows = this.db
      .prepare(
        `SELECT w.id, w.name, w.plan, w.owner_id, w.created_at, m.role
         FROM workspaces w
         JOIN workspace_members m ON m.workspace_id = w.id
         WHERE m.user_id = ?
         ORDER BY w.created_at ASC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      plan: String(r.plan) as PlanTier,
      ownerId: String(r.owner_id),
      createdAt: String(r.created_at),
      role: String(r.role) as TeamRole,
    }));
  }

  getById(id: string): Workspace | undefined {
    const r = this.db
      .prepare('SELECT id, name, plan, owner_id, created_at FROM workspaces WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    return {
      id: String(r.id),
      name: String(r.name),
      plan: String(r.plan) as PlanTier,
      ownerId: String(r.owner_id),
      createdAt: String(r.created_at),
    };
  }

  create(name: string, ownerId: string, plan: PlanTier = 'free'): Workspace {
    const id = `ws-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    const cleanName = name.trim() || 'Team Workspace';
    this.db
      .prepare('INSERT INTO workspaces (id, name, plan, owner_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, cleanName, plan, ownerId, createdAt);
    this.db
      .prepare(
        'INSERT INTO workspace_members (workspace_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)'
      )
      .run(id, ownerId, 'owner', createdAt);
    return { id, name: cleanName, plan, ownerId, createdAt, role: 'owner' };
  }

  getMemberRole(workspaceId: string, userId: string): TeamRole | null {
    const row = this.db
      .prepare('SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
      .get(workspaceId, userId) as { role: string } | undefined;
    return row ? (row.role as TeamRole) : null;
  }

  listMembers(workspaceId: string): WorkspaceMember[] {
    const rows = this.db
      .prepare(
        `SELECT m.workspace_id, m.user_id, u.email, u.name, m.role, m.joined_at
         FROM workspace_members m
         JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = ?
         ORDER BY m.joined_at ASC`
      )
      .all(workspaceId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      workspaceId: String(r.workspace_id),
      userId: String(r.user_id),
      email: String(r.email),
      name: String(r.name),
      role: String(r.role) as TeamRole,
      joinedAt: String(r.joined_at),
    }));
  }

  addMemberByEmail(workspaceId: string, email: string, role: TeamRole): WorkspaceMember {
    const normalized = email.trim().toLowerCase();
    const user = this.db
      .prepare('SELECT id, email, name FROM users WHERE email = ?')
      .get(normalized) as { id: string; email: string; name: string } | undefined;
    if (!user) {
      throw new Error(`No registered user found for ${normalized}`);
    }
    const joinedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(workspace_id, user_id) DO UPDATE SET role = excluded.role`
      )
      .run(workspaceId, user.id, role, joinedAt);
    return {
      workspaceId,
      userId: user.id,
      email: user.email,
      name: user.name,
      role,
      joinedAt,
    };
  }

  removeMember(workspaceId: string, userId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
      .run(workspaceId, userId);
    return Number(res.changes) > 0;
  }

  getUserPlan(userId?: string): PlanTier {
    if (!userId) return 'free';
    const row = this.db.prepare('SELECT plan FROM users WHERE id = ?').get(userId) as
      | { plan?: string }
      | undefined;
    const plan = row?.plan;
    if (plan === 'pro' || plan === 'team') return plan;
    return 'free';
  }

  setUserPlan(userId: string, plan: PlanTier): void {
    this.db.prepare('UPDATE users SET plan = ? WHERE id = ?').run(plan, userId);
  }

  getUsageSummary(userId?: string): UsageSummary {
    const plan = this.getUserPlan(userId);
    const limits = PLAN_LIMITS[plan];
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const since = monthStart.toISOString();

    const execRow = userId
      ? (this.db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM executions e
             JOIN workflows w ON w.id = e.workflow_id
             WHERE e.started_at >= ? AND (w.user_id = ? OR w.user_id IS NULL)`
          )
          .get(since, userId) as { cnt: number })
      : (this.db
          .prepare('SELECT COUNT(*) AS cnt FROM executions WHERE started_at >= ?')
          .get(since) as { cnt: number });

    const wfRow = userId
      ? (this.db
          .prepare('SELECT COUNT(*) AS cnt FROM workflows WHERE user_id = ?')
          .get(userId) as { cnt: number })
      : (this.db.prepare('SELECT COUNT(*) AS cnt FROM workflows').get() as { cnt: number });

    return {
      plan,
      executionsUsed: Number(execRow?.cnt ?? 0),
      executionsLimit: limits.executions,
      workflowsUsed: Number(wfRow?.cnt ?? 0),
      workflowsLimit: limits.workflows,
    };
  }
}
