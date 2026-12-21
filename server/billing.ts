import { db, runInTransaction } from './db.ts';

export interface BillingSettingsRow {
  shopName: string;
  tagline: string;
  ownerName: string;
  contactPhone: string;
  contactEmail: string;
  shopAddress: string;
  gstNumber: string;
  invoicePrefix: string;
  challanPrefix: string;
  receiptPrefix: string;
  termsText: string;
  logoUrl: string;
  signatureUrl: string;
  stampUrl: string;
  updatedAt?: string;
}

export function initBillingSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS billing_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT 'Klassy Print',
      tagline TEXT NOT NULL DEFAULT 'Personalized Printing & Custom Gifts Studio',
      owner_name TEXT NOT NULL DEFAULT 'Khushboo Gupta',
      contact_phone TEXT NOT NULL DEFAULT '+91 92960 42661',
      contact_email TEXT NOT NULL DEFAULT 'support@klassyprint.in',
      shop_address TEXT NOT NULL DEFAULT '',
      gst_number TEXT NOT NULL DEFAULT '',
      invoice_prefix TEXT NOT NULL DEFAULT 'INV-KP',
      challan_prefix TEXT NOT NULL DEFAULT 'DLV-KP',
      receipt_prefix TEXT NOT NULL DEFAULT 'RCP-KP',
      terms_text TEXT NOT NULL DEFAULT 'Thank you for shopping with Klassy Print. Personalized items are crafted to order after quality inspection.',
      logo_url TEXT NOT NULL DEFAULT '',
      signature_url TEXT NOT NULL DEFAULT '',
      stamp_url TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      order_number TEXT NOT NULL UNIQUE,
      invoice_number TEXT NOT NULL UNIQUE,
      invoice_date TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL,
      customer_address_json TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      shipping_charge REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      coupon_code TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      shop_snapshot_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_challans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      order_number TEXT NOT NULL UNIQUE,
      delivery_number TEXT NOT NULL UNIQUE,
      order_date TEXT NOT NULL,
      delivery_date TEXT NOT NULL DEFAULT '',
      delivery_status TEXT NOT NULL DEFAULT 'placed',
      delivery_person_name TEXT NOT NULL DEFAULT '',
      delivery_person_mobile TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL,
      delivery_address_json TEXT NOT NULL,
      items_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      shop_snapshot_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
      order_number TEXT NOT NULL UNIQUE,
      receipt_number TEXT NOT NULL UNIQUE,
      payment_date TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL,
      total_bill_amount REAL NOT NULL,
      paid_amount REAL NOT NULL,
      remaining_balance REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'paid',
      transaction_ref TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      shop_snapshot_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const storePhone =
    (db.prepare(`SELECT value FROM store_settings WHERE key = 'support_phone'`).get() as { value: string } | undefined)
      ?.value || '+91 92960 42661';
  const storeEmail =
    (db.prepare(`SELECT value FROM store_settings WHERE key = 'support_email'`).get() as { value: string } | undefined)
      ?.value || 'support@klassyprint.in';
  const storeName =
    (db.prepare(`SELECT value FROM store_settings WHERE key = 'store_name'`).get() as { value: string } | undefined)
      ?.value || 'Klassy Print';

  db.prepare(
    `INSERT OR IGNORE INTO billing_settings (id, shop_name, owner_name, contact_phone, contact_email)
     VALUES (1, ?, 'Khushboo Gupta', ?, ?)`
  ).run(storeName, storePhone, storeEmail);
}

