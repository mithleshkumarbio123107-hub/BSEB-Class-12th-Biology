import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SETTING_KEY_ADMIN_HASH = 'admin_password_hash';
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

// Ephemeral HMAC key if ADMIN_SESSION_SECRET is not provided in environment
const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET && process.env.ADMIN_SESSION_SECRET.trim().length >= 16
    ? process.env.ADMIN_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

// Simple in-memory rate limiter for admin login attempts
const loginFailures = new Map<string, { count: number; resetAt: number }>();
const MAX_LOGIN_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

function getClientKey(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

export function checkLoginRateLimit(req: Request): { allowed: boolean; retryAfterSec?: number } {
  const key = getClientKey(req);
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || now > entry.resetAt) {
    return { allowed: true };
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordLoginFailure(req: Request): void {
  const key = getClientKey(req);
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || now > entry.resetAt) {
    loginFailures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailures(req: Request): void {
  loginFailures.delete(getClientKey(req));
}

function getEnvPasscode(): string | null {
  const val = process.env.ADMIN_PASSCODE?.trim();
  return val && val.length > 0 ? val : null;
}

function getStoredPasswordHash(): string | null {
  const row = db
    .prepare(`SELECT value FROM admin_settings WHERE key = ?`)
    .get(SETTING_KEY_ADMIN_HASH) as { value: string } | undefined;
  return row?.value ?? null;
}

export function getAdminAuthStatus(): { configured: boolean; envLocked: boolean } {
  const envPass = getEnvPasscode();
  if (envPass) {
    return { configured: true, envLocked: true };
  }
  const stored = getStoredPasswordHash();
  return { configured: Boolean(stored), envLocked: false };
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyScryptHash(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

/**
 * One-time bootstrap when ADMIN_PASSCODE is not set in environment and no password exists yet.
 */
export function setupFirstRunAdminPassword(password: string): { ok: boolean; error?: string } {
  const status = getAdminAuthStatus();
  if (status.configured) {
    return { ok: false, error: 'Admin password is already configured.' };
  }
  if (typeof password !== 'string' || password.trim().length < 8) {
    return { ok: false, error: 'Admin password must be at least 8 characters long.' };
  }

  const hashed = hashPassword(password.trim());
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO admin_settings (key, value, updated_at) VALUES (?, ?, ?)`
    )
    .run(SETTING_KEY_ADMIN_HASH, hashed, now);

  if (result.changes === 0) {
    return { ok: false, error: 'Admin password was already claimed.' };
  }
  return { ok: true };
}

export function verifyAdminPassword(password: string): boolean {
  if (typeof password !== 'string' || password.length === 0) return false;
  const envPass = getEnvPasscode();
  if (envPass) {
    return timingSafeCompareStrings(password, envPass);
  }
  const stored = getStoredPasswordHash();
  if (!stored) return false;
  return verifyScryptHash(password, stored);
}

export function issueAdminToken(): { token: string; expiresAt: string } {
  const exp = Date.now() + TOKEN_TTL_MS;
  const payload = JSON.stringify({ role: 'admin', exp, nonce: crypto.randomBytes(8).toString('hex') });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyAdminToken(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && Date.now() < parsed.exp;
  } catch {
    return false;
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Invalid or expired admin session. Please log in again.' });
    return;
  }
  next();
}
