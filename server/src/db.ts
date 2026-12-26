import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export async function openDatabase(dataDir: string): Promise<DatabaseSync> {
  await fs.mkdir(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'automate.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'free',
      token_version INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'free',
      owner_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace_members (
      workspace_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (workspace_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      workspace_id TEXT,
      share_token TEXT,
      is_public INTEGER NOT NULL DEFAULT 0,
      name TEXT NOT NULL,
      description TEXT,
      active INTEGER NOT NULL DEFAULT 0,
      error_workflow_id TEXT,
      notify_on_failure_json TEXT,
      nodes_json TEXT NOT NULL,
      edges_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS executions (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      workflow_name TEXT NOT NULL,
      user_id TEXT,
      trigger_type TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      duration_ms INTEGER,
      node_results_json TEXT NOT NULL,
      pending_approval_json TEXT,
      checkpoint_json TEXT,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS credentials (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      name TEXT NOT NULL,
      provider TEXT NOT NULL,
      data_json TEXT NOT NULL,
      workspace_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS env_vars (
      user_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT NOT NULL,
      ts INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rate_limits_key_ts ON rate_limits(key, ts);
    CREATE TABLE IF NOT EXISTS webhook_receipts (
      id TEXT PRIMARY KEY,
      received_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT,
      prompt_tokens INTEGER NOT NULL,
      completion_tokens INTEGER NOT NULL,
      cost_usd REAL NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_usage_user_day ON ai_usage(user_id, created_at);
    CREATE TABLE IF NOT EXISTS auth_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id, kind);
    CREATE TABLE IF NOT EXISTS workflow_alert_state (
      workflow_id TEXT PRIMARY KEY,
      failing_since TEXT NOT NULL,
      last_error TEXT
    );
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      workflow_id TEXT NOT NULL,
      key TEXT NOT NULL,
      user_id TEXT,
      execution_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (workflow_id, key)
    );
    CREATE TABLE IF NOT EXISTS user_mfa (
      user_id TEXT PRIMARY KEY,
      secret TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0,
      recovery_codes TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      user_id TEXT,
      idempotency_key TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      execution_id TEXT,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS workflow_versions (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      name TEXT NOT NULL,
      nodes_json TEXT NOT NULL,
      edges_json TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      details TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const hasColumn = (table: string, column: string): boolean =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(
      (col) => col.name === column
    );

  /** Additive column migration: a no-op when the column already exists. */
  const addColumn = (table: string, column: string, definition: string): void => {
    if (hasColumn(table, column)) return;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  };

  /**
   * Every schema change is a numbered migration. They are recorded in
   * schema_migrations, run at most once, and each runs inside its own
   * BEGIN IMMEDIATE transaction so two instances booting together cannot
   * interleave a half-applied upgrade.
   */
  const migrations: Array<{ version: number; name: string; up: () => void }> = [
    {
      version: 1,
      name: 'baseline schema',
      up: () => {
        // The CREATE TABLE block above is the baseline; nothing extra to do.
      },
    },
    {
      version: 2,
      name: 'approval, workspace and sharing columns',
      up: () => {
        addColumn('executions', 'checkpoint_json', 'TEXT');
        addColumn('executions', 'pending_approval_json', 'TEXT');
        addColumn('users', 'plan', "TEXT NOT NULL DEFAULT 'free'");
        addColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 0');
        addColumn('users', 'email_verified_at', 'TEXT');
        addColumn('credentials', 'workspace_id', 'TEXT');
        addColumn('workflows', 'notify_on_failure_json', 'TEXT');
        addColumn('workflows', 'workspace_id', 'TEXT');
        addColumn('workflows', 'folder', 'TEXT');
        addColumn('workflows', 'share_token', 'TEXT');
        addColumn('workflows', 'is_public', 'INTEGER NOT NULL DEFAULT 0');
      },
    },
    {
      version: 3,
      name: 'per-user environment variables',
      up: () => {
        if (hasColumn('env_vars', 'user_id')) return;
        db.exec(`
          CREATE TABLE env_vars_scoped (
            user_id TEXT NOT NULL,
            key TEXT NOT NULL,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (user_id, key)
          );
          INSERT OR IGNORE INTO env_vars_scoped (user_id, key, value, updated_at)
            SELECT '', key, value, updated_at FROM env_vars;
          DROP TABLE env_vars;
          ALTER TABLE env_vars_scoped RENAME TO env_vars;
        `);
      },
    },
    {
      version: 4,
      name: 'credential last-used tracking',
      up: () => {
        addColumn('credentials', 'last_used_at', 'TEXT');
      },
    },
  ];

  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (row) => row.version
    )
  );

  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      migration.up();
      db.prepare(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)'
      ).run(migration.version, new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // A failed rollback must not mask the migration error below.
      }
      throw new Error(
        `Migration ${migration.version} (${migration.name}) failed: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  return db;
}
