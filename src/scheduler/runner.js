// src/scheduler/runner.js
// Single responsibility: own the schedule lifecycle and dispatch cycles.

import cron from 'node-cron';
import { env } from '../config/env.js';
import { logEvent } from '../store/events.js';
import { getSchedule, updateSchedule } from '../store/schedule.js';
import {
  listEnabledRecipients,
  setRecipientEnabled,
} from '../store/recipients.js';
import { getMessage } from '../store/message.js';
import { absoluteAttachmentPaths } from '../store/attachments.js';
import { recordAttempt } from '../store/attempts.js';
import * as signal from '../signal/client.js';
import { SignalError } from '../signal/client.js';
import { createRetryManager } from './retry.js';
import { delayFor, sleep } from './throttle.js';
import { newId, nowMs } from '../util/ids.js';

const policy = {
  retryDelaysMs: [
    env.RETRY_1_DELAY_MINUTES * 60 * 1000,
    env.RETRY_2_DELAY_MINUTES * 60 * 1000,
  ],
  maxAttempts: env.MAX_ATTEMPTS,
};

const retryMgr = createRetryManager({
  policy,
  emit: (e) => logEvent(e),
  send: (args) => singleSend(args),
});

let cronTask = null;
let intervalTimer = null;
let nextRunAt = null;
let inflight = false;
let lastCycleId = null;

function clearActive() {
  if (cronTask) {
    try {
      cronTask.stop();
    } catch {
      // ignore
    }
    cronTask = null;
  }
  if (intervalTimer) {
    clearTimeout(intervalTimer);
    intervalTimer = null;
  }
  nextRunAt = null;
}

function armIntervalTimer() {
  const s = getSchedule();
  if (!s || s.state === 'stopped' || s.state === 'paused') return;
  if (s.mode !== 'interval') return;
  const minutes = s.interval_minutes ?? 60;
  nextRunAt = Date.now() + minutes * 60 * 1000;
  const ms = Math.max(1000, nextRunAt - Date.now());
  intervalTimer = setTimeout(async () => {
    await tick();
    armIntervalTimer();
  }, ms);
}

function armCronTask() {
  const s = getSchedule();
  if (!s || s.state === 'stopped' || s.state === 'paused') return;
  if (s.mode !== 'cron') return;
  if (!s.cron_expr) {
    logEvent({
      level: 'error',
      category: 'scheduler',
      message: 'cron mode selected but cron_expr is empty',
    });
    return;
  }
  if (!cron.validate(s.cron_expr)) {
    logEvent({
      level: 'error',
      category: 'scheduler',
      message: `invalid cron expression: ${s.cron_expr}`,
    });
    return;
  }
  cronTask = cron.schedule(
    s.cron_expr,
    async () => {
      await tick();
    },
    { timezone: s.timezone || env.TZ },
  );
  nextRunAt = null;
}

function armSchedule() {
  clearActive();
  const s = getSchedule();
  if (!s || s.state !== 'running') return;
  if (s.mode === 'interval') armIntervalTimer();
  else armCronTask();
}

export function start() {
  const s = updateSchedule({ state: 'running' });
  armSchedule();
  logEvent({
    level: 'info',
    category: 'scheduler',
    message: `scheduler started (${s.mode})`,
    meta: {
      mode: s.mode,
      interval_minutes: s.interval_minutes,
      cron_expr: s.cron_expr,
      dry_run: s.dry_run,
    },
  });
  return s;
}

export function pause() {
  const s = updateSchedule({ state: 'paused' });
  clearActive();
  logEvent({
    level: 'info',
    category: 'scheduler',
    message: 'scheduler paused',
  });
  return s;
}

export function resume() {
  const s = updateSchedule({ state: 'running' });
  armSchedule();
  logEvent({
    level: 'info',
    category: 'scheduler',
    message: 'scheduler resumed',
  });
  return s;
}

export function stop() {
  clearActive();
  retryMgr.cancelAll('stopped');
  const s = updateSchedule({ state: 'stopped' });
  logEvent({
    level: 'info',
    category: 'scheduler',
    message: 'scheduler stopped',
  });
  return s;
}

export function applyScheduleUpdate() {
  // Re-arm after a schedule edit without restarting the process.
  armSchedule();
}

export function getStatus() {
  return {
    schedule: getSchedule(),
    nextRunAt,
    inflight,
    retryQueueDepth: retryMgr.size(),
    lastCycleId,
  };
}

