// src/util/logger.js
// Single responsibility: shared pino logger instance.

import pino from 'pino';
import { env } from '../config/env.js';

const prod = process.env.NODE_ENV === 'production';

export const logger = pino({
  level: env.LOG_LEVEL,
  ...(prod
    ? {}
    : {
        transport: {
          target: 'pino-pretty',
          options: { translateTime: 'SYS:standard', ignore: 'pid,hostname' },
        },
      }),
});
