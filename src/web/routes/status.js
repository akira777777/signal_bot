// src/web/routes/status.js
// Single responsibility: dashboard page + polling endpoints (status, events, health).

import { Router } from 'express';
import * as runner from '../../scheduler/runner.js';
import { counters24h } from '../../store/attempts.js';
import { listEvents } from '../../store/events.js';
import { ensureCsrfCookie } from '../auth.js';
import { dashboardPage, eventsFragment } from '../templates.js';

const router = Router();

router.get('/', (req, res) => {
  const csrfToken = ensureCsrfCookie(req, res);
  res.type('html').send(
    dashboardPage({
      status: runner.getStatus(),
      events: listEvents({ limit: 50 }),
      counters: counters24h(),
      csrfToken,
    }),
  );
});

router.get('/api/status', (_req, res) => {
  res.json({
    ...runner.getStatus(),
    counters: counters24h(),
  });
});

router.get('/api/events', (req, res) => {
  const limit = Number(req.query.limit ?? 200);
  res.json(listEvents({ limit }));
});

router.get('/fragments/events', (_req, res) => {
  res.type('html').send(eventsFragment(listEvents({ limit: 100 })));
});

router.get('/health', (_req, res) => {
  res.json({ ok: true, version: '1.0.0' });
});

// Metrics stub — explicitly out of scope for v1.
router.get('/metrics', (_req, res) => {
  res
    .status(501)
    .type('text')
    .send('# metrics export is out of scope for v1 (see README §11)\n');
});

export default router;
