export type FestivalComputedState = 'live' | 'scheduled' | 'ended' | 'paused' | 'draft';

export interface FestivalThemeSafe {
  bgFrom: string;
  bgVia: string;
  bgTo: string;
  accentColor: string;
  secondaryAccent: string;
  textColor: string;
  badgeText: string;
  typographyStyle: 'gold-silver' | 'classic-festive' | 'vibrant' | 'royal' | 'minimal';
}

export interface FestivalEffectsSafe {
  fireworks: boolean;
  flowers: boolean;
  confetti: boolean;
  snowfall: boolean;
  lights: boolean;
  music: boolean;
  speed: 'slow' | 'normal' | 'fast';
  intensity: 'low' | 'medium' | 'high';
}

export function sanitizeHexColor(value: unknown, fallback: string): string {
  const s = String(value || '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  return fallback;
}

export function sanitizeBannerLink(value: unknown, fallback = '#catalog'): string {
  const s = String(value || '').trim();
  if (!s) return fallback;
  if (s.startsWith('#') || (s.startsWith('/') && !s.startsWith('//'))) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return s;
  } catch {
    return fallback;
  }
  return fallback;
}

export function sanitizeIsoDateOrNull(value: unknown): string | null {
  const s = String(value || '').trim();
  if (!s) return null;
  const ts = Date.parse(s);
  if (Number.isNaN(ts)) return null;
  return new Date(ts).toISOString();
}

export function normalizeThemeConfig(raw: unknown): FestivalThemeSafe {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const styleRaw = String(obj.typographyStyle || 'gold-silver');
  const typographyStyle: FestivalThemeSafe['typographyStyle'] =
    styleRaw === 'classic-festive' ||
    styleRaw === 'vibrant' ||
    styleRaw === 'royal' ||
    styleRaw === 'minimal'
      ? styleRaw
      : 'gold-silver';
  return {
    bgFrom: sanitizeHexColor(obj.bgFrom, '#070914'),
    bgVia: sanitizeHexColor(obj.bgVia, '#11162B'),
    bgTo: sanitizeHexColor(obj.bgTo, '#0A0B12'),
    accentColor: sanitizeHexColor(obj.accentColor, '#F5C96B'),
    secondaryAccent: sanitizeHexColor(obj.secondaryAccent, '#E2E8F0'),
    textColor: sanitizeHexColor(obj.textColor, '#FFFFFF'),
    badgeText: String(obj.badgeText || 'FESTIVAL EDITION').trim().slice(0, 48),
    typographyStyle,
  };
}

export function normalizeEffectsConfig(raw: unknown): FestivalEffectsSafe {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const speedRaw = String(obj.speed || 'normal');
  const speed: FestivalEffectsSafe['speed'] = speedRaw === 'slow' || speedRaw === 'fast' ? speedRaw : 'normal';
  const intRaw = String(obj.intensity || 'medium');
  const intensity: FestivalEffectsSafe['intensity'] = intRaw === 'low' || intRaw === 'high' ? intRaw : 'medium';
  return {
    fireworks: Boolean(obj.fireworks),
    flowers: Boolean(obj.flowers),
    confetti: Boolean(obj.confetti),
    snowfall: Boolean(obj.snowfall),
    lights: Boolean(obj.lights),
    // Background music strictly OFF unless explicitly toggled true
    music: obj.music === true,
    speed,
    intensity,
  };
}

export function safeJsonParse(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  try {
    const parsed = JSON.parse(String(raw || '{}'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function computeCampaignState(
  campaign: { isEnabled: boolean; status: string; startAt: string | null; endAt: string | null },
  nowMs = Date.now()
): FestivalComputedState {
  if (campaign.status === 'draft') return 'draft';
  if (!campaign.isEnabled || campaign.status === 'paused') return 'paused';
  const startMs = campaign.startAt ? Date.parse(campaign.startAt) : null;
  const endMs = campaign.endAt ? Date.parse(campaign.endAt) : null;
  if (endMs && !Number.isNaN(endMs) && nowMs > endMs) return 'ended';
  if (startMs && !Number.isNaN(startMs) && nowMs < startMs) return 'scheduled';
  return 'live';
}

export function isBannerLiveNow(
  banner: { isVisible: boolean; startAt: string | null; endAt: string | null },
  nowMs = Date.now()
): boolean {
  if (!banner.isVisible) return false;
  const startMs = banner.startAt ? Date.parse(banner.startAt) : null;
  const endMs = banner.endAt ? Date.parse(banner.endAt) : null;
  if (startMs && !Number.isNaN(startMs) && nowMs < startMs) return false;
  if (endMs && !Number.isNaN(endMs) && nowMs > endMs) return false;
  return true;
}

export function mapFestivalBannerRow(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    campaignId: Number(row.campaign_id),
    title: String(row.title || ''),
    subtitle: String(row.subtitle || ''),
    desktopImageUrl: String(row.desktop_image_url || ''),
    mobileImageUrl: String(row.mobile_image_url || ''),
    ctaText: String(row.cta_text || 'Shop Now'),
    targetLink: sanitizeBannerLink(row.target_link, '#catalog'),
    startAt: row.start_at ? String(row.start_at) : null,
    endAt: row.end_at ? String(row.end_at) : null,
    isVisible: Number(row.is_visible ?? 1) === 1,
    sortOrder: Number(row.sort_order || 0),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

export function mapFestivalCampaignRow(row: Record<string, unknown>, banners: Array<ReturnType<typeof mapFestivalBannerRow>>) {
  const isEnabled = Number(row.is_enabled ?? 1) === 1;
  const statusRaw = String(row.status || 'draft');
  const status: 'draft' | 'published' | 'paused' =
    statusRaw === 'published' || statusRaw === 'paused' ? statusRaw : 'draft';
  const startAt = row.start_at ? String(row.start_at) : null;
  const endAt = row.end_at ? String(row.end_at) : null;
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    presetKey: String(row.preset_key || 'custom'),
    headline: String(row.headline || ''),
    subtitle: String(row.subtitle || ''),
    offerLine: String(row.offer_line || ''),
    ctaText: String(row.cta_text || 'Shop Now'),
    ctaLink: sanitizeBannerLink(row.cta_link, '#catalog'),
    theme: normalizeThemeConfig(safeJsonParse(row.theme_json)),
    effects: normalizeEffectsConfig(safeJsonParse(row.effects_json)),
    startAt,
    endAt,
    countdownTarget: row.countdown_target ? String(row.countdown_target) : null,
    showCountdown: Number(row.show_countdown ?? 0) === 1,
    isEnabled,
    status,
    priority: Number(row.priority || 0),
    computedState: computeCampaignState({ isEnabled, status, startAt, endAt }),
    banners,
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}
