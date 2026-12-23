import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
export const DB_PATH = path.resolve(DATA_DIR, 'klassyprint.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = FULL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // transaction already closed
    }
    throw err;
  }
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      selling_price REAL NOT NULL,
      original_price REAL NOT NULL,
      discount_percent INTEGER NOT NULL DEFAULT 0,
      stock_qty INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      is_demo INTEGER NOT NULL DEFAULT 0,
      rating REAL NOT NULL DEFAULT 4.8,
      review_count INTEGER NOT NULL DEFAULT 24,
      custom_text_enabled INTEGER NOT NULL DEFAULT 1,
      custom_photo_enabled INTEGER NOT NULL DEFAULT 1,
      dimensions TEXT NOT NULL DEFAULT '',
      material TEXT NOT NULL DEFAULT '',
      delivery_info TEXT NOT NULL DEFAULT 'Dispatched in 24-48 hours after proof check',
      idempotency_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_main INTEGER NOT NULL DEFAULT 0,
      caption TEXT NOT NULL DEFAULT '',
      storage_provider TEXT NOT NULL DEFAULT 'local',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS deleted_demo_products (
      sku TEXT PRIMARY KEY,
      product_name TEXT NOT NULL,
      deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_by TEXT NOT NULL DEFAULT 'admin'
    );

    CREATE TABLE IF NOT EXISTS deleted_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      entity_name TEXT NOT NULL DEFAULT '',
      deleted_by TEXT NOT NULL DEFAULT 'admin',
      deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(entity_type, entity_key)
    );

    CREATE TABLE IF NOT EXISTS database_backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL UNIQUE,
      backup_type TEXT NOT NULL DEFAULT 'manual',
      is_protected INTEGER NOT NULL DEFAULT 1,
      summary_json TEXT NOT NULL DEFAULT '{}',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      mobile TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      otp_verified INTEGER NOT NULL DEFAULT 0,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mobile TEXT NOT NULL,
      purpose TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'sms',
      otp_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      verified_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customer_sessions (
      token_hash TEXT PRIMARY KEY,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id TEXT NOT NULL,
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_credentials (
      admin_id TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      label TEXT NOT NULL DEFAULT 'Home',
      recipient_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      line1 TEXT NOT NULL,
      line2 TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pincode TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wishlists (
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (customer_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      discount_type TEXT NOT NULL DEFAULT 'percent',
      discount_value REAL NOT NULL,
      min_order_amount REAL NOT NULL DEFAULT 0,
      max_discount REAL NOT NULL DEFAULT 0,
      usage_limit INTEGER NOT NULL DEFAULT 1000,
      used_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      cta_text TEXT NOT NULL DEFAULT 'Shop Now',
      target_category TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      status TEXT NOT NULL DEFAULT 'placed',
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'pending',
      subtotal REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      shipping_charge REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      coupon_code TEXT NOT NULL DEFAULT '',
      shipping_address_json TEXT NOT NULL,
      delivery_partner TEXT NOT NULL DEFAULT 'Klassy Express',
      tracking_code TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      sku TEXT NOT NULL,
      image_url TEXT NOT NULL,
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL,
      custom_text TEXT NOT NULL DEFAULT '',
      custom_image_url TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS payment_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      customer_id INTEGER NOT NULL REFERENCES customers(id),
      gateway TEXT NOT NULL,
      gateway_order_id TEXT NOT NULL DEFAULT '',
      gateway_payment_id TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL,
      verified_signature INTEGER NOT NULL DEFAULT 0,
      raw_meta_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_type TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS festival_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      preset_key TEXT NOT NULL DEFAULT 'custom',
      headline TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      offer_line TEXT NOT NULL DEFAULT '',
      cta_text TEXT NOT NULL DEFAULT 'Shop Now',
      cta_link TEXT NOT NULL DEFAULT '#catalog',
      theme_json TEXT NOT NULL DEFAULT '{}',
      effects_json TEXT NOT NULL DEFAULT '{}',
      start_at TEXT,
      end_at TEXT,
      countdown_target TEXT,
      show_countdown INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft',
      priority INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS festival_banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL REFERENCES festival_campaigns(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      desktop_image_url TEXT NOT NULL DEFAULT '',
      mobile_image_url TEXT NOT NULL DEFAULT '',
      cta_text TEXT NOT NULL DEFAULT 'Shop Now',
      target_link TEXT NOT NULL DEFAULT '#catalog',
      start_at TEXT,
      end_at TEXT,
      is_visible INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_festival_campaigns_active
      ON festival_campaigns(is_enabled, status, start_at, end_at);
    CREATE INDEX IF NOT EXISTS idx_festival_banners_campaign
      ON festival_banners(campaign_id, is_visible, sort_order ASC);
  `);

  // Safe non-destructive migration for existing databases
  const productCols = db.prepare(`PRAGMA table_info(products)`).all() as Array<{ name: string }>;
  if (!productCols.some((c) => c.name === 'idempotency_key')) {
    db.exec(`ALTER TABLE products ADD COLUMN idempotency_key TEXT`);
  }
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_products_idempotency_key ON products(idempotency_key) WHERE idempotency_key IS NOT NULL`
  );

  // Sync any existing deleted_demo_products rows into deleted_records without overwriting timestamps
  const existingDeletedDemo = db
    .prepare(`SELECT sku, product_name, deleted_by, deleted_at FROM deleted_demo_products`)
    .all() as Array<{ sku: string; product_name: string; deleted_by: string; deleted_at: string }>;
  const syncTombstone = db.prepare(`
    INSERT OR IGNORE INTO deleted_records (entity_type, entity_key, entity_name, deleted_by, deleted_at)
    VALUES ('product', ?, ?, ?, ?)
  `);
  for (const row of existingDeletedDemo) {
    syncTombstone.run(row.sku.toUpperCase(), row.product_name, row.deleted_by || 'admin', row.deleted_at);
  }
}

export type TombstoneEntityType = 'product' | 'category' | 'banner' | 'coupon';

export function recordDeletedTombstone(params: {
  entityType: TombstoneEntityType;
  entityKey: string;
  entityName: string;
  deletedBy?: string;
}): void {
  const normalizedKey = String(params.entityKey || '').trim().toUpperCase();
  if (!normalizedKey) return;
  db.prepare(`
    INSERT INTO deleted_records (entity_type, entity_key, entity_name, deleted_by, deleted_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(entity_type, entity_key) DO UPDATE SET
      entity_name = excluded.entity_name,
      deleted_by = excluded.deleted_by,
      deleted_at = datetime('now')
  `).run(params.entityType, normalizedKey, String(params.entityName || '').slice(0, 200), params.deletedBy || 'admin');
}

export function isRecordDeleted(entityType: TombstoneEntityType, entityKey: string): boolean {
  const normalizedKey = String(entityKey || '').trim().toUpperCase();
  if (!normalizedKey) return false;
  const row = db
    .prepare(`SELECT 1 FROM deleted_records WHERE entity_type = ? AND entity_key = ?`)
    .get(entityType, normalizedKey);
  return Boolean(row);
}

export function getBannerTombstoneKey(title: string, imageUrl: string): string {
  return `${title.trim().toLowerCase()}::${imageUrl.trim()}`.slice(0, 240).toUpperCase();
}

const REQUIRED_CATEGORIES = [
  { name: 'Personalized Photo Frames', slug: 'personalized-photo-frames', desc: 'Walnut, acrylic, and gallery photo frames customized with your memories.' },
  { name: 'Customized Mugs', slug: 'customized-mugs', desc: 'Vibrant 300 DPI ceramic mugs printed edge-to-edge.' },
  { name: 'Magic Mugs', slug: 'magic-mugs', desc: 'Heat-reactive matte mugs that reveal your photo when hot liquid is poured.' },
  { name: 'Customized T-Shirts', slug: 'customized-t-shirts', desc: '240 GSM combed cotton tees with crisp DTF and sublimation prints.' },
  { name: 'Photo Cushions', slug: 'photo-cushions', desc: 'Plush velvet & canvas cushions printed with full-bleed photos.' },
  { name: 'Personalized Keychains', slug: 'personalized-keychains', desc: 'Laser-engraved metal, walnut, and photo acrylic keychains.' },
  { name: 'LED Photo Frames', slug: 'led-photo-frames', desc: 'Warm-backlit acrylic & wooden LED frames for desks and bedside.' },
  { name: 'Birthday Gifts', slug: 'birthday-gifts', desc: 'Thoughtful milestone keepsakes customized for birthdays.' },
  { name: 'Wedding Gifts', slug: 'wedding-gifts', desc: 'Heirloom frames, monogrammed boxes, and couple keepsakes.' },
  { name: 'Anniversary Gifts', slug: 'anniversary-gifts', desc: 'Romantic custom portraits, date plaques, and memory hampers.' },
  { name: 'Mobile Covers', slug: 'mobile-covers', desc: 'Impact-resistant matte & glass custom printed smartphone cases.' },
  { name: 'Photo Printing', slug: 'photo-printing', desc: 'Archival matte, lustre, and polaroid photo print packs.' },
  { name: 'Corporate Gifts', slug: 'corporate-gifts', desc: 'Branded welcome kits, engraved pens, and custom office stationery.' },
  { name: 'Customized Name Gifts', slug: 'customized-name-gifts', desc: 'Engraved brass nameplates, monogrammed journals, and custom name art.' },
];

interface DemoProductSeed {
  sku: string;
  name: string;
  slug: string;
  categorySlug: string;
  description: string;
  sellingPrice: number;
  originalPrice: number;
  stockQty: number;
  rating: number;
  reviewCount: number;
  dimensions: string;
  material: string;
  heroPhoto: string;
}

const HERO_IMG = '/src/assets/images/hero_klassy_print_1797363480298.jpg';
const FRAME_IMG = '/src/assets/images/prod_photo_frame_1797363480200.jpg';
const MUG_IMG = '/src/assets/images/prod_custom_mug_1797363481674.jpg';
const TSHIRT_CUSHION_IMG = '/src/assets/images/prod_tshirt_cushion_1797363482300.jpg';
const KEYCHAIN_COVER_IMG = '/src/assets/images/prod_keychain_cover_1797363481859.jpg';
const HAMPER_IMG = '/src/assets/images/prod_gift_hamper_1797363480902.jpg';

const DEMO_PRODUCTS: DemoProductSeed[] = [
  {
    sku: 'KP-FRM-001',
    name: 'Walnut Heritage Engraved Photo Frame',
    slug: 'walnut-heritage-engraved-photo-frame',
    categorySlug: 'personalized-photo-frames',
    description: 'Hand-finished American walnut wooden frame with archival HD lustre photo print and precision laser-engraved names or dates on the border.',
    sellingPrice: 899,
    originalPrice: 1299,
    stockQty: 48,
    rating: 4.9,
    reviewCount: 184,
    dimensions: '8 x 10 in (Desk & Wall Mount)',
    material: 'Solid Walnut & Anti-Glare Glass',
    heroPhoto: HERO_IMG,
  },
  {
    sku: 'KP-LED-002',
    name: 'Warm Aura Acrylic LED Photo Frame',
    slug: 'warm-aura-acrylic-led-photo-frame',
    categorySlug: 'led-photo-frames',
    description: 'Crystal-clear 8mm optical acrylic portrait slab seated in an engraved walnut LED base with dimmable warm ambient glow.',
    sellingPrice: 1199,
    originalPrice: 1699,
    stockQty: 36,
    rating: 4.9,
    reviewCount: 142,
    dimensions: '7 x 9 in · USB-C Powered',
    material: 'Optical Acrylic & Walnut Base',
    heroPhoto: FRAME_IMG,
  },
  {
    sku: 'KP-MUG-003',
    name: 'Botanical Full-Wrap Ceramic Photo Mug',
    slug: 'botanical-full-wrap-ceramic-photo-mug',
    categorySlug: 'customized-mugs',
    description: '350ml AAA-grade glossy ceramic mug featuring fade-proof 300 DPI edge-to-edge sublimation printing. Microwave and dishwasher safe.',
    sellingPrice: 399,
    originalPrice: 599,
    stockQty: 120,
    rating: 4.8,
    reviewCount: 310,
    dimensions: '350 ml · 9.5 cm Height',
    material: 'AAA Grade Gloss Ceramic',
    heroPhoto: MUG_IMG,
  },
  {
    sku: 'KP-MAG-004',
    name: 'Heat-Reveal Matte Black Magic Mug',
    slug: 'heat-reveal-matte-black-magic-mug',
    categorySlug: 'magic-mugs',
    description: 'Sleek matte black thermochromic ceramic mug that transforms before your eyes when filled with hot tea or coffee to reveal your hidden photo.',
    sellingPrice: 499,
    originalPrice: 749,
    stockQty: 95,
    rating: 4.9,
    reviewCount: 276,
    dimensions: '330 ml · Color-Changing Coat',
    material: 'Thermochromic Ceramic',
    heroPhoto: MUG_IMG,
  },
  {
    sku: 'KP-TEE-005',
    name: 'Heavyweight 240 GSM Custom Printed Tee',
    slug: 'heavyweight-240-gsm-custom-printed-tee',
    categorySlug: 'customized-t-shirts',
    description: 'Breathable 100% combed ring-spun cotton t-shirt printed with crack-resistant DTF ink for crisp custom artwork, team logos, or photo graphics.',
    sellingPrice: 699,
    originalPrice: 999,
    stockQty: 84,
    rating: 4.8,
    reviewCount: 163,
    dimensions: 'S, M, L, XL, XXL Unisex Fit',
    material: '240 GSM Combed Cotton',
    heroPhoto: TSHIRT_CUSHION_IMG,
  },
  {
    sku: 'KP-CSH-006',
    name: 'Plush Satin Photo Memory Cushion',
    slug: 'plush-satin-photo-memory-cushion',
    categorySlug: 'photo-cushions',
    description: 'Ultra-soft micro-velvet cushion with concealed zipper and vacuum-packed microfiber filler, printed edge-to-edge with your favorite portrait.',
    sellingPrice: 549,
    originalPrice: 799,
    stockQty: 62,
    rating: 4.7,
    reviewCount: 128,
    dimensions: '16 x 16 in with Filler',
    material: 'Micro-Velvet & Polyfill',
    heroPhoto: TSHIRT_CUSHION_IMG,
  },
  {
    sku: 'KP-KEY-007',
    name: 'Brushed Steel & Walnut Engraved Keychain',
    slug: 'brushed-steel-walnut-engraved-keychain',
    categorySlug: 'personalized-keychains',
    description: 'Precision fiber-laser engraved stainless steel and walnut tag finished with genuine leather strap and solid split keyring.',
    sellingPrice: 299,
    originalPrice: 449,
    stockQty: 150,
    rating: 4.8,
    reviewCount: 215,
    dimensions: '6.5 x 2.4 cm Tag',
    material: '304 Steel & Walnut Wood',
    heroPhoto: KEYCHAIN_COVER_IMG,
  },
  {
    sku: 'KP-COV-008',
    name: 'Matte Topographic Custom Name Phone Case',
    slug: 'matte-topographic-custom-name-phone-case',
    categorySlug: 'mobile-covers',
    description: 'Shock-absorbing polycarbonate back cover with raised camera lip and custom UV-cured name or photo print. Available for 90+ phone models.',
    sellingPrice: 449,
    originalPrice: 699,
    stockQty: 110,
    rating: 4.8,
    reviewCount: 194,
    dimensions: 'Slim 1.4mm Protective Profile',
    material: 'Polycarbonate & Soft TPU Rim',
    heroPhoto: KEYCHAIN_COVER_IMG,
  },
  {
    sku: 'KP-BDY-009',
    name: 'Milestone Birthday Keepsake Gift Box',
    slug: 'milestone-birthday-keepsake-gift-box',
    categorySlug: 'birthday-gifts',
    description: 'Curated birthday gift hamper with a personalized portrait frame, monogrammed ceramic mug, and custom birthday message card in a ribbon box.',
    sellingPrice: 1499,
    originalPrice: 1999,
    stockQty: 40,
    rating: 4.9,
    reviewCount: 112,
    dimensions: '30 x 22 x 10 cm Box',
    material: 'Multi-Item Gift Curated Set',
    heroPhoto: HERO_IMG,
  },
  {
    sku: 'KP-WED-010',
    name: 'Royal Couple Wedding Keepsake Hamper',
    slug: 'royal-couple-wedding-keepsake-hamper',
    categorySlug: 'wedding-gifts',
    description: 'Heirloom wedding presentation box featuring an engraved crystal block, monogrammed vegan-leather journal, metallic pen, and custom photo card.',
    sellingPrice: 2299,
    originalPrice: 2999,
    stockQty: 28,
    rating: 5.0,
    reviewCount: 89,
    dimensions: '34 x 25 x 9 cm Rigid Box',
    material: 'Leatherette, Crystal & Brass',
    heroPhoto: HAMPER_IMG,
  },
  {
    sku: 'KP-ANN-011',
    name: 'Anniversary Est. Year Illuminated Plaque',
    slug: 'anniversary-est-year-illuminated-plaque',
    categorySlug: 'anniversary-gifts',
    description: 'Celebrate milestones with a backlit couple portrait plaque custom engraved with both names and your establishing anniversary date.',
    sellingPrice: 1299,
    originalPrice: 1799,
    stockQty: 45,
    rating: 4.9,
    reviewCount: 151,
    dimensions: '8 x 10 in Illuminated Slab',
    material: 'Cast Acrylic & Hard Maple',
    heroPhoto: FRAME_IMG,
  },
  {
    sku: 'KP-PRT-012',
    name: 'Archival 24-Pack Retro Polaroid Photo Prints',
    slug: 'archival-24-pack-retro-polaroid-photo-prints',
    categorySlug: 'photo-printing',
    description: 'Set of 24 museum-grade 300 GSM textured cotton-rag retro photo prints with optional custom captions beneath each frame.',
    sellingPrice: 349,
    originalPrice: 499,
    stockQty: 200,
    rating: 4.8,
    reviewCount: 267,
    dimensions: '3.5 x 4.25 in Each (24 Prints)',
    material: '300 GSM Archival Lustre Paper',
    heroPhoto: HERO_IMG,
  },
  {
    sku: 'KP-CRP-013',
    name: 'Executive Branded Corporate Welcome Kit',
    slug: 'executive-branded-corporate-welcome-kit',
    categorySlug: 'corporate-gifts',
    description: 'Custom embossed notebook, laser-engraved metal rollerball pen, crystal desk paperweight, and welcome card tailored with employee names and company logo.',
    sellingPrice: 1899,
    originalPrice: 2499,
    stockQty: 75,
    rating: 4.9,
    reviewCount: 94,
    dimensions: '32 x 24 x 8 cm Presentation Box',
    material: 'Vegan Leather, Anodized Aluminum',
    heroPhoto: HAMPER_IMG,
  },
  {
    sku: 'KP-NAM-014',
    name: 'Engraved Brass & Walnut Desk Nameplate',
    slug: 'engraved-brass-walnut-desk-nameplate',
    categorySlug: 'customized-name-gifts',
    description: 'Architectural beveled solid walnut block paired with a brushed satin-brass plate deeply engraved with your custom name, title, or monogram.',
    sellingPrice: 999,
    originalPrice: 1399,
    stockQty: 55,
    rating: 4.9,
    reviewCount: 137,
    dimensions: '20 x 9 x 4 cm Desk Block',
    material: 'Brushed Brass & Solid Walnut',
    heroPhoto: KEYCHAIN_COVER_IMG,
  },
];

export const INTERNAL_SETTING_KEYS = new Set([
  'demo_initial_seed_done',
  'categories_initial_seed_done',
  'coupons_initial_seed_done',
  'banners_v2_seeded',
  'env_config_updated_at',
  'env_meta_VITE_API_BASE_URL',
  'env_meta_ALLOWED_ORIGINS',
  'env_meta_R2_ACCOUNT_ID',
  'env_meta_R2_BUCKET_NAME',
  'env_meta_R2_PUBLIC_URL',
  'env_meta_TURNSTILE_SITE_KEY',
  'env_meta_TWILIO_PHONE_NUMBER',
]);

export function seedDatabase(): void {
  // 1. Seed 14 Categories strictly ONCE and respect deleted_records tombstones
  const catSeedFlag = db
    .prepare(`SELECT value FROM store_settings WHERE key = 'categories_initial_seed_done'`)
    .get() as { value: string } | undefined;
  const existingCatCount = (db.prepare(`SELECT COUNT(*) as c FROM categories`).get() as { c: number }).c;

  if (catSeedFlag?.value !== '1') {
    const insertCat = db.prepare(`
      INSERT OR IGNORE INTO categories (name, slug, description, sort_order, is_active)
      VALUES (?, ?, ?, ?, 1)
    `);
    REQUIRED_CATEGORIES.forEach((cat, idx) => {
      if (isRecordDeleted('category', cat.slug)) return;
      insertCat.run(cat.name, cat.slug, cat.desc, idx + 1);
    });
    db.prepare(`INSERT OR IGNORE INTO store_settings (key, value) VALUES ('categories_initial_seed_done', '1')`).run();
  } else if (existingCatCount === 0) {
    // Admin intentionally deleted all categories — never auto-recreate them
  }

  // 2. Default store settings
  const defaultSettings: Record<string, string> = {
    store_name: 'Klassy Print',
    tagline: 'Crafted Memories, Printed with Precision',
    shipping_charge: '79',
    free_shipping_above: '999',
    cod_enabled: '1',
    support_phone: '+91 92960 42661',
    support_email: 'support@klassyprint.in',
  };
  const upsertSetting = db.prepare(`
    INSERT OR IGNORE INTO store_settings (key, value) VALUES (?, ?)
  `);
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }

  // 3. Seed demo coupons strictly ONCE and never recreate deleted coupons
  const couponSeedFlag = db
    .prepare(`SELECT value FROM store_settings WHERE key = 'coupons_initial_seed_done'`)
    .get() as { value: string } | undefined;
  if (couponSeedFlag?.value !== '1') {
    const couponCount = (db.prepare(`SELECT COUNT(*) as c FROM coupons`).get() as { c: number }).c;
    if (couponCount === 0) {
      const insertCoupon = db.prepare(`
        INSERT OR IGNORE INTO coupons (code, description, discount_type, discount_value, min_order_amount, max_discount, usage_limit, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `);
      if (!isRecordDeleted('coupon', 'KLASSY10')) {
        insertCoupon.run('KLASSY10', '10% off on personalized gifts above ₹599', 'percent', 10, 599, 400, 5000);
      }
      if (!isRecordDeleted('coupon', 'GIFT150')) {
        insertCoupon.run('GIFT150', 'Flat ₹150 off on orders above ₹1,299', 'flat', 150, 1299, 150, 2000);
      }
    }
    db.prepare(`INSERT OR IGNORE INTO store_settings (key, value) VALUES ('coupons_initial_seed_done', '1')`).run();
  }

  // 4. Seed banners strictly ONCE (4 slides for Hero Banner Slider) and respect tombstones
  const bannersV2Flag = db
    .prepare(`SELECT value FROM store_settings WHERE key = 'banners_v2_seeded'`)
    .get() as { value: string } | undefined;
  if (bannersV2Flag?.value !== '1') {
    const insertBanner = db.prepare(`
      INSERT INTO banners (title, subtitle, cta_text, target_category, image_url, is_active, sort_order)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `);
    const bannerCount = (db.prepare(`SELECT COUNT(*) as c FROM banners`).get() as { c: number }).c;
    const initialSlides = [
      ...(bannerCount === 0
        ? [
            {
              title: 'Custom Gifts Crafted to Keep',
              subtitle:
                'Upload your photos or custom names — walnut frames, magic mugs, LED plaques & luxury hampers shipped fast.',
              cta: 'Explore Gifts',
              cat: '',
              img: HERO_IMG,
              sort: 1,
            },
            {
              title: 'Corporate & Wedding Editions',
              subtitle: 'Bespoke monogrammed gift boxes with precision engraving and velvet presentation.',
              cta: 'Shop Hampers',
              cat: 'corporate-gifts',
              img: HAMPER_IMG,
              sort: 2,
            },
          ]
        : []),
      {
        title: 'Illuminated LED & Walnut Frames',
        subtitle: 'Backlit optical acrylic and hand-finished walnut frames personalized with your portraits.',
        cta: 'Shop LED Frames',
        cat: 'led-photo-frames',
        img: FRAME_IMG,
        sort: 3,
      },
      {
        title: 'Magic Mugs & Photo Cushions',
        subtitle: 'Heat-reveal ceramic mugs and plush satin cushions printed in 300 DPI archival color.',
        cta: 'Shop Magic Mugs',
        cat: 'magic-mugs',
        img: MUG_IMG,
        sort: 4,
      },
    ];
    for (const s of initialSlides) {
      if (isRecordDeleted('banner', getBannerTombstoneKey(s.title, s.img))) continue;
      insertBanner.run(s.title, s.subtitle, s.cta, s.cat, s.img, s.sort);
    }
    db.prepare(`INSERT OR IGNORE INTO store_settings (key, value) VALUES ('banners_v2_seeded', '1')`).run();
  }

  // 5. CRITICAL: Seed Demo Products strictly ONCE while respecting deleted_demo_products & deleted_records!
  const seededFlag = db
    .prepare(`SELECT value FROM store_settings WHERE key = 'demo_initial_seed_done'`)
    .get() as { value: string } | undefined;

  if (seededFlag?.value !== '1') {
    const findCategory = db.prepare(`SELECT id FROM categories WHERE slug = ?`);
    const checkDeletedDemo = db.prepare(`SELECT sku FROM deleted_demo_products WHERE sku = ?`);
    const checkExistingProduct = db.prepare(`SELECT id FROM products WHERE sku = ?`);
    const insertProduct = db.prepare(`
      INSERT INTO products (
        sku, name, slug, description, category_id, selling_price, original_price,
        discount_percent, stock_qty, status, is_demo, rating, review_count,
        custom_text_enabled, custom_photo_enabled, dimensions, material
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, 1, 1, ?, ?)
    `);
    const insertImage = db.prepare(`
      INSERT INTO product_images (product_id, image_url, sort_order, is_main, caption, storage_provider)
      VALUES (?, ?, ?, ?, ?, 'asset')
    `);

    for (const prod of DEMO_PRODUCTS) {
      if (checkDeletedDemo.get(prod.sku) || isRecordDeleted('product', prod.sku)) {
        continue;
      }
      if (checkExistingProduct.get(prod.sku)) {
        continue;
      }
      const catRow = findCategory.get(prod.categorySlug) as { id: number } | undefined;
      if (!catRow) continue;

      const discountPct = Math.round(((prod.originalPrice - prod.sellingPrice) / prod.originalPrice) * 100);
      const info = insertProduct.run(
        prod.sku,
        prod.name,
        prod.slug,
        prod.description,
        catRow.id,
        prod.sellingPrice,
        prod.originalPrice,
        discountPct,
        prod.stockQty,
        prod.rating,
        prod.reviewCount,
        prod.dimensions,
        prod.material
      );
      const productId = Number(info.lastInsertRowid);

      const captions = [
        'Studio Hero View',
        'Side & Edge Finish',
        '300 DPI Print Macro',
        'Custom Text & Photo Zone',
        'Signature Gift Packaging',
        'Exact Dimensions & Care',
        'Celebration Gifting View',
      ];
      insertImage.run(productId, prod.heroPhoto, 0, 1, captions[0]);
      for (let v = 2; v <= 7; v++) {
        insertImage.run(productId, `/api/demo-media/${encodeURIComponent(prod.sku)}/${v}.svg`, v - 1, 0, captions[v - 1]);
      }
    }

    db.prepare(`INSERT OR IGNORE INTO store_settings (key, value) VALUES ('demo_initial_seed_done', '1')`).run();
  }
}

export function resolveSafeBackupPath(filename: string): string | null {
  const base = path.basename(String(filename || ''));
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(base)) return null;
  const resolved = path.resolve(BACKUPS_DIR, base);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) return null;
  return resolved;
}

