import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  Coffee,
  Frame,
  Gift,
  Grid2x2,
  Heart,
  Home,
  KeyRound,
  LampDesk,
  Package,
  Search,
  Shirt,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Truck,
  User,
  X,
} from 'lucide-react';
import { apiFetch, setCustomerCsrf } from './api.ts';
import { AdminPortal } from './components/AdminPortal.tsx';
import { CartCheckoutDrawer } from './components/CartCheckoutDrawer.tsx';
import { CustomerAuthModal } from './components/CustomerAuthModal.tsx';
import { CustomerDashboard } from './components/CustomerDashboard.tsx';
import { FestivalExperience } from './components/FestivalExperience.tsx';
import { HeroBannerSlider } from './components/HeroBannerSlider.tsx';
import { KlassyLogo } from './components/KlassyLogo.tsx';
import { ProductCard } from './components/ProductCard.tsx';
import { ProductDetailModal } from './components/ProductDetailModal.tsx';
import { getCategoryVisual } from './utils/categoryAssets.ts';
import { useBrand } from './context/BrandContext.tsx';
import type {
  Banner,
  BrandSettings,
  CartItem,
  Category,
  CustomerOrder,
  CustomerSession,
  FestivalCampaign,
  IntegrationFlags,
  Product,
} from './types.ts';

const QUICK_CATEGORY_ICONS = [
  { slug: 'personalized-photo-frames', label: 'Photo Frames', icon: Frame },
  { slug: 'customized-mugs', label: 'Custom Mugs', icon: Coffee },
  { slug: 'magic-mugs', label: 'Magic Mugs', icon: Sparkles },
  { slug: 'customized-t-shirts', label: 'T-Shirts', icon: Shirt },
  { slug: 'photo-cushions', label: 'Cushions', icon: Heart },
  { slug: 'personalized-keychains', label: 'Keychains', icon: KeyRound },
  { slug: 'led-photo-frames', label: 'LED Frames', icon: LampDesk },
  { slug: 'mobile-covers', label: 'Mobile Covers', icon: Smartphone },
  { slug: 'birthday-gifts', label: 'Gift Hampers', icon: Gift },
];

