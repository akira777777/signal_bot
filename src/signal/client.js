// src/signal/client.js
// Single responsibility: adapter over signal-cli-rest-api.
// Knows nothing about scheduling, DB, or HTTP routing.

import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';

const BASE = env.SIGNAL_API_URL.replace(/\/+$/, '');
const NUMBER = env.SIGNAL_NUMBER;

export class SignalError extends Error {
  constructor(message, { status, transient, body } = {}) {
    super(message);
    this.name = 'SignalError';
    this.status = status ?? null;
    this.transient = !!transient;
    this.body = body ?? null;
  }
}

const TRANSIENT_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

async function rpc(method, pathSuffix, { body, query } = {}) {
  let url = `${BASE}${pathSuffix}`;
  if (query) {
    const qs = new URLSearchParams(
      Object.entries(query).filter(([, v]) => v !== undefined && v !== null),
    ).toString();
    if (qs) url += `?${qs}`;
  }
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new SignalError(`Signal API unreachable: ${err.message}`, {
      transient: true,
    });
  }

  const text = await res.text();
  const json = text ? safeJson(text) : null;

  if (!res.ok) {
    const transient = TRANSIENT_STATUSES.has(res.status);
    const msg =
      (json && (json.error || json.message)) || text || `HTTP ${res.status}`;
    throw new SignalError(
      `Signal ${method} ${pathSuffix} → ${res.status}: ${msg}`,
      { status: res.status, transient, body: json ?? text },
    );
  }
  return json;
}

function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function encodeAttachment(absPath) {
  const buf = fs.readFileSync(absPath);
  const ext = path.extname(absPath).slice(1).toLowerCase();
  const mimeByExt = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    mp3: 'audio/mpeg',
    pdf: 'application/pdf',
  };
  const detected = mimeByExt[ext] || 'application/octet-stream';
  return `data:${detected};base64,${buf.toString('base64')}`;
}

/**
 * Send one message to one or more recipients.
 * @param {{text:string, recipients:string[], attachmentPaths?:string[]}} opts
 */
export async function sendMessage({ text, recipients, attachmentPaths = [] }) {
  if (!recipients?.length) throw new Error('recipients required');
  const body = {
    number: NUMBER,
    recipients,
    message: text ?? '',
  };
  if (attachmentPaths.length) {
    body.base64_attachments = attachmentPaths.map(encodeAttachment);
  }
  return rpc('POST', '/v2/send', { body });
}

export async function listGroups() {
  const r = await rpc('GET', `/v1/groups/${encodeURIComponent(NUMBER)}`);
  return Array.isArray(r) ? r : [];
}

export async function accountInfo() {
  try {
    return await rpc('GET', `/v1/accounts/${encodeURIComponent(NUMBER)}`);
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

export async function registerNumber({ captcha, useVoice = false } = {}) {
  return rpc('POST', `/v1/register/${encodeURIComponent(NUMBER)}`, {
    body: { captcha, use_voice: useVoice },
  });
}

export async function verifyNumber({ code, pin }) {
  return rpc(
    'POST',
    `/v1/register/${encodeURIComponent(NUMBER)}/verify/${encodeURIComponent(code)}`,
    { body: pin ? { pin } : undefined },
  );
}

export async function health() {
  try {
    await rpc('GET', '/v1/about');
    return true;
  } catch {
    return false;
  }
}
