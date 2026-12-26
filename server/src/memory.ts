import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './db.js';

export interface MemoryMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export class MemoryStore {
  private db!: DatabaseSync;

  constructor(private dataDir: string, existingDb?: DatabaseSync) {
    if (existingDb) this.db = existingDb;
  }

  async init(): Promise<void> {
    if (!this.db) {
      this.db = await openDatabase(this.dataDir);
    }
  }

  async getHistory(sessionId: string, windowLength = 6): Promise<MemoryMessage[]> {
    const rows = this.db
      .prepare(
        `SELECT role, content, timestamp FROM (
           SELECT id, role, content, timestamp FROM memory WHERE session_id = ? ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`
      )
      .all(sessionId, Math.max(1, windowLength)) as Array<{
      role: 'user' | 'assistant';
      content: string;
      timestamp: string;
    }>;
    return rows;
  }

  async appendTurn(
    sessionId: string,
    userMessage: string,
    assistantReply: string
  ): Promise<void> {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      'INSERT INTO memory (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)'
    );
    stmt.run(sessionId, 'user', userMessage, now);
    stmt.run(sessionId, 'assistant', assistantReply, now);
  }
}