const GUEST_TRACK_STEPS = [
  { key: 'placed', label: 'Order Placed' },
  { key: 'printing', label: 'Studio Printing' },
  { key: 'quality_check', label: 'Quality Check' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

export default function App() {
  const { brand, applyBrandUpdate } = useBrand();
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')
  );
  const [initialLoading, setInitialLoading] = useState<boolean>(() =>
    typeof window !== 'undefined' && !window.location.pathname.startsWith('/admin')
  );

  // Storefront Data
  const [categories, setCategories] = useState<Category[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [activeFestival, setActiveFestival] = useState<FestivalCampaign | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [settings, setSettings] = useState<Record<string, string>>({
    store_name: 'Klassy Print',
    shipping_charge: '79',
    free_shipping_above: '999',
    cod_enabled: '1',
    support_email: 'support@klassyprint.in',
  });
  const [integrations, setIntegrations] = useState<IntegrationFlags>({
    smsOtpConfigured: false,
    whatsappOtpConfigured: false,
    razorpayConfigured: false,
    phonepeConfigured: false,
    turnstileConfigured: false,
    turnstileSiteKey: '',
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [priceRange, setPriceRange] = useState<'all' | 'under500' | '500to1200' | 'above1200'>('all');
  const [sortBy, setSortBy] = useState('featured');
  const [showFilterPopover, setShowFilterPopover] = useState(false);

  // Customer Auth & Account State
  const [customer, setCustomer] = useState<CustomerSession | null>(null);
  const [wishlistIds, setWishlistIds] = useState<number[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);

  // Overlays
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [showCartDrawer, setShowCartDrawer] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState<'login' | 'register' | null>(null);
  const [dashboardSection, setDashboardSection] = useState<
    'profile' | 'orders' | 'wishlist' | 'addresses' | 'payments' | 'track' | null
  >(null);
  const [showCategorySheet, setShowCategorySheet] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [showTrackModal, setShowTrackModal] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Guest Track Order State
  const [guestTrackNum, setGuestTrackNum] = useState('');
  const [guestMobileLast4, setGuestMobileLast4] = useState('');
  const [guestTrackResult, setGuestTrackResult] = useState<CustomerOrder | null>(null);
  const [guestTrackErr, setGuestTrackErr] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 2600);
  };

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname.startsWith('/admin'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadBootstrap = useCallback(() => {
    apiFetch<{
      categories: Category[];
      banners: Banner[];
      settings: Record<string, string>;
      brand?: BrandSettings;
      customer: CustomerSession | null;
      integrations: IntegrationFlags;
    }>('/api/storefront/bootstrap')
      .then((res) => {
        setCategories(res.categories);
        setBanners(res.banners);
        setSettings(res.settings);
        setIntegrations(res.integrations);
        if (res.brand) {
          applyBrandUpdate(res.brand, false);
        }
        if (res.customer) {
          setCustomer(res.customer);
          setCustomerCsrf(res.customer.csrfToken);
        }
      })
      .catch(() => {})
      .finally(() => {
        setInitialLoading(false);
      });
  }, [applyBrandUpdate]);

  const loadActiveFestival = useCallback(() => {
    apiFetch<{ activeCampaign: FestivalCampaign | null }>('/api/festivals/active')
      .then((res) => {
        setActiveFestival(res.activeCampaign || null);
      })
      .catch(() => {
        setActiveFestival(null);
      });
  }, []);

  useEffect(() => {
    if (!isAdminRoute) {
      loadBootstrap();
      loadActiveFestival();
    }
  }, [isAdminRoute, loadBootstrap, loadActiveFestival]);

  // Automatically restore the original Klassy Print theme when a festival campaign ends
  useEffect(() => {
    if (!activeFestival?.endAt) return;
    const endMs = Date.parse(activeFestival.endAt);
    if (Number.isNaN(endMs)) return;
    const remaining = endMs - Date.now();
    if (remaining <= 0) {
      setActiveFestival(null);
      return;
    }
    const maxDelay = Math.min(remaining + 250, 2147483000);
    const t = window.setTimeout(() => {
      loadActiveFestival();
    }, maxDelay);
    return () => window.clearTimeout(t);
  }, [activeFestival, loadActiveFestival]);

  useEffect(() => {
    if (!customer) {
      setWishlistIds([]);
      return;
    }
    apiFetch<{ items: Product[] }>('/api/customer/wishlist')
      .then((res) => setWishlistIds(res.items.map((p) => p.id)))
      .catch(() => {});
  }, [customer]);

  const fetchProducts = useCallback(() => {
    setLoadingProducts(true);
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (selectedCategory !== 'all') params.set('category', selectedCategory);
    if (sortBy) params.set('sort', sortBy);
    if (priceRange === 'under500') params.set('maxPrice', '500');
    else if (priceRange === '500to1200') {
      params.set('minPrice', '500');
      params.set('maxPrice', '1200');
    } else if (priceRange === 'above1200') {
      params.set('minPrice', '1200');
    }

    apiFetch<{ products: Product[] }>(`/api/products?${params.toString()}`)
      .then((res) => {
        setProducts(res.products);
        // When showing full unfiltered catalog, prune any deleted/hidden products from cart or active detail modal
        if (!searchQuery.trim() && selectedCategory === 'all' && priceRange === 'all') {
          const activeIds = new Set(res.products.map((p) => p.id));
          setCart((prev) => prev.filter((item) => activeIds.has(item.product.id)));
          setSelectedProduct((prev) => (prev && !activeIds.has(prev.id) ? null : prev));
        }
      })
      .catch(() => {})
      .finally(() => setLoadingProducts(false));
  }, [searchQuery, selectedCategory, sortBy, priceRange]);

  useEffect(() => {
    if (!isAdminRoute) {
      const t = setTimeout(fetchProducts, 150);
      return () => clearTimeout(t);
    }
  }, [isAdminRoute, fetchProducts]);

  useEffect(() => {
    if (isAdminRoute) return;
    const onFocus = () => {
      loadBootstrap();
      loadActiveFestival();
      fetchProducts();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [isAdminRoute, loadBootstrap, loadActiveFestival, fetchProducts]);

  const handleToggleWishlist = async (productId: number) => {
    if (!customer) {
      setShowAuthModal('login');
      return;
    }
    try {
      const res = await apiFetch<{ wishlisted: boolean }>('/api/customer/wishlist/toggle', {
        method: 'POST',
        body: JSON.stringify({ productId }),
      });
      setWishlistIds((prev) =>
        res.wishlisted ? [...new Set([...prev, productId])] : prev.filter((id) => id !== productId)
      );
      showToast(res.wishlisted ? 'Saved to your wishlist' : 'Removed from wishlist');
    } catch {
      // handled
    }
  };

  const handleAddToCart = (
    product: Product,
    qty = 1,
    customText = '',
    customImageUrl = '',
    buyNow = false
  ) => {
    const cartKey = `${product.id}::${customText}::${customImageUrl}`;
    setCart((prev) => {
      const existing = prev.find((it) => it.cartKey === cartKey);
      if (existing) {
        return prev.map((it) =>
          it.cartKey === cartKey ? { ...it, quantity: Math.min(product.stockQty || 50, it.quantity + qty) } : it
        );
      }
      return [...prev, { cartKey, product, quantity: qty, customText, customImageUrl }];
    });
    if (buyNow) {
      setSelectedProduct(null);
      setShowCartDrawer(true);
    } else {
      showToast(`Added "${product.name}" to cart`);
    }
  };

  if (isAdminRoute) {
    return (
      <AdminPortal
        onBackToStore={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
          loadBootstrap();
          fetchProducts();
        }}
      />
    );
  }

  const cartCount = cart.reduce((sum, it) => sum + it.quantity, 0);
  const filteredCategoryCards = categories.filter((c) =>
    categorySearch.trim()
      ? `${c.name} ${c.description}`.toLowerCase().includes(categorySearch.trim().toLowerCase())
      : true
  );

  if (initialLoading) {
    return (
      <div className="min-h-screen bg-[#0D0E12] text-white flex flex-col items-center justify-center gap-4 px-6">
        <div className="animate-pulse">
          <KlassyLogo variant="light" context="dark" size="lg" />
        </div>
        <p className="text-xs text-slate-400 tracking-wide text-center">{brand.brandTagline}</p>
        <div className="w-32 h-0.5 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full w-1/2 bg-red-600 rounded-full animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-[#0A0B0E] flex flex-col pb-20 md:pb-0">
      {/* Slim Top Utility Strip (<= 34px) */}
      <div className="bg-[#0A0B0E] text-white text-[11px] sm:text-xs py-1.5 px-4 border-b border-white/10">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <span className="truncate text-slate-300">
            Free Shipping ₹{settings.free_shipping_above || '999'}+ · Promo{' '}
            <strong className="font-mono-tabular text-red-400">KLASSY10</strong>
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-slate-300">Owner by Khushboo Gupta</span>
            <button
              type="button"
              onClick={() => {
                window.history.pushState({}, '', '/admin');
                setIsAdminRoute(true);
              }}
              className="text-red-400 hover:text-white font-semibold transition-colors whitespace-nowrap"
            >
              Admin Panel →
            </button>
          </div>
        </div>
      </div>

      {/* Obsidian-White Signature Storefront Header (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-[#0D0E12] text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Brand Mark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setSelectedCategory('all');
              setSearchQuery('');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="whitespace-nowrap shrink-0 flex items-center"
          >
            <KlassyLogo variant="light" size="md" respectAlignment />
          </a>

          {/* Zone 2: Concise Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => setShowCategorySheet(true)}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Categories
            </button>
            <a
              href="#catalog"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Trending Gifts
            </a>
            <button
              type="button"
              onClick={() => {
                if (customer) setDashboardSection('track');
                else setShowTrackModal(true);
              }}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Track Order
            </button>
          </nav>

          {/* Zone 3: Primary Action Cluster */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (customer) setDashboardSection('wishlist');
                else setShowAuthModal('login');
              }}
              aria-label="Wishlist"
              className="hidden sm:inline-flex p-2.5 rounded-xl bg-white/10 text-white hover:bg-red-600 transition-colors relative"
            >
              <Heart className="w-4 h-4" />
              {wishlistIds.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {wishlistIds.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowCartDrawer(true)}
              aria-label="Open shopping cart"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/10 text-white text-xs font-semibold hover:bg-white/20 transition-colors relative whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4 text-red-400" />
              <span className="hidden sm:inline">Cart</span>
              <span className="font-mono-tabular px-1.5 py-0.5 rounded-md bg-red-600 text-white text-[11px]">
                {cartCount}
              </span>
            </button>

            {customer ? (
              <button
                type="button"
                onClick={() => setDashboardSection('profile')}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white text-slate-950 text-xs font-semibold hover:bg-red-600 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5" />
                <span className="max-w-[96px] truncate">{customer.fullName.split(' ')[0]}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal('login')}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1">
        {/* Top Search Bar + Slim Crimson-Black Hero Slider (Inspired by Reference Screen #3) */}
        <section className="bg-[#0D0E12] pb-6 pt-3 px-4 md:px-8 kp-curved-header shadow-sm">
          <div className="max-w-7xl mx-auto space-y-4">
            {/* Search Input Right Inside Dark Top Stage */}
            <div className="relative max-w-2xl mx-auto">
              <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search photo frames, magic mugs, LED gifts, cushions, keychains..."
                className="w-full pl-11 pr-4 py-2.5 rounded-2xl bg-white text-slate-950 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-red-600 shadow-sm"
              />
            </div>

            {activeFestival ? (
              <FestivalExperience
                campaign={activeFestival}
                onNavigate={(link) => {
                  const clean = String(link || '#catalog').trim();
                  if (clean.startsWith('#')) {
                    document.getElementById(clean.slice(1))?.scrollIntoView({ behavior: 'smooth' });
                    return;
                  }
                  if (clean.startsWith('/')) {
                    try {
                      const u = new URL(clean, window.location.origin);
                      const cat = u.searchParams.get('category');
                      if (cat) {
                        setSelectedCategory(cat);
                        document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                        return;
                      }
                    } catch {
                      // fallback below
                    }
                    window.location.assign(clean);
                    return;
                  }
                  try {
                    const u = new URL(clean);
                    if (u.protocol === 'https:' || u.protocol === 'http:') {
                      window.location.assign(clean);
                    }
                  } catch {
                    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                  }
                }}
              />
            ) : (
              <HeroBannerSlider
                banners={banners}
                onSelectCategory={(cat) => {
                  setSelectedCategory(cat || 'all');
                  document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                }}
                onBrowseCategories={() => setShowCategorySheet(true)}
              />
            )}
          </div>
        </section>

        {/* Circular Black Quick-Category Icons Strip (Reference Screen #3 Signature Element) */}
        <section className="max-w-7xl mx-auto px-4 md:px-8 pt-6">
          <div className="flex items-center justify-start md:justify-between gap-4 overflow-x-auto no-scrollbar pb-2">
            {QUICK_CATEGORY_ICONS.map((item) => {
              const IconComp = item.icon;
              const isActive = selectedCategory === item.slug;
              return (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(isActive ? 'all' : item.slug);
                    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="flex flex-col items-center gap-2 shrink-0 group w-[72px] md:w-auto"
                >
                  <span
                    className={`w-13 h-13 md:w-14 md:h-14 rounded-full flex items-center justify-center transition-all shadow-xs ${
                      isActive
                        ? 'bg-red-600 text-white scale-105'
                        : 'bg-[#0D0E12] text-white group-hover:bg-red-600'
                    }`}
                  >
                    <IconComp className="w-5 h-5" />
                  </span>
                  <span
                    className={`text-[11px] font-semibold text-center leading-tight whitespace-nowrap ${
                      isActive ? 'text-red-600' : 'text-slate-700 group-hover:text-slate-950'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowCategorySheet(true)}
              className="flex flex-col items-center gap-2 shrink-0 group w-[72px] md:w-auto"
            >
              <span className="w-13 h-13 md:w-14 md:h-14 rounded-full bg-white border border-slate-200 text-slate-950 group-hover:border-red-600 group-hover:text-red-600 flex items-center justify-center transition-colors shadow-xs">
                <Grid2x2 className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-semibold text-slate-700 group-hover:text-red-600 whitespace-nowrap">
                All 14
              </span>
            </button>
          </div>
        </section>

        {/* Trending Gifts & Filterable Catalog (Inspired by Reference Screens #3 & #5) */}
        <section id="catalog" className="max-w-7xl mx-auto px-4 md:px-8 pt-6 space-y-5">
          {/* Header Row with See All Categories & Filter/Sort Bar */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-xl md:text-2xl text-[#0A0B0E]">
                {selectedCategory === 'all'
                  ? 'Trending Custom Gifts'
                  : categories.find((c) => c.slug === selectedCategory)?.name || 'Custom Gifts'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {loadingProducts
                  ? 'Loading curated gifts...'
                  : `${products.length} item${products.length === 1 ? '' : 's'} · 7+ studio photos & 3D flip preview per gift`}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowCategorySheet(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 whitespace-nowrap"
            >
              <span>See All Categories</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Screen #5 Category Pill Buttons + Filter (Obsidian) & Sort (White Bordered) Controls */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === 'all'
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-950'
                }`}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.slug)}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    selectedCategory === cat.slug
                      ? 'bg-red-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-950'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Reference Screen #5 Signature Filter (Black) + Sort (White Bordered) Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white p-2.5 rounded-2xl border border-slate-200/80">
              <div className="relative flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowFilterPopover((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0D0E12] text-white text-xs font-semibold hover:bg-red-600 transition-colors whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    Filter{priceRange !== 'all' ? ' · Active' : ''}
                  </span>
                </button>

                {priceRange !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setPriceRange('all')}
                    className="text-xs font-medium text-red-600 hover:underline px-2"
                  >
                    Clear Price
                  </button>
                )}

                {showFilterPopover && (
                  <div className="absolute left-0 top-full mt-2 z-20 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 space-y-2">
                    <p className="text-xs font-semibold text-slate-900 px-1">Price Range</p>
                    {[
                      { id: 'all', label: 'All Prices' },
                      { id: 'under500', label: 'Under ₹500' },
                      { id: '500to1200', label: '₹500 – ₹1,200' },
                      { id: 'above1200', label: 'Above ₹1,200' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setPriceRange(opt.id as typeof priceRange);
                          setShowFilterPopover(false);
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                          priceRange === opt.id
                            ? 'bg-red-600 text-white'
                            : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-600" />
                  <select
                    aria-label="Sort products"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="bg-transparent focus:outline-none text-xs font-semibold text-slate-900 cursor-pointer"
                  >
                    <option value="featured">Sort: Featured</option>
                    <option value="price_asc">Price: Low to High</option>
                    <option value="price_desc">Price: High to Low</option>
                    <option value="discount">Biggest Discount</option>
                    <option value="newest">Newest Arrivals</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Responsive Product Grid */}
          {loadingProducts ? (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="bg-white rounded-2xl border border-slate-200/80 p-3 space-y-3 animate-pulse">
                  <div className="aspect-[4/3] rounded-xl bg-slate-200" />
                  <div className="h-4 bg-slate-200 rounded w-3/4" />
                  <div className="h-4 bg-slate-200 rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center space-y-3">
              <p className="font-display font-semibold text-base text-slate-950">No matching custom gifts found</p>
              <p className="text-xs text-slate-500">Try clearing your search or switching category/price filters.</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                  setPriceRange('all');
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  isWishlisted={wishlistIds.includes(product.id)}
                  onOpenProduct={(p) => setSelectedProduct(p)}
                  onToggleWishlist={handleToggleWishlist}
                  onQuickAdd={(p) => handleAddToCart(p, 1, '', '', false)}
                  onBuyNow={(p) => handleAddToCart(p, 1, '', '', true)}
                />
              ))}
            </div>
          )}

          {/* Storefront Studio Guarantees (Compact Proof Strip) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4">
            {[
              { title: '7+ Photo Previews', sub: 'Inspect every angle & 3D flip view' },
              { title: '300 DPI Archival Print', sub: 'Fade-proof studio sublimation' },
              { title: 'Personal Artwork Upload', sub: 'Attach photos & custom engraving' },
              { title: 'Fast Tracked Dispatch', sub: 'COD, Razorpay & PhonePe supported' },
            ].map((item) => (
              <div key={item.title} className="bg-white rounded-2xl border border-slate-200/80 px-4 py-3">
                <p className="font-display font-semibold text-xs sm:text-sm text-slate-950">{item.title}</p>
                <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">{item.sub}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="mt-14 bg-[#0A0B0E] text-slate-400 py-10 px-4 md:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8 text-xs">
          <div className="space-y-3">
            <KlassyLogo variant="light" context="dark" size="sm" />
            <p className="leading-relaxed max-w-xs">
              {brand.brandTagline}. Crafting custom photo frames, magic mugs, apparel, cushions, and corporate gift kits.
            </p>
            <p className="text-white font-semibold">Owner by Khushboo Gupta</p>
          </div>
          <div className="space-y-2">
            <p className="font-display font-semibold text-white text-sm">Popular Categories</p>
            <div className="grid grid-cols-2 gap-1.5">
              {categories.slice(0, 8).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(c.slug);
                    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-left hover:text-white transition-colors truncate"
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="font-display font-semibold text-white text-sm">Customer Care &amp; Admin</p>
            <p>Support: {settings.support_email || 'support@klassyprint.in'}</p>
            <p>Phone: {settings.support_phone || '+91 92960 42661'}</p>
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => (customer ? setDashboardSection('track') : setShowTrackModal(true))}
                className="text-red-400 font-semibold hover:underline"
              >
                Track Your Order →
              </button>
              <button
                type="button"
                onClick={() => {
                  window.history.pushState({}, '', '/admin');
                  setIsAdminRoute(true);
                }}
                className="text-white font-semibold hover:text-red-400 transition-colors"
              >
                Admin Panel →
              </button>
            </div>
          </div>
        </div>
        <div className="max-w-7xl mx-auto mt-8 pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span>© {new Date().getFullYear()} {brand.brandName} · Owner by Khushboo Gupta. All rights reserved.</span>
          <span>Secured Payments · Cash on Delivery · Razorpay · PhonePe</span>
        </div>
      </footer>

      {/* Mobile Bottom Thumb Navigation Bar (Matches reference screenshot, < 15% mobile height) */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-16 px-1 shadow-lg"
        aria-label="Mobile navigation"
      >
        <button
          type="button"
          onClick={() => {
            setSelectedCategory('all');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-red-600"
        >
          <Home className="w-5 h-5" />
          <span>Home</span>
        </button>
        <button
          type="button"
          onClick={() => setShowCategorySheet(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-600"
        >
          <Grid2x2 className="w-5 h-5" />
          <span>Categories</span>
        </button>
        <button
          type="button"
          onClick={() => (customer ? setDashboardSection('wishlist') : setShowAuthModal('login'))}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-600"
        >
          <Heart className="w-5 h-5" />
          <span>Wishlist</span>
        </button>
        <button
          type="button"
          onClick={() => (customer ? setDashboardSection('orders') : setShowTrackModal(true))}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-600"
        >
          <Package className="w-5 h-5" />
          <span>Orders</span>
        </button>
        <button
          type="button"
          onClick={() => (customer ? setDashboardSection('profile') : setShowAuthModal('login'))}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-600"
        >
          <User className="w-5 h-5" />
          <span>Profile</span>
        </button>
      </nav>

      {/* Screen #4: Visual Categories Grid Modal with Search & Studio Promo Banner */}
      {showCategorySheet && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5" role="dialog" aria-modal="true">
          <div className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#0D0E12] text-white">
              <div className="flex items-center gap-3">
                <KlassyLogo variant="light" context="dark" size="sm" showWordmark={false} disableAutoSize />
                <div>
                  <h2 className="font-display font-bold text-lg">Categories</h2>
                  <p className="text-xs text-slate-400">Browse personalized gift studios</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCategorySheet(false)}
                className="p-2 rounded-xl bg-white/10 hover:bg-red-600 transition-colors"
                aria-label="Close categories"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  placeholder="Search categories..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#F4F5F8] text-sm focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                {filteredCategoryCards.map((cat) => {
                  const visual = getCategoryVisual(cat.slug || cat.name);
                  const isActive = selectedCategory === cat.slug;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat.slug);
                        setShowCategorySheet(false);
                        document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className={`group text-left rounded-2xl border overflow-hidden transition-all bg-white hover:-translate-y-0.5 hover:shadow-md ${
                        isActive ? 'border-red-600 ring-2 ring-red-600/20' : 'border-slate-200/90'
                      }`}
                    >
                      <div className="aspect-[4/3] bg-[#F4F5F8] overflow-hidden">
                        <img
                          src={visual.imageUrl}
                          alt={cat.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="p-3 text-center">
                        <p className="font-display font-bold text-xs sm:text-sm text-slate-950 line-clamp-1">
                          {cat.name}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {cat.productCount ?? 1}+ designs
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Screen #4 Bottom Obsidian-Crimson Feature Strip */}
              <div className="rounded-2xl bg-gradient-to-r from-[#0B0C10] via-[#4A0B11] to-[#B91C1C] text-white p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-display font-bold text-base sm:text-lg">Craft Your Signature Gift</p>
                  <p className="text-xs text-white/80">Upload photos or add engraved names across all 14 categories</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    setShowCategorySheet(false);
                    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white text-slate-950 text-xs font-bold hover:bg-red-50 transition-colors inline-flex items-center gap-1.5"
                >
                  <span>Shop Latest Collection</span>
                  <ArrowRight className="w-3.5 h-3.5 text-red-600" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Guest Public Order Tracking Modal (Screen #9 Visual Timeline Style) */}
      {showTrackModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-white rounded-3xl overflow-hidden shadow-2xl">
            <div className="bg-[#0D0E12] text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KlassyLogo variant="light" context="dark" size="sm" showWordmark={false} disableAutoSize />
                <div className="flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-red-500" />
                  <h2 className="font-display font-bold text-base">Track Order</h2>
                </div>
              </div>
              <button type="button" onClick={() => setShowTrackModal(false)} className="p-1.5 rounded-lg bg-white/10 hover:bg-red-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setGuestTrackErr('');
                  setGuestTrackResult(null);
                  try {
                    const res = await apiFetch<{ order: CustomerOrder }>('/api/orders/track', {
                      method: 'POST',
                      body: JSON.stringify({ orderNumber: guestTrackNum, mobileLast4: guestMobileLast4 }),
                    });
                    setGuestTrackResult(res.order);
                  } catch (err) {
                    setGuestTrackErr(err instanceof Error ? err.message : 'Unable to locate order.');
                  }
                }}
                className="space-y-3"
              >
                <input
                  type="text"
                  required
                  value={guestTrackNum}
                  onChange={(e) => setGuestTrackNum(e.target.value)}
                  placeholder="Order Number (e.g. KP-2026-123456)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono-tabular uppercase focus:border-red-600 focus:outline-none"
                />
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={guestMobileLast4}
                  onChange={(e) => setGuestMobileLast4(e.target.value)}
                  placeholder="Last 4 digits of registered mobile"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono-tabular focus:border-red-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors"
                >
                  Check Order Status
                </button>
              </form>

              {guestTrackErr && <p className="text-xs text-red-600">{guestTrackErr}</p>}

              {guestTrackResult && (
                <div className="p-4 rounded-2xl bg-[#F5F6F8] border border-slate-200 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono-tabular font-bold text-sm text-slate-950">
                        Order #{guestTrackResult.orderNumber}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(guestTrackResult.createdAt).toLocaleDateString('en-IN')} · Total ₹
                        {guestTrackResult.totalAmount.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-lg uppercase">
                      {guestTrackResult.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {/* Vertical Green Checkmark Progress Timeline */}
                  <div className="space-y-3 pl-1">
                    {GUEST_TRACK_STEPS.map((st, idx) => {
                      const activeIdx = Math.max(
                        0,
                        GUEST_TRACK_STEPS.findIndex((s) => s.key === guestTrackResult.status)
                      );
                      const completed = activeIdx >= idx;
                      return (
                        <div key={st.key} className="flex items-center gap-3 relative">
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                              completed ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-400'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </div>
                          <span className={`text-xs font-medium ${completed ? 'text-slate-950' : 'text-slate-400'}`}>
                            {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Delivery Partner Summary */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <p className="text-[11px] text-slate-500">Delivery Partner</p>
                      <p className="font-bold text-slate-950">
                        {guestTrackResult.deliveryPartner || 'Klassy Express'}
                      </p>
                    </div>
                    <span className="font-mono-tabular text-[11px] text-slate-600">
                      {guestTrackResult.trackingCode}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Product Detail Modal */}
      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          customer={customer}
          isWishlisted={wishlistIds.includes(selectedProduct.id)}
          onClose={() => setSelectedProduct(null)}
          onOpenProduct={(p) => setSelectedProduct(p)}
          onToggleWishlist={handleToggleWishlist}
          onAddToCart={handleAddToCart}
          onRequireAuth={() => setShowAuthModal('login')}
        />
      )}

      {/* Cart & Checkout Drawer */}
      {showCartDrawer && (
        <CartCheckoutDrawer
          items={cart}
          customer={customer}
          integrations={integrations}
          shippingCharge={Number(settings.shipping_charge || 79)}
          freeShippingAbove={Number(settings.free_shipping_above || 999)}
          codEnabled={settings.cod_enabled !== '0'}
          onClose={() => setShowCartDrawer(false)}
          onUpdateQty={(cartKey, delta) => {
            setCart((prev) =>
              prev
                .map((it) => (it.cartKey === cartKey ? { ...it, quantity: it.quantity + delta } : it))
                .filter((it) => it.quantity > 0)
            );
          }}
          onRemoveItem={(cartKey) => setCart((prev) => prev.filter((it) => it.cartKey !== cartKey))}
          onClearCart={() => setCart([])}
          onRequireAuth={() => setShowAuthModal('login')}
          onOrderComplete={(orderNumber) => {
            showToast(`Order ${orderNumber} placed!`);
            fetchProducts();
          }}
        />
      )}

      {/* Customer Auth Modal */}
      {showAuthModal && (
        <CustomerAuthModal
          integrations={integrations}
          initialTab={showAuthModal}
          onClose={() => setShowAuthModal(null)}
          onSuccess={(c) => {
            setCustomer(c);
            setShowAuthModal(null);
            showToast(`Welcome, ${c.fullName}`);
          }}
        />
      )}

      {/* Customer Account Dashboard */}
      {customer && dashboardSection && (
        <CustomerDashboard
          customer={customer}
          initialSection={dashboardSection}
          onClose={() => setDashboardSection(null)}
          onLogout={() => {
            setCustomer(null);
            setDashboardSection(null);
            showToast('Signed out');
          }}
          onUpdateCustomer={setCustomer}
          onOpenProduct={(p) => {
            setDashboardSection(null);
            setSelectedProduct(p);
          }}
          onToggleWishlist={handleToggleWishlist}
          onQuickAdd={(p) => handleAddToCart(p, 1, '', '', false)}
          onBuyNow={(p) => {
            setDashboardSection(null);
            handleAddToCart(p, 1, '', '', true);
          }}
        />
      )}

      {/* Crisp Feedback Toast */}
      {toastMsg && (
        <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 bg-[#0D0E12] text-white text-xs font-medium px-4 py-3 rounded-xl shadow-lg inline-flex items-center gap-2 border border-white/10">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
