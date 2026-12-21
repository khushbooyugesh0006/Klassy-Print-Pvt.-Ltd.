import crypto from 'node:crypto';

/**
 * Klassy Print — Cloudflare Workers Entry Point
 *
 * Handles all /api/* requests (including POST /api/auth/login, POST /api/auth/register,
 * OPTIONS CORS preflight, and explicit JSON 405 Method Not Allowed responses)
 * and delegates all non-/api/* routes to Cloudflare Workers Static Assets (./dist).
 *
 * Uses Cloudflare D1 (env.DB) — zero Firebase dependency.
 */

const ADMIN_ID = '9296042661';
const CUSTOMER_COOKIE = 'kp_cust_session';
const ADMIN_COOKIE = 'kp_admin_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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
  '/api/auth/otp-status': ['GET', 'OPTIONS'],
  '/api/auth/otp/send': ['POST', 'OPTIONS'],
  '/api/auth/register': ['POST', 'OPTIONS'],
  '/api/auth/login': ['POST', 'OPTIONS'],
  '/api/auth/logout': ['POST', 'OPTIONS'],
  '/api/auth/forgot-password': ['POST', 'OPTIONS'],
  '/api/customer/me': ['GET', 'OPTIONS'],
  '/api/admin/auth/status': ['GET', 'OPTIONS'],
  '/api/admin/auth/claim': ['POST', 'OPTIONS'],
  '/api/admin/auth/login': ['POST', 'OPTIONS'],
  '/api/admin/auth/logout': ['POST', 'OPTIONS'],
};

async function handleApiRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const rawPath = url.pathname;
  const pathname = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;
  const method = request.method.toUpperCase();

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

  // Health & static brand icon work even without D1 binding
  if (pathname === '/api/health' && method === 'GET') {
    return jsonResponse(request, env, {
      ok: true,
      service: 'klassy-print-api',
      runtime: 'cloudflare-workers',
      databaseBound: Boolean(env.DB),
    });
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
          { src: iconUrl, sizes: '192x192', type: iconUrl.endsWith('.svg') || iconUrl.includes('svg') ? 'image/svg+xml' : 'image/png' },
          { src: icon512, sizes: '512x512', type: icon512.endsWith('.svg') || icon512.includes('svg') ? 'image/svg+xml' : 'image/png' },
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

  if (pathname === '/api/products' && method === 'GET') {
    const search = (url.searchParams.get('search') || '').trim();
    const category = (url.searchParams.get('category') || '').trim();
    const sort = url.searchParams.get('sort') || 'featured';
    const clauses: string[] = [`p.status = 'active'`];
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
        `SELECT p.id, p.sku, p.name, p.slug, p.description, p.category_id as categoryId,
                c.name as categoryName, c.slug as categorySlug,
                p.selling_price as sellingPrice, p.original_price as originalPrice,
                p.discount_percent as discountPercent, p.stock_qty as stockQty,
                p.status, p.rating, p.review_count as reviewCount,
                p.custom_text_enabled as customTextEnabled, p.custom_photo_enabled as customPhotoEnabled,
                p.dimensions, p.material, p.delivery_info as deliveryInfo
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY ${orderBy}`
      )
      .bind(...params)
      .all<Record<string, unknown>>();

    const products = [];
    for (const row of rowsRes.results || []) {
      const imgsRes = await db
        .prepare(
          `SELECT id, image_url as imageUrl, is_main as isMain, caption
           FROM product_images WHERE product_id = ? ORDER BY is_main DESC, sort_order ASC, id ASC`
        )
        .bind(row.id)
        .all();
      const images = imgsRes.results || [];
      products.push({
        ...row,
        customTextEnabled: Number(row.customTextEnabled) === 1,
        customPhotoEnabled: Number(row.customPhotoEnabled) === 1,
        mainImage: (images[0] as { imageUrl?: string } | undefined)?.imageUrl || '',
        images,
      });
    }
    return jsonResponse(request, env, { products });
  }

  // ================== CUSTOMER AUTH & OTP ==================
  if (pathname === '/api/auth/otp/send' && method === 'POST') {
    const body = await readJsonBody(request);
    const mobile = normalizeMobile(body.mobile);
    const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'sms';
    const ip = getClientIp(request);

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
    const ip = getClientIp(request);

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
        return jsonResponse(request, env, { error: 'OTP has expired or was not requested. Please request a new OTP.' }, 400);
      }
      if (challenge.attempts >= 5) {
        return jsonResponse(request, env, { error: 'Maximum OTP verification attempts exceeded. Request a new OTP.' }, 429);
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

    await db
      .prepare(
        `INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, details_json, ip_address)
         VALUES ('customer', ?, 'customer_registered', 'customer', ?, ?, ?)`
      )
      .bind(String(customerId), String(customerId), JSON.stringify({ otpVerified: otpVerified === 1 }), ip)
      .run()
      .catch(() => {});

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

  if (pathname === '/api/customer/me' && method === 'GET') {
    const customer = await getCustomerFromRequest(request, db);
    if (!customer) {
      return jsonResponse(request, env, { error: 'Please sign in to access your account.' }, 401);
    }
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
        orderCount: Number(orderRow?.c || 0),
        wishlistCount: Number(wishlistRow?.c || 0),
        addressCount: Number(addrRow?.c || 0),
      },
    });
  }

  // ================== ADMIN AUTH ==================
  if (pathname === '/api/admin/auth/status' && method === 'GET') {
    const admin = await getAdminFromRequest(request, db);
    const envPasswordSet = Boolean(env.ADMIN_PASSWORD?.trim());
    const dbCred = await db.prepare(`SELECT admin_id FROM admin_credentials WHERE admin_id = ?`).bind(ADMIN_ID).first();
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
    const existing = await db.prepare(`SELECT admin_id FROM admin_credentials WHERE admin_id = ?`).bind(ADMIN_ID).first();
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

  return jsonResponse(
    request,
    env,
    { error: `API endpoint not found: ${method} ${pathname}` },
    404
  );
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal server error.';
        return jsonResponse(request, env, { error: message }, 500);
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Static assets binding (ASSETS) is not configured.', { status: 500 });
  },
};
