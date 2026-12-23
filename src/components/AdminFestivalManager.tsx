import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Monitor,
  Plus,
  Power,
  RefreshCw,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import type {
  FestivalBannerItem,
  FestivalCampaign,
  FestivalComputedState,
  FestivalEffectsConfig,
  FestivalPresetKey,
  FestivalThemeConfig,
} from '../types.ts';
import { FESTIVAL_PRESETS, getFestivalPreset } from '../utils/festivalPresets.ts';
import { FestivalExperience } from './FestivalExperience.tsx';

interface AdminFestivalManagerProps {
  showAdminNotice: (type: 'success' | 'error', text: string) => void;
}

interface CampaignDraft {
  id: number | null;
  name: string;
  presetKey: FestivalPresetKey;
  headline: string;
  subtitle: string;
  offerLine: string;
  ctaText: string;
  ctaLink: string;
  theme: FestivalThemeConfig;
  effects: FestivalEffectsConfig;
  startAt: string;
  endAt: string;
  countdownTarget: string;
  showCountdown: boolean;
  isEnabled: boolean;
  status: 'draft' | 'published' | 'paused';
  priority: number;
}

function toLocalDatetimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDatetimeInput(val: string): string | null {
  if (!val.trim()) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function getNextNewYearLocal(): string {
  const now = new Date();
  const nextYear = now.getFullYear() + 1;
  return `${nextYear}-01-01T00:00`;
}

function buildDraftFromPreset(presetKey: FestivalPresetKey): CampaignDraft {
  const preset = getFestivalPreset(presetKey);
  return {
    id: null,
    name: preset.label,
    presetKey: preset.key,
    headline: preset.headline,
    subtitle: preset.subtitle,
    offerLine: preset.offerLine,
    ctaText: preset.ctaText,
    ctaLink: '#catalog',
    theme: {
      bgFrom: preset.bgFrom,
      bgVia: preset.bgVia,
      bgTo: preset.bgTo,
      accentColor: preset.accentColor,
      secondaryAccent: preset.secondaryAccent,
      textColor: preset.textColor,
      badgeText: preset.badgeText,
      typographyStyle: preset.typographyStyle,
    },
    effects: {
      ...preset.effects,
      music: false,
    },
    startAt: '',
    endAt: '',
    countdownTarget: preset.defaultCountdown ? getNextNewYearLocal() : '',
    showCountdown: Boolean(preset.defaultCountdown),
    isEnabled: true,
    status: 'draft',
    priority: 10,
  };
}

function draftFromCampaign(c: FestivalCampaign): CampaignDraft {
  return {
    id: c.id,
    name: c.name,
    presetKey: c.presetKey,
    headline: c.headline,
    subtitle: c.subtitle,
    offerLine: c.offerLine,
    ctaText: c.ctaText,
    ctaLink: c.ctaLink,
    theme: { ...c.theme },
    effects: { ...c.effects },
    startAt: toLocalDatetimeInput(c.startAt),
    endAt: toLocalDatetimeInput(c.endAt),
    countdownTarget: toLocalDatetimeInput(c.countdownTarget),
    showCountdown: c.showCountdown,
    isEnabled: c.isEnabled,
    status: c.status,
    priority: c.priority,
  };
}

const STATE_STYLES: Record<FestivalComputedState, { label: string; cls: string }> = {
  live: { label: 'LIVE NOW', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  scheduled: { label: 'SCHEDULED', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  ended: { label: 'ENDED', cls: 'bg-slate-200 text-slate-700 border-slate-300' },
  paused: { label: 'PAUSED', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  draft: { label: 'DRAFT', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const EMPTY_BANNER_FORM = {
  title: '',
  subtitle: '',
  desktopImageUrl: '',
  mobileImageUrl: '',
  ctaText: 'Shop Now',
  targetLink: '#catalog',
  startAt: '',
  endAt: '',
  isVisible: true,
  sortOrder: 0,
};

export const AdminFestivalManager: React.FC<AdminFestivalManagerProps> = ({ showAdminNotice }) => {
  const [campaigns, setCampaigns] = useState<FestivalCampaign[]>([]);
  const [r2Active, setR2Active] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [draft, setDraft] = useState<CampaignDraft | null>(null);
  const [previewCampaign, setPreviewCampaign] = useState<FestivalCampaign | null>(null);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [deleteTarget, setDeleteTarget] = useState<FestivalCampaign | null>(null);

  // Banner upload form state
  const [bannerForm, setBannerForm] = useState(EMPTY_BANNER_FORM);
  const [uploadingDesktop, setUploadingDesktop] = useState(false);
  const [uploadingMobile, setUploadingMobile] = useState(false);
  const [savingBanner, setSavingBanner] = useState(false);

  const loadCampaigns = useCallback(() => {
    setLoading(true);
    apiFetch<{ campaigns: FestivalCampaign[]; r2Active: boolean }>('/api/admin/festivals', { isAdmin: true })
      .then((res) => {
        setCampaigns(res.campaigns || []);
        setR2Active(Boolean(res.r2Active));
      })
      .catch((err) => {
        showAdminNotice('error', err instanceof Error ? err.message : 'Failed to load festival campaigns.');
      })
      .finally(() => setLoading(false));
  }, [showAdminNotice]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  const activeDraftCampaignObj = useMemo<FestivalCampaign | null>(() => {
    if (!draft) return null;
    const matched = draft.id ? campaigns.find((c) => c.id === draft.id) : null;
    return {
      id: draft.id || 0,
      name: draft.name,
      presetKey: draft.presetKey,
      headline: draft.headline,
      subtitle: draft.subtitle,
      offerLine: draft.offerLine,
      ctaText: draft.ctaText,
      ctaLink: draft.ctaLink,
      theme: draft.theme,
      effects: draft.effects,
      startAt: fromLocalDatetimeInput(draft.startAt),
      endAt: fromLocalDatetimeInput(draft.endAt),
      countdownTarget: fromLocalDatetimeInput(draft.countdownTarget),
      showCountdown: draft.showCountdown,
      isEnabled: draft.isEnabled,
      status: draft.status,
      priority: draft.priority,
      banners: matched?.banners || [],
    };
  }, [draft, campaigns]);

  const currentSavedCampaign = useMemo(() => {
    if (!draft?.id) return null;
    return campaigns.find((c) => c.id === draft.id) || null;
  }, [draft, campaigns]);

  const applyPreset = (key: FestivalPresetKey) => {
    const p = getFestivalPreset(key);
    setDraft((prev) => {
      if (!prev) return buildDraftFromPreset(key);
      return {
        ...prev,
        presetKey: p.key,
        name: prev.id ? prev.name : p.label,
        headline: p.headline,
        subtitle: p.subtitle,
        offerLine: p.offerLine,
        ctaText: p.ctaText,
        theme: {
          bgFrom: p.bgFrom,
          bgVia: p.bgVia,
          bgTo: p.bgTo,
          accentColor: p.accentColor,
          secondaryAccent: p.secondaryAccent,
          textColor: p.textColor,
          badgeText: p.badgeText,
          typographyStyle: p.typographyStyle,
        },
        effects: {
          ...p.effects,
          music: prev.effects.music,
        },
        showCountdown: p.defaultCountdown ? true : prev.showCountdown,
        countdownTarget: p.defaultCountdown && !prev.countdownTarget ? getNextNewYearLocal() : prev.countdownTarget,
      };
    });
  };

  const handleSaveCampaign = async (overrideStatus?: 'draft' | 'published' | 'paused') => {
    if (!draft) return;
    if (!draft.name.trim()) {
      showAdminNotice('error', 'Please enter a campaign name.');
      return;
    }
    const payload = {
      name: draft.name.trim(),
      presetKey: draft.presetKey,
      headline: draft.headline.trim() || draft.name.trim(),
      subtitle: draft.subtitle.trim(),
      offerLine: draft.offerLine.trim(),
      ctaText: draft.ctaText.trim() || 'Shop Now',
      ctaLink: draft.ctaLink.trim() || '#catalog',
      theme: draft.theme,
      effects: draft.effects,
      startAt: fromLocalDatetimeInput(draft.startAt),
      endAt: fromLocalDatetimeInput(draft.endAt),
      countdownTarget: fromLocalDatetimeInput(draft.countdownTarget),
      showCountdown: draft.showCountdown,
      isEnabled: draft.isEnabled,
      status: overrideStatus ?? draft.status,
      priority: Number(draft.priority) || 0,
    };

    setSaving(true);
    try {
      const res = draft.id
        ? await apiFetch<{ ok: boolean; campaign: FestivalCampaign }>(`/api/admin/festivals/${draft.id}`, {
            method: 'PUT',
            isAdmin: true,
            body: JSON.stringify(payload),
          })
        : await apiFetch<{ ok: boolean; campaign: FestivalCampaign }>('/api/admin/festivals', {
            method: 'POST',
            isAdmin: true,
            body: JSON.stringify(payload),
          });
      showAdminNotice(
        'success',
        overrideStatus === 'published'
          ? `"${res.campaign.name}" published and saved permanently.`
          : `Festival campaign "${res.campaign.name}" saved.`
      );
      setDraft(draftFromCampaign(res.campaign));
      loadCampaigns();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to save campaign.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (c: FestivalCampaign) => {
    setBusyId(c.id);
    try {
      const res = await apiFetch<{ ok: boolean; campaign: FestivalCampaign }>(
        `/api/admin/festivals/${c.id}/toggle`,
        {
          method: 'POST',
          isAdmin: true,
          body: JSON.stringify({ isEnabled: !c.isEnabled }),
        }
      );
      showAdminNotice(
        'success',
        res.campaign.isEnabled
          ? `"${res.campaign.name}" enabled.`
          : `"${res.campaign.name}" paused. Original store theme restored.`
      );
      loadCampaigns();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to toggle campaign.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await apiFetch(`/api/admin/festivals/${deleteTarget.id}`, {
        method: 'DELETE',
        isAdmin: true,
      });
      showAdminNotice('success', `Deleted "${deleteTarget.name}" permanently.`);
      if (draft?.id === deleteTarget.id) setDraft(null);
      setDeleteTarget(null);
      loadCampaigns();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to delete campaign.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadBannerFile = async (slot: 'desktop' | 'mobile', file: File) => {
    const setBusy = slot === 'desktop' ? setUploadingDesktop : setUploadingMobile;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch<{ url: string; storageProvider: string }>(
        '/api/admin/festivals/upload-banner',
        {
          method: 'POST',
          isAdmin: true,
          isFormData: true,
          body: fd,
        }
      );
      setBannerForm((prev) =>
        slot === 'desktop'
          ? { ...prev, desktopImageUrl: res.url }
          : { ...prev, mobileImageUrl: res.url }
      );
      showAdminNotice(
        'success',
        `${slot === 'desktop' ? 'Desktop' : 'Mobile'} banner uploaded (${res.storageProvider.toUpperCase()}).`
      );
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Banner upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddBannerSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft?.id) {
      showAdminNotice('error', 'Save the campaign first before attaching banner slides.');
      return;
    }
    if (!bannerForm.desktopImageUrl.trim() && !bannerForm.mobileImageUrl.trim()) {
      showAdminNotice('error', 'Upload or provide a desktop or mobile banner image URL.');
      return;
    }
    setSavingBanner(true);
    try {
      await apiFetch(`/api/admin/festivals/${draft.id}/banners`, {
        method: 'POST',
        isAdmin: true,
        body: JSON.stringify({
          title: bannerForm.title.trim(),
          subtitle: bannerForm.subtitle.trim(),
          desktopImageUrl: bannerForm.desktopImageUrl.trim(),
          mobileImageUrl: bannerForm.mobileImageUrl.trim(),
          ctaText: bannerForm.ctaText.trim() || 'Shop Now',
          targetLink: bannerForm.targetLink.trim() || '#catalog',
          startAt: fromLocalDatetimeInput(bannerForm.startAt),
          endAt: fromLocalDatetimeInput(bannerForm.endAt),
          isVisible: bannerForm.isVisible,
          sortOrder: Number(bannerForm.sortOrder) || 0,
        }),
      });
      setBannerForm(EMPTY_BANNER_FORM);
      showAdminNotice('success', 'Festival banner slide added.');
      loadCampaigns();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to add banner slide.');
    } finally {
      setSavingBanner(false);
    }
  };

  const handleToggleBannerVisibility = async (b: FestivalBannerItem) => {
    try {
      await apiFetch(`/api/admin/festivals/banners/${b.id}`, {
        method: 'PUT',
        isAdmin: true,
        body: JSON.stringify({ isVisible: !b.isVisible }),
      });
      loadCampaigns();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to update banner visibility.');
    }
  };

  const handleDeleteBannerSlide = async (bannerId: number) => {
    try {
      await apiFetch(`/api/admin/festivals/banners/${bannerId}`, {
        method: 'DELETE',
        isAdmin: true,
      });
      showAdminNotice('success', 'Banner slide deleted.');
      loadCampaigns();
    } catch (err) {
      showAdminNotice('error', err instanceof Error ? err.message : 'Failed to delete banner slide.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="p-5 rounded-2xl bg-white border border-slate-200/80 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-red-600" />
            <h2 className="font-display font-bold text-lg text-slate-950">Festival Manager</h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                r2Active
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
            >
              {r2Active ? 'R2 Storage Connected' : 'Local Preview Storage'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Schedule seasonal themes, banners &amp; lightweight effects. When a campaign ends or is paused, the original Klassy Print theme restores automatically.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadCampaigns}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setDraft(buildDraftFromPreset('happy-new-year'))}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
          >
            <Plus className="w-4 h-4" />
            Create Festival Campaign
          </button>
        </div>
      </div>

      {/* Campaign List */}
      <div className="space-y-3">
        {loading ? (
          <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-xs text-slate-500">
            Loading festival campaigns...
          </div>
        ) : campaigns.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white border border-dashed border-slate-300 text-center space-y-3">
            <Sparkles className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-900">No festival campaigns yet</p>
              <p className="text-xs text-slate-500">
                Your store is currently displaying the default Klassy Print theme. Create a campaign like Happy New Year or Diwali to get started.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDraft(buildDraftFromPreset('happy-new-year'))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-red-600 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Create Happy New Year Campaign
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {campaigns.map((c) => {
              const stateMeta = STATE_STYLES[c.computedState || 'draft'];
              const preset = getFestivalPreset(c.presetKey);
              return (
                <div
                  key={c.id}
                  className="p-4 rounded-2xl bg-white border border-slate-200/80 flex flex-col justify-between gap-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-base">{preset.emoji}</span>
                        <h3 className="font-display font-bold text-sm text-slate-950 truncate">{c.name}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${stateMeta.cls}`}>
                          {stateMeta.label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate">{c.headline}</p>
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono-tabular flex-wrap pt-1">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {c.startAt ? new Date(c.startAt).toLocaleDateString('en-IN') : 'Immediate'} →{' '}
                          {c.endAt ? new Date(c.endAt).toLocaleDateString('en-IN') : 'No end date'}
                        </span>
                        <span>{c.banners?.length || 0} banners</span>
                        <span>Priority {c.priority}</span>
                      </div>
                    </div>
                    <div
                      className="w-10 h-10 rounded-xl shrink-0 border border-slate-200"
                      style={{
                        background: `linear-gradient(135deg, ${c.theme.bgFrom}, ${c.theme.bgVia}, ${c.theme.accentColor})`,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 flex-wrap">
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => handleToggleEnabled(c)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                        c.isEnabled
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                      {c.isEnabled ? 'Enabled' : 'Disabled'}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewDevice('desktop');
                          setPreviewCampaign(c);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="w-3 h-3" /> Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(draftFromCampaign(c));
                          setBannerForm(EMPTY_BANNER_FORM);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0D0E12] text-white text-[11px] font-semibold hover:bg-red-600"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(c)}
                        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Builder */}
      {draft && (
        <div className="p-5 md:p-6 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="font-display font-bold text-base text-slate-950">
                {draft.id ? `Edit Campaign: ${draft.name}` : 'Create New Festival Campaign'}
              </h3>
              <p className="text-xs text-slate-500">
                Pick a preset, customize colors &amp; effects, upload desktop/mobile banners, then preview before publishing.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {activeDraftCampaignObj && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDevice('desktop');
                    setPreviewCampaign(activeDraftCampaignObj);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Eye className="w-3.5 h-3.5" /> Live Preview
                </button>
              )}
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-900"
                aria-label="Close campaign editor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 14+1 Festival Preset Picker */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-800">Choose Festival Design Preset</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {FESTIVAL_PRESETS.map((p) => {
                const selected = draft.presetKey === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyPreset(p.key)}
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2 ${
                      selected
                        ? 'border-red-600 bg-red-50/70 ring-1 ring-red-600'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-sm"
                      style={{
                        background: `linear-gradient(135deg, ${p.bgFrom}, ${p.accentColor})`,
                      }}
                    >
                      {p.emoji}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-800 leading-tight truncate">
                      {p.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core Text & Scheduling */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">Campaign Name *</label>
              <input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Happy New Year 2027"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">Status</label>
              <select
                value={draft.status}
                onChange={(e) =>
                  setDraft({ ...draft, status: e.target.value as 'draft' | 'published' | 'paused' })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="draft">Draft (Hidden)</option>
                <option value="published">Published (Follows Schedule)</option>
                <option value="paused">Paused (Disabled)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">Priority (Higher wins)</label>
              <input
                type="number"
                value={draft.priority}
                onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
              />
            </div>

            <div className="space-y-1 md:col-span-2">
              <label className="font-semibold text-slate-700">Headline Text</label>
              <input
                value={draft.headline}
                onChange={(e) => setDraft({ ...draft, headline: e.target.value })}
                placeholder="Happy New Year"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">Badge Label</label>
              <input
                value={draft.theme.badgeText}
                onChange={(e) =>
                  setDraft({ ...draft, theme: { ...draft.theme, badgeText: e.target.value } })
                }
                placeholder="NEW YEAR EDITION"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>

            <div className="space-y-1 md:col-span-2">
              <label className="font-semibold text-slate-700">Subtitle</label>
              <input
                value={draft.subtitle}
                onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
                placeholder="Celebrate New Beginnings with Klassy Print"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">Typography Style</label>
              <select
                value={draft.theme.typographyStyle}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    theme: {
                      ...draft.theme,
                      typographyStyle: e.target.value as FestivalThemeConfig['typographyStyle'],
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="gold-silver">Gold &amp; Silver Shimmer</option>
                <option value="classic-festive">Classic Festive</option>
                <option value="vibrant">Vibrant Bold</option>
                <option value="royal">Royal Luxury</option>
                <option value="minimal">Clean Minimal</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700">Offer Line</label>
              <input
                value={draft.offerLine}
                onChange={(e) => setDraft({ ...draft, offerLine: e.target.value })}
                placeholder="Special Gifts & Exclusive Offers"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">CTA Button Text</label>
              <input
                value={draft.ctaText}
                onChange={(e) => setDraft({ ...draft, ctaText: e.target.value })}
                placeholder="Shop Now"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">CTA Link (e.g. #catalog)</label>
              <input
                value={draft.ctaLink}
                onChange={(e) => setDraft({ ...draft, ctaLink: e.target.value })}
                placeholder="#catalog"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-slate-700">Start Date &amp; Time (Auto-Activate)</label>
              <input
                type="datetime-local"
                value={draft.startAt}
                onChange={(e) => setDraft({ ...draft, startAt: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700">End Date &amp; Time (Auto-Restore)</label>
              <input
                type="datetime-local"
                value={draft.endAt}
                onChange={(e) => setDraft({ ...draft, endAt: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.showCountdown}
                  onChange={(e) => setDraft({ ...draft, showCountdown: e.target.checked })}
                  className="accent-red-600"
                />
                Show Live Countdown Timer
              </label>
              <input
                type="datetime-local"
                disabled={!draft.showCountdown}
                value={draft.countdownTarget}
                onChange={(e) => setDraft({ ...draft, countdownTarget: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-tabular disabled:opacity-50"
              />
            </div>
          </div>

          {/* Color Controls */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 text-[11px]">
            {(
              [
                ['bgFrom', 'BG Start'],
                ['bgVia', 'BG Mid'],
                ['bgTo', 'BG End'],
                ['accentColor', 'Primary Accent'],
                ['secondaryAccent', 'Secondary'],
                ['textColor', 'Text Color'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="space-y-1 block">
                <span className="font-semibold text-slate-600">{label}</span>
                <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl border border-slate-200 bg-white">
                  <input
                    type="color"
                    value={draft.theme[field]}
                    onChange={(e) =>
                      setDraft({ ...draft, theme: { ...draft.theme, [field]: e.target.value } })
                    }
                    className="w-6 h-6 rounded border-0 cursor-pointer bg-transparent"
                  />
                  <span className="font-mono-tabular text-[10px] text-slate-600 uppercase">
                    {draft.theme[field]}
                  </span>
                </div>
              </label>
            ))}
          </div>

          {/* Effects Controls */}
          <div className="p-4 rounded-2xl bg-[#F8F8FA] border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-xs text-slate-900">Automatic Festival Effects (Lightweight &amp; Toggleable)</h4>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isEnabled}
                  onChange={(e) => setDraft({ ...draft, isEnabled: e.target.checked })}
                  className="accent-red-600"
                />
                Campaign Master Switch (Enabled)
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 text-xs">
              {(
                [
                  ['fireworks', 'Fireworks'],
                  ['flowers', 'Falling Flowers'],
                  ['confetti', 'Confetti'],
                  ['snowfall', 'Snowfall'],
                  ['lights', 'Floating Lights'],
                  ['music', 'Chime (OFF default)'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                    draft.effects[key]
                      ? 'bg-white border-red-300 text-slate-950 font-semibold'
                      : 'bg-white/70 border-slate-200 text-slate-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={draft.effects[key]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        effects: { ...draft.effects, [key]: e.target.checked },
                      })
                    }
                    className="accent-red-600"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
              <label className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Speed</span>
                <select
                  value={draft.effects.speed}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      effects: {
                        ...draft.effects,
                        speed: e.target.value as FestivalEffectsConfig['speed'],
                      },
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="slow">Slow</option>
                  <option value="normal">Normal</option>
                  <option value="fast">Fast</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Intensity</span>
                <select
                  value={draft.effects.intensity}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      effects: {
                        ...draft.effects,
                        intensity: e.target.value as FestivalEffectsConfig['intensity'],
                      },
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>
          </div>

          {/* Inline Live Preview Strip */}
          {activeDraftCampaignObj && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">Inline Design Preview</span>
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 p-0.5 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                      previewDevice === 'desktop' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Monitor className="w-3 h-3" /> Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                      previewDevice === 'mobile' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Smartphone className="w-3 h-3" /> Mobile
                  </button>
                </div>
              </div>
              <div className={previewDevice === 'mobile' ? 'max-w-[380px] mx-auto' : 'w-full'}>
                <FestivalExperience campaign={activeDraftCampaignObj} previewMode={previewDevice} />
              </div>
            </div>
          )}

          {/* Save / Publish Controls */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveCampaign()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveCampaign('published')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-60"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saving ? 'Publishing...' : 'Save & Publish Live'}
            </button>
          </div>

          {/* Banner Slide Manager */}
          <div className="pt-5 border-t border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-red-600" />
                <h4 className="font-display font-bold text-sm text-slate-950">
                  Festival Promotional Banners (Desktop &amp; Mobile Slides)
                </h4>
              </div>
              <span className="text-[11px] text-slate-500">
                {currentSavedCampaign?.banners.length || 0} slide(s)
              </span>
            </div>

            {!draft.id ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Save this festival campaign first to upload and schedule desktop &amp; mobile banner slides.</span>
              </div>
            ) : (
              <>
                <form
                  onSubmit={handleAddBannerSlide}
                  className="p-4 rounded-2xl bg-[#F8F8FA] border border-slate-200/80 space-y-3 text-xs"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700">Desktop Banner (1600×500 recommended)</label>
                      <div className="flex items-center gap-2">
                        <input
                          value={bannerForm.desktopImageUrl}
                          onChange={(e) => setBannerForm({ ...bannerForm, desktopImageUrl: e.target.value })}
                          placeholder="Upload file or paste https:// image URL"
                          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white"
                        />
                        <label className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0D0E12] text-white font-semibold cursor-pointer hover:bg-red-600 shrink-0">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingDesktop ? '...' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            className="hidden"
                            disabled={uploadingDesktop}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadBannerFile('desktop', f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700">Mobile Banner (800×600 recommended)</label>
                      <div className="flex items-center gap-2">
                        <input
                          value={bannerForm.mobileImageUrl}
                          onChange={(e) => setBannerForm({ ...bannerForm, mobileImageUrl: e.target.value })}
                          placeholder="Upload file or paste https:// image URL"
                          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white"
                        />
                        <label className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0D0E12] text-white font-semibold cursor-pointer hover:bg-red-600 shrink-0">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingMobile ? '...' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            className="hidden"
                            disabled={uploadingMobile}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadBannerFile('mobile', f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    <input
                      value={bannerForm.title}
                      onChange={(e) => setBannerForm({ ...bannerForm, title: e.target.value })}
                      placeholder="Slide Headline (optional override)"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                    <input
                      value={bannerForm.subtitle}
                      onChange={(e) => setBannerForm({ ...bannerForm, subtitle: e.target.value })}
                      placeholder="Slide Subtitle (optional override)"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                    <input
                      value={bannerForm.ctaText}
                      onChange={(e) => setBannerForm({ ...bannerForm, ctaText: e.target.value })}
                      placeholder="Button Text (e.g. Shop Now)"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                    <input
                      value={bannerForm.targetLink}
                      onChange={(e) => setBannerForm({ ...bannerForm, targetLink: e.target.value })}
                      placeholder="Target Link (#catalog or /?category=... or https://...)"
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    />
                    <input
                      type="datetime-local"
                      value={bannerForm.startAt}
                      onChange={(e) => setBannerForm({ ...bannerForm, startAt: e.target.value })}
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-tabular"
                      aria-label="Banner start schedule"
                    />
                    <input
                      type="datetime-local"
                      value={bannerForm.endAt}
                      onChange={(e) => setBannerForm({ ...bannerForm, endAt: e.target.value })}
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono-tabular"
                      aria-label="Banner end schedule"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-4">
                      <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bannerForm.isVisible}
                          onChange={(e) => setBannerForm({ ...bannerForm, isVisible: e.target.checked })}
                          className="accent-red-600"
                        />
                        Visible
                      </label>
                      <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                        Order
                        <input
                          type="number"
                          value={bannerForm.sortOrder}
                          onChange={(e) =>
                            setBannerForm({ ...bannerForm, sortOrder: Number(e.target.value) || 0 })
                          }
                          className="w-16 px-2 py-1 rounded-lg border border-slate-200 bg-white font-mono-tabular"
                        />
                      </label>
                    </div>
                    <button
                      type="submit"
                      disabled={savingBanner}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white font-semibold hover:bg-red-700 disabled:opacity-60"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {savingBanner ? 'Adding...' : 'Add Banner Slide'}
                    </button>
                  </div>
                </form>

                {/* Existing Slides */}
                {currentSavedCampaign && currentSavedCampaign.banners.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {currentSavedCampaign.banners.map((b) => (
                      <div
                        key={b.id}
                        className="p-3 rounded-2xl border border-slate-200 bg-white flex items-center gap-3"
                      >
                        <img
                          src={b.desktopImageUrl || b.mobileImageUrl}
                          alt={b.title || 'Festival banner'}
                          className="w-20 h-14 rounded-xl object-cover bg-slate-100 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                          <p className="font-bold text-slate-900 truncate">
                            {b.title || 'Banner Slide'}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {b.desktopImageUrl ? 'Desktop ✓' : 'No desktop'} ·{' '}
                            {b.mobileImageUrl ? 'Mobile ✓' : 'No mobile'} · Order {b.sortOrder}
                          </p>
                          <p className="text-[10px] font-mono-tabular text-slate-400 truncate">
                            {b.targetLink}
                          </p>
                        </div>
                        <div className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => handleToggleBannerVisibility(b)}
                            className={`p-1.5 rounded-lg border ${
                              b.isVisible
                                ? 'text-emerald-700 border-emerald-200 bg-emerald-50'
                                : 'text-slate-500 border-slate-200 bg-slate-100'
                            }`}
                            title={b.isVisible ? 'Hide slide' : 'Show slide'}
                          >
                            {b.isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteBannerSlide(b.id)}
                            className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                            title="Delete slide"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Full Live Preview Modal */}
      {previewCampaign && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-4xl w-full bg-white rounded-3xl p-5 md:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-slate-950">
                  Preview: {previewCampaign.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Inspect both Desktop and Mobile layouts before publishing live.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 p-0.5 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      previewDevice === 'desktop' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" /> Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      previewDevice === 'mobile' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" /> Mobile
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewCampaign(null)}
                  className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-900"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className={previewDevice === 'mobile' ? 'max-w-[390px] mx-auto' : 'w-full'}>
              <FestivalExperience campaign={previewCampaign} previewMode={previewDevice} />
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-md w-full bg-white rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-slate-950">
                  Delete Festival Campaign?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Permanently delete <strong>{deleteTarget.name}</strong> and all attached banner slides? The original Klassy Print theme will stay intact.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === deleteTarget.id}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                {busyId === deleteTarget.id ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
