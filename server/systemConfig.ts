import crypto from 'node:crypto';

export type EnvGroupKey = 'backend' | 'r2' | 'turnstile' | 'otp';

export type EnvVarKey =
  | 'VITE_API_BASE_URL'
  | 'ALLOWED_ORIGINS'
  | 'SESSION_SECRET'
  | 'R2_ACCOUNT_ID'
  | 'R2_ACCESS_KEY_ID'
  | 'R2_SECRET_ACCESS_KEY'
  | 'R2_BUCKET_NAME'
  | 'R2_PUBLIC_URL'
  | 'TURNSTILE_SITE_KEY'
  | 'TURNSTILE_SECRET_KEY'
  | 'TWILIO_ACCOUNT_SID'
  | 'TWILIO_AUTH_TOKEN'
  | 'TWILIO_PHONE_NUMBER';

export interface EnvVarDefinition {
  key: EnvVarKey;
  group: EnvGroupKey;
  label: string;
  description: string;
  isSecret: boolean;
  requiredForService: boolean;
  placeholder: string;
}

export const ENV_VAR_DEFINITIONS: EnvVarDefinition[] = [
  // Backend Configuration
  {
    key: 'VITE_API_BASE_URL',
    group: 'backend',
    label: 'API Base URL',
    description: 'Optional external backend URL. Leave blank for same-origin Cloudflare Workers /api/* routing.',
    isSecret: false,
    requiredForService: false,
    placeholder: 'https://klassy-print.example.workers.dev',
  },
  {
    key: 'ALLOWED_ORIGINS',
    group: 'backend',
    label: 'Allowed CORS Origins',
    description: 'Comma-separated origins permitted to call /api/* with credentials.',
    isSecret: false,
    requiredForService: false,
    placeholder: 'https://klassyprint.in,https://www.klassyprint.in',
  },
  {
    key: 'SESSION_SECRET',
    group: 'backend',
    label: 'Session Signing Secret',
    description: 'High-entropy server secret used to sign customer and admin sessions.',
    isSecret: true,
    requiredForService: true,
    placeholder: 'Set via Cloudflare Worker Secret',
  },

  // Cloudflare R2 Storage
  {
    key: 'R2_ACCOUNT_ID',
    group: 'r2',
    label: 'R2 Account ID',
    description: 'Cloudflare Account ID hosting your R2 media bucket.',
    isSecret: false,
    requiredForService: true,
    placeholder: '32-character Cloudflare Account ID',
  },
  {
    key: 'R2_ACCESS_KEY_ID',
    group: 'r2',
    label: 'R2 Access Key ID',
    description: 'S3-compatible R2 API token Access Key ID (stored as secret only).',
    isSecret: true,
    requiredForService: true,
    placeholder: 'Set via Cloudflare Worker Secret',
  },
  {
    key: 'R2_SECRET_ACCESS_KEY',
    group: 'r2',
    label: 'R2 Secret Access Key',
    description: 'S3-compatible R2 API token Secret Access Key (stored as secret only).',
    isSecret: true,
    requiredForService: true,
    placeholder: 'Set via Cloudflare Worker Secret',
  },
  {
    key: 'R2_BUCKET_NAME',
    group: 'r2',
    label: 'R2 Bucket Name',
    description: 'Bucket name used for product images, banners, brand logos, and customer artwork.',
    isSecret: false,
    requiredForService: true,
    placeholder: 'klassy-print-media',
  },
  {
    key: 'R2_PUBLIC_URL',
    group: 'r2',
    label: 'R2 Public URL',
    description: 'Public custom domain or r2.dev base URL for serving uploaded assets.',
    isSecret: false,
    requiredForService: false,
    placeholder: 'https://media.klassyprint.in',
  },

  // Cloudflare Turnstile
  {
    key: 'TURNSTILE_SITE_KEY',
    group: 'turnstile',
    label: 'Turnstile Site Key',
    description: 'Public widget key from Cloudflare Turnstile dashboard.',
    isSecret: false,
    requiredForService: true,
    placeholder: '0x4AAAAAA...',
  },
  {
    key: 'TURNSTILE_SECRET_KEY',
    group: 'turnstile',
    label: 'Turnstile Secret Key',
    description: 'Private Turnstile verification key used server-side.',
    isSecret: true,
    requiredForService: true,
    placeholder: 'Set via Cloudflare Worker Secret',
  },

  // SMS / OTP Configuration
  {
    key: 'TWILIO_ACCOUNT_SID',
    group: 'otp',
    label: 'Twilio Account SID',
    description: 'Twilio Account SID for real SMS OTP dispatch (stored as secret only).',
    isSecret: true,
    requiredForService: true,
    placeholder: 'Set via Cloudflare Worker Secret',
  },
  {
    key: 'TWILIO_AUTH_TOKEN',
    group: 'otp',
    label: 'Twilio Auth Token',
    description: 'Twilio Auth Token for authenticating SMS OTP requests (stored as secret only).',
    isSecret: true,
    requiredForService: true,
    placeholder: 'Set via Cloudflare Worker Secret',
  },
  {
    key: 'TWILIO_PHONE_NUMBER',
    group: 'otp',
    label: 'Twilio Phone Number',
    description: 'Verified E.164 sender phone number for outgoing OTP SMS.',
    isSecret: false,
    requiredForService: true,
    placeholder: '+1234567890',
  },
];

