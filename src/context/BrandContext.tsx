import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../api.ts';
import type { BrandLogoContext, BrandSettings } from '../types.ts';

export const DEFAULT_BRAND_SETTINGS: BrandSettings = {
  brandName: 'Klassy Print',
  brandTagline: 'Personalized Printing & Custom Gifts Studio',
  mainLogoUrl: '',
  darkLogoUrl: '',
  lightLogoUrl: '',
  squareLogoUrl: '',
  mobileLogoUrl: '',
  faviconUrl: '',
  invoiceLogoUrl: '',
  adminLogoUrl: '',
  showLogo: true,
  showWordmark: true,
  logoWidth: 150,
  logoHeight: 36,
  mobileLogoWidth: 120,
  mobileLogoHeight: 32,
  logoAlignment: 'left',
  version: 1,
  updatedAt: '',
};

const BRAND_CHANNEL = 'kp_brand_sync';
const BRAND_STORAGE_KEY = 'kp_brand_updated_v';

export function appendVersion(url: string, version: number): string {
  if (!url) return '';
  if (url.startsWith('data:')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${version}`;
}

export function resolveLogoForContext(brand: BrandSettings, ctx: BrandLogoContext): string {
  let raw = '';
  switch (ctx) {
    case 'dark':
      raw = brand.darkLogoUrl || brand.mainLogoUrl || brand.lightLogoUrl;
      break;
    case 'light':
      raw = brand.lightLogoUrl || brand.mainLogoUrl || brand.darkLogoUrl;
      break;
    case 'mobile':
      raw = brand.mobileLogoUrl || brand.squareLogoUrl || brand.darkLogoUrl || brand.mainLogoUrl;
      break;
    case 'square':
      raw = brand.squareLogoUrl || brand.faviconUrl || brand.mainLogoUrl || brand.darkLogoUrl;
      break;
    case 'admin':
      raw = brand.adminLogoUrl || brand.darkLogoUrl || brand.mainLogoUrl;
      break;
    case 'invoice':
      raw = brand.invoiceLogoUrl || brand.lightLogoUrl || brand.mainLogoUrl;
      break;
    case 'favicon':
      raw = brand.faviconUrl || brand.squareLogoUrl || brand.mainLogoUrl || brand.darkLogoUrl;
      break;
  }
  return raw ? appendVersion(raw, brand.version) : '';
}

function upsertLink(rel: string, href: string, type?: string) {
  let link = document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = rel;
    document.head.appendChild(link);
  }
  link.href = href;
  if (type) link.type = type;
  else link.removeAttribute('type');
}

function upsertMeta(attr: 'property' | 'name', key: string, content: string) {
  let meta = document.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute(attr, key);
    document.head.appendChild(meta);
  }
  meta.content = content;
}

function syncDocumentHead(brand: BrandSettings) {
  if (typeof document === 'undefined') return;
  const favUrl = resolveLogoForContext(brand, 'favicon') || `/api/brand/default-icon.svg?v=${brand.version}`;
  const isSvg = favUrl.toLowerCase().includes('.svg');
  const favType = isSvg ? 'image/svg+xml' : favUrl.toLowerCase().includes('.webp') ? 'image/webp' : undefined;

  upsertLink('icon', favUrl, favType);
  upsertLink('shortcut icon', favUrl, favType);
  upsertLink('apple-touch-icon', favUrl);
  upsertLink('manifest', `/api/manifest.webmanifest?v=${brand.version}`);

  const absoluteShareImg = favUrl.startsWith('http') ? favUrl : `${window.location.origin}${favUrl}`;
  upsertMeta('property', 'og:image', absoluteShareImg);
  upsertMeta('name', 'twitter:image', absoluteShareImg);
  upsertMeta('property', 'og:title', `${brand.brandName} — ${brand.brandTagline}`);
  document.title = `${brand.brandName} — ${brand.brandTagline}`;
}

interface BrandContextValue {
  brand: BrandSettings;
  brandReady: boolean;
  refreshBrand: () => Promise<void>;
  applyBrandUpdate: (next: BrandSettings, broadcast?: boolean) => void;
  getLogoUrl: (ctx: BrandLogoContext) => string;
}

const BrandContext = createContext<BrandContextValue>({
  brand: DEFAULT_BRAND_SETTINGS,
  brandReady: false,
  refreshBrand: async () => {},
  applyBrandUpdate: () => {},
  getLogoUrl: () => '',
});

export const BrandProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [brand, setBrand] = useState<BrandSettings>(DEFAULT_BRAND_SETTINGS);
  const [brandReady, setBrandReady] = useState(false);

  const applyBrandUpdate = useCallback((next: BrandSettings, broadcast = true) => {
    const merged: BrandSettings = { ...DEFAULT_BRAND_SETTINGS, ...next };
    setBrand(merged);
    setBrandReady(true);
    syncDocumentHead(merged);
    if (broadcast && typeof window !== 'undefined') {
      try {
        localStorage.setItem(BRAND_STORAGE_KEY, String(merged.version) + ':' + Date.now());
      } catch {
        // ignore storage errors
      }
      if ('BroadcastChannel' in window) {
        try {
          const ch = new BroadcastChannel(BRAND_CHANNEL);
          ch.postMessage(merged);
          ch.close();
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const refreshBrand = useCallback(async () => {
    try {
      const res = await apiFetch<{ brand: BrandSettings }>('/api/brand');
      if (res.brand) {
        applyBrandUpdate(res.brand, false);
      } else {
        setBrandReady(true);
      }
    } catch {
      setBrandReady(true);
    }
  }, [applyBrandUpdate]);

  useEffect(() => {
    void refreshBrand();
  }, [refreshBrand]);

  // Listen for live cross-tab brand updates
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let bc: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      bc = new BroadcastChannel(BRAND_CHANNEL);
      bc.onmessage = (ev) => {
        if (ev.data && typeof ev.data === 'object' && 'brandName' in ev.data) {
          applyBrandUpdate(ev.data as BrandSettings, false);
        }
      };
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === BRAND_STORAGE_KEY) {
        void refreshBrand();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      bc?.close();
      window.removeEventListener('storage', onStorage);
    };
  }, [applyBrandUpdate, refreshBrand]);

  const value = useMemo<BrandContextValue>(
    () => ({
      brand,
      brandReady,
      refreshBrand,
      applyBrandUpdate,
      getLogoUrl: (ctx: BrandLogoContext) => resolveLogoForContext(brand, ctx),
    }),
    [brand, brandReady, refreshBrand, applyBrandUpdate]
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
};

export function useBrand(): BrandContextValue {
  return useContext(BrandContext);
}
