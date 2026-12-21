import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ImagePlus, RefreshCw, Star, Trash2, X } from 'lucide-react';
import { apiFetch } from '../api.ts';
import type { Category, Product, ProductImage } from '../types.ts';

interface AdminProductFormModalProps {
  categories: Category[];
  editingProduct: Product | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export const AdminProductFormModal: React.FC<AdminProductFormModalProps> = ({
  categories,
  editingProduct,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState(editingProduct?.name || '');
  const [sku, setSku] = useState(editingProduct?.sku || '');
  const [categoryId, setCategoryId] = useState<number>(
    editingProduct?.categoryId || categories[0]?.id || 1
  );
  const [sellingPrice, setSellingPrice] = useState(String(editingProduct?.sellingPrice || ''));
  const [originalPrice, setOriginalPrice] = useState(String(editingProduct?.originalPrice || ''));
  const [stockQty, setStockQty] = useState(String(editingProduct?.stockQty ?? 25));
  const [status, setStatus] = useState<'active' | 'draft' | 'hidden'>(editingProduct?.status || 'active');
  const [dimensions, setDimensions] = useState(editingProduct?.dimensions || '');
  const [material, setMaterial] = useState(editingProduct?.material || '');
  const [description, setDescription] = useState(editingProduct?.description || '');
  const [customTextEnabled, setCustomTextEnabled] = useState(editingProduct?.customTextEnabled ?? true);
  const [customPhotoEnabled, setCustomPhotoEnabled] = useState(editingProduct?.customPhotoEnabled ?? true);

  const [images, setImages] = useState<ProductImage[]>(
    editingProduct?.images?.map((img, i) => ({
      imageUrl: img.imageUrl,
      sortOrder: i,
      isMain: Boolean(img.isMain),
      caption: img.caption || `View ${i + 1}`,
      storageProvider: img.storageProvider || 'local',
    })) || []
  );

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const isSubmittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(
    `prod-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );

  const handleMultiUpload = async (files: FileList | null, replaceIndex?: number) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError('');
    try {
      const form = new FormData();
      Array.from(files).forEach((f) => form.append('files', f));
      const res = await apiFetch<{ images: Array<{ url: string; storageProvider: string; originalName: string }> }>(
        '/api/admin/uploads/product-images',
        {
          method: 'POST',
          body: form,
          isAdmin: true,
          isFormData: true,
        }
      );

      if (typeof replaceIndex === 'number' && res.images[0]) {
        setImages((prev) =>
          prev.map((img, idx) =>
            idx === replaceIndex
              ? { ...img, imageUrl: res.images[0].url, storageProvider: res.images[0].storageProvider }
              : img
          )
        );
      } else {
        setImages((prev) => {
          const next = [...prev];
          res.images.forEach((up) => {
            next.push({
              imageUrl: up.url,
              sortOrder: next.length,
              isMain: next.length === 0,
              caption: up.originalName.replace(/\.[^.]+$/, '').slice(0, 40),
              storageProvider: up.storageProvider,
            });
          });
          return next;
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const moveImage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy.map((img, i) => ({ ...img, sortOrder: i }));
    });
  };

  const setMainImage = (index: number) => {
    setImages((prev) => prev.map((img, i) => ({ ...img, isMain: i === index })));
  };

  const removeImage = (index: number) => {
    setImages((prev) => {
      const filtered = prev.filter((_, i) => i !== index);
      if (filtered.length > 0 && !filtered.some((i) => i.isMain)) {
        filtered[0].isMain = true;
      }
      return filtered.map((img, i) => ({ ...img, sortOrder: i }));
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || uploading) return;
    setError('');
    if (status === 'active' && images.length < 7) {
      setError(`Minimum 7 photos are required before publishing a product (uploaded: ${images.length}).`);
      return;
    }

    isSubmittingRef.current = true;
    setSaving(true);
    try {
      const payload = {
        name,
        sku,
        categoryId,
        sellingPrice: Number(sellingPrice),
        originalPrice: Number(originalPrice || sellingPrice),
        stockQty: Number(stockQty),
        status,
        dimensions,
        material,
        description,
        customTextEnabled,
        customPhotoEnabled,
        images: images.map((img, idx) => ({
          imageUrl: img.imageUrl,
          sortOrder: idx,
          isMain: Boolean(img.isMain),
          caption: img.caption,
          storageProvider: img.storageProvider || 'local',
        })),
        ...(editingProduct ? {} : { idempotencyKey: idempotencyKeyRef.current }),
      };

      if (editingProduct) {
        const res = await apiFetch<{ product: Product }>(`/api/admin/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
          isAdmin: true,
        });
        onSaved(`Saved changes to "${res.product.name}" (${res.product.sku}).`);
      } else {
        const res = await apiFetch<{ product: Product; duplicatePrevented?: boolean }>('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
          isAdmin: true,
        });
        onSaved(
          res.duplicatePrevented
            ? `Product "${res.product.name}" was already saved safely (duplicate prevented).`
            : `Product "${res.product.name}" (${res.product.sku}) saved permanently.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs overflow-y-auto p-4" role="dialog" aria-modal="true">
      <div className="max-w-4xl mx-auto bg-white rounded-3xl shadow-2xl overflow-hidden my-4">
        <div className="px-6 py-4 bg-[#0F1115] text-white flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-lg">
              {editingProduct ? `Edit Product · ${editingProduct.sku}` : 'Add New Product'}
            </h2>
            <p className="text-xs text-slate-400">
              Upload at least 7 product images before publishing to the live storefront.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl bg-white/10 hover:bg-red-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Engraved Teakwood Anniversary Frame"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Product SKU (optional, auto-generated if blank)
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="e.g. KP-REAL-101"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono-tabular uppercase"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Selling Price (₹)</label>
              <input
                type="number"
                required
                min={1}
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Original MRP (₹)</label>
              <input
                type="number"
                min={1}
                value={originalPrice}
                onChange={(e) => setOriginalPrice(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Stock Quantity</label>
              <input
                type="number"
                required
                min={0}
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Visibility Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'draft' | 'hidden')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="active">Active (Published — requires 7+ photos)</option>
                <option value="draft">Draft (Save without publishing)</option>
                <option value="hidden">Hidden</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Dimensions / Size</label>
              <input
                type="text"
                value={dimensions}
                onChange={(e) => setDimensions(e.target.value)}
                placeholder="e.g. 8 x 10 inches"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Material</label>
              <input
                type="text"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                placeholder="e.g. Walnut Wood & Acrylic"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Product Description</label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detailed print finish, packaging, and gifting occasion notes..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="md:col-span-2 flex flex-wrap gap-6 text-xs font-medium text-slate-800">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customTextEnabled}
                  onChange={(e) => setCustomTextEnabled(e.target.checked)}
                  className="accent-red-600"
                />
                Allow Custom Engraving / Name Text
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={customPhotoEnabled}
                  onChange={(e) => setCustomPhotoEnabled(e.target.checked)}
                  className="accent-red-600"
                />
                Allow Customer Photo / Artwork Upload
              </label>
            </div>
          </div>

          {/* 7+ PHOTO UPLOAD & GALLERY MANAGER */}
          <div className="p-5 rounded-2xl bg-[#F8F8FA] border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-sm text-slate-950">
                  Product Gallery ({images.length} / 7 minimum required)
                </h3>
                <p className="text-xs text-slate-500">
                  Select multiple photos, reorder sequence, replace individual views, or mark the main photo.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-950 text-white text-xs font-semibold hover:bg-red-600 cursor-pointer transition-colors">
                <ImagePlus className="w-4 h-4" />
                <span>{uploading ? 'Uploading...' : 'Select Photos (Multi)'}</span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => handleMultiUpload(e.target.files)}
                  disabled={uploading}
                  className="hidden"
                />
              </label>
            </div>

            {/* Progress indicator */}
            <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className={`h-full transition-all ${images.length >= 7 ? 'bg-emerald-600' : 'bg-red-600'}`}
                style={{ width: `${Math.min(100, Math.round((images.length / 7) * 100))}%` }}
              />
            </div>

            {images.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {images.map((img, idx) => (
                  <div
                    key={`${img.imageUrl}-${idx}`}
                    className={`rounded-xl bg-white border-2 overflow-hidden flex flex-col ${
                      img.isMain ? 'border-red-600' : 'border-slate-200'
                    }`}
                  >
                    <div className="relative aspect-[4/3] bg-slate-100">
                      <img
                        src={img.imageUrl}
                        alt={`Product photo ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-1.5 left-1.5 bg-slate-950/80 text-white text-[10px] font-mono-tabular px-1.5 py-0.5 rounded">
                        #{idx + 1}
                      </span>
                      {img.isMain && (
                        <span className="absolute top-1.5 right-1.5 bg-red-600 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                          <Check className="w-2.5 h-2.5" /> Main
                        </span>
                      )}
                    </div>
                    <div className="p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => moveImage(idx, -1)}
                          disabled={idx === 0}
                          className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                          title="Move left"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMainImage(idx)}
                          className={`flex-1 py-1 rounded text-[10px] font-semibold inline-flex items-center justify-center gap-1 ${
                            img.isMain ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          <Star className="w-3 h-3" /> Main
                        </button>
                        <button
                          type="button"
                          onClick={() => moveImage(idx, 1)}
                          disabled={idx === images.length - 1}
                          className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                          title="Move right"
                        >
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <label className="flex-1 py-1 px-1.5 rounded bg-slate-50 border border-slate-200 text-[10px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer inline-flex items-center justify-center gap-1">
                          <RefreshCw className="w-2.5 h-2.5" /> Replace
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            className="hidden"
                            onChange={(e) => handleMultiUpload(e.target.files, idx)}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          className="p-1 rounded bg-red-50 text-red-600 hover:bg-red-600 hover:text-white transition-colors"
                          title="Delete photo"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploading || (status === 'active' && images.length < 7)}
              className="px-6 py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:bg-slate-300 transition-colors"
            >
              {saving
                ? 'Saving...'
                : status === 'active' && images.length < 7
                ? `Add ${7 - images.length} more photo(s) to Publish`
                : editingProduct
                ? 'Save Changes'
                : 'Save Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
