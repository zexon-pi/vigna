import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AuditLogEntry,
  Execution,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowVersion,
} from '@automate/shared';
import { openDatabase } from './db.js';

function createStarterWorkflows(): Workflow[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'wf-manual-transform',
      name: 'Manual Data Transform',
      description: 'Triggered manually, transforms JSON with JS, then branches on a condition.',
      active: true,
      createdAt: now,
      updatedAt: now,
      nodes: [
        {
          id: 'n1',
          type: 'workflowNode',
          position: { x: 80, y: 160 },
          data: {
            label: 'Manual Trigger',
            kind: 'trigger:manual',
            config: {
              payloadJson: JSON.stringify({ user: 'Alice', score: 85, plan: 'pro' }, null, 2),
            },
          },
        },
        {
          id: 'n2',
          type: 'workflowNode',
          position: { x: 340, y: 160 },
          data: {
            label: 'Enrich Payload',
            kind: 'action:code',
            config: {
              code: `return {\n  ...input,\n  tier: input.score >= 80 ? 'vip' : 'standard',\n  processedAt: new Date().toISOString()\n};`,
            },
          },
        },
        {
          id: 'n3',
          type: 'workflowNode',
          position: { x: 600, y: 160 },
          data: {
            label: 'Is VIP?',
            kind: 'action:condition',
            config: { field: 'tier', operator: 'equals', value: 'vip' },
          },
        },
        {
          id: 'n4',
          type: 'workflowNode',
          position: { x: 880, y: 80 },
          data: {
            label: 'VIP Wait',
            kind: 'action:delay',
            config: { delayMs: 250 },
          },
        },
        {
          id: 'n5',
          type: 'workflowNode',
          position: { x: 880, y: 240 },
          data: {
            label: 'Standard Log',
            kind: 'action:code',
            config: { code: `return { status: 'standard_handled', user: input.user };` },
          },
        },
      ],
      edges: [
        { id: 'e1-2', source: 'n1', target: 'n2' },
        { id: 'e2-3', source: 'n2', target: 'n3' },
        { id: 'e3-4', source: 'n3', sourceHandle: 'true', target: 'n4', label: 'true' },
        { id: 'e3-5', source: 'n3', sourceHandle: 'false', target: 'n5', label: 'false' },
      ],
    },
    {
      id: 'wf-webhook-orders',
      name: 'Webhook Order Receiver',
      description: 'Listens on POST /webhook/orders and processes incoming order payloads.',
      active: true,
      createdAt: now,
      updatedAt: now,
      nodes: [
        {
          id: 'w1',
          type: 'workflowNode',
          position: { x: 80, y: 160 },
          data: {
            label: 'Webhook: /orders',
            kind: 'trigger:webhook',
            config: { slug: 'orders', method: 'POST' },
          },
        },
        {
          id: 'w2',
          type: 'workflowNode',
          position: { x: 360, y: 160 },
          data: {
            label: 'Normalize Order',
            kind: 'action:code',
            config: {
              code: `const body = input.body || {};\nreturn {\n  orderId: body.orderId || 'ORD-NEW',\n  total: Number(body.total || 0),\n  receivedAt: new Date().toISOString()\n};`,
            },
          },
        },
      ],
      edges: [{ id: 'ew1-2', source: 'w1', target: 'w2' }],
    },
    {
      id: 'wf-cron-health',
      name: 'Scheduled Health Check',
      description: 'Polls an HTTP endpoint on a cron schedule (toggle Active to enable).',
      active: false,
      createdAt: now,
      updatedAt: now,
      nodes: [
        {
          id: 'c1',
          type: 'workflowNode',
          position: { x: 80, y: 160 },
          data: {
            label: 'Every Minute',
            kind: 'trigger:cron',
            config: { expression: '* * * * *' },
          },
        },
        {
          id: 'c2',
          type: 'workflowNode',
          position: { x: 360, y: 160 },
          data: {
            label: 'Check Server Health',
            kind: 'action:http',
            config: {
              method: 'GET',
              url: 'http://localhost:3001/api/health',
              headersJson: '{}',
              bodyJson: '',
            },
          },
        },
      ],
      edges: [{ id: 'ec1-2', source: 'c1', target: 'c2' }],
    },
  ];
}

