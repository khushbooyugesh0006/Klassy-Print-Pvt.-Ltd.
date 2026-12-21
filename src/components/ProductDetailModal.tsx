import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Heart,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import type { CustomerSession, Product } from '../types.ts';
import { KlassyLogo } from './KlassyLogo.tsx';
import { ProductGallery } from './ProductGallery.tsx';

interface ProductDetailModalProps {
  product: Product;
  customer: CustomerSession | null;
  isWishlisted: boolean;
  onClose: () => void;
  onOpenProduct: (product: Product) => void;
  onToggleWishlist: (productId: number) => void;
  onAddToCart: (product: Product, qty: number, customText: string, customImageUrl: string, buyNow?: boolean) => void;
  onRequireAuth: () => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  customer,
  isWishlisted,
  onClose,
  onOpenProduct,
  onToggleWishlist,
  onAddToCart,
  onRequireAuth,
}) => {
  const [fullProduct, setFullProduct] = useState<Product>(product);
  const [related, setRelated] = useState<Product[]>([]);
  const [qty, setQty] = useState(1);
  const [customText, setCustomText] = useState('');
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [uploadingArt, setUploadingArt] = useState(false);
  const [uploadError, setUploadError] = useState('');

  useEffect(() => {
    setFullProduct(product);
    setQty(1);
    setCustomText('');
    setCustomImageUrl('');
    setUploadError('');

    apiFetch<{ product: Product; related: Product[] }>(`/api/products/${product.id}`)
      .then((res) => {
        if (res.product) setFullProduct(res.product);
        if (res.related) setRelated(res.related);
      })
      .catch(() => {
        // fallback to passed product
      });
  }, [product]);

  const handleArtworkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!customer) {
      setUploadError('Please sign in first to attach custom artwork to your order.');
      onRequireAuth();
      return;
    }

    setUploadingArt(true);
    setUploadError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<{ url: string }>('/api/uploads/artwork', {
        method: 'POST',
        body: form,
        isFormData: true,
      });
      setCustomImageUrl(res.url);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Artwork upload failed.');
    } finally {
      setUploadingArt(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={fullProduct.name}
    >
      <div className="min-h-full flex items-start md:items-center justify-center p-0 md:p-6">
        <div className="w-full max-w-6xl bg-white md:rounded-3xl shadow-2xl overflow-hidden">
          {/* Clean Top Modal Header matching Screen #6 */}
          <div className="flex items-center justify-between px-4 md:px-8 py-4 border-b border-slate-200/80 sticky top-0 bg-white/95 backdrop-blur-sm z-20">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-[#F4F5F8] text-slate-900 hover:bg-[#0D0E12] hover:text-white transition-colors shrink-0"
                aria-label="Back to catalog"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <KlassyLogo variant="dark" context="light" size="sm" showWordmark={false} disableAutoSize className="hidden sm:inline-flex" />
              <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
                <span className="font-semibold text-slate-950 truncate">{fullProduct.categoryName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">{fullProduct.sku}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onToggleWishlist(fullProduct.id)}
                className={`p-2 rounded-xl border transition-colors ${
                  isWishlisted ? 'text-red-600 bg-red-50 border-red-200' : 'border-slate-200 text-slate-700 hover:text-red-600'
                }`}
                aria-label="Toggle wishlist"
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-red-600' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="hidden sm:inline-flex p-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors"
                aria-label="Close product details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Two-Column Contiguous Purchase View */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 p-4 md:p-8">
            <div className="lg:col-span-7">
              <ProductGallery
                images={fullProduct.images}
                productName={fullProduct.name}
                discountPercent={fullProduct.discountPercent}
              />
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 text-slate-900 font-semibold">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      {fullProduct.rating.toFixed(1)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{fullProduct.reviewCount} verified reviews</span>
                    <span aria-hidden="true">·</span>
                    <span className={fullProduct.stockQty > 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                      {fullProduct.stockQty > 0 ? `${fullProduct.stockQty} in stock` : 'Out of stock'}
                    </span>
                  </div>

                  <h1 className="font-display font-bold text-2xl md:text-3xl text-[#0A0B0E] text-balance leading-tight">
                    {fullProduct.name}
                  </h1>
                </div>

                <div className="flex items-baseline gap-3 tabular-nums">
                  <span className="font-display font-bold text-3xl text-[#0A0B0E]">
                    ₹{fullProduct.sellingPrice.toLocaleString('en-IN')}
                  </span>
                  {fullProduct.originalPrice > fullProduct.sellingPrice && (
                    <>
                      <span className="text-base text-slate-400 line-through">
                        ₹{fullProduct.originalPrice.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs font-bold text-red-600">
                        Save {fullProduct.discountPercent}%
                      </span>
                    </>
                  )}
                </div>

                <p className="text-sm text-slate-600 leading-relaxed">{fullProduct.description}</p>

                {/* Dimensions & Material Specs */}
                {(fullProduct.dimensions || fullProduct.material) && (
                  <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
                    {fullProduct.dimensions && (
                      <div className="p-2.5 rounded-xl bg-[#F5F6F8]">
                        <span className="text-slate-500 block text-[11px]">Dimensions / Size</span>
                        <span className="font-semibold text-slate-950">{fullProduct.dimensions}</span>
                      </div>
                    )}
                    {fullProduct.material && (
                      <div className="p-2.5 rounded-xl bg-[#F5F6F8]">
                        <span className="text-slate-500 block text-[11px]">Material &amp; Finish</span>
                        <span className="font-semibold text-slate-950">{fullProduct.material}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Custom Personalization Panel */}
                {(fullProduct.customTextEnabled || fullProduct.customPhotoEnabled) && (
                  <div className="p-4 rounded-2xl bg-[#F5F6F8] border border-slate-200/80 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0A0B0E]">
                      <Sparkles className="w-4 h-4 text-red-600" />
                      <span>Personalize Your Gift</span>
                    </div>

                    {fullProduct.customTextEnabled && (
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">
                          Custom Name, Date or Message (optional)
                        </label>
                        <input
                          type="text"
                          value={customText}
                          onChange={(e) => setCustomText(e.target.value)}
                          maxLength={120}
                          placeholder="e.g. Sarah & Ben · Est. 2024"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
                        />
                      </div>
                    )}

                    {fullProduct.customPhotoEnabled && (
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">
                          Upload Photo / Artwork for Printing (JPG, PNG, WEBP up to 5MB)
                        </label>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-xs font-semibold text-slate-900 hover:border-red-600 cursor-pointer transition-colors">
                            <Upload className="w-3.5 h-3.5 text-red-600" />
                            <span>{uploadingArt ? 'Uploading...' : customImageUrl ? 'Replace Photo' : 'Upload Photo'}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              className="hidden"
                              onChange={handleArtworkUpload}
                              disabled={uploadingArt}
                            />
                          </label>
                          {customImageUrl && (
                            <div className="inline-flex items-center gap-2 text-xs text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Photo Attached</span>
                            </div>
                          )}
                        </div>
                        {uploadError && <p className="text-xs text-red-600 mt-1">{uploadError}</p>}
                      </div>
                    )}
                  </div>
                )}

                {/* Delivery Info */}
                <div className="flex items-start gap-2.5 text-xs text-slate-600 pt-1">
                  <Truck className="w-4 h-4 text-[#0D0E12] shrink-0 mt-0.5" />
                  <span>{fullProduct.deliveryInfo} · Free shipping on orders ₹999+</span>
                </div>
              </div>

              {/* Action Module (Add to Cart Obsidian + Buy Now Crimson) */}
              <div className="space-y-3 pt-4 border-t border-slate-200/80">
                <div className="flex items-center gap-3">
                  <div className="inline-flex items-center border border-slate-300 rounded-xl bg-white">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      className="p-2.5 text-slate-700 hover:text-red-600"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-10 text-center font-mono-tabular text-sm font-bold">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(fullProduct.stockQty || 10, q + 1))}
                      className="p-2.5 text-slate-700 hover:text-red-600"
                      aria-label="Increase quantity"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={fullProduct.stockQty <= 0}
                    onClick={() => onAddToCart(fullProduct, qty, customText, customImageUrl, false)}
                    className="flex-1 py-3 px-4 rounded-xl bg-[#0D0E12] text-white text-sm font-semibold hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>Add to Cart</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={fullProduct.stockQty <= 0}
                  onClick={() => onAddToCart(fullProduct, qty, customText, customImageUrl, true)}
                  className="w-full py-3.5 px-5 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-sm"
                >
                  <Zap className="w-4 h-4" />
                  <span>Buy Now · ₹{(fullProduct.sellingPrice * qty).toLocaleString('en-IN')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Related Custom Gifts */}
          {related.length > 0 && (
            <div className="px-4 md:px-8 pb-8 pt-5 border-t border-slate-100 bg-[#F5F6F8]">
              <h2 className="font-display font-bold text-base md:text-lg text-[#0A0B0E] mb-4">
                Related Custom Gifts
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
                {related.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onOpenProduct(rel)}
                    className="text-left bg-white rounded-2xl border border-slate-200/80 overflow-hidden hover:border-red-500 transition-all hover:-translate-y-0.5"
                  >
                    <div className="aspect-[4/3] bg-[#F4F5F8]">
                      {rel.images[0]?.imageUrl && (
                        <img
                          src={rel.images[0].imageUrl}
                          alt={rel.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-3">
                      <p className="text-xs font-semibold text-slate-950 line-clamp-1">{rel.name}</p>
                      <p className="text-xs font-bold text-red-600 tabular-nums mt-0.5">
                        ₹{rel.sellingPrice.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
