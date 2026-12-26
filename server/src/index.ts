import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import cron from 'node-cron';
import { backupDatabase } from './backup.js';
import { probeSandboxBackend } from './sandbox.js';
import { warmUpVignaAi } from './vignaAi.js';
import { deriveKey } from './crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load .env from repo root or server/ without overwriting existing env vars
for (const envPath of [
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../.env'),
  path.resolve(process.cwd(), '.env'),
]) {
  if (!fs.existsSync(envPath)) continue;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
  break;
}

const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '../data');
// An inherited PORT=0 (or a non-numeric value) would bind a random port that
// the client proxy and docs never point at, so fall back to the default.
const parsedPort = Number(process.env.PORT);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3001;

async function main() {
  if (process.env.NODE_ENV === 'production') {
    try {
      deriveKey();
    } catch (err) {
      console.error('[fatal] Invalid production configuration:', err instanceof Error ? err.message : err);
      process.exit(1);
    }
  }
  // Verify the sandbox before opening the database or starting background work.
  const sandbox = await probeSandboxBackend();
  if (!sandbox.available && process.env.NODE_ENV === 'production') {
    console.error(`[fatal] Sandbox backend unavailable: ${sandbox.detail}`);
    process.exit(1);
  }
  console.log(`[sandbox] backend=${sandbox.backend} ${sandbox.detail}`);

  const ctx = await createApp(DATA_DIR).catch((err) => {
    console.error('[fatal] Failed to start:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
  const { app, db, scheduler, queue } = ctx;

  // Recover executions left running by a previous (crashed) process.
  const recovered = await ctx.storage.failStaleExecutions().catch(() => 0);
  if (recovered) console.log(`[recovery] marked ${recovered} stale execution(s) as failed`);

  const server = app.listen(PORT, () => {
    const address = server.address();
    const boundPort = typeof address === 'object' && address ? address.port : PORT;
    console.log(`Automate server listening on http://localhost:${boundPort}`);
    // Load the local model in the background so the first AI request is fast.
    void warmUpVignaAi();
  });

  // Daily consistent backup at 03:00 local time (keeps newest 7).
  cron.schedule('0 3 * * *', () => {
    void backupDatabase(db, DATA_DIR).catch((err) =>
      console.error('[backup] failed:', err instanceof Error ? err.message : err)
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[shutdown] ${signal} received; draining active jobs`);
    // Never let a hung job keep the process alive past the deploy timeout.
    const force = setTimeout(() => {
      console.error('[shutdown] drain timed out after 20s; exiting');
      process.exit(1);
    }, 20_000);
    force.unref();
    scheduler.stopAll();
    server.close();
    await queue.shutdown().catch(() => undefined);
    db.close();
    clearTimeout(force);
    console.log('[shutdown] complete');
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    console.error('[unhandledRejection]', reason instanceof Error ? reason.message : reason);
  });
}

void main();
