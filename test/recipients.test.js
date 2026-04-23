// test/recipients.test.js
// Integration test for the recipients DAO using a fresh SQLite file in a temp dir.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sap-recipients-'));
process.env.DATA_DIR = tmp;
process.env.SIGNAL_API_URL = 'http://127.0.0.1:65535';
process.env.SIGNAL_NUMBER = '+420000000000';
process.env.WEB_AUTH_TOKEN = 'test-token-min-length-1234';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.LOG_LEVEL = 'error';
process.env.NODE_ENV = 'production';

const { runMigrations } = await import('../src/store/migrations.js');
const {
  createRecipient,
  listRecipients,
  listEnabledRecipients,
  updateRecipient,
  deleteRecipient,
  getRecipient,
} = await import('../src/store/recipients.js');

runMigrations();

test('create, list, update, delete recipient', () => {
  const before = listRecipients().length;

  const r = createRecipient({
    type: 'group',
    identifier: 'group.test.abc',
    label: 'Test Group',
  });
  assert.equal(r.type, 'group');
  assert.equal(r.identifier, 'group.test.abc');
  assert.equal(r.enabled, true);

  assert.equal(listRecipients().length, before + 1);

  const updated = updateRecipient(r.id, { enabled: false, label: 'Renamed' });
  assert.equal(updated.enabled, false);
  assert.equal(updated.label, 'Renamed');

  const enabled = listEnabledRecipients();
  assert.ok(!enabled.find((x) => x.id === r.id));

  assert.equal(deleteRecipient(r.id), true);
  assert.equal(getRecipient(r.id), null);
});

test('creating duplicate identifier returns the existing row', () => {
  const a = createRecipient({
    type: 'number',
    identifier: '+420555000111',
    label: 'First',
  });
  const b = createRecipient({
    type: 'number',
    identifier: '+420555000111',
    label: 'Duplicate attempt',
  });
  assert.equal(a.id, b.id);
  deleteRecipient(a.id);
});

test('invalid type is rejected', () => {
  assert.throws(() =>
    createRecipient({ type: 'bogus', identifier: 'x', label: 'y' }),
  );
});
