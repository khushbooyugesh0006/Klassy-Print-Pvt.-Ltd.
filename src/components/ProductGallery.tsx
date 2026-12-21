import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, RotateCw, X } from 'lucide-react';
import type { ProductImage } from '../types.ts';

interface ProductGalleryProps {
  images: ProductImage[];
  productName: string;
  discountPercent?: number;
}

export const ProductGallery: React.FC<ProductGalleryProps> = ({
  images,
  productName,
  discountPercent = 0,
}) => {
  const safeImages = images.length > 0 ? images : [{ imageUrl: '', sortOrder: 0, isMain: 1, caption: productName }];
  const [activeIndex, setActiveIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setActiveIndex(0);
    setIsFlipped(false);
  }, [productName]);

  const total = safeImages.length;
  const nextSlide = () => {
    setIsFlipped(false);
    setActiveIndex((prev) => (prev + 1) % total);
  };
  const prevSlide = () => {
    setIsFlipped(false);
    setActiveIndex((prev) => (prev - 1 + total) % total);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') nextSlide();
      else if (e.key === 'ArrowLeft') prevSlide();
      else if (e.key === 'Escape' && isFullscreen) setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const diff = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
    if (Math.abs(diff) > 40) {
      if (diff < 0) nextSlide();
      else prevSlide();
    }
    touchStartX.current = null;
  };

  const backIndex = (activeIndex + 1) % total;

  return (
    <div className="space-y-3">
      {/* Main 3D Flip + Horizontal Slider Container */}
      <div
        className="relative aspect-[4/3] w-full rounded-2xl bg-[#F4F5F7] overflow-hidden border border-slate-200/80 perspective-1200 group select-none"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className={`relative w-full h-full transition-transform duration-500 transform-style-3d ${
            isFlipped ? 'rotate-y-180' : ''
          }`}
        >
          {/* Front Face: Horizontal Slide Track */}
          <div className="absolute inset-0 backface-hidden overflow-hidden">
            <div
              className="flex h-full w-full transition-transform duration-300 ease-out"
              style={{ transform: `translateX(-${activeIndex * 100}%)` }}
            >
              {safeImages.map((img, idx) => (
                <div key={`${img.imageUrl}-${idx}`} className="w-full h-full shrink-0 relative bg-[#F4F5F7]">
                  {!failedUrls[img.imageUrl] && img.imageUrl ? (
                    <img
                      src={img.imageUrl}
                      alt={`${productName} — ${img.caption || `View ${idx + 1}`}`}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedUrls((p) => ({ ...p, [img.imageUrl]: true }))}
                      className="w-full h-full object-cover transition-transform duration-500 md:group-hover:scale-[1.04] cursor-zoom-in"
                      onClick={() => setIsFullscreen(true)}
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600 p-6 text-center">
                      <span className="font-display font-semibold text-base text-slate-900">{productName}</span>
                      <span className="text-xs text-slate-500 mt-1">{img.caption || `Studio View ${idx + 1}`}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Back Face: 3D Flipped Secondary Angle */}
          <div className="absolute inset-0 backface-hidden rotate-y-180 bg-[#111318] flex items-center justify-center">
            {safeImages[backIndex]?.imageUrl && !failedUrls[safeImages[backIndex].imageUrl] ? (
              <img
                src={safeImages[backIndex].imageUrl}
                alt={`${productName} alternate angle`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                onClick={() => setIsFullscreen(true)}
              />
            ) : null}
            <div className="absolute bottom-3 left-3 bg-black/75 text-white text-xs px-2.5 py-1 rounded-md">
              3D Reverse View · {safeImages[backIndex]?.caption || `View ${backIndex + 1}`}
            </div>
          </div>
        </div>

        {/* Discount & Counter Overlay (Clean unboxed / high-contrast) */}
        {discountPercent > 0 && (
          <div className="absolute top-3 left-3 bg-red-600 text-white text-xs font-semibold px-2.5 py-1 rounded-md tabular-nums">
            -{discountPercent}% OFF
          </div>
        )}

        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsFlipped((f) => !f)}
            aria-label="Toggle 3D flip card view"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/95 text-slate-900 text-xs font-medium shadow-sm hover:bg-white transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5 text-red-600" />
            <span>{isFlipped ? 'Front View' : '3D Flip'}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            aria-label="Open full-screen photo viewer"
            className="p-1.5 rounded-lg bg-white/95 text-slate-900 shadow-sm hover:bg-white transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {/* Prev / Next Controls */}
        <button
          type="button"
          onClick={prevSlide}
          aria-label="Previous product photo"
          className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 text-slate-900 shadow-md flex items-center justify-center hover:bg-red-600 hover:text-white transition-colors"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={nextSlide}
          aria-label="Next product photo"
          className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 text-slate-900 shadow-md flex items-center justify-center hover:bg-red-600 hover:text-white transition-colors"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        {/* Bottom Position Bar */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-slate-950/75 text-white px-3 py-1.5 rounded-lg backdrop-blur-sm">
          <span className="font-mono-tabular text-[11px] font-medium">
            {activeIndex + 1} / {total}
          </span>
          <div className="flex items-center gap-1">
            {safeImages.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Jump to image ${idx + 1}`}
                onClick={() => {
                  setIsFlipped(false);
                  setActiveIndex(idx);
                }}
                className={`h-1.5 rounded-full transition-all ${
                  idx === activeIndex ? 'w-4 bg-red-500' : 'w-1.5 bg-white/45 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Thumbnail Strip (7+ Photos) */}
      <div className="grid grid-cols-7 gap-2">
        {safeImages.map((img, idx) => (
          <button
            key={`${img.imageUrl}-thumb-${idx}`}
            type="button"
            onClick={() => {
              setIsFlipped(false);
              setActiveIndex(idx);
            }}
            className={`relative aspect-square rounded-lg overflow-hidden border-2 transition-all bg-[#F4F5F7] ${
              idx === activeIndex
                ? 'border-red-600 ring-2 ring-red-600/20'
                : 'border-transparent opacity-75 hover:opacity-100'
            }`}
          >
            {img.imageUrl ? (
              <img
                src={img.imageUrl}
                alt={`Thumbnail ${idx + 1}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : null}
          </button>
        ))}
      </div>

      {/* Fullscreen Lightbox */}
      {isFullscreen && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 md:p-8"
          role="dialog"
          aria-modal="true"
          aria-label={`${productName} photo gallery`}
        >
          <div className="flex items-center justify-between text-white">
            <div>
              <p className="font-display font-semibold text-base">{productName}</p>
              <p className="text-xs text-slate-400">
                Photo {activeIndex + 1} of {total} · {safeImages[activeIndex]?.caption || `Angle ${activeIndex + 1}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="p-2 rounded-lg bg-white/10 text-white hover:bg-red-600 transition-colors"
              aria-label="Close full-screen view"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="relative flex-1 flex items-center justify-center my-4 overflow-hidden"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <button
              type="button"
              onClick={prevSlide}
              aria-label="Previous full-screen photo"
              className="absolute left-2 md:left-6 z-10 w-11 h-11 rounded-full bg-white/15 text-white hover:bg-red-600 flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <img
              src={safeImages[activeIndex]?.imageUrl}
              alt={productName}
              referrerPolicy="no-referrer"
              className="max-h-[75vh] max-w-full object-contain rounded-xl"
            />
            <button
              type="button"
              onClick={nextSlide}
              aria-label="Next full-screen photo"
              className="absolute right-2 md:right-6 z-10 w-11 h-11 rounded-full bg-white/15 text-white hover:bg-red-600 flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>

          <div className="flex items-center justify-center gap-2 overflow-x-auto pb-2">
            {safeImages.map((img, idx) => (
              <button
                key={`fs-${idx}`}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 ${
                  idx === activeIndex ? 'border-red-500' : 'border-white/20 opacity-60 hover:opacity-100'
                }`}
              >
                <img src={img.imageUrl} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
