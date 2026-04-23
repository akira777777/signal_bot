// src/scheduler/retry.js
// Single responsibility: retry state machine. Pluggable policy + sender.
//
// API:
//   createRetryManager({ policy, send, emit, setTimer?, clearTimer? })
//     → { schedule, cancelFor, cancelAll, size }
//
// policy = { retryDelaysMs: number[], maxAttempts: number }
// send   = async ({recipient, payload, cycleId, attemptNumber}) → void
//          Throws on failure. Thrown error may have `.transient` (bool).
// emit   = ({level, category, message, meta}) → void

import { nowMs } from '../util/ids.js';

export function createRetryManager({
  policy,
  send,
  emit = () => {},
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (!policy) throw new Error('policy required');
  if (!send) throw new Error('send required');

  const queue = new Map();

  function cancelFor(recipientId, reason = 'superseded') {
    const entry = queue.get(recipientId);
    if (!entry) return false;
    clearTimer(entry.timer);
    queue.delete(recipientId);
    emit({
      level: 'info',
      category: 'retry',
      message: `retry cancelled for recipient ${recipientId}`,
      meta: { recipientId, reason },
    });
    return true;
  }

  function cancelAll(reason = 'shutdown') {
    for (const id of Array.from(queue.keys())) cancelFor(id, reason);
  }

  function size() {
    return queue.size;
  }

  function schedule({ cycleId, recipient, payload, attemptNumber, err }) {
    const nextAttempt = attemptNumber + 1;
    if (nextAttempt > policy.maxAttempts) {
      emit({
        level: 'warn',
        category: 'retry',
        message: `giving up on recipient ${recipient.id} after ${policy.maxAttempts} attempts`,
        meta: {
          recipientId: recipient.id,
          cycleId,
          attempt: attemptNumber,
          error: err?.message,
        },
      });
      return { scheduled: false, reason: 'max-attempts' };
    }

    if (err && err.transient === false) {
      emit({
        level: 'error',
        category: 'retry',
        message: `permanent failure for recipient ${recipient.id}; skipping retry`,
        meta: { recipientId: recipient.id, error: err?.message, status: err?.status },
      });
      return { scheduled: false, reason: 'permanent' };
    }

    const idx = nextAttempt - 2;
    const delay = policy.retryDelaysMs[idx];
    if (delay === undefined) {
      return { scheduled: false, reason: 'no-delay-for-attempt' };
    }

    cancelFor(recipient.id, 'rescheduled');

    const timer = setTimer(async () => {
      queue.delete(recipient.id);
      const startedAt = nowMs();
      try {
        await send({
          recipient,
          payload,
          cycleId,
          attemptNumber: nextAttempt,
        });
        emit({
          level: 'info',
          category: 'retry',
          message: `retry attempt ${nextAttempt} succeeded for ${recipient.id}`,
          meta: {
            recipientId: recipient.id,
            cycleId,
            attempt: nextAttempt,
            ms: nowMs() - startedAt,
          },
        });
      } catch (retryErr) {
        emit({
          level: 'warn',
          category: 'retry',
          message: `retry attempt ${nextAttempt} failed for ${recipient.id}`,
          meta: {
            recipientId: recipient.id,
            cycleId,
            attempt: nextAttempt,
            error: retryErr?.message,
            transient: retryErr?.transient,
          },
        });
        schedule({
          cycleId,
          recipient,
          payload,
          attemptNumber: nextAttempt,
          err: retryErr,
        });
      }
    }, delay);

    queue.set(recipient.id, { timer, cycleId, nextAttempt, payload, recipient });

    emit({
      level: 'info',
      category: 'retry',
      message: `retry scheduled for ${recipient.id} in ${delay}ms (attempt ${nextAttempt})`,
      meta: {
        recipientId: recipient.id,
        cycleId,
        attempt: nextAttempt,
        delayMs: delay,
      },
    });

    return { scheduled: true, delayMs: delay, attempt: nextAttempt };
  }

  return { schedule, cancelFor, cancelAll, size };
}
