import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Credential } from '@automate/shared';
import { openDatabase } from './db.js';
import { decryptSecret, encryptSecret } from './crypto.js';

export class CredentialsStore {
  private db!: DatabaseSync;

  constructor(private dataDir: string, existingDb?: DatabaseSync) {
    if (existingDb) this.db = existingDb;
  }

  async init(): Promise<void> {
    if (!this.db) {
      this.db = await openDatabase(this.dataDir);
    }
  }

  async list(userId?: string, workspaceIds: string[] = []): Promise<Credential[]> {
    let rows: Record<string, unknown>[];
    if (userId && workspaceIds.length > 0) {
      const placeholders = workspaceIds.map(() => '?').join(', ');
      rows = this.db
        .prepare(
          `SELECT * FROM credentials WHERE user_id = ? OR user_id IS NULL OR workspace_id IN (${placeholders}) ORDER BY created_at DESC`
        )
        .all(userId, ...workspaceIds) as Record<string, unknown>[];
    } else if (userId) {
      rows = this.db
        .prepare(
          'SELECT * FROM credentials WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC'
        )
        .all(userId) as Record<string, unknown>[];
    } else {
      rows = this.db
        .prepare('SELECT * FROM credentials ORDER BY created_at DESC')
        .all() as Record<string, unknown>[];
    }

    return rows.map((r) => ({
      id: String(r.id),
      userId: r.user_id ? String(r.user_id) : undefined,
      workspaceId: r.workspace_id ? String(r.workspace_id) : undefined,
      name: String(r.name),
      provider: String(r.provider),
      data: JSON.parse(decryptSecret(String(r.data_json))) as Record<string, string>,
      createdAt: String(r.created_at),
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : undefined,
    }));
  }

  async get(id: string): Promise<Credential | undefined> {
    const r = this.db.prepare('SELECT * FROM credentials WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!r) return undefined;
    // Track usage without blocking the read.
    try {
      this.db.prepare('UPDATE credentials SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    } catch {
      // Best effort.
    }
    return {
      id: String(r.id),
      userId: r.user_id ? String(r.user_id) : undefined,
      workspaceId: r.workspace_id ? String(r.workspace_id) : undefined,
      name: String(r.name),
      provider: String(r.provider),
      data: JSON.parse(decryptSecret(String(r.data_json))) as Record<string, string>,
      createdAt: String(r.created_at),
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : undefined,
    };
  }

  async save(input: Omit<Credential, 'id' | 'createdAt'> & { id?: string }): Promise<Credential> {
    const credId = input.id || `cred-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    // Check if this credential already exists to preserve createdAt on updates.
    const existing = input.id
      ? this.db.prepare('SELECT created_at FROM credentials WHERE id = ?').get(input.id)
      : undefined;

    this.db
      .prepare(
        `INSERT INTO credentials (id, user_id, workspace_id, name, provider, data_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           provider = excluded.provider,
           data_json = excluded.data_json,
           workspace_id = excluded.workspace_id,
           user_id = excluded.user_id`
      )
      .run(
        credId,
        input.userId ?? null,
        input.workspaceId ?? null,
        input.name,
        input.provider,
        encryptSecret(JSON.stringify(input.data)),
        existing ? String(existing.created_at) : now
      );

    return {
      id: credId,
      userId: input.userId,
      workspaceId: input.workspaceId,
      name: input.name,
      provider: input.provider,
      data: input.data,
      createdAt: existing ? String(existing.created_at) : now,
      lastUsedAt: undefined,
    };
  }

  async delete(id: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM credentials WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  }
}
