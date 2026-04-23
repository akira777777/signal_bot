// src/web/routes/recipients.js
// Single responsibility: recipients page + REST endpoints.

import { Router } from 'express';
import { z } from 'zod';
import {
  listRecipients,
  getRecipient,
  createRecipient,
  updateRecipient,
  deleteRecipient,
} from '../../store/recipients.js';
import * as signal from '../../signal/client.js';
import { logEvent } from '../../store/events.js';
import { ensureCsrfCookie } from '../auth.js';
import { recipientsPage } from '../templates.js';

const router = Router();

const createSchema = z.object({
  type: z.enum(['group', 'number']),
  identifier: z.string().min(1).max(200),
  label: z.string().min(1).max(120),
});

const patchSchema = z.object({
  label: z.string().min(1).max(120).optional(),
  enabled: z.union([z.boolean(), z.string()]).optional(),
});

router.get('/recipients', (req, res) => {
  const csrfToken = ensureCsrfCookie(req, res);
  res.type('html').send(
    recipientsPage({
      recipients: listRecipients(),
      csrfToken,
    }),
  );
});

router.post('/api/recipients', (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const r = createRecipient(parsed.data);
    logEvent({
      level: 'info',
      category: 'web',
      message: `recipient added: ${r.label}`,
      meta: { id: r.id, identifier: r.identifier, type: r.type },
    });
    res.status(201).json(r);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch('/api/recipients/:id', (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const patch = { ...parsed.data };
  if (typeof patch.enabled === 'string') {
    patch.enabled = patch.enabled === 'true' || patch.enabled === '1';
  }
  const r = updateRecipient(req.params.id, patch);
  if (!r) return res.status(404).json({ error: 'not found' });
  res.json(r);
});

router.delete('/api/recipients/:id', (req, res) => {
  const r = getRecipient(req.params.id);
  if (!r) return res.status(404).json({ error: 'not found' });
  deleteRecipient(req.params.id);
  logEvent({
    level: 'info',
    category: 'web',
    message: `recipient deleted: ${r.label}`,
    meta: { id: r.id },
  });
  res.json({ ok: true });
});

router.post('/api/recipients/sync', async (_req, res) => {
  try {
    const groups = await signal.listGroups();
    let added = 0;
    for (const g of groups) {
      const identifier = g.id || g.internal_id || g.groupId;
      if (!identifier) continue;
      const label = g.name || g.title || identifier;
      const before = listRecipients().length;
      createRecipient({ type: 'group', identifier, label });
      if (listRecipients().length > before) added += 1;
    }
    logEvent({
      level: 'info',
      category: 'web',
      message: `synced groups from Signal: ${added} added`,
      meta: { groupsSeen: groups.length, added },
    });
    res.json({ ok: true, added, total: groups.length });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

export default router;
