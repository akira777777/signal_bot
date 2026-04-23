// src/store/db.js
// Single responsibility: open the SQLite connection with WAL, expose a shared handle.

import Database from 'better-sqlite3';
import { env } from '../config/env.js';

export const db = new Database(env.DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');

export function closeDb() {
  try {
    db.close();
  } catch {
    // ignore — process is exiting
  }
}