export class Storage {
  private db!: DatabaseSync;
  /** Called after each execution save; used for failure alerts. */
  onExecutionSaved?: (execution: Execution) => void;

  constructor(private dataDir: string, existingDb?: DatabaseSync) {
    if (existingDb) this.db = existingDb;
  }

  async init(): Promise<void> {
    if (!this.db) {
      this.db = await openDatabase(this.dataDir);
    }
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM workflows').get() as {
      cnt: number;
    };
    if (row.cnt === 0) {
      for (const wf of createStarterWorkflows()) {
        await this.saveWorkflow(wf);
      }
    }
  }

  getDatabase(): DatabaseSync {
    return this.db;
  }

  private mapWorkflowRow(row: Record<string, unknown>): Workflow {
    return {
      id: String(row.id),
      userId: row.user_id ? String(row.user_id) : undefined,
      workspaceId: row.workspace_id ? String(row.workspace_id) : undefined,
      folder: row.folder ? String(row.folder) : undefined,
      shareToken: row.share_token ? String(row.share_token) : undefined,
      isPublic: Boolean(row.is_public),
      name: String(row.name),
      description: row.description ? String(row.description) : undefined,
      active: Boolean(row.active),
      errorWorkflowId: row.error_workflow_id ? String(row.error_workflow_id) : undefined,
      notifyOnFailure: row.notify_on_failure_json
        ? (JSON.parse(String(row.notify_on_failure_json)) as Workflow['notifyOnFailure'])
        : undefined,
      nodes: JSON.parse(String(row.nodes_json)) as WorkflowNode[],
      edges: JSON.parse(String(row.edges_json)) as WorkflowEdge[],
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async listWorkflows(userId?: string): Promise<Workflow[]> {
    const rows = userId
      ? (this.db
          .prepare(
            `SELECT * FROM workflows
             WHERE user_id = ?
                OR user_id IS NULL
                OR workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = ?)
             ORDER BY updated_at DESC`
          )
          .all(userId, userId) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM workflows WHERE user_id IS NULL AND workspace_id IS NULL ORDER BY updated_at DESC')
          .all() as Record<string, unknown>[]);
    return rows.map((r) => this.mapWorkflowRow(r));
  }

  /** Internal system lookup across all tenants (e.g. webhook dispatch). */
  async listAllWorkflows(): Promise<Workflow[]> {
    const rows = this.db
      .prepare('SELECT * FROM workflows ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapWorkflowRow(r));
  }

  async getWorkflow(id: string): Promise<Workflow | undefined> {
    const row = this.db.prepare('SELECT * FROM workflows WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapWorkflowRow(row) : undefined;
  }

  async getWorkflowByShareToken(token: string): Promise<Workflow | undefined> {
    const row = this.db
      .prepare('SELECT * FROM workflows WHERE share_token = ? AND is_public = 1')
      .get(token) as Record<string, unknown> | undefined;
    return row ? this.mapWorkflowRow(row) : undefined;
  }

  async saveWorkflow(
    input: Omit<Workflow, 'id' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      createdAt?: string;
      updatedAt?: string;
    }
  ): Promise<Workflow> {
    const existing = input.id ? await this.getWorkflow(input.id) : undefined;
    const now = new Date().toISOString();
    const id = existing?.id || input.id || `wf-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = existing?.createdAt || input.createdAt || now;
    const wf: Workflow = {
      ...existing,
      ...input,
      id,
      createdAt,
      updatedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO workflows (id, user_id, workspace_id, folder, share_token, is_public, name, description, active, error_workflow_id, notify_on_failure_json, nodes_json, edges_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           workspace_id = excluded.workspace_id,
           folder = excluded.folder,
           share_token = excluded.share_token,
           is_public = excluded.is_public,
           name = excluded.name,
           description = excluded.description,
           active = excluded.active,
           error_workflow_id = excluded.error_workflow_id,
           notify_on_failure_json = excluded.notify_on_failure_json,
           nodes_json = excluded.nodes_json,
           edges_json = excluded.edges_json,
           updated_at = excluded.updated_at`
      )
      .run(
        wf.id,
        wf.userId ?? null,
        wf.workspaceId ?? null,
        wf.folder ?? null,
        wf.shareToken ?? null,
        wf.isPublic ? 1 : 0,
        wf.name,
        wf.description ?? null,
        wf.active ? 1 : 0,
        wf.errorWorkflowId ?? null,
        wf.notifyOnFailure ? JSON.stringify(wf.notifyOnFailure) : null,
        JSON.stringify(wf.nodes),
        JSON.stringify(wf.edges),
        wf.createdAt,
        wf.updatedAt
      );

    return wf;
  }

  async deleteWorkflow(id: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM workflows WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }

  async countExecutionsForUserSince(userId: string, sinceIso: string): Promise<number> {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM executions e
         JOIN workflows w ON w.id = e.workflow_id
         WHERE w.user_id = ? AND e.started_at >= ?`
      )
      .get(userId, sinceIso) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  async failStaleExecutions(): Promise<number> {
    const rows = this.db
      .prepare("SELECT id FROM executions WHERE status = 'running'")
      .all() as Array<{ id: string }>;
    const now = new Date().toISOString();
    let n = 0;
    for (const row of rows) {
      const exec = await this.getExecution(row.id);
      if (!exec) continue;
      exec.status = 'error';
      exec.error = 'Server restarted during execution';
      exec.finishedAt = now;
      exec.durationMs = new Date(now).getTime() - new Date(exec.startedAt).getTime();
      exec.checkpoint = undefined;
      await this.saveExecution(exec);
      n += 1;
    }
    return n;
  }

  async listExecutions(workflowId?: string, limit = 50): Promise<Execution[]> {
    const rows = workflowId
      ? (this.db
          .prepare(
            'SELECT * FROM executions WHERE workflow_id = ? ORDER BY started_at DESC LIMIT ?'
          )
          .all(workflowId, limit) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM executions ORDER BY started_at DESC LIMIT ?')
          .all(limit) as Record<string, unknown>[]);

    return rows.map((r) => ({
      id: String(r.id),
      workflowId: String(r.workflow_id),
      workflowName: String(r.workflow_name),
      triggerType: String(r.trigger_type) as Execution['triggerType'],
      status: String(r.status) as Execution['status'],
      startedAt: String(r.started_at),
      finishedAt: r.finished_at ? String(r.finished_at) : undefined,
      durationMs: r.duration_ms !== null ? Number(r.duration_ms) : undefined,
      nodeResults: JSON.parse(String(r.node_results_json)),
      pendingApproval: r.pending_approval_json
        ? JSON.parse(String(r.pending_approval_json))
        : undefined,
      checkpoint: r.checkpoint_json ? JSON.parse(String(r.checkpoint_json)) : undefined,
      error: r.error ? String(r.error) : undefined,
    }));
  }

  /** Idempotency records let a repeated run request reuse its first result. */
  findIdempotentRun(
    workflowId: string,
    key: string
  ): { executionId: string | null } | undefined {
    const row = this.db
      .prepare('SELECT execution_id FROM idempotency_keys WHERE workflow_id = ? AND key = ?')
      .get(workflowId, key) as { execution_id: string | null } | undefined;
    if (!row) return undefined;
    return { executionId: row.execution_id ? String(row.execution_id) : null };
  }

  /** Returns false when another request already claimed this key. */
  reserveIdempotentRun(workflowId: string, key: string, userId?: string): boolean {
    try {
      this.db
        .prepare(
          'INSERT INTO idempotency_keys (workflow_id, key, user_id, execution_id, created_at) VALUES (?, ?, ?, NULL, ?)'
        )
        .run(workflowId, key, userId ?? null, new Date().toISOString());
      return true;
    } catch {
      return false;
    }
  }

  completeIdempotentRun(workflowId: string, key: string, executionId: string): void {
    this.db
      .prepare('UPDATE idempotency_keys SET execution_id = ? WHERE workflow_id = ? AND key = ?')
      .run(executionId, workflowId, key);
  }

  releaseIdempotentRun(workflowId: string, key: string): void {
    this.db
      .prepare('DELETE FROM idempotency_keys WHERE workflow_id = ? AND key = ? AND execution_id IS NULL')
      .run(workflowId, key);
  }

  /** Remembers that a workflow is in an alerted failure state. */
  markWorkflowFailing(workflowId: string, error: string): void {
    this.db
      .prepare(
        `INSERT INTO workflow_alert_state (workflow_id, failing_since, last_error)
         VALUES (?, ?, ?)
         ON CONFLICT(workflow_id) DO UPDATE SET last_error = excluded.last_error`
      )
      .run(workflowId, new Date().toISOString(), error);
  }

  getWorkflowAlertState(
    workflowId: string
  ): { failingSince: string; lastError?: string } | undefined {
    const row = this.db
      .prepare('SELECT failing_since, last_error FROM workflow_alert_state WHERE workflow_id = ?')
      .get(workflowId) as { failing_since: string; last_error: string | null } | undefined;
    if (!row) return undefined;
    return {
      failingSince: String(row.failing_since),
      lastError: row.last_error ? String(row.last_error) : undefined,
    };
  }

  clearWorkflowAlertState(workflowId: string): void {
    this.db.prepare('DELETE FROM workflow_alert_state WHERE workflow_id = ?').run(workflowId);
  }

  async getExecution(id: string): Promise<Execution | undefined> {
    const r = this.db.prepare('SELECT * FROM executions WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!r) return undefined;
    return {
      id: String(r.id),
      workflowId: String(r.workflow_id),
      workflowName: String(r.workflow_name),
      triggerType: String(r.trigger_type) as Execution['triggerType'],
      status: String(r.status) as Execution['status'],
      startedAt: String(r.started_at),
      finishedAt: r.finished_at ? String(r.finished_at) : undefined,
      durationMs: r.duration_ms !== null ? Number(r.duration_ms) : undefined,
      nodeResults: JSON.parse(String(r.node_results_json)),
      pendingApproval: r.pending_approval_json
        ? JSON.parse(String(r.pending_approval_json))
        : undefined,
      checkpoint: r.checkpoint_json ? JSON.parse(String(r.checkpoint_json)) : undefined,
      error: r.error ? String(r.error) : undefined,
    };
  }

  async saveExecution(execution: Execution): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO executions (id, workflow_id, workflow_name, trigger_type, status, started_at, finished_at, duration_ms, node_results_json, pending_approval_json, checkpoint_json, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status,
           finished_at = excluded.finished_at,
           duration_ms = excluded.duration_ms,
           node_results_json = excluded.node_results_json,
           pending_approval_json = excluded.pending_approval_json,
           checkpoint_json = excluded.checkpoint_json,
           error = excluded.error`
      )
      .run(
        execution.id,
        execution.workflowId,
        execution.workflowName,
        execution.triggerType,
        execution.status,
        execution.startedAt,
        execution.finishedAt ?? null,
        execution.durationMs ?? null,
        JSON.stringify(execution.nodeResults),
        execution.pendingApproval ? JSON.stringify(execution.pendingApproval) : null,
        execution.checkpoint ? JSON.stringify(execution.checkpoint) : null,
        execution.error ?? null
      );
    try {
      this.onExecutionSaved?.(execution);
    } catch {
      // Alerts must never break persistence.
    }
  }

  /**
   * Drops old execution history. Paused approvals and running executions are
   * always retained so a deploy can't delete work in progress.
   */
  pruneExecutions(options: { olderThanDays?: number; keepPerWorkflow?: number } = {}): number {
    const olderThanDays = options.olderThanDays ?? 30;
    const keepPerWorkflow = options.keepPerWorkflow ?? 200;
    let removed = 0;

    if (olderThanDays > 0) {
      const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString();
      const res = this.db
        .prepare(
          "DELETE FROM executions WHERE started_at < ? AND status NOT IN ('waiting_approval', 'running')"
        )
        .run(cutoff);
      removed += Number(res.changes);
    }

    if (keepPerWorkflow > 0) {
      const workflowIds = this.db
        .prepare('SELECT DISTINCT workflow_id FROM executions')
        .all() as Array<{ workflow_id: string }>;
      for (const { workflow_id: workflowId } of workflowIds) {
        const keep = this.db
          .prepare(
            'SELECT id FROM executions WHERE workflow_id = ? ORDER BY started_at DESC LIMIT ?'
          )
          .all(workflowId, keepPerWorkflow) as Array<{ id: string }>;
        if (keep.length < keepPerWorkflow) continue;
        const placeholders = keep.map(() => '?').join(',');
        const res = this.db
          .prepare(
            `DELETE FROM executions
             WHERE workflow_id = ? AND id NOT IN (${placeholders})
               AND status NOT IN ('waiting_approval', 'running')`
          )
          .run(workflowId, ...keep.map((row) => row.id));
        removed += Number(res.changes);
      }
    }

    return removed;
  }

  /**
   * Records a signed webhook delivery id. Returns false when the id was
   * already accepted (same nonce replayed).
   */
  recordWebhookReceipt(key: string): boolean {
    const now = new Date();
    const cutoff = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    this.db.prepare('DELETE FROM webhook_receipts WHERE received_at < ?').run(cutoff);
    const res = this.db
      .prepare('INSERT OR IGNORE INTO webhook_receipts (id, received_at) VALUES (?, ?)')
      .run(key, now.toISOString());
    return Number(res.changes) > 0;
  }

  saveWorkflowVersion(workflow: Workflow, createdBy?: string): WorkflowVersion {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(version), 0) AS max_v FROM workflow_versions WHERE workflow_id = ?')
      .get(workflow.id) as { max_v: number };
    const version = Number(row?.max_v ?? 0) + 1;
    const id = `ver-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO workflow_versions (id, workflow_id, version, name, nodes_json, edges_json, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        workflow.id,
        version,
        workflow.name,
        JSON.stringify(workflow.nodes),
        JSON.stringify(workflow.edges),
        createdBy ?? null,
        createdAt
      );
    return {
      id,
      workflowId: workflow.id,
      version,
      name: workflow.name,
      nodes: workflow.nodes,
      edges: workflow.edges,
      createdBy,
      createdAt,
    };
  }

  /** Used by migrations that must rewrite stored snapshots (e.g. secret scrubbing). */
  updateWorkflowVersionNodes(versionId: string, nodes: WorkflowNode[]): void {
    this.db
      .prepare('UPDATE workflow_versions SET nodes_json = ? WHERE id = ?')
      .run(JSON.stringify(nodes), versionId);
  }

  listWorkflowVersions(workflowId: string): WorkflowVersion[] {
    const rows = this.db
      .prepare('SELECT * FROM workflow_versions WHERE workflow_id = ? ORDER BY version DESC LIMIT 30')
      .all(workflowId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      workflowId: String(r.workflow_id),
      version: Number(r.version),
      name: String(r.name),
      nodes: JSON.parse(String(r.nodes_json)) as WorkflowNode[],
      edges: JSON.parse(String(r.edges_json)) as WorkflowEdge[],
      createdBy: r.created_by ? String(r.created_by) : undefined,
      createdAt: String(r.created_at),
    }));
  }

  getWorkflowVersion(versionId: string): WorkflowVersion | undefined {
    const r = this.db.prepare('SELECT * FROM workflow_versions WHERE id = ?').get(versionId) as
      | Record<string, unknown>
      | undefined;
    if (!r) return undefined;
    return {
      id: String(r.id),
      workflowId: String(r.workflow_id),
      version: Number(r.version),
      name: String(r.name),
      nodes: JSON.parse(String(r.nodes_json)) as WorkflowNode[],
      edges: JSON.parse(String(r.edges_json)) as WorkflowEdge[],
      createdBy: r.created_by ? String(r.created_by) : undefined,
      createdAt: String(r.created_at),
    };
  }

  recordAudit(
    action: string,
    resourceType: string,
    resourceId: string,
    userId?: string,
    details?: string
  ): void {
    const id = `aud-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, userId ?? null, action, resourceType, resourceId, details ?? null, createdAt);
  }

  listAuditLogs(userId?: string, limit = 50): AuditLogEntry[] {
    const rows = userId
      ? (this.db
          .prepare(
            'SELECT * FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?'
          )
          .all(userId, limit) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      userId: r.user_id ? String(r.user_id) : undefined,
      action: String(r.action),
      resourceType: String(r.resource_type),
      resourceId: String(r.resource_id),
      details: r.details ? String(r.details) : undefined,
      createdAt: String(r.created_at),
    }));
  }
}


