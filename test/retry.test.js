// test/retry.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRetryManager } from '../src/scheduler/retry.js';

function fakeTimers() {
  const pending = new Map();
  let seq = 1;
  const setTimer = (fn) => {
    const id = seq++;
    pending.set(id, fn);
    return id;
  };
  const clearTimer = (id) => {
    pending.delete(id);
  };
  const flush = async () => {
    const fns = Array.from(pending.values());
    pending.clear();
    for (const fn of fns) await fn();
  };
  return { setTimer, clearTimer, flush, pending };
}

const recipient = { id: 'r1', identifier: 'group.abc', label: 'G' };
const policy = { retryDelaysMs: [10, 20], maxAttempts: 3 };

test('schedules retry after transient failure and succeeds on attempt 2', async () => {
  const timers = fakeTimers();
  const events = [];
  let sendCalls = 0;
  const send = async () => {
    sendCalls += 1;
    // attempt 2 succeeds silently
  };
  const mgr = createRetryManager({
    policy,
    send,
    emit: (e) => events.push(e),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  const firstErr = Object.assign(new Error('transient'), { transient: true });
  const res = mgr.schedule({
    cycleId: 'c1',
    recipient,
    payload: {},
    attemptNumber: 1,
    err: firstErr,
  });

  assert.equal(res.scheduled, true);
  assert.equal(res.attempt, 2);
  assert.equal(mgr.size(), 1);

  await timers.flush();
  assert.equal(sendCalls, 1);
  assert.equal(mgr.size(), 0);
});

test('permanent error does not schedule a retry', () => {
  const timers = fakeTimers();
  const mgr = createRetryManager({
    policy,
    send: async () => {},
    emit: () => {},
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  const res = mgr.schedule({
    cycleId: 'c1',
    recipient,
    payload: {},
    attemptNumber: 1,
    err: Object.assign(new Error('not found'), { transient: false }),
  });
  assert.equal(res.scheduled, false);
  assert.equal(res.reason, 'permanent');
  assert.equal(mgr.size(), 0);
});

test('gives up after maxAttempts', async () => {
  const timers = fakeTimers();
  const events = [];
  const send = async () => {
    throw Object.assign(new Error('still failing'), { transient: true });
  };
  const mgr = createRetryManager({
    policy,
    send,
    emit: (e) => events.push(e),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  mgr.schedule({
    cycleId: 'c1',
    recipient,
    payload: {},
    attemptNumber: 1,
    err: Object.assign(new Error('fail1'), { transient: true }),
  });
  await timers.flush(); // attempt 2 runs, fails, schedules 3
  await timers.flush(); // attempt 3 runs, fails, reaches max
  assert.equal(mgr.size(), 0);

  const gaveUp = events.find((e) =>
    e.message.startsWith('giving up on recipient'),
  );
  assert.ok(gaveUp, 'should emit give-up event');
});

test('cancelAll clears pending retries', () => {
  const timers = fakeTimers();
  const mgr = createRetryManager({
    policy,
    send: async () => {},
    emit: () => {},
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  mgr.schedule({
    cycleId: 'c1',
    recipient,
    payload: {},
    attemptNumber: 1,
    err: Object.assign(new Error('x'), { transient: true }),
  });
  assert.equal(mgr.size(), 1);
  mgr.cancelAll('test');
  assert.equal(mgr.size(), 0);
});

test('rescheduling same recipient does not grow the queue', () => {
  const timers = fakeTimers();
  const mgr = createRetryManager({
    policy,
    send: async () => {},
    emit: () => {},
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  mgr.schedule({
    cycleId: 'c1',
    recipient,
    payload: {},
    attemptNumber: 1,
    err: Object.assign(new Error('x'), { transient: true }),
  });
  mgr.schedule({
    cycleId: 'c1',
    recipient,
    payload: {},
    attemptNumber: 1,
    err: Object.assign(new Error('x'), { transient: true }),
  });
  assert.equal(mgr.size(), 1);
});
