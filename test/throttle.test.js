// test/throttle.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { delayFor, sleep } from '../src/scheduler/throttle.js';

test('delayFor stays within [base, base+jitter]', () => {
  for (let i = 0; i < 1000; i++) {
    const d = delayFor(2000, 1500);
    assert.ok(d >= 2000, `d=${d} below base`);
    assert.ok(d <= 3500, `d=${d} above base+jitter`);
  }
});

test('delayFor zero jitter returns base', () => {
  for (let i = 0; i < 20; i++) {
    assert.equal(delayFor(2000, 0), 2000);
  }
});

test('delayFor picks lower bound when rand=0', () => {
  assert.equal(delayFor(1000, 1500, () => 0), 1000);
});

test('delayFor picks upper bound when rand≈1', () => {
  assert.equal(delayFor(1000, 500, () => 0.9999999), 1500);
});

test('sleep resolves approximately after the requested delay', async () => {
  const start = Date.now();
  await sleep(40);
  assert.ok(Date.now() - start >= 30);
});

test('sleep with 0ms resolves immediately', async () => {
  const start = Date.now();
  await sleep(0);
  assert.ok(Date.now() - start < 10);
});
