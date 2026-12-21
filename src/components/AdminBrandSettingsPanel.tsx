import React, { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Copy,
  Eye,
  Mail,
  MessageCircle,
  Monitor,
  RotateCcw,
  Save,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import { appendVersion, resolveLogoForContext, useBrand } from '../context/BrandContext.tsx';
import type { BrandLogoSlot, BrandSettings } from '../types.ts';
import { KlassyLogo } from './KlassyLogo.tsx';

interface AdminBrandSettingsPanelProps {
  showAdminNotice: (type: 'success' | 'error', text: string) => void;
}

interface SlotMeta {
  slot: BrandLogoSlot;
  urlKey: keyof BrandSettings;
  label: string;
  description: string;
  previewBg: 'dark' | 'light' | 'checker';
  hint: string;
}

const LOGO_SLOTS: SlotMeta[] = [
  {
    slot: 'mainLogo',
    urlKey: 'mainLogoUrl',
    label: 'Main Website Logo',
    description: 'Primary fallback logo used anywhere a specific variant is not uploaded.',
    previewBg: 'checker',
    hint: 'PNG / SVG / WEBP recommended',
  },
  {
    slot: 'darkLogo',
    urlKey: 'darkLogoUrl',
    label: 'Dark Background Logo',
    description: 'Used in Obsidian Header, Footer, Splash Screen, and Customer Login header.',
    previewBg: 'dark',
    hint: 'White / light logo with transparent bg',
  },
  {
    slot: 'lightLogo',
    urlKey: 'lightLogoUrl',
    label: 'Light Background Logo',
    description: 'Used on white cards, Cart & Checkout drawer, Product pages, and emails.',
    previewBg: 'light',
    hint: 'Dark / colored logo with transparent bg',
  },
  {
    slot: 'squareLogo',
    urlKey: 'squareLogoUrl',
    label: 'Square Logo',
    description: 'Compact 1:1 mark for Splash Screen, mobile badge, social preview, and avatars.',
    previewBg: 'checker',
    hint: '512×512 px square recommended',
  },
  {
    slot: 'mobileLogo',
    urlKey: 'mobileLogoUrl',
    label: 'Mobile Logo',
    description: 'Compact logo shown automatically on small phone screens.',
    previewBg: 'dark',
    hint: 'Compact horizontal or icon logo',
  },
  {
    slot: 'favicon',
    urlKey: 'faviconUrl',
    label: 'Favicon & PWA App Icon',
    description: 'Browser tab icon, mobile home-screen shortcut icon, and app manifest icon.',
    previewBg: 'checker',
    hint: 'PNG / SVG 192×192 or 512×512',
  },
  {
    slot: 'invoiceLogo',
    urlKey: 'invoiceLogoUrl',
    label: 'Invoice & PDF Logo',
    description: 'Synced automatically to Customer Invoices, Delivery Challans, Receipts & PDFs.',
    previewBg: 'light',
    hint: 'High-res PNG / JPG / SVG',
  },
  {
    slot: 'adminLogo',
    urlKey: 'adminLogoUrl',
    label: 'Admin Panel Logo',
    description: 'Shown on the Admin Login screen and Admin Dashboard navigation rail.',
    previewBg: 'dark',
    hint: 'Optional custom admin mark',
  },
];

export const AdminBrandSettingsPanel: React.FC<AdminBrandSettingsPanelProps> = ({ showAdminNotice }) => {
  const { brand, applyBrandUpdate } = useBrand();
  const [form, setForm] = useState<BrandSettings>(brand);
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [confirmReset, setConfirmReset] = useState(false);
  const [emailHtml, setEmailHtml] = useState('');
  const [showEmailPreview, setShowEmailPreview] = useState(false);

  const loadBrand = async () => {
    try {
      const res = await apiFetch<{ brand: BrandSettings }>('/api/admin/brand', { isAdmin: true });
      if (res.brand) {
        setForm(res.brand);
        applyBrandUpdate(res.brand, false);
      }
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to load Brand & Logo Settings.');
    }
  };

  useEffect(() => {
    void loadBrand();
  }, []);

  const handleUpload = async (slot: BrandLogoSlot, file: File) => {
    setBusySlot(slot);
    try {
      const fd = new FormData();
      fd.append('slot', slot);
      fd.append('file', file);
      const res = await apiFetch<{ brand: BrandSettings }>('/api/admin/brand/upload', {
        method: 'POST',
        isAdmin: true,
        isFormData: true,
        body: fd,
      });
      setForm(res.brand);
      applyBrandUpdate(res.brand, true);
      showAdminNotice('success', `Logo uploaded and updated live across the entire website.`);
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setBusySlot(null);
    }
  };

  const handleRemove = async (slot: BrandLogoSlot, label: string) => {
    setBusySlot(slot);
    try {
      const res = await apiFetch<{ brand: BrandSettings }>(`/api/admin/brand/logo/${slot}`, {
        method: 'DELETE',
        isAdmin: true,
      });
      setForm(res.brand);
      applyBrandUpdate(res.brand, true);
      showAdminNotice('success', `${label} removed. Automatic fallback is now active.`);
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to remove logo.');
    } finally {
      setBusySlot(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ brand: BrandSettings }>('/api/admin/brand', {
        method: 'PUT',
        isAdmin: true,
        body: JSON.stringify(form),
      });
      setForm(res.brand);
      applyBrandUpdate(res.brand, true);
      showAdminNotice(
        'success',
        'Brand & Logo Settings saved permanently. All pages, favicon, invoices, and mobile previews updated live.'
      );
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to save Brand & Logo Settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<{ brand: BrandSettings }>('/api/admin/brand/reset', {
        method: 'POST',
        isAdmin: true,
      });
      setForm(res.brand);
      applyBrandUpdate(res.brand, true);
      setConfirmReset(false);
      showAdminNotice('success', 'Brand & Logo Settings reset to default Klassy Print K logo. Store data is untouched.');
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to reset brand settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleLoadEmailPreview = async () => {
    try {
      const res = await apiFetch<{ html: string }>('/api/admin/brand/email-preview', { isAdmin: true });
      setEmailHtml(res.html);
      setShowEmailPreview(true);
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Unable to load email template preview.');
    }
  };

  const whatsappPreview = `Hello from ${form.brandName}! ✨\nYour personalized gift order is confirmed.\nTrack anytime on our store.\n— ${form.brandName} (${form.brandTagline})`;

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      showAdminNotice('success', 'WhatsApp message template copied to clipboard.');
    }).catch(() => {});
  };

  const previewDarkLogo = resolveLogoForContext(form, 'dark');
  const previewLightLogo = resolveLogoForContext(form, 'light');
  const previewMobileLogo = resolveLogoForContext(form, 'mobile');
  const previewFavicon = resolveLogoForContext(form, 'favicon') || `/api/brand/default-icon.svg?v=${form.version}`;

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-base text-slate-950">Central Brand &amp; Logo Identity</h2>
          <p className="text-xs text-slate-500">
            Changes saved here automatically update Header, Footer, Login, Admin Panel, Splash Screen, Favicon, PWA Icon, Checkout, Invoices, PDFs &amp; Email Templates.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Default</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSaveSettings({ preventDefault: () => {} } as React.FormEvent)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {/* 8 Logo Variations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {LOGO_SLOTS.map((meta) => {
          const rawUrl = String(form[meta.urlKey] || '');
          const displayUrl = rawUrl ? appendVersion(rawUrl, form.version) : '';
          const bgStyle: React.CSSProperties =
            meta.previewBg === 'dark'
              ? { backgroundColor: '#0D0E12' }
              : meta.previewBg === 'light'
              ? { backgroundColor: '#FFFFFF' }
              : {
                  backgroundImage:
                    'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                  backgroundSize: '14px 14px',
                  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
                  backgroundColor: '#f8fafc',
                };

          return (
            <div key={meta.slot} className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-display font-bold text-sm text-slate-950">{meta.label}</h3>
                  {rawUrl ? (
                    <button
                      type="button"
                      disabled={busySlot === meta.slot}
                      onClick={() => void handleRemove(meta.slot, meta.label)}
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 shrink-0"
                      title={`Remove ${meta.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
                <p className="text-[11px] text-slate-500 leading-snug">{meta.description}</p>
              </div>

              <div
                className="h-24 rounded-xl border border-slate-200 flex items-center justify-center p-3 overflow-hidden"
                style={bgStyle}
              >
                {displayUrl ? (
                  <img
                    src={displayUrl}
                    alt={meta.label}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <div className="text-center space-y-1">
                    <KlassyLogo
                      variant={meta.previewBg === 'dark' ? 'light' : 'dark'}
                      size="sm"
                      showWordmark={meta.slot !== 'favicon' && meta.slot !== 'squareLogo'}
                      overrideUrl=""
                      disableAutoSize
                    />
                    <p className={`text-[10px] ${meta.previewBg === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>
                      Default / Auto Fallback
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{busySlot === meta.slot ? 'Uploading...' : rawUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                    className="hidden"
                    disabled={busySlot !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void handleUpload(meta.slot, f);
                    }}
                  />
                </label>
                <p className="text-[10px] text-center text-slate-400">{meta.hint}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Identity, Dimensions & Live Multi-Surface Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Controls Form */}
        <form onSubmit={handleSaveSettings} className="xl:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h3 className="font-display font-bold text-base text-slate-950">Display Controls &amp; Sizing</h3>

          <div className="grid grid-cols-1 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Brand Name</label>
              <input
                type="text"
                required
                value={form.brandName}
                onChange={(e) => setForm({ ...form, brandName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Brand Tagline</label>
              <input
                type="text"
                value={form.brandTagline}
                onChange={(e) => setForm({ ...form, brandTagline: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 cursor-pointer">
              <span className="font-semibold text-slate-800">Enable Logo</span>
              <input
                type="checkbox"
                checked={form.showLogo}
                onChange={(e) => setForm({ ...form, showLogo: e.target.checked })}
                className="accent-red-600 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 cursor-pointer">
              <span className="font-semibold text-slate-800">Show Wordmark</span>
              <input
                type="checkbox"
                checked={form.showWordmark}
                onChange={(e) => setForm({ ...form, showWordmark: e.target.checked })}
                className="accent-red-600 w-4 h-4"
              />
            </label>
          </div>

          {/* Desktop Dimensions */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3 text-xs">
            <p className="font-bold text-slate-800 flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5" /> Desktop Logo Dimensions
            </p>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600">Max Width</span>
                <span className="font-mono-tabular font-bold">{form.logoWidth}px</span>
              </div>
              <input
                type="range"
                min={32}
                max={320}
                value={form.logoWidth}
                onChange={(e) => setForm({ ...form, logoWidth: Number(e.target.value) })}
                className="w-full accent-red-600"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600">Max Height</span>
                <span className="font-mono-tabular font-bold">{form.logoHeight}px</span>
              </div>
              <input
                type="range"
                min={20}
                max={80}
                value={form.logoHeight}
                onChange={(e) => setForm({ ...form, logoHeight: Number(e.target.value) })}
                className="w-full accent-red-600"
              />
            </div>
          </div>

          {/* Mobile Dimensions */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3 text-xs">
            <p className="font-bold text-slate-800 flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5" /> Mobile Logo Dimensions
            </p>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600">Max Width</span>
                <span className="font-mono-tabular font-bold">{form.mobileLogoWidth}px</span>
              </div>
              <input
                type="range"
                min={24}
                max={220}
                value={form.mobileLogoWidth}
                onChange={(e) => setForm({ ...form, mobileLogoWidth: Number(e.target.value) })}
                className="w-full accent-red-600"
              />
            </div>
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-600">Max Height</span>
                <span className="font-mono-tabular font-bold">{form.mobileLogoHeight}px</span>
              </div>
              <input
                type="range"
                min={20}
                max={64}
                value={form.mobileLogoHeight}
                onChange={(e) => setForm({ ...form, mobileLogoHeight: Number(e.target.value) })}
                className="w-full accent-red-600"
              />
            </div>
          </div>

          {/* Alignment */}
          <div className="space-y-1.5 text-xs">
            <label className="block font-semibold text-slate-700">Logo Alignment</label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'left', label: 'Left', icon: <AlignLeft className="w-3.5 h-3.5" /> },
                { id: 'center', label: 'Center', icon: <AlignCenter className="w-3.5 h-3.5" /> },
                { id: 'right', label: 'Right', icon: <AlignRight className="w-3.5 h-3.5" /> },
              ] as const).map((al) => (
                <button
                  key={al.id}
                  type="button"
                  onClick={() => setForm({ ...form, logoAlignment: al.id })}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl border font-semibold ${
                    form.logoAlignment === al.id
                      ? 'bg-slate-950 text-white border-slate-950'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {al.icon}
                  <span>{al.label}</span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Changes & Update Live Site'}</span>
          </button>
        </form>

        {/* Live Desktop & Mobile Preview Stage */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-slate-700" />
              <h3 className="font-display font-bold text-base text-slate-950">Live Brand Preview</h3>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-50 text-xs">
              <button
                type="button"
                onClick={() => setPreviewMode('desktop')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold ${
                  previewMode === 'desktop' ? 'bg-slate-950 text-white' : 'text-slate-600'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" /> Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('mobile')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold ${
                  previewMode === 'mobile' ? 'bg-slate-950 text-white' : 'text-slate-600'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> Mobile
              </button>
            </div>
          </div>

          {/* Browser Tab Mockup */}
          <div className="rounded-xl border border-slate-200 bg-slate-100 p-2">
            <div className="inline-flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-slate-200 text-xs">
              <img src={previewFavicon} alt="Favicon Preview" className="w-4 h-4 rounded object-contain" />
              <span className="font-medium text-slate-800 truncate max-w-[200px]">
                {form.brandName} — {form.brandTagline}
              </span>
            </div>
          </div>

          {/* Header Preview */}
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-slate-500">
              {previewMode === 'desktop' ? 'Desktop Header (Dark Background)' : 'Mobile Header (Phone Width)'}
            </p>
            <div
              className={`rounded-xl bg-[#0D0E12] text-white px-4 py-3 flex items-center transition-all ${
                previewMode === 'mobile' ? 'max-w-[360px] mx-auto' : 'w-full'
              } ${
                form.logoAlignment === 'center'
                  ? 'justify-center'
                  : form.logoAlignment === 'right'
                  ? 'justify-end'
                  : 'justify-between'
              }`}
            >
              {form.showLogo ? (
                (previewMode === 'mobile' ? previewMobileLogo : previewDarkLogo) ? (
                  <img
                    src={previewMode === 'mobile' ? previewMobileLogo : previewDarkLogo}
                    alt="Header Preview"
                    style={{
                      maxWidth: `${previewMode === 'mobile' ? form.mobileLogoWidth : form.logoWidth}px`,
                      maxHeight: `${previewMode === 'mobile' ? form.mobileLogoHeight : form.logoHeight}px`,
                    }}
                    className="object-contain"
                  />
                ) : (
                  <KlassyLogo variant="light" size={previewMode === 'mobile' ? 'sm' : 'md'} overrideUrl="" />
                )
              ) : (
                <span className="font-display font-bold text-base text-white">{form.brandName}</span>
              )}
              {form.logoAlignment === 'left' && (
                <span className="text-[11px] text-slate-400">
                  {previewMode === 'desktop' ? 'Home · Categories · Track Order' : 'Menu · Cart'}
                </span>
              )}
            </div>
          </div>

          {/* Light Header & Invoice Header Preview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Light Surface / Checkout</p>
              <div className="flex items-center min-h-[40px]">
                {form.showLogo && previewLightLogo ? (
                  <img
                    src={previewLightLogo}
                    alt="Light Preview"
                    style={{ maxWidth: `${Math.min(form.logoWidth, 160)}px`, maxHeight: `${Math.min(form.logoHeight, 40)}px` }}
                    className="object-contain"
                  />
                ) : (
                  <KlassyLogo variant="dark" size="sm" overrideUrl="" />
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-blue-200 text-white space-y-2" style={{ background: 'linear-gradient(135deg, #1E3A8A 0%, #1D4ED8 100%)' }}>
              <p className="text-[10px] font-bold uppercase tracking-wider text-blue-200">Invoice / PDF Header</p>
              <div className="flex items-center gap-2.5 min-h-[40px]">
                {resolveLogoForContext(form, 'invoice') ? (
                  <img
                    src={resolveLogoForContext(form, 'invoice')}
                    alt="Invoice Logo Preview"
                    className="h-9 max-w-[120px] object-contain bg-white rounded-lg p-1"
                  />
                ) : (
                  <div className="bg-white rounded-lg px-2 py-1">
                    <KlassyLogo variant="dark" size="sm" showWordmark={false} overrideUrl="" />
                  </div>
                )}
                <span className="font-display font-bold text-sm truncate">{form.brandName}</span>
              </div>
            </div>
          </div>

          {/* Email Template & WhatsApp Message Preview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleLoadEmailPreview()}
              className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-left space-y-1 transition-colors"
            >
              <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-red-600" /> Preview Email Template
              </p>
              <p className="text-[11px] text-slate-500">
                Inspect live order confirmation email with your current central logo.
              </p>
            </button>

            <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-700" /> WhatsApp Message
                </p>
                <button
                  type="button"
                  onClick={() => copyText(whatsappPreview)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-emerald-200 text-[10px] font-semibold text-emerald-800"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>
              <p className="text-[10px] text-emerald-900 whitespace-pre-line leading-snug line-clamp-3">
                {whatsappPreview}
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Active Brand Asset Version: <strong className="font-mono-tabular">v{form.version}</strong> · Supported formats: PNG, JPG, JPEG, SVG (sanitized), WEBP.
          </p>
        </div>
      </div>

      {/* Sandboxed Email Template Modal */}
      {showEmailPreview && (
        <div className="fixed inset-0 z-[75] bg-slate-950/70 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-2xl w-full bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display font-bold text-sm text-slate-950">Branded Order Email Preview</h3>
              <button
                type="button"
                onClick={() => setShowEmailPreview(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <iframe
              title="Email Template Preview"
              sandbox=""
              srcDoc={emailHtml}
              className="w-full h-[520px] border-0 bg-[#F5F6F8]"
            />
          </div>
        </div>
      )}

      {/* Reset to Default Confirmation Modal */}
      {confirmReset && (
        <div className="fixed inset-0 z-[75] bg-slate-950/65 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-slate-950">Reset Brand &amp; Logo Settings?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  This restores the default Klassy Print K logo and sizing across the site. Your products, orders, customers, invoices, and admin accounts will NOT be affected.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmReset()}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                {saving ? 'Resetting...' : 'Reset to Default'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
