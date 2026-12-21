import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface R2UploadResult {
  url: string;
  storageProvider: 'cloudflare_r2' | 'local_disk';
  key: string;
}

export function isR2Configured(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim()
  );
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export async function storeUploadedImage(
  buffer: Buffer,
  extension: string,
  folder: 'products' | 'customer-artwork' | 'banners' | 'billing-assets' | 'brand-assets',
  uploadsDir: string
): Promise<R2UploadResult> {
  const fileKey = `${folder}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${extension}`;
  const mimeMap: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml',
  };
  const contentType = mimeMap[extension] || 'application/octet-stream';

  if (isR2Configured()) {
    const accountId = process.env.R2_ACCOUNT_ID!.trim();
    const accessKey = process.env.R2_ACCESS_KEY_ID!.trim();
    const secretKey = process.env.R2_SECRET_ACCESS_KEY!.trim();
    const bucket = process.env.R2_BUCKET_NAME!.trim();
    const publicBase = process.env.R2_PUBLIC_URL?.trim()?.replace(/\/$/, '');

    const objectKey = `${folder}/${fileKey}`;
    const host = `${accountId}.r2.cloudflarestorage.com`;
    const endpoint = `https://${host}/${bucket}/${objectKey}`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(buffer);

    const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [
      'PUT',
      `/${bucket}/${objectKey}`,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmac(`AWS4${secretKey}`, dateStamp);
    const kRegion = hmac(kDate, 'auto');
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const resp = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization: authorization,
      },
      body: new Uint8Array(buffer),
    });

    if (resp.ok) {
      return {
        url: publicBase ? `${publicBase}/${objectKey}` : endpoint,
        storageProvider: 'cloudflare_r2',
        key: objectKey,
      };
    }
  }

  // Fallback: persistent local disk storage under ./data/uploads
  fs.mkdirSync(uploadsDir, { recursive: true });
  const targetPath = path.resolve(uploadsDir, fileKey);
  fs.writeFileSync(targetPath, buffer);
  return {
    url: `/uploads/${fileKey}`,
    storageProvider: 'local_disk',
    key: fileKey,
  };
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface DemoSlideMeta {
  sku: string;
  name: string;
  category: string;
  material: string;
  dimensions: string;
  sellingPrice: number;
  viewIndex: number;
}

