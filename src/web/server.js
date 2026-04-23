// src/web/server.js
// Single responsibility: Express wiring, auth middleware, route mounting.

import express from 'express';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { logger } from '../util/logger.js';
import {
  authMiddleware,
  csrfMiddleware,
  ensureCsrfCookie,
  issueSession,
  clearSession,
  verifyToken,
} from './auth.js';
import { loginPage } from './templates.js';
import recipientsRoutes from './routes/recipients.js';
import messageRoutes from './routes/message.js';
import scheduleRoutes from './routes/schedule.js';
import statusRoutes from './routes/status.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Public health before auth.
  app.get('/health', (_req, res) =>
    res.json({ ok: true, version: '1.0.0' }),
  );

  const loginLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.get('/login', (req, res) => {
    const csrfToken = ensureCsrfCookie(req, res);
    res.type('html').send(loginPage({ csrfToken, error: null }));
  });

  app.post('/login', loginLimiter, (req, res) => {
    const csrfToken = ensureCsrfCookie(req, res);
    const token = req.body?.token;
    const supplied = req.body?._csrf;
    if (!csrfToken || !supplied || supplied !== csrfToken) {
      return res
        .status(403)
        .type('html')
        .send(loginPage({ csrfToken, error: 'CSRF-токен не совпадает' }));
    }
    if (!verifyToken(token)) {
      return res
        .status(401)
        .type('html')
        .send(loginPage({ csrfToken, error: 'Неверный токен' }));
    }
    issueSession(res, token);
    res.redirect(302, '/');
  });

  app.post('/logout', (_req, res) => {
    clearSession(res);
    res.redirect(302, '/login');
  });

  app.use(authMiddleware);
  app.use(csrfMiddleware);

  app.use(statusRoutes);
  app.use(messageRoutes);
  app.use(recipientsRoutes);
  app.use(scheduleRoutes);

  app.use((err, _req, res, _next) => {
    logger.error({ err: err.message, stack: err.stack }, 'unhandled error');
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}

export function startServer() {
  const app = createApp();
  return new Promise((resolve) => {
    const server = app.listen(env.PORT, env.BIND_HOST, () => {
      logger.info(`web listening on http://${env.BIND_HOST}:${env.PORT}`);
      resolve(server);
    });
  });
}