export const ENV_VAR_MAP = new Map<string, EnvVarDefinition>(ENV_VAR_DEFINITIONS.map((d) => [d.key, d]));

export const NON_SECRET_ENV_KEYS = new Set<EnvVarKey>(
  ENV_VAR_DEFINITIONS.filter((d) => !d.isSecret).map((d) => d.key)
);

export const SECRET_ENV_KEYS = new Set<EnvVarKey>(
  ENV_VAR_DEFINITIONS.filter((d) => d.isSecret).map((d) => d.key)
);

export interface EnvVariableStatus {
  key: EnvVarKey;
  group: EnvGroupKey;
  label: string;
  description: string;
  isSecret: boolean;
  requiredForService: boolean;
  placeholder: string;
  configured: boolean;
  source: 'env' | 'db_meta' | 'missing';
  /** ALWAYS null for secret variables. Only non-secret config values may be shown. */
  displayValue: string | null;
}

export interface ServiceHealthItem {
  status: 'connected' | 'configured' | 'partial' | 'missing' | 'error';
  configured: boolean;
  message: string;
  missingKeys?: string[];
  engine?: string;
}

export function buildEnvStatusPayload(params: {
  runtime: 'node-sqlite' | 'cloudflare-workers-d1';
  envValues: Record<string, string | undefined>;
  dbMeta: Record<string, string>;
  lastUpdated: string | null;
  dbHealth: ServiceHealthItem;
  hasNativeR2Binding?: boolean;
  secretSyncAvailable: boolean;
}) {
  const { runtime, envValues, dbMeta, lastUpdated, dbHealth, hasNativeR2Binding, secretSyncAvailable } = params;

  const variables: EnvVariableStatus[] = ENV_VAR_DEFINITIONS.map((def) => {
    const rawEnv = (envValues[def.key] || '').trim();
    if (rawEnv) {
      return {
        key: def.key,
        group: def.group,
        label: def.label,
        description: def.description,
        isSecret: def.isSecret,
        requiredForService: def.requiredForService,
        placeholder: def.placeholder,
        configured: true,
        source: 'env',
        // NEVER return secret values to frontend JavaScript or API responses
        displayValue: def.isSecret ? null : rawEnv,
      };
    }
    if (!def.isSecret) {
      const metaVal = (dbMeta[`env_meta_${def.key}`] || '').trim();
      if (metaVal) {
        return {
          key: def.key,
          group: def.group,
          label: def.label,
          description: def.description,
          isSecret: def.isSecret,
          requiredForService: def.requiredForService,
          placeholder: def.placeholder,
          configured: true,
          source: 'db_meta',
          displayValue: metaVal,
        };
      }
    }
    return {
      key: def.key,
      group: def.group,
      label: def.label,
      description: def.description,
      isSecret: def.isSecret,
      requiredForService: def.requiredForService,
      placeholder: def.placeholder,
      configured: false,
      source: 'missing',
      displayValue: null,
    };
  });

  const byKey = new Map(variables.map((v) => [v.key, v]));
  const isSet = (k: EnvVarKey) => Boolean(byKey.get(k)?.configured);

  const r2Required: EnvVarKey[] = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'];
  const r2Missing = r2Required.filter((k) => !isSet(k));
  const r2Health: ServiceHealthItem = hasNativeR2Binding
    ? {
        status: 'connected',
        configured: true,
        engine: 'Cloudflare R2 Native Binding (MEDIA_BUCKET)',
        message: 'Native Cloudflare R2 bucket binding (MEDIA_BUCKET) is attached.',
      }
    : r2Missing.length === 0
      ? {
          status: 'configured',
          configured: true,
          engine: 'Cloudflare R2 (S3 API)',
          message: 'All required R2 credentials are configured. Run Test Connection to verify live bucket access.',
        }
      : r2Missing.length < r2Required.length
        ? {
            status: 'partial',
            configured: false,
            missingKeys: r2Missing,
            engine: 'Cloudflare R2 (S3 API)',
            message: `Incomplete R2 configuration. Missing: ${r2Missing.join(', ')}.`,
          }
        : {
            status: 'missing',
            configured: false,
            missingKeys: r2Missing,
            engine: 'Cloudflare R2 (S3 API)',
            message: 'Cloudflare R2 storage is not configured. Using local storage fallback in preview.',
          };

  const turnstileRequired: EnvVarKey[] = ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'];
  const turnstileMissing = turnstileRequired.filter((k) => !isSet(k));
  const turnstileHealth: ServiceHealthItem =
    turnstileMissing.length === 0
      ? {
          status: 'configured',
          configured: true,
          engine: 'Cloudflare Turnstile',
          message: 'Turnstile keys are configured. Run Test Connection to verify Cloudflare API acceptance.',
        }
      : turnstileMissing.length === 1
        ? {
            status: 'partial',
            configured: false,
            missingKeys: turnstileMissing,
            engine: 'Cloudflare Turnstile',
            message: `Incomplete Turnstile setup. Missing: ${turnstileMissing.join(', ')}.`,
          }
        : {
            status: 'missing',
            configured: false,
            missingKeys: turnstileMissing,
            engine: 'Cloudflare Turnstile',
            message: 'Cloudflare Turnstile bot protection is not configured.',
          };

  const otpRequired: EnvVarKey[] = ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER'];
  const otpMissing = otpRequired.filter((k) => !isSet(k));
  const otpHealth: ServiceHealthItem =
    otpMissing.length === 0
      ? {
          status: 'configured',
          configured: true,
          engine: 'Twilio SMS OTP',
          message: 'Twilio OTP credentials are configured. Run Test Connection to verify live account status.',
        }
      : otpMissing.length < otpRequired.length
        ? {
            status: 'partial',
            configured: false,
            missingKeys: otpMissing,
            engine: 'Twilio SMS OTP',
            message: `Incomplete Twilio OTP setup. Missing: ${otpMissing.join(', ')}.`,
          }
        : {
            status: 'missing',
            configured: false,
            missingKeys: otpMissing,
            engine: 'Twilio SMS OTP',
            message: 'SMS OTP provider (Twilio) is not configured.',
          };

  const configuredCount = variables.filter((v) => v.configured).length;
  const totalCount = variables.length;

  return {
    runtime,
    secretSyncAvailable,
    lastUpdated,
    variables,
    health: {
      api: {
        status: 'connected' as const,
        configured: true,
        engine: runtime === 'cloudflare-workers-d1' ? 'Cloudflare Workers API' : 'Express API Server',
        message: 'Backend API is online and serving authenticated admin requests.',
      },
      database: dbHealth,
      r2: r2Health,
      turnstile: turnstileHealth,
      otp: otpHealth,
    },
    summary: {
      configuredCount,
      totalCount,
      missingCount: totalCount - configuredCount,
      scorePercent: Math.round((configuredCount / totalCount) * 100),
    },
  };
}

