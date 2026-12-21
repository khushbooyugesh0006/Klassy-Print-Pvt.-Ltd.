import crypto from 'node:crypto';
import path from 'node:path';
import type { Request, Response } from 'express';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_FALLBACK_SECRET;
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hmacSha256(secret: string, data: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

export function maskMobile(mobile: string): string {
  const clean = String(mobile || '').replace(/\D/g, '');
  if (clean.length < 4) return '••••';
  const last4 = clean.slice(-4);
  const first2 = clean.slice(0, 2);
  return `${first2}••••${last4}`;
}

export function normalizeMobile(mobile: string): string {
  const digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

export function isValidMobile(mobile: string): boolean {
  const normalized = normalizeMobile(mobile);
  return /^[6-9]\d{9}$/.test(normalized) || /^\d{10,15}$/.test(normalized);
}

export function isSecureRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return Boolean(req.secure);
}

export function setSessionCookie(
  req: Request,
  res: Response,
  name: string,
  value: string,
  maxAgeMs: number
): void {
  const secure = isSecureRequest(req);
  const maxAgeSec = Math.floor(maxAgeMs / 1000);
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response, name: string): void {
  const secure = isSecureRequest(req);
  const attrs = [`${name}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function parseAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS?.trim() || '';
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function getAllowedCorsOrigin(req: Request): string | null {
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') return null;
  const normalizedOrigin = originHeader.trim().replace(/\/+$/, '');
  if (!normalizedOrigin) return null;

  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0].trim() : req.headers.host) || '';

  try {
    const originUrl = new URL(normalizedOrigin);
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
      return null;
    }
    if (host && originUrl.host === host) {
      return normalizedOrigin;
    }
    const isLocalOrigin = originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1';
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    if (isLocalOrigin && isLocalHost) {
      return normalizedOrigin;
    }
    const allowlist = parseAllowedOrigins();
    if (allowlist.includes(normalizedOrigin)) {
      return normalizedOrigin;
    }
    return null;
  } catch {
    return null;
  }
}

export function verifyRequestOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.path.startsWith('/api/webhooks/')) return true;

  const origin = req.headers.origin;
  if (origin) {
    return getAllowedCorsOrigin(req) !== null;
  }
  // If Origin is omitted (same-origin curl/server call), require X-Requested-With or Bearer token
  return Boolean(req.headers['x-requested-with'] || req.headers.authorization || req.headers['x-csrf-token']);
}

// Simple sliding window in-memory rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function detectImageExtensionFromMagicBytes(buf: Buffer): 'jpg' | 'png' | 'webp' | 'gif' | null {
  if (!buf || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'gif';
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'webp';
  }
  return null;
}

export function isSafeSvgBuffer(buf: Buffer): { ok: boolean; error?: string; sanitized?: Buffer } {
  if (!buf || buf.length === 0) return { ok: false, error: 'Empty SVG file.' };
  if (buf.length > 2 * 1024 * 1024) return { ok: false, error: 'SVG file must be under 2MB.' };
  const text = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (!/<svg[\s>]/i.test(text) || !/<\/svg>\s*$/i.test(text)) {
    return { ok: false, error: 'Invalid SVG markup.' };
  }
  const lower = text.toLowerCase();
  const forbiddenPatterns = [
    '<script',
    '</script',
    '<foreignobject',
    '<iframe',
    '<object',
    '<embed',
    '<!entity',
    '<!doctype',
    'javascript:',
    'vbscript:',
    'data:text/html',
    'xlink:href="http',
    "xlink:href='http",
  ];
  for (const pat of forbiddenPatterns) {
    if (lower.includes(pat)) {
      return { ok: false, error: 'SVG contains disallowed active or external content.' };
    }
  }
  // Reject inline event handlers like onload=, onclick=, onerror=
  if (/\bon[a-z]+\s*=/i.test(text)) {
    return { ok: false, error: 'SVG contains disallowed event handler attributes.' };
  }
  return { ok: true, sanitized: Buffer.from(text, 'utf8') };
}

export function detectBrandAssetFromBuffer(
  buf: Buffer,
  originalName = ''
): { ext: 'jpg' | 'png' | 'webp' | 'svg'; buffer: Buffer } | null {
  const raster = detectImageExtensionFromMagicBytes(buf);
  if (raster === 'jpg' || raster === 'png' || raster === 'webp') {
    return { ext: raster, buffer: buf };
  }
  const nameLower = originalName.toLowerCase();
  const sniff = buf.subarray(0, Math.min(256, buf.length)).toString('utf8').trimStart();
  if (nameLower.endsWith('.svg') || sniff.startsWith('<svg') || sniff.startsWith('<?xml')) {
    const svgCheck = isSafeSvgBuffer(buf);
    if (svgCheck.ok && svgCheck.sanitized) {
      return { ext: 'svg', buffer: svgCheck.sanitized };
    }
  }
  return null;
}

export function resolveSafeUploadPath(uploadsDir: string, filename: string): string | null {
  const cleanName = path.basename(filename);
  if (!cleanName || cleanName !== filename) return null;
  const resolvedBase = path.resolve(uploadsDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

export function sanitizeImageUrl(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

export async function verifyTurnstileToken(token: string | undefined, remoteIp: string | undefined): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true, skipped: true };
  }
  if (!token) {
    return { ok: false, error: 'Bot verification challenge is required.' };
  }
  try {
    const body = new URLSearchParams();
    body.set('secret', secret);
    body.set('response', token);
    if (remoteIp) body.set('remoteip', remoteIp);

    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    const data = (await resp.json()) as { success?: boolean };
    if (!data.success) {
      return { ok: false, error: 'Turnstile verification failed. Please retry.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach Turnstile verification service.' };
  }
}