async function tick() {
  const s = getSchedule();
  if (!s || s.state !== 'running') return;
  if (inflight) {
    logEvent({
      level: 'warn',
      category: 'scheduler',
      message: 'tick skipped: previous cycle still in flight',
    });
    return;
  }
  inflight = true;
  updateSchedule({ state: 'sending' });

  const cycleId = `c-${newId()}`;
  lastCycleId = cycleId;

  retryMgr.cancelAll('new-cycle');

  const recipients = listEnabledRecipients();
  const msg = getMessage();
  const attachmentPaths = absoluteAttachmentPaths();

  logEvent({
    level: 'info',
    category: 'scheduler',
    message: `cycle started`,
    meta: {
      cycleId,
      recipients: recipients.length,
      attachments: attachmentPaths.length,
      dry_run: s.dry_run,
    },
  });

  if (recipients.length === 0) {
    logEvent({
      level: 'warn',
      category: 'scheduler',
      message: 'no enabled recipients — cycle is a no-op',
      meta: { cycleId },
    });
  }

  const payload = { text: msg.text, attachmentPaths };

  for (let i = 0; i < recipients.length; i++) {
    const r = recipients[i];
    try {
      await singleSend({
        recipient: r,
        payload,
        cycleId,
        attemptNumber: 1,
      });
    } catch (err) {
      if (err instanceof SignalError && err.transient === false) {
        setRecipientEnabled(r.id, false);
        logEvent({
          level: 'error',
          category: 'scheduler',
          message: `auto-disabled recipient ${r.label} (${r.id}) — permanent failure`,
          meta: {
            recipientId: r.id,
            cycleId,
            error: err.message,
            status: err.status,
          },
        });
      } else {
        retryMgr.schedule({
          cycleId,
          recipient: r,
          payload,
          attemptNumber: 1,
          err,
        });
      }
    }

    if (i < recipients.length - 1) {
      await sleep(delayFor(env.BASE_DELAY_MS, env.JITTER_MS));
    }
  }

  const still = getSchedule();
  if (still && still.state === 'sending') updateSchedule({ state: 'running' });
  inflight = false;

  logEvent({
    level: 'info',
    category: 'scheduler',
    message: 'cycle finished',
    meta: { cycleId, retryQueue: retryMgr.size() },
  });
}

async function singleSend({ recipient, payload, cycleId, attemptNumber }) {
  const s = getSchedule();
  const scheduledAt = nowMs();

  if (s?.dry_run) {
    recordAttempt({
      cycle_id: cycleId,
      recipient_id: recipient.id,
      attempt_number: attemptNumber,
      scheduled_at: scheduledAt,
      executed_at: scheduledAt,
      status: 'skipped',
      error: 'dry-run',
    });
    logEvent({
      level: 'info',
      category: 'scheduler',
      message: `[dry-run] would send to ${recipient.label}`,
      meta: { cycleId, recipientId: recipient.id, attempt: attemptNumber },
    });
    return;
  }

  try {
    await signal.sendMessage({
      text: payload.text,
      recipients: [recipient.identifier],
      attachmentPaths: payload.attachmentPaths,
    });
    recordAttempt({
      cycle_id: cycleId,
      recipient_id: recipient.id,
      attempt_number: attemptNumber,
      scheduled_at: scheduledAt,
      executed_at: nowMs(),
      status: 'ok',
    });
    logEvent({
      level: 'info',
      category: 'signal',
      message: `sent to ${recipient.label}`,
      meta: { cycleId, recipientId: recipient.id, attempt: attemptNumber },
    });
  } catch (err) {
    recordAttempt({
      cycle_id: cycleId,
      recipient_id: recipient.id,
      attempt_number: attemptNumber,
      scheduled_at: scheduledAt,
      executed_at: nowMs(),
      status: 'failed',
      error: err?.message?.slice(0, 500) ?? 'unknown',
    });
    logEvent({
      level: 'warn',
      category: 'signal',
      message: `send failed for ${recipient.label}`,
      meta: {
        cycleId,
        recipientId: recipient.id,
        attempt: attemptNumber,
        error: err?.message,
        transient: err?.transient,
        status: err?.status,
      },
    });
    throw err;
  }
}

export async function testSend(recipientId) {
  const r = listEnabledRecipients().find((x) => x.id === recipientId);
  if (!r) throw new Error('recipient not found or disabled');
  const msg = getMessage();
  const attachmentPaths = absoluteAttachmentPaths();
  await signal.sendMessage({
    text: msg.text,
    recipients: [r.identifier],
    attachmentPaths,
  });
  logEvent({
    level: 'info',
    category: 'scheduler',
    message: `test-send to ${r.label} succeeded`,
    meta: { recipientId: r.id },
  });
  return { ok: true };
}

export function shutdown() {
  clearActive();
  retryMgr.cancelAll('shutdown');
}