export function validateNonSecretValue(key: EnvVarKey, value: string): { ok: boolean; normalized: string; error?: string } {
  const trimmed = String(value || '').trim();
  if (!trimmed) return { ok: true, normalized: '' };

  if (key === 'VITE_API_BASE_URL' || key === 'R2_PUBLIC_URL') {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, normalized: '', error: `${key} must start with https:// or http://.` };
      }
      return { ok: true, normalized: trimmed.replace(/\/+$/, '') };
    } catch {
      return { ok: false, normalized: '', error: `${key} must be a valid URL.` };
    }
  }

  if (key === 'ALLOWED_ORIGINS') {
    const origins = trimmed
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    for (const o of origins) {
      if (o === '*') {
        return { ok: false, normalized: '', error: 'Wildcard (*) is not allowed in ALLOWED_ORIGINS with credentialed auth.' };
      }
      try {
        const u = new URL(o);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') {
          return { ok: false, normalized: '', error: `Invalid origin protocol in ${o}.` };
        }
      } catch {
        return { ok: false, normalized: '', error: `Invalid origin URL: ${o}.` };
      }
    }
    return { ok: true, normalized: origins.join(',') };
  }

  if (key === 'R2_ACCOUNT_ID' && !/^[a-fA-F0-9]{16,64}$/.test(trimmed)) {
    return { ok: false, normalized: '', error: 'R2_ACCOUNT_ID must be a valid hex Cloudflare Account ID.' };
  }

  if (key === 'R2_BUCKET_NAME' && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(trimmed)) {
    return { ok: false, normalized: '', error: 'R2_BUCKET_NAME must use lowercase letters, digits, or hyphens (3–63 chars).' };
  }

  if (key === 'TWILIO_PHONE_NUMBER' && !/^\+[1-9]\d{6,14}$/.test(trimmed)) {
    return { ok: false, normalized: '', error: 'TWILIO_PHONE_NUMBER must be in E.164 format (example: +14155551234).' };
  }

  if (trimmed.length > 300) {
    return { ok: false, normalized: '', error: `${key} exceeds maximum allowed length.` };
  }

  return { ok: true, normalized: trimmed };
}

