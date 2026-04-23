// src/web/routes/schedule.js
// Single responsibility: schedule page + control endpoints.

import { Router } from 'express';
import cron from 'node-cron';
import { z } from 'zod';
import { getSchedule, updateSchedule } from '../../store/schedule.js';
import { logEvent } from '../../store/events.js';
import { ensureCsrfCookie } from '../auth.js';
import { schedulePage } from '../templates.js';
import * as runner from '../../scheduler/runner.js';

const router = Router();

const scheduleSchema = z
  .object({
    mode: z.enum(['interval', 'cron']),
    interval_minutes: z.coerce.number().int().positive().optional(),
    cron_expr: z.string().trim().optional(),
    timezone: z.string().min(1).optional(),
    dry_run: z.union([z.boolean(), z.string()]).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === 'interval' && !val.interval_minutes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'interval_minutes required when mode=interval',
      });
    }
    if (val.mode === 'cron') {
      if (!val.cron_expr) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'cron_expr required when mode=cron',
        });
      } else if (!cron.validate(val.cron_expr)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `invalid cron expression: ${val.cron_expr}`,
        });
      }
    }
  });

router.get('/schedule', (req, res) => {
  const csrfToken = ensureCsrfCookie(req, res);
  res.type('html').send(
    schedulePage({
      schedule: getSchedule(),
      status: runner.getStatus(),
      csrfToken,
    }),
  );
});

router.put('/api/schedule', (req, res) => {
  const parsed = scheduleSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const data = parsed.data;
  const dryRun =
    data.dry_run === undefined
      ? undefined
      : data.dry_run === true ||
        data.dry_run === '1' ||
        data.dry_run === 'on' ||
        data.dry_run === 'true';
  const next = updateSchedule({
    mode: data.mode,
    interval_minutes: data.mode === 'interval' ? data.interval_minutes : null,
    cron_expr: data.mode === 'cron' ? data.cron_expr : null,
    timezone: data.timezone,
    dry_run: dryRun,
  });
  runner.applyScheduleUpdate();
  logEvent({
    level: 'info',
    category: 'web',
    message: 'schedule updated',
    meta: next,
  });
  res.json(next);
});

router.post('/api/schedule/start', (_req, res) => res.json(runner.start()));
router.post('/api/schedule/pause', (_req, res) => res.json(runner.pause()));
router.post('/api/schedule/resume', (_req, res) => res.json(runner.resume()));
router.post('/api/schedule/stop', (_req, res) => res.json(runner.stop()));

router.post('/api/schedule/test-send', async (req, res) => {
  const id = req.body?.recipient_id;
  if (!id) {
    return res
      .status(400)
      .type('html')
      .send('<p class="text-rose-400">Нужно выбрать получателя.</p>');
  }
  try {
    await runner.testSend(id);
    res
      .type('html')
      .send('<p class="text-emerald-400">Тестовая отправка прошла успешно.</p>');
  } catch (err) {
    logEvent({
      level: 'warn',
      category: 'web',
      message: 'test-send failed',
      meta: { error: err.message, recipientId: id },
    });
    res
      .status(502)
      .type('html')
      .send(
        `<p class="text-rose-400">Тестовая отправка не удалась: ${String(err.message).replace(/</g, '&lt;')}</p>`,
      );
  }
});

export default router;
