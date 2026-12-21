import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Heart, RotateCw, ShoppingBag, Star, Zap } from 'lucide-react';
import type { Product } from '../types.ts';

interface ProductCardProps {
  product: Product;
  isWishlisted: boolean;
  onOpenProduct: (product: Product) => void;
  onToggleWishlist: (productId: number) => void;
  onQuickAdd: (product: Product) => void;
  onBuyNow?: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  isWishlisted,
  onOpenProduct,
  onToggleWishlist,
  onQuickAdd,
  onBuyNow,
}) => {
  const images = product.images || [];
  const [slideIdx, setSlideIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});

  const totalSlides = images.length;
  const activeImage = images[slideIdx]?.imageUrl || '';
  const flipImage = images[(slideIdx + 1) % Math.max(1, totalSlides)]?.imageUrl || activeImage;

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (totalSlides <= 1) return;
    setIsFlipped(false);
    setSlideIdx((prev) => (prev - 1 + totalSlides) % totalSlides);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (totalSlides <= 1) return;
    setIsFlipped(false);
    setSlideIdx((prev) => (prev + 1) % totalSlides);
  };

  return (
    <article className="group bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-slate-900/5">
      {/* Studio Product Stage with 7+ Photo Slider & 3D Flip */}
      <div
        onClick={() => onOpenProduct(product)}
        className="relative aspect-[4/3] w-full bg-[#F4F5F8] overflow-hidden cursor-pointer perspective-1200"
      >
        <div
          className={`relative w-full h-full transition-transform duration-500 transform-style-3d ${
            isFlipped ? 'rotate-y-180' : ''
          }`}
        >
          <div className="absolute inset-0 backface-hidden">
            {activeImage && !brokenUrls[activeImage] ? (
              <img
                src={activeImage}
                alt={product.name}
                referrerPolicy="no-referrer"
                onError={() => setBrokenUrls((p) => ({ ...p, [activeImage]: true }))}
                className="w-full h-full object-cover transition-transform duration-500 md:group-hover:scale-[1.03]"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-600 p-4 text-center">
                <span className="font-display font-semibold text-xs text-slate-900 line-clamp-1">{product.name}</span>
                <span className="text-[11px] text-slate-500 mt-0.5">{product.categoryName}</span>
              </div>
            )}
          </div>
          <div className="absolute inset-0 backface-hidden rotate-y-180 bg-[#0D0E12]">
            {flipImage && !brokenUrls[flipImage] ? (
              <img
                src={flipImage}
                alt={`${product.name} alternate view`}
                referrerPolicy="no-referrer"
                onError={() => setBrokenUrls((p) => ({ ...p, [flipImage]: true }))}
                className="w-full h-full object-cover"
              />
            ) : null}
          </div>
        </div>

        {/* Single Top-Left Discount Tag */}
        {product.discountPercent > 0 && (
          <span className="absolute top-2.5 left-2.5 bg-red-600 text-white text-[11px] font-bold px-2 py-0.5 rounded-lg tabular-nums shadow-xs">
            -{product.discountPercent}%
          </span>
        )}

        {/* Top-Right Wishlist & 3D Flip Buttons */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsFlipped((f) => !f);
            }}
            aria-label="Flip 3D product card"
            className="w-8 h-8 rounded-full bg-white/95 text-slate-800 hover:text-red-600 shadow-xs flex items-center justify-center transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWishlist(product.id);
            }}
            aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
            className={`w-8 h-8 rounded-full bg-white/95 shadow-xs flex items-center justify-center transition-colors ${
              isWishlisted ? 'text-red-600' : 'text-slate-700 hover:text-red-600'
            }`}
          >
            <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-red-600' : ''}`} />
          </button>
        </div>

        {/* Mini Slider Prev / Next Controls */}
        {totalSlides > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous image"
              className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/95 text-slate-900 shadow-xs flex items-center justify-center opacity-90 md:opacity-0 md:group-hover:opacity-100 transition-opacity hover:bg-red-600 hover:text-white"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next image"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/95 text-slate-900 shadow-xs flex items-center justify-center opacity-90 md:opacity-0 md:group-hover:opacity-100 transition-opacity hover:bg-red-600 hover:text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {/* Position Indicators */}
        {totalSlides > 1 && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-black/60 px-2 py-1 rounded-full">
            {images.slice(0, 7).map((_, idx) => (
              <span
                key={idx}
                className={`h-1 rounded-full transition-all ${
                  idx === slideIdx ? 'w-3 bg-red-500' : 'w-1 bg-white/50'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Product Details — Clean Zero-Pill Typography */}
      <div className="p-3.5 md:p-4 flex flex-col flex-1 justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 truncate">
            <span className="truncate">{product.categoryName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular shrink-0">{totalSlides} photos</span>
          </div>
          <h3
            onClick={() => onOpenProduct(product)}
            className="font-display font-semibold text-sm md:text-[15px] text-[#0A0B0E] leading-snug line-clamp-2 cursor-pointer hover:text-red-600 transition-colors"
          >
            {product.name}
          </h3>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="font-display font-bold text-base md:text-lg text-[#0A0B0E]">
                ₹{product.sellingPrice.toLocaleString('en-IN')}
              </span>
              {product.originalPrice > product.sellingPrice && (
                <span className="text-xs text-slate-400 line-through">
                  ₹{product.originalPrice.toLocaleString('en-IN')}
                </span>
              )}
            </div>
            <div className="inline-flex items-center gap-1 text-xs text-slate-700 tabular-nums shrink-0">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              <span className="font-semibold text-slate-900">{product.rating.toFixed(1)}</span>
            </div>
          </div>

          {product.stockQty > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onQuickAdd(product)}
                className="py-2 px-2 rounded-xl bg-[#0D0E12] text-white text-[11px] sm:text-xs font-semibold hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span>Add to Cart</span>
              </button>
              <button
                type="button"
                onClick={() => (onBuyNow ? onBuyNow(product) : onOpenProduct(product))}
                className="py-2 px-2 rounded-xl bg-red-600 text-white text-[11px] sm:text-xs font-semibold hover:bg-red-700 transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span>Buy Now</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled
              className="w-full py-2 px-3 rounded-xl bg-slate-200 text-slate-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Out of Stock</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
};