function hmacBuf(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export async function testR2Connection(envValues: Record<string, string | undefined>): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
  httpStatus?: number;
}> {
  const start = Date.now();
  const accountId = (envValues.R2_ACCOUNT_ID || '').trim();
  const accessKey = (envValues.R2_ACCESS_KEY_ID || '').trim();
  const secretKey = (envValues.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (envValues.R2_BUCKET_NAME || '').trim();

  const missing: string[] = [];
  if (!accountId) missing.push('R2_ACCOUNT_ID');
  if (!accessKey) missing.push('R2_ACCESS_KEY_ID');
  if (!secretKey) missing.push('R2_SECRET_ACCESS_KEY');
  if (!bucket) missing.push('R2_BUCKET_NAME');

  if (missing.length > 0) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: `Cannot test R2: missing ${missing.join(', ')}.`,
    };
  }

  if (!/^[a-fA-F0-9]{16,64}$/.test(accountId) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: 'R2_ACCOUNT_ID or R2_BUCKET_NAME format is invalid.',
    };
  }

  const host = `${accountId}.r2.cloudflarestorage.com`;
  const endpoint = `https://${host}/${bucket}`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex('');
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['HEAD', `/${bucket}`, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmacBuf(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacBuf(kDate, 'auto');
  const kService = hmacBuf(kRegion, 's3');
  const kSigning = hmacBuf(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const resp = await fetch(endpoint, {
      method: 'HEAD',
      headers: {
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization: authorization,
      },
    });
    const latencyMs = Date.now() - start;
    if (resp.ok) {
      return { ok: true, latencyMs, httpStatus: resp.status, message: `Connected to R2 bucket "${bucket}" (${latencyMs}ms).` };
    }
    if (resp.status === 403) {
      return {
        ok: false,
        latencyMs,
        httpStatus: resp.status,
        message: 'R2 rejected credentials (HTTP 403). Check R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and bucket permissions.',
      };
    }
    if (resp.status === 404) {
      return {
        ok: false,
        latencyMs,
        httpStatus: resp.status,
        message: `R2 bucket "${bucket}" was not found (HTTP 404).`,
      };
    }
    return {
      ok: false,
      latencyMs,
      httpStatus: resp.status,
      message: `R2 returned unexpected status HTTP ${resp.status}.`,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: 'Network error while reaching Cloudflare R2 endpoint.',
    };
  }
}

export async function testTurnstileConnection(envValues: Record<string, string | undefined>): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  const start = Date.now();
  const siteKey = (envValues.TURNSTILE_SITE_KEY || '').trim();
  const secretKey = (envValues.TURNSTILE_SECRET_KEY || '').trim();
  const missing: string[] = [];
  if (!siteKey) missing.push('TURNSTILE_SITE_KEY');
  if (!secretKey) missing.push('TURNSTILE_SECRET_KEY');
  if (missing.length > 0) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: `Cannot test Turnstile: missing ${missing.join(', ')}.`,
    };
  }

  try {
    const body = new URLSearchParams();
    body.set('secret', secretKey);
    body.set('response', 'klassy-print-connection-probe');
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    const data = (await resp.json()) as { success?: boolean; 'error-codes'?: string[] };
    const latencyMs = Date.now() - start;
    const codes = Array.isArray(data['error-codes']) ? data['error-codes'] : [];
    if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) {
      return { ok: false, latencyMs, message: 'Cloudflare Turnstile rejected TURNSTILE_SECRET_KEY as invalid.' };
    }
    if (codes.includes('invalid-input-response') || data.success === true) {
      return {
        ok: true,
        latencyMs,
        message: `Cloudflare Turnstile verification API reachable and secret accepted (${latencyMs}ms).`,
      };
    }
    return {
      ok: false,
      latencyMs,
      message: `Turnstile responded with unexpected error codes: ${codes.join(', ') || 'unknown'}.`,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: 'Network error while reaching Cloudflare Turnstile siteverify API.',
    };
  }
}

