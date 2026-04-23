// src/store/schedule.js
// Single responsibility: singleton schedule row read/update.

import { db } from './db.js';
import { nowMs } from '../util/ids.js';

const row = () =>
  db
    .prepare(
      `SELECT mode, interval_minutes, cron_expr, timezone, state, dry_run, updated_at
       FROM schedule WHERE id = 1`,
    )
    .get();

const normalize = (r) => ({
  mode: r.mode,
  interval_minutes: r.interval_minutes,
  cron_expr: r.cron_expr,
  timezone: r.timezone,
  state: r.state,
  dry_run: !!r.dry_run,
  updated_at: r.updated_at,
});

export function getSchedule() {
  const r = row();
  return r ? normalize(r) : null;
}

export function updateSchedule(patch) {
  const current = row();
  if (!current) throw new Error('schedule singleton missing');
  const next = {
    mode: patch.mode ?? current.mode,
    interval_minutes:
      patch.interval_minutes === undefined
        ? current.interval_minutes
        : patch.interval_minutes,
    cron_expr:
      patch.cron_expr === undefined ? current.cron_expr : patch.cron_expr,
    timezone: patch.timezone ?? current.timezone,
    state: patch.state ?? current.state,
    dry_run:
      patch.dry_run === undefined ? current.dry_run : patch.dry_run ? 1 : 0,
  };
  db.prepare(
    `UPDATE schedule
     SET mode=@mode,
         interval_minutes=@interval_minutes,
         cron_expr=@cron_expr,
         timezone=@timezone,
         state=@state,
         dry_run=@dry_run,
         updated_at=@updated_at
     WHERE id = 1`,
  ).run({ ...next, updated_at: nowMs() });
  return getSchedule();
}

export function setState(state) {
  return updateSchedule({ state });
}
