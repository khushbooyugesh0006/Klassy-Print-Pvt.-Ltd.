import crypto from 'node:crypto';

/**
 * Klassy Print — Cloudflare Workers API Entry Point
 *
 * Uses Cloudflare D1 exclusively via `env.DB` (no Firebase, no Supabase, no demo data).
 * Handles Login, Signup, Admin Login, Products, Orders, Customer Account, and Admin CRUD
 * under `/api/*`, and delegates all non-`/api/*` requests to Static Assets (`env.ASSETS`).
 */

const ADMIN_ID = '9296042661';
const CUSTOMER_COOKIE = 'kp_cust_session';
const ADMIN_COOKIE = 'kp_admin_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const REQUIRED_CORE_TABLES = [
  'categories',
  'products',
  'product_images',
  'customers',
  'customer_sessions',
  'customer_addresses',
  'wishlists',
  'admin_credentials',
  'admin_sessions',
  'orders',
  'order_items',
  'payment_records',
  'coupons',
  'banners',
  'store_settings',
  'brand_settings',
  'billing_settings',
  'audit_logs',
];

const INTERNAL_SETTING_KEYS = new Set([
  'razorpay_key_id',
  'razorpay_key_secret',
  'phonepe_merchant_id',
  'phonepe_salt_key',
  'twilio_account_sid',
  'twilio_auth_token',
  'whatsapp_access_token',
]);

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ meta?: { last_row_id?: number; changes?: number } }>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch?(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

interface AssetsFetcherLike {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS?: AssetsFetcherLike;
  DB?: D1DatabaseLike;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_PHONE_NUMBER?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  PHONEPE_MERCHANT_ID?: string;
  PHONEPE_SALT_KEY?: string;
}

interface CustomerSessionInfo {
  id: number;
  fullName: string;
  mobile: string;
  mobileMasked: string;
  otpVerified: boolean;
  csrfToken: string;
}

interface AdminSessionInfo {
  adminId: string;
  csrfToken: string;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeMobile(mobile: unknown): string {
  const digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

function isValidMobile(mobile: string): boolean {
  return /^[6-9]\d{9}$/.test(mobile) || /^\d{10,15}$/.test(mobile);
}

function maskMobile(mobile: string): string {
  const clean = String(mobile || '').replace(/\D/g, '');
  if (clean.length < 4) return '••••';
  return `${clean.slice(0, 2)}••••${clean.slice(-4)}`;
}

function slugify(input: string): string {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function sanitizeImageUrl(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
  } catch {
    return '';
  }
  return '';
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function isHttpsRequest(request: Request): boolean {
  const forwarded = request.headers.get('x-forwarded-proto');
  if (forwarded && forwarded.split(',')[0].trim() === 'https') return true;
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

function buildCookieHeader(request: Request, name: string, value: string, maxAgeMs: number): string {
  const secure = isHttpsRequest(request);
  const maxAgeSec = maxAgeMs <= 0 ? 0 : Math.floor(maxAgeMs / 1000);
  const attrs = [
    `${name}=${maxAgeMs <= 0 ? '' : encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

function parseAllowedOrigins(env: WorkerEnv): string[] {
  const raw = env.ALLOWED_ORIGINS?.trim() || '';
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function getAllowedCorsOrigin(request: Request, env: WorkerEnv): string | null {
  const rawOrigin = request.headers.get('origin');
  if (!rawOrigin) return null;
  const normalizedOrigin = rawOrigin.trim().replace(/\/+$/, '');
  if (!normalizedOrigin) return null;

  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0].trim() ||
    request.headers.get('host') ||
    (() => {
      try {
        return new URL(request.url).host;
      } catch {
        return '';
      }
    })();

  try {
    const originUrl = new URL(normalizedOrigin);
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return null;
    if (host && originUrl.host === host) return normalizedOrigin;
    const isLocalOrigin = originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1';
    const isLocalHost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    if (isLocalOrigin && isLocalHost) return normalizedOrigin;
    if (parseAllowedOrigins(env).includes(normalizedOrigin)) return normalizedOrigin;
    return null;
  } catch {
    return null;
  }
}

function buildCorsHeaders(request: Request, env: WorkerEnv): Headers {
  const headers = new Headers();
  headers.set('Vary', 'Origin');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  const allowedOrigin = getAllowedCorsOrigin(request, env);
  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With, X-CSRF-Token, Authorization');
  headers.set('Access-Control-Max-Age', '86400');
  return headers;
}

function verifyRequestOrigin(request: Request, env: WorkerEnv): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = request.headers.get('origin');
  if (origin) {
    return getAllowedCorsOrigin(request, env) !== null;
  }
  return Boolean(
    request.headers.get('x-requested-with') ||
      request.headers.get('authorization') ||
      request.headers.get('x-csrf-token')
  );
}

function jsonResponse(
  request: Request,
  env: WorkerEnv,
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string | string[]>
): Response {
  const headers = buildCorsHeaders(request, env);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  headers.set('Pragma', 'no-cache');
  headers.set('Expires', '0');

  if (extraHeaders) {
    for (const [key, val] of Object.entries(extraHeaders)) {
      if (Array.isArray(val)) {
        for (const item of val) headers.append(key, item);
      } else {
        headers.set(key, val);
      }
    }
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function methodNotAllowed(request: Request, env: WorkerEnv, pathname: string, allowedMethods: string[]): Response {
  return jsonResponse(
    request,
    env,
    {
      error: `Method ${request.method.toUpperCase()} is not allowed on ${pathname}. Use ${allowedMethods
        .filter((m) => m !== 'OPTIONS')
        .join(' or ')}.`,
      allowedMethods,
    },
    405,
    { Allow: allowedMethods.join(', ') }
  );
}

function missingDbResponse(request: Request, env: WorkerEnv): Response {
  return jsonResponse(
    request,
    env,
    {
      error:
        'Cloudflare D1 database binding (DB) is not connected to this Worker yet. Bind your D1 database as "DB" in Cloudflare Dashboard (Workers & Pages > klassy-print > Settings > Bindings) and apply cloudflare/schema.sql.',
      code: 'D1_NOT_BOUND',
    },
    503
  );
}

function handleD1Error(request: Request, env: WorkerEnv, err: unknown): Response {
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const lower = rawMessage.toLowerCase();

  if (lower.includes('no such table') || lower.includes('no such column')) {
    return jsonResponse(
      request,
      env,
      {
        error:
          'Cloudflare D1 database schema is missing or outdated. Apply cloudflare/schema.sql with: npx wrangler d1 execute klassy_print_db --remote --file=./cloudflare/schema.sql',
        code: 'D1_SCHEMA_MISSING',
      },
      503
    );
  }

  if (lower.includes('unique constraint failed')) {
    return jsonResponse(
      request,
      env,
      {
        error: 'A record with this unique value already exists.',
        code: 'D1_CONFLICT',
      },
      409
    );
  }

  if (lower.includes('foreign key constraint failed')) {
    return jsonResponse(
      request,
      env,
      {
        error: 'This action references a missing or linked record.',
        code: 'D1_FOREIGN_KEY',
      },
      409
    );
  }

  if (lower.includes('d1_error') || lower.includes('sqlite_busy') || lower.includes('database is locked')) {
    return jsonResponse(
      request,
      env,
      {
        error: 'Cloudflare D1 database is temporarily unavailable. Please retry in a moment.',
        code: 'D1_CONNECTION_ERROR',
      },
      503
    );
  }

  return jsonResponse(
    request,
    env,
    {
      error: 'A database error occurred while processing your request.',
      code: 'D1_ERROR',
    },
    500
  );
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function getIntegrationStatus(env: WorkerEnv) {
  const smsOtpConfigured = Boolean(
    env.TWILIO_ACCOUNT_SID?.trim() && env.TWILIO_AUTH_TOKEN?.trim() && env.TWILIO_PHONE_NUMBER?.trim()
  );
  const whatsappOtpConfigured = Boolean(
    env.WHATSAPP_ACCESS_TOKEN?.trim() && env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
  const razorpayConfigured = Boolean(env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim());
  const phonepeConfigured = Boolean(env.PHONEPE_MERCHANT_ID?.trim() && env.PHONEPE_SALT_KEY?.trim());
  const turnstileConfigured = Boolean(env.TURNSTILE_SECRET_KEY?.trim() && env.TURNSTILE_SITE_KEY?.trim());
  return {
    smsOtpConfigured,
    whatsappOtpConfigured,
    razorpayConfigured,
    phonepeConfigured,
    turnstileConfigured,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY?.trim() || '',
  };
}

function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    'unknown'
  );
}

async function verifyTurnstile(token: unknown, ip: string, env: WorkerEnv): Promise<{ ok: boolean; error?: string }> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return { ok: true };
  if (!token || typeof token !== 'string') {
    return { ok: false, error: 'Bot verification challenge is required.' };
  }
  try {
    const body = new URLSearchParams();
    body.set('secret', secret);
    body.set('response', token);
    if (ip && ip !== 'unknown') body.set('remoteip', ip);
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    const data = (await resp.json()) as { success?: boolean };
    if (!data.success) return { ok: false, error: 'Turnstile verification failed. Please retry.' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to reach Turnstile verification service.' };
  }
}

async function writeAuditLog(
  db: D1DatabaseLike,
  params: {
    actorType: string;
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    details?: Record<string, unknown>;
    ipAddress?: string;
  }
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, details_json, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        params.actorType,
        params.actorId,
        params.action,
        params.targetType,
        params.targetId,
        JSON.stringify(params.details || {}),
        params.ipAddress || ''
      )
      .run();
  } catch {
    // Non-fatal audit logging failure
  }
}

async function getCustomerFromRequest(request: Request, db: D1DatabaseLike): Promise<CustomerSessionInfo | null> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const rawToken = cookies[CUSTOMER_COOKIE];
  if (!rawToken) return null;
  const row = await db
    .prepare(
      `SELECT c.id, c.full_name, c.mobile, c.otp_verified, c.is_blocked, s.csrf_token, s.expires_at
       FROM customer_sessions s
       JOIN customers c ON c.id = s.customer_id
       WHERE s.token_hash = ?`
    )
    .bind(sha256(rawToken))
    .first<{
      id: number;
      full_name: string;
      mobile: string;
      otp_verified: number;
      is_blocked: number;
      csrf_token: string;
      expires_at: number;
    }>();
  if (!row || row.expires_at < Date.now() || row.is_blocked === 1) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    mobile: row.mobile,
    mobileMasked: maskMobile(row.mobile),
    otpVerified: row.otp_verified === 1,
    csrfToken: row.csrf_token,
  };
}

async function getAdminFromRequest(request: Request, db: D1DatabaseLike): Promise<AdminSessionInfo | null> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const rawToken = cookies[ADMIN_COOKIE];
  if (!rawToken) return null;
  const row = await db
    .prepare(`SELECT admin_id, csrf_token, expires_at FROM admin_sessions WHERE token_hash = ?`)
    .bind(sha256(rawToken))
    .first<{ admin_id: string; csrf_token: string; expires_at: number }>();
  if (!row || row.expires_at < Date.now()) return null;
  return { adminId: row.admin_id, csrfToken: row.csrf_token };
}

function validateMutationCsrf(request: Request, expectedToken: string): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const sent = request.headers.get('x-csrf-token');
  if (!sent) {
    // Allow when X-Requested-With is set on verified same-origin cookie requests
    return Boolean(request.headers.get('x-requested-with'));
  }
  return timingSafeStringEqual(sent, expectedToken);
}

async function getBrandSettings(db: D1DatabaseLike) {
  let row: Record<string, unknown> | null = null;
  try {
    row = await db.prepare(`SELECT * FROM brand_settings WHERE id = 1`).first<Record<string, unknown>>();
  } catch {
    row = null;
  }
  const alignRaw = String(row?.logo_alignment || 'left');
  const logoAlignment: 'left' | 'center' | 'right' =
    alignRaw === 'center' || alignRaw === 'right' ? alignRaw : 'left';
  return {
    brandName: String(row?.brand_name || 'Klassy Print'),
    brandTagline: String(row?.brand_tagline || 'Personalized Printing & Custom Gifts Studio'),
    mainLogoUrl: String(row?.main_logo_url || ''),
    darkLogoUrl: String(row?.dark_logo_url || ''),
    lightLogoUrl: String(row?.light_logo_url || ''),
    squareLogoUrl: String(row?.square_logo_url || ''),
    mobileLogoUrl: String(row?.mobile_logo_url || ''),
    faviconUrl: String(row?.favicon_url || ''),
    invoiceLogoUrl: String(row?.invoice_logo_url || ''),
    adminLogoUrl: String(row?.admin_logo_url || ''),
    showLogo: Number(row?.show_logo ?? 1) === 1,
    showWordmark: Number(row?.show_wordmark ?? 1) === 1,
    logoWidth: Math.min(360, Math.max(24, Number(row?.logo_width || 150))),
    logoHeight: Math.min(120, Math.max(20, Number(row?.logo_height || 36))),
    mobileLogoWidth: Math.min(260, Math.max(24, Number(row?.mobile_logo_width || 120))),
    mobileLogoHeight: Math.min(96, Math.max(20, Number(row?.mobile_logo_height || 32))),
    logoAlignment,
    version: Math.max(1, Number(row?.version || 1)),
    updatedAt: String(row?.updated_at || new Date().toISOString()),
  };
}

async function mapProductRowWithImages(db: D1DatabaseLike, row: Record<string, unknown>) {
  const imgsRes = await db
    .prepare(
      `SELECT id, image_url as imageUrl, is_main as isMain, caption, sort_order as sortOrder, storage_provider as storageProvider
       FROM product_images WHERE product_id = ? ORDER BY is_main DESC, sort_order ASC, id ASC`
    )
    .bind(row.id)
    .all<Record<string, unknown>>();
  const images = (imgsRes.results || []).map((img) => ({
    ...img,
    isMain: Number(img.isMain) === 1,
  }));
  return {
    id: Number(row.id),
    sku: String(row.sku || ''),
    name: String(row.name || ''),
    slug: String(row.slug || ''),
    description: String(row.description || ''),
    categoryId: Number(row.category_id),
    categoryName: String(row.category_name || ''),
    categorySlug: String(row.category_slug || ''),
    sellingPrice: Number(row.selling_price),
    originalPrice: Number(row.original_price),
    discountPercent: Number(row.discount_percent || 0),
    stockQty: Number(row.stock_qty || 0),
    status: String(row.status || 'active'),
    isDemo: Number(row.is_demo || 0) === 1,
    rating: Number(row.rating ?? 4.8),
    reviewCount: Number(row.review_count ?? 0),
    customTextEnabled: Number(row.custom_text_enabled ?? 1) === 1,
    customPhotoEnabled: Number(row.custom_photo_enabled ?? 1) === 1,
    dimensions: String(row.dimensions || ''),
    material: String(row.material || ''),
    deliveryInfo: String(row.delivery_info || ''),
    mainImage: (images[0] as { imageUrl?: string } | undefined)?.imageUrl || '',
    images,
  };
}

function renderDefaultBrandIconSvg(size = 192): string {
  const s = Math.min(512, Math.max(32, Math.round(size)));
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 192 192" role="img" aria-label="Klassy Print">
  <rect width="192" height="192" rx="42" fill="#0D0E12"/>
  <rect x="20" y="20" width="152" height="152" rx="30" fill="#E11D48"/>
  <text x="96" y="114" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="68" font-weight="900" fill="#FFFFFF" letter-spacing="-3">KP</text>
</svg>`;
}

const ROUTE_ALLOWED_METHODS: Record<string, string[]> = {
  '/api/health': ['GET', 'OPTIONS'],
  '/api/brand': ['GET', 'OPTIONS'],
  '/api/brand/default-icon.svg': ['GET', 'OPTIONS'],
  '/api/manifest.webmanifest': ['GET', 'OPTIONS'],
  '/api/storefront/bootstrap': ['GET', 'OPTIONS'],
  '/api/products': ['GET', 'OPTIONS'],
  '/api/coupons/validate': ['POST', 'OPTIONS'],
  '/api/orders/track': ['POST', 'OPTIONS'],
  '/api/orders/checkout': ['POST', 'OPTIONS'],
  '/api/auth/otp-status': ['GET', 'OPTIONS'],
  '/api/auth/otp/send': ['POST', 'OPTIONS'],
  '/api/auth/register': ['POST', 'OPTIONS'],
  '/api/auth/login': ['POST', 'OPTIONS'],
  '/api/auth/logout': ['POST', 'OPTIONS'],
  '/api/auth/forgot-password': ['POST', 'OPTIONS'],
  '/api/customer/me': ['GET', 'OPTIONS'],
  '/api/customer/profile': ['PUT', 'OPTIONS'],
  '/api/customer/change-password': ['POST', 'OPTIONS'],
  '/api/customer/addresses': ['GET', 'POST', 'OPTIONS'],
  '/api/customer/wishlist': ['GET', 'OPTIONS'],
  '/api/customer/wishlist/toggle': ['POST', 'OPTIONS'],
  '/api/customer/orders': ['GET', 'OPTIONS'],
  '/api/customer/payments': ['GET', 'OPTIONS'],
  '/api/admin/auth/status': ['GET', 'OPTIONS'],
  '/api/admin/auth/claim': ['POST', 'OPTIONS'],
  '/api/admin/auth/login': ['POST', 'OPTIONS'],
  '/api/admin/auth/logout': ['POST', 'OPTIONS'],
  '/api/admin/dashboard': ['GET', 'OPTIONS'],
  '/api/admin/products': ['GET', 'POST', 'OPTIONS'],
  '/api/admin/categories': ['GET', 'POST', 'OPTIONS'],
  '/api/admin/orders': ['GET', 'OPTIONS'],
  '/api/admin/customers': ['GET', 'OPTIONS'],
  '/api/admin/coupons': ['GET', 'POST', 'OPTIONS'],
  '/api/admin/banners': ['GET', 'POST', 'OPTIONS'],
  '/api/admin/settings': ['GET', 'PUT', 'OPTIONS'],
  '/api/admin/brand': ['GET', 'PUT', 'OPTIONS'],
  '/api/admin/payments': ['GET', 'OPTIONS'],
  '/api/admin/audit-logs': ['GET', 'OPTIONS'],
};

async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const rawPath = url.pathname;
  const pathname = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const method = request.method.toUpperCase();
  const ip = getClientIp(request);

  // CORS Preflight
  if (method === 'OPTIONS') {
    const rawOrigin = request.headers.get('origin');
    const allowedOrigin = getAllowedCorsOrigin(request, env);
    if (rawOrigin && !allowedOrigin) {
      return jsonResponse(request, env, { error: 'Cross-origin preflight request blocked.' }, 403);
    }
    const headers = buildCorsHeaders(request, env);
    return new Response(null, { status: 204, headers });
  }

  // Explicit HTTP method enforcement (returns JSON 405 with Allow header)
  const allowedMethods = ROUTE_ALLOWED_METHODS[pathname];
  if (allowedMethods && !allowedMethods.includes(method)) {
    return methodNotAllowed(request, env, pathname, allowedMethods);
  }

  // Origin check for cookie-authenticated mutations
  if (!verifyRequestOrigin(request, env)) {
    return jsonResponse(request, env, { error: 'Cross-origin request blocked.' }, 403);
  }

  // Health endpoint inspects real D1 connectivity & required tables
  if (pathname === '/api/health' && method === 'GET') {
    if (!env.DB) {
      return jsonResponse(
        request,
        env,
        {
          ok: false,
          service: 'klassy-print-api',
          runtime: 'cloudflare-workers',
          databaseBound: false,
          databaseConnected: false,
          error:
            'Cloudflare D1 database binding (DB) is not connected. Bind your D1 database as "DB" in Cloudflare Dashboard.',
          code: 'D1_NOT_BOUND',
        },
        503
      );
    }
    try {
      await env.DB.prepare(`SELECT 1 as ok`).first();
      const tablesRes = await env.DB.prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table'`
      ).all<{ name: string }>();
      const existingSet = new Set((tablesRes.results || []).map((t) => t.name));
      const missingTables = REQUIRED_CORE_TABLES.filter((t) => !existingSet.has(t));
      return jsonResponse(
        request,
        env,
        {
          ok: missingTables.length === 0,
          service: 'klassy-print-api',
          runtime: 'cloudflare-workers',
          databaseBound: true,
          databaseConnected: true,
          missingTables,
          code: missingTables.length > 0 ? 'D1_SCHEMA_MISSING' : 'OK',
        },
        missingTables.length === 0 ? 200 : 503
      );
    } catch (err) {
      return handleD1Error(request, env, err);
    }
  }

  if (pathname === '/api/brand/default-icon.svg' && method === 'GET') {
    const size = Math.min(512, Math.max(32, Number(url.searchParams.get('size') || 192)));
    const headers = buildCorsHeaders(request, env);
    headers.set('Content-Type', 'image/svg+xml; charset=utf-8');
    headers.set('Cache-Control', 'public, max-age=3600');
    return new Response(renderDefaultBrandIconSvg(size), { status: 200, headers });
  }

  if (pathname === '/api/auth/otp-status' && method === 'GET') {
    const status = getIntegrationStatus(env);
    return jsonResponse(request, env, {
      smsConfigured: status.smsOtpConfigured,
      whatsappConfigured: status.whatsappOtpConfigured,
      anyOtpConfigured: status.smsOtpConfigured || status.whatsappOtpConfigured,
    });
  }

  // Require D1 binding for all database-backed routes
  if (!env.DB) {
    return missingDbResponse(request, env);
  }
  const db = env.DB;

  try {
    // ================== PUBLIC BRAND & STOREFRONT ==================
    if (pathname === '/api/brand' && method === 'GET') {
      return jsonResponse(request, env, { brand: await getBrandSettings(db) });
    }

    if (pathname === '/api/manifest.webmanifest' && method === 'GET') {
      const brand = await getBrandSettings(db);
      const iconUrl = brand.squareLogoUrl || brand.faviconUrl || '/api/brand/default-icon.svg?size=192';
      const icon512 = brand.squareLogoUrl || brand.faviconUrl || '/api/brand/default-icon.svg?size=512';
      const headers = buildCorsHeaders(request, env);
      headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
      headers.set('Cache-Control', 'no-store');
      return new Response(
        JSON.stringify({
          name: brand.brandName,
          short_name: brand.brandName,
          description: brand.brandTagline,
          start_url: '/',
          display: 'standalone',
          background_color: '#0D0E12',
          theme_color: '#E11D48',
          icons: [
            {
              src: iconUrl,
              sizes: '192x192',
              type: iconUrl.includes('.svg') || iconUrl.includes('svg') ? 'image/svg+xml' : 'image/png',
            },
            {
              src: icon512,
              sizes: '512x512',
              type: icon512.includes('.svg') || icon512.includes('svg') ? 'image/svg+xml' : 'image/png',
            },
          ],
        }),
        { status: 200, headers }
      );
    }

    if (pathname === '/api/storefront/bootstrap' && method === 'GET') {
      const categoriesRes = await db
        .prepare(
          `SELECT id, name, slug, description, sort_order as sortOrder
           FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
        )
        .all();
      const bannersRes = await db
        .prepare(
          `SELECT id, title, subtitle, cta_text as ctaText, target_category as targetCategory, image_url as imageUrl
           FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
        )
        .all();
      const settingsRes = await db.prepare(`SELECT key, value FROM store_settings`).all<{ key: string; value: string }>();
      const settingsMap: Record<string, string> = {};
      for (const r of settingsRes.results || []) {
        if (!INTERNAL_SETTING_KEYS.has(r.key)) {
          settingsMap[r.key] = r.value;
        }
      }
      const customer = await getCustomerFromRequest(request, db);
      const brand = await getBrandSettings(db);
      const integrations = getIntegrationStatus(env);

      return jsonResponse(request, env, {
        categories: categoriesRes.results || [],
        banners: bannersRes.results || [],
        settings: settingsMap,
        brand,
        customer: customer
          ? {
              id: customer.id,
              fullName: customer.fullName,
              mobileMasked: customer.mobileMasked,
              otpVerified: customer.otpVerified,
              csrfToken: customer.csrfToken,
            }
          : null,
        integrations: {
          smsOtpConfigured: integrations.smsOtpConfigured,
          whatsappOtpConfigured: integrations.whatsappOtpConfigured,
          razorpayConfigured: integrations.razorpayConfigured,
          phonepeConfigured: integrations.phonepeConfigured,
          turnstileConfigured: integrations.turnstileConfigured,
          turnstileSiteKey: integrations.turnstileSiteKey,
        },
      });
    }

    // ================== PRODUCTS (D1) ==================
    if (pathname === '/api/products' && method === 'GET') {
      const search = (url.searchParams.get('search') || '').trim();
      const category = (url.searchParams.get('category') || '').trim();
      const sort = url.searchParams.get('sort') || 'featured';
      const clauses: string[] = [`p.status = 'active'`, `c.is_active = 1`];
      const params: unknown[] = [];

      if (search) {
        clauses.push(`(p.name LIKE ? OR p.description LIKE ? OR p.sku LIKE ? OR c.name LIKE ?)`);
        const q = `%${search}%`;
        params.push(q, q, q, q);
      }
      if (category && category !== 'all') {
        clauses.push(`(c.slug = ? OR c.name = ?)`);
        params.push(category, category);
      }

      let orderBy = 'p.id DESC';
      if (sort === 'price_asc') orderBy = 'p.selling_price ASC';
      if (sort === 'price_desc') orderBy = 'p.selling_price DESC';
      if (sort === 'discount') orderBy = 'p.discount_percent DESC';
      if (sort === 'rating') orderBy = 'p.rating DESC';

      const rowsRes = await db
        .prepare(
          `SELECT p.*, c.name as category_name, c.slug as category_slug
           FROM products p
           JOIN categories c ON c.id = p.category_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY ${orderBy}`
        )
        .bind(...params)
        .all<Record<string, unknown>>();

      const products = [];
      for (const row of rowsRes.results || []) {
        products.push(await mapProductRowWithImages(db, row));
      }
      return jsonResponse(request, env, { products });
    }

    const productDetailMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
    if (productDetailMatch && method === 'GET') {
      const idOrSlug = decodeURIComponent(productDetailMatch[1]);
      const row = await db
        .prepare(
          `SELECT p.*, c.name as category_name, c.slug as category_slug
           FROM products p
           JOIN categories c ON c.id = p.category_id
           WHERE p.status = 'active' AND c.is_active = 1 AND (CAST(p.id AS TEXT) = ? OR p.slug = ? OR p.sku = ?)`
        )
        .bind(idOrSlug, idOrSlug, idOrSlug)
        .first<Record<string, unknown>>();

      if (!row) {
        return jsonResponse(request, env, { error: 'Product not found.' }, 404);
      }

      const relatedRes = await db
        .prepare(
          `SELECT p.*, c.name as category_name, c.slug as category_slug
           FROM products p
           JOIN categories c ON c.id = p.category_id
           WHERE p.status = 'active' AND c.is_active = 1 AND p.id != ?
           ORDER BY CASE WHEN p.category_id = ? THEN 0 ELSE 1 END, p.review_count DESC
           LIMIT 4`
        )
        .bind(row.id, row.category_id)
        .all<Record<string, unknown>>();

      const related = [];
      for (const rel of relatedRes.results || []) {
        related.push(await mapProductRowWithImages(db, rel));
      }

      return jsonResponse(request, env, {
        product: await mapProductRowWithImages(db, row),
        related,
      });
    }

    // ================== COUPONS & ORDER TRACKING ==================
    if (pathname === '/api/coupons/validate' && method === 'POST') {
      const body = await readJsonBody(request);
      const code = String(body.code || '').trim().toUpperCase();
      const subtotal = Math.max(0, Number(body.subtotal || 0));
      if (!code) {
        return jsonResponse(request, env, { error: 'Enter a coupon code.' }, 400);
      }
      const coupon = await db
        .prepare(`SELECT * FROM coupons WHERE code = ? AND is_active = 1`)
        .bind(code)
        .first<{
          code: string;
          description: string;
          discount_type: string;
          discount_value: number;
          min_order_amount: number;
          max_discount: number;
          usage_limit: number;
          used_count: number;
          expires_at: string | null;
        }>();
      if (!coupon) {
        return jsonResponse(request, env, { error: 'Invalid or inactive coupon code.' }, 404);
      }
      if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
        return jsonResponse(request, env, { error: 'This coupon has expired.' }, 400);
      }
      if (coupon.used_count >= coupon.usage_limit) {
        return jsonResponse(request, env, { error: 'This coupon usage limit has been reached.' }, 400);
      }
      if (subtotal < coupon.min_order_amount) {
        return jsonResponse(
          request,
          env,
          { error: `Minimum order of ₹${coupon.min_order_amount} required for coupon ${coupon.code}.` },
          400
        );
      }
      let discount =
        coupon.discount_type === 'percent'
          ? Math.round((subtotal * coupon.discount_value) / 100)
          : coupon.discount_value;
      if (coupon.max_discount > 0) discount = Math.min(discount, coupon.max_discount);
      discount = Math.min(discount, subtotal);
      return jsonResponse(request, env, {
        valid: true,
        code: coupon.code,
        description: coupon.description,
        discountAmount: discount,
      });
    }

    if (pathname === '/api/orders/track' && method === 'POST') {
      const body = await readJsonBody(request);
      const orderNumber = String(body.orderNumber || '').trim().toUpperCase();
      const mobileLast4 = String(body.mobileLast4 || '').replace(/\D/g, '').slice(-4);
      const authedCustomer = await getCustomerFromRequest(request, db);

      if (!orderNumber) {
        return jsonResponse(request, env, { error: 'Order number is required.' }, 400);
      }

      const order = await db
        .prepare(
          `SELECT o.*, c.mobile as customer_mobile
           FROM orders o JOIN customers c ON c.id = o.customer_id
           WHERE o.order_number = ?`
        )
        .bind(orderNumber)
        .first<Record<string, unknown>>();

      if (!order) {
        return jsonResponse(request, env, { error: 'Order not found. Check your order number and try again.' }, 404);
      }

      const ownsOrder = authedCustomer && authedCustomer.id === Number(order.customer_id);
      const matchesMobile = mobileLast4.length === 4 && String(order.customer_mobile).slice(-4) === mobileLast4;
      if (!ownsOrder && !matchesMobile) {
        return jsonResponse(
          request,
          env,
          { error: 'Enter the last 4 digits of the registered mobile number or sign in to view tracking.' },
          403
        );
      }

      const itemsRes = await db
        .prepare(`SELECT product_name, sku, image_url, unit_price, quantity, custom_text FROM order_items WHERE order_id = ?`)
        .bind(order.id)
        .all();

      return jsonResponse(request, env, {
        order: {
          orderNumber: order.order_number,
          status: order.status,
          paymentMethod: order.payment_method,
          paymentStatus: order.payment_status,
          totalAmount: order.total_amount,
          deliveryPartner: order.delivery_partner,
          trackingCode: order.tracking_code,
          createdAt: order.created_at,
          updatedAt: order.updated_at,
          items: itemsRes.results || [],
        },
      });
    }

    // ================== CUSTOMER AUTH & OTP (D1) ==================
    if (pathname === '/api/auth/otp/send' && method === 'POST') {
      const body = await readJsonBody(request);
      const mobile = normalizeMobile(body.mobile);
      const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'sms';

      if (!isValidMobile(mobile)) {
        return jsonResponse(request, env, { error: 'Enter a valid 10-digit mobile number.' }, 400);
      }

      const turnstile = await verifyTurnstile(body.turnstileToken, ip, env);
      if (!turnstile.ok) {
        return jsonResponse(request, env, { error: turnstile.error }, 400);
      }

      const status = getIntegrationStatus(env);
      if (
        (channel === 'sms' && !status.smsOtpConfigured) ||
        (channel === 'whatsapp' && !status.whatsappOtpConfigured)
      ) {
        return jsonResponse(
          request,
          env,
          {
            sent: false,
            providerConfigured: false,
            error:
              channel === 'whatsapp'
                ? 'WhatsApp OTP provider is not configured on the server (missing WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID).'
                : 'SMS OTP provider is not configured on the server (missing TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_PHONE_NUMBER).',
          },
          503
        );
      }

      return jsonResponse(
        request,
        env,
        {
          sent: false,
          providerConfigured: true,
          error: 'OTP dispatch requires server SMS/WhatsApp provider integration.',
        },
        503
      );
    }

    if (pathname === '/api/auth/register' && method === 'POST') {
      const body = await readJsonBody(request);
      const fullName = String(body.fullName || '').trim();
      const mobile = normalizeMobile(body.mobile);
      const password = String(body.password || '');
      const otpCode = String(body.otpCode || '').trim();

      if (fullName.length < 2 || fullName.length > 80) {
        return jsonResponse(request, env, { error: 'Please enter your full name (2–80 characters).' }, 400);
      }
      if (!isValidMobile(mobile)) {
        return jsonResponse(request, env, { error: 'Please enter a valid 10-digit mobile number.' }, 400);
      }
      if (password.length < 6) {
        return jsonResponse(request, env, { error: 'Password must be at least 6 characters long.' }, 400);
      }

      const turnstile = await verifyTurnstile(body.turnstileToken, ip, env);
      if (!turnstile.ok) {
        return jsonResponse(request, env, { error: turnstile.error }, 400);
      }

      const existing = await db.prepare(`SELECT id FROM customers WHERE mobile = ?`).bind(mobile).first();
      if (existing) {
        return jsonResponse(
          request,
          env,
          { error: 'An account with this mobile number already exists. Please sign in.' },
          409
        );
      }

      const otpStatus = getIntegrationStatus(env);
      const anyOtpConfigured = otpStatus.smsOtpConfigured || otpStatus.whatsappOtpConfigured;
      let otpVerified = 0;

      if (anyOtpConfigured) {
        if (!otpCode) {
          return jsonResponse(
            request,
            env,
            { error: 'Please verify your mobile number with the OTP sent to your phone.' },
            400
          );
        }
        const challenge = await db
          .prepare(
            `SELECT id, otp_hash, attempts, expires_at FROM otp_challenges
             WHERE mobile = ? AND purpose = 'register' AND verified_at IS NULL
             ORDER BY id DESC LIMIT 1`
          )
          .bind(mobile)
          .first<{ id: number; otp_hash: string; attempts: number; expires_at: number }>();

        if (!challenge || challenge.expires_at < Date.now()) {
          return jsonResponse(
            request,
            env,
            { error: 'OTP has expired or was not requested. Please request a new OTP.' },
            400
          );
        }
        if (challenge.attempts >= 5) {
          return jsonResponse(
            request,
            env,
            { error: 'Maximum OTP verification attempts exceeded. Request a new OTP.' },
            429
          );
        }
        if (!timingSafeStringEqual(challenge.otp_hash, sha256(`${mobile}:${otpCode}`))) {
          await db.prepare(`UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?`).bind(challenge.id).run();
          return jsonResponse(request, env, { error: 'Incorrect OTP code.' }, 400);
        }
        await db.prepare(`UPDATE otp_challenges SET verified_at = ? WHERE id = ?`).bind(Date.now(), challenge.id).run();
        otpVerified = 1;
      }

      const passwordHash = hashPassword(password);
      const insertRes = await db
        .prepare(`INSERT INTO customers (full_name, mobile, password_hash, otp_verified) VALUES (?, ?, ?, ?)`)
        .bind(fullName, mobile, passwordHash, otpVerified)
        .run();
      const customerId = Number(insertRes.meta?.last_row_id || 0);

      const rawToken = generateToken(32);
      const csrfToken = generateToken(24);
      await db
        .prepare(
          `INSERT INTO customer_sessions (token_hash, customer_id, csrf_token, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(sha256(rawToken), customerId, csrfToken, Date.now() + SESSION_TTL_MS, Date.now())
        .run();

      await writeAuditLog(db, {
        actorType: 'customer',
        actorId: String(customerId),
        action: 'customer_registered',
        targetType: 'customer',
        targetId: String(customerId),
        details: { otpVerified: otpVerified === 1 },
        ipAddress: ip,
      });

      return jsonResponse(
        request,
        env,
        {
          customer: {
            id: customerId,
            fullName,
            mobileMasked: maskMobile(mobile),
            otpVerified: otpVerified === 1,
            csrfToken,
          },
          otpNote: anyOtpConfigured
            ? undefined
            : 'Account created. SMS/WhatsApp OTP verification will become active once provider keys are configured.',
        },
        201,
        { 'Set-Cookie': buildCookieHeader(request, CUSTOMER_COOKIE, rawToken, SESSION_TTL_MS) }
      );
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readJsonBody(request);
      const mobile = normalizeMobile(body.mobile);
      const password = String(body.password || '');

      if (!mobile || !password) {
        return jsonResponse(request, env, { error: 'Mobile number and password are required.' }, 400);
      }

      const row = await db
        .prepare(
          `SELECT id, full_name, mobile, password_hash, otp_verified, is_blocked
           FROM customers WHERE mobile = ?`
        )
        .bind(mobile)
        .first<{
          id: number;
          full_name: string;
          mobile: string;
          password_hash: string;
          otp_verified: number;
          is_blocked: number;
        }>();

      if (!row || !verifyPassword(password, row.password_hash)) {
        return jsonResponse(request, env, { error: 'Invalid mobile number or password.' }, 401);
      }
      if (row.is_blocked === 1) {
        return jsonResponse(request, env, { error: 'This customer account is currently suspended. Contact support.' }, 403);
      }

      const rawToken = generateToken(32);
      const csrfToken = generateToken(24);
      await db
        .prepare(
          `INSERT INTO customer_sessions (token_hash, customer_id, csrf_token, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(sha256(rawToken), row.id, csrfToken, Date.now() + SESSION_TTL_MS, Date.now())
        .run();

      return jsonResponse(
        request,
        env,
        {
          customer: {
            id: row.id,
            fullName: row.full_name,
            mobileMasked: maskMobile(row.mobile),
            otpVerified: row.otp_verified === 1,
            csrfToken,
          },
        },
        200,
        { 'Set-Cookie': buildCookieHeader(request, CUSTOMER_COOKIE, rawToken, SESSION_TTL_MS) }
      );
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookies = parseCookies(request.headers.get('cookie'));
      const rawToken = cookies[CUSTOMER_COOKIE];
      if (rawToken) {
        await db.prepare(`DELETE FROM customer_sessions WHERE token_hash = ?`).bind(sha256(rawToken)).run();
      }
      return jsonResponse(
        request,
        env,
        { ok: true },
        200,
        { 'Set-Cookie': buildCookieHeader(request, CUSTOMER_COOKIE, '', 0) }
      );
    }

    if (pathname === '/api/auth/forgot-password' && method === 'POST') {
      const status = getIntegrationStatus(env);
      if (!status.smsOtpConfigured && !status.whatsappOtpConfigured) {
        return jsonResponse(
          request,
          env,
          {
            providerConfigured: false,
            error:
              'Password reset via OTP requires an SMS or WhatsApp provider to be configured. Please contact support or configure Twilio/WhatsApp credentials.',
          },
          503
        );
      }
      const body = await readJsonBody(request);
      const mobile = normalizeMobile(body.mobile);
      const otpCode = String(body.otpCode || '').trim();
      const newPassword = String(body.newPassword || '');

      if (!isValidMobile(mobile) || newPassword.length < 6 || !otpCode) {
        return jsonResponse(
          request,
          env,
          { error: 'Valid mobile number, OTP code, and new password (min 6 chars) are required.' },
          400
        );
      }

      const challenge = await db
        .prepare(
          `SELECT id, otp_hash, attempts, expires_at FROM otp_challenges
           WHERE mobile = ? AND purpose = 'reset_password' AND verified_at IS NULL
           ORDER BY id DESC LIMIT 1`
        )
        .bind(mobile)
        .first<{ id: number; otp_hash: string; attempts: number; expires_at: number }>();

      if (!challenge || challenge.expires_at < Date.now() || challenge.attempts >= 5) {
        return jsonResponse(request, env, { error: 'OTP expired or invalid. Please request a fresh OTP.' }, 400);
      }
      if (!timingSafeStringEqual(challenge.otp_hash, sha256(`${mobile}:${otpCode}`))) {
        await db.prepare(`UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?`).bind(challenge.id).run();
        return jsonResponse(request, env, { error: 'Incorrect OTP code.' }, 400);
      }

      const cust = await db.prepare(`SELECT id FROM customers WHERE mobile = ?`).bind(mobile).first<{ id: number }>();
      if (!cust) {
        return jsonResponse(request, env, { error: 'No account found for this mobile number.' }, 404);
      }

      await db.prepare(`UPDATE otp_challenges SET verified_at = ? WHERE id = ?`).bind(Date.now(), challenge.id).run();
      await db
        .prepare(`UPDATE customers SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(hashPassword(newPassword), cust.id)
        .run();
      await db.prepare(`DELETE FROM customer_sessions WHERE customer_id = ?`).bind(cust.id).run();

      return jsonResponse(request, env, { ok: true, message: 'Password updated successfully. Please sign in.' });
    }

    // ================== CUSTOMER ACCOUNT, WISHLIST & ORDERS (D1) ==================
    const isCustomerRoute =
      pathname.startsWith('/api/customer/') || pathname === '/api/orders/checkout';
    if (isCustomerRoute) {
      const customer = await getCustomerFromRequest(request, db);
      if (!customer) {
        return jsonResponse(request, env, { error: 'Please sign in to access your account.' }, 401);
      }
      if (!validateMutationCsrf(request, customer.csrfToken)) {
        return jsonResponse(request, env, { error: 'Invalid CSRF token. Refresh and try again.' }, 403);
      }

      if (pathname === '/api/customer/me' && method === 'GET') {
        const orderRow = await db
          .prepare(`SELECT COUNT(*) as c FROM orders WHERE customer_id = ?`)
          .bind(customer.id)
          .first<{ c: number }>();
        const wishlistRow = await db
          .prepare(`SELECT COUNT(*) as c FROM wishlists WHERE customer_id = ?`)
          .bind(customer.id)
          .first<{ c: number }>();
        const addrRow = await db
          .prepare(`SELECT COUNT(*) as c FROM customer_addresses WHERE customer_id = ?`)
          .bind(customer.id)
          .first<{ c: number }>();

        return jsonResponse(request, env, {
          customer: {
            id: customer.id,
            fullName: customer.fullName,
            mobileMasked: customer.mobileMasked,
            otpVerified: customer.otpVerified,
            csrfToken: customer.csrfToken,
          },
          stats: {
            orderCount: Number(orderRow?.c || 0),
            wishlistCount: Number(wishlistRow?.c || 0),
            addressCount: Number(addrRow?.c || 0),
          },
        });
      }

      if (pathname === '/api/customer/profile' && method === 'PUT') {
        const body = await readJsonBody(request);
        const fullName = String(body.fullName || '').trim();
        if (fullName.length < 2 || fullName.length > 80) {
          return jsonResponse(request, env, { error: 'Full name must be 2–80 characters.' }, 400);
        }
        await db
          .prepare(`UPDATE customers SET full_name = ?, updated_at = datetime('now') WHERE id = ?`)
          .bind(fullName, customer.id)
          .run();
        return jsonResponse(request, env, { ok: true, fullName });
      }

      if (pathname === '/api/customer/change-password' && method === 'POST') {
        const body = await readJsonBody(request);
        const currentPassword = String(body.currentPassword || '');
        const newPassword = String(body.newPassword || '');
        if (newPassword.length < 6) {
          return jsonResponse(request, env, { error: 'New password must be at least 6 characters.' }, 400);
        }
        const row = await db
          .prepare(`SELECT password_hash FROM customers WHERE id = ?`)
          .bind(customer.id)
          .first<{ password_hash: string }>();
        if (!row || !verifyPassword(currentPassword, row.password_hash)) {
          return jsonResponse(request, env, { error: 'Current password is incorrect.' }, 400);
        }
        await db
          .prepare(`UPDATE customers SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`)
          .bind(hashPassword(newPassword), customer.id)
          .run();
        return jsonResponse(request, env, { ok: true });
      }

      if (pathname === '/api/customer/addresses' && method === 'GET') {
        const rowsRes = await db
          .prepare(
            `SELECT id, label, recipient_name as recipientName, mobile, line1, line2, city, state, pincode, is_default as isDefault
             FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC`
          )
          .bind(customer.id)
          .all<Record<string, unknown>>();
        return jsonResponse(request, env, {
          addresses: (rowsRes.results || []).map((r) => ({
            ...r,
            mobileMasked: maskMobile(String(r.mobile || '')),
            mobile: undefined,
            isDefault: Number(r.isDefault) === 1,
          })),
        });
      }

      if (pathname === '/api/customer/addresses' && method === 'POST') {
        const body = await readJsonBody(request);
        const label = String(body.label || 'Home').trim().slice(0, 30);
        const recipientName = String(body.recipientName || '').trim();
        const mobile = normalizeMobile(body.mobile);
        const line1 = String(body.line1 || '').trim();
        const line2 = String(body.line2 || '').trim();
        const city = String(body.city || '').trim();
        const state = String(body.state || '').trim();
        const pincode = String(body.pincode || '').trim();
        const isDefault = Boolean(body.isDefault);

        if (!recipientName || !isValidMobile(mobile) || !line1 || !city || !state || !/^\d{6}$/.test(pincode)) {
          return jsonResponse(
            request,
            env,
            {
              error:
                'Please provide valid recipient name, mobile, street address, city, state, and 6-digit PIN code.',
            },
            400
          );
        }
        if (isDefault) {
          await db.prepare(`UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?`).bind(customer.id).run();
        }
        const res = await db
          .prepare(
            `INSERT INTO customer_addresses (customer_id, label, recipient_name, mobile, line1, line2, city, state, pincode, is_default)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(customer.id, label, recipientName, mobile, line1, line2, city, state, pincode, isDefault ? 1 : 0)
          .run();
        return jsonResponse(request, env, { id: Number(res.meta?.last_row_id || 0) }, 201);
      }

      const addrDelMatch = pathname.match(/^\/api\/customer\/addresses\/(\d+)$/);
      if (addrDelMatch && method === 'DELETE') {
        const id = Number(addrDelMatch[1]);
        await db.prepare(`DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?`).bind(id, customer.id).run();
        return jsonResponse(request, env, { ok: true });
      }

      if (pathname === '/api/customer/wishlist' && method === 'GET') {
        const rowsRes = await db
          .prepare(
            `SELECT p.*, c.name as category_name, c.slug as category_slug
             FROM wishlists w
             JOIN products p ON p.id = w.product_id
             JOIN categories c ON c.id = p.category_id
             WHERE w.customer_id = ? AND p.status = 'active' AND c.is_active = 1
             ORDER BY w.created_at DESC`
          )
          .bind(customer.id)
          .all<Record<string, unknown>>();
        const items = [];
        for (const row of rowsRes.results || []) {
          items.push(await mapProductRowWithImages(db, row));
        }
        return jsonResponse(request, env, { items });
      }

      if (pathname === '/api/customer/wishlist/toggle' && method === 'POST') {
        const body = await readJsonBody(request);
        const productId = Number(body.productId);
        const exists = await db
          .prepare(`SELECT 1 FROM wishlists WHERE customer_id = ? AND product_id = ?`)
          .bind(customer.id, productId)
          .first();
        if (exists) {
          await db
            .prepare(`DELETE FROM wishlists WHERE customer_id = ? AND product_id = ?`)
            .bind(customer.id, productId)
            .run();
          return jsonResponse(request, env, { wishlisted: false });
        }
        await db
          .prepare(`INSERT OR IGNORE INTO wishlists (customer_id, product_id) VALUES (?, ?)`)
          .bind(customer.id, productId)
          .run();
        return jsonResponse(request, env, { wishlisted: true });
      }

      if (pathname === '/api/customer/orders' && method === 'GET') {
        const ordersRes = await db
          .prepare(
            `SELECT id, order_number as orderNumber, status, payment_method as paymentMethod,
                    payment_status as paymentStatus, subtotal, discount_amount as discountAmount,
                    shipping_charge as shippingCharge, total_amount as totalAmount, coupon_code as couponCode,
                    shipping_address_json as shippingAddressJson, delivery_partner as deliveryPartner,
                    tracking_code as trackingCode, created_at as createdAt, updated_at as updatedAt
             FROM orders WHERE customer_id = ? ORDER BY id DESC`
          )
          .bind(customer.id)
          .all<Record<string, unknown>>();

        const enriched = [];
        for (const o of ordersRes.results || []) {
          let addr: Record<string, unknown> = {};
          try {
            addr = JSON.parse(String(o.shippingAddressJson || '{}'));
            if (addr.mobile) {
              addr.mobileMasked = maskMobile(String(addr.mobile));
              delete addr.mobile;
            }
          } catch {
            addr = {};
          }
          const itemsRes = await db
            .prepare(
              `SELECT product_id as productId, product_name as productName, sku, image_url as imageUrl,
                      unit_price as unitPrice, quantity, custom_text as customText, custom_image_url as customImageUrl
               FROM order_items WHERE order_id = ?`
            )
            .bind(o.id)
            .all();
          enriched.push({
            ...o,
            shippingAddressJson: undefined,
            shippingAddress: addr,
            items: itemsRes.results || [],
          });
        }
        return jsonResponse(request, env, { orders: enriched });
      }

      if (pathname === '/api/customer/payments' && method === 'GET') {
        const rowsRes = await db
          .prepare(
            `SELECT pr.id, o.order_number as orderNumber, pr.gateway, pr.gateway_order_id as gatewayOrderId,
                    pr.gateway_payment_id as gatewayPaymentId, pr.amount, pr.currency, pr.status,
                    pr.verified_signature as verifiedSignature, pr.created_at as createdAt
             FROM payment_records pr
             JOIN orders o ON o.id = pr.order_id
             WHERE pr.customer_id = ?
             ORDER BY pr.id DESC`
          )
          .bind(customer.id)
          .all();
        return jsonResponse(request, env, { payments: rowsRes.results || [] });
      }

      if (pathname === '/api/orders/checkout' && method === 'POST') {
        const body = await readJsonBody(request);
        const itemsInput = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
        const addressId = Number(body.addressId || 0);
        const couponCode = String(body.couponCode || '').trim().toUpperCase();
        const paymentMethod = String(body.paymentMethod || 'cod').toLowerCase();
        const idempotencyKey = String(body.idempotencyKey || '').trim() || generateToken(16);

        if (!['cod', 'razorpay', 'phonepe'].includes(paymentMethod)) {
          return jsonResponse(request, env, { error: 'Invalid payment method selected.' }, 400);
        }
        if (itemsInput.length === 0) {
          return jsonResponse(request, env, { error: 'Your cart is empty.' }, 400);
        }

        const existingIdem = await db
          .prepare(
            `SELECT order_number as orderNumber, status, payment_status as paymentStatus, total_amount as totalAmount
             FROM orders WHERE idempotency_key = ? AND customer_id = ?`
          )
          .bind(idempotencyKey, customer.id)
          .first();
        if (existingIdem) {
          return jsonResponse(request, env, { duplicatePrevented: true, order: existingIdem });
        }

        const integrations = getIntegrationStatus(env);
        if (paymentMethod === 'razorpay' && !integrations.razorpayConfigured) {
          return jsonResponse(
            request,
            env,
            { error: 'Razorpay is not configured on this Worker yet. Choose Cash on Delivery or add Razorpay secrets.' },
            503
          );
        }
        if (paymentMethod === 'phonepe' && !integrations.phonepeConfigured) {
          return jsonResponse(
            request,
            env,
            { error: 'PhonePe is not configured on this Worker yet. Choose Cash on Delivery or add PhonePe secrets.' },
            503
          );
        }

        let shippingAddress: Record<string, string> | null = null;
        if (addressId > 0) {
          const addrRow = await db
            .prepare(`SELECT * FROM customer_addresses WHERE id = ? AND customer_id = ?`)
            .bind(addressId, customer.id)
            .first<Record<string, unknown>>();
          if (addrRow) {
            shippingAddress = {
              label: String(addrRow.label),
              recipientName: String(addrRow.recipient_name),
              mobile: String(addrRow.mobile),
              line1: String(addrRow.line1),
              line2: String(addrRow.line2 || ''),
              city: String(addrRow.city),
              state: String(addrRow.state),
              pincode: String(addrRow.pincode),
            };
          }
        } else if (body.address && typeof body.address === 'object') {
          const a = body.address as Record<string, unknown>;
          const mobile = normalizeMobile(a.mobile);
          if (
            a.recipientName &&
            isValidMobile(mobile) &&
            a.line1 &&
            a.city &&
            a.state &&
            /^\d{6}$/.test(String(a.pincode || ''))
          ) {
            shippingAddress = {
              label: String(a.label || 'Delivery'),
              recipientName: String(a.recipientName).trim(),
              mobile,
              line1: String(a.line1).trim(),
              line2: String(a.line2 || '').trim(),
              city: String(a.city).trim(),
              state: String(a.state).trim(),
              pincode: String(a.pincode).trim(),
            };
          }
        }

        if (!shippingAddress) {
          return jsonResponse(request, env, { error: 'Please select or enter a valid delivery address.' }, 400);
        }

        let subtotal = 0;
        const validatedItems: Array<{
          productId: number;
          productName: string;
          sku: string;
          imageUrl: string;
          unitPrice: number;
          quantity: number;
          customText: string;
          customImageUrl: string;
        }> = [];

        for (const item of itemsInput) {
          const productId = Number(item.productId);
          const quantity = Math.max(1, Math.min(50, Math.floor(Number(item.quantity || 1))));
          const prod = await db
            .prepare(`SELECT id, sku, name, selling_price, stock_qty, status FROM products WHERE id = ? AND status = 'active'`)
            .bind(productId)
            .first<{
              id: number;
              sku: string;
              name: string;
              selling_price: number;
              stock_qty: number;
              status: string;
            }>();
          if (!prod) {
            return jsonResponse(request, env, { error: 'One of the selected products is no longer available.' }, 400);
          }
          if (prod.stock_qty < quantity) {
            return jsonResponse(
              request,
              env,
              { error: `Only ${prod.stock_qty} unit(s) available for ${prod.name}.` },
              400
            );
          }
          const mainImg = await db
            .prepare(`SELECT image_url FROM product_images WHERE product_id = ? ORDER BY is_main DESC, sort_order ASC LIMIT 1`)
            .bind(prod.id)
            .first<{ image_url: string }>();

          subtotal += prod.selling_price * quantity;
          validatedItems.push({
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            imageUrl: mainImg?.image_url || '',
            unitPrice: prod.selling_price,
            quantity,
            customText: String(item.customText || '').trim().slice(0, 200),
            customImageUrl: sanitizeImageUrl(String(item.customImageUrl || '')),
          });
        }

        let discountAmount = 0;
        let appliedCoupon = '';
        if (couponCode) {
          const coupon = await db
            .prepare(`SELECT * FROM coupons WHERE code = ? AND is_active = 1`)
            .bind(couponCode)
            .first<{
              code: string;
              discount_type: string;
              discount_value: number;
              min_order_amount: number;
              max_discount: number;
              usage_limit: number;
              used_count: number;
            }>();
          if (coupon && coupon.used_count < coupon.usage_limit && subtotal >= coupon.min_order_amount) {
            discountAmount =
              coupon.discount_type === 'percent'
                ? Math.round((subtotal * coupon.discount_value) / 100)
                : coupon.discount_value;
            if (coupon.max_discount > 0) discountAmount = Math.min(discountAmount, coupon.max_discount);
            discountAmount = Math.min(discountAmount, subtotal);
            appliedCoupon = coupon.code;
          }
        }

        const shipChargeRow = await db
          .prepare(`SELECT value FROM store_settings WHERE key = 'shipping_charge'`)
          .first<{ value: string }>();
        const freeShipRow = await db
          .prepare(`SELECT value FROM store_settings WHERE key = 'free_shipping_threshold'`)
          .first<{ value: string }>();
        const shipChargeVal = Number(shipChargeRow?.value ?? 79);
        const freeShipVal = Number(freeShipRow?.value ?? 999);
        const shippingCharge = subtotal - discountAmount >= freeShipVal ? 0 : shipChargeVal;
        const totalAmount = Math.max(0, subtotal - discountAmount + shippingCharge);
        const orderNumber = `KP-${new Date().getFullYear()}-${String(crypto.randomInt(100000, 999999))}`;
        const paymentStatus = paymentMethod === 'cod' ? 'cod_pending' : 'pending';

        const orderInsert = await db
          .prepare(
            `INSERT INTO orders (
               order_number, customer_id, status, payment_method, payment_status,
               subtotal, discount_amount, shipping_charge, total_amount,
               coupon_code, shipping_address_json, idempotency_key
             ) VALUES (?, ?, 'placed', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            orderNumber,
            customer.id,
            paymentMethod,
            paymentStatus,
            subtotal,
            discountAmount,
            shippingCharge,
            totalAmount,
            appliedCoupon,
            JSON.stringify(shippingAddress),
            idempotencyKey
          )
          .run();

        const orderId = Number(orderInsert.meta?.last_row_id || 0);
        for (const vi of validatedItems) {
          await db
            .prepare(
              `INSERT INTO order_items (order_id, product_id, product_name, sku, image_url, unit_price, quantity, custom_text, custom_image_url)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              orderId,
              vi.productId,
              vi.productName,
              vi.sku,
              vi.imageUrl,
              vi.unitPrice,
              vi.quantity,
              vi.customText,
              vi.customImageUrl
            )
            .run();
          await db
            .prepare(`UPDATE products SET stock_qty = MAX(0, stock_qty - ?), updated_at = datetime('now') WHERE id = ?`)
            .bind(vi.quantity, vi.productId)
            .run();
        }
        if (appliedCoupon) {
          await db
            .prepare(`UPDATE coupons SET used_count = used_count + 1 WHERE code = ?`)
            .bind(appliedCoupon)
            .run();
        }

        await writeAuditLog(db, {
          actorType: 'customer',
          actorId: String(customer.id),
          action: 'order_placed',
          targetType: 'order',
          targetId: orderNumber,
          details: { paymentMethod, totalAmount, itemCount: validatedItems.length },
          ipAddress: ip,
        });

        return jsonResponse(
          request,
          env,
          {
            order: {
              id: orderId,
              orderNumber,
              status: 'placed',
              paymentMethod,
              paymentStatus,
              subtotal,
              discountAmount,
              shippingCharge,
              totalAmount,
            },
          },
          201
        );
      }

      return jsonResponse(request, env, { error: `API endpoint not found: ${method} ${pathname}` }, 404);
    }

    // ================== ADMIN AUTH (D1) ==================
    if (pathname === '/api/admin/auth/status' && method === 'GET') {
      const admin = await getAdminFromRequest(request, db);
      const envPasswordSet = Boolean(env.ADMIN_PASSWORD?.trim());
      const dbCred = await db
        .prepare(`SELECT admin_id FROM admin_credentials WHERE admin_id = ?`)
        .bind(ADMIN_ID)
        .first();
      return jsonResponse(request, env, {
        authenticated: Boolean(admin),
        adminId: admin ? admin.adminId : undefined,
        csrfToken: admin ? admin.csrfToken : undefined,
        envSecretConfigured: envPasswordSet,
        needsFirstRunSetup: !envPasswordSet && !dbCred,
      });
    }

    if (pathname === '/api/admin/auth/claim' && method === 'POST') {
      const body = await readJsonBody(request);
      const adminId = String(body.adminId || '').trim();
      const password = String(body.password || '');

      if (adminId !== ADMIN_ID) {
        return jsonResponse(request, env, { error: 'Invalid Admin ID.' }, 403);
      }
      if (env.ADMIN_PASSWORD?.trim()) {
        return jsonResponse(request, env, { error: 'Admin password is already configured via server secrets.' }, 409);
      }
      const existing = await db
        .prepare(`SELECT admin_id FROM admin_credentials WHERE admin_id = ?`)
        .bind(ADMIN_ID)
        .first();
      if (existing) {
        return jsonResponse(request, env, { error: 'Admin password has already been claimed.' }, 409);
      }
      if (password.length < 8) {
        return jsonResponse(request, env, { error: 'Admin password must be at least 8 characters.' }, 400);
      }

      await db
        .prepare(`INSERT INTO admin_credentials (admin_id, password_hash) VALUES (?, ?)`)
        .bind(ADMIN_ID, hashPassword(password))
        .run();

      const rawToken = generateToken(32);
      const csrfToken = generateToken(24);
      await db
        .prepare(
          `INSERT INTO admin_sessions (token_hash, admin_id, csrf_token, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(sha256(rawToken), ADMIN_ID, csrfToken, Date.now() + SESSION_TTL_MS, Date.now())
        .run();

      await writeAuditLog(db, {
        actorType: 'admin',
        actorId: ADMIN_ID,
        action: 'admin_password_claimed',
        targetType: 'admin',
        targetId: ADMIN_ID,
        ipAddress: ip,
      });

      return jsonResponse(
        request,
        env,
        { authenticated: true, adminId: ADMIN_ID, csrfToken },
        200,
        { 'Set-Cookie': buildCookieHeader(request, ADMIN_COOKIE, rawToken, SESSION_TTL_MS) }
      );
    }

    if (pathname === '/api/admin/auth/login' && method === 'POST') {
      const body = await readJsonBody(request);
      const adminId = String(body.adminId || '').trim();
      const password = String(body.password || '');

      if (adminId !== ADMIN_ID) {
        return jsonResponse(request, env, { error: 'Invalid Admin ID or password.' }, 401);
      }

      const envPass = env.ADMIN_PASSWORD?.trim();
      let valid = false;
      if (envPass) {
        valid = timingSafeStringEqual(password, envPass);
      } else {
        const row = await db
          .prepare(`SELECT password_hash FROM admin_credentials WHERE admin_id = ?`)
          .bind(ADMIN_ID)
          .first<{ password_hash: string }>();
        if (row) {
          valid = verifyPassword(password, row.password_hash);
        }
      }

      if (!valid) {
        await writeAuditLog(db, {
          actorType: 'system',
          actorId: adminId || 'unknown',
          action: 'admin_login_failed',
          targetType: 'admin',
          targetId: ADMIN_ID,
          ipAddress: ip,
        });
        return jsonResponse(request, env, { error: 'Invalid Admin ID or password.' }, 401);
      }

      const rawToken = generateToken(32);
      const csrfToken = generateToken(24);
      await db
        .prepare(
          `INSERT INTO admin_sessions (token_hash, admin_id, csrf_token, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(sha256(rawToken), ADMIN_ID, csrfToken, Date.now() + SESSION_TTL_MS, Date.now())
        .run();

      await writeAuditLog(db, {
        actorType: 'admin',
        actorId: ADMIN_ID,
        action: 'admin_login_success',
        targetType: 'admin',
        targetId: ADMIN_ID,
        ipAddress: ip,
      });

      return jsonResponse(
        request,
        env,
        { authenticated: true, adminId: ADMIN_ID, csrfToken },
        200,
        { 'Set-Cookie': buildCookieHeader(request, ADMIN_COOKIE, rawToken, SESSION_TTL_MS) }
      );
    }

    if (pathname === '/api/admin/auth/logout' && method === 'POST') {
      const cookies = parseCookies(request.headers.get('cookie'));
      const rawToken = cookies[ADMIN_COOKIE];
      if (rawToken) {
        await db.prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).bind(sha256(rawToken)).run();
      }
      return jsonResponse(
        request,
        env,
        { ok: true },
        200,
        { 'Set-Cookie': buildCookieHeader(request, ADMIN_COOKIE, '', 0) }
      );
    }

    // ================== PROTECTED ADMIN API (D1) ==================
    if (pathname.startsWith('/api/admin/')) {
      const admin = await getAdminFromRequest(request, db);
      if (!admin) {
        return jsonResponse(request, env, { error: 'Admin authentication required.' }, 401);
      }
      if (!validateMutationCsrf(request, admin.csrfToken)) {
        return jsonResponse(request, env, { error: 'Invalid admin CSRF token.' }, 403);
      }

      if (pathname === '/api/admin/dashboard' && method === 'GET') {
        const totalOrders = Number((await db.prepare(`SELECT COUNT(*) as c FROM orders`).first<{ c: number }>())?.c || 0);
        const pendingOrders = Number(
          (
            await db
              .prepare(
                `SELECT COUNT(*) as c FROM orders WHERE status IN ('placed','printing','quality_check','shipped','out_for_delivery')`
              )
              .first<{ c: number }>()
          )?.c || 0
        );
        const completedOrders = Number(
          (await db.prepare(`SELECT COUNT(*) as c FROM orders WHERE status = 'delivered'`).first<{ c: number }>())?.c || 0
        );
        const totalSales = Number(
          (
            await db
              .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM orders WHERE status NOT IN ('cancelled', 'refunded')`)
              .first<{ total: number }>()
          )?.total || 0
        );
        const totalCustomers = Number(
          (await db.prepare(`SELECT COUNT(*) as c FROM customers`).first<{ c: number }>())?.c || 0
        );
        const realProductsCount = Number(
          (await db.prepare(`SELECT COUNT(*) as c FROM products WHERE is_demo = 0`).first<{ c: number }>())?.c || 0
        );
        const demoProductsCount = Number(
          (await db.prepare(`SELECT COUNT(*) as c FROM products WHERE is_demo = 1`).first<{ c: number }>())?.c || 0
        );
        const deletedTotalCount = Number(
          (await db.prepare(`SELECT COUNT(*) as c FROM deleted_records`).first<{ c: number }>())?.c || 0
        );
        const categorySalesRes = await db
          .prepare(
            `SELECT c.name as categoryName, COUNT(oi.id) as itemsSold, COALESCE(SUM(oi.unit_price * oi.quantity), 0) as revenue
             FROM categories c
             LEFT JOIN products p ON p.category_id = c.id
             LEFT JOIN order_items oi ON oi.product_id = p.id
             GROUP BY c.id
             ORDER BY revenue DESC, c.sort_order ASC
             LIMIT 8`
          )
          .all();

        return jsonResponse(request, env, {
          metrics: {
            totalOrders,
            pendingOrders,
            completedOrders,
            totalSales,
            totalCustomers,
            totalProducts: realProductsCount + demoProductsCount,
            realProductsCount,
            demoProductsCount,
            deletedDemoCount: 0,
            deletedTotalCount,
            backupCount: 0,
          },
          categorySales: categorySalesRes.results || [],
          integrations: {
            ...getIntegrationStatus(env),
            r2Active: false,
            adminSecretSource: env.ADMIN_PASSWORD?.trim() ? 'env_secret' : 'db_claimed_hash',
          },
        });
      }

      // Admin Products CRUD
      if (pathname === '/api/admin/products' && method === 'GET') {
        const rowsRes = await db
          .prepare(
            `SELECT p.*, c.name as category_name, c.slug as category_slug
             FROM products p
             JOIN categories c ON c.id = p.category_id
             ORDER BY p.is_demo ASC, p.id DESC`
          )
          .all<Record<string, unknown>>();
        const products = [];
        for (const row of rowsRes.results || []) {
          products.push(await mapProductRowWithImages(db, row));
        }
        return jsonResponse(request, env, { products });
      }

      if (pathname === '/api/admin/products' && method === 'POST') {
        const body = await readJsonBody(request);
        const name = String(body.name || '').trim();
        const sku = String(body.sku || `KP-${Date.now().toString().slice(-6)}`).trim().toUpperCase();
        const description = String(body.description || '').trim();
        const categoryId = Number(body.categoryId || 0);
        const sellingPrice = Number(body.sellingPrice || 0);
        const originalPrice = Math.max(sellingPrice, Number(body.originalPrice || sellingPrice));
        const stockQty = Math.max(0, Math.floor(Number(body.stockQty ?? 0)));
        const status = body.status === 'draft' || body.status === 'hidden' ? body.status : 'active';
        const discountPercent =
          originalPrice > 0 ? Math.max(0, Math.round(((originalPrice - sellingPrice) / originalPrice) * 100)) : 0;

        if (!name || categoryId <= 0 || sellingPrice <= 0) {
          return jsonResponse(request, env, { error: 'Product name, valid category, and selling price are required.' }, 400);
        }

        const slug = `${slugify(name) || 'product'}-${sku.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const insertRes = await db
          .prepare(
            `INSERT INTO products (sku, name, slug, description, category_id, selling_price, original_price, discount_percent, stock_qty, status, is_demo, custom_text_enabled, custom_photo_enabled, dimensions, material, delivery_info)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
          )
          .bind(
            sku,
            name,
            slug,
            description,
            categoryId,
            sellingPrice,
            originalPrice,
            discountPercent,
            stockQty,
            status,
            body.customTextEnabled === false ? 0 : 1,
            body.customPhotoEnabled === false ? 0 : 1,
            String(body.dimensions || ''),
            String(body.material || ''),
            String(body.deliveryInfo || 'Dispatched in 24-48 hours after proof check')
          )
          .run();

        const productId = Number(insertRes.meta?.last_row_id || 0);
        const images = Array.isArray(body.images) ? (body.images as Array<Record<string, unknown>>) : [];
        let sortIdx = 0;
        for (const img of images) {
          const cleanUrl = sanitizeImageUrl(String(img?.imageUrl || img?.url || ''));
          if (!cleanUrl) continue;
          await db
            .prepare(
              `INSERT INTO product_images (product_id, image_url, sort_order, is_main, caption, storage_provider)
               VALUES (?, ?, ?, ?, ?, ?)`
            )
            .bind(
              productId,
              cleanUrl,
              sortIdx,
              img?.isMain || sortIdx === 0 ? 1 : 0,
              String(img?.caption || ''),
              'external'
            )
            .run();
          sortIdx += 1;
        }

        const created = await db
          .prepare(
            `SELECT p.*, c.name as category_name, c.slug as category_slug
             FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?`
          )
          .bind(productId)
          .first<Record<string, unknown>>();

        return jsonResponse(
          request,
          env,
          { ok: true, id: productId, product: created ? await mapProductRowWithImages(db, created) : null },
          201
        );
      }

      const prodIdMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
      if (prodIdMatch && method === 'PUT') {
        const id = Number(prodIdMatch[1]);
        const existing = await db.prepare(`SELECT * FROM products WHERE id = ?`).bind(id).first<Record<string, unknown>>();
        if (!existing) {
          return jsonResponse(request, env, { error: 'Product not found.' }, 404);
        }
        const body = await readJsonBody(request);
        const name = String(body.name ?? existing.name).trim();
        const description = String(body.description ?? existing.description).trim();
        const categoryId = Number(body.categoryId ?? existing.category_id);
        const sellingPrice = Number(body.sellingPrice ?? existing.selling_price);
        const originalPrice = Math.max(sellingPrice, Number(body.originalPrice ?? existing.original_price));
        const stockQty = Math.max(0, Math.floor(Number(body.stockQty ?? existing.stock_qty)));
        const status =
          body.status === 'active' || body.status === 'draft' || body.status === 'hidden'
            ? body.status
            : String(existing.status);
        const discountPercent =
          originalPrice > 0 ? Math.max(0, Math.round(((originalPrice - sellingPrice) / originalPrice) * 100)) : 0;

        await db
          .prepare(
            `UPDATE products
             SET name = ?, description = ?, category_id = ?, selling_price = ?, original_price = ?,
                 discount_percent = ?, stock_qty = ?, status = ?, dimensions = ?, material = ?,
                 delivery_info = ?, updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(
            name,
            description,
            categoryId,
            sellingPrice,
            originalPrice,
            discountPercent,
            stockQty,
            status,
            String(body.dimensions ?? existing.dimensions),
            String(body.material ?? existing.material),
            String(body.deliveryInfo ?? existing.delivery_info),
            id
          )
          .run();

        const updated = await db
          .prepare(
            `SELECT p.*, c.name as category_name, c.slug as category_slug
             FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?`
          )
          .bind(id)
          .first<Record<string, unknown>>();
        return jsonResponse(request, env, {
          ok: true,
          product: updated ? await mapProductRowWithImages(db, updated) : null,
        });
      }

      if (prodIdMatch && method === 'DELETE') {
        const id = Number(prodIdMatch[1]);
        const existing = await db.prepare(`SELECT id, sku, name FROM products WHERE id = ?`).bind(id).first<{
          id: number;
          sku: string;
          name: string;
        }>();
        if (!existing) {
          return jsonResponse(request, env, { error: 'Product not found.' }, 404);
        }
        await db.prepare(`DELETE FROM products WHERE id = ?`).bind(id).run();
        await db
          .prepare(
            `INSERT INTO deleted_records (entity_type, entity_key, entity_name, deleted_by)
             VALUES ('product', ?, ?, ?)
             ON CONFLICT(entity_type, entity_key) DO UPDATE SET deleted_at = datetime('now')`
          )
          .bind(existing.sku.toUpperCase(), existing.name, admin.adminId)
          .run()
          .catch(() => {});
        return jsonResponse(request, env, { ok: true, deletedId: id });
      }

      // Admin Categories CRUD
      if (pathname === '/api/admin/categories' && method === 'GET') {
        const res = await db
          .prepare(
            `SELECT c.id, c.name, c.slug, c.description, c.sort_order as sortOrder, c.is_active as isActive,
                    COUNT(p.id) as productCount
             FROM categories c
             LEFT JOIN products p ON p.category_id = c.id
             GROUP BY c.id
             ORDER BY c.sort_order ASC, c.id ASC`
          )
          .all<Record<string, unknown>>();
        return jsonResponse(request, env, {
          categories: (res.results || []).map((c) => ({ ...c, isActive: Number(c.isActive) === 1 })),
        });
      }

      if (pathname === '/api/admin/categories' && method === 'POST') {
        const body = await readJsonBody(request);
        const name = String(body.name || '').trim();
        if (!name) return jsonResponse(request, env, { error: 'Category name is required.' }, 400);
        const slug = slugify(String(body.slug || name));
        const res = await db
          .prepare(`INSERT INTO categories (name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1)`)
          .bind(name, slug, String(body.description || '').trim(), Number(body.sortOrder || 0))
          .run();
        return jsonResponse(request, env, { ok: true, id: Number(res.meta?.last_row_id || 0) }, 201);
      }

      const catIdMatch = pathname.match(/^\/api\/admin\/categories\/(\d+)$/);
      if (catIdMatch && method === 'DELETE') {
        const id = Number(catIdMatch[1]);
        await db.prepare(`DELETE FROM categories WHERE id = ?`).bind(id).run();
        return jsonResponse(request, env, { ok: true });
      }

      // Admin Orders (D1)
      if (pathname === '/api/admin/orders' && method === 'GET') {
        const ordersRes = await db
          .prepare(
            `SELECT o.*, c.full_name as customerName, c.mobile as customerMobile
             FROM orders o JOIN customers c ON c.id = o.customer_id
             ORDER BY o.id DESC`
          )
          .all<Record<string, unknown>>();

        const orders = [];
        for (const o of ordersRes.results || []) {
          let addr = {};
          try {
            addr = JSON.parse(String(o.shipping_address_json || '{}'));
          } catch {
            addr = {};
          }
          const itemsRes = await db
            .prepare(
              `SELECT product_name as productName, sku, image_url as imageUrl, unit_price as unitPrice, quantity, custom_text as customText, custom_image_url as customImageUrl
               FROM order_items WHERE order_id = ?`
            )
            .bind(o.id)
            .all();
          orders.push({
            id: o.id,
            orderNumber: o.order_number,
            customerName: o.customerName,
            customerMobileMasked: maskMobile(String(o.customerMobile || '')),
            status: o.status,
            paymentMethod: o.payment_method,
            paymentStatus: o.payment_status,
            totalAmount: o.total_amount,
            subtotal: o.subtotal,
            discountAmount: o.discount_amount,
            shippingCharge: o.shipping_charge,
            couponCode: o.coupon_code,
            deliveryPartner: o.delivery_partner,
            trackingCode: o.tracking_code,
            shippingAddress: addr,
            createdAt: o.created_at,
            items: itemsRes.results || [],
          });
        }
        return jsonResponse(request, env, { orders });
      }

      const orderIdMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
      if (orderIdMatch && method === 'PATCH') {
        const id = Number(orderIdMatch[1]);
        const existing = await db.prepare(`SELECT * FROM orders WHERE id = ?`).bind(id).first<Record<string, unknown>>();
        if (!existing) return jsonResponse(request, env, { error: 'Order not found.' }, 404);
        const body = await readJsonBody(request);
        const allowedStatuses = ['placed', 'printing', 'quality_check', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
        const allowedPay = ['pending', 'cod_pending', 'paid', 'failed', 'refunded'];
        const status = allowedStatuses.includes(String(body.status)) ? String(body.status) : String(existing.status);
        const paymentStatus = allowedPay.includes(String(body.paymentStatus))
          ? String(body.paymentStatus)
          : String(existing.payment_status);
        const deliveryPartner = String(body.deliveryPartner ?? existing.delivery_partner).trim();
        const trackingCode = String(body.trackingCode ?? existing.tracking_code).trim();

        await db
          .prepare(
            `UPDATE orders SET status = ?, payment_status = ?, delivery_partner = ?, tracking_code = ?, updated_at = datetime('now') WHERE id = ?`
          )
          .bind(status, paymentStatus, deliveryPartner, trackingCode, id)
          .run();

        await writeAuditLog(db, {
          actorType: 'admin',
          actorId: admin.adminId,
          action: 'order_updated',
          targetType: 'order',
          targetId: String(existing.order_number),
          details: { status, paymentStatus, deliveryPartner, trackingCode },
          ipAddress: ip,
        });
        return jsonResponse(request, env, { ok: true });
      }

      // Admin Customers (D1)
      if (pathname === '/api/admin/customers' && method === 'GET') {
        const rowsRes = await db
          .prepare(
            `SELECT c.id, c.full_name as fullName, c.mobile, c.otp_verified as otpVerified, c.is_blocked as isBlocked, c.created_at as createdAt,
                    COUNT(o.id) as orderCount, COALESCE(SUM(o.total_amount), 0) as totalSpent
             FROM customers c
             LEFT JOIN orders o ON o.customer_id = c.id AND o.status != 'cancelled'
             GROUP BY c.id
             ORDER BY c.id DESC`
          )
          .all<Record<string, unknown>>();
        return jsonResponse(request, env, {
          customers: (rowsRes.results || []).map((r) => ({
            id: r.id,
            fullName: r.fullName,
            mobileMasked: maskMobile(String(r.mobile || '')),
            otpVerified: Number(r.otpVerified) === 1,
            isBlocked: Number(r.isBlocked) === 1,
            orderCount: Number(r.orderCount || 0),
            totalSpent: Number(r.totalSpent || 0),
            createdAt: r.createdAt,
          })),
        });
      }

      const custIdMatch = pathname.match(/^\/api\/admin\/customers\/(\d+)$/);
      if (custIdMatch && method === 'PATCH') {
        const id = Number(custIdMatch[1]);
        const body = await readJsonBody(request);
        const isBlocked = body.isBlocked ? 1 : 0;
        await db.prepare(`UPDATE customers SET is_blocked = ?, updated_at = datetime('now') WHERE id = ?`).bind(isBlocked, id).run();
        return jsonResponse(request, env, { ok: true });
      }

      // Admin Coupons, Banners, Settings, Brand, Payments & Audit Logs (D1)
      if (pathname === '/api/admin/coupons' && method === 'GET') {
        const res = await db.prepare(`SELECT * FROM coupons ORDER BY id DESC`).all();
        return jsonResponse(request, env, { coupons: res.results || [] });
      }
      if (pathname === '/api/admin/banners' && method === 'GET') {
        const res = await db.prepare(`SELECT * FROM banners ORDER BY sort_order ASC, id ASC`).all();
        return jsonResponse(request, env, { banners: res.results || [] });
      }
      if (pathname === '/api/admin/settings' && method === 'GET') {
        const res = await db.prepare(`SELECT key, value FROM store_settings`).all<{ key: string; value: string }>();
        const settings: Record<string, string> = {};
        for (const r of res.results || []) {
          if (!INTERNAL_SETTING_KEYS.has(r.key)) settings[r.key] = r.value;
        }
        return jsonResponse(request, env, { settings });
      }
      if (pathname === '/api/admin/settings' && method === 'PUT') {
        const body = await readJsonBody(request);
        for (const [k, v] of Object.entries(body)) {
          if (INTERNAL_SETTING_KEYS.has(k)) continue;
          await db
            .prepare(
              `INSERT INTO store_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
               ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
            )
            .bind(k, String(v ?? ''))
            .run();
        }
        return jsonResponse(request, env, { ok: true });
      }
      if (pathname === '/api/admin/brand' && method === 'GET') {
        return jsonResponse(request, env, { brand: await getBrandSettings(db) });
      }
      if (pathname === '/api/admin/brand' && method === 'PUT') {
        const body = await readJsonBody(request);
        const existing = await getBrandSettings(db);
        const alignRaw = String(body.logoAlignment ?? existing.logoAlignment);
        const logoAlignment = alignRaw === 'center' || alignRaw === 'right' ? alignRaw : 'left';
        await db
          .prepare(
            `INSERT INTO brand_settings (
               id, brand_name, brand_tagline, show_logo, show_wordmark,
               logo_width, logo_height, mobile_logo_width, mobile_logo_height,
               logo_alignment, version, updated_at
             ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET
               brand_name = excluded.brand_name,
               brand_tagline = excluded.brand_tagline,
               show_logo = excluded.show_logo,
               show_wordmark = excluded.show_wordmark,
               logo_width = excluded.logo_width,
               logo_height = excluded.logo_height,
               mobile_logo_width = excluded.mobile_logo_width,
               mobile_logo_height = excluded.mobile_logo_height,
               logo_alignment = excluded.logo_alignment,
               version = brand_settings.version + 1,
               updated_at = datetime('now')`
          )
          .bind(
            String(body.brandName ?? existing.brandName).trim() || 'Klassy Print',
            String(body.brandTagline ?? existing.brandTagline).trim(),
            body.showLogo === false ? 0 : 1,
            body.showWordmark === false ? 0 : 1,
            Math.min(360, Math.max(24, Number(body.logoWidth ?? existing.logoWidth))),
            Math.min(120, Math.max(20, Number(body.logoHeight ?? existing.logoHeight))),
            Math.min(260, Math.max(24, Number(body.mobileLogoWidth ?? existing.mobileLogoWidth))),
            Math.min(96, Math.max(20, Number(body.mobileLogoHeight ?? existing.mobileLogoHeight))),
            logoAlignment,
            existing.version + 1
          )
          .run();
        return jsonResponse(request, env, { ok: true, brand: await getBrandSettings(db) });
      }
      if (pathname === '/api/admin/coupons' && method === 'POST') {
        const body = await readJsonBody(request);
        const code = String(body.code || '').trim().toUpperCase();
        const discountValue = Number(body.discountValue || 0);
        if (!code || discountValue <= 0) {
          return jsonResponse(request, env, { error: 'Coupon code and discount value are required.' }, 400);
        }
        const res = await db
          .prepare(
            `INSERT INTO coupons (code, description, discount_type, discount_value, min_order_amount, max_discount, usage_limit, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
          )
          .bind(
            code,
            String(body.description || '').trim(),
            body.discountType === 'flat' ? 'flat' : 'percent',
            discountValue,
            Math.max(0, Number(body.minOrderAmount || 0)),
            Math.max(0, Number(body.maxDiscount || 0)),
            Math.max(1, Number(body.usageLimit || 1000))
          )
          .run();
        return jsonResponse(request, env, { ok: true, id: Number(res.meta?.last_row_id || 0) }, 201);
      }
      const couponDelMatch = pathname.match(/^\/api\/admin\/coupons\/(\d+)$/);
      if (couponDelMatch && method === 'DELETE') {
        await db.prepare(`DELETE FROM coupons WHERE id = ?`).bind(Number(couponDelMatch[1])).run();
        return jsonResponse(request, env, { ok: true });
      }
      if (pathname === '/api/admin/banners' && method === 'POST') {
        const body = await readJsonBody(request);
        const title = String(body.title || '').trim();
        const imageUrl = sanitizeImageUrl(String(body.imageUrl || ''));
        if (!title || !imageUrl) {
          return jsonResponse(request, env, { error: 'Banner title and valid image URL are required.' }, 400);
        }
        const res = await db
          .prepare(
            `INSERT INTO banners (title, subtitle, cta_text, target_category, image_url, is_active, sort_order)
             VALUES (?, ?, ?, ?, ?, 1, ?)`
          )
          .bind(
            title,
            String(body.subtitle || '').trim(),
            String(body.ctaText || 'Shop Now').trim(),
            String(body.targetCategory || '').trim(),
            imageUrl,
            Number(body.sortOrder || 0)
          )
          .run();
        return jsonResponse(request, env, { ok: true, id: Number(res.meta?.last_row_id || 0) }, 201);
      }
      const bannerIdMatch = pathname.match(/^\/api\/admin\/banners\/(\d+)$/);
      if (bannerIdMatch && method === 'DELETE') {
        await db.prepare(`DELETE FROM banners WHERE id = ?`).bind(Number(bannerIdMatch[1])).run();
        return jsonResponse(request, env, { ok: true });
      }
      if (pathname === '/api/admin/payments' && method === 'GET') {
        const res = await db
          .prepare(
            `SELECT pr.*, o.order_number as orderNumber, c.full_name as customerName
             FROM payment_records pr
             JOIN orders o ON o.id = pr.order_id
             JOIN customers c ON c.id = pr.customer_id
             ORDER BY pr.id DESC`
          )
          .all();
        return jsonResponse(request, env, { payments: res.results || [] });
      }
      if (pathname === '/api/admin/audit-logs' && method === 'GET') {
        const res = await db.prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100`).all();
        return jsonResponse(request, env, { logs: res.results || [] });
      }

      return jsonResponse(request, env, { error: `API endpoint not found: ${method} ${pathname}` }, 404);
    }

    return jsonResponse(request, env, { error: `API endpoint not found: ${method} ${pathname}` }, 404);
  } catch (err) {
    return handleD1Error(request, env, err);
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env);
      } catch (err) {
        return handleD1Error(request, env, err);
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Static assets binding (ASSETS) is not configured.', { status: 500 });
  },
};
