// src/web/routes/message.js
// Single responsibility: message composer page + message/attachment REST.

import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getMessage, setMessage } from '../../store/message.js';
import {
  listAttachments,
  getAttachment,
  persistAttachment,
  deleteAttachment,
} from '../../store/attachments.js';
import { listEnabledRecipients } from '../../store/recipients.js';
import { logEvent } from '../../store/events.js';
import { ensureCsrfCookie } from '../auth.js';
import { messagePage } from '../templates.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

const router = Router();

const msgSchema = z.object({
  text: z.string().max(8000),
});

router.get('/message', (req, res) => {
  const csrfToken = ensureCsrfCookie(req, res);
  res.type('html').send(
    messagePage({
      message: getMessage(),
      attachments: listAttachments(),
      recipients: listEnabledRecipients(),
      csrfToken,
    }),
  );
});

router.put('/api/message', (req, res) => {
  const parsed = msgSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const saved = setMessage(parsed.data.text);
  logEvent({
    level: 'info',
    category: 'web',
    message: 'message updated',
    meta: { length: saved.text.length },
  });
  res.json(saved);
});

router.post('/api/attachments', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no file' });
  try {
    const row = persistAttachment({
      originalName: req.file.originalname,
      mime: req.file.mimetype,
      size: req.file.size,
      buffer: req.file.buffer,
    });
    logEvent({
      level: 'info',
      category: 'web',
      message: `attachment uploaded: ${row.filename}`,
      meta: { id: row.id, size: row.size_bytes, mime: row.mime },
    });
    res.status(201).json(row);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/api/attachments/:id', (req, res) => {
  const row = getAttachment(req.params.id);
  if (!row) return res.status(404).json({ error: 'not found' });
  deleteAttachment(req.params.id);
  logEvent({
    level: 'info',
    category: 'web',
    message: `attachment removed: ${row.filename}`,
    meta: { id: row.id },
  });
  res.json({ ok: true });
});

export default router;
