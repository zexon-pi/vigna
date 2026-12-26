import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Writes a consistent snapshot with `VACUUM INTO` and keeps the newest files.
 * Returns the absolute path of the new backup.
 */
export async function backupDatabase(
  db: DatabaseSync,
  dataDir: string,
  keep = 7
): Promise<string> {
  const dir = path.join(dataDir, 'backups');
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, `automate-${stamp}.db`);
  db.prepare('VACUUM INTO ?').run(target);

  const files = (await fs.readdir(dir))
    .filter((file) => file.startsWith('automate-') && file.endsWith('.db'))
    .sort()
    .reverse();
  for (const stale of files.slice(keep)) {
    await fs.rm(path.join(dir, stale), { force: true });
  }
  return target;
}

/**
 * Verifies SQLite integrity of a backup file before restoring it.
 */
export function verifyBackupIntegrity(backupPath: string): void {
  const checkDb = new DatabaseSync(backupPath, { readOnly: true });
  try {
    const row = checkDb.prepare('PRAGMA integrity_check').get() as
      | { integrity_check?: string }
      | undefined;
    if (row?.integrity_check !== 'ok') {
      throw new Error(`Backup failed integrity check: ${row?.integrity_check ?? 'unknown'}`);
    }
  } finally {
    checkDb.close();
  }
}

/**
 * Restores a verified SQLite backup into `targetDbPath` atomically by writing a
 * temporary copy and replacing the target file (removing stale WAL/SHM sidecars).
 */
export async function restoreDatabase(
  backupPath: string,
  targetDbPath: string
): Promise<void> {
  verifyBackupIntegrity(backupPath);
  await fs.mkdir(path.dirname(targetDbPath), { recursive: true });
  const staging = `${targetDbPath}.restore-tmp`;
  await fs.copyFile(backupPath, staging);
  await fs.rename(staging, targetDbPath);
  await fs.rm(`${targetDbPath}-wal`, { force: true });
  await fs.rm(`${targetDbPath}-shm`, { force: true });
}
