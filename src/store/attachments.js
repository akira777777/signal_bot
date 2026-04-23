// src/store/attachments.js
// Single responsibility: CRUD on attachments + filesystem bookkeeping.

import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { env } from '../config/env.js';
import { newId, nowMs } from '../util/ids.js';

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'audio/mpeg',
  'audio/aac',
  'audio/ogg',
  'application/pdf',
]);
const MAX_PER_FILE = 100 * 1024 * 1024; // 100 MB
const MAX_TOTAL = 500 * 1024 * 1024;

export function listAttachments() {
  return db.prepare('SELECT * FROM attachments ORDER BY created_at ASC').all();
}

export function getAttachment(id) {
  return db.prepare('SELECT * FROM attachments WHERE id = ?').get(id) ?? null;
}

export function totalAttachmentBytes() {
  const r = db
    .prepare('SELECT COALESCE(SUM(size_bytes),0) AS total FROM attachments')
    .get();
  return r.total ?? 0;
}

export function validateUpload({ mime, size }) {
  if (!ALLOWED_MIME.has(mime)) {
    throw new Error(`unsupported media type: ${mime}`);
  }
  if (size > MAX_PER_FILE) {
    throw new Error(`file exceeds 100 MB (${size} bytes)`);
  }
  if (totalAttachmentBytes() + size > MAX_TOTAL) {
    throw new Error('total attachments would exceed 500 MB');
  }
}

export function persistAttachment({ originalName, mime, size, buffer }) {
  validateUpload({ mime, size });
  const id = newId();
  const safeName =
    originalName.replace(/[^\w.\-]+/g, '_').slice(0, 120) || 'file';
  const dir = path.join(env.MEDIA_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  const absPath = path.join(dir, safeName);
  fs.writeFileSync(absPath, buffer);
  const rel = path.relative(env.MEDIA_DIR, absPath);
  const row = {
    id,
    path: rel,
    filename: safeName,
    mime,
    size_bytes: size,
    created_at: nowMs(),
  };
  db.prepare(
    `INSERT INTO attachments (id, path, filename, mime, size_bytes, created_at)
     VALUES (@id,@path,@filename,@mime,@size_bytes,@created_at)`,
  ).run(row);
  return row;
}

export function deleteAttachment(id) {
  const row = getAttachment(id);
  if (!row) return false;
  const abs = path.join(env.MEDIA_DIR, row.path);
  try {
    fs.rmSync(abs, { force: true });
    fs.rmdirSync(path.dirname(abs));
  } catch {
    // leftover files are tolerable; DB row is source of truth
  }
  db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
  return true;
}

export function absoluteAttachmentPaths() {
  return listAttachments().map((a) => path.join(env.MEDIA_DIR, a.path));
}
