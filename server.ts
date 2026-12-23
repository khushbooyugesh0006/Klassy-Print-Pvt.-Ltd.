import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  createDatabaseBackup,
  db,
  ensureDailyAutoBackup,
  getBannerTombstoneKey,
  initSchema,
  INTERNAL_SETTING_KEYS,
  listDatabaseBackups,
  recordDeletedTombstone,
  resolveSafeBackupPath,
  restoreDatabaseFromBackup,
  runInTransaction,
  seedDatabase,
  UPLOADS_DIR,
  writeAuditLog,
} from './server/db.ts';
import { isR2Configured, renderDemoProductAngleSvg, storeUploadedImage } from './server/demoMedia.ts';
import {
  createRazorpayOrder,
  dispatchOtpMessage,
  getIntegrationStatus,
  initiatePhonePePayment,
  verifyPhonePeWebhook,
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from './server/integrations.ts';
import {
  buildEnvStatusPayload,
  ENV_VAR_MAP,
  NON_SECRET_ENV_KEYS,
  pushCloudflareWorkerSecret,
  SECRET_ENV_KEYS,
  testR2Connection,
  testTurnstileConnection,
  testTwilioConnection,
  validateNonSecretValue,
  type EnvVarKey,
} from './server/systemConfig.ts';
import {
  computeCampaignState,
  isBannerLiveNow,
  mapFestivalBannerRow,
  mapFestivalCampaignRow,
  normalizeEffectsConfig,
  normalizeThemeConfig,
  sanitizeBannerLink,
  sanitizeIsoDateOrNull,
} from './server/festivals.ts';
import {
  checkRateLimit,
  clearSessionCookie,
  detectBrandAssetFromBuffer,
  detectImageExtensionFromMagicBytes,
  generateToken,
  hashPassword,
  isValidMobile,
  maskMobile,
  normalizeMobile,
  resolveSafeUploadPath,
  sanitizeImageUrl,
  setSessionCookie,
  sha256,
  verifyPassword,
  getAllowedCorsOrigin,
  verifyRequestOrigin,
  verifyTurnstileToken,
} from './server/security.ts';
import {
  autoGenerateOrderDocuments,
  backfillExistingOrderDocuments,
  createCustomerInvoiceForOrder,
  createDeliveryChallanForOrder,
  createPaymentReceiptForOrder,
  getBillingSettings,
  initBillingSchema,
  mapChallanRow,
  mapInvoiceRow,
  mapReceiptRow,
  syncOrderStatusToDocuments,
} from './server/billing.ts';
import {
  BRAND_SLOT_TO_COLUMN,
  buildOrderEmailHtml,
  getBrandSettings,
  initBrandSchema,
  renderDefaultBrandIconSvg,
  withVersionQuery,
  type BrandLogoSlot,
} from './server/brand.ts';

const ADMIN_ID = '9296042661';
const CUSTOMER_COOKIE = 'kp_cust_session';
const ADMIN_COOKIE = 'kp_admin_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

initSchema();
seedDatabase();
initBillingSchema();
initBrandSchema();
backfillExistingOrderDocuments();
ensureDailyAutoBackup();

interface AuthedCustomer {
  id: number;
  fullName: string;
  mobile: string;
  mobileMasked: string;
  otpVerified: boolean;
  csrfToken: string;
}

interface AuthedAdmin {
  adminId: string;
  csrfToken: string;
}

interface RequestWithAuth extends Request {
  customer?: AuthedCustomer;
  admin?: AuthedAdmin;
  rawBody?: string;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB per image
    files: 15,
  },
});

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.ip || 'unknown';
}

