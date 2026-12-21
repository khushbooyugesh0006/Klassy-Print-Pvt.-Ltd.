import { db } from './db.ts';

export type BrandLogoSlot =
  | 'mainLogo'
  | 'darkLogo'
  | 'lightLogo'
  | 'squareLogo'
  | 'mobileLogo'
  | 'favicon'
  | 'invoiceLogo'
  | 'adminLogo';

export const BRAND_SLOT_TO_COLUMN: Record<BrandLogoSlot, string> = {
  mainLogo: 'main_logo_url',
  darkLogo: 'dark_logo_url',
  lightLogo: 'light_logo_url',
  squareLogo: 'square_logo_url',
  mobileLogo: 'mobile_logo_url',
  favicon: 'favicon_url',
  invoiceLogo: 'invoice_logo_url',
  adminLogo: 'admin_logo_url',
};

export interface BrandSettingsRow {
  brandName: string;
  brandTagline: string;
  mainLogoUrl: string;
  darkLogoUrl: string;
  lightLogoUrl: string;
  squareLogoUrl: string;
  mobileLogoUrl: string;
  faviconUrl: string;
  invoiceLogoUrl: string;
  adminLogoUrl: string;
  showLogo: boolean;
  showWordmark: boolean;
  logoWidth: number;
  logoHeight: number;
  mobileLogoWidth: number;
  mobileLogoHeight: number;
  logoAlignment: 'left' | 'center' | 'right';
  version: number;
  updatedAt: string;
}

export function initBrandSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS brand_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      brand_name TEXT NOT NULL DEFAULT 'Klassy Print',
      brand_tagline TEXT NOT NULL DEFAULT 'Personalized Printing & Custom Gifts Studio',
      main_logo_url TEXT NOT NULL DEFAULT '',
      dark_logo_url TEXT NOT NULL DEFAULT '',
      light_logo_url TEXT NOT NULL DEFAULT '',
      square_logo_url TEXT NOT NULL DEFAULT '',
      mobile_logo_url TEXT NOT NULL DEFAULT '',
      favicon_url TEXT NOT NULL DEFAULT '',
      invoice_logo_url TEXT NOT NULL DEFAULT '',
      admin_logo_url TEXT NOT NULL DEFAULT '',
      show_logo INTEGER NOT NULL DEFAULT 1,
      show_wordmark INTEGER NOT NULL DEFAULT 1,
      logo_width INTEGER NOT NULL DEFAULT 150,
      logo_height INTEGER NOT NULL DEFAULT 36,
      mobile_logo_width INTEGER NOT NULL DEFAULT 120,
      mobile_logo_height INTEGER NOT NULL DEFAULT 32,
      logo_alignment TEXT NOT NULL DEFAULT 'left',
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Seed singleton row once without overwriting existing custom brand data
  const billingLogo =
    (db.prepare(`SELECT logo_url FROM billing_settings WHERE id = 1`).get() as { logo_url?: string } | undefined)
      ?.logo_url || '';
  const storeName =
    (db.prepare(`SELECT value FROM store_settings WHERE key = 'store_name'`).get() as { value?: string } | undefined)
      ?.value || 'Klassy Print';

  db.prepare(
    `INSERT OR IGNORE INTO brand_settings (id, brand_name, invoice_logo_url)
     VALUES (1, ?, ?)`
  ).run(storeName, billingLogo);
}

export function getBrandSettings(): BrandSettingsRow {
  const row = db.prepare(`SELECT * FROM brand_settings WHERE id = 1`).get() as Record<string, unknown> | undefined;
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

export function withVersionQuery(url: string, version: number): string {
  if (!url) return '';
  if (url.startsWith('data:')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${version}`;
}

export function renderDefaultBrandIconSvg(size = 192): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="${size}" height="${size}">
  <rect x="0" y="0" width="120" height="120" rx="28" fill="#0F1115"/>
  <path d="M37.5 31.5H51.6V57.3L75.3 31.5H92.4L66.3 59.4L93.6 88.5H75.9L55.2 65.1L51.6 69V88.5H37.5V31.5Z" fill="#FFFFFF"/>
  <polygon points="88.5,28.5 97.5,37.5 88.5,46.5 79.5,37.5" fill="#DC2626"/>
</svg>`;
}

export function escapeHtmlServer(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOrderEmailHtml(params: {
  brand: BrandSettingsRow;
  baseUrl: string;
  orderNumber: string;
  customerName: string;
  totalAmount: number;
  paymentStatus: string;
  supportEmail: string;
  supportPhone: string;
}): string {
  const { brand, baseUrl, orderNumber, customerName, totalAmount, paymentStatus, supportEmail, supportPhone } = params;
  const rawLogo = brand.invoiceLogoUrl || brand.lightLogoUrl || brand.mainLogoUrl || brand.darkLogoUrl;
  const logoSrc = rawLogo
    ? rawLogo.startsWith('http')
      ? withVersionQuery(rawLogo, brand.version)
      : `${baseUrl.replace(/\/$/, '')}${withVersionQuery(rawLogo, brand.version)}`
    : `${baseUrl.replace(/\/$/, '')}/api/brand/default-icon.svg?v=${brand.version}`;

  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#F5F6F8;font-family:Arial,Helvetica,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
    <tr>
      <td style="background:#0D0E12;padding:24px 28px;text-align:center;">
        <img src="${escapeHtmlServer(logoSrc)}" alt="${escapeHtmlServer(brand.brandName)}" style="max-height:48px;max-width:200px;object-fit:contain;display:inline-block;margin-bottom:8px;" />
        <div style="color:#FFFFFF;font-size:20px;font-weight:700;">${escapeHtmlServer(brand.brandName)}</div>
        <div style="color:#CBD5E1;font-size:12px;margin-top:4px;">${escapeHtmlServer(brand.brandTagline)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <h2 style="margin:0 0 8px;font-size:18px;color:#0F172A;">Thank you for your order, ${escapeHtmlServer(customerName)}!</h2>
        <p style="margin:0 0 18px;font-size:13px;color:#475569;">We have received your custom gift order and our studio is preparing it carefully.</p>
        <table width="100%" cellspacing="0" cellpadding="10" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;font-size:13px;">
          <tr><td style="color:#64748B;">Order ID</td><td align="right" style="font-weight:700;">${escapeHtmlServer(orderNumber)}</td></tr>
          <tr><td style="color:#64748B;">Total Amount</td><td align="right" style="font-weight:700;">&#8377;${Number(totalAmount || 0).toLocaleString('en-IN')}</td></tr>
          <tr><td style="color:#64748B;">Payment Status</td><td align="right" style="font-weight:700;text-transform:uppercase;">${escapeHtmlServer(paymentStatus.replace(/_/g, ' '))}</td></tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="background:#F8FAFC;padding:16px 28px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;text-align:center;">
        ${escapeHtmlServer(brand.brandName)} &bull; ${escapeHtmlServer(supportPhone)} &bull; ${escapeHtmlServer(supportEmail)}
      </td>
    </tr>
  </table>
</body>
</html>`;
}
