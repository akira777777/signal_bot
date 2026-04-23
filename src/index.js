// src/index.js
// Single responsibility: process entry point — migrations, web server, graceful shutdown.

import { env } from './config/env.js';
import { logger } from './util/logger.js';
import { runMigrations } from './store/migrations.js';
import { closeDb } from './store/db.js';
import { getSchedule, updateSchedule } from './store/schedule.js';
import { logEvent } from './store/events.js';
import * as runner from './scheduler/runner.js';
import { startServer } from './web/server.js';

async function main() {
  logger.info(
    { env: { host: env.BIND_HOST, port: env.PORT, tz: env.TZ } },
    'boot',
  );
  runMigrations();

  const server = await startServer();

  const saved = getSchedule();
  if (saved?.state === 'sending') {
    updateSchedule({ state: 'running' });
  }

  if (saved?.state === 'running' || saved?.state === 'sending') {
    runner.start();
    logEvent({
      level: 'info',
      category: 'scheduler',
      message: 'auto-resumed from persisted state',
    });
  }

  const shutdown = (signal) => {
    logger.info(`received ${signal}, shutting down`);
    runner.shutdown();
    const force = setTimeout(() => {
      logger.warn('grace period exceeded, force-exiting');
      process.exit(1);
    }, 30_000);
    force.unref();
    server.close(() => {
      closeDb();
      clearTimeout(force);
      logger.info('clean shutdown complete');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal(
    { err: err?.message, stack: err?.stack },
    'fatal boot error',
  );
  process.exit(1);
});
