// src/store/attempts.js
// Single responsibility: CRUD on the send_attempts ledger.

import { db } from './db.js';

export function recordAttempt({
  cycle_id,
  recipient_id,
  attempt_number,
  scheduled_at,
  executed_at = null,
  status,
  error = null,
}) {
  const res = db
    .prepare(
      `INSERT INTO send_attempts
       (cycle_id,recipient_id,attempt_number,scheduled_at,executed_at,status,error)
       VALUES (?,?,?,?,?,?,?)`,
    )
    .run(
      cycle_id,
      recipient_id,
      attempt_number,
      scheduled_at,
      executed_at,
      status,
      error,
    );
  return res.lastInsertRowid;
}

export function updateAttempt(id, { executed_at, status, error }) {
  db.prepare(
    `UPDATE send_attempts SET executed_at = ?, status = ?, error = ? WHERE id = ?`,
  ).run(executed_at ?? null, status, error ?? null, id);
}

export function attemptsForCycle(cycle_id) {
  return db
    .prepare(
      `SELECT * FROM send_attempts WHERE cycle_id = ? ORDER BY attempt_number ASC, id ASC`,
    )
    .all(cycle_id);
}

export function latestAttemptForRecipient(recipient_id) {
  return (
    db
      .prepare(
        `SELECT * FROM send_attempts
         WHERE recipient_id = ? ORDER BY id DESC LIMIT 1`,
      )
      .get(recipient_id) ?? null
  );
}

export function latestCycleId() {
  const r = db
    .prepare(`SELECT cycle_id FROM send_attempts ORDER BY id DESC LIMIT 1`)
    .get();
  return r?.cycle_id ?? null;
}

export function lastCycleSummary() {
  const cid = latestCycleId();
  if (!cid) return null;
  const rows = attemptsForCycle(cid);
  return {
    cycle_id: cid,
    rows,
    ok: rows.filter((r) => r.status === 'ok').length,
    failed: rows.filter((r) => r.status === 'failed').length,
    pending: rows.filter((r) => r.status === 'pending').length,
    skipped: rows.filter((r) => r.status === 'skipped').length,
  };
}

export function counters24h() {
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM send_attempts WHERE scheduled_at >= ?`)
    .get(since).n;
  const ok = db
    .prepare(
      `SELECT COUNT(*) AS n FROM send_attempts WHERE scheduled_at >= ? AND status='ok'`,
    )
    .get(since).n;
  return { total, ok, successRate: total ? ok / total : null };
}
