import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Wifi,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api.ts';

type EnvGroupKey = 'backend' | 'r2' | 'turnstile' | 'otp';
type TestServiceKey = 'api' | 'database' | 'r2' | 'turnstile' | 'otp';

interface EnvVariableStatus {
  key: string;
  group: EnvGroupKey;
  label: string;
  description: string;
  isSecret: boolean;
  requiredForService: boolean;
  placeholder: string;
  configured: boolean;
  source: 'env' | 'db_meta' | 'missing';
  displayValue: string | null;
}

interface ServiceHealthItem {
  status: 'connected' | 'configured' | 'partial' | 'missing' | 'error';
  configured: boolean;
  message: string;
  missingKeys?: string[];
  engine?: string;
}

interface SystemEnvPayload {
  runtime: 'node-sqlite' | 'cloudflare-workers-d1';
  secretSyncAvailable: boolean;
  lastUpdated: string | null;
  variables: EnvVariableStatus[];
  health: {
    api: ServiceHealthItem;
    database: ServiceHealthItem;
    r2: ServiceHealthItem;
    turnstile: ServiceHealthItem;
    otp: ServiceHealthItem;
  };
  summary: {
    configuredCount: number;
    totalCount: number;
    missingCount: number;
    scorePercent: number;
  };
}

interface TestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  testedAt: string;
}

interface UpdateResponse {
  ok: boolean;
  updatedNonSecretKeys: string[];
  syncedSecretKeys: string[];
  secretSyncRequired: string[];
  secretErrors: Array<{ key: string; error: string }>;
  wranglerCommands: string[];
  lastUpdated: string | null;
  config: SystemEnvPayload;
}

interface AdminEnvSettingsPanelProps {
  showAdminNotice: (type: 'success' | 'error', text: string) => void;
}

const GROUP_META: Array<{ key: EnvGroupKey; title: string; subtitle: string; icon: React.ReactNode }> = [
  {
    key: 'backend',
    title: 'Backend Configuration',
    subtitle: 'API routing, CORS origins, and server session signing secret.',
    icon: <Server className="w-4 h-4 text-slate-700" />,
  },
  {
    key: 'r2',
    title: 'Cloudflare R2 Storage',
    subtitle: 'Object storage settings for product images, banners, brand logos, and customer artwork.',
    icon: <Cloud className="w-4 h-4 text-sky-600" />,
  },
  {
    key: 'turnstile',
    title: 'Cloudflare Turnstile',
    subtitle: 'Privacy-first bot protection for customer signup and OTP requests.',
    icon: <ShieldCheck className="w-4 h-4 text-emerald-600" />,
  },
  {
    key: 'otp',
    title: 'SMS / OTP Configuration',
    subtitle: 'Twilio SMS gateway credentials for real customer OTP delivery.',
    icon: <MessageSquare className="w-4 h-4 text-red-600" />,
  },
];

const HEALTH_CARDS: Array<{ key: TestServiceKey; title: string; icon: React.ReactNode }> = [
  { key: 'api', title: 'Backend API', icon: <Server className="w-4 h-4" /> },
  { key: 'database', title: 'Cloudflare D1 / DB', icon: <Database className="w-4 h-4" /> },
  { key: 'r2', title: 'R2 Storage', icon: <Cloud className="w-4 h-4" /> },
  { key: 'turnstile', title: 'Turnstile', icon: <ShieldCheck className="w-4 h-4" /> },
  { key: 'otp', title: 'SMS / OTP', icon: <MessageSquare className="w-4 h-4" /> },
];