export interface BackupRecord {
  id: number;
  filename: string;
  backupType: 'auto' | 'manual' | 'pre_restore';
  isProtected: boolean;
  summary: Record<string, number>;
  sizeBytes: number;
  createdBy: string;
  createdAt: string;
}

interface BackupSnapshotPayload {
  version: number;
  createdAt: string;
  backupType: string;
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  productImages: Array<Record<string, unknown>>;
  deletedDemoProducts: Array<Record<string, unknown>>;
  deletedRecords: Array<Record<string, unknown>>;
  coupons: Array<Record<string, unknown>>;
  banners: Array<Record<string, unknown>>;
  storeSettings: Array<{ key: string; value: string }>;
}

function mapBackupRow(row: Record<string, unknown>): BackupRecord {
  let summary: Record<string, number> = {};
  try {
    summary = JSON.parse(String(row.summary_json || '{}'));
  } catch {
    summary = {};
  }
  return {
    id: Number(row.id),
    filename: String(row.filename),
    backupType: (String(row.backup_type || 'manual') as 'auto' | 'manual' | 'pre_restore'),
    isProtected: Number(row.is_protected) === 1,
    summary,
    sizeBytes: Number(row.size_bytes || 0),
    createdBy: String(row.created_by || 'admin'),
    createdAt: String(row.created_at || ''),
  };
}

