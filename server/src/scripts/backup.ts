import path from 'node:path';
import { openDatabase } from '../db.js';
import { backupDatabase } from '../backup.js';

const dataDir = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const db = await openDatabase(dataDir);
try {
  const file = await backupDatabase(db, dataDir);
  console.log(`Backup written to ${file}`);
} finally {
  db.close();
}