export async function testTwilioConnection(envValues: Record<string, string | undefined>): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
  httpStatus?: number;
}> {
  const start = Date.now();
  const sid = (envValues.TWILIO_ACCOUNT_SID || '').trim();
  const token = (envValues.TWILIO_AUTH_TOKEN || '').trim();
  const phone = (envValues.TWILIO_PHONE_NUMBER || '').trim();
  const missing: string[] = [];
  if (!sid) missing.push('TWILIO_ACCOUNT_SID');
  if (!token) missing.push('TWILIO_AUTH_TOKEN');
  if (!phone) missing.push('TWILIO_PHONE_NUMBER');

  if (missing.length > 0) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: `Cannot test Twilio OTP: missing ${missing.join(', ')}.`,
    };
  }

  try {
    const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      },
    });
    const latencyMs = Date.now() - start;
    if (resp.ok) {
      return {
        ok: true,
        latencyMs,
        httpStatus: resp.status,
        message: `Connected to Twilio account successfully (${latencyMs}ms). No SMS was sent.`,
      };
    }
    if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
      return {
        ok: false,
        latencyMs,
        httpStatus: resp.status,
        message: `Twilio rejected credentials (HTTP ${resp.status}). Verify TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN.`,
      };
    }
    return {
      ok: false,
      latencyMs,
      httpStatus: resp.status,
      message: `Twilio returned unexpected status HTTP ${resp.status}.`,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: 'Network error while reaching Twilio REST API.',
    };
  }
}

export async function pushCloudflareWorkerSecret(params: {
  cfApiToken: string;
  cfAccountId: string;
  workerName: string;
  secretName: string;
  secretValue: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { cfApiToken, cfAccountId, workerName, secretName, secretValue } = params;
  if (!/^[a-fA-F0-9]{16,64}$/.test(cfAccountId)) {
    return { ok: false, error: 'CF_ACCOUNT_ID format is invalid.' };
  }
  if (!/^[a-z0-9][a-z0-9-_]{0,62}$/i.test(workerName)) {
    return { ok: false, error: 'CF_WORKER_NAME format is invalid.' };
  }

  try {
    const resp = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfAccountId)}/workers/scripts/${encodeURIComponent(workerName)}/secrets`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${cfApiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: secretName,
          text: secretValue,
          type: 'secret_text',
        }),
      }
    );
    if (!resp.ok) {
      return { ok: false, error: `Cloudflare Secrets API returned HTTP ${resp.status} for ${secretName}.` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: `Unable to reach Cloudflare Secrets API for ${secretName}.` };
  }
}