export function listDatabaseBackups(): BackupRecord[] {
  const rows = db
    .prepare(`SELECT * FROM database_backups ORDER BY id DESC LIMIT 100`)
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapBackupRow);
}

export function createDatabaseBackup(options: {
  type?: 'auto' | 'manual' | 'pre_restore';
  actorId?: string;
  isProtected?: boolean;
}): BackupRecord {
  const backupType = options.type || 'manual';
  const actorId = options.actorId || 'admin';
  const isProtected = options.isProtected !== false ? 1 : 0;

  fs.mkdirSync(BACKUPS_DIR, { recursive: true });

  const categories = db.prepare(`SELECT * FROM categories ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const products = db
    .prepare(
      `SELECT p.*, c.slug as category_slug FROM products p JOIN categories c ON c.id = p.category_id ORDER BY p.id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  const productImages = db
    .prepare(
      `SELECT pi.*, p.sku as product_sku FROM product_images pi JOIN products p ON p.id = pi.product_id ORDER BY pi.product_id ASC, pi.sort_order ASC, pi.id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  const deletedDemoProducts = db
    .prepare(`SELECT sku, product_name, deleted_by, deleted_at FROM deleted_demo_products ORDER BY deleted_at ASC`)
    .all() as Array<Record<string, unknown>>;
  const deletedRecords = db
    .prepare(`SELECT entity_type, entity_key, entity_name, deleted_by, deleted_at FROM deleted_records ORDER BY id ASC`)
    .all() as Array<Record<string, unknown>>;
  const coupons = db.prepare(`SELECT * FROM coupons ORDER BY id ASC`).all() as Array<Record<string, unknown>>;
  const banners = db.prepare(`SELECT * FROM banners ORDER BY sort_order ASC, id ASC`).all() as Array<Record<string, unknown>>;
  const storeSettings = db
    .prepare(`SELECT key, value FROM store_settings ORDER BY key ASC`)
    .all() as Array<{ key: string; value: string }>;

  const payload: BackupSnapshotPayload = {
    version: 1,
    createdAt: new Date().toISOString(),
    backupType,
    categories,
    products,
    productImages,
    deletedDemoProducts,
    deletedRecords,
    coupons,
    banners,
    storeSettings,
  };

  const summary = {
    products: products.length,
    categories: categories.length,
    images: productImages.length,
    coupons: coupons.length,
    banners: banners.length,
    deletedTombstones: deletedRecords.length,
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = crypto.randomBytes(3).toString('hex');
  const filename = `klassyprint-${backupType}-${stamp}-${suffix}.json`;
  const targetPath = resolveSafeBackupPath(filename);
  if (!targetPath) {
    throw new Error('Unable to resolve safe backup destination path.');
  }

  const serialized = JSON.stringify(payload, null, 2);
  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, targetPath);
  const stat = fs.statSync(targetPath);

  const info = db
    .prepare(
      `INSERT INTO database_backups (filename, backup_type, is_protected, summary_json, size_bytes, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(filename, backupType, isProtected, JSON.stringify(summary), stat.size, actorId);

  const row = db.prepare(`SELECT * FROM database_backups WHERE id = ?`).get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapBackupRow(row);
}

export function ensureDailyAutoBackup(): void {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const existing = db
      .prepare(`SELECT id FROM database_backups WHERE backup_type = 'auto' AND substr(created_at, 1, 10) = ? LIMIT 1`)
      .get(today);
    if (!existing) {
      createDatabaseBackup({ type: 'auto', actorId: 'system', isProtected: true });
    }
  } catch (err) {
    console.error('Auto backup warning:', err);
  }
}

export function restoreDatabaseFromBackup(backupId: number, actorId: string): {
  preRestoreBackupId: number;
  restored: Record<string, number>;
  skippedDeleted: Record<string, number>;
  alreadyPresent: Record<string, number>;
} {
  const row = db.prepare(`SELECT * FROM database_backups WHERE id = ?`).get(backupId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error('Backup record not found.');
  }
  const safePath = resolveSafeBackupPath(String(row.filename));
  if (!safePath || !fs.existsSync(safePath)) {
    throw new Error('Backup file is missing on disk.');
  }

  const raw = fs.readFileSync(safePath, 'utf8');
  const snapshot = JSON.parse(raw) as BackupSnapshotPayload;
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.products) || !Array.isArray(snapshot.categories)) {
    throw new Error('Backup file is corrupted or invalid.');
  }

  // Always create a safety backup BEFORE restoring
  const safetyBackup = createDatabaseBackup({ type: 'pre_restore', actorId, isProtected: true });

  const restored = { categories: 0, products: 0, images: 0, coupons: 0, banners: 0, settings: 0 };
  const skippedDeleted = { categories: 0, products: 0, coupons: 0, banners: 0 };
  const alreadyPresent = { categories: 0, products: 0, coupons: 0, banners: 0 };

  runInTransaction(() => {
    // 1. Preserve ALL existing tombstones AND merge tombstones recorded inside the backup
    const insertDemoTombstone = db.prepare(
      `INSERT OR IGNORE INTO deleted_demo_products (sku, product_name, deleted_by, deleted_at) VALUES (?, ?, ?, ?)`
    );
    const insertTombstone = db.prepare(
      `INSERT OR IGNORE INTO deleted_records (entity_type, entity_key, entity_name, deleted_by, deleted_at) VALUES (?, ?, ?, ?, ?)`
    );
    for (const d of snapshot.deletedDemoProducts || []) {
      insertDemoTombstone.run(
        String(d.sku || '').toUpperCase(),
        String(d.product_name || ''),
        String(d.deleted_by || actorId),
        String(d.deleted_at || new Date().toISOString())
      );
      insertTombstone.run(
        'product',
        String(d.sku || '').toUpperCase(),
        String(d.product_name || ''),
        String(d.deleted_by || actorId),
        String(d.deleted_at || new Date().toISOString())
      );
    }
    for (const d of snapshot.deletedRecords || []) {
      insertTombstone.run(
        String(d.entity_type || ''),
        String(d.entity_key || '').toUpperCase(),
        String(d.entity_name || ''),
        String(d.deleted_by || actorId),
        String(d.deleted_at || new Date().toISOString())
      );
    }

    // 2. Restore missing non-deleted categories (never resurrect deleted ones, never overwrite existing)
    const findCatBySlug = db.prepare(`SELECT id FROM categories WHERE slug = ?`);
    const insertCat = db.prepare(
      `INSERT INTO categories (name, slug, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?)`
    );
    for (const c of snapshot.categories) {
      const slug = String(c.slug || '').trim().toLowerCase();
      if (!slug) continue;
      if (isRecordDeleted('category', slug)) {
        skippedDeleted.categories += 1;
        continue;
      }
      if (findCatBySlug.get(slug)) {
        alreadyPresent.categories += 1;
        continue;
      }
      try {
        insertCat.run(
          String(c.name || slug),
          slug,
          String(c.description || ''),
          Number(c.sort_order ?? 99),
          Number(c.is_active ?? 1)
        );
        restored.categories += 1;
      } catch {
        alreadyPresent.categories += 1;
      }
    }

    // 3. Restore missing non-deleted products & their images (never overwrite newer existing edits)
    const findProdBySku = db.prepare(`SELECT id FROM products WHERE sku = ?`);
    const checkDemoDeleted = db.prepare(`SELECT 1 FROM deleted_demo_products WHERE sku = ?`);
    const insertProd = db.prepare(`
      INSERT INTO products (
        sku, name, slug, description, category_id, selling_price, original_price,
        discount_percent, stock_qty, status, is_demo, rating, review_count,
        custom_text_enabled, custom_photo_enabled, dimensions, material, delivery_info, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertImg = db.prepare(`
      INSERT INTO product_images (product_id, image_url, sort_order, is_main, caption, storage_provider)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const imagesBySku = new Map<string, Array<Record<string, unknown>>>();
    for (const img of snapshot.productImages || []) {
      const skuKey = String(img.product_sku || '').toUpperCase();
      if (!skuKey) continue;
      const list = imagesBySku.get(skuKey) || [];
      list.push(img);
      imagesBySku.set(skuKey, list);
    }

    for (const p of snapshot.products) {
      const sku = String(p.sku || '').trim().toUpperCase();
      if (!sku) continue;
      if (checkDemoDeleted.get(sku) || isRecordDeleted('product', sku)) {
        skippedDeleted.products += 1;
        continue;
      }
      if (findProdBySku.get(sku)) {
        alreadyPresent.products += 1;
        continue;
      }
      const catSlug = String(p.category_slug || '');
      const catRow = catSlug ? (findCatBySlug.get(catSlug) as { id: number } | undefined) : undefined;
      const fallbackCat = catRow || (db.prepare(`SELECT id FROM categories ORDER BY id ASC LIMIT 1`).get() as { id: number } | undefined);
      if (!fallbackCat) continue;

      let slug = String(p.slug || `${sku.toLowerCase()}`).trim();
      const slugTaken = db.prepare(`SELECT 1 FROM products WHERE slug = ?`).get(slug);
      if (slugTaken) {
        slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
      }

      const prodInfo = insertProd.run(
        sku,
        String(p.name || sku),
        slug,
        String(p.description || ''),
        fallbackCat.id,
        Number(p.selling_price || 0),
        Number(p.original_price || p.selling_price || 0),
        Number(p.discount_percent || 0),
        Number(p.stock_qty || 0),
        String(p.status || 'active'),
        Number(p.is_demo || 0),
        Number(p.rating || 4.8),
        Number(p.review_count || 0),
        Number(p.custom_text_enabled ?? 1),
        Number(p.custom_photo_enabled ?? 1),
        String(p.dimensions || ''),
        String(p.material || ''),
        String(p.delivery_info || 'Dispatched in 24-48 hours after proof check'),
        p.idempotency_key ? String(p.idempotency_key) : null
      );
      const newProductId = Number(prodInfo.lastInsertRowid);
      restored.products += 1;

      const imgs = imagesBySku.get(sku) || [];
      for (const img of imgs) {
        insertImg.run(
          newProductId,
          String(img.image_url || ''),
          Number(img.sort_order ?? 0),
          Number(img.is_main ?? 0),
          String(img.caption || ''),
          String(img.storage_provider || 'local')
        );
        restored.images += 1;
      }
    }

    // 4. Restore missing non-deleted coupons
    const findCoupon = db.prepare(`SELECT id FROM coupons WHERE code = ?`);
    const insertCoupon = db.prepare(`
      INSERT INTO coupons (code, description, discount_type, discount_value, min_order_amount, max_discount, usage_limit, used_count, is_active, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const cp of snapshot.coupons || []) {
      const code = String(cp.code || '').trim().toUpperCase();
      if (!code) continue;
      if (isRecordDeleted('coupon', code)) {
        skippedDeleted.coupons += 1;
        continue;
      }
      if (findCoupon.get(code)) {
        alreadyPresent.coupons += 1;
        continue;
      }
      insertCoupon.run(
        code,
        String(cp.description || ''),
        String(cp.discount_type || 'percent'),
        Number(cp.discount_value || 0),
        Number(cp.min_order_amount || 0),
        Number(cp.max_discount || 0),
        Number(cp.usage_limit || 1000),
        Number(cp.used_count || 0),
        Number(cp.is_active ?? 1),
        cp.expires_at ? String(cp.expires_at) : null
      );
      restored.coupons += 1;
    }

    // 5. Restore missing non-deleted banners
    const findBanner = db.prepare(`SELECT id FROM banners WHERE lower(title) = lower(?) AND image_url = ?`);
    const insertBanner = db.prepare(`
      INSERT INTO banners (title, subtitle, cta_text, target_category, image_url, is_active, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const b of snapshot.banners || []) {
      const title = String(b.title || '').trim();
      const imageUrl = String(b.image_url || '').trim();
      if (!title || !imageUrl) continue;
      if (isRecordDeleted('banner', getBannerTombstoneKey(title, imageUrl))) {
        skippedDeleted.banners += 1;
        continue;
      }
      if (findBanner.get(title, imageUrl)) {
        alreadyPresent.banners += 1;
        continue;
      }
      insertBanner.run(
        title,
        String(b.subtitle || ''),
        String(b.cta_text || 'Shop Now'),
        String(b.target_category || ''),
        imageUrl,
        Number(b.is_active ?? 1),
        Number(b.sort_order ?? 0)
      );
      restored.banners += 1;
    }

    // 6. Restore missing store_settings keys only (preserve current flags & newer edits)
    const insertSetting = db.prepare(`INSERT OR IGNORE INTO store_settings (key, value) VALUES (?, ?)`);
    for (const s of snapshot.storeSettings || []) {
      if (!s.key) continue;
      const info = insertSetting.run(String(s.key), String(s.value ?? ''));
      if (Number(info.changes) > 0) restored.settings += 1;
    }
    // Guarantee seed flags remain locked after restore
    for (const flag of INTERNAL_SETTING_KEYS) {
      insertSetting.run(flag, '1');
    }
  });

  return {
    preRestoreBackupId: safetyBackup.id,
    restored,
    skippedDeleted,
    alreadyPresent,
  };
}

export function writeAuditLog(params: {
  actorType: 'admin' | 'customer' | 'system';
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): void {
  db.prepare(`
    INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, details_json, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.actorType,
    params.actorId,
    params.action,
    params.targetType,
    params.targetId,
    JSON.stringify(params.details || {}),
    params.ipAddress || ''
  );
}
