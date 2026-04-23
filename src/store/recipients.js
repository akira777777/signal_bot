// src/store/recipients.js
// Single responsibility: CRUD on the recipients table.

import { db } from './db.js';
import { newId, nowMs } from '../util/ids.js';

const rowToRecipient = (r) => ({
  id: r.id,
  type: r.type,
  identifier: r.identifier,
  label: r.label,
  enabled: !!r.enabled,
  created_at: r.created_at,
});

export function listRecipients() {
  return db
    .prepare('SELECT * FROM recipients ORDER BY created_at ASC')
    .all()
    .map(rowToRecipient);
}

export function listEnabledRecipients() {
  return db
    .prepare('SELECT * FROM recipients WHERE enabled = 1 ORDER BY created_at ASC')
    .all()
    .map(rowToRecipient);
}

export function getRecipient(id) {
  const r = db.prepare('SELECT * FROM recipients WHERE id = ?').get(id);
  return r ? rowToRecipient(r) : null;
}

export function getRecipientByIdentifier(identifier) {
  const r = db
    .prepare('SELECT * FROM recipients WHERE identifier = ?')
    .get(identifier);
  return r ? rowToRecipient(r) : null;
}

export function createRecipient({ type, identifier, label }) {
  if (!['group', 'number'].includes(type)) {
    throw new Error(`invalid recipient type: ${type}`);
  }
  if (!identifier || !label) {
    throw new Error('identifier and label are required');
  }
  const existing = getRecipientByIdentifier(identifier);
  if (existing) return existing;

  const row = {
    id: newId(),
    type,
    identifier: String(identifier).trim(),
    label: String(label).trim(),
    enabled: 1,
    created_at: nowMs(),
  };
  db.prepare(
    `INSERT INTO recipients (id,type,identifier,label,enabled,created_at)
     VALUES (@id,@type,@identifier,@label,@enabled,@created_at)`,
  ).run(row);
  return rowToRecipient(row);
}

export function updateRecipient(id, patch) {
  const existing = getRecipient(id);
  if (!existing) return null;
  const next = { ...existing, ...patch };
  db.prepare('UPDATE recipients SET label = ?, enabled = ? WHERE id = ?').run(
    next.label,
    next.enabled ? 1 : 0,
    id,
  );
  return getRecipient(id);
}

export function deleteRecipient(id) {
  return db.prepare('DELETE FROM recipients WHERE id = ?').run(id).changes > 0;
}

export function setRecipientEnabled(id, enabled) {
  db.prepare('UPDATE recipients SET enabled = ? WHERE id = ?').run(
    enabled ? 1 : 0,
    id,
  );
}
