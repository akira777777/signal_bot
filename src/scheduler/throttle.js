// src/scheduler/throttle.js
// Single responsibility: randomized per-recipient delay helpers.

export function delayFor(baseMs, jitterMs, rand = Math.random) {
  const b = Math.max(0, baseMs | 0);
  const j = Math.max(0, jitterMs | 0);
  return b + Math.floor(rand() * (j + 1));
}

export function sleep(ms) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
