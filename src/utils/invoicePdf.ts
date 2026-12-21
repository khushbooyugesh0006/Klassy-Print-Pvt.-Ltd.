import { jsPDF } from 'jspdf';
import type {
  BillingAddress,
  BillingSettings,
  CustomerInvoiceDoc,
  DeliveryChallanDoc,
  PaymentReceiptDoc,
} from '../types.ts';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;

function formatRs(val: number): string {
  const num = Number(val || 0);
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `Rs. ${formatted}`;
}

function formatAddr(addr?: BillingAddress): string[] {
  if (!addr) return [];
  const lines: string[] = [];
  if (addr.line1) lines.push(String(addr.line1));
  if (addr.line2) lines.push(String(addr.line2));
  const cityState = [addr.city, addr.state].filter(Boolean).join(', ');
  const tail = [cityState, addr.pincode ? `- ${addr.pincode}` : ''].filter(Boolean).join(' ');
  if (tail) lines.push(tail);
  return lines;
}

function labelize(raw: string): string {
  return String(raw || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function sanitizeFilename(raw: string): string {
  return (raw || 'document').replace(/[^a-zA-Z0-9_-]/g, '_');
}

async function loadImageAsDataUrl(url?: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' | 'WEBP' } | null> {
  if (!url) return null;
  try {
    const resolved = url.startsWith('http') || url.startsWith('data:') ? url : new URL(url, window.location.origin).href;
    const res = await fetch(resolved, { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const mime = (blob.type || '').toLowerCase();
    // Skip SVG directly unless rasterized; jsPDF handles PNG/JPEG/WEBP cleanly.
    if (mime.includes('svg')) {
      return await rasterizeSvgBlob(blob);
    }
    const format: 'PNG' | 'JPEG' | 'WEBP' = mime.includes('png') ? 'PNG' : mime.includes('webp') ? 'WEBP' : 'JPEG';
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('read error'));
      reader.readAsDataURL(blob);
    });
    return { dataUrl, format };
  } catch {
    return null;
  }
}

async function rasterizeSvgBlob(blob: Blob): Promise<{ dataUrl: string; format: 'PNG' } | null> {
  try {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('svg load error'));
        el.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 160, 160);
      ctx.drawImage(img, 0, 0, 160, 160);
      return { dataUrl: canvas.toDataURL('image/png'), format: 'PNG' };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

function drawVectorKLogo(pdf: jsPDF, x: number, y: number, size: number, darkBg = true) {
  if (darkBg) {
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(x, y, size, size, 2.5, 2.5, 'F');
    pdf.setTextColor(15, 23, 42);
  } else {
    pdf.setFillColor(30, 58, 138);
    pdf.roundedRect(x, y, size, size, 2.5, 2.5, 'F');
    pdf.setTextColor(255, 255, 255);
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(size * 1.45);
  pdf.text('K', x + size / 2, y + size * 0.72, { align: 'center' });
  // Signature accent slash
  pdf.setFillColor(37, 99, 235);
  pdf.rect(x + size - 3.2, y + size - 3.2, 2.2, 2.2, 'F');
}

function resolveShop(settings?: Partial<BillingSettings>, snapshot?: Partial<BillingSettings>): BillingSettings {
  return {
    shopName: settings?.shopName || snapshot?.shopName || 'Klassy Print',
    tagline: settings?.tagline || snapshot?.tagline || 'Personalized Printing & Custom Gifts Studio',
    ownerName: settings?.ownerName || snapshot?.ownerName || 'Khushboo Gupta',
    contactPhone: settings?.contactPhone || snapshot?.contactPhone || '+91 92960 42661',
    contactEmail: settings?.contactEmail || snapshot?.contactEmail || 'support@klassyprint.in',
    shopAddress: settings?.shopAddress || snapshot?.shopAddress || '',
    gstNumber: settings?.gstNumber || snapshot?.gstNumber || '',
    invoicePrefix: settings?.invoicePrefix || snapshot?.invoicePrefix || 'INV-KP',
    challanPrefix: settings?.challanPrefix || snapshot?.challanPrefix || 'DLV-KP',
    receiptPrefix: settings?.receiptPrefix || snapshot?.receiptPrefix || 'RCP-KP',
    termsText:
      settings?.termsText ||
      snapshot?.termsText ||
      'Thank you for shopping with Klassy Print. Personalized items are crafted to order after quality inspection.',
    logoUrl: settings?.logoUrl || snapshot?.logoUrl || '',
    signatureUrl: settings?.signatureUrl || snapshot?.signatureUrl || '',
    stampUrl: settings?.stampUrl || snapshot?.stampUrl || '',
  };
}

function drawSafeImage(
  pdf: jsPDF,
  img: { dataUrl: string; format: 'PNG' | 'JPEG' | 'WEBP' } | null,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  if (!img) return false;
  try {
    pdf.addImage(img.dataUrl, img.format, x, y, w, h, undefined, 'FAST');
    return true;
  } catch {
    return false;
  }
}

/**
 * A. CUSTOMER INVOICE — Royal Blue & Crisp White Tax/Retail Invoice Design
 */
export async function downloadInvoicePdf(doc: CustomerInvoiceDoc, settings?: Partial<BillingSettings>) {
  const shop = resolveShop(settings, doc.shopSnapshot);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const [logoImg, sigImg, stampImg] = await Promise.all([
    loadImageAsDataUrl(shop.logoUrl),
    loadImageAsDataUrl(shop.signatureUrl),
    loadImageAsDataUrl(shop.stampUrl),
  ]);
  const thumbImages = await Promise.all(doc.items.map((it) => loadImageAsDataUrl(it.imageUrl)));

  // Outer subtle border frame
  pdf.setDrawColor(219, 234, 254);
  pdf.setLineWidth(0.5);
  pdf.rect(6, 6, PAGE_W - 12, PAGE_H - 12);

  // Top Royal Blue Header Banner
  pdf.setFillColor(30, 58, 138); // #1E3A8A
  pdf.rect(6, 6, PAGE_W - 12, 38, 'F');
  pdf.setFillColor(37, 99, 235); // #2563EB accent bar
  pdf.rect(6, 44, PAGE_W - 12, 2.5, 'F');

  // Logo + Shop Title
  const logoOk = drawSafeImage(pdf, logoImg, MARGIN, 13, 18, 18);
  if (!logoOk) drawVectorKLogo(pdf, MARGIN, 13, 18, true);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.text(shop.shopName.toUpperCase(), MARGIN + 23, 21);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(219, 234, 254);
  pdf.text(shop.tagline, MARGIN + 23, 26.5);
  pdf.text(`Owner: ${shop.ownerName}`, MARGIN + 23, 31.5);

  // Document title on right
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.text('CUSTOMER INVOICE', PAGE_W - MARGIN, 21, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(219, 234, 254);
  pdf.text(`Invoice No: ${doc.invoiceNumber}`, PAGE_W - MARGIN, 27.5, { align: 'right' });
  pdf.text(`Date: ${doc.invoiceDate}`, PAGE_W - MARGIN, 32.5, { align: 'right' });
  pdf.text(`Order ID: ${doc.orderNumber}`, PAGE_W - MARGIN, 37.5, { align: 'right' });

  // Bill To & Shop Contact boxes
  let y = 55;
  const colW = (PAGE_W - MARGIN * 2 - 8) / 2;

  // Bill To Card
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(MARGIN, y, colW, 38, 2, 2, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(29, 78, 216);
  pdf.text('BILLED TO CUSTOMER', MARGIN + 4, y + 6.5);
  pdf.setFontSize(10.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text(doc.customerName, MARGIN + 4, y + 13);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`Mobile: ${doc.customerMobile}`, MARGIN + 4, y + 18.5);
  const addrLines = formatAddr(doc.customerAddress);
  let ay = y + 23.5;
  for (const line of addrLines.slice(0, 3)) {
    const wrapped = pdf.splitTextToSize(line, colW - 8) as string[];
    pdf.text(wrapped[0] || '', MARGIN + 4, ay);
    ay += 4.5;
  }

  // Shop / Payment Meta Card
  const rx = MARGIN + colW + 8;
  pdf.setFillColor(239, 246, 255);
  pdf.setDrawColor(191, 219, 254);
  pdf.roundedRect(rx, y, colW, 38, 2, 2, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(29, 78, 216);
  pdf.text('SELLER & PAYMENT INFO', rx + 4, y + 6.5);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(30, 41, 59);
  pdf.text(`Shop: ${shop.shopName}`, rx + 4, y + 12.5);
  pdf.text(`Phone: ${shop.contactPhone}`, rx + 4, y + 17.5);
  pdf.text(`Email: ${shop.contactEmail}`, rx + 4, y + 22.5);
  if (shop.gstNumber) {
    pdf.text(`GSTIN: ${shop.gstNumber}`, rx + 4, y + 27.5);
  } else if (shop.shopAddress) {
    const addrShort = pdf.splitTextToSize(shop.shopAddress, colW - 8) as string[];
    pdf.text(addrShort[0] || '', rx + 4, y + 27.5);
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(30, 58, 138);
  pdf.text(
    `Payment: ${doc.paymentMethod.toUpperCase()}  |  Status: ${labelize(doc.paymentStatus)}`,
    rx + 4,
    y + 33.5
  );

  // Items Table
  y = 102;
  pdf.setFillColor(30, 58, 138);
  pdf.rect(MARGIN, y, PAGE_W - MARGIN * 2, 9, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.text('#', MARGIN + 3, y + 6);
  pdf.text('PRODUCT DETAILS', MARGIN + 22, y + 6);
  pdf.text('QTY', MARGIN + 114, y + 6, { align: 'center' });
  pdf.text('UNIT PRICE', MARGIN + 143, y + 6, { align: 'right' });
  pdf.text('AMOUNT', PAGE_W - MARGIN - 3, y + 6, { align: 'right' });
  y += 9;

  doc.items.forEach((it, idx) => {
    const rowH = 18;
    if (y + rowH > PAGE_H - 72) {
      pdf.addPage();
      y = 20;
    }
    if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(MARGIN, y, PAGE_W - MARGIN * 2, rowH, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.line(MARGIN, y + rowH, PAGE_W - MARGIN, y + rowH);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(String(idx + 1), MARGIN + 3, y + 10.5);

    // Product image thumbnail
    const imgOk = drawSafeImage(pdf, thumbImages[idx], MARGIN + 8, y + 2.5, 12, 12);
    if (!imgOk) {
      pdf.setFillColor(239, 246, 255);
      pdf.setDrawColor(191, 219, 254);
      pdf.rect(MARGIN + 8, y + 2.5, 12, 12, 'FD');
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(15, 23, 42);
    const nameLines = pdf.splitTextToSize(String(it.productName), 80) as string[];
    pdf.text(nameLines[0] || '', MARGIN + 22, y + 8);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    const metaParts = [it.sku ? `SKU: ${it.sku}` : '', it.customText ? `Note: "${it.customText}"` : ''].filter(Boolean);
    if (metaParts.length > 0) {
      const mLine = pdf.splitTextToSize(metaParts.join(' | '), 80) as string[];
      pdf.text(mLine[0] || '', MARGIN + 22, y + 13);
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(15, 23, 42);
    pdf.text(String(it.quantity), MARGIN + 114, y + 10.5, { align: 'center' });
    pdf.setFont('helvetica', 'normal');
    pdf.text(formatRs(it.unitPrice), MARGIN + 143, y + 10.5, { align: 'right' });
    pdf.setFont('helvetica', 'bold');
    pdf.text(formatRs(it.unitPrice * it.quantity), PAGE_W - MARGIN - 3, y + 10.5, { align: 'right' });

    y += rowH;
  });

  // Summary Totals Block
  y += 6;
  const sumW = 78;
  const sumX = PAGE_W - MARGIN - sumW;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(sumX, y, sumW, 38, 2, 2, 'FD');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(51, 65, 85);
  pdf.text('Subtotal:', sumX + 5, y + 8);
  pdf.text(formatRs(doc.subtotal), sumX + sumW - 5, y + 8, { align: 'right' });

  pdf.text(doc.couponCode ? `Discount (${doc.couponCode}):` : 'Discount:', sumX + 5, y + 15);
  pdf.setTextColor(5, 150, 105);
  pdf.text(`- ${formatRs(doc.discountAmount)}`, sumX + sumW - 5, y + 15, { align: 'right' });

  pdf.setTextColor(51, 65, 85);
  pdf.text('Shipping:', sumX + 5, y + 22);
  pdf.text(doc.shippingCharge > 0 ? formatRs(doc.shippingCharge) : 'FREE', sumX + sumW - 5, y + 22, { align: 'right' });

  pdf.setFillColor(30, 58, 138);
  pdf.roundedRect(sumX + 2, y + 26, sumW - 4, 10, 1.5, 1.5, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text('TOTAL AMOUNT', sumX + 6, y + 32.8);
  pdf.text(formatRs(doc.totalAmount), sumX + sumW - 6, y + 32.8, { align: 'right' });

  // Terms & Notes on Left
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(29, 78, 216);
  pdf.text('TERMS & NOTES', MARGIN, y + 7);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.8);
  pdf.setTextColor(71, 85, 105);
  const noteText = doc.notes ? `${doc.notes}\n${shop.termsText}` : shop.termsText;
  const termLines = pdf.splitTextToSize(noteText, PAGE_W - MARGIN * 2 - sumW - 8) as string[];
  pdf.text(termLines.slice(0, 6), MARGIN, y + 12.5);

  // Authorized Signature & Stamp Footer
  const sigY = PAGE_H - 54;
  pdf.setDrawColor(203, 213, 225);
  pdf.line(MARGIN, sigY - 4, PAGE_W - MARGIN, sigY - 4);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`For ${shop.shopName}`, PAGE_W - MARGIN, sigY + 2, { align: 'right' });

  if (stampImg) {
    drawSafeImage(pdf, stampImg, PAGE_W - MARGIN - 54, sigY + 4, 22, 22);
  }
  if (sigImg) {
    drawSafeImage(pdf, sigImg, PAGE_W - MARGIN - 30, sigY + 7, 30, 14);
  }
  pdf.setDrawColor(30, 58, 138);
  pdf.line(PAGE_W - MARGIN - 45, sigY + 25, PAGE_W - MARGIN, sigY + 25);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Authorized Signature', PAGE_W - MARGIN, sigY + 30, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(shop.ownerName, PAGE_W - MARGIN, sigY + 34, { align: 'right' });

  // Bottom bar
  pdf.setFillColor(239, 246, 255);
  pdf.rect(6, PAGE_H - 16, PAGE_W - 12, 10, 'F');
  pdf.setFontSize(7.5);
  pdf.setTextColor(30, 58, 138);
  pdf.text(
    `${shop.shopName}  •  ${shop.contactPhone}  •  ${shop.contactEmail}${shop.shopAddress ? `  •  ${shop.shopAddress}` : ''}`,
    PAGE_W / 2,
    PAGE_H - 10,
    { align: 'center' }
  );

  pdf.save(`KlassyPrint_Invoice_${sanitizeFilename(doc.invoiceNumber)}.pdf`);
}

/**
 * B. DELIVERY CHALLAN — Navy Blue Dispatch Manifest & Dual Signature Design
 */
export async function downloadChallanPdf(doc: DeliveryChallanDoc, settings?: Partial<BillingSettings>) {
  const shop = resolveShop(settings, doc.shopSnapshot);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoImg = await loadImageAsDataUrl(shop.logoUrl);

  // Left vertical dispatch stripe
  pdf.setFillColor(15, 23, 42); // Deep Navy
  pdf.rect(0, 0, 10, PAGE_H, 'F');
  pdf.setFillColor(56, 189, 248); // Sky blue accent
  pdf.rect(10, 0, 2, PAGE_H, 'F');

  const startX = 20;
  const endX = PAGE_W - 14;
  const contentW = endX - startX;

  // Header
  const logoOk = drawSafeImage(pdf, logoImg, startX, 14, 16, 16);
  if (!logoOk) drawVectorKLogo(pdf, startX, 14, 16, false);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(15, 23, 42);
  pdf.text(shop.shopName.toUpperCase(), startX + 20, 21);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(shop.tagline, startX + 20, 26);

  // Dispatch badge box right
  pdf.setFillColor(29, 78, 216);
  pdf.roundedRect(endX - 68, 12, 68, 18, 2, 2, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('DELIVERY CHALLAN', endX - 34, 19.5, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text(`${doc.deliveryNumber}`, endX - 34, 25.5, { align: 'center' });

  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.6);
  pdf.line(startX, 36, endX, 36);

  // Meta Ribbon (4 columns)
  let y = 42;
  const metaW = contentW / 4;
  const metaItems = [
    ['ORDER ID', doc.orderNumber],
    ['ORDER DATE', doc.orderDate || '-'],
    ['DELIVERY DATE', doc.deliveryDate || 'Pending'],
    ['STATUS', labelize(doc.deliveryStatus)],
  ];
  pdf.setFillColor(241, 245, 249);
  pdf.roundedRect(startX, y, contentW, 16, 2, 2, 'F');
  metaItems.forEach(([label, value], i) => {
    const mx = startX + i * metaW + 4;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7);
    pdf.setTextColor(29, 78, 216);
    pdf.text(label, mx, y + 6);
    pdf.setFontSize(9);
    pdf.setTextColor(15, 23, 42);
    pdf.text(value, mx, y + 12);
  });

  // Delivery Address & Delivery Person side-by-side
  y = 66;
  const halfW = (contentW - 6) / 2;
  pdf.setDrawColor(191, 219, 254);
  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(startX, y, halfW, 42, 2, 2, 'FD');
  pdf.setFillColor(239, 246, 255);
  pdf.rect(startX, y, halfW, 8, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(30, 58, 138);
  pdf.text('DELIVER TO (RECIPIENT)', startX + 4, y + 5.5);
  pdf.setFontSize(10.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text(doc.customerName, startX + 4, y + 15);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`Mobile: ${doc.customerMobile}`, startX + 4, y + 20.5);
  let dy = y + 26;
  for (const line of formatAddr(doc.deliveryAddress).slice(0, 3)) {
    const wl = pdf.splitTextToSize(line, halfW - 8) as string[];
    pdf.text(wl[0] || '', startX + 4, dy);
    dy += 4.6;
  }

  const px = startX + halfW + 6;
  pdf.setDrawColor(191, 219, 254);
  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(px, y, halfW, 42, 2, 2, 'FD');
  pdf.setFillColor(15, 23, 42);
  pdf.rect(px, y, halfW, 8, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(255, 255, 255);
  pdf.text('DELIVERY EXECUTIVE DETAILS', px + 4, y + 5.5);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`Name: ${doc.deliveryPersonName || 'Not Assigned Yet'}`, px + 4, y + 17);
  pdf.text(`Mobile: ${doc.deliveryPersonMobile || 'N/A'}`, px + 4, y + 24);
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`Dispatch From: ${shop.shopName}`, px + 4, y + 32);
  pdf.text(`Support: ${shop.contactPhone}`, px + 4, y + 37.5);

  // Items Manifest Table (NO PRICES — pure delivery challan)
  y = 118;
  pdf.setFillColor(15, 23, 42);
  pdf.rect(startX, y, contentW, 9, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.text('#', startX + 4, y + 6);
  pdf.text('PRODUCT / ITEM DESCRIPTION', startX + 14, y + 6);
  pdf.text('SKU', endX - 42, y + 6);
  pdf.text('QTY', endX - 10, y + 6, { align: 'right' });
  y += 9;

  let totalQty = 0;
  doc.items.forEach((it, idx) => {
    totalQty += Number(it.quantity || 0);
    const rowH = 14;
    if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(startX, y, contentW, rowH, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.line(startX, y + rowH, endX, y + rowH);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(71, 85, 105);
    pdf.text(String(idx + 1), startX + 4, y + 8.5);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    const lines = pdf.splitTextToSize(String(it.productName), contentW - 72) as string[];
    pdf.text(lines[0] || '', startX + 14, y + 8.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(String(it.sku || '-'), endX - 42, y + 8.5);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(29, 78, 216);
    pdf.text(String(it.quantity), endX - 10, y + 8.5, { align: 'right' });
    y += rowH;
  });

  // Total Qty Strip
  pdf.setFillColor(239, 246, 255);
  pdf.rect(startX, y, contentW, 10, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(30, 58, 138);
  pdf.text(`TOTAL PACKAGES / ITEMS QUANTITY: ${totalQty}`, endX - 6, y + 6.5, { align: 'right' });

  // Delivery Notes / Handover instructions
  y += 18;
  if (doc.notes) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(30, 58, 138);
    pdf.text('DELIVERY NOTES', startX, y);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(51, 65, 85);
    pdf.text(pdf.splitTextToSize(doc.notes, contentW) as string[], startX, y + 5);
  }

  // Dual Signature Boxes
  const boxY = PAGE_H - 64;
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.4);
  pdf.roundedRect(startX, boxY, halfW, 38, 2, 2, 'D');
  pdf.roundedRect(px, boxY, halfW, 38, 2, 2, 'D');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(30, 58, 138);
  pdf.text('CUSTOMER SIGNATURE', startX + halfW / 2, boxY + 30, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Received in good condition', startX + halfW / 2, boxY + 34.5, { align: 'center' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(30, 58, 138);
  pdf.text('DELIVERY PERSON SIGNATURE', px + halfW / 2, boxY + 30, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(doc.deliveryPersonName || 'Authorized Courier', px + halfW / 2, boxY + 34.5, { align: 'center' });

  // Footer
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `Non-Price Dispatch Challan  •  ${shop.shopName}  •  ${shop.contactPhone}`,
    (startX + endX) / 2,
    PAGE_H - 12,
    { align: 'center' }
  );

  pdf.save(`KlassyPrint_Challan_${sanitizeFilename(doc.deliveryNumber)}.pdf`);
}

/**
 * C. PAYMENT RECEIPT — Official Framed Blue & Gold-Trimmed Voucher Design
 */
export async function downloadReceiptPdf(doc: PaymentReceiptDoc, settings?: Partial<BillingSettings>) {
  const shop = resolveShop(settings, doc.shopSnapshot);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const [logoImg, sigImg, stampImg] = await Promise.all([
    loadImageAsDataUrl(shop.logoUrl),
    loadImageAsDataUrl(shop.signatureUrl),
    loadImageAsDataUrl(shop.stampUrl),
  ]);

  // Double certificate-style frame
  pdf.setDrawColor(30, 58, 138);
  pdf.setLineWidth(1.2);
  pdf.rect(10, 10, PAGE_W - 20, PAGE_H - 20);
  pdf.setDrawColor(147, 197, 253);
  pdf.setLineWidth(0.4);
  pdf.rect(13, 13, PAGE_W - 26, PAGE_H - 26);

  // Header Crest Section
  const logoOk = drawSafeImage(pdf, logoImg, PAGE_W / 2 - 9, 20, 18, 18);
  if (!logoOk) drawVectorKLogo(pdf, PAGE_W / 2 - 9, 20, 18, false);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.setTextColor(30, 58, 138);
  pdf.text(shop.shopName.toUpperCase(), PAGE_W / 2, 46, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`${shop.tagline}  •  ${shop.contactPhone}`, PAGE_W / 2, 51.5, { align: 'center' });

  // Official Title Pill
  pdf.setFillColor(30, 58, 138);
  pdf.roundedRect(PAGE_W / 2 - 48, 57, 96, 11, 5.5, 5.5, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('OFFICIAL PAYMENT RECEIPT', PAGE_W / 2, 64.2, { align: 'center' });

  // Receipt Meta Row
  let y = 78;
  const mx = 22;
  const mw = PAGE_W - 44;
  pdf.setFillColor(239, 246, 255);
  pdf.setDrawColor(191, 219, 254);
  pdf.roundedRect(mx, y, mw, 26, 2, 2, 'FD');

  const third = mw / 3;
  const meta: Array<[string, string]> = [
    ['RECEIPT NUMBER', doc.receiptNumber],
    ['ORDER ID', doc.orderNumber],
    ['PAYMENT DATE', doc.paymentDate],
  ];
  meta.forEach(([k, v], i) => {
    const x = mx + i * third + third / 2;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor(29, 78, 216);
    pdf.text(k, x, y + 9, { align: 'center' });
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text(v, x, y + 17, { align: 'center' });
  });

  // Received From Details
  y = 114;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(29, 78, 216);
  pdf.text('RECEIVED WITH THANKS FROM', mx, y);
  y += 4;
  pdf.setDrawColor(203, 213, 225);
  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(mx, y, mw, 32, 2, 2, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(15, 23, 42);
  pdf.text(doc.customerName, mx + 6, y + 11);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`Mobile Number: ${doc.customerMobile}`, mx + 6, y + 18.5);
  pdf.text(
    `Payment Method: ${doc.paymentMethod.toUpperCase()}${doc.transactionRef ? `   |   Ref: ${doc.transactionRef}` : ''}`,
    mx + 6,
    y + 25.5
  );

  // 3 Prominent Financial Summary Cards
  y = 158;
  const gap = 5;
  const cardW = (mw - gap * 2) / 3;
  const cards: Array<{ label: string; value: string; bg: [number, number, number]; fg: [number, number, number]; border: [number, number, number] }> = [
    {
      label: 'TOTAL BILL AMOUNT',
      value: formatRs(doc.totalBillAmount),
      bg: [248, 250, 252],
      fg: [15, 23, 42],
      border: [203, 213, 225],
    },
    {
      label: 'PAID AMOUNT',
      value: formatRs(doc.paidAmount),
      bg: [236, 253, 245],
      fg: [4, 120, 87],
      border: [167, 243, 208],
    },
    {
      label: 'REMAINING BALANCE',
      value: formatRs(doc.remainingBalance),
      bg: doc.remainingBalance > 0 ? [254, 242, 242] : [239, 246, 255],
      fg: doc.remainingBalance > 0 ? [185, 28, 28] : [30, 58, 138],
      border: doc.remainingBalance > 0 ? [254, 202, 202] : [191, 219, 254],
    },
  ];
  cards.forEach((c, i) => {
    const cx = mx + i * (cardW + gap);
    pdf.setFillColor(...c.bg);
    pdf.setDrawColor(...c.border);
    pdf.roundedRect(cx, y, cardW, 28, 2.5, 2.5, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor(71, 85, 105);
    pdf.text(c.label, cx + cardW / 2, y + 9, { align: 'center' });
    pdf.setFontSize(13.5);
    pdf.setTextColor(...c.fg);
    pdf.text(c.value, cx + cardW / 2, y + 19.5, { align: 'center' });
  });

  // Payment Confirmation Seal Banner
  y = 198;
  const isPaid = doc.paymentStatus === 'paid';
  pdf.setFillColor(isPaid ? 5 : 29, isPaid ? 150 : 78, isPaid ? 105 : 216);
  pdf.roundedRect(mx, y, mw, 16, 2, 2, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11.5);
  pdf.text(
    `PAYMENT STATUS: ${labelize(doc.paymentStatus).toUpperCase()}${isPaid ? '  —  CONFIRMED' : ''}`,
    PAGE_W / 2,
    y + 10.2,
    { align: 'center' }
  );

  // Notes
  y = 224;
  if (doc.notes) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(30, 58, 138);
    pdf.text('REMARKS', mx, y);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(pdf.splitTextToSize(doc.notes, mw) as string[], mx, y + 5.5);
  }

  // Owner Signature & Stamp
  const fy = 240;
  pdf.setDrawColor(203, 213, 225);
  pdf.line(mx, fy - 4, PAGE_W - mx, fy - 4);
  if (stampImg) {
    drawSafeImage(pdf, stampImg, mx + 4, fy + 2, 24, 24);
  } else {
    pdf.setDrawColor(30, 58, 138);
    pdf.setLineWidth(0.6);
    pdf.circle(mx + 18, fy + 14, 12, 'D');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7);
    pdf.setTextColor(30, 58, 138);
    pdf.text(isPaid ? 'PAID' : 'VERIFIED', mx + 18, fy + 13.5, { align: 'center' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(5.5);
    pdf.text(shop.shopName.toUpperCase(), mx + 18, fy + 17.5, { align: 'center' });
  }

  if (sigImg) {
    drawSafeImage(pdf, sigImg, PAGE_W - mx - 34, fy + 3, 32, 15);
  }
  pdf.setDrawColor(30, 58, 138);
  pdf.line(PAGE_W - mx - 50, fy + 21, PAGE_W - mx, fy + 21);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`Owner Signature`, PAGE_W - mx, fy + 26, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(`${shop.ownerName} • ${shop.shopName}`, PAGE_W - mx, fy + 30.5, { align: 'right' });

  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    'This is a computer-generated official payment receipt issued by ' + shop.shopName + '.',
    PAGE_W / 2,
    PAGE_H - 18,
    { align: 'center' }
  );

  pdf.save(`KlassyPrint_Receipt_${sanitizeFilename(doc.receiptNumber)}.pdf`);
}
