import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { KlassyLogo } from './KlassyLogo.tsx';
import type { Banner } from '../types.ts';

interface HeroBannerSliderProps {
  banners: Banner[];
  onSelectCategory: (categorySlug: string) => void;
  onBrowseCategories: () => void;
}

const FALLBACK_BANNER: Banner = {
  id: 0,
  title: 'Custom Gifts Crafted to Keep',
  subtitle:
    'Upload your favorite memories or add custom names across photo frames, magic mugs, LED plaques, apparel, and corporate gift kits.',
  ctaText: 'Shop Now',
  targetCategory: '',
  imageUrl: '/src/assets/images/hero_klassy_print_1797363480298.jpg',
};

export const HeroBannerSlider: React.FC<HeroBannerSliderProps> = ({
  banners,
  onSelectCategory,
  onBrowseCategories,
}) => {
  const slides = banners.length > 0 ? banners : [FALLBACK_BANNER];
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [slides.length, activeIndex]);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length, paused]);

  const prevSlide = () => setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  const nextSlide = () => setActiveIndex((prev) => (prev + 1) % slides.length);

  return (
    <div
      className="relative rounded-3xl overflow-hidden shadow-lg bg-gradient-to-r from-[#0B0C10] via-[#4A0B11] to-[#B91C1C] text-white group select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || slides.length <= 1) return;
        const diff = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
        if (Math.abs(diff) > 40) {
          if (diff < 0) nextSlide();
          else prevSlide();
        }
        touchStartX.current = null;
      }}
    >
      {/* Slim Auto-Sliding Promo Banner matching Crimson-Black Reference Style */}
      <div
        className="flex transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${activeIndex * 100}%)` }}
      >
        {slides.map((banner, idx) => (
          <div
            key={banner.id || idx}
            className="w-full shrink-0 grid grid-cols-1 sm:grid-cols-12 items-stretch sm:h-[188px] lg:h-[210px] relative"
          >
            {/* Left Copy & Crimson/White CTA */}
            <div className="sm:col-span-7 p-5 sm:px-8 sm:py-5 flex flex-col justify-center gap-2.5 z-10 relative">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-red-300 tracking-wide">
                  Limited Time Offer · Owner by Khushboo Gupta
                </p>
                <h1 className="font-display font-bold text-xl sm:text-2xl lg:text-[30px] text-white text-balance leading-tight">
                  {banner.title}
                </h1>
                <p className="text-xs sm:text-sm text-white/80 max-w-lg line-clamp-2 leading-snug">
                  {banner.subtitle}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href="#catalog"
                  onClick={() => {
                    onSelectCategory(banner.targetCategory || 'all');
                  }}
                  className="px-4 py-2 rounded-xl bg-white text-slate-950 text-xs font-bold hover:bg-red-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm"
                >
                  <span>{banner.ctaText || 'Shop Now'}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-red-600" />
                </a>
                <button
                  type="button"
                  onClick={onBrowseCategories}
                  className="px-3.5 py-2 rounded-xl bg-black/35 border border-white/20 text-white text-xs font-semibold hover:bg-black/55 transition-colors whitespace-nowrap"
                >
                  Browse Categories
                </button>
              </div>
            </div>

            {/* Right Studio Photography Stage */}
            <div className="sm:col-span-5 relative h-[128px] sm:h-full overflow-hidden">
              <img
                src={banner.imageUrl || '/src/assets/images/hero_klassy_print_1797363480298.jpg'}
                alt={banner.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#2A070B]/80 via-transparent to-transparent sm:bg-gradient-to-r sm:from-[#4A0B11] sm:via-[#4A0B11]/35 sm:to-transparent" />
              <div className="absolute top-3 right-3 z-10 bg-black/45 backdrop-blur-sm border border-white/15 rounded-xl px-2 py-1 hidden sm:inline-flex items-center">
                <KlassyLogo variant="light" context="dark" size="sm" showWordmark={false} disableAutoSize />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Controls */}
      {slides.length > 1 && (
        <>
          <button
            type="button"
            onClick={prevSlide}
            aria-label="Previous banner slide"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/55 text-white hover:bg-red-600 backdrop-blur-sm flex items-center justify-center transition-colors opacity-85 md:opacity-0 md:group-hover:opacity-100"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={nextSlide}
            aria-label="Next banner slide"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/55 text-white hover:bg-red-600 backdrop-blur-sm flex items-center justify-center transition-colors opacity-85 md:opacity-0 md:group-hover:opacity-100"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="absolute bottom-2.5 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-20 flex items-center gap-2 bg-black/55 px-2.5 py-1 rounded-full backdrop-blur-sm">
            <span className="font-mono-tabular text-[10px] text-white/85">
              {activeIndex + 1}/{slides.length}
            </span>
            <div className="flex items-center gap-1">
              {slides.map((b, idx) => (
                <button
                  key={b.id || idx}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Show banner ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === activeIndex ? 'w-4 bg-white' : 'w-1.5 bg-white/40 hover:bg-white/75'
                  }`}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
