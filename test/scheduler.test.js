// test/scheduler.test.js
// Scheduler integration: signal adapter talks to mock, mode switches without restart.

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function startMock() {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/v2/send' && req.method === 'POST') {
        try {
          received.push(JSON.parse(body));
        } catch {
          received.push({ raw: body });
        }
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ timestamp: Date.now() }));
        return;
      }
      if (req.url?.startsWith('/v1/groups/')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('[]');
        return;
      }
      if (req.url === '/v1/about') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"version":"mock"}');
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, received });
    });
  });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-sched-'));
const mock = await startMock();

process.env.DATA_DIR = tmp;
process.env.SIGNAL_API_URL = `http://127.0.0.1:${mock.port}`;
process.env.SIGNAL_NUMBER = '+420000000000';
process.env.WEB_AUTH_TOKEN = 'test-token-min-length-1234';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.BASE_DELAY_MS = '0';
process.env.JITTER_MS = '0';
process.env.LOG_LEVEL = 'error';
process.env.NODE_ENV = 'production';

const { runMigrations } = await import('../src/store/migrations.js');
const { updateSchedule, getSchedule } = await import('../src/store/schedule.js');
const runner = await import('../src/scheduler/runner.js');
const signal = await import('../src/signal/client.js');

runMigrations();

test.after(() => {
  runner.shutdown();
  mock.server.close();
});

test('signal adapter talks to the mock', async () => {
  const r = await signal.sendMessage({
    text: 'hello',
    recipients: ['group.test.x'],
  });
  assert.ok(r);
  assert.ok(mock.received.length > 0);
  assert.equal(mock.received.at(-1).number, '+420000000000');
});

test('schedule mode switches without restart', () => {
  updateSchedule({
    mode: 'cron',
    cron_expr: '*/5 * * * *',
    dry_run: false,
    interval_minutes: null,
  });
  runner.applyScheduleUpdate();
  assert.equal(getSchedule().mode, 'cron');

  updateSchedule({ mode: 'interval', interval_minutes: 15, cron_expr: null });
  runner.applyScheduleUpdate();
  const after = getSchedule();
  assert.equal(after.mode, 'interval');
  assert.equal(after.interval_minutes, 15);

  runner.stop();
});