export const AdminEnvSettingsPanel: React.FC<AdminEnvSettingsPanelProps> = ({ showAdminNotice }) => {
  const [data, setData] = useState<SystemEnvPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);

  // Separate form state: non-secret inputs can prefill; secret inputs ALWAYS stay blank by default
  const [nonSecretDraft, setNonSecretDraft] = useState<Record<string, string>>({});
  const [secretDraft, setSecretDraft] = useState<Record<string, string>>({});

  const [testingService, setTestingService] = useState<TestServiceKey | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [testResults, setTestResults] = useState<Partial<Record<TestServiceKey, TestResult>>>({});

  const [wranglerCommands, setWranglerCommands] = useState<string[]>([]);
  const [saveFeedback, setSaveFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  const hydrateDraft = (payload: SystemEnvPayload) => {
    const nextNonSecret: Record<string, string> = {};
    for (const v of payload.variables) {
      if (!v.isSecret) {
        nextNonSecret[v.key] = v.displayValue || '';
      }
    }
    setNonSecretDraft(nextNonSecret);
  };

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch<SystemEnvPayload>('/api/admin/system/env', { isAdmin: true });
      setData(res);
      hydrateDraft(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load environment configuration.';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleTestService = async (service: TestServiceKey) => {
    setTestingService(service);
    try {
      const res = await apiFetch<TestResult & { service: TestServiceKey }>('/api/admin/system/test-connection', {
        method: 'POST',
        body: JSON.stringify({ service }),
        isAdmin: true,
      });
      setTestResults((prev) => ({
        ...prev,
        [service]: {
          ok: res.ok,
          latencyMs: res.latencyMs,
          message: res.message,
          testedAt: res.testedAt,
        },
      }));
      showAdminNotice(res.ok ? 'success' : 'error', `${service.toUpperCase()}: ${res.message}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Connection test failed for ${service}.`;
      setTestResults((prev) => ({
        ...prev,
        [service]: {
          ok: false,
          latencyMs: 0,
          message: msg,
          testedAt: new Date().toISOString(),
        },
      }));
      showAdminNotice('error', msg);
    } finally {
      setTestingService(null);
    }
  };

  const handleTestAll = async () => {
    setTestingAll(true);
    for (const card of HEALTH_CARDS) {
      await handleTestService(card.key);
    }
    setTestingAll(false);
  };

  const handleCopyCommand = async (key: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      showAdminNotice('error', 'Unable to copy command to clipboard.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || saving) return;

    const updates: Record<string, string> = {};
    for (const v of data.variables) {
      if (v.isSecret) {
        const val = (secretDraft[v.key] || '').trim();
        if (val) updates[v.key] = val;
      } else {
        const nextVal = (nonSecretDraft[v.key] || '').trim();
        const currentVal = (v.displayValue || '').trim();
        if (nextVal !== currentVal) {
          updates[v.key] = nextVal;
        }
      }
    }

    if (Object.keys(updates).length === 0) {
      setSaveFeedback({ type: 'warning', text: 'No configuration changes detected.' });
      return;
    }

    setSaving(true);
    setSaveFeedback(null);
    setWranglerCommands([]);

    try {
      const res = await apiFetch<UpdateResponse>('/api/admin/system/env', {
        method: 'PUT',
        body: JSON.stringify({ updates }),
        isAdmin: true,
      });

      setData(res.config);
      hydrateDraft(res.config);
      // Immediately clear secret fields from browser memory after submission
      setSecretDraft({});

      const messages: string[] = [];
      if (res.updatedNonSecretKeys.length > 0) {
        messages.push(`Saved ${res.updatedNonSecretKeys.length} config setting(s): ${res.updatedNonSecretKeys.join(', ')}.`);
      }
      if (res.syncedSecretKeys.length > 0) {
        messages.push(`Synced ${res.syncedSecretKeys.length} secret(s) to Cloudflare Worker Secrets.`);
      }
      if (res.secretSyncRequired.length > 0) {
        setWranglerCommands(res.wranglerCommands || []);
        messages.push(
          `For security, secret values are never stored in the database. Configure ${res.secretSyncRequired.join(
            ', '
          )} as Cloudflare Worker Secrets using the commands below.`
        );
      }

      if (res.secretErrors.length > 0) {
        const errText = res.secretErrors.map((x) => `${x.key}: ${x.error}`).join(' ');
        setSaveFeedback({ type: 'error', text: errText });
        showAdminNotice('error', errText);
      } else if (res.secretSyncRequired.length > 0) {
        const warnText = messages.join(' ');
        setSaveFeedback({ type: 'warning', text: warnText });
        showAdminNotice('success', 'Non-secret settings saved; secret CLI commands shown below.');
      } else {
        const okText = messages.join(' ') || 'Configuration updated securely.';
        setSaveFeedback({ type: 'success', text: okText });
        showAdminNotice('success', okText);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update configuration.';
      setSaveFeedback({ type: 'error', text: msg });
      showAdminNotice('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const renderStatusPill = (status: ServiceHealthItem['status']) => {
    if (status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" /> Connected
        </span>
      );
    }
    if (status === 'configured') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
          <CheckCircle2 className="w-3 h-3" /> Configured
        </span>
      );
    }
    if (status === 'partial') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          <AlertTriangle className="w-3 h-3" /> Partial
        </span>
      );
    }
    if (status === 'error') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
          <XCircle className="w-3 h-3" /> Error
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
        <XCircle className="w-3 h-3" /> Missing
      </span>
    );
  };

  if (loading) {
    return (
      <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-xs text-slate-500">
        Loading live environment and connection status...
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="p-6 rounded-2xl bg-red-50 border border-red-200 space-y-3 text-xs text-red-700">
        <div className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{loadError || 'Unable to load system configuration.'}</span>
        </div>
        <button
          type="button"
          onClick={loadConfig}
          className="px-4 py-2 rounded-xl bg-red-600 text-white font-semibold hover:bg-red-700"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Configuration Health Header Banner */}
      <div className="p-5 rounded-2xl bg-[#0D0E12] text-white flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-red-400" />
            <h2 className="font-display font-bold text-lg">Environment &amp; API Settings</h2>
          </div>
          <p className="text-xs text-slate-300">
            Runtime:{' '}
            <span className="font-mono-tabular text-white font-semibold">
              {data.runtime === 'cloudflare-workers-d1' ? 'Cloudflare Workers + D1 (DB)' : 'Node Preview + SQLite'}
            </span>
            {' · '}
            Last Updated:{' '}
            <span className="font-mono-tabular text-white">
              {data.lastUpdated ? new Date(data.lastUpdated).toLocaleString() : 'Not updated via Admin yet'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/10 text-xs">
            <span className="text-slate-300">Health Score: </span>
            <span className="font-mono-tabular font-bold text-white">{data.summary.scorePercent}%</span>
            <span className="text-slate-400 ml-1">
              ({data.summary.configuredCount}/{data.summary.totalCount})
            </span>
          </div>
          <button
            type="button"
            onClick={loadConfig}
            disabled={loading || testingAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={handleTestAll}
            disabled={testingAll || testingService !== null}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-semibold transition-colors disabled:opacity-60"
          >
            <Wifi className="w-3.5 h-3.5" /> {testingAll ? 'Testing...' : 'Test All Connections'}
          </button>
        </div>
      </div>

      {/* Zero Secret Exposure Security Notice */}
      <div className="p-4 rounded-2xl bg-slate-900/5 border border-slate-200 flex items-start gap-3 text-xs text-slate-700">
        <Lock className="w-4 h-4 text-slate-900 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-slate-950">
            Secret keys are never exposed to the browser or stored in plaintext database tables.
          </p>
          <p>
            Existing secrets display only <strong>Configured</strong> or <strong>Not Configured</strong>.{' '}
            {data.secretSyncAvailable ? (
              <span className="text-emerald-700 font-semibold">
                Encrypted Cloudflare Worker Secret sync is enabled on this server.
              </span>
            ) : (
              <span>
                To set or rotate secrets on Cloudflare Workers, run{' '}
                <code className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono-tabular">
                  npx wrangler secret put &lt;NAME&gt;
                </code>{' '}
                or configure them under <strong>Workers &amp; Pages → klassy-print → Settings → Variables and Secrets</strong>.
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Connection Health Dashboard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {HEALTH_CARDS.map((card) => {
          const item = data.health[card.key];
          const testRes = testResults[card.key];
          const isTesting = testingService === card.key;
          return (
            <div
              key={card.key}
              className="p-4 rounded-2xl bg-white border border-slate-200/80 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    {card.icon}
                    {card.title}
                  </span>
                  {renderStatusPill(item.status)}
                </div>
                {item.engine && <p className="text-[11px] font-mono-tabular text-slate-400">{item.engine}</p>}
                <p className="text-[11px] text-slate-600 leading-relaxed">{item.message}</p>

                {testRes && (
                  <div
                    className={`p-2 rounded-xl border text-[11px] leading-snug ${
                      testRes.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    <p className="font-semibold">
                      {testRes.ok ? `Verified (${testRes.latencyMs}ms)` : 'Test Failed'}
                    </p>
                    <p className="mt-0.5">{testRes.message}</p>
                    <p className="text-[10px] opacity-75 mt-0.5 font-mono-tabular">
                      {new Date(testRes.testedAt).toLocaleTimeString()}
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleTestService(card.key)}
                disabled={isTesting || testingAll}
                className="w-full py-2 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
              >
                <Wifi className="w-3.5 h-3.5" />
                {isTesting ? 'Testing...' : 'Test Connection'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Save Feedback & Wrangler CLI Commands */}
      {saveFeedback && (
        <div
          role="status"
          className={`p-4 rounded-2xl border text-xs space-y-2 ${
            saveFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : saveFeedback.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <p className="font-semibold">{saveFeedback.text}</p>
          {wranglerCommands.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {wranglerCommands.map((cmd) => (
                <div
                  key={cmd}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-amber-200 font-mono-tabular text-[11px] text-slate-900"
                >
                  <code className="truncate">{cmd}</code>
                  <button
                    type="button"
                    onClick={() => handleCopyCommand(cmd, cmd)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-sans font-semibold text-[11px] shrink-0"
                  >
                    <Copy className="w-3 h-3" /> {copiedKey === cmd ? 'Copied' : 'Copy'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Environment Variable Groups Form */}
      <form onSubmit={handleSave} className="space-y-5">
        {GROUP_META.map((group) => {
          const groupVars = data.variables.filter((v) => v.group === group.key);
          return (
            <section
              key={group.key}
              className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4"
            >
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                  {group.icon}
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm text-slate-950">{group.title}</h3>
                  <p className="text-[11px] text-slate-500">{group.subtitle}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groupVars.map((v) => {
                  const cliCmd = `npx wrangler secret put ${v.key}`;
                  return (
                    <div
                      key={v.key}
                      className="p-3.5 rounded-xl bg-[#F8F8FA] border border-slate-200/70 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <label htmlFor={`env-${v.key}`} className="font-mono-tabular font-bold text-slate-900">
                            {v.key}
                          </label>
                          <p className="text-[11px] text-slate-500">{v.label}</p>
                        </div>
                        {v.configured ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                            <CheckCircle2 className="w-3 h-3" /> Configured
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200 shrink-0">
                            <XCircle className="w-3 h-3" /> Missing
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-600 leading-snug">{v.description}</p>

                      {v.isSecret ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2">
                            <input
                              id={`env-${v.key}`}
                              type="password"
                              autoComplete="new-password"
                              value={secretDraft[v.key] || ''}
                              onChange={(e) => setSecretDraft((prev) => ({ ...prev, [v.key]: e.target.value }))}
                              placeholder={
                                v.configured
                                  ? 'Configured (enter new value to rotate)'
                                  : 'Not configured — enter value to sync'
                              }
                              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-500"
                            />
                            <button
                              type="button"
                              title={`Copy ${cliCmd}`}
                              onClick={() => handleCopyCommand(v.key, cliCmd)}
                              className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedKey === v.key ? 'Copied' : 'CLI'}
                            </button>
                          </div>
                          <p className="text-[10px] text-slate-500 inline-flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" />
                            Secret value is never displayed or stored in D1/SQLite.
                            {v.source === 'env' ? ' Source: Server Secret / Env.' : ''}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <input
                            id={`env-${v.key}`}
                            type="text"
                            value={nonSecretDraft[v.key] ?? ''}
                            onChange={(e) => setNonSecretDraft((prev) => ({ ...prev, [v.key]: e.target.value }))}
                            placeholder={v.placeholder}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-500"
                          />
                          <p className="text-[10px] text-slate-500">
                            Source:{' '}
                            {v.source === 'env'
                              ? 'Cloudflare Worker / Server Environment (takes priority)'
                              : v.source === 'db_meta'
                                ? 'Saved Admin Config (store_settings)'
                                : 'Not Configured'}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-slate-200">
          <div className="text-xs text-slate-600">
            Changes to non-secret config are recorded in <strong>Audit Logs</strong> without storing secret values.
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Updating Configuration...' : 'Update Configuration'}
          </button>
        </div>
      </form>
    </div>
  );
};
