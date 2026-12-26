import type { DatabaseSync } from 'node:sqlite';
import type { EnvVariable } from '@automate/shared';
import { decryptSecret, encryptSecret } from './crypto.js';

/**
 * Environment variables are scoped per user. A workflow executes with the
 * variables of its owner, never with the caller's or another tenant's values.
 * The empty-string owner is the legacy/instance bucket used before scoping and
 * by anonymous workflows.
 */
export class EnvStore {
  constructor(private db: DatabaseSync) {}

  private owner(userId?: string): string {
    return userId ?? '';
  }

  list(userId?: string): EnvVariable[] {
    const rows = this.db
      .prepare(
        'SELECT key, value, updated_at FROM env_vars WHERE user_id = ? ORDER BY key ASC'
      )
      .all(this.owner(userId)) as Array<{ key: string; value: string; updated_at: string }>;
    return rows.map((r) => ({
      key: r.key,
      value: decryptSecret(r.value),
      updatedAt: r.updated_at,
    }));
  }

  getMap(userId?: string): Record<string, string> {
    const map: Record<string, string> = {};
    for (const item of this.list(userId)) {
      map[item.key] = item.value;
    }
    return map;
  }

  set(userId: string | undefined, key: string, value: string): EnvVariable {
    const cleanKey = key.trim();
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO env_vars (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(this.owner(userId), cleanKey, encryptSecret(value), updatedAt);
    return { key: cleanKey, value, updatedAt };
  }

  delete(userId: string | undefined, key: string): boolean {
    const res = this.db
      .prepare('DELETE FROM env_vars WHERE user_id = ? AND key = ?')
      .run(this.owner(userId), key);
    return Number(res.changes) > 0;
  }
}
