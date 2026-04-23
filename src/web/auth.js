// src/web/auth.js
// Single responsibility: shared-token auth, signed session cookie, CSRF middleware.

import crypto from 'node:crypto';
import { env } from '../config/env.js';

const SESSION_COOKIE = 'sess';
const CSRF_COOKIE = 'csrf';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function hmac(value) {
  return crypto
    .createHmac('sha256', env.SESSION_SECRET)
    .update(value)
    .digest('base64url');
}

function sign(value) {
  return `${value}.${hmac(value)}`;
}

function verify(signed) {
  if (typeof signed !== 'string' || !signed.includes('.')) return null;
  const idx = signed.lastIndexOf('.');
  const value = signed.slice(0, idx);
  const mac = signed.slice(idx + 1);
  const expected = hmac(value);
  if (
    mac.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))
  ) {
    return null;
  }
  return value;
}

function tokenFingerprint(token) {
  return crypto.createHash('sha256').update(token).digest('base64url');
}

function cookieOptions(extra = {}) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: false, // flip true behind TLS reverse proxy
    path: '/',
    maxAge: MAX_AGE_MS,
    ...extra,
  };
}

export function ensureCsrfCookie(req, res) {
  if (!req.cookies?.[CSRF_COOKIE] || !verify(req.cookies[CSRF_COOKIE])) {
    const val = crypto.randomBytes(24).toString('hex');
    res.cookie(CSRF_COOKIE, sign(val), cookieOptions({ httpOnly: false }));
    return val;
  }
  return verify(req.cookies[CSRF_COOKIE]);
}

export function getCsrfFromCookie(req) {
  const c = req.cookies?.[CSRF_COOKIE];
  return c ? verify(c) : null;
}

export function issueSession(res, token) {
  const fp = tokenFingerprint(token);
  res.cookie(SESSION_COOKIE, sign(fp), cookieOptions());
}

export function clearSession(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

function isAuthorizedByBearer(req) {
  const h = req.header('authorization');
  if (!h) return false;
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m) return false;
  const provided = m[1].trim();
  if (
    provided.length !== env.WEB_AUTH_TOKEN.length ||
    !crypto.timingSafeEqual(
      Buffer.from(provided),
      Buffer.from(env.WEB_AUTH_TOKEN),
    )
  ) {
    return false;
  }
  return true;
}

function isAuthorizedByCookie(req) {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (!raw) return false;
  const value = verify(raw);
  if (!value) return false;
  const expected = tokenFingerprint(env.WEB_AUTH_TOKEN);
  return (
    value.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(value), Buffer.from(expected))
  );
}

export function authMiddleware(req, res, next) {
  if (req.path === '/login' || req.path === '/health') return next();

  if (isAuthorizedByBearer(req) || isAuthorizedByCookie(req)) {
    return next();
  }

  const wantsHtml = req.accepts(['html', 'json']) === 'html';
  if (req.method === 'GET' && wantsHtml) {
    return res.redirect(302, '/login');
  }
  res.status(401).json({ error: 'unauthorized' });
}

export function csrfMiddleware(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    ensureCsrfCookie(req, res);
    return next();
  }

  if (isAuthorizedByBearer(req)) return next();

  const cookieVal = getCsrfFromCookie(req);
  const headerVal = req.header('x-csrf-token');
  const bodyVal = req.body?._csrf;
  const supplied = headerVal || bodyVal;
  if (cookieVal && supplied && cookieVal === supplied) return next();

  res.status(403).json({ error: 'csrf token invalid' });
}

export function verifyToken(provided) {
  const token = env.WEB_AUTH_TOKEN;
  if (typeof provided !== 'string') return false;
  if (provided.length !== token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(token));
}
