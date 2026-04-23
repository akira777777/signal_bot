// src/store/events.js
// Single responsibility: persist operator-visible events and list them for the UI.

import { db } from './db.js';
import { nowMs } from '../util/ids.js';
import { logger } from '../util/logger.js';

export function logEvent({ level = 'info', category, message, meta = null }) {
  const metaJson = meta === null ? null : JSON.stringify(meta);
  db.prepare(
    `INSERT INTO events (ts, level, category, message, meta_json)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(nowMs(), level, category, message, metaJson);

  const bound = logger[level] ?? logger.info;
  bound.call(logger, meta ?? {}, `[${category}] ${message}`);
}

export function listEvents({ limit = 200 } = {}) {
  const rows = db
    .prepare(`SELECT * FROM events ORDER BY id DESC LIMIT ?`)
    .all(Math.max(1, Math.min(1000, limit | 0)));
  return rows.map((r) => ({
    id: r.id,
    ts: r.ts,
    level: r.level,
    category: r.category,
    message: r.message,
    meta: r.meta_json ? safeJson(r.meta_json) : null,
  }));
}

function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
