// src/config/env.js
// Single responsibility: load, validate, and expose environment configuration,
// plus persist auto-generated auth secrets under DATA_DIR on first boot.

import 'dotenv/config';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const schema = z.object({
  BIND_HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(3000),
  WEB_AUTH_TOKEN: z.string().optional(),
  SESSION_SECRET: z.string().optional(),

  SIGNAL_API_URL: z.string().url(),
  SIGNAL_NUMBER: z
    .string()
    .regex(/^\+\d{6,}$/, 'SIGNAL_NUMBER must be E.164 (e.g. +420123456789)'),

  TZ: z.string().default('Europe/Prague'),
  BASE_DELAY_MS: z.coerce.number().int().nonnegative().default(2000),
  JITTER_MS: z.coerce.number().int().nonnegative().default(1500),
  RETRY_1_DELAY_MINUTES: z.coerce.number().int().positive().default(10),
  RETRY_2_DELAY_MINUTES: z.coerce.number().int().positive().default(30),
  MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),

  DATA_DIR: z.string().default('./data'),
  LOG_LEVEL: z
    .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
    .default('info'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  // eslint-disable-next-line no-console
  console.error(`[config] Invalid environment:\n${issues}`);
  process.exit(1);
}

const raw = parsed.data;

const dataDir = path.resolve(raw.DATA_DIR);
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(path.join(dataDir, 'media'), { recursive: true });

const authFile = path.join(dataDir, 'auth.json');
let persisted = {
  token: raw.WEB_AUTH_TOKEN || '',
  sessionSecret: raw.SESSION_SECRET || '',
};
if (fs.existsSync(authFile)) {
  try {
    const disk = JSON.parse(fs.readFileSync(authFile, 'utf8'));
    if (!persisted.token && disk.token) persisted.token = disk.token;
    if (!persisted.sessionSecret && disk.sessionSecret) {
      persisted.sessionSecret = disk.sessionSecret;
    }
  } catch {
    // fall through — regenerate below
  }
}
let generatedToken = false;
if (!persisted.token) {
  persisted.token = crypto.randomBytes(24).toString('base64url');
  generatedToken = true;
}
if (!persisted.sessionSecret) {
  persisted.sessionSecret = crypto.randomBytes(32).toString('base64url');
}
fs.writeFileSync(
  authFile,
  JSON.stringify(
    { ...persisted, createdAt: new Date().toISOString() },
    null,
    2,
  ),
  { mode: 0o600 },
);

if (generatedToken) {
  // eslint-disable-next-line no-console
  console.log(`\n[auth] Generated WEB_AUTH_TOKEN: ${persisted.token}\n`);
}

export const env = Object.freeze({
  ...raw,
  WEB_AUTH_TOKEN: persisted.token,
  SESSION_SECRET: persisted.sessionSecret,
  DATA_DIR: dataDir,
  MEDIA_DIR: path.join(dataDir, 'media'),
  DB_PATH: path.join(dataDir, 'app.sqlite'),
});