export function getBillingSettings(): BillingSettingsRow {
  const row = db.prepare(`SELECT * FROM billing_settings WHERE id = 1`).get() as Record<string, unknown> | undefined;
  return {
    shopName: String(row?.shop_name || 'Klassy Print'),
    tagline: String(row?.tagline || 'Personalized Printing & Custom Gifts Studio'),
    ownerName: String(row?.owner_name || 'Khushboo Gupta'),
    contactPhone: String(row?.contact_phone || '+91 92960 42661'),
    contactEmail: String(row?.contact_email || 'support@klassyprint.in'),
    shopAddress: String(row?.shop_address || ''),
    gstNumber: String(row?.gst_number || ''),
    invoicePrefix: String(row?.invoice_prefix || 'INV-KP'),
    challanPrefix: String(row?.challan_prefix || 'DLV-KP'),
    receiptPrefix: String(row?.receipt_prefix || 'RCP-KP'),
    termsText: String(
      row?.terms_text ||
        'Thank you for shopping with Klassy Print. Personalized items are crafted to order after quality inspection.'
    ),
    logoUrl: String(row?.logo_url || ''),
    signatureUrl: String(row?.signature_url || ''),
    stampUrl: String(row?.stamp_url || ''),
    updatedAt: row?.updated_at ? String(row.updated_at) : undefined,
  };
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return raw ? (JSON.parse(String(raw)) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function mapInvoiceRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    orderId: Number(row.order_id),
    orderNumber: String(row.order_number),
    invoiceNumber: String(row.invoice_number),
    invoiceDate: String(row.invoice_date),
    customerName: String(row.customer_name),
    customerMobile: String(row.customer_mobile),
    customerAddress: safeJsonParse<Record<string, unknown>>(row.customer_address_json, {}),
    items: safeJsonParse<Array<Record<string, unknown>>>(row.items_json, []),
    subtotal: Number(row.subtotal || 0),
    discountAmount: Number(row.discount_amount || 0),
    shippingCharge: Number(row.shipping_charge || 0),
    totalAmount: Number(row.total_amount || 0),
    couponCode: String(row.coupon_code || ''),
    paymentMethod: String(row.payment_method || ''),
    paymentStatus: String(row.payment_status || ''),
    notes: String(row.notes || ''),
    shopSnapshot: safeJsonParse<Record<string, unknown>>(row.shop_snapshot_json, {}),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapChallanRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    orderId: Number(row.order_id),
    orderNumber: String(row.order_number),
    deliveryNumber: String(row.delivery_number),
    orderDate: String(row.order_date),
    deliveryDate: String(row.delivery_date || ''),
    deliveryStatus: String(row.delivery_status || 'placed'),
    deliveryPersonName: String(row.delivery_person_name || ''),
    deliveryPersonMobile: String(row.delivery_person_mobile || ''),
    customerName: String(row.customer_name),
    customerMobile: String(row.customer_mobile),
    deliveryAddress: safeJsonParse<Record<string, unknown>>(row.delivery_address_json, {}),
    items: safeJsonParse<Array<Record<string, unknown>>>(row.items_json, []),
    notes: String(row.notes || ''),
    shopSnapshot: safeJsonParse<Record<string, unknown>>(row.shop_snapshot_json, {}),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapReceiptRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    orderId: Number(row.order_id),
    orderNumber: String(row.order_number),
    receiptNumber: String(row.receipt_number),
    paymentDate: String(row.payment_date),
    customerName: String(row.customer_name),
    customerMobile: String(row.customer_mobile),
    totalBillAmount: Number(row.total_bill_amount || 0),
    paidAmount: Number(row.paid_amount || 0),
    remainingBalance: Number(row.remaining_balance || 0),
    paymentMethod: String(row.payment_method || ''),
    paymentStatus: String(row.payment_status || 'paid'),
    transactionRef: String(row.transaction_ref || ''),
    notes: String(row.notes || ''),
    shopSnapshot: safeJsonParse<Record<string, unknown>>(row.shop_snapshot_json, {}),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function formatSeqDocNumber(prefix: string, tableName: 'order_invoices' | 'delivery_challans' | 'payment_receipts', orderId: number): string {
  const year = new Date().getFullYear();
  const cleanPrefix = (prefix || 'DOC').replace(/[^A-Z0-9-]/gi, '').toUpperCase().slice(0, 12) || 'DOC';
  const countRow = db.prepare(`SELECT COALESCE(MAX(id), 0) as maxId FROM ${tableName}`).get() as { maxId: number };
  const seq = Math.max(orderId, Number(countRow.maxId) + 1);
  return `${cleanPrefix}-${year}-${String(seq).padStart(4, '0')}`;
}

function loadOrderBundle(orderId: number) {
  const order = db
    .prepare(
      `SELECT o.*, c.full_name as account_customer_name, c.mobile as account_customer_mobile
       FROM orders o JOIN customers c ON c.id = o.customer_id
       WHERE o.id = ?`
    )
    .get(orderId) as Record<string, unknown> | undefined;

  if (!order) return null;

  const items = db
    .prepare(
      `SELECT product_id as productId, product_name as productName, sku, image_url as imageUrl,
              unit_price as unitPrice, quantity, custom_text as customText, custom_image_url as customImageUrl
       FROM order_items WHERE order_id = ? ORDER BY id ASC`
    )
    .all(orderId) as Array<Record<string, unknown>>;

  const addr = safeJsonParse<Record<string, string>>(order.shipping_address_json, {});
  const customerName = String(addr.recipientName || order.account_customer_name || '').trim();
  const customerMobile = String(addr.mobile || order.account_customer_mobile || '').trim();
  const paymentRefRow = db
    .prepare(
      `SELECT gateway_payment_id, gateway_order_id, status FROM payment_records
       WHERE order_id = ? ORDER BY id DESC LIMIT 1`
    )
    .get(orderId) as { gateway_payment_id: string; gateway_order_id: string; status: string } | undefined;

  return {
    order,
    items,
    address: addr,
    customerName,
    customerMobile,
    paymentRef: paymentRefRow?.gateway_payment_id || paymentRefRow?.gateway_order_id || '',
  };
}

function ensureUniqueDocNumber(
  prefix: string,
  tableName: 'order_invoices' | 'delivery_challans' | 'payment_receipts',
  colName: 'invoice_number' | 'delivery_number' | 'receipt_number',
  orderId: number
): string {
  let candidate = formatSeqDocNumber(prefix, tableName, orderId);
  let attempt = 1;
  while (db.prepare(`SELECT 1 FROM ${tableName} WHERE ${colName} = ?`).get(candidate)) {
    candidate = `${formatSeqDocNumber(prefix, tableName, orderId)}-${attempt}`;
    attempt += 1;
  }
  return candidate;
}

export function createCustomerInvoiceForOrder(orderId: number) {
  const existing = db.prepare(`SELECT * FROM order_invoices WHERE order_id = ?`).get(orderId) as Record<string, unknown> | undefined;
  if (existing) {
    return { created: false, invoice: mapInvoiceRow(existing) };
  }
  const bundle = loadOrderBundle(orderId);
  if (!bundle) throw new Error('Order not found.');
  if (!bundle.customerName || !bundle.customerMobile) {
    throw new Error('Cannot generate invoice because real customer name or mobile is missing on this order.');
  }
  const shop = getBillingSettings();
  const invoiceNumber = ensureUniqueDocNumber(shop.invoicePrefix, 'order_invoices', 'invoice_number', orderId);
  const invoiceDate = String(bundle.order.created_at || new Date().toISOString()).slice(0, 10);

  db.prepare(
    `INSERT OR IGNORE INTO order_invoices (
      order_id, order_number, invoice_number, invoice_date, customer_name, customer_mobile,
      customer_address_json, items_json, subtotal, discount_amount, shipping_charge, total_amount,
      coupon_code, payment_method, payment_status, shop_snapshot_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    orderId,
    String(bundle.order.order_number),
    invoiceNumber,
    invoiceDate,
    bundle.customerName,
    bundle.customerMobile,
    JSON.stringify(bundle.address),
    JSON.stringify(bundle.items),
    Number(bundle.order.subtotal || 0),
    Number(bundle.order.discount_amount || 0),
    Number(bundle.order.shipping_charge || 0),
    Number(bundle.order.total_amount || 0),
    String(bundle.order.coupon_code || ''),
    String(bundle.order.payment_method || ''),
    String(bundle.order.payment_status || ''),
    JSON.stringify(shop)
  );

  const row = db.prepare(`SELECT * FROM order_invoices WHERE order_id = ?`).get(orderId) as Record<string, unknown>;
  return { created: true, invoice: mapInvoiceRow(row) };
}

export function createDeliveryChallanForOrder(orderId: number) {
  const existing = db.prepare(`SELECT * FROM delivery_challans WHERE order_id = ?`).get(orderId) as Record<string, unknown> | undefined;
  if (existing) {
    return { created: false, challan: mapChallanRow(existing) };
  }
  const bundle = loadOrderBundle(orderId);
  if (!bundle) throw new Error('Order not found.');
  if (!bundle.customerName || !bundle.customerMobile) {
    throw new Error('Cannot generate delivery challan because real customer details are missing on this order.');
  }
  const shop = getBillingSettings();
  const deliveryNumber = ensureUniqueDocNumber(shop.challanPrefix, 'delivery_challans', 'delivery_number', orderId);
  const orderDate = String(bundle.order.created_at || new Date().toISOString()).slice(0, 10);

  db.prepare(
    `INSERT OR IGNORE INTO delivery_challans (
      order_id, order_number, delivery_number, order_date, delivery_date, delivery_status,
      delivery_person_name, delivery_person_mobile, customer_name, customer_mobile,
      delivery_address_json, items_json, shop_snapshot_json
    ) VALUES (?, ?, ?, ?, '', ?, ?, '', ?, ?, ?, ?, ?)`
  ).run(
    orderId,
    String(bundle.order.order_number),
    deliveryNumber,
    orderDate,
    String(bundle.order.status || 'placed'),
    String(bundle.order.delivery_partner || ''),
    bundle.customerName,
    bundle.customerMobile,
    JSON.stringify(bundle.address),
    JSON.stringify(bundle.items),
    JSON.stringify(shop)
  );

  const row = db.prepare(`SELECT * FROM delivery_challans WHERE order_id = ?`).get(orderId) as Record<string, unknown>;
  return { created: true, challan: mapChallanRow(row) };
}

export function createPaymentReceiptForOrder(orderId: number, options?: { requireConfirmed?: boolean }) {
  const existing = db.prepare(`SELECT * FROM payment_receipts WHERE order_id = ?`).get(orderId) as Record<string, unknown> | undefined;
  if (existing) {
    return { created: false, receipt: mapReceiptRow(existing) };
  }
  const bundle = loadOrderBundle(orderId);
  if (!bundle) throw new Error('Order not found.');
  const payStatus = String(bundle.order.payment_status || '');
  const requireConfirmed = options?.requireConfirmed !== false;

  // CRITICAL RULE: Never generate a Paid Receipt before payment is actually confirmed!
  if (requireConfirmed && payStatus !== 'paid') {
    throw new Error('Payment is not confirmed yet. Mark payment as Paid or complete payment verification before generating a Payment Receipt.');
  }
  if (!bundle.customerName || !bundle.customerMobile) {
    throw new Error('Cannot generate payment receipt because real customer details are missing on this order.');
  }

  const shop = getBillingSettings();
  const receiptNumber = ensureUniqueDocNumber(shop.receiptPrefix, 'payment_receipts', 'receipt_number', orderId);
  const paymentDate = String(bundle.order.updated_at || new Date().toISOString()).slice(0, 10);
  const totalBill = Number(bundle.order.total_amount || 0);
  const paidAmount = payStatus === 'paid' ? totalBill : 0;
  const remaining = Math.max(0, totalBill - paidAmount);

  db.prepare(
    `INSERT OR IGNORE INTO payment_receipts (
      order_id, order_number, receipt_number, payment_date, customer_name, customer_mobile,
      total_bill_amount, paid_amount, remaining_balance, payment_method, payment_status,
      transaction_ref, shop_snapshot_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    orderId,
    String(bundle.order.order_number),
    receiptNumber,
    paymentDate,
    bundle.customerName,
    bundle.customerMobile,
    totalBill,
    paidAmount,
    remaining,
    String(bundle.order.payment_method || ''),
    payStatus === 'paid' ? 'paid' : 'pending',
    bundle.paymentRef,
    JSON.stringify(shop)
  );

  const row = db.prepare(`SELECT * FROM payment_receipts WHERE order_id = ?`).get(orderId) as Record<string, unknown>;
  return { created: true, receipt: mapReceiptRow(row) };
}

export function autoGenerateOrderDocuments(orderId: number): void {
  try {
    runInTransaction(() => {
      createCustomerInvoiceForOrder(orderId);
      createDeliveryChallanForOrder(orderId);
      const ord = db.prepare(`SELECT payment_status FROM orders WHERE id = ?`).get(orderId) as { payment_status: string } | undefined;
      if (ord?.payment_status === 'paid') {
        createPaymentReceiptForOrder(orderId, { requireConfirmed: true });
      }
    });
  } catch (err) {
    console.error('Auto document generation warning:', err);
  }
}

export function syncOrderStatusToDocuments(orderId: number): void {
  try {
    const ord = db.prepare(`SELECT status, payment_status, delivery_partner FROM orders WHERE id = ?`).get(orderId) as
      | { status: string; payment_status: string; delivery_partner: string }
      | undefined;
    if (!ord) return;
    db.prepare(`UPDATE order_invoices SET payment_status = ?, updated_at = datetime('now') WHERE order_id = ?`).run(
      ord.payment_status,
      orderId
    );
    db.prepare(
      `UPDATE delivery_challans SET delivery_status = ?, delivery_date = CASE WHEN ? = 'delivered' AND delivery_date = '' THEN date('now') ELSE delivery_date END, updated_at = datetime('now') WHERE order_id = ?`
    ).run(ord.status, ord.status, orderId);
    if (ord.payment_status === 'paid') {
      createPaymentReceiptForOrder(orderId, { requireConfirmed: true });
    }
  } catch (err) {
    console.error('Sync order documents warning:', err);
  }
}

export function backfillExistingOrderDocuments(): void {
  const orders = db.prepare(`SELECT id FROM orders ORDER BY id ASC`).all() as Array<{ id: number }>;
  for (const ord of orders) {
    autoGenerateOrderDocuments(ord.id);
  }
}
