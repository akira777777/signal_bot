// src/store/message.js
// Single responsibility: read/write the singleton message row.

import { db } from './db.js';
import { nowMs } from '../util/ids.js';

export function getMessage() {
  const r = db.prepare('SELECT text, updated_at FROM message WHERE id = 1').get();
  return r ?? { text: '', updated_at: 0 };
}

export function setMessage(text) {
  const t = typeof text === 'string' ? text : '';
  db.prepare('UPDATE message SET text = ?, updated_at = ? WHERE id = 1').run(
    t,
    nowMs(),
  );
  return getMessage();
}
