import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface QueuedJob {
  id: string;
  workflowId: string;
  userId?: string;
  idempotencyKey?: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  executionId?: string;
  error?: string;
}

export type JobRunner = (workflowId: string) => Promise<string>;

export class ExecutionQueue {
  private runners = new Map<string, JobRunner>();
  private activePromises = new Set<Promise<void>>();
  private shuttingDown = false;
  private deadLetterHandler?: (job: QueuedJob) => void;

  constructor(
    private db: DatabaseSync,
    private concurrency = 3,
    private defaultRunner?: JobRunner
  ) {}

  setDefaultRunner(runner: JobRunner): void {
    this.defaultRunner = runner;
  }

  /** Called when a job fails permanently (runs out of the queue). */
  setDeadLetterHandler(handler: (job: QueuedJob) => void): void {
    this.deadLetterHandler = handler;
  }

  private reportDeadLetter(job: QueuedJob, error: string): void {
    try {
      this.deadLetterHandler?.({ ...job, status: 'failed', error });
    } catch {
      // Notification hooks must never affect queue processing.
    }
  }

  private mapRow(r: Record<string, unknown>): QueuedJob {
    return {
      id: String(r.id),
      workflowId: String(r.workflow_id),
      userId: r.user_id ? String(r.user_id) : undefined,
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : undefined,
      status: String(r.status) as QueuedJob['status'],
      createdAt: String(r.created_at),
      startedAt: r.started_at ? String(r.started_at) : undefined,
      finishedAt: r.finished_at ? String(r.finished_at) : undefined,
      executionId: r.execution_id ? String(r.execution_id) : undefined,
      error: r.error ? String(r.error) : undefined,
    };
  }

  enqueue(
    workflowId: string,
    run?: () => Promise<string>,
    options?: { userId?: string; idempotencyKey?: string }
  ): QueuedJob {
    if (this.shuttingDown) {
      throw new Error('Queue is shutting down');
    }

    if (options?.idempotencyKey) {
      const existing = this.db
        .prepare(
          `SELECT * FROM jobs WHERE workflow_id = ? AND idempotency_key = ? AND status IN ('queued', 'running', 'completed', 'failed') ORDER BY created_at DESC LIMIT 1`
        )
        .get(workflowId, options.idempotencyKey) as Record<string, unknown> | undefined;
      if (existing) {
        return this.mapRow(existing);
      }
    }

    const job: QueuedJob = {
      id: `job-${crypto.randomUUID().slice(0, 8)}`,
      workflowId,
      userId: options?.userId,
      idempotencyKey: options?.idempotencyKey,
      status: 'queued',
      createdAt: new Date().toISOString(),
    };

    if (run) {
      this.runners.set(job.id, () => run());
    }

    this.db
      .prepare(
        `INSERT INTO jobs (id, workflow_id, user_id, idempotency_key, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        job.id,
        job.workflowId,
        job.userId ?? null,
        job.idempotencyKey ?? null,
        job.status,
        job.createdAt
      );

    this.drain();
    return job;
  }

  recover(): number {
    // Re-queue any jobs left in 'running' state after a crash/restart
    const res = this.db
      .prepare(`UPDATE jobs SET status = 'queued', started_at = NULL WHERE status = 'running'`)
      .run();
    this.drain();
    return Number(res.changes);
  }

  private drain(): void {
    if (this.shuttingDown) return;
    while (this.activePromises.size < this.concurrency) {
      const nextRow = this.db
        .prepare(`SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1`)
        .get() as Record<string, unknown> | undefined;
      if (!nextRow) break;

      const job = this.mapRow(nextRow);
      const runner =
        this.runners.get(job.id) ??
        (this.defaultRunner ? () => this.defaultRunner!(job.workflowId) : null);
      if (!runner) {
        this.db
          .prepare(`UPDATE jobs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?`)
          .run('No runner registered for job', new Date().toISOString(), job.id);
        this.reportDeadLetter(job, 'No runner registered for job');
        continue;
      }

      const startedAt = new Date().toISOString();
      this.db
        .prepare(`UPDATE jobs SET status = 'running', started_at = ? WHERE id = ?`)
        .run(startedAt, job.id);

      const p = Promise.resolve()
        .then(() => runner(job.workflowId))
        .then((executionId) => {
          this.db
            .prepare(
              `UPDATE jobs SET status = 'completed', execution_id = ?, finished_at = ? WHERE id = ?`
            )
            .run(executionId, new Date().toISOString(), job.id);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          this.db
            .prepare(`UPDATE jobs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?`)
            .run(msg, new Date().toISOString(), job.id);
          this.reportDeadLetter(job, msg);
        })
        .finally(() => {
          this.runners.delete(job.id);
          this.activePromises.delete(p);
          this.drain();
        });

      this.activePromises.add(p);
    }
  }

  getJob(id: string): QueuedJob | undefined {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRow(row) : undefined;
  }

  /** Moves a failed job back to the queue for another attempt. */
  retry(id: string, userId?: string): QueuedJob | undefined {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return undefined;
    const job = this.mapRow(row);
    if (userId && job.userId && job.userId !== userId) return undefined;
    if (job.status !== 'failed') return job;
    this.db
      .prepare(
        `UPDATE jobs SET status = 'queued', error = NULL, started_at = NULL, finished_at = NULL WHERE id = ?`
      )
      .run(id);
    this.drain();
    return this.getJob(id);
  }

  getStats(userId?: string) {
    const rows = userId
      ? (this.db
          .prepare(
            'SELECT * FROM jobs WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC LIMIT 25'
          )
          .all(userId) as Record<string, unknown>[])
      : (this.db
          .prepare(
            'SELECT * FROM jobs WHERE user_id IS NULL ORDER BY created_at DESC LIMIT 25'
          )
          .all() as Record<string, unknown>[]);

    const queuedRow = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM jobs WHERE status = 'queued'`)
      .get() as { cnt: number };

    return {
      concurrency: this.concurrency,
      active: this.activePromises.size,
      queued: queuedRow.cnt,
      recent: rows.map((r) => this.mapRow(r)),
      deadLetter: (
        this.db
          .prepare(
            "SELECT * FROM jobs WHERE status = 'failed' AND (user_id = ? OR user_id IS NULL) ORDER BY finished_at DESC LIMIT 25"
          )
          .all(userId ?? null) as Record<string, unknown>[]
      ).map((r) => this.mapRow(r)),
    };
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    await Promise.allSettled(Array.from(this.activePromises));
  }
}
