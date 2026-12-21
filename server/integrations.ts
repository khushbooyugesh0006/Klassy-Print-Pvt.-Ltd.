import crypto from 'node:crypto';
import { hmacSha256 } from './security.ts';

export function getIntegrationStatus() {
  const smsTwilio = Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_PHONE_NUMBER?.trim()
  );
  const whatsappMeta = Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
  const razorpay = Boolean(process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim());
  const phonepe = Boolean(
    process.env.PHONEPE_MERCHANT_ID?.trim() && process.env.PHONEPE_SALT_KEY?.trim()
  );
  const r2 = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim()
  );
  const turnstile = Boolean(
    process.env.TURNSTILE_SITE_KEY?.trim() && process.env.TURNSTILE_SECRET_KEY?.trim()
  );

  return {
    smsOtpConfigured: smsTwilio,
    whatsappOtpConfigured: whatsappMeta,
    razorpayConfigured: razorpay,
    phonepeConfigured: phonepe,
    r2Configured: r2,
    turnstileConfigured: turnstile,
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY?.trim() || '',
  };
}

export async function dispatchOtpMessage(params: {
  mobile: string;
  otp: string;
  channel: 'sms' | 'whatsapp';
}): Promise<{ sent: boolean; provider?: string; error?: string }> {
  const { mobile, otp, channel } = params;
  const e164 = mobile.startsWith('+') ? mobile : `+91${mobile}`;

  if (channel === 'whatsapp') {
    const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!token || !phoneId) {
      return { sent: false, error: 'WhatsApp Cloud API credentials are not configured.' };
    }
    const resp = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: e164.replace('+', ''),
        type: 'text',
        text: { body: `Your Klassy Print verification code is ${otp}. Valid for 5 minutes.` },
      }),
    });
    if (!resp.ok) {
      return { sent: false, error: 'WhatsApp provider rejected the OTP message.' };
    }
    return { sent: true, provider: 'whatsapp_cloud_api' };
  }

  // Primary SMS via Twilio
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const fromPhone = process.env.TWILIO_PHONE_NUMBER?.trim();
  if (!sid || !authToken || !fromPhone) {
    return { sent: false, error: 'SMS provider credentials are not configured.' };
  }
  const body = new URLSearchParams();
  body.set('To', e164);
  body.set('From', fromPhone);
  body.set('Body', `Your Klassy Print OTP is ${otp}. It expires in 5 minutes.`);
  const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  if (!resp.ok) {
    return { sent: false, error: 'Twilio SMS gateway failed to dispatch OTP.' };
  }
  return { sent: true, provider: 'twilio_sms' };
}

export async function createRazorpayOrder(params: {
  amountInr: number;
  receipt: string;
}): Promise<{ ok: boolean; orderId?: string; keyId?: string; amountPaise?: number; error?: string }> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    return { ok: false, error: 'Razorpay API keys (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured.' };
  }

  const amountPaise = Math.round(params.amountInr * 100);
  const resp = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt: params.receipt,
      payment_capture: 1,
    }),
  });

  if (!resp.ok) {
    return { ok: false, error: 'Razorpay rejected order creation. Check API keys.' };
  }
  const data = (await resp.json()) as { id: string; amount: number };
  return { ok: true, orderId: data.id, keyId, amountPaise: data.amount };
}

export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string): boolean {
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keySecret || !orderId || !paymentId || !signature) return false;
  const expected = hmacSha256(keySecret, `${orderId}|${paymentId}`);
  const expectedBuf = Buffer.from(expected, 'hex');
  const providedBuf = Buffer.from(signature, 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyRazorpayWebhookSignature(rawBody: string, signature: string): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret || !signature) return false;
  const expected = hmacSha256(secret, rawBody);
  const expectedBuf = Buffer.from(expected, 'hex');
  const providedBuf = Buffer.from(signature, 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export async function initiatePhonePePayment(params: {
  merchantTransactionId: string;
  amountInr: number;
  customerId: string;
  mobile: string;
  callbackUrl: string;
  redirectUrl: string;
}): Promise<{ ok: boolean; redirectUrl?: string; error?: string }> {
  const merchantId = process.env.PHONEPE_MERCHANT_ID?.trim();
  const saltKey = process.env.PHONEPE_SALT_KEY?.trim();
  const saltIndex = process.env.PHONEPE_SALT_INDEX?.trim() || '1';
  const env = process.env.PHONEPE_ENV?.trim() || 'sandbox';

  if (!merchantId || !saltKey) {
    return { ok: false, error: 'PhonePe credentials (PHONEPE_MERCHANT_ID, PHONEPE_SALT_KEY) are not configured.' };
  }

  const baseUrl =
    env === 'production'
      ? 'https://api.phonepe.com/apis/hermes'
      : 'https://api-preprod.phonepe.com/apis/pg-sandbox';

  const payload = {
    merchantId,
    merchantTransactionId: params.merchantTransactionId,
    merchantUserId: `KP_CUST_${params.customerId}`,
    amount: Math.round(params.amountInr * 100),
    redirectUrl: params.redirectUrl,
    redirectMode: 'REDIRECT',
    callbackUrl: params.callbackUrl,
    mobileNumber: params.mobile,
    paymentInstrument: { type: 'PAY_PAGE' },
  };

  const base64Payload = Buffer.from(JSON.stringify(payload)).toString('base64');
  const apiEndpoint = '/pg/v1/pay';
  const checksum =
    crypto
      .createHash('sha256')
      .update(base64Payload + apiEndpoint + saltKey)
      .digest('hex') +
    '###' +
    saltIndex;

  const resp = await fetch(`${baseUrl}${apiEndpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-VERIFY': checksum,
    },
    body: JSON.stringify({ request: base64Payload }),
  });

  if (!resp.ok) {
    return { ok: false, error: 'PhonePe gateway failed to initiate transaction.' };
  }
  const data = (await resp.json()) as {
    success?: boolean;
    data?: { instrumentResponse?: { redirectInfo?: { url?: string } } };
  };
  const redirectUrl = data?.data?.instrumentResponse?.redirectInfo?.url;
  if (!data.success || !redirectUrl) {
    return { ok: false, error: 'PhonePe did not return a payment redirect URL.' };
  }
  return { ok: true, redirectUrl };
}

export function verifyPhonePeWebhook(base64Body: string, xVerifyHeader: string): boolean {
  const saltKey = process.env.PHONEPE_SALT_KEY?.trim();
  const saltIndex = process.env.PHONEPE_SALT_INDEX?.trim() || '1';
  if (!saltKey || !base64Body || !xVerifyHeader) return false;
  const expected =
    crypto
      .createHash('sha256')
      .update(base64Body + saltKey)
      .digest('hex') +
    '###' +
    saltIndex;
  const a = Buffer.from(expected);
  const b = Buffer.from(xVerifyHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