function getCustomerFromReq(req: Request): AuthedCustomer | undefined {
  const rawToken = req.cookies?.[CUSTOMER_COOKIE];
  if (!rawToken || typeof rawToken !== 'string') return undefined;
  const tokenHash = sha256(rawToken);
  const row = db
    .prepare(
      `SELECT s.csrf_token, s.expires_at, c.id, c.full_name, c.mobile, c.otp_verified, c.is_blocked
       FROM customer_sessions s
       JOIN customers c ON c.id = s.customer_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        csrf_token: string;
        expires_at: number;
        id: number;
        full_name: string;
        mobile: string;
        otp_verified: number;
        is_blocked: number;
      }
    | undefined;

  if (!row || row.expires_at < Date.now() || row.is_blocked === 1) {
    if (row) {
      db.prepare(`DELETE FROM customer_sessions WHERE token_hash = ?`).run(tokenHash);
    }
    return undefined;
  }

  return {
    id: row.id,
    fullName: row.full_name,
    mobile: row.mobile,
    mobileMasked: maskMobile(row.mobile),
    otpVerified: row.otp_verified === 1,
    csrfToken: row.csrf_token,
  };
}

function getAdminFromReq(req: Request): AuthedAdmin | undefined {
  const rawToken = req.cookies?.[ADMIN_COOKIE];
  if (!rawToken || typeof rawToken !== 'string') return undefined;
  const tokenHash = sha256(rawToken);
  const row = db
    .prepare(`SELECT admin_id, csrf_token, expires_at FROM admin_sessions WHERE token_hash = ?`)
    .get(tokenHash) as { admin_id: string; csrf_token: string; expires_at: number } | undefined;

  if (!row || row.expires_at < Date.now()) {
    if (row) db.prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).run(tokenHash);
    return undefined;
  }
  return { adminId: row.admin_id, csrfToken: row.csrf_token };
}

function requireCustomer(req: RequestWithAuth, res: Response, next: NextFunction): void {
  const cust = getCustomerFromReq(req);
  if (!cust) {
    res.status(401).json({ error: 'Please sign in to your Klassy Print account to continue.' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const csrfHeader = req.headers['x-csrf-token'];
    if (typeof csrfHeader !== 'string' || csrfHeader !== cust.csrfToken) {
      res.status(403).json({ error: 'Invalid session verification token. Please refresh and try again.' });
      return;
    }
  }
  req.customer = cust;
  next();
}

function requireAdmin(req: RequestWithAuth, res: Response, next: NextFunction): void {
  const adm = getAdminFromReq(req);
  if (!adm) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const csrfHeader = req.headers['x-csrf-token'];
    if (typeof csrfHeader !== 'string' || csrfHeader !== adm.csrfToken) {
      res.status(403).json({ error: 'Invalid admin CSRF token.' });
      return;
    }
  }
  req.admin = adm;
  next();
}

function mapProductWithImages(productRow: Record<string, unknown>) {
  const images = db
    .prepare(
      `SELECT id, image_url as imageUrl, sort_order as sortOrder, is_main as isMain, caption, storage_provider as storageProvider
       FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC`
    )
    .all(productRow.id as number);

  return {
    id: productRow.id,
    sku: productRow.sku,
    name: productRow.name,
    slug: productRow.slug,
    description: productRow.description,
    categoryId: productRow.category_id,
    categoryName: productRow.category_name,
    categorySlug: productRow.category_slug,
    sellingPrice: productRow.selling_price,
    originalPrice: productRow.original_price,
    discountPercent: productRow.discount_percent,
    stockQty: productRow.stock_qty,
    status: productRow.status,
    isDemo: productRow.is_demo === 1,
    rating: productRow.rating,
    reviewCount: productRow.review_count,
    customTextEnabled: productRow.custom_text_enabled === 1,
    customPhotoEnabled: productRow.custom_photo_enabled === 1,
    dimensions: productRow.dimensions,
    material: productRow.material,
    deliveryInfo: productRow.delivery_info,
    createdAt: productRow.created_at,
    updatedAt: productRow.updated_at,
    images,
  };
}

function deleteLocalUploadIfUnreferenced(imageUrl: string): void {
  if (!imageUrl.startsWith('/uploads/')) return;
  const usedInProducts = db
    .prepare(`SELECT COUNT(*) as c FROM product_images WHERE image_url = ?`)
    .get(imageUrl) as { c: number };
  const usedInBanners = db
    .prepare(`SELECT COUNT(*) as c FROM banners WHERE image_url = ?`)
    .get(imageUrl) as { c: number };
  const usedInFestBanners = db
    .prepare(`SELECT COUNT(*) as c FROM festival_banners WHERE desktop_image_url = ? OR mobile_image_url = ?`)
    .get(imageUrl, imageUrl) as { c: number };
  if (usedInProducts.c > 0 || usedInBanners.c > 0 || usedInFestBanners.c > 0) return;

  const filename = imageUrl.slice('/uploads/'.length);
  const safePath = resolveSafeUploadPath(UPLOADS_DIR, filename);
  if (safePath && fs.existsSync(safePath)) {
    try {
      fs.unlinkSync(safePath);
    } catch {
      // ignore fs error
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    next();
  });

  app.use(cookieParser());
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as RequestWithAuth).rawBody = buf.toString('utf8');
      },
    })
  );

  // CORS, OPTIONS preflight, strict no-cache, origin check, and explicit 405 method handling on /api routes
  const AUTH_ALLOWED_METHODS: Record<string, string[]> = {
    '/auth/otp-status': ['GET', 'OPTIONS'],
    '/auth/otp/send': ['POST', 'OPTIONS'],
    '/auth/register': ['POST', 'OPTIONS'],
    '/auth/login': ['POST', 'OPTIONS'],
    '/auth/logout': ['POST', 'OPTIONS'],
    '/auth/forgot-password': ['POST', 'OPTIONS'],
    '/admin/auth/status': ['GET', 'OPTIONS'],
    '/admin/auth/claim': ['POST', 'OPTIONS'],
    '/admin/auth/login': ['POST', 'OPTIONS'],
    '/admin/auth/logout': ['POST', 'OPTIONS'],
    '/admin/system/env': ['GET', 'PUT', 'OPTIONS'],
    '/admin/system/test-connection': ['POST', 'OPTIONS'],
    '/festivals/active': ['GET', 'OPTIONS'],
    '/admin/festivals': ['GET', 'POST', 'OPTIONS'],
    '/admin/festivals/upload-banner': ['POST', 'OPTIONS'],
  };

  app.use('/api', (req, res, next) => {
    if (!req.path.startsWith('/demo-media/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }

    res.setHeader('Vary', 'Origin');
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const allowedOrigin = getAllowedCorsOrigin(req);

    if (originHeader && allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-Requested-With, X-CSRF-Token, Authorization'
      );
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method.toUpperCase() === 'OPTIONS') {
      if (originHeader && !allowedOrigin) {
        res.status(403).json({ error: 'Cross-origin preflight request blocked.' });
        return;
      }
      if (!originHeader) {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, X-Requested-With, X-CSRF-Token, Authorization'
        );
      }
      res.status(204).end();
      return;
    }

    const normalizedPath = req.path.replace(/\/+$/, '') || '/';
    const allowedMethods = AUTH_ALLOWED_METHODS[normalizedPath];
    if (allowedMethods && !allowedMethods.includes(req.method.toUpperCase())) {
      res.setHeader('Allow', allowedMethods.join(', '));
      res.status(405).json({
        error: `Method ${req.method.toUpperCase()} is not allowed on /api${normalizedPath}. Use ${allowedMethods
          .filter((m) => m !== 'OPTIONS')
          .join(' or ')}.`,
        allowedMethods,
      });
      return;
    }

    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
    next();
  });

  // Serve uploaded media safely with path confinement & strict SVG sandbox headers
  app.get('/uploads/:filename', (req, res) => {
    const safePath = resolveSafeUploadPath(UPLOADS_DIR, req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).send('Not found');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (safePath.toLowerCase().endsWith('.svg')) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(safePath);
  });

  // Dynamic crisp SVG studio views 2-7 for demo products
  app.get('/api/demo-media/:sku/:viewFile', (req, res) => {
    const sku = req.params.sku;
    const match = /^([2-7])\.svg$/.exec(req.params.viewFile);
    if (!match) {
      res.status(404).send('Not found');
      return;
    }
    const viewIndex = Number(match[1]);
    const prod = db
      .prepare(
        `SELECT p.sku, p.name, p.material, p.dimensions, p.selling_price, c.name as category_name
         FROM products p JOIN categories c ON c.id = p.category_id WHERE p.sku = ?`
      )
      .get(sku) as
      | {
          sku: string;
          name: string;
          material: string;
          dimensions: string;
          selling_price: number;
          category_name: string;
        }
      | undefined;

    if (!prod) {
      res.status(404).send('Not found');
      return;
    }

    const svg = renderDemoProductAngleSvg({
      sku: prod.sku,
      name: prod.name,
      category: prod.category_name,
      material: prod.material,
      dimensions: prod.dimensions,
      sellingPrice: prod.selling_price,
      viewIndex,
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(svg);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'klassy-print-api' });
  });

  // ================== PUBLIC STOREFRONT ROUTES ==================
  app.get('/api/storefront/bootstrap', (req, res) => {
    const categories = db
      .prepare(
        `SELECT id, name, slug, description, sort_order as sortOrder
         FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
      )
      .all();

    const banners = db
      .prepare(
        `SELECT id, title, subtitle, cta_text as ctaText, target_category as targetCategory, image_url as imageUrl
         FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
      )
      .all();

    const settingsRows = db.prepare(`SELECT key, value FROM store_settings`).all() as Array<{
      key: string;
      value: string;
    }>;
    const settingsMap: Record<string, string> = {};
    for (const r of settingsRows) {
      if (!INTERNAL_SETTING_KEYS.has(r.key)) {
        settingsMap[r.key] = r.value;
      }
    }

    const customer = getCustomerFromReq(req);
    const integrations = getIntegrationStatus();

    res.json({
      categories,
      banners,
      settings: settingsMap,
      brand: getBrandSettings(),
      customer: customer || null,
      integrations: {
        smsOtpConfigured: integrations.smsOtpConfigured,
        whatsappOtpConfigured: integrations.whatsappOtpConfigured,
        razorpayConfigured: integrations.razorpayConfigured,
        phonepeConfigured: integrations.phonepeConfigured,
        turnstileConfigured: integrations.turnstileConfigured,
        turnstileSiteKey: integrations.turnstileSiteKey,
      },
    });
  });

  // ================== PUBLIC CENTRAL BRAND, FAVICON, MANIFEST & EMAIL TEMPLATE ==================
  app.get('/api/brand', (_req, res) => {
    res.json({ brand: getBrandSettings() });
  });

  app.get('/api/brand/default-icon.svg', (req, res) => {
    const size = Math.min(512, Math.max(32, Number(req.query.size || 192)));
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(renderDefaultBrandIconSvg(size));
  });

  app.get('/api/manifest.webmanifest', (_req, res) => {
    const brand = getBrandSettings();
    const rawIcon = brand.faviconUrl || brand.squareLogoUrl || brand.mainLogoUrl || brand.darkLogoUrl;
    const iconSrc = rawIcon
      ? withVersionQuery(rawIcon, brand.version)
      : `/api/brand/default-icon.svg?v=${brand.version}`;
    const mime = iconSrc.toLowerCase().includes('.svg')
      ? 'image/svg+xml'
      : iconSrc.toLowerCase().includes('.webp')
      ? 'image/webp'
      : iconSrc.toLowerCase().includes('.jpg') || iconSrc.toLowerCase().includes('.jpeg')
      ? 'image/jpeg'
      : 'image/png';

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      name: `${brand.brandName} — ${brand.brandTagline}`,
      short_name: brand.brandName,
      start_url: '/',
      display: 'standalone',
      background_color: '#0D0E12',
      theme_color: '#0D0E12',
      icons: [
        { src: iconSrc, sizes: '192x192', type: mime, purpose: 'any maskable' },
        { src: iconSrc, sizes: '512x512', type: mime, purpose: 'any' },
      ],
    });
  });

  app.get('/api/admin/brand', requireAdmin, (_req, res) => {
    res.json({ brand: getBrandSettings() });
  });

  app.get('/api/admin/brand/email-preview', requireAdmin, (req, res) => {
    const brand = getBrandSettings();
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const supportEmail =
      (db.prepare(`SELECT value FROM store_settings WHERE key = 'support_email'`).get() as { value?: string } | undefined)
        ?.value || 'support@klassyprint.in';
    const supportPhone =
      (db.prepare(`SELECT value FROM store_settings WHERE key = 'support_phone'`).get() as { value?: string } | undefined)
        ?.value || '+91 92960 42661';
    const sampleOrder = db
      .prepare(
        `SELECT o.order_number, o.total_amount, o.payment_status, c.full_name
         FROM orders o JOIN customers c ON c.id = o.customer_id
         ORDER BY o.id DESC LIMIT 1`
      )
      .get() as { order_number: string; total_amount: number; payment_status: string; full_name: string } | undefined;

    const html = buildOrderEmailHtml({
      brand,
      baseUrl: appUrl,
      orderNumber: sampleOrder?.order_number || 'KP-ORDER-SAMPLE',
      customerName: sampleOrder?.full_name || 'Valued Customer',
      totalAmount: Number(sampleOrder?.total_amount || 0),
      paymentStatus: sampleOrder?.payment_status || 'confirmed',
      supportEmail,
      supportPhone,
    });
    res.json({ html, brand });
  });

  app.put('/api/admin/brand', requireAdmin, (req: RequestWithAuth, res) => {
    const body = req.body || {};
    const cur = getBrandSettings();
    const brandName = String(body.brandName ?? cur.brandName).trim().slice(0, 120) || 'Klassy Print';
    const brandTagline = String(body.brandTagline ?? cur.brandTagline).trim().slice(0, 180);
    const cleanUrl = (incoming: unknown, fallback: string) =>
      incoming !== undefined ? (incoming ? sanitizeImageUrl(String(incoming)) || '' : '') : fallback;

    const mainLogoUrl = cleanUrl(body.mainLogoUrl, cur.mainLogoUrl);
    const darkLogoUrl = cleanUrl(body.darkLogoUrl, cur.darkLogoUrl);
    const lightLogoUrl = cleanUrl(body.lightLogoUrl, cur.lightLogoUrl);
    const squareLogoUrl = cleanUrl(body.squareLogoUrl, cur.squareLogoUrl);
    const mobileLogoUrl = cleanUrl(body.mobileLogoUrl, cur.mobileLogoUrl);
    const faviconUrl = cleanUrl(body.faviconUrl, cur.faviconUrl);
    const invoiceLogoUrl = cleanUrl(body.invoiceLogoUrl, cur.invoiceLogoUrl);
    const adminLogoUrl = cleanUrl(body.adminLogoUrl, cur.adminLogoUrl);

    const showLogo = body.showLogo !== undefined ? (body.showLogo ? 1 : 0) : cur.showLogo ? 1 : 0;
    const showWordmark = body.showWordmark !== undefined ? (body.showWordmark ? 1 : 0) : cur.showWordmark ? 1 : 0;
    const clampNum = (v: unknown, min: number, max: number, fb: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
    };
    const logoWidth = clampNum(body.logoWidth, 24, 360, cur.logoWidth);
    const logoHeight = clampNum(body.logoHeight, 20, 120, cur.logoHeight);
    const mobileLogoWidth = clampNum(body.mobileLogoWidth, 24, 260, cur.mobileLogoWidth);
    const mobileLogoHeight = clampNum(body.mobileLogoHeight, 20, 96, cur.mobileLogoHeight);
    const logoAlignment =
      body.logoAlignment === 'center' || body.logoAlignment === 'right' || body.logoAlignment === 'left'
        ? body.logoAlignment
        : cur.logoAlignment;

    const effectiveInvoiceLogo = invoiceLogoUrl || lightLogoUrl || mainLogoUrl;

    runInTransaction(() => {
      db.prepare(
        `UPDATE brand_settings
         SET brand_name = ?, brand_tagline = ?,
             main_logo_url = ?, dark_logo_url = ?, light_logo_url = ?, square_logo_url = ?,
             mobile_logo_url = ?, favicon_url = ?, invoice_logo_url = ?, admin_logo_url = ?,
             show_logo = ?, show_wordmark = ?,
             logo_width = ?, logo_height = ?, mobile_logo_width = ?, mobile_logo_height = ?,
             logo_alignment = ?, version = version + 1, updated_at = datetime('now')
         WHERE id = 1`
      ).run(
        brandName,
        brandTagline,
        mainLogoUrl,
        darkLogoUrl,
        lightLogoUrl,
        squareLogoUrl,
        mobileLogoUrl,
        faviconUrl,
        invoiceLogoUrl,
        adminLogoUrl,
        showLogo,
        showWordmark,
        logoWidth,
        logoHeight,
        mobileLogoWidth,
        mobileLogoHeight,
        logoAlignment
      );
      // Keep Invoice & Billing settings synced automatically
      db.prepare(`UPDATE billing_settings SET logo_url = ?, shop_name = ?, updated_at = datetime('now') WHERE id = 1`).run(
        effectiveInvoiceLogo,
        brandName
      );
      db.prepare(
        `INSERT INTO store_settings (key, value, updated_at) VALUES ('store_name', ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      ).run(brandName);
    });

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'brand_settings_updated',
      targetType: 'brand_settings',
      targetId: '1',
      details: { brandName, showLogo: Boolean(showLogo), logoWidth, logoHeight, logoAlignment },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, brand: getBrandSettings() });
  });

  app.post('/api/admin/brand/upload', requireAdmin, upload.single('file'), async (req: RequestWithAuth, res) => {
    const slot = String(req.body?.slot || '').trim() as BrandLogoSlot;
    const column = BRAND_SLOT_TO_COLUMN[slot];
    if (!column) {
      res.status(400).json({ error: 'Invalid logo slot specified.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a logo file to upload.' });
      return;
    }
    const detected = detectBrandAssetFromBuffer(file.buffer, file.originalname);
    if (!detected) {
      res.status(400).json({
        error: 'Unsupported or unsafe file. Upload a valid PNG, JPG, JPEG, WEBP, or safe SVG logo (max 5MB; SVG max 2MB).',
      });
      return;
    }
    const stored = await storeUploadedImage(detected.buffer, detected.ext, 'brand-assets', UPLOADS_DIR);

    runInTransaction(() => {
      db.prepare(`UPDATE brand_settings SET ${column} = ?, version = version + 1, updated_at = datetime('now') WHERE id = 1`).run(
        stored.url
      );
      const updatedBrand = getBrandSettings();
      const effectiveInvoiceLogo = updatedBrand.invoiceLogoUrl || updatedBrand.lightLogoUrl || updatedBrand.mainLogoUrl;
      db.prepare(`UPDATE billing_settings SET logo_url = ?, updated_at = datetime('now') WHERE id = 1`).run(
        effectiveInvoiceLogo
      );
    });

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'brand_logo_uploaded',
      targetType: 'brand_settings',
      targetId: slot,
      details: { slot, ext: detected.ext, url: stored.url },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, slot, url: stored.url, brand: getBrandSettings() });
  });

  app.delete('/api/admin/brand/logo/:slot', requireAdmin, (req: RequestWithAuth, res) => {
    const slot = String(req.params.slot || '').trim() as BrandLogoSlot;
    const column = BRAND_SLOT_TO_COLUMN[slot];
    if (!column) {
      res.status(400).json({ error: 'Invalid logo slot specified.' });
      return;
    }

    runInTransaction(() => {
      db.prepare(`UPDATE brand_settings SET ${column} = '', version = version + 1, updated_at = datetime('now') WHERE id = 1`).run();
      const updatedBrand = getBrandSettings();
      const effectiveInvoiceLogo = updatedBrand.invoiceLogoUrl || updatedBrand.lightLogoUrl || updatedBrand.mainLogoUrl;
      db.prepare(`UPDATE billing_settings SET logo_url = ?, updated_at = datetime('now') WHERE id = 1`).run(
        effectiveInvoiceLogo
      );
    });

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'brand_logo_removed',
      targetType: 'brand_settings',
      targetId: slot,
      details: { slot },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, slot, brand: getBrandSettings() });
  });

  app.post('/api/admin/brand/reset', requireAdmin, (req: RequestWithAuth, res) => {
    runInTransaction(() => {
      db.prepare(
        `UPDATE brand_settings
         SET brand_name = 'Klassy Print',
             brand_tagline = 'Personalized Printing & Custom Gifts Studio',
             main_logo_url = '',
             dark_logo_url = '',
             light_logo_url = '',
             square_logo_url = '',
             mobile_logo_url = '',
             favicon_url = '',
             invoice_logo_url = '',
             admin_logo_url = '',
             show_logo = 1,
             show_wordmark = 1,
             logo_width = 150,
             logo_height = 36,
             mobile_logo_width = 120,
             mobile_logo_height = 32,
             logo_alignment = 'left',
             version = version + 1,
             updated_at = datetime('now')
         WHERE id = 1`
      ).run();
      db.prepare(`UPDATE billing_settings SET logo_url = '', updated_at = datetime('now') WHERE id = 1`).run();
    });

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'brand_settings_reset',
      targetType: 'brand_settings',
      targetId: '1',
      details: { resetToDefault: true },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, brand: getBrandSettings() });
  });

  app.get('/api/products', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const minPrice = Number(req.query.minPrice);
    const maxPrice = Number(req.query.maxPrice);
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'featured';

    const where: string[] = [`p.status = 'active'`, `c.is_active = 1`];
    const params: Array<string | number> = [];

    if (q) {
      where.push(`(p.name LIKE ? OR p.description LIKE ? OR p.sku LIKE ? OR c.name LIKE ?)`);
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    if (category && category !== 'all') {
      where.push(`(c.slug = ? OR CAST(c.id AS TEXT) = ?)`);
      params.push(category, category);
    }
    if (!Number.isNaN(minPrice) && minPrice > 0) {
      where.push(`p.selling_price >= ?`);
      params.push(minPrice);
    }
    if (!Number.isNaN(maxPrice) && maxPrice > 0) {
      where.push(`p.selling_price <= ?`);
      params.push(maxPrice);
    }

    let orderBy = `p.is_demo ASC, p.review_count DESC, p.id ASC`;
    if (sort === 'price_asc') orderBy = `p.selling_price ASC`;
    else if (sort === 'price_desc') orderBy = `p.selling_price DESC`;
    else if (sort === 'discount') orderBy = `p.discount_percent DESC`;
    else if (sort === 'newest') orderBy = `p.id DESC`;

    const rows = db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderBy}`
      )
      .all(...params) as Array<Record<string, unknown>>;

    res.json({ products: rows.map(mapProductWithImages) });
  });

  app.get('/api/products/:idOrSlug', (req, res) => {
    const idOrSlug = req.params.idOrSlug;
    const row = db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE p.status = 'active' AND c.is_active = 1 AND (CAST(p.id AS TEXT) = ? OR p.slug = ? OR p.sku = ?)`
      )
      .get(idOrSlug, idOrSlug, idOrSlug) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const relatedRows = db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE p.status = 'active' AND c.is_active = 1 AND p.id != ?
         ORDER BY CASE WHEN p.category_id = ? THEN 0 ELSE 1 END, p.review_count DESC
         LIMIT 4`
      )
      .all(row.id as number, row.category_id as number) as Array<Record<string, unknown>>;

    res.json({
      product: mapProductWithImages(row),
      related: relatedRows.map(mapProductWithImages),
    });
  });

  app.post('/api/coupons/validate', (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const subtotal = Number(req.body?.subtotal || 0);
    if (!code) {
      res.status(400).json({ error: 'Please enter a coupon code.' });
      return;
    }
    const coupon = db
      .prepare(`SELECT * FROM coupons WHERE code = ? AND is_active = 1`)
      .get(code) as
      | {
          code: string;
          description: string;
          discount_type: string;
          discount_value: number;
          min_order_amount: number;
          max_discount: number;
          usage_limit: number;
          used_count: number;
          expires_at: string | null;
        }
      | undefined;

    if (!coupon) {
      res.status(404).json({ error: 'Invalid or expired coupon code.' });
      return;
    }
    if (coupon.used_count >= coupon.usage_limit) {
      res.status(400).json({ error: 'This coupon has reached its usage limit.' });
      return;
    }
    if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'This coupon has expired.' });
      return;
    }
    if (subtotal < coupon.min_order_amount) {
      res.status(400).json({ error: `Minimum order of ₹${coupon.min_order_amount} required for ${coupon.code}.` });
      return;
    }

    let discount =
      coupon.discount_type === 'percent'
        ? Math.round((subtotal * coupon.discount_value) / 100)
        : coupon.discount_value;
    if (coupon.max_discount > 0) {
      discount = Math.min(discount, coupon.max_discount);
    }
    discount = Math.min(discount, subtotal);

    res.json({
      valid: true,
      code: coupon.code,
      description: coupon.description,
      discountAmount: discount,
    });
  });

  app.post('/api/orders/track', (req, res) => {
    const orderNumber = String(req.body?.orderNumber || '').trim().toUpperCase();
    const mobileLast4 = String(req.body?.mobileLast4 || '').replace(/\D/g, '').slice(-4);
    const authedCustomer = getCustomerFromReq(req);

    if (!orderNumber) {
      res.status(400).json({ error: 'Order number is required.' });
      return;
    }

    const order = db
      .prepare(
        `SELECT o.*, c.mobile as customer_mobile
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.order_number = ?`
      )
      .get(orderNumber) as Record<string, unknown> | undefined;

    if (!order) {
      res.status(404).json({ error: 'Order not found. Check your order number and try again.' });
      return;
    }

    const ownsOrder = authedCustomer && authedCustomer.id === order.customer_id;
    const matchesMobile =
      mobileLast4.length === 4 && String(order.customer_mobile).slice(-4) === mobileLast4;

    if (!ownsOrder && !matchesMobile) {
      res.status(403).json({
        error: 'Enter the last 4 digits of the registered mobile number or sign in to view tracking.',
      });
      return;
    }

    const items = db
      .prepare(`SELECT product_name, sku, image_url, unit_price, quantity, custom_text FROM order_items WHERE order_id = ?`)
      .all(order.id as number);

    res.json({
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
        items,
      },
    });
  });

  // ================== CUSTOMER AUTH & OTP ==================
  app.get('/api/auth/otp-status', (_req, res) => {
    const status = getIntegrationStatus();
    res.json({
      smsConfigured: status.smsOtpConfigured,
      whatsappConfigured: status.whatsappOtpConfigured,
      anyOtpConfigured: status.smsOtpConfigured || status.whatsappOtpConfigured,
    });
  });

  app.post('/api/auth/otp/send', async (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const purpose = req.body?.purpose === 'reset_password' ? 'reset_password' : 'register';
    const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'sms';
    const ip = getClientIp(req);

    if (!isValidMobile(mobile)) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }

    const turnstile = await verifyTurnstileToken(req.body?.turnstileToken, ip);
    if (!turnstile.ok) {
      res.status(400).json({ error: turnstile.error });
      return;
    }

    const rl = checkRateLimit(`otp:${ip}:${mobile}`, 3, 10 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Too many OTP requests. Please wait ${rl.retryAfterSec}s.` });
      return;
    }

    // 60-second resend timer check
    const recent = db
      .prepare(`SELECT created_at FROM otp_challenges WHERE mobile = ? ORDER BY id DESC LIMIT 1`)
      .get(mobile) as { created_at: number } | undefined;
    if (recent && Date.now() - recent.created_at < 60_000) {
      const waitSec = Math.ceil((60_000 - (Date.now() - recent.created_at)) / 1000);
      res.status(429).json({ error: `Please wait ${waitSec}s before requesting a new OTP.` });
      return;
    }

    const status = getIntegrationStatus();
    if (
      (channel === 'sms' && !status.smsOtpConfigured) ||
      (channel === 'whatsapp' && !status.whatsappOtpConfigured)
    ) {
      res.status(503).json({
        sent: false,
        providerConfigured: false,
        error:
          channel === 'whatsapp'
            ? 'WhatsApp OTP provider is not configured on the server (missing WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID).'
            : 'SMS OTP provider is not configured on the server (missing TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_PHONE_NUMBER).',
      });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 999999));
    const dispatchResult = await dispatchOtpMessage({ mobile, otp: otpCode, channel });
    if (!dispatchResult.sent) {
      res.status(502).json({ sent: false, providerConfigured: true, error: dispatchResult.error });
      return;
    }

    db.prepare(
      `INSERT INTO otp_challenges (mobile, purpose, channel, otp_hash, attempts, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).run(mobile, purpose, channel, sha256(`${mobile}:${otpCode}`), Date.now() + 5 * 60_000, Date.now());

    res.json({
      sent: true,
      providerConfigured: true,
      channel,
      expiresInSec: 300,
      resendCooldownSec: 60,
      maskedMobile: maskMobile(mobile),
    });
  });

  app.post('/api/auth/register', async (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const mobile = normalizeMobile(req.body?.mobile);
    const password = String(req.body?.password || '');
    const otpCode = String(req.body?.otpCode || '').trim();
    const ip = getClientIp(req);

    if (fullName.length < 2 || fullName.length > 80) {
      res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
      return;
    }
    if (!isValidMobile(mobile)) {
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }

    const turnstile = await verifyTurnstileToken(req.body?.turnstileToken, ip);
    if (!turnstile.ok) {
      res.status(400).json({ error: turnstile.error });
      return;
    }

    const existing = db.prepare(`SELECT id FROM customers WHERE mobile = ?`).get(mobile);
    if (existing) {
      res.status(409).json({ error: 'An account with this mobile number already exists. Please sign in.' });
      return;
    }

    const otpStatus = getIntegrationStatus();
    const anyOtpConfigured = otpStatus.smsOtpConfigured || otpStatus.whatsappOtpConfigured;
    let otpVerified = 0;

    if (anyOtpConfigured) {
      if (!otpCode) {
        res.status(400).json({ error: 'Please verify your mobile number with the OTP sent to your phone.' });
        return;
      }
      const challenge = db
        .prepare(
          `SELECT id, otp_hash, attempts, expires_at FROM otp_challenges
           WHERE mobile = ? AND purpose = 'register' AND verified_at IS NULL
           ORDER BY id DESC LIMIT 1`
        )
        .get(mobile) as { id: number; otp_hash: string; attempts: number; expires_at: number } | undefined;

      if (!challenge || challenge.expires_at < Date.now()) {
        res.status(400).json({ error: 'OTP has expired or was not requested. Please request a new OTP.' });
        return;
      }
      if (challenge.attempts >= 5) {
        res.status(429).json({ error: 'Maximum OTP verification attempts exceeded. Request a new OTP.' });
        return;
      }
      if (challenge.otp_hash !== sha256(`${mobile}:${otpCode}`)) {
        db.prepare(`UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?`).run(challenge.id);
        res.status(400).json({ error: 'Incorrect OTP code.' });
        return;
      }
      db.prepare(`UPDATE otp_challenges SET verified_at = ? WHERE id = ?`).run(Date.now(), challenge.id);
      otpVerified = 1;
    }

    const passwordHash = hashPassword(password);
    const info = db
      .prepare(`INSERT INTO customers (full_name, mobile, password_hash, otp_verified) VALUES (?, ?, ?, ?)`)
      .run(fullName, mobile, passwordHash, otpVerified);
    const customerId = Number(info.lastInsertRowid);

    const rawToken = generateToken(32);
    const csrfToken = generateToken(24);
    db.prepare(
      `INSERT INTO customer_sessions (token_hash, customer_id, csrf_token, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sha256(rawToken), customerId, csrfToken, Date.now() + SESSION_TTL_MS, Date.now());

    setSessionCookie(req, res, CUSTOMER_COOKIE, rawToken, SESSION_TTL_MS);
    writeAuditLog({
      actorType: 'customer',
      actorId: String(customerId),
      action: 'customer_registered',
      targetType: 'customer',
      targetId: String(customerId),
      details: { otpVerified: otpVerified === 1 },
      ipAddress: ip,
    });

    res.status(201).json({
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
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const password = String(req.body?.password || '');
    const ip = getClientIp(req);

    const rl = checkRateLimit(`cust_login:${ip}:${mobile}`, 8, 10 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Too many login attempts. Try again in ${rl.retryAfterSec}s.` });
      return;
    }

    const row = db
      .prepare(`SELECT id, full_name, mobile, password_hash, otp_verified, is_blocked FROM customers WHERE mobile = ?`)
      .get(mobile) as
      | {
          id: number;
          full_name: string;
          mobile: string;
          password_hash: string;
          otp_verified: number;
          is_blocked: number;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid mobile number or password.' });
      return;
    }
    if (row.is_blocked === 1) {
      res.status(403).json({ error: 'This customer account is currently suspended. Contact support.' });
      return;
    }

    const rawToken = generateToken(32);
    const csrfToken = generateToken(24);
    db.prepare(
      `INSERT INTO customer_sessions (token_hash, customer_id, csrf_token, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sha256(rawToken), row.id, csrfToken, Date.now() + SESSION_TTL_MS, Date.now());

    setSessionCookie(req, res, CUSTOMER_COOKIE, rawToken, SESSION_TTL_MS);

    res.json({
      customer: {
        id: row.id,
        fullName: row.full_name,
        mobileMasked: maskMobile(row.mobile),
        otpVerified: row.otp_verified === 1,
        csrfToken,
      },
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const rawToken = req.cookies?.[CUSTOMER_COOKIE];
    if (rawToken && typeof rawToken === 'string') {
      db.prepare(`DELETE FROM customer_sessions WHERE token_hash = ?`).run(sha256(rawToken));
    }
    clearSessionCookie(req, res, CUSTOMER_COOKIE);
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    const otpCode = String(req.body?.otpCode || '').trim();
    const newPassword = String(req.body?.newPassword || '');

    const status = getIntegrationStatus();
    if (!status.smsOtpConfigured && !status.whatsappOtpConfigured) {
      res.status(503).json({
        providerConfigured: false,
        error:
          'Password reset via OTP requires an SMS or WhatsApp provider to be configured. Please contact support or configure Twilio/WhatsApp credentials.',
      });
      return;
    }

    if (!isValidMobile(mobile) || newPassword.length < 6 || !otpCode) {
      res.status(400).json({ error: 'Valid mobile number, OTP code, and new password (min 6 chars) are required.' });
      return;
    }

    const challenge = db
      .prepare(
        `SELECT id, otp_hash, attempts, expires_at FROM otp_challenges
         WHERE mobile = ? AND purpose = 'reset_password' AND verified_at IS NULL
         ORDER BY id DESC LIMIT 1`
      )
      .get(mobile) as { id: number; otp_hash: string; attempts: number; expires_at: number } | undefined;

    if (!challenge || challenge.expires_at < Date.now() || challenge.attempts >= 5) {
      res.status(400).json({ error: 'OTP expired or invalid. Please request a fresh OTP.' });
      return;
    }
    if (challenge.otp_hash !== sha256(`${mobile}:${otpCode}`)) {
      db.prepare(`UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?`).run(challenge.id);
      res.status(400).json({ error: 'Incorrect OTP code.' });
      return;
    }

    const cust = db.prepare(`SELECT id FROM customers WHERE mobile = ?`).get(mobile) as { id: number } | undefined;
    if (!cust) {
      res.status(404).json({ error: 'No account found for this mobile number.' });
      return;
    }

    db.prepare(`UPDATE otp_challenges SET verified_at = ? WHERE id = ?`).run(Date.now(), challenge.id);
    db.prepare(`UPDATE customers SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(newPassword),
      cust.id
    );
    // Invalidate existing sessions after password reset
    db.prepare(`DELETE FROM customer_sessions WHERE customer_id = ?`).run(cust.id);
    res.json({ ok: true, message: 'Password updated successfully. Please sign in.' });
  });

  // ================== CUSTOMER DASHBOARD ROUTES ==================
  app.get('/api/customer/me', requireCustomer, (req: RequestWithAuth, res) => {
    const c = req.customer!;
    const orderCount = (db.prepare(`SELECT COUNT(*) as c FROM orders WHERE customer_id = ?`).get(c.id) as { c: number }).c;
    const wishlistCount = (db.prepare(`SELECT COUNT(*) as c FROM wishlists WHERE customer_id = ?`).get(c.id) as { c: number }).c;
    const addressCount = (db.prepare(`SELECT COUNT(*) as c FROM customer_addresses WHERE customer_id = ?`).get(c.id) as { c: number }).c;

    res.json({
      customer: {
        id: c.id,
        fullName: c.fullName,
        mobileMasked: c.mobileMasked,
        otpVerified: c.otpVerified,
        csrfToken: c.csrfToken,
      },
      stats: { orderCount, wishlistCount, addressCount },
    });
  });

  app.put('/api/customer/profile', requireCustomer, (req: RequestWithAuth, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    if (fullName.length < 2 || fullName.length > 80) {
      res.status(400).json({ error: 'Full name must be 2–80 characters.' });
      return;
    }
    db.prepare(`UPDATE customers SET full_name = ?, updated_at = datetime('now') WHERE id = ?`).run(
      fullName,
      req.customer!.id
    );
    res.json({ ok: true, fullName });
  });

  app.post('/api/customer/change-password', requireCustomer, (req: RequestWithAuth, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    const row = db
      .prepare(`SELECT password_hash FROM customers WHERE id = ?`)
      .get(req.customer!.id) as { password_hash: string };
    if (!verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare(`UPDATE customers SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(newPassword),
      req.customer!.id
    );
    res.json({ ok: true });
  });

  app.get('/api/customer/addresses', requireCustomer, (req: RequestWithAuth, res) => {
    const rows = db
      .prepare(
        `SELECT id, label, recipient_name as recipientName, mobile, line1, line2, city, state, pincode, is_default as isDefault
         FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC`
      )
      .all(req.customer!.id) as Array<Record<string, unknown>>;

    res.json({
      addresses: rows.map((r) => ({
        ...r,
        mobileMasked: maskMobile(String(r.mobile || '')),
        mobile: undefined,
        isDefault: r.isDefault === 1,
      })),
    });
  });

  app.post('/api/customer/addresses', requireCustomer, (req: RequestWithAuth, res) => {
    const label = String(req.body?.label || 'Home').trim().slice(0, 30);
    const recipientName = String(req.body?.recipientName || '').trim();
    const mobile = normalizeMobile(req.body?.mobile);
    const line1 = String(req.body?.line1 || '').trim();
    const line2 = String(req.body?.line2 || '').trim();
    const city = String(req.body?.city || '').trim();
    const state = String(req.body?.state || '').trim();
    const pincode = String(req.body?.pincode || '').trim();
    const isDefault = Boolean(req.body?.isDefault);

    if (!recipientName || !isValidMobile(mobile) || !line1 || !city || !state || !/^\d{6}$/.test(pincode)) {
      res.status(400).json({ error: 'Please provide valid recipient name, mobile, street address, city, state, and 6-digit PIN code.' });
      return;
    }

    if (isDefault) {
      db.prepare(`UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?`).run(req.customer!.id);
    }

    const info = db
      .prepare(
        `INSERT INTO customer_addresses (customer_id, label, recipient_name, mobile, line1, line2, city, state, pincode, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(req.customer!.id, label, recipientName, mobile, line1, line2, city, state, pincode, isDefault ? 1 : 0);

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.delete('/api/customer/addresses/:id', requireCustomer, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    db.prepare(`DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?`).run(id, req.customer!.id);
    res.json({ ok: true });
  });

  app.get('/api/customer/wishlist', requireCustomer, (req: RequestWithAuth, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug
         FROM wishlists w
         JOIN products p ON p.id = w.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE w.customer_id = ? AND p.status = 'active' AND c.is_active = 1
         ORDER BY w.created_at DESC`
      )
      .all(req.customer!.id) as Array<Record<string, unknown>>;

    res.json({ items: rows.map(mapProductWithImages) });
  });

  app.post('/api/customer/wishlist/toggle', requireCustomer, (req: RequestWithAuth, res) => {
    const productId = Number(req.body?.productId);
    const exists = db
      .prepare(`SELECT 1 FROM wishlists WHERE customer_id = ? AND product_id = ?`)
      .get(req.customer!.id, productId);
    if (exists) {
      db.prepare(`DELETE FROM wishlists WHERE customer_id = ? AND product_id = ?`).run(req.customer!.id, productId);
      res.json({ wishlisted: false });
    } else {
      db.prepare(`INSERT OR IGNORE INTO wishlists (customer_id, product_id) VALUES (?, ?)`).run(
        req.customer!.id,
        productId
      );
      res.json({ wishlisted: true });
    }
  });

  app.get('/api/customer/orders', requireCustomer, (req: RequestWithAuth, res) => {
    const orders = db
      .prepare(
        `SELECT id, order_number as orderNumber, status, payment_method as paymentMethod,
                payment_status as paymentStatus, subtotal, discount_amount as discountAmount,
                shipping_charge as shippingCharge, total_amount as totalAmount, coupon_code as couponCode,
                shipping_address_json as shippingAddressJson, delivery_partner as deliveryPartner,
                tracking_code as trackingCode, created_at as createdAt, updated_at as updatedAt
         FROM orders WHERE customer_id = ? ORDER BY id DESC`
      )
      .all(req.customer!.id) as Array<Record<string, unknown>>;

    const stmtItems = db.prepare(
      `SELECT product_id as productId, product_name as productName, sku, image_url as imageUrl,
              unit_price as unitPrice, quantity, custom_text as customText, custom_image_url as customImageUrl
       FROM order_items WHERE order_id = ?`
    );

    const enriched = orders.map((o) => {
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
      return {
        ...o,
        shippingAddressJson: undefined,
        shippingAddress: addr,
        items: stmtItems.all(o.id as number),
      };
    });

    res.json({ orders: enriched });
  });

  app.get('/api/customer/payments', requireCustomer, (req: RequestWithAuth, res) => {
    const rows = db
      .prepare(
        `SELECT pr.id, o.order_number as orderNumber, pr.gateway, pr.gateway_order_id as gatewayOrderId,
                pr.gateway_payment_id as gatewayPaymentId, pr.amount, pr.currency, pr.status,
                pr.verified_signature as verifiedSignature, pr.created_at as createdAt
         FROM payment_records pr
         JOIN orders o ON o.id = pr.order_id
         WHERE pr.customer_id = ?
         ORDER BY pr.id DESC`
      )
      .all(req.customer!.id);
    res.json({ payments: rows });
  });

  // Customer personalized artwork upload
  app.post('/api/uploads/artwork', requireCustomer, upload.single('file'), async (req: RequestWithAuth, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select an image file to upload.' });
      return;
    }
    const ext = detectImageExtensionFromMagicBytes(file.buffer);
    if (!ext) {
      res.status(400).json({ error: 'Unsupported file type. Upload a valid JPG, PNG, WEBP, or GIF image (max 5MB).' });
      return;
    }
    const stored = await storeUploadedImage(file.buffer, ext, 'customer-artwork', UPLOADS_DIR);
    res.json({ url: stored.url, storageProvider: stored.storageProvider });
  });

  // ================== CHECKOUT & PAYMENTS ==================
  app.post('/api/orders/checkout', requireCustomer, async (req: RequestWithAuth, res) => {
    const customer = req.customer!;
    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
    const addressId = Number(req.body?.addressId);
    const couponCode = String(req.body?.couponCode || '').trim().toUpperCase();
    const paymentMethod = String(req.body?.paymentMethod || 'cod').toLowerCase();
    const idempotencyKey = String(req.body?.idempotencyKey || '').trim() || generateToken(16);

    if (!['cod', 'razorpay', 'phonepe'].includes(paymentMethod)) {
      res.status(400).json({ error: 'Invalid payment method selected.' });
      return;
    }
    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }

    // Prevent duplicate orders using idempotency key
    const existingIdem = db
      .prepare(`SELECT order_number as orderNumber, status, payment_status as paymentStatus, total_amount as totalAmount FROM orders WHERE idempotency_key = ? AND customer_id = ?`)
      .get(idempotencyKey, customer.id) as Record<string, unknown> | undefined;
    if (existingIdem) {
      res.json({ duplicatePrevented: true, order: existingIdem });
      return;
    }

    // Load verified shipping address (either saved addressId or inline validated payload)
    let shippingAddress: Record<string, string> | null = null;
    if (addressId > 0) {
      const addrRow = db
        .prepare(`SELECT * FROM customer_addresses WHERE id = ? AND customer_id = ?`)
        .get(addressId, customer.id) as Record<string, unknown> | undefined;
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
    } else if (req.body?.address) {
      const a = req.body.address;
      const mobile = normalizeMobile(a.mobile);
      if (a.recipientName && isValidMobile(mobile) && a.line1 && a.city && a.state && /^\d{6}$/.test(String(a.pincode || ''))) {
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
      res.status(400).json({ error: 'Please select or enter a valid delivery address.' });
      return;
    }

    // Server-side authoritative pricing & stock check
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
      const prod = db
        .prepare(`SELECT id, sku, name, selling_price, stock_qty, status FROM products WHERE id = ? AND status = 'active'`)
        .get(productId) as
        | { id: number; sku: string; name: string; selling_price: number; stock_qty: number; status: string }
        | undefined;
      if (!prod) {
        res.status(400).json({ error: `One of the selected products is no longer available.` });
        return;
      }
      if (prod.stock_qty < quantity) {
        res.status(400).json({ error: `Only ${prod.stock_qty} unit(s) available for ${prod.name}.` });
        return;
      }
      const mainImg = db
        .prepare(`SELECT image_url FROM product_images WHERE product_id = ? ORDER BY is_main DESC, sort_order ASC LIMIT 1`)
        .get(prod.id) as { image_url: string } | undefined;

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

    // Discount calculation
    let discountAmount = 0;
    let appliedCoupon = '';
    if (couponCode) {
      const coupon = db
        .prepare(`SELECT * FROM coupons WHERE code = ? AND is_active = 1`)
        .get(couponCode) as
        | {
            code: string;
            discount_type: string;
            discount_value: number;
            min_order_amount: number;
            max_discount: number;
            usage_limit: number;
            used_count: number;
          }
        | undefined;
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

    // Shipping calculation from store_settings
    const shipChargeVal = Number(
      (db.prepare(`SELECT value FROM store_settings WHERE key = 'shipping_charge'`).get() as { value: string } | undefined)?.value || 79
    );
    const freeAboveVal = Number(
      (db.prepare(`SELECT value FROM store_settings WHERE key = 'free_shipping_above'`).get() as { value: string } | undefined)?.value || 999
    );
    const codEnabledVal =
      (db.prepare(`SELECT value FROM store_settings WHERE key = 'cod_enabled'`).get() as { value: string } | undefined)?.value !== '0';

    if (paymentMethod === 'cod' && !codEnabledVal) {
      res.status(400).json({ error: 'Cash on Delivery is currently disabled by store settings.' });
      return;
    }

    const netAfterDiscount = Math.max(0, subtotal - discountAmount);
    const shippingCharge = netAfterDiscount >= freeAboveVal ? 0 : shipChargeVal;
    const totalAmount = netAfterDiscount + shippingCharge;
    const orderNumber = `KP-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

    // Verify online gateway readiness BEFORE creating paid/pending gateway order
    if (paymentMethod === 'razorpay') {
      const rzp = await createRazorpayOrder({ amountInr: totalAmount, receipt: orderNumber });
      if (!rzp.ok) {
        res.status(503).json({
          configured: false,
          gateway: 'razorpay',
          error: rzp.error,
          requiredVars: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'],
        });
        return;
      }

      const info = db
        .prepare(
          `INSERT INTO orders (
            order_number, customer_id, status, payment_method, payment_status,
            subtotal, discount_amount, shipping_charge, total_amount, coupon_code,
            shipping_address_json, tracking_code, idempotency_key
          ) VALUES (?, ?, 'placed', 'razorpay', 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderNumber,
          customer.id,
          subtotal,
          discountAmount,
          shippingCharge,
          totalAmount,
          appliedCoupon,
          JSON.stringify(shippingAddress),
          `TRK-${orderNumber}`,
          idempotencyKey
        );
      const orderId = Number(info.lastInsertRowid);
      const insertItem = db.prepare(
        `INSERT INTO order_items (order_id, product_id, product_name, sku, image_url, unit_price, quantity, custom_text, custom_image_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const it of validatedItems) {
        insertItem.run(orderId, it.productId, it.productName, it.sku, it.imageUrl, it.unitPrice, it.quantity, it.customText, it.customImageUrl);
      }
      db.prepare(
        `INSERT INTO payment_records (order_id, customer_id, gateway, gateway_order_id, amount, status, verified_signature)
         VALUES (?, ?, 'razorpay', ?, ?, 'created', 0)`
      ).run(orderId, customer.id, rzp.orderId!, totalAmount);
      autoGenerateOrderDocuments(orderId);

      res.json({
        gateway: 'razorpay',
        orderNumber,
        razorpayOrderId: rzp.orderId,
        keyId: rzp.keyId,
        amountPaise: rzp.amountPaise,
        totalAmount,
      });
      return;
    }

    if (paymentMethod === 'phonepe') {
      const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
      const pp = await initiatePhonePePayment({
        merchantTransactionId: orderNumber,
        amountInr: totalAmount,
        customerId: String(customer.id),
        mobile: shippingAddress.mobile,
        callbackUrl: `${appUrl}/api/webhooks/phonepe`,
        redirectUrl: `${appUrl}/?track=${encodeURIComponent(orderNumber)}`,
      });
      if (!pp.ok) {
        res.status(503).json({
          configured: false,
          gateway: 'phonepe',
          error: pp.error,
          requiredVars: ['PHONEPE_MERCHANT_ID', 'PHONEPE_SALT_KEY', 'PHONEPE_SALT_INDEX'],
        });
        return;
      }

      const info = db
        .prepare(
          `INSERT INTO orders (
            order_number, customer_id, status, payment_method, payment_status,
            subtotal, discount_amount, shipping_charge, total_amount, coupon_code,
            shipping_address_json, tracking_code, idempotency_key
          ) VALUES (?, ?, 'placed', 'phonepe', 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderNumber,
          customer.id,
          subtotal,
          discountAmount,
          shippingCharge,
          totalAmount,
          appliedCoupon,
          JSON.stringify(shippingAddress),
          `TRK-${orderNumber}`,
          idempotencyKey
        );
      const orderId = Number(info.lastInsertRowid);
      const insertItem = db.prepare(
        `INSERT INTO order_items (order_id, product_id, product_name, sku, image_url, unit_price, quantity, custom_text, custom_image_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const it of validatedItems) {
        insertItem.run(orderId, it.productId, it.productName, it.sku, it.imageUrl, it.unitPrice, it.quantity, it.customText, it.customImageUrl);
      }
      db.prepare(
        `INSERT INTO payment_records (order_id, customer_id, gateway, gateway_order_id, amount, status, verified_signature)
         VALUES (?, ?, 'phonepe', ?, ?, 'initiated', 0)`
      ).run(orderId, customer.id, orderNumber, totalAmount);
      autoGenerateOrderDocuments(orderId);

      res.json({ gateway: 'phonepe', orderNumber, redirectUrl: pp.redirectUrl, totalAmount });
      return;
    }

    // Cash on Delivery (Immediate order placement with atomic stock deduction)
    db.exec('BEGIN');
    try {
      const info = db
        .prepare(
          `INSERT INTO orders (
            order_number, customer_id, status, payment_method, payment_status,
            subtotal, discount_amount, shipping_charge, total_amount, coupon_code,
            shipping_address_json, tracking_code, idempotency_key
          ) VALUES (?, ?, 'placed', 'cod', 'cod_pending', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderNumber,
          customer.id,
          subtotal,
          discountAmount,
          shippingCharge,
          totalAmount,
          appliedCoupon,
          JSON.stringify(shippingAddress),
          `TRK-${orderNumber}`,
          idempotencyKey
        );
      const orderId = Number(info.lastInsertRowid);

      const insertItem = db.prepare(
        `INSERT INTO order_items (order_id, product_id, product_name, sku, image_url, unit_price, quantity, custom_text, custom_image_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const decStock = db.prepare(`UPDATE products SET stock_qty = stock_qty - ? WHERE id = ? AND stock_qty >= ?`);
      for (const it of validatedItems) {
        insertItem.run(orderId, it.productId, it.productName, it.sku, it.imageUrl, it.unitPrice, it.quantity, it.customText, it.customImageUrl);
        const upd = decStock.run(it.quantity, it.productId, it.quantity);
        if (upd.changes === 0) {
          throw new Error(`Insufficient stock for ${it.productName}`);
        }
      }
      if (appliedCoupon) {
        db.prepare(`UPDATE coupons SET used_count = used_count + 1 WHERE code = ?`).run(appliedCoupon);
      }
      db.prepare(
        `INSERT INTO payment_records (order_id, customer_id, gateway, gateway_order_id, amount, status, verified_signature)
         VALUES (?, ?, 'cod', ?, ?, 'cod_pending', 1)`
      ).run(orderId, customer.id, orderNumber, totalAmount);

      db.exec('COMMIT');
      autoGenerateOrderDocuments(orderId);

      res.status(201).json({
        gateway: 'cod',
        order: {
          orderNumber,
          status: 'placed',
          paymentMethod: 'cod',
          paymentStatus: 'cod_pending',
          totalAmount,
        },
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to place order.' });
    }
  });

  app.post('/api/payments/razorpay/verify', requireCustomer, (req: RequestWithAuth, res) => {
    const razorpayOrderId = String(req.body?.razorpay_order_id || '');
    const razorpayPaymentId = String(req.body?.razorpay_payment_id || '');
    const razorpaySignature = String(req.body?.razorpay_signature || '');

    if (!verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, razorpaySignature)) {
      res.status(400).json({ error: 'Invalid payment signature. Order was not marked paid.' });
      return;
    }

    const payRec = db
      .prepare(`SELECT order_id, status FROM payment_records WHERE gateway_order_id = ? AND customer_id = ?`)
      .get(razorpayOrderId, req.customer!.id) as { order_id: number; status: string } | undefined;

    if (!payRec) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }

    if (payRec.status !== 'paid') {
      db.prepare(
        `UPDATE payment_records SET gateway_payment_id = ?, status = 'paid', verified_signature = 1 WHERE gateway_order_id = ?`
      ).run(razorpayPaymentId, razorpayOrderId);
      db.prepare(`UPDATE orders SET payment_status = 'paid', updated_at = datetime('now') WHERE id = ?`).run(payRec.order_id);

      const items = db.prepare(`SELECT product_id, quantity FROM order_items WHERE order_id = ?`).all(payRec.order_id) as Array<{
        product_id: number;
        quantity: number;
      }>;
      const decStock = db.prepare(`UPDATE products SET stock_qty = MAX(0, stock_qty - ?) WHERE id = ?`);
      for (const it of items) {
        decStock.run(it.quantity, it.product_id);
      }
      syncOrderStatusToDocuments(payRec.order_id);
    }

    const order = db
      .prepare(`SELECT order_number as orderNumber, status, payment_status as paymentStatus, total_amount as totalAmount FROM orders WHERE id = ?`)
      .get(payRec.order_id);

    res.json({ verified: true, order });
  });

  app.post('/api/webhooks/razorpay', (req: RequestWithAuth, res) => {
    const sig = String(req.headers['x-razorpay-signature'] || '');
    if (!verifyRazorpayWebhookSignature(req.rawBody || '', sig)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }
    const event = req.body?.event;
    const entity = req.body?.payload?.payment?.entity;
    if (event === 'payment.captured' && entity?.order_id) {
      const payRec = db
        .prepare(`SELECT order_id, status FROM payment_records WHERE gateway_order_id = ?`)
        .get(String(entity.order_id)) as { order_id: number; status: string } | undefined;
      if (payRec && payRec.status !== 'paid') {
        db.prepare(
          `UPDATE payment_records SET gateway_payment_id = ?, status = 'paid', verified_signature = 1 WHERE gateway_order_id = ?`
        ).run(String(entity.id || ''), String(entity.order_id));
        db.prepare(`UPDATE orders SET payment_status = 'paid', updated_at = datetime('now') WHERE id = ?`).run(payRec.order_id);
        syncOrderStatusToDocuments(payRec.order_id);
      }
    }
    res.json({ received: true });
  });

  app.post('/api/webhooks/phonepe', (req, res) => {
    const responseB64 = String(req.body?.response || '');
    const xVerify = String(req.headers['x-verify'] || '');
    if (!verifyPhonePeWebhook(responseB64, xVerify)) {
      res.status(401).json({ error: 'Invalid PhonePe checksum.' });
      return;
    }
    try {
      const decoded = JSON.parse(Buffer.from(responseB64, 'base64').toString('utf8')) as {
        code?: string;
        data?: { merchantTransactionId?: string; transactionId?: string };
      };
      const txId = decoded?.data?.merchantTransactionId;
      if (decoded.code === 'PAYMENT_SUCCESS' && txId) {
        const payRec = db
          .prepare(`SELECT order_id, status FROM payment_records WHERE gateway_order_id = ?`)
          .get(txId) as { order_id: number; status: string } | undefined;
        if (payRec && payRec.status !== 'paid') {
          db.prepare(
            `UPDATE payment_records SET gateway_payment_id = ?, status = 'paid', verified_signature = 1 WHERE gateway_order_id = ?`
          ).run(String(decoded?.data?.transactionId || txId), txId);
          db.prepare(`UPDATE orders SET payment_status = 'paid', updated_at = datetime('now') WHERE id = ?`).run(payRec.order_id);
          syncOrderStatusToDocuments(payRec.order_id);
        }
      }
      res.json({ received: true });
    } catch {
      res.status(400).json({ error: 'Malformed webhook payload.' });
    }
  });

  // ================== SEPARATE SECURE ADMIN API ==================
  app.get('/api/admin/auth/status', (req, res) => {
    const admin = getAdminFromReq(req);
    const envPasswordSet = Boolean(process.env.ADMIN_PASSWORD?.trim());
    const dbCred = db.prepare(`SELECT admin_id FROM admin_credentials WHERE admin_id = ?`).get(ADMIN_ID);

    res.json({
      authenticated: Boolean(admin),
      adminId: admin ? admin.adminId : undefined,
      csrfToken: admin ? admin.csrfToken : undefined,
      envSecretConfigured: envPasswordSet,
      needsFirstRunSetup: !envPasswordSet && !dbCred,
    });
  });

  app.post('/api/admin/auth/claim', (req, res) => {
    const adminId = String(req.body?.adminId || '').trim();
    const password = String(req.body?.password || '');

    if (adminId !== ADMIN_ID) {
      res.status(403).json({ error: 'Invalid Admin ID.' });
      return;
    }
    if (process.env.ADMIN_PASSWORD?.trim()) {
      res.status(409).json({ error: 'Admin password is already configured via server secrets.' });
      return;
    }
    const existing = db.prepare(`SELECT admin_id FROM admin_credentials WHERE admin_id = ?`).get(ADMIN_ID);
    if (existing) {
      res.status(409).json({ error: 'Admin password has already been claimed.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
      return;
    }

    db.prepare(`INSERT INTO admin_credentials (admin_id, password_hash) VALUES (?, ?)`).run(
      ADMIN_ID,
      hashPassword(password)
    );

    const rawToken = generateToken(32);
    const csrfToken = generateToken(24);
    db.prepare(
      `INSERT INTO admin_sessions (token_hash, admin_id, csrf_token, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sha256(rawToken), ADMIN_ID, csrfToken, Date.now() + SESSION_TTL_MS, Date.now());

    setSessionCookie(req, res, ADMIN_COOKIE, rawToken, SESSION_TTL_MS);
    writeAuditLog({
      actorType: 'admin',
      actorId: ADMIN_ID,
      action: 'admin_password_claimed',
      targetType: 'admin',
      targetId: ADMIN_ID,
      ipAddress: getClientIp(req),
    });

    res.json({ authenticated: true, adminId: ADMIN_ID, csrfToken });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    const adminId = String(req.body?.adminId || '').trim();
    const password = String(req.body?.password || '');
    const ip = getClientIp(req);

    const rl = checkRateLimit(`admin_login:${ip}`, 6, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Too many admin login attempts. Wait ${rl.retryAfterSec}s.` });
      return;
    }

    if (adminId !== ADMIN_ID) {
      res.status(401).json({ error: 'Invalid Admin ID or password.' });
      return;
    }

    const envPass = process.env.ADMIN_PASSWORD?.trim();
    let valid = false;
    if (envPass) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPass);
      valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      const row = db
        .prepare(`SELECT password_hash FROM admin_credentials WHERE admin_id = ?`)
        .get(ADMIN_ID) as { password_hash: string } | undefined;
      if (row) {
        valid = verifyPassword(password, row.password_hash);
      }
    }

    if (!valid) {
      writeAuditLog({
        actorType: 'system',
        actorId: adminId || 'unknown',
        action: 'admin_login_failed',
        targetType: 'admin',
        targetId: ADMIN_ID,
        ipAddress: ip,
      });
      res.status(401).json({ error: 'Invalid Admin ID or password.' });
      return;
    }

    const rawToken = generateToken(32);
    const csrfToken = generateToken(24);
    db.prepare(
      `INSERT INTO admin_sessions (token_hash, admin_id, csrf_token, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(sha256(rawToken), ADMIN_ID, csrfToken, Date.now() + SESSION_TTL_MS, Date.now());

    setSessionCookie(req, res, ADMIN_COOKIE, rawToken, SESSION_TTL_MS);
    writeAuditLog({
      actorType: 'admin',
      actorId: ADMIN_ID,
      action: 'admin_login_success',
      targetType: 'admin',
      targetId: ADMIN_ID,
      ipAddress: ip,
    });

    res.json({ authenticated: true, adminId: ADMIN_ID, csrfToken });
  });

  app.post('/api/admin/auth/logout', (req, res) => {
    const rawToken = req.cookies?.[ADMIN_COOKIE];
    if (rawToken && typeof rawToken === 'string') {
      db.prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).run(sha256(rawToken));
    }
    clearSessionCookie(req, res, ADMIN_COOKIE);
    res.json({ ok: true });
  });

  // Protected Admin Dashboard & Reports
  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    const totalOrders = (db.prepare(`SELECT COUNT(*) as c FROM orders`).get() as { c: number }).c;
    const pendingOrders = (
      db.prepare(`SELECT COUNT(*) as c FROM orders WHERE status IN ('placed','printing','quality_check','shipped','out_for_delivery')`).get() as { c: number }
    ).c;
    const completedOrders = (
      db.prepare(`SELECT COUNT(*) as c FROM orders WHERE status = 'delivered'`).get() as { c: number }
    ).c;
    const totalSalesRow = db
      .prepare(`SELECT COALESCE(SUM(total_amount), 0) as total FROM orders WHERE status NOT IN ('cancelled', 'refunded')`)
      .get() as { total: number };
    const totalCustomers = (db.prepare(`SELECT COUNT(*) as c FROM customers`).get() as { c: number }).c;
    const realProductsCount = (db.prepare(`SELECT COUNT(*) as c FROM products WHERE is_demo = 0`).get() as { c: number }).c;
    const demoProductsCount = (db.prepare(`SELECT COUNT(*) as c FROM products WHERE is_demo = 1`).get() as { c: number }).c;
    const deletedDemoCount = (db.prepare(`SELECT COUNT(*) as c FROM deleted_demo_products`).get() as { c: number }).c;
    const deletedTotalCount = (db.prepare(`SELECT COUNT(*) as c FROM deleted_records`).get() as { c: number }).c;
    const backupCount = (db.prepare(`SELECT COUNT(*) as c FROM database_backups`).get() as { c: number }).c;

    const categorySales = db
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

    res.json({
      metrics: {
        totalOrders,
        pendingOrders,
        completedOrders,
        totalSales: totalSalesRow.total,
        totalCustomers,
        totalProducts: realProductsCount + demoProductsCount,
        realProductsCount,
        demoProductsCount,
        deletedDemoCount,
        deletedTotalCount,
        backupCount,
      },
      categorySales,
      integrations: {
        ...getIntegrationStatus(),
        r2Active: isR2Configured(),
        adminSecretSource: process.env.ADMIN_PASSWORD?.trim() ? 'env_secret' : 'db_claimed_hash',
      },
    });
  });

  // Admin Product Image Upload (multi-file)
  app.post('/api/admin/uploads/product-images', requireAdmin, upload.array('files', 15), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Select one or more valid image files.' });
      return;
    }

    const uploaded: Array<{ url: string; storageProvider: string; originalName: string }> = [];
    for (const file of files) {
      const ext = detectImageExtensionFromMagicBytes(file.buffer);
      if (!ext) {
        res.status(400).json({ error: `Invalid image file "${file.originalname}". Only JPG, PNG, WEBP, GIF up to 5MB allowed.` });
        return;
      }
      const stored = await storeUploadedImage(file.buffer, ext, 'products', UPLOADS_DIR);
      uploaded.push({ url: stored.url, storageProvider: stored.storageProvider, originalName: file.originalname });
    }

    res.json({ images: uploaded });
  });

  // Admin Products CRUD
  app.get('/api/admin/products', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*, c.name as category_name, c.slug as category_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         ORDER BY p.is_demo ASC, p.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const deletedDemo = db
      .prepare(`SELECT sku, product_name as productName, deleted_at as deletedAt FROM deleted_demo_products ORDER BY deleted_at DESC`)
      .all();

    res.json({
      products: rows.map(mapProductWithImages),
      deletedDemoProducts: deletedDemo,
    });
  });

  app.post('/api/admin/products', requireAdmin, (req: RequestWithAuth, res) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    const categoryId = Number(req.body?.categoryId);
    const sellingPrice = Number(req.body?.sellingPrice);
    const originalPrice = Number(req.body?.originalPrice || sellingPrice);
    const stockQty = Math.max(0, Math.floor(Number(req.body?.stockQty || 0)));
    const skuInput = String(req.body?.sku || '').trim().toUpperCase();
    const status = ['active', 'draft', 'hidden'].includes(req.body?.status) ? req.body.status : 'active';
    const dimensions = String(req.body?.dimensions || '').trim();
    const material = String(req.body?.material || '').trim();
    const deliveryInfo = String(req.body?.deliveryInfo || 'Dispatched in 24-48 hours after proof check').trim();
    const customTextEnabled = req.body?.customTextEnabled !== false ? 1 : 0;
    const customPhotoEnabled = req.body?.customPhotoEnabled !== false ? 1 : 0;
    const imagesInput = Array.isArray(req.body?.images) ? req.body.images : [];
    const idempotencyKeyRaw = String(req.body?.idempotencyKey || '').trim();
    const idempotencyKey = idempotencyKeyRaw && idempotencyKeyRaw.length <= 128 ? idempotencyKeyRaw : null;

    // Prevent duplicate product creation on double-click or slow-network retry
    if (idempotencyKey) {
      const existingByKey = db
        .prepare(
          `SELECT p.*, c.name as category_name, c.slug as category_slug
           FROM products p JOIN categories c ON c.id = p.category_id
           WHERE p.idempotency_key = ?`
        )
        .get(idempotencyKey) as Record<string, unknown> | undefined;
      if (existingByKey) {
        res.status(200).json({ product: mapProductWithImages(existingByKey), duplicatePrevented: true });
        return;
      }
    }

    if (name.length < 3 || description.length < 10 || !categoryId || Number.isNaN(sellingPrice) || sellingPrice <= 0) {
      res.status(400).json({ error: 'Product name (3+ chars), description (10+ chars), category, and valid selling price are required.' });
      return;
    }

    const catExists = db.prepare(`SELECT id FROM categories WHERE id = ?`).get(categoryId);
    if (!catExists) {
      res.status(400).json({ error: 'Selected category no longer exists. Please refresh and choose another category.' });
      return;
    }

    const sanitizedImages = imagesInput
      .map((img: { url?: string; imageUrl?: string; isMain?: boolean; caption?: string; storageProvider?: string }, idx: number) => ({
        url: sanitizeImageUrl(img.imageUrl || img.url || ''),
        isMain: Boolean(img.isMain),
        caption: String(img.caption || `View ${idx + 1}`).slice(0, 80),
        storageProvider: String(img.storageProvider || 'local'),
      }))
      .filter((img: { url: string }) => Boolean(img.url));

    if (status === 'active' && sanitizedImages.length < 7) {
      res.status(400).json({
        error: `Minimum 7 product photos are required before publishing a product (currently ${sanitizedImages.length}).`,
      });
      return;
    }

    const sku = skuInput || `KP-REAL-${Date.now().toString().slice(-6)}-${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
    const duplicateSku = db.prepare(`SELECT id FROM products WHERE sku = ?`).get(sku);
    if (duplicateSku) {
      res.status(409).json({ error: `A product with SKU "${sku}" already exists. Use a unique SKU.` });
      return;
    }
    const deletedDemoSku = db.prepare(`SELECT sku FROM deleted_demo_products WHERE sku = ?`).get(sku);
    if (deletedDemoSku) {
      res.status(409).json({ error: `SKU "${sku}" belongs to a permanently deleted demo product. Please enter a new SKU.` });
      return;
    }

    const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'product';
    const slug = `${slugBase}-${crypto.randomBytes(3).toString('hex')}`;
    const discountPercent =
      originalPrice > sellingPrice ? Math.round(((originalPrice - sellingPrice) / originalPrice) * 100) : 0;

    try {
      const productId = runInTransaction(() => {
        const info = db
          .prepare(
            `INSERT INTO products (
              sku, name, slug, description, category_id, selling_price, original_price,
              discount_percent, stock_qty, status, is_demo, custom_text_enabled, custom_photo_enabled,
              dimensions, material, delivery_info, idempotency_key
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            sku,
            name,
            slug,
            description,
            categoryId,
            sellingPrice,
            Math.max(sellingPrice, originalPrice),
            discountPercent,
            stockQty,
            status,
            customTextEnabled,
            customPhotoEnabled,
            dimensions,
            material,
            deliveryInfo,
            idempotencyKey
          );

        const newId = Number(info.lastInsertRowid);
        const hasMain = sanitizedImages.some((i: { isMain: boolean }) => i.isMain);
        const insertImg = db.prepare(
          `INSERT INTO product_images (product_id, image_url, sort_order, is_main, caption, storage_provider)
           VALUES (?, ?, ?, ?, ?, ?)`
        );
        sanitizedImages.forEach((img: { url: string; isMain: boolean; caption: string; storageProvider: string }, idx: number) => {
          insertImg.run(newId, img.url, idx, (hasMain ? img.isMain : idx === 0) ? 1 : 0, img.caption, img.storageProvider);
        });
        return newId;
      });

      writeAuditLog({
        actorType: 'admin',
        actorId: req.admin!.adminId,
        action: 'product_created',
        targetType: 'product',
        targetId: String(productId),
        details: { sku, name, status, imageCount: sanitizedImages.length },
        ipAddress: getClientIp(req),
      });

      const created = db
        .prepare(`SELECT p.*, c.name as category_name, c.slug as category_slug FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?`)
        .get(productId) as Record<string, unknown>;

      res.status(201).json({ product: mapProductWithImages(created) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save product (SKU may already exist).' });
    }
  });

  app.put('/api/admin/products/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    const existing = db.prepare(`SELECT * FROM products WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const name = String(req.body?.name ?? existing.name).trim();
    const description = String(req.body?.description ?? existing.description).trim();
    const categoryId = Number(req.body?.categoryId ?? existing.category_id);
    const sellingPrice = Number(req.body?.sellingPrice ?? existing.selling_price);
    const originalPrice = Number(req.body?.originalPrice ?? existing.original_price);
    const stockQty = Math.max(0, Math.floor(Number(req.body?.stockQty ?? existing.stock_qty)));
    const sku = String(req.body?.sku ?? existing.sku).trim().toUpperCase();
    const status = ['active', 'draft', 'hidden'].includes(req.body?.status) ? req.body.status : String(existing.status);
    const dimensions = String(req.body?.dimensions ?? existing.dimensions).trim();
    const material = String(req.body?.material ?? existing.material).trim();
    const deliveryInfo = String(req.body?.deliveryInfo ?? existing.delivery_info).trim();
    const customTextEnabled = req.body?.customTextEnabled !== undefined ? (req.body.customTextEnabled ? 1 : 0) : Number(existing.custom_text_enabled);
    const customPhotoEnabled = req.body?.customPhotoEnabled !== undefined ? (req.body.customPhotoEnabled ? 1 : 0) : Number(existing.custom_photo_enabled);

    if (name.length < 3 || description.length < 10) {
      res.status(400).json({ error: 'Product name (3+ chars) and description (10+ chars) are required.' });
      return;
    }
    if (Number.isNaN(sellingPrice) || sellingPrice <= 0) {
      res.status(400).json({ error: 'Selling price must be greater than zero.' });
      return;
    }
    const catExists = db.prepare(`SELECT id FROM categories WHERE id = ?`).get(categoryId);
    if (!catExists) {
      res.status(400).json({ error: 'Selected category does not exist.' });
      return;
    }
    const skuConflict = db.prepare(`SELECT id FROM products WHERE sku = ? AND id != ?`).get(sku, id);
    if (skuConflict) {
      res.status(409).json({ error: `Another product already uses SKU "${sku}".` });
      return;
    }

    const imagesInput = Array.isArray(req.body?.images) ? req.body.images : null;
    const discountPercent =
      originalPrice > sellingPrice ? Math.round(((originalPrice - sellingPrice) / originalPrice) * 100) : 0;

    let oldImageUrls: string[] = [];
    let newImageSet: Set<string> | null = null;

    if (imagesInput) {
      const sanitizedImages = imagesInput
        .map((img: { url?: string; imageUrl?: string; isMain?: boolean; caption?: string; storageProvider?: string }, idx: number) => ({
          url: sanitizeImageUrl(img.imageUrl || img.url || ''),
          isMain: Boolean(img.isMain),
          caption: String(img.caption || `View ${idx + 1}`).slice(0, 80),
          storageProvider: String(img.storageProvider || 'local'),
        }))
        .filter((img: { url: string }) => Boolean(img.url));

      if (status === 'active' && sanitizedImages.length < 7) {
        res.status(400).json({
          error: `At least 7 product images are required for active products (currently ${sanitizedImages.length}).`,
        });
        return;
      }

      oldImageUrls = (
        db.prepare(`SELECT image_url FROM product_images WHERE product_id = ?`).all(id) as Array<{ image_url: string }>
      ).map((r) => r.image_url);
      newImageSet = new Set(sanitizedImages.map((i: { url: string }) => i.url));

      try {
        runInTransaction(() => {
          db.prepare(
            `UPDATE products SET sku = ?, name = ?, description = ?, category_id = ?, selling_price = ?,
             original_price = ?, discount_percent = ?, stock_qty = ?, status = ?, custom_text_enabled = ?,
             custom_photo_enabled = ?, dimensions = ?, material = ?, delivery_info = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(
            sku,
            name,
            description,
            categoryId,
            sellingPrice,
            Math.max(sellingPrice, originalPrice),
            discountPercent,
            stockQty,
            status,
            customTextEnabled,
            customPhotoEnabled,
            dimensions,
            material,
            deliveryInfo,
            id
          );

          db.prepare(`DELETE FROM product_images WHERE product_id = ?`).run(id);
          const hasMain = sanitizedImages.some((i: { isMain: boolean }) => i.isMain);
          const insertImg = db.prepare(
            `INSERT INTO product_images (product_id, image_url, sort_order, is_main, caption, storage_provider)
             VALUES (?, ?, ?, ?, ?, ?)`
          );
          sanitizedImages.forEach((img: { url: string; isMain: boolean; caption: string; storageProvider: string }, idx: number) => {
            insertImg.run(id, img.url, idx, (hasMain ? img.isMain : idx === 0) ? 1 : 0, img.caption, img.storageProvider);
          });
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Update failed.' });
        return;
      }

      for (const oldUrl of oldImageUrls) {
        if (!newImageSet.has(oldUrl)) {
          deleteLocalUploadIfUnreferenced(oldUrl);
        }
      }
    } else {
      try {
        runInTransaction(() => {
          db.prepare(
            `UPDATE products SET sku = ?, name = ?, description = ?, category_id = ?, selling_price = ?,
             original_price = ?, discount_percent = ?, stock_qty = ?, status = ?, custom_text_enabled = ?,
             custom_photo_enabled = ?, dimensions = ?, material = ?, delivery_info = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(
            sku,
            name,
            description,
            categoryId,
            sellingPrice,
            Math.max(sellingPrice, originalPrice),
            discountPercent,
            stockQty,
            status,
            customTextEnabled,
            customPhotoEnabled,
            dimensions,
            material,
            deliveryInfo,
            id
          );
        });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Update failed.' });
        return;
      }
    }

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'product_updated',
      targetType: 'product',
      targetId: String(id),
      details: { sku, name, status },
      ipAddress: getClientIp(req),
    });

    const updated = db
      .prepare(`SELECT p.*, c.name as category_name, c.slug as category_slug FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?`)
      .get(id) as Record<string, unknown>;
    res.json({ product: mapProductWithImages(updated) });
  });

  app.delete('/api/admin/products/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    if (req.body?.confirm !== true) {
      res.status(400).json({ error: 'Explicit confirmation is required before deleting a product.' });
      return;
    }

    const prod = db
      .prepare(`SELECT id, sku, name, is_demo FROM products WHERE id = ?`)
      .get(id) as { id: number; sku: string; name: string; is_demo: number } | undefined;

    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const imageRows = db
      .prepare(`SELECT image_url FROM product_images WHERE product_id = ?`)
      .all(id) as Array<{ image_url: string }>;

    try {
      runInTransaction(() => {
        if (prod.is_demo === 1) {
          db.prepare(
            `INSERT OR IGNORE INTO deleted_demo_products (sku, product_name, deleted_by) VALUES (?, ?, ?)`
          ).run(prod.sku, prod.name, req.admin!.adminId);
        }
        recordDeletedTombstone({
          entityType: 'product',
          entityKey: prod.sku,
          entityName: prod.name,
          deletedBy: req.admin!.adminId,
        });
        db.prepare(`DELETE FROM wishlists WHERE product_id = ?`).run(id);
        db.prepare(`DELETE FROM products WHERE id = ?`).run(id);
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Deletion failed.' });
      return;
    }

    for (const row of imageRows) {
      deleteLocalUploadIfUnreferenced(row.image_url);
    }

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: prod.is_demo === 1 ? 'demo_product_deleted_permanently' : 'real_product_deleted_permanently',
      targetType: 'product',
      targetId: String(id),
      details: { sku: prod.sku, name: prod.name, isDemo: prod.is_demo === 1 },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, deletedSku: prod.sku, isDemo: prod.is_demo === 1 });
  });

  // Admin Categories
  app.get('/api/admin/categories', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) as productCount
         FROM categories c ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();
    res.json({ categories: rows });
  });

  app.post('/api/admin/categories', requireAdmin, (req: RequestWithAuth, res) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    const sortOrder = Number(req.body?.sortOrder || 99);
    if (name.length < 2) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) {
      res.status(400).json({ error: 'Please provide a valid category name.' });
      return;
    }
    try {
      const info = db
        .prepare(`INSERT INTO categories (name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1)`)
        .run(name, slug, description, sortOrder);
      writeAuditLog({
        actorType: 'admin',
        actorId: req.admin!.adminId,
        action: 'category_created',
        targetType: 'category',
        targetId: String(info.lastInsertRowid),
        details: { name, slug },
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ id: Number(info.lastInsertRowid), name, slug });
    } catch {
      res.status(409).json({ error: 'A category with that name already exists.' });
    }
  });

  app.put('/api/admin/categories/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id) as
      | { id: number; name: string; slug: string; description: string; is_active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    const name = String(req.body?.name ?? existing.name).trim();
    const description = String(req.body?.description ?? existing.description).trim();
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : existing.is_active;
    if (name.length < 2) {
      res.status(400).json({ error: 'Category name must be at least 2 characters.' });
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || existing.slug;
    try {
      runInTransaction(() => {
        db.prepare(`UPDATE categories SET name = ?, slug = ?, description = ?, is_active = ? WHERE id = ?`).run(
          name,
          slug,
          description,
          isActive,
          id
        );
      });
      writeAuditLog({
        actorType: 'admin',
        actorId: req.admin!.adminId,
        action: 'category_updated',
        targetType: 'category',
        targetId: String(id),
        details: { name, slug, isActive: isActive === 1 },
        ipAddress: getClientIp(req),
      });
      res.json({ ok: true, id, name, slug, isActive: isActive === 1 });
    } catch {
      res.status(409).json({ error: 'Another category already uses that name.' });
    }
  });

  app.delete('/api/admin/categories/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    if (req.body?.confirm !== true) {
      res.status(400).json({ error: 'Explicit confirmation is required before deleting a category.' });
      return;
    }
    const cat = db.prepare(`SELECT id, name, slug FROM categories WHERE id = ?`).get(id) as
      | { id: number; name: string; slug: string }
      | undefined;
    if (!cat) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    const prodCount = (db.prepare(`SELECT COUNT(*) as c FROM products WHERE category_id = ?`).get(id) as { c: number }).c;
    if (prodCount > 0) {
      res.status(409).json({
        error: `Cannot delete "${cat.name}" while ${prodCount} product(s) belong to it. Move or delete those products first.`,
      });
      return;
    }
    runInTransaction(() => {
      recordDeletedTombstone({
        entityType: 'category',
        entityKey: cat.slug,
        entityName: cat.name,
        deletedBy: req.admin!.adminId,
      });
      db.prepare(`DELETE FROM categories WHERE id = ?`).run(id);
    });
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'category_deleted_permanently',
      targetType: 'category',
      targetId: String(id),
      details: { name: cat.name, slug: cat.slug },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true, deletedSlug: cat.slug });
  });

  // Admin Orders
  app.get('/api/admin/orders', requireAdmin, (_req, res) => {
    const orders = db
      .prepare(
        `SELECT o.*, c.full_name as customerName, c.mobile as customerMobile
         FROM orders o JOIN customers c ON c.id = o.customer_id
         ORDER BY o.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const stmtItems = db.prepare(
      `SELECT product_name as productName, sku, image_url as imageUrl, unit_price as unitPrice, quantity, custom_text as customText, custom_image_url as customImageUrl
       FROM order_items WHERE order_id = ?`
    );

    res.json({
      orders: orders.map((o) => {
        let addr = {};
        try {
          addr = JSON.parse(String(o.shipping_address_json || '{}'));
        } catch {
          addr = {};
        }
        return {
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
          items: stmtItems.all(o.id as number),
        };
      }),
    });
  });

  app.patch('/api/admin/orders/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const allowedStatuses = ['placed', 'printing', 'quality_check', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
    const status = allowedStatuses.includes(req.body?.status) ? req.body.status : String(existing.status);
    const allowedPay = ['pending', 'cod_pending', 'paid', 'failed', 'refunded'];
    const paymentStatus = allowedPay.includes(req.body?.paymentStatus) ? req.body.paymentStatus : String(existing.payment_status);
    const deliveryPartner = String(req.body?.deliveryPartner ?? existing.delivery_partner).trim();
    const trackingCode = String(req.body?.trackingCode ?? existing.tracking_code).trim();

    db.prepare(
      `UPDATE orders SET status = ?, payment_status = ?, delivery_partner = ?, tracking_code = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(status, paymentStatus, deliveryPartner, trackingCode, id);
    syncOrderStatusToDocuments(id);

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'order_updated',
      targetType: 'order',
      targetId: String(existing.order_number),
      details: { status, paymentStatus, deliveryPartner, trackingCode },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // Admin Customers
  app.get('/api/admin/customers', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.full_name as fullName, c.mobile, c.otp_verified as otpVerified, c.is_blocked as isBlocked, c.created_at as createdAt,
                COUNT(o.id) as orderCount, COALESCE(SUM(o.total_amount), 0) as totalSpent
         FROM customers c
         LEFT JOIN orders o ON o.customer_id = c.id AND o.status != 'cancelled'
         GROUP BY c.id
         ORDER BY c.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      customers: rows.map((r) => ({
        id: r.id,
        fullName: r.fullName,
        mobileMasked: maskMobile(String(r.mobile || '')),
        otpVerified: r.otpVerified === 1,
        isBlocked: r.isBlocked === 1,
        orderCount: r.orderCount,
        totalSpent: r.totalSpent,
        createdAt: r.createdAt,
      })),
    });
  });

  app.patch('/api/admin/customers/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const isBlocked = req.body?.isBlocked ? 1 : 0;
    db.prepare(`UPDATE customers SET is_blocked = ?, updated_at = datetime('now') WHERE id = ?`).run(isBlocked, id);
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: isBlocked ? 'customer_blocked' : 'customer_unblocked',
      targetType: 'customer',
      targetId: String(id),
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // Admin Coupons
  app.get('/api/admin/coupons', requireAdmin, (_req, res) => {
    res.json({ coupons: db.prepare(`SELECT * FROM coupons ORDER BY id DESC`).all() });
  });

  app.post('/api/admin/coupons', requireAdmin, (req: RequestWithAuth, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const description = String(req.body?.description || '').trim();
    const discountType = req.body?.discountType === 'flat' ? 'flat' : 'percent';
    const discountValue = Number(req.body?.discountValue || 0);
    const minOrderAmount = Number(req.body?.minOrderAmount || 0);
    const maxDiscount = Number(req.body?.maxDiscount || 0);
    const usageLimit = Number(req.body?.usageLimit || 1000);

    if (!code || discountValue <= 0) {
      res.status(400).json({ error: 'Valid coupon code and discount value required.' });
      return;
    }
    try {
      const info = db
        .prepare(
          `INSERT INTO coupons (code, description, discount_type, discount_value, min_order_amount, max_discount, usage_limit, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(code, description, discountType, discountValue, minOrderAmount, maxDiscount, usageLimit);
      writeAuditLog({
        actorType: 'admin',
        actorId: req.admin!.adminId,
        action: 'coupon_created',
        targetType: 'coupon',
        targetId: String(info.lastInsertRowid),
        details: { code, discountType, discountValue },
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ id: Number(info.lastInsertRowid), code });
    } catch {
      res.status(409).json({ error: 'Coupon code already exists.' });
    }
  });

  app.delete('/api/admin/coupons/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    if (req.body?.confirm !== true) {
      res.status(400).json({ error: 'Explicit confirmation is required before deleting a coupon.' });
      return;
    }
    const coupon = db.prepare(`SELECT id, code, description FROM coupons WHERE id = ?`).get(id) as
      | { id: number; code: string; description: string }
      | undefined;
    if (!coupon) {
      res.status(404).json({ error: 'Coupon not found.' });
      return;
    }
    runInTransaction(() => {
      recordDeletedTombstone({
        entityType: 'coupon',
        entityKey: coupon.code,
        entityName: coupon.description || coupon.code,
        deletedBy: req.admin!.adminId,
      });
      db.prepare(`DELETE FROM coupons WHERE id = ?`).run(id);
    });
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'coupon_deleted_permanently',
      targetType: 'coupon',
      targetId: String(id),
      details: { code: coupon.code },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true, deletedCode: coupon.code });
  });

  // Admin Banners
  app.get('/api/admin/banners', requireAdmin, (_req, res) => {
    res.json({ banners: db.prepare(`SELECT * FROM banners ORDER BY sort_order ASC, id DESC`).all() });
  });

  app.post('/api/admin/banners', requireAdmin, (req: RequestWithAuth, res) => {
    const title = String(req.body?.title || '').trim();
    const subtitle = String(req.body?.subtitle || '').trim();
    const ctaText = String(req.body?.ctaText || 'Shop Now').trim();
    const targetCategory = String(req.body?.targetCategory || '').trim();
    const imageUrl = sanitizeImageUrl(String(req.body?.imageUrl || '/src/assets/images/hero_klassy_print_1797363480298.jpg'));
    if (!title || !imageUrl) {
      res.status(400).json({ error: 'Banner title and image URL are required.' });
      return;
    }
    const info = db
      .prepare(`INSERT INTO banners (title, subtitle, cta_text, target_category, image_url, is_active) VALUES (?, ?, ?, ?, ?, 1)`)
      .run(title, subtitle, ctaText, targetCategory, imageUrl);
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'banner_created',
      targetType: 'banner',
      targetId: String(info.lastInsertRowid),
      details: { title },
      ipAddress: getClientIp(req),
    });
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  app.put('/api/admin/banners/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM banners WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Banner not found.' });
      return;
    }
    const title = String(req.body?.title ?? existing.title).trim();
    const subtitle = String(req.body?.subtitle ?? existing.subtitle).trim();
    const ctaText = String(req.body?.ctaText ?? existing.cta_text).trim();
    const targetCategory = String(req.body?.targetCategory ?? existing.target_category).trim();
    const imageUrl = sanitizeImageUrl(String(req.body?.imageUrl ?? existing.image_url));
    const isActive = req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : Number(existing.is_active);
    if (!title || !imageUrl) {
      res.status(400).json({ error: 'Banner title and image URL are required.' });
      return;
    }
    db.prepare(
      `UPDATE banners SET title = ?, subtitle = ?, cta_text = ?, target_category = ?, image_url = ?, is_active = ? WHERE id = ?`
    ).run(title, subtitle, ctaText, targetCategory, imageUrl, isActive, id);
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'banner_updated',
      targetType: 'banner',
      targetId: String(id),
      details: { title, isActive: isActive === 1 },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  app.delete('/api/admin/banners/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    if (req.body?.confirm !== true) {
      res.status(400).json({ error: 'Explicit confirmation is required before deleting a banner.' });
      return;
    }
    const banner = db.prepare(`SELECT id, title, image_url FROM banners WHERE id = ?`).get(id) as
      | { id: number; title: string; image_url: string }
      | undefined;
    if (!banner) {
      res.status(404).json({ error: 'Banner not found.' });
      return;
    }
    runInTransaction(() => {
      recordDeletedTombstone({
        entityType: 'banner',
        entityKey: getBannerTombstoneKey(banner.title, banner.image_url),
        entityName: banner.title,
        deletedBy: req.admin!.adminId,
      });
      db.prepare(`DELETE FROM banners WHERE id = ?`).run(id);
    });
    deleteLocalUploadIfUnreferenced(banner.image_url);
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'banner_deleted_permanently',
      targetType: 'banner',
      targetId: String(id),
      details: { title: banner.title },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // Admin Store Settings
  app.get('/api/admin/settings', requireAdmin, (_req, res) => {
    const rows = db.prepare(`SELECT key, value FROM store_settings`).all() as Array<{ key: string; value: string }>;
    const settings: Record<string, string> = {};
    for (const r of rows) {
      if (!INTERNAL_SETTING_KEYS.has(r.key)) settings[r.key] = r.value;
    }
    res.json({ settings, integrations: getIntegrationStatus(), r2Active: isR2Configured() });
  });

  app.put('/api/admin/settings', requireAdmin, (req: RequestWithAuth, res) => {
    const allowedKeys = [
      'store_name',
      'tagline',
      'shipping_charge',
      'free_shipping_above',
      'cod_enabled',
      'support_phone',
      'support_email',
    ];
    const upsert = db.prepare(
      `INSERT INTO store_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );
    runInTransaction(() => {
      for (const key of allowedKeys) {
        if (req.body?.[key] !== undefined) {
          upsert.run(key, String(req.body[key]).trim());
        }
      }
    });
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'store_settings_updated',
      targetType: 'settings',
      targetId: 'store_settings',
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  // Admin Backups, Recovery & Deleted Records Ledger
  app.get('/api/admin/backups', requireAdmin, (_req, res) => {
    const backups = listDatabaseBackups();
    const deletedRecords = db
      .prepare(
        `SELECT id, entity_type as entityType, entity_key as entityKey, entity_name as entityName,
                deleted_by as deletedBy, deleted_at as deletedAt
         FROM deleted_records ORDER BY deleted_at DESC, id DESC LIMIT 200`
      )
      .all();
    res.json({ backups, deletedRecords });
  });

  app.post('/api/admin/backups', requireAdmin, (req: RequestWithAuth, res) => {
    try {
      const backup = createDatabaseBackup({
        type: 'manual',
        actorId: req.admin!.adminId,
        isProtected: true,
      });
      writeAuditLog({
        actorType: 'admin',
        actorId: req.admin!.adminId,
        action: 'database_backup_created',
        targetType: 'backup',
        targetId: String(backup.id),
        details: { filename: backup.filename, summary: backup.summary },
        ipAddress: getClientIp(req),
      });
      res.status(201).json({ backup });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create backup.' });
    }
  });

  app.get('/api/admin/backups/:id/download', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare(`SELECT filename FROM database_backups WHERE id = ?`).get(id) as { filename: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    const safePath = resolveSafeBackupPath(row.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Backup file not found on disk.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(safePath)}"`);
    res.sendFile(safePath);
  });

  app.post('/api/admin/backups/:id/restore', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    if (req.body?.confirm !== true) {
      res.status(400).json({ error: 'Explicit confirmation is required before restoring a backup.' });
      return;
    }
    try {
      const result = restoreDatabaseFromBackup(id, req.admin!.adminId);
      writeAuditLog({
        actorType: 'admin',
        actorId: req.admin!.adminId,
        action: 'database_backup_restored',
        targetType: 'backup',
        targetId: String(id),
        details: result,
        ipAddress: getClientIp(req),
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.delete('/api/admin/backups/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    if (req.body?.confirm !== true) {
      res.status(400).json({ error: 'Explicit confirmation is required before removing a backup.' });
      return;
    }
    const row = db.prepare(`SELECT id, filename, backup_type, is_protected FROM database_backups WHERE id = ?`).get(id) as
      | { id: number; filename: string; backup_type: string; is_protected: number }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    if (row.backup_type === 'pre_restore' || row.is_protected === 1) {
      res.status(403).json({ error: 'Protected backups cannot be deleted to safeguard store data recovery.' });
      return;
    }
    const safePath = resolveSafeBackupPath(row.filename);
    if (safePath && fs.existsSync(safePath)) {
      fs.unlinkSync(safePath);
    }
    db.prepare(`DELETE FROM database_backups WHERE id = ?`).run(id);
    res.json({ ok: true });
  });

  // Admin Payments & Audit Logs
  app.get('/api/admin/payments', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT pr.id, o.order_number as orderNumber, c.full_name as customerName, pr.gateway,
                pr.gateway_order_id as gatewayOrderId, pr.gateway_payment_id as gatewayPaymentId,
                pr.amount, pr.currency, pr.status, pr.verified_signature as verifiedSignature, pr.created_at as createdAt
         FROM payment_records pr
         JOIN orders o ON o.id = pr.order_id
         JOIN customers c ON c.id = pr.customer_id
         ORDER BY pr.id DESC LIMIT 200`
      )
      .all();
    res.json({ payments: rows });
  });

  app.get('/api/admin/audit-logs', requireAdmin, (_req, res) => {
    const logs = db
      .prepare(`SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200`)
      .all();
    res.json({ logs });
  });

  // ================== ADMIN ENVIRONMENT & API SETTINGS (ZERO SECRET LEAKS) ==================
  function readSystemEnvMetaFromDb(): { dbMeta: Record<string, string>; lastUpdated: string | null } {
    const rows = db
      .prepare(`SELECT key, value FROM store_settings WHERE key = 'env_config_updated_at' OR key LIKE 'env_meta_%'`)
      .all() as Array<{ key: string; value: string }>;
    const dbMeta: Record<string, string> = {};
    let lastUpdated: string | null = null;
    for (const r of rows) {
      if (r.key === 'env_config_updated_at') {
        lastUpdated = r.value || null;
      } else {
        dbMeta[r.key] = r.value;
      }
    }
    return { dbMeta, lastUpdated };
  }

  function getEffectiveEnvValues(dbMeta: Record<string, string>): Record<string, string | undefined> {
    const out: Record<string, string | undefined> = {};
    for (const [key, def] of ENV_VAR_MAP.entries()) {
      const fromProcess = process.env[key]?.trim();
      if (fromProcess) {
        out[key] = fromProcess;
      } else if (!def.isSecret && dbMeta[`env_meta_${key}`]) {
        out[key] = dbMeta[`env_meta_${key}`];
      } else {
        out[key] = undefined;
      }
    }
    return out;
  }

  app.get('/api/admin/system/env', requireAdmin, (_req, res) => {
    const { dbMeta, lastUpdated } = readSystemEnvMetaFromDb();
    let dbHealth: { status: 'connected' | 'error'; configured: boolean; engine: string; message: string };
    try {
      const row = db.prepare(`SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table'`).get() as { c: number };
      dbHealth = {
        status: 'connected',
        configured: true,
        engine: 'SQLite (Local Preview) · Cloudflare D1 Compatible',
        message: `Database connected with ${row.c} tables active.`,
      };
    } catch {
      dbHealth = {
        status: 'error',
        configured: false,
        engine: 'SQLite',
        message: 'Unable to query database health.',
      };
    }

    const secretSyncAvailable = Boolean(process.env.CF_API_TOKEN?.trim() && process.env.CF_ACCOUNT_ID?.trim());
    const payload = buildEnvStatusPayload({
      runtime: 'node-sqlite',
      envValues: process.env,
      dbMeta,
      lastUpdated,
      dbHealth,
      secretSyncAvailable,
    });
    res.json(payload);
  });

  app.put('/api/admin/system/env', requireAdmin, async (req: RequestWithAuth, res) => {
    const rawUpdates = req.body?.updates;
    if (!rawUpdates || typeof rawUpdates !== 'object' || Array.isArray(rawUpdates)) {
      res.status(400).json({ error: 'Provide an "updates" object with configuration keys.' });
      return;
    }

    const entries = Object.entries(rawUpdates as Record<string, unknown>);
    if (entries.length === 0) {
      res.status(400).json({ error: 'No configuration changes submitted.' });
      return;
    }

    const updatedNonSecretKeys: string[] = [];
    const syncedSecretKeys: string[] = [];
    const secretSyncRequired: string[] = [];
    const secretErrors: Array<{ key: string; error: string }> = [];
    const validationErrors: string[] = [];

    const cfApiToken = process.env.CF_API_TOKEN?.trim() || '';
    const cfAccountId = process.env.CF_ACCOUNT_ID?.trim() || '';
    const cfWorkerName = process.env.CF_WORKER_NAME?.trim() || 'klassy-print';
    const canSyncSecrets = Boolean(cfApiToken && cfAccountId);

    for (const [rawKey, rawVal] of entries) {
      if (!ENV_VAR_MAP.has(rawKey)) {
        validationErrors.push(`Unsupported configuration key: ${rawKey}`);
        continue;
      }
      const key = rawKey as EnvVarKey;
      const strVal = String(rawVal ?? '');

      if (NON_SECRET_ENV_KEYS.has(key)) {
        const checked = validateNonSecretValue(key, strVal);
        if (!checked.ok) {
          validationErrors.push(checked.error || `Invalid value for ${key}.`);
          continue;
        }
        db.prepare(
          `INSERT INTO store_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
        ).run(`env_meta_${key}`, checked.normalized);
        updatedNonSecretKeys.push(key);
      } else if (SECRET_ENV_KEYS.has(key)) {
        const trimmed = strVal.trim();
        if (!trimmed) continue; // Ignore blank secret fields so admins can update other keys safely
        if (trimmed.length < 8) {
          validationErrors.push(`${key} appears too short to be a valid secret.`);
          continue;
        }
        if (!canSyncSecrets) {
          secretSyncRequired.push(key);
          continue;
        }
        const pushResult = await pushCloudflareWorkerSecret({
          cfApiToken,
          cfAccountId,
          workerName: cfWorkerName,
          secretName: key,
          secretValue: trimmed,
        });
        if (pushResult.ok) {
          syncedSecretKeys.push(key);
        } else {
          secretErrors.push({ key, error: pushResult.error || `Failed to sync ${key}.` });
        }
      }
    }

    if (validationErrors.length > 0) {
      res.status(400).json({ error: validationErrors[0], validationErrors });
      return;
    }

    const nowIso = new Date().toISOString();
    if (updatedNonSecretKeys.length > 0 || syncedSecretKeys.length > 0) {
      db.prepare(
        `INSERT INTO store_settings (key, value, updated_at) VALUES ('env_config_updated_at', ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      ).run(nowIso);
    }

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'env_config_updated',
      targetType: 'system_env',
      targetId: 'configuration',
      // Audit log records ONLY key names, NEVER secret values
      details: {
        updatedNonSecretKeys,
        syncedSecretKeys,
        secretSyncRequired,
        secretErrorKeys: secretErrors.map((e) => e.key),
      },
      ipAddress: getClientIp(req),
    });

    const { dbMeta, lastUpdated } = readSystemEnvMetaFromDb();
    const statusPayload = buildEnvStatusPayload({
      runtime: 'node-sqlite',
      envValues: process.env,
      dbMeta,
      lastUpdated,
      dbHealth: {
        status: 'connected',
        configured: true,
        engine: 'SQLite (Local Preview) · Cloudflare D1 Compatible',
        message: 'Database connected.',
      },
      secretSyncAvailable: canSyncSecrets,
    });

    res.status(secretErrors.length > 0 ? 502 : 200).json({
      ok: secretErrors.length === 0 && secretSyncRequired.length === 0,
      updatedNonSecretKeys,
      syncedSecretKeys,
      secretSyncRequired,
      secretErrors,
      wranglerCommands: secretSyncRequired.map((k) => `npx wrangler secret put ${k}`),
      lastUpdated,
      config: statusPayload,
    });
  });

  app.post('/api/admin/system/test-connection', requireAdmin, async (req: RequestWithAuth, res) => {
    const service = String(req.body?.service || '').toLowerCase();
    const allowedServices = ['api', 'database', 'r2', 'turnstile', 'otp'];
    if (!allowedServices.includes(service)) {
      res.status(400).json({ error: `Invalid service "${service}".` });
      return;
    }

    const { dbMeta } = readSystemEnvMetaFromDb();
    const effective = getEffectiveEnvValues(dbMeta);
    const start = Date.now();
    let result: { ok: boolean; latencyMs: number; message: string; httpStatus?: number };

    if (service === 'api') {
      result = {
        ok: true,
        latencyMs: Date.now() - start,
        message: 'Backend API endpoint responded cleanly and admin session is valid.',
      };
    } else if (service === 'database') {
      try {
        const countRow = db.prepare(`SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table'`).get() as { c: number };
        result = {
          ok: true,
          latencyMs: Date.now() - start,
          message: `Database connected cleanly (${countRow.c} tables verified, ${Date.now() - start}ms).`,
        };
      } catch {
        result = {
          ok: false,
          latencyMs: Date.now() - start,
          message: 'Database query failed during health check.',
        };
      }
    } else if (service === 'r2') {
      result = await testR2Connection(effective);
    } else if (service === 'turnstile') {
      result = await testTurnstileConnection(effective);
    } else {
      result = await testTwilioConnection(effective);
    }

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'system_connection_tested',
      targetType: 'system_service',
      targetId: service,
      details: { ok: result.ok, latencyMs: result.latencyMs },
      ipAddress: getClientIp(req),
    });

    res.json({
      service,
      testedAt: new Date().toISOString(),
      ...result,
    });
  });

  // ================== FESTIVAL MANAGER (PUBLIC + ADMIN + R2 BANNERS) ==================
  function loadFestivalCampaignById(id: number) {
    const row = db.prepare(`SELECT * FROM festival_campaigns WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const banners = (
      db
        .prepare(`SELECT * FROM festival_banners WHERE campaign_id = ? ORDER BY sort_order ASC, id ASC`)
        .all(id) as Array<Record<string, unknown>>
    ).map(mapFestivalBannerRow);
    return mapFestivalCampaignRow(row, banners);
  }

  app.get('/api/festivals/active', (_req, res) => {
    const nowMs = Date.now();
    const rows = db
      .prepare(
        `SELECT * FROM festival_campaigns
         WHERE is_enabled = 1 AND status = 'published'
         ORDER BY priority DESC, id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    for (const row of rows) {
      const startAt = row.start_at ? String(row.start_at) : null;
      const endAt = row.end_at ? String(row.end_at) : null;
      const state = computeCampaignState({ isEnabled: true, status: 'published', startAt, endAt }, nowMs);
      if (state === 'live') {
        const allBanners = (
          db
            .prepare(`SELECT * FROM festival_banners WHERE campaign_id = ? ORDER BY sort_order ASC, id ASC`)
            .all(Number(row.id)) as Array<Record<string, unknown>>
        ).map(mapFestivalBannerRow);
        const liveBanners = allBanners.filter((b) => isBannerLiveNow(b, nowMs));
        res.json({
          activeCampaign: mapFestivalCampaignRow(row, liveBanners),
          serverTime: new Date(nowMs).toISOString(),
        });
        return;
      }
    }

    res.json({ activeCampaign: null, serverTime: new Date(nowMs).toISOString() });
  });

  app.get('/api/admin/festivals', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(`SELECT * FROM festival_campaigns ORDER BY priority DESC, id DESC`)
      .all() as Array<Record<string, unknown>>;
    const campaigns = rows.map((row) => {
      const banners = (
        db
          .prepare(`SELECT * FROM festival_banners WHERE campaign_id = ? ORDER BY sort_order ASC, id ASC`)
          .all(Number(row.id)) as Array<Record<string, unknown>>
      ).map(mapFestivalBannerRow);
      return mapFestivalCampaignRow(row, banners);
    });
    res.json({ campaigns, r2Active: isR2Configured(), serverTime: new Date().toISOString() });
  });

  app.post('/api/admin/festivals/upload-banner', requireAdmin, upload.single('file'), async (req: RequestWithAuth, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Select a valid banner image file.' });
      return;
    }
    const ext = detectImageExtensionFromMagicBytes(file.buffer);
    if (!ext) {
      res.status(400).json({ error: 'Unsupported file type. Upload a valid JPG, PNG, WEBP, or GIF image (max 5MB).' });
      return;
    }
    const stored = await storeUploadedImage(file.buffer, ext, 'banners', UPLOADS_DIR);
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'festival_banner_uploaded',
      targetType: 'festival_banner_media',
      targetId: stored.key,
      details: { storageProvider: stored.storageProvider },
      ipAddress: getClientIp(req),
    });
    res.status(201).json({ url: stored.url, storageProvider: stored.storageProvider });
  });

  app.post('/api/admin/festivals', requireAdmin, (req: RequestWithAuth, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 120);
    if (!name) {
      res.status(400).json({ error: 'Campaign name is required.' });
      return;
    }
    const startAt = sanitizeIsoDateOrNull(b.startAt);
    const endAt = sanitizeIsoDateOrNull(b.endAt);
    if (startAt && endAt && Date.parse(endAt) <= Date.parse(startAt)) {
      res.status(400).json({ error: 'End date must be after the start date.' });
      return;
    }
    const status = b.status === 'published' || b.status === 'paused' ? b.status : 'draft';
    const info = db
      .prepare(
        `INSERT INTO festival_campaigns (
           name, preset_key, headline, subtitle, offer_line, cta_text, cta_link,
           theme_json, effects_json, start_at, end_at, countdown_target,
           show_countdown, is_enabled, status, priority
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name,
        String(b.presetKey || 'custom').trim().slice(0, 48),
        String(b.headline || name).trim().slice(0, 140),
        String(b.subtitle || '').trim().slice(0, 220),
        String(b.offerLine || '').trim().slice(0, 220),
        String(b.ctaText || 'Shop Now').trim().slice(0, 60),
        sanitizeBannerLink(b.ctaLink, '#catalog'),
        JSON.stringify(normalizeThemeConfig(b.theme)),
        JSON.stringify(normalizeEffectsConfig(b.effects)),
        startAt,
        endAt,
        sanitizeIsoDateOrNull(b.countdownTarget),
        b.showCountdown ? 1 : 0,
        b.isEnabled === false ? 0 : 1,
        status,
        Number.isFinite(Number(b.priority)) ? Number(b.priority) : 0
      );

    const newId = Number(info.lastInsertRowid);
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'festival_campaign_created',
      targetType: 'festival_campaign',
      targetId: String(newId),
      details: { name, presetKey: b.presetKey || 'custom', status },
      ipAddress: getClientIp(req),
    });
    res.status(201).json({ ok: true, campaign: loadFestivalCampaignById(newId) });
  });

  app.put('/api/admin/festivals/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM festival_campaigns WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Festival campaign not found.' });
      return;
    }
    const b = req.body || {};
    const name = String(b.name ?? existing.name).trim().slice(0, 120);
    if (!name) {
      res.status(400).json({ error: 'Campaign name cannot be empty.' });
      return;
    }
    const startAt = b.startAt !== undefined ? sanitizeIsoDateOrNull(b.startAt) : (existing.start_at ? String(existing.start_at) : null);
    const endAt = b.endAt !== undefined ? sanitizeIsoDateOrNull(b.endAt) : (existing.end_at ? String(existing.end_at) : null);
    if (startAt && endAt && Date.parse(endAt) <= Date.parse(startAt)) {
      res.status(400).json({ error: 'End date must be after the start date.' });
      return;
    }
    const status = b.status === 'draft' || b.status === 'published' || b.status === 'paused' ? b.status : String(existing.status);
    db.prepare(
      `UPDATE festival_campaigns
       SET name = ?, preset_key = ?, headline = ?, subtitle = ?, offer_line = ?, cta_text = ?, cta_link = ?,
           theme_json = ?, effects_json = ?, start_at = ?, end_at = ?, countdown_target = ?,
           show_countdown = ?, is_enabled = ?, status = ?, priority = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      name,
      String(b.presetKey ?? existing.preset_key).trim().slice(0, 48),
      String(b.headline ?? existing.headline).trim().slice(0, 140),
      String(b.subtitle ?? existing.subtitle).trim().slice(0, 220),
      String(b.offerLine ?? existing.offer_line).trim().slice(0, 220),
      String(b.ctaText ?? existing.cta_text).trim().slice(0, 60),
      sanitizeBannerLink(b.ctaLink ?? existing.cta_link, '#catalog'),
      JSON.stringify(normalizeThemeConfig(b.theme ?? JSON.parse(String(existing.theme_json || '{}')))),
      JSON.stringify(normalizeEffectsConfig(b.effects ?? JSON.parse(String(existing.effects_json || '{}')))),
      startAt,
      endAt,
      b.countdownTarget !== undefined
        ? sanitizeIsoDateOrNull(b.countdownTarget)
        : existing.countdown_target
          ? String(existing.countdown_target)
          : null,
      b.showCountdown !== undefined ? (b.showCountdown ? 1 : 0) : Number(existing.show_countdown || 0),
      b.isEnabled !== undefined ? (b.isEnabled ? 1 : 0) : Number(existing.is_enabled ?? 1),
      status,
      b.priority !== undefined && Number.isFinite(Number(b.priority)) ? Number(b.priority) : Number(existing.priority || 0),
      id
    );

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'festival_campaign_updated',
      targetType: 'festival_campaign',
      targetId: String(id),
      details: { name, status },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true, campaign: loadFestivalCampaignById(id) });
  });

  app.post('/api/admin/festivals/:id/toggle', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT id, name, is_enabled, status FROM festival_campaigns WHERE id = ?`).get(id) as
      | { id: number; name: string; is_enabled: number; status: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Festival campaign not found.' });
      return;
    }
    const nextEnabled = req.body?.isEnabled !== undefined ? (req.body.isEnabled ? 1 : 0) : existing.is_enabled === 1 ? 0 : 1;
    const nextStatus = nextEnabled === 1 && existing.status === 'paused' ? 'published' : existing.status;
    db.prepare(`UPDATE festival_campaigns SET is_enabled = ?, status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextEnabled,
      nextStatus,
      id
    );
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: nextEnabled === 1 ? 'festival_campaign_enabled' : 'festival_campaign_disabled',
      targetType: 'festival_campaign',
      targetId: String(id),
      details: { name: existing.name },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true, campaign: loadFestivalCampaignById(id) });
  });

  app.delete('/api/admin/festivals/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT id, name FROM festival_campaigns WHERE id = ?`).get(id) as
      | { id: number; name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Festival campaign not found.' });
      return;
    }
    const banners = db
      .prepare(`SELECT desktop_image_url, mobile_image_url FROM festival_banners WHERE campaign_id = ?`)
      .all(id) as Array<{ desktop_image_url: string; mobile_image_url: string }>;
    db.prepare(`DELETE FROM festival_campaigns WHERE id = ?`).run(id);
    for (const b of banners) {
      if (b.desktop_image_url) deleteLocalUploadIfUnreferenced(b.desktop_image_url);
      if (b.mobile_image_url) deleteLocalUploadIfUnreferenced(b.mobile_image_url);
    }
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'festival_campaign_deleted',
      targetType: 'festival_campaign',
      targetId: String(id),
      details: { name: existing.name },
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true, deletedId: id });
  });

  app.post('/api/admin/festivals/:id/banners', requireAdmin, (req: RequestWithAuth, res) => {
    const campaignId = Number(req.params.id);
    const exists = db.prepare(`SELECT id FROM festival_campaigns WHERE id = ?`).get(campaignId);
    if (!exists) {
      res.status(404).json({ error: 'Festival campaign not found.' });
      return;
    }
    const b = req.body || {};
    const desktopImageUrl = sanitizeImageUrl(String(b.desktopImageUrl || ''));
    const mobileImageUrl = sanitizeImageUrl(String(b.mobileImageUrl || ''));
    if (!desktopImageUrl && !mobileImageUrl) {
      res.status(400).json({ error: 'Upload or provide at least a desktop or mobile banner image.' });
      return;
    }
    const info = db
      .prepare(
        `INSERT INTO festival_banners (
           campaign_id, title, subtitle, desktop_image_url, mobile_image_url,
           cta_text, target_link, start_at, end_at, is_visible, sort_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        campaignId,
        String(b.title || '').trim().slice(0, 140),
        String(b.subtitle || '').trim().slice(0, 220),
        desktopImageUrl,
        mobileImageUrl,
        String(b.ctaText || 'Shop Now').trim().slice(0, 60),
        sanitizeBannerLink(b.targetLink, '#catalog'),
        sanitizeIsoDateOrNull(b.startAt),
        sanitizeIsoDateOrNull(b.endAt),
        b.isVisible === false ? 0 : 1,
        Number(b.sortOrder || 0)
      );
    res.status(201).json({ ok: true, bannerId: Number(info.lastInsertRowid), campaign: loadFestivalCampaignById(campaignId) });
  });

  app.put('/api/admin/festivals/banners/:bannerId', requireAdmin, (req: RequestWithAuth, res) => {
    const bannerId = Number(req.params.bannerId);
    const existing = db.prepare(`SELECT * FROM festival_banners WHERE id = ?`).get(bannerId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Festival banner not found.' });
      return;
    }
    const b = req.body || {};
    db.prepare(
      `UPDATE festival_banners
       SET title = ?, subtitle = ?, desktop_image_url = ?, mobile_image_url = ?,
           cta_text = ?, target_link = ?, start_at = ?, end_at = ?, is_visible = ?, sort_order = ?
       WHERE id = ?`
    ).run(
      String(b.title ?? existing.title).trim().slice(0, 140),
      String(b.subtitle ?? existing.subtitle).trim().slice(0, 220),
      b.desktopImageUrl !== undefined ? sanitizeImageUrl(String(b.desktopImageUrl)) : String(existing.desktop_image_url),
      b.mobileImageUrl !== undefined ? sanitizeImageUrl(String(b.mobileImageUrl)) : String(existing.mobile_image_url),
      String(b.ctaText ?? existing.cta_text).trim().slice(0, 60),
      sanitizeBannerLink(b.targetLink ?? existing.target_link, '#catalog'),
      b.startAt !== undefined ? sanitizeIsoDateOrNull(b.startAt) : existing.start_at ? String(existing.start_at) : null,
      b.endAt !== undefined ? sanitizeIsoDateOrNull(b.endAt) : existing.end_at ? String(existing.end_at) : null,
      b.isVisible !== undefined ? (b.isVisible ? 1 : 0) : Number(existing.is_visible ?? 1),
      b.sortOrder !== undefined ? Number(b.sortOrder || 0) : Number(existing.sort_order || 0),
      bannerId
    );
    res.json({ ok: true, campaign: loadFestivalCampaignById(Number(existing.campaign_id)) });
  });

  app.delete('/api/admin/festivals/banners/:bannerId', requireAdmin, (req: RequestWithAuth, res) => {
    const bannerId = Number(req.params.bannerId);
    const existing = db
      .prepare(`SELECT id, campaign_id, desktop_image_url, mobile_image_url FROM festival_banners WHERE id = ?`)
      .get(bannerId) as { id: number; campaign_id: number; desktop_image_url: string; mobile_image_url: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Festival banner not found.' });
      return;
    }
    db.prepare(`DELETE FROM festival_banners WHERE id = ?`).run(bannerId);
    if (existing.desktop_image_url) deleteLocalUploadIfUnreferenced(existing.desktop_image_url);
    if (existing.mobile_image_url) deleteLocalUploadIfUnreferenced(existing.mobile_image_url);
    res.json({ ok: true, campaign: loadFestivalCampaignById(existing.campaign_id) });
  });

  // ================== CUSTOMER ORDER DOCUMENTS (INVOICE / CHALLAN / RECEIPT) ==================
  app.get('/api/customer/orders/:orderNumber/documents', requireCustomer, (req: RequestWithAuth, res) => {
    const orderNumber = String(req.params.orderNumber || '').trim();
    const order = db
      .prepare(`SELECT id, order_number, customer_id, payment_status FROM orders WHERE order_number = ? AND customer_id = ?`)
      .get(orderNumber, req.customer!.id) as { id: number; order_number: string; customer_id: number; payment_status: string } | undefined;

    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const invRow = db.prepare(`SELECT * FROM order_invoices WHERE order_id = ?`).get(order.id) as Record<string, unknown> | undefined;
    const chalRow = db.prepare(`SELECT * FROM delivery_challans WHERE order_id = ?`).get(order.id) as Record<string, unknown> | undefined;
    const recRow =
      order.payment_status === 'paid'
        ? (db.prepare(`SELECT * FROM payment_receipts WHERE order_id = ?`).get(order.id) as Record<string, unknown> | undefined)
        : undefined;

    const maskDocAddress = (addr: Record<string, unknown>) => {
      const mobile = typeof addr.mobile === 'string' ? maskMobile(addr.mobile) : typeof addr.mobileMasked === 'string' ? addr.mobileMasked : '';
      return { ...addr, mobile, mobileMasked: mobile };
    };

    const invoice = invRow
      ? (() => {
          const m = mapInvoiceRow(invRow);
          return { ...m, customerMobile: maskMobile(m.customerMobile), customerAddress: maskDocAddress(m.customerAddress) };
        })()
      : null;
    const challan = chalRow
      ? (() => {
          const m = mapChallanRow(chalRow);
          return {
            ...m,
            customerMobile: maskMobile(m.customerMobile),
            deliveryPersonMobile: m.deliveryPersonMobile ? maskMobile(m.deliveryPersonMobile) : '',
            deliveryAddress: maskDocAddress(m.deliveryAddress),
          };
        })()
      : null;
    const receipt = recRow
      ? (() => {
          const m = mapReceiptRow(recRow);
          return { ...m, customerMobile: maskMobile(m.customerMobile) };
        })()
      : null;

    res.json({
      invoice,
      challan,
      receipt,
      billingSettings: getBillingSettings(),
    });
  });

  // ================== ADMIN BILLING, INVOICES, CHALLANS & RECEIPTS ==================
  app.get('/api/admin/billing/settings', requireAdmin, (_req, res) => {
    res.json({ settings: getBillingSettings() });
  });

  app.put('/api/admin/billing/settings', requireAdmin, (req: RequestWithAuth, res) => {
    const body = req.body || {};
    const cur = getBillingSettings();
    const shopName = String(body.shopName ?? cur.shopName).trim().slice(0, 120) || 'Klassy Print';
    const tagline = String(body.tagline ?? cur.tagline).trim().slice(0, 180);
    const ownerName = String(body.ownerName ?? cur.ownerName).trim().slice(0, 120) || 'Khushboo Gupta';
    const contactPhone = String(body.contactPhone ?? cur.contactPhone).trim().slice(0, 40);
    const contactEmail = String(body.contactEmail ?? cur.contactEmail).trim().slice(0, 120);
    const shopAddress = String(body.shopAddress ?? cur.shopAddress).trim().slice(0, 400);
    const gstNumber = String(body.gstNumber ?? cur.gstNumber).trim().toUpperCase().slice(0, 30);
    const cleanPrefix = (v: unknown, fb: string) =>
      String(v ?? fb).replace(/[^A-Z0-9-]/gi, '').toUpperCase().slice(0, 12) || fb;
    const invoicePrefix = cleanPrefix(body.invoicePrefix, cur.invoicePrefix || 'INV-KP');
    const challanPrefix = cleanPrefix(body.challanPrefix, cur.challanPrefix || 'DLV-KP');
    const receiptPrefix = cleanPrefix(body.receiptPrefix, cur.receiptPrefix || 'RCP-KP');
    const termsText = String(body.termsText ?? cur.termsText).trim().slice(0, 800);
    const logoUrl = body.logoUrl !== undefined ? (body.logoUrl ? sanitizeImageUrl(String(body.logoUrl)) || '' : '') : cur.logoUrl;
    const signatureUrl = body.signatureUrl !== undefined ? (body.signatureUrl ? sanitizeImageUrl(String(body.signatureUrl)) || '' : '') : cur.signatureUrl;
    const stampUrl = body.stampUrl !== undefined ? (body.stampUrl ? sanitizeImageUrl(String(body.stampUrl)) || '' : '') : cur.stampUrl;

    db.prepare(
      `UPDATE billing_settings
       SET shop_name = ?, tagline = ?, owner_name = ?, contact_phone = ?, contact_email = ?,
           shop_address = ?, gst_number = ?, invoice_prefix = ?, challan_prefix = ?, receipt_prefix = ?,
           terms_text = ?, logo_url = ?, signature_url = ?, stamp_url = ?, updated_at = datetime('now')
       WHERE id = 1`
    ).run(
      shopName,
      tagline,
      ownerName,
      contactPhone,
      contactEmail,
      shopAddress,
      gstNumber,
      invoicePrefix,
      challanPrefix,
      receiptPrefix,
      termsText,
      logoUrl,
      signatureUrl,
      stampUrl
    );

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'billing_settings_updated',
      targetType: 'billing_settings',
      targetId: '1',
      details: { shopName, ownerName, invoicePrefix, challanPrefix, receiptPrefix },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, settings: getBillingSettings() });
  });

  app.post('/api/admin/billing/upload-asset', requireAdmin, upload.single('file'), async (req: RequestWithAuth, res) => {
    const assetType = String(req.body?.assetType || '').trim();
    const colMap: Record<string, string> = {
      logo: 'logo_url',
      signature: 'signature_url',
      stamp: 'stamp_url',
    };
    const column = colMap[assetType];
    if (!column) {
      res.status(400).json({ error: 'Invalid assetType. Must be logo, signature, or stamp.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select an image file to upload.' });
      return;
    }
    const brandAsset = assetType === 'logo' ? detectBrandAssetFromBuffer(file.buffer, file.originalname) : null;
    const ext = brandAsset ? brandAsset.ext : detectImageExtensionFromMagicBytes(file.buffer);
    if (!ext) {
      res.status(400).json({
        error:
          assetType === 'logo'
            ? 'Unsupported file type. Upload a valid PNG, JPG, JPEG, WEBP, or safe SVG image (max 5MB).'
            : 'Unsupported file type. Upload a valid JPG, PNG, WEBP, or GIF image (max 5MB).',
      });
      return;
    }
    const stored = await storeUploadedImage(
      brandAsset ? brandAsset.buffer : file.buffer,
      ext,
      assetType === 'logo' ? 'brand-assets' : 'billing-assets',
      UPLOADS_DIR
    );
    db.prepare(`UPDATE billing_settings SET ${column} = ?, updated_at = datetime('now') WHERE id = 1`).run(stored.url);
    if (assetType === 'logo') {
      // Keep central brand invoice logo synced!
      db.prepare(`UPDATE brand_settings SET invoice_logo_url = ?, version = version + 1, updated_at = datetime('now') WHERE id = 1`).run(
        stored.url
      );
    }

    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'billing_asset_uploaded',
      targetType: 'billing_settings',
      targetId: assetType,
      details: { assetType, url: stored.url },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, assetType, url: stored.url, settings: getBillingSettings(), brand: getBrandSettings() });
  });

  app.get('/api/admin/invoices', requireAdmin, (_req, res) => {
    const invoiceRows = db.prepare(`SELECT * FROM order_invoices ORDER BY id DESC LIMIT 500`).all() as Array<Record<string, unknown>>;
    const challanRows = db.prepare(`SELECT * FROM delivery_challans ORDER BY id DESC LIMIT 500`).all() as Array<Record<string, unknown>>;
    const receiptRows = db.prepare(`SELECT * FROM payment_receipts ORDER BY id DESC LIMIT 500`).all() as Array<Record<string, unknown>>;

    const orderRows = db
      .prepare(
        `SELECT o.id, o.order_number as orderNumber, o.status, o.payment_method as paymentMethod,
                o.payment_status as paymentStatus, o.total_amount as totalAmount, o.created_at as createdAt,
                c.full_name as customerName, c.mobile as customerMobile,
                oi.invoice_number as invoiceNumber,
                dc.delivery_number as deliveryNumber,
                pr.receipt_number as receiptNumber
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         LEFT JOIN order_invoices oi ON oi.order_id = o.id
         LEFT JOIN delivery_challans dc ON dc.order_id = o.id
         LEFT JOIN payment_receipts pr ON pr.order_id = o.id
         ORDER BY o.id DESC LIMIT 500`
      )
      .all() as Array<Record<string, unknown>>;

    const orders = orderRows.map((o) => ({
      id: Number(o.id),
      orderNumber: String(o.orderNumber),
      status: String(o.status),
      paymentMethod: String(o.paymentMethod),
      paymentStatus: String(o.paymentStatus),
      totalAmount: Number(o.totalAmount || 0),
      createdAt: String(o.createdAt),
      customerName: String(o.customerName),
      customerMobile: String(o.customerMobile),
      hasInvoice: Boolean(o.invoiceNumber),
      hasChallan: Boolean(o.deliveryNumber),
      hasReceipt: Boolean(o.receiptNumber),
      invoiceNumber: o.invoiceNumber ? String(o.invoiceNumber) : '',
      deliveryNumber: o.deliveryNumber ? String(o.deliveryNumber) : '',
      receiptNumber: o.receiptNumber ? String(o.receiptNumber) : '',
    }));

    res.json({
      invoices: invoiceRows.map(mapInvoiceRow),
      challans: challanRows.map(mapChallanRow),
      receipts: receiptRows.map(mapReceiptRow),
      orders,
      billingSettings: getBillingSettings(),
    });
  });

  app.post('/api/admin/invoices/generate/:orderId', requireAdmin, (req: RequestWithAuth, res) => {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const type = String(req.body?.type || 'all');
    if (!['invoice', 'challan', 'receipt', 'all'].includes(type)) {
      res.status(400).json({ error: 'Invalid document type.' });
      return;
    }

    try {
      const result: Record<string, unknown> = { ok: true };
      if (type === 'invoice' || type === 'all') {
        result.invoice = createCustomerInvoiceForOrder(orderId);
      }
      if (type === 'challan' || type === 'all') {
        result.challan = createDeliveryChallanForOrder(orderId);
      }
      if (type === 'receipt') {
        // Explicit receipt generation strictly requires confirmed payment
        result.receipt = createPaymentReceiptForOrder(orderId, { requireConfirmed: true });
      } else if (type === 'all') {
        const ord = db.prepare(`SELECT payment_status FROM orders WHERE id = ?`).get(orderId) as { payment_status: string } | undefined;
        if (ord?.payment_status === 'paid') {
          result.receipt = createPaymentReceiptForOrder(orderId, { requireConfirmed: true });
        } else {
          result.receiptSkipped = true;
        }
      }

      writeAuditLog({
        actorType: 'admin',
        actorId: req.admin!.adminId,
        action: 'billing_doc_generated',
        targetType: 'order',
        targetId: String(orderId),
        details: { type },
        ipAddress: getClientIp(req),
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not generate document.' });
    }
  });

  app.put('/api/admin/invoices/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM order_invoices WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Customer invoice not found.' });
      return;
    }
    const body = req.body || {};
    const curAddr = (() => {
      try {
        return JSON.parse(String(existing.customer_address_json || '{}')) as Record<string, unknown>;
      } catch {
        return {};
      }
    })();
    const invoiceDate = String(body.invoiceDate ?? existing.invoice_date).trim().slice(0, 20) || String(existing.invoice_date);
    const customerName = String(body.customerName ?? existing.customer_name).trim().slice(0, 120);
    const customerMobile = String(body.customerMobile ?? existing.customer_mobile).trim().slice(0, 30);
    if (!customerName || !customerMobile) {
      res.status(400).json({ error: 'Customer name and mobile number are required.' });
      return;
    }
    const customerAddress =
      body.customerAddress && typeof body.customerAddress === 'object' ? { ...curAddr, ...body.customerAddress } : curAddr;
    const notes = String(body.notes ?? existing.notes).trim().slice(0, 800);
    const allowedPay = ['pending', 'cod_pending', 'paid', 'failed', 'refunded'];
    const paymentStatus = allowedPay.includes(body.paymentStatus) ? String(body.paymentStatus) : String(existing.payment_status);

    runInTransaction(() => {
      db.prepare(
        `UPDATE order_invoices
         SET invoice_date = ?, customer_name = ?, customer_mobile = ?, customer_address_json = ?,
             payment_status = ?, notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(invoiceDate, customerName, customerMobile, JSON.stringify(customerAddress), paymentStatus, notes, id);

      if (paymentStatus !== String(existing.payment_status)) {
        db.prepare(`UPDATE orders SET payment_status = ?, updated_at = datetime('now') WHERE id = ?`).run(
          paymentStatus,
          Number(existing.order_id)
        );
      }
    });

    if (paymentStatus === 'paid') {
      syncOrderStatusToDocuments(Number(existing.order_id));
    }

    const updated = db.prepare(`SELECT * FROM order_invoices WHERE id = ?`).get(id) as Record<string, unknown>;
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'invoice_updated',
      targetType: 'order_invoice',
      targetId: String(existing.invoice_number),
      details: { paymentStatus, invoiceDate },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, invoice: mapInvoiceRow(updated) });
  });

  app.put('/api/admin/challans/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM delivery_challans WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Delivery challan not found.' });
      return;
    }
    const body = req.body || {};
    const curAddr = (() => {
      try {
        return JSON.parse(String(existing.delivery_address_json || '{}')) as Record<string, unknown>;
      } catch {
        return {};
      }
    })();
    const orderDate = String(body.orderDate ?? existing.order_date).trim().slice(0, 20) || String(existing.order_date);
    const deliveryDate = String(body.deliveryDate ?? existing.delivery_date).trim().slice(0, 20);
    const allowedStatuses = ['placed', 'printing', 'quality_check', 'shipped', 'out_for_delivery', 'delivered', 'cancelled', 'refunded'];
    const deliveryStatus = allowedStatuses.includes(body.deliveryStatus) ? String(body.deliveryStatus) : String(existing.delivery_status);
    const deliveryPersonName = String(body.deliveryPersonName ?? existing.delivery_person_name).trim().slice(0, 120);
    const deliveryPersonMobile = String(body.deliveryPersonMobile ?? existing.delivery_person_mobile).trim().slice(0, 30);
    const customerName = String(body.customerName ?? existing.customer_name).trim().slice(0, 120);
    const customerMobile = String(body.customerMobile ?? existing.customer_mobile).trim().slice(0, 30);
    if (!customerName || !customerMobile) {
      res.status(400).json({ error: 'Customer name and mobile number are required.' });
      return;
    }
    const deliveryAddress =
      body.deliveryAddress && typeof body.deliveryAddress === 'object' ? { ...curAddr, ...body.deliveryAddress } : curAddr;
    const notes = String(body.notes ?? existing.notes).trim().slice(0, 800);

    db.prepare(
      `UPDATE delivery_challans
       SET order_date = ?, delivery_date = ?, delivery_status = ?, delivery_person_name = ?, delivery_person_mobile = ?,
           customer_name = ?, customer_mobile = ?, delivery_address_json = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      orderDate,
      deliveryDate,
      deliveryStatus,
      deliveryPersonName,
      deliveryPersonMobile,
      customerName,
      customerMobile,
      JSON.stringify(deliveryAddress),
      notes,
      id
    );

    const updated = db.prepare(`SELECT * FROM delivery_challans WHERE id = ?`).get(id) as Record<string, unknown>;
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'challan_updated',
      targetType: 'delivery_challan',
      targetId: String(existing.delivery_number),
      details: { deliveryStatus, deliveryPersonName, deliveryDate },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, challan: mapChallanRow(updated) });
  });

  app.put('/api/admin/receipts/:id', requireAdmin, (req: RequestWithAuth, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM payment_receipts WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Payment receipt not found.' });
      return;
    }
    const body = req.body || {};
    const totalBill = Number(existing.total_bill_amount || 0);
    const rawPaid = body.paidAmount !== undefined ? Number(body.paidAmount) : Number(existing.paid_amount || 0);
    if (!Number.isFinite(rawPaid) || rawPaid < 0 || rawPaid > totalBill) {
      res.status(400).json({ error: `Paid amount must be between 0 and ₹${totalBill.toLocaleString('en-IN')}.` });
      return;
    }
    const remaining = Math.max(0, Number((totalBill - rawPaid).toFixed(2)));
    const paymentDate = String(body.paymentDate ?? existing.payment_date).trim().slice(0, 20) || String(existing.payment_date);
    const paymentMethod = String(body.paymentMethod ?? existing.payment_method).trim().slice(0, 40);
    const transactionRef = String(body.transactionRef ?? existing.transaction_ref).trim().slice(0, 120);
    const notes = String(body.notes ?? existing.notes).trim().slice(0, 800);
    const paymentStatus = rawPaid <= 0 ? 'pending' : remaining === 0 ? 'paid' : 'partial';

    db.prepare(
      `UPDATE payment_receipts
       SET payment_date = ?, paid_amount = ?, remaining_balance = ?, payment_method = ?,
           payment_status = ?, transaction_ref = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(paymentDate, rawPaid, remaining, paymentMethod, paymentStatus, transactionRef, notes, id);

    const updated = db.prepare(`SELECT * FROM payment_receipts WHERE id = ?`).get(id) as Record<string, unknown>;
    writeAuditLog({
      actorType: 'admin',
      actorId: req.admin!.adminId,
      action: 'receipt_updated',
      targetType: 'payment_receipt',
      targetId: String(existing.receipt_number),
      details: { paidAmount: rawPaid, remainingBalance: remaining, paymentStatus },
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, receipt: mapReceiptRow(updated) });
  });

  // Return JSON 404 for unknown /api routes instead of falling through to SPA index.html
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `API endpoint not found: ${req.method.toUpperCase()} /api${req.path}` });
  });

  // ================== VITE DEV OR PRODUCTION STATIC ==================
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist/index.html'));

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Klassy Print server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Klassy Print server:', err);
  process.exit(1);
});