export function renderDemoProductAngleSvg(meta: DemoSlideMeta): string {
  const { sku, name, category, material, dimensions, sellingPrice, viewIndex } = meta;
  const safeName = escapeXml(name.slice(0, 38));
  const safeCat = escapeXml(category);
  const safeMat = escapeXml(material || 'Archival Studio Grade');
  const safeDim = escapeXml(dimensions || 'Standard Gift Fit');
  const safeSku = escapeXml(sku);

  const palettes = [
    { bg1: '#F8F8FA', bg2: '#EAECEF', accent: '#DC2626', ink: '#0F172A', sub: '#475569' },
    { bg1: '#141418', bg2: '#23232A', accent: '#EF4444', ink: '#F8FAFC', sub: '#CBD5E1' },
    { bg1: '#FAF8F5', bg2: '#EFECE6', accent: '#DC2626', ink: '#18181B', sub: '#52525B' },
    { bg1: '#F3F4F6', bg2: '#E5E7EB', accent: '#B91C1C', ink: '#111827', sub: '#4B5563' },
    { bg1: '#18181B', bg2: '#27272A', accent: '#DC2626', ink: '#FFFFFF', sub: '#A1A1AA' },
    { bg1: '#F9FAFB', bg2: '#EBEEF2', accent: '#DC2626', ink: '#0F172A', sub: '#475569' },
  ];
  const p = palettes[(viewIndex - 2) % palettes.length] || palettes[0];

  const viewTitles: Record<number, { kicker: string; heading: string; detail: string; specLabel: string }> = {
    2: {
      kicker: 'Angle 02 · Studio Profile',
      heading: 'Precision Finish & Edge Craft',
      detail: `${safeMat} engineered for vivid color depth and crisp edge detailing.`,
      specLabel: '360° Studio Inspection',
    },
    3: {
      kicker: 'Angle 03 · Print Macro',
      heading: '300 DPI Archival Sublimation',
      detail: 'Fade-resistant inks bonded cleanly into the surface with zero peeling.',
      specLabel: 'Scratch & UV Resistant',
    },
    4: {
      kicker: 'Angle 04 · Custom Preview',
      heading: 'Your Photo & Name Placement',
      detail: 'Upload high-resolution artwork or enter custom text right on the product page.',
      specLabel: 'Live Personalization Ready',
    },
    5: {
      kicker: 'Angle 05 · Gift Packaging',
      heading: 'Signature Klassy Print Box',
      detail: 'Delivered in protective foam-lined presentation box with crimson ribbon finish.',
      specLabel: 'Ready-to-Gift Presentation',
    },
    6: {
      kicker: 'Angle 06 · Specifications',
      heading: 'Exact Sizing & Care Guide',
      detail: `Dimensions: ${safeDim} · Material: ${safeMat}.`,
      specLabel: `SKU ${safeSku}`,
    },
    7: {
      kicker: 'Angle 07 · Occasion Showcase',
      heading: 'Crafted for Celebrations',
      detail: `Curated ${safeCat} bestseller priced at ₹${sellingPrice}.`,
      specLabel: 'Quality Checked Before Dispatch',
    },
  };

  const info = viewTitles[viewIndex] || viewTitles[2];

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="800" height="600">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bg1}"/>
      <stop offset="100%" stop-color="${p.bg2}"/>
    </linearGradient>
    <linearGradient id="cardGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${p.ink}" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="${p.ink}" stop-opacity="0.09"/>
    </linearGradient>
  </defs>
  <rect width="800" height="600" fill="url(#bgGrad)"/>
  <circle cx="670" cy="110" r="180" fill="${p.accent}" fill-opacity="0.07"/>
  <circle cx="130" cy="500" r="140" fill="${p.ink}" fill-opacity="0.04"/>

  <!-- Geometric K Studio Watermark Mark (subtle top-left emblem) -->
  <g transform="translate(52, 46)">
    <rect width="38" height="38" rx="9" fill="${p.ink}"/>
    <path d="M12 10h4.5v8.2L24.5 10h5.2l-8.4 8.8L29.8 28h-5.4l-6.6-7.6-1.3 1.3V28H12V10z" fill="#FFFFFF"/>
    <circle cx="29" cy="10" r="3" fill="${p.accent}"/>
    <text x="50" y="25" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" fill="${p.ink}" letter-spacing="0.4">KLASSY PRINT</text>
  </g>

  <text x="748" y="69" text-anchor="end" font-family="ui-monospace, monospace" font-size="13" font-weight="600" fill="${p.sub}">${safeSku}</text>

  <!-- Central Visual Frame -->
  <rect x="52" y="114" width="696" height="316" rx="22" fill="url(#cardGrad)" stroke="${p.ink}" stroke-opacity="0.12" stroke-width="1.5"/>

  <!-- Stylized Studio Product Silhouette per View -->
  <g transform="translate(400, 272)">
    ${
      viewIndex === 2
        ? `<rect x="-150" y="-105" width="300" height="210" rx="16" fill="${p.bg1}" stroke="${p.ink}" stroke-opacity="0.22" stroke-width="3"/>
           <rect x="-126" y="-82" width="252" height="164" rx="8" fill="${p.accent}" fill-opacity="0.12" stroke="${p.accent}" stroke-opacity="0.45" stroke-width="1.5"/>
           <line x1="-150" y1="0" x2="150" y2="0" stroke="${p.ink}" stroke-opacity="0.08" stroke-dasharray="6 6"/>
           <circle cx="0" cy="0" r="34" fill="${p.accent}"/>
           <path d="M-12 0l8 8 16-16" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`
        : viewIndex === 3
        ? `<circle cx="0" cy="0" r="108" fill="${p.bg1}" stroke="${p.ink}" stroke-opacity="0.18" stroke-width="2"/>
           <circle cx="0" cy="0" r="76" fill="${p.accent}" fill-opacity="0.14" stroke="${p.accent}" stroke-width="2" stroke-dasharray="8 6"/>
           <text x="0" y="-4" text-anchor="middle" font-family="ui-monospace, monospace" font-size="24" font-weight="700" fill="${p.ink}">300 DPI</text>
           <text x="0" y="22" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" font-weight="600" fill="${p.sub}">TRUE-COLOR PRINT</text>`
        : viewIndex === 4
        ? `<rect x="-175" y="-96" width="350" height="192" rx="18" fill="${p.bg1}" stroke="${p.accent}" stroke-width="2" stroke-dasharray="8 6"/>
           <rect x="-145" y="-66" width="110" height="132" rx="12" fill="${p.accent}" fill-opacity="0.14"/>
           <circle cx="-90" cy="-16" r="20" fill="${p.accent}" fill-opacity="0.85"/>
           <path d="M-130 44l28-32 22 20 18-16 20 28z" fill="${p.ink}" fill-opacity="0.28"/>
           <text x="-10" y="-14" font-family="system-ui, sans-serif" font-size="16" font-weight="700" fill="${p.ink}">CUSTOM TEXT ZONE</text>
           <text x="-10" y="14" font-family="system-ui, sans-serif" font-size="13" fill="${p.sub}">“Add Name, Date or Photo”</text>
           <rect x="-10" y="34" width="150" height="28" rx="6" fill="${p.accent}"/>
           <text x="65" y="53" text-anchor="middle" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="#FFFFFF">PROOF VERIFIED</text>`
        : viewIndex === 5
        ? `<rect x="-130" y="-82" width="260" height="164" rx="14" fill="#111827"/>
           <rect x="-130" y="-12" width="260" height="24" fill="${p.accent}"/>
           <rect x="-14" y="-82" width="28" height="164" fill="${p.accent}"/>
           <circle cx="0" cy="0" r="18" fill="#FFFFFF" stroke="${p.accent}" stroke-width="4"/>
           <text x="0" y="112" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" font-weight="600" fill="${p.sub}">Protective Gift Box Included</text>`
        : viewIndex === 6
        ? `<rect x="-165" y="-88" width="330" height="176" rx="14" fill="${p.bg1}" stroke="${p.ink}" stroke-opacity="0.16" stroke-width="1.5"/>
           <text x="-135" y="-42" font-family="ui-monospace, monospace" font-size="12" fill="${p.accent}" font-weight="700">DIMENSIONS</text>
           <text x="-135" y="-18" font-family="system-ui, sans-serif" font-size="18" font-weight="700" fill="${p.ink}">${safeDim}</text>
           <line x1="-135" y1="6" x2="135" y2="6" stroke="${p.ink}" stroke-opacity="0.12"/>
           <text x="-135" y="34" font-family="ui-monospace, monospace" font-size="12" fill="${p.accent}" font-weight="700">MATERIAL</text>
           <text x="-135" y="58" font-family="system-ui, sans-serif" font-size="17" font-weight="600" fill="${p.ink}">${safeMat}</text>`
        : `<rect x="-155" y="-88" width="310" height="176" rx="18" fill="${p.bg1}" stroke="${p.ink}" stroke-opacity="0.15" stroke-width="1.5"/>
           <text x="0" y="-20" text-anchor="middle" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${p.accent}">${safeCat.toUpperCase()}</text>
           <text x="0" y="14" text-anchor="middle" font-family="system-ui, sans-serif" font-size="22" font-weight="700" fill="${p.ink}">${safeName}</text>
           <text x="0" y="46" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" font-weight="700" fill="${p.sub}">₹${sellingPrice} · Ready to Personalize</text>`
    }
  </g>

  <!-- Bottom Editorial Caption Strip -->
  <text x="52" y="472" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="700" fill="${p.accent}">${escapeXml(info.kicker)}</text>
  <text x="52" y="505" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="700" fill="${p.ink}">${safeName}</text>
  <text x="52" y="535" font-family="system-ui, -apple-system, sans-serif" font-size="15" fill="${p.sub}">${escapeXml(info.detail)}</text>
  <text x="748" y="535" text-anchor="end" font-family="ui-monospace, monospace" font-size="12" font-weight="600" fill="${p.sub}">${escapeXml(info.specLabel)}</text>
</svg>`;
}
