// src/store/migrations.js
// Single responsibility: apply DDL on boot, idempotent. Seeds singleton rows.

import { db } from './db.js';
import { nowMs } from '../util/ids.js';

const DDL = `
CREATE TABLE IF NOT EXISTS recipients (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('group','number')),
  identifier TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS message (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  text TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS schedule (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  mode TEXT NOT NULL CHECK(mode IN ('interval','cron')),
  interval_minutes INTEGER,
  cron_expr TEXT,
  timezone TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('running','paused','stopped','sending')),
  dry_run INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS send_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  attempt_number INTEGER NOT NULL,
  scheduled_at INTEGER NOT NULL,
  executed_at INTEGER,
  status TEXT NOT NULL CHECK(status IN ('pending','ok','failed','skipped')),
  error TEXT,
  FOREIGN KEY (recipient_id) REFERENCES recipients(id)
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  level TEXT NOT NULL,
  category TEXT NOT NULL,
  message TEXT NOT NULL,
  meta_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts DESC);
CREATE INDEX IF NOT EXISTS idx_send_attempts_cycle ON send_attempts(cycle_id);
`;

export function runMigrations() {
  db.exec(DDL);

  const msgRow = db.prepare('SELECT id FROM message WHERE id = 1').get();
  if (!msgRow) {
    db.prepare('INSERT INTO message (id, text, updated_at) VALUES (1, ?, ?)').run(
      '',
      nowMs(),
    );
  }

  const schedRow = db.prepare('SELECT id FROM schedule WHERE id = 1').get();
  if (!schedRow) {
    db.prepare(
      `INSERT INTO schedule
       (id, mode, interval_minutes, cron_expr, timezone, state, dry_run, updated_at)
       VALUES (1, 'interval', 60, NULL, ?, 'stopped', 0, ?)`,
    ).run(process.env.TZ || 'Europe/Prague', nowMs());
  }
}
