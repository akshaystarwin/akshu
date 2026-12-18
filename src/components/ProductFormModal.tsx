import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { Product, ZoneRegion } from '../types';
import { generateProductDescription } from '../lib/geminiClient';

interface ProductFormModalProps {
  open: boolean;
  product?: Product | null;
  onClose: () => void;
  onSaved?: (saved: Product) => void;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function ProductFormModal({ open, product, onClose, onSaved }: ProductFormModalProps) {
  const { role, categories, products, saveProduct, isOnline, isMutatingDb, requestConfirmation } = useApp();

  const categoryOptions = useMemo(() => {
    const names = new Set<string>();
    categories.forEach((c) => c.category.trim() && names.add(c.category.trim()));
    products.forEach((p) => p.category.trim() && names.add(p.category.trim()));
    if (names.size === 0) {
      ['Staples & Grains', 'Cooking Oils', 'Household', 'Beverages & Dairy'].forEach((c) =>
        names.add(c)
      );
    }
    return Array.from(names);
  }, [categories, products]);

  const [name, setName] = useState('');
  const [skuBarcode, setSkuBarcode] = useState('');
  const [category, setCategory] = useState(categoryOptions[0] ?? 'Staples & Grains');
  const [region, setRegion] = useState<ZoneRegion>('South');
  const [attributes, setAttributes] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [costPriceText, setCostPriceText] = useState('');
  const [b2bPriceText, setB2bPriceText] = useState('');
  const [gstText, setGstText] = useState('5');
  const [minOrderQtyText, setMinOrderQtyText] = useState('1');
  const [stockQtyText, setStockQtyText] = useState('25');
  const [isActive, setIsActive] = useState(true);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuccessMsg, setAiSuccessMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (product) {
      setName(product.name);
      setSkuBarcode(product.sku_barcode);
      setCategory(product.category || categoryOptions[0] || 'Staples & Grains');
      setRegion(product.region);
      setAttributes(product.attributes);
      setDescription(product.description);
      setImageUrl(product.image_url);
      setCostPriceText(String(product.cost_price));
      setB2bPriceText(String(product.b2b_price));
      setGstText(String(product.gst_percent));
      setMinOrderQtyText(String(product.min_order_qty));
      setStockQtyText(String(product.stock_qty));
      setIsActive(product.is_active);
    } else {
      setName('');
      setSkuBarcode('');
      setCategory(categoryOptions[0] ?? 'Staples & Grains');
      setRegion('South');
      setAttributes('');
      setDescription('');
      setImageUrl('');
      setCostPriceText('');
      setB2bPriceText('');
      setGstText('5');
      setMinOrderQtyText('5');
      setStockQtyText('25');
      setIsActive(true);
    }
    setFieldErrors({});
    setAiError(null);
    setAiSuccessMsg(null);
    setFormError(null);
  }, [open, product, categoryOptions]);

  if (!open || role !== 'admin') return null;

  const attributeHints =
    categories.find((c) => c.category.trim().toLowerCase() === category.trim().toLowerCase())
      ?.attribute_names ?? '';

  const wordCount = countWords(description);

  const handleWriteDescription = async () => {
    if (role !== 'admin' || !isOnline) return;
    setAiError(null);
    setAiSuccessMsg(null);

    if (!name.trim() || !category.trim()) {
      setFieldErrors((prev) => ({
        ...prev,
        ...(name.trim() ? {} : { name: 'Enter a product name first.' }),
        ...(category.trim() ? {} : { category: 'Select a category first.' }),
      }));
      return;
    }

    setIsGeneratingAi(true);
    try {
      const result = await generateProductDescription({
        name: name.trim(),
        category: category.trim(),
        attributes: attributes.trim(),
        region,
      });
      setDescription(result.description);
      setAiSuccessMsg(
        `Drafted ${result.wordCount} words from name, category, and attributes. You can edit before saving.`
      );
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'AI description is unavailable right now. You can type a description manually.'
      );
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'admin' || !isOnline) return;
    setFormError(null);
    const errs: Record<string, string> = {};

    const cleanName = name.trim();
    const cleanSku = skuBarcode.trim();
    const cleanCat = category.trim();
    const cleanImage = imageUrl.trim();
    const hasCost = costPriceText.trim() !== '';
    const hasB2b = b2bPriceText.trim() !== '';
    const hasGst = gstText.trim() !== '';
    const hasMoq = minOrderQtyText.trim() !== '';
    const hasStock = stockQtyText.trim() !== '';

    const costPrice = hasCost ? Number(costPriceText) : Number.NaN;
    const b2bPrice = hasB2b ? Number(b2bPriceText) : Number.NaN;
    const gstPercent = hasGst ? Number(gstText) : Number.NaN;
    const minOrderQty = hasMoq ? Number(minOrderQtyText) : Number.NaN;
    const stockQty = hasStock ? Number(stockQtyText) : Number.NaN;

    if (!cleanName) errs.name = 'Product name is required.';
    if (!cleanSku) {
      errs.skuBarcode = 'SKU barcode is required.';
    } else {
      const dup = products.find(
        (p) =>
          p.sku_barcode.trim().toLowerCase() === cleanSku.toLowerCase() &&
          p.product_id !== product?.product_id
      );
      if (dup) {
        errs.skuBarcode = `SKU barcode already used by ${dup.name} (${dup.product_id}).`;
      }
    }
    if (!cleanCat) errs.category = 'Category is required.';
    if (!Number.isFinite(costPrice) || costPrice < 0) errs.costPrice = 'Enter a valid cost price (≥ 0).';
    if (!Number.isFinite(b2bPrice) || b2bPrice <= 0) errs.b2bPrice = 'Enter a B2B price above 0.';
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) {
      errs.gst = 'Enter a valid GST % (0 to 28).';
    }
    if (!Number.isInteger(minOrderQty) || minOrderQty <= 0) {
      errs.minOrderQty = 'MOQ must be a whole number above 0.';
    }
    if (!Number.isInteger(stockQty) || stockQty < 0) {
      errs.stockQty = 'Stock qty must be a whole number (0 or more).';
    }
    if (
      cleanImage &&
      !cleanImage.startsWith('/') &&
      !/^https?:\/\/.+/i.test(cleanImage)
    ) {
      errs.imageUrl = 'Image URL must start with https://, http://, or /.';
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const payload = {
      product_id: product?.product_id,
      sku_barcode: cleanSku,
      name: cleanName,
      category: cleanCat,
      region,
      attributes: attributes.trim(),
      description: description.trim(),
      image_url: imageUrl.trim(),
      cost_price: costPrice,
      b2b_price: b2bPrice,
      gst_percent: gstPercent,
      min_order_qty: minOrderQty,
      stock_qty: stockQty,
      is_active: isActive,
    };

    requestConfirmation({
      title: product ? `Update ${product.product_id}?` : `Add "${cleanName}" to Products?`,
      summary: product
        ? 'This will update the product row in the Products Google Sheet tab.'
        : 'This will append a new product row to the Products Google Sheet tab.',
      details: [
        `SKU: ${cleanSku} · ${cleanCat} · ${region} Zone`,
        `B2B Price: ₹${b2bPrice.toLocaleString('en-IN')} · Stock: ${stockQty} units`,
      ],
      confirmLabel: product ? 'Save Changes' : 'Add Product',
      onConfirm: async () => {
        try {
          const saved = await saveProduct(payload);
          if (saved) {
            onSaved?.(saved);
            onClose();
          }
        } catch (err) {
          setFormError(err instanceof Error ? err.message : 'Unable to save product to Google Sheets.');
          throw err;
        }
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={product ? 'Edit Product' : 'New Product'}
    >
      <div
        className="w-full max-w-2xl bg-surface rounded-t-[24px] md:rounded-[20px] border border-outline-variant p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
          <div className="flex flex-col">
            <h2 className="font-title text-[18px] font-semibold text-on-surface">
              {product ? `Edit Product (${product.product_id})` : 'Add New Product'}
            </h2>
            <span className="font-body text-[13px] text-on-surface-variant">
              Reads &amp; saves directly to the Google Sheet Products tab
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product form"
            className="w-9 h-9 rounded-[10px] bg-surface-container-low flex items-center justify-center hover:bg-surface-container"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                Product Name *
              </span>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFieldErrors((p) => ({ ...p, name: '' }));
                }}
                placeholder="e.g., Sona Masoori Rice 25kg"
                className={`w-full rounded-[10px] border bg-surface px-3.5 py-2.5 font-body text-[14px] text-on-surface focus:outline-none focus:ring-1 ${
                  fieldErrors.name
                    ? 'border-error focus:border-error focus:ring-error'
                    : 'border-outline-variant focus:border-primary focus:ring-primary'
                }`}
              />
              {fieldErrors.name && (
                <span className="font-label text-[12px] text-error">{fieldErrors.name}</span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                SKU Barcode *
              </span>
              <input
                type="text"
                value={skuBarcode}
                onChange={(e) => {
                  setSkuBarcode(e.target.value);
                  setFieldErrors((p) => ({ ...p, skuBarcode: '' }));
                }}
                placeholder="e.g., HM-RIC-025"
                className={`w-full rounded-[10px] border bg-surface px-3.5 py-2.5 font-mono text-[14px] text-on-surface focus:outline-none focus:ring-1 ${
                  fieldErrors.skuBarcode
                    ? 'border-error focus:border-error focus:ring-error'
                    : 'border-outline-variant focus:border-primary focus:ring-primary'
                }`}
              />
              {fieldErrors.skuBarcode && (
                <span className="font-label text-[12px] text-error">{fieldErrors.skuBarcode}</span>
              )}
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                Category *
              </span>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setFieldErrors((p) => ({ ...p, category: '' }));
                }}
                className="w-full rounded-[10px] border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-[14px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              {fieldErrors.category && (
                <span className="font-label text-[12px] text-error">{fieldErrors.category}</span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-[13px] font-semibold text-on-surface">Region *</span>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value as ZoneRegion)}
                className="w-full rounded-[10px] border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-[14px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="North">North</option>
                <option value="South">South</option>
                <option value="West">West</option>
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                Attributes
              </span>
              {attributeHints && (
                <span className="font-mono text-[11px] text-on-surface-variant">
                  Expected: {attributeHints}
                </span>
              )}
            </div>
            <input
              type="text"
              value={attributes}
              onChange={(e) => setAttributes(e.target.value)}
              placeholder="e.g., 25 kg Sack · Aged Steam · 12 Months"
              className="w-full rounded-[10px] border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-[14px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </label>

          {/* Description + Write Description AI Button */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="font-label text-[13px] font-semibold text-on-surface">
                  B2B Description
                </span>
                <span
                  className={`font-mono text-[11px] px-2 py-0.5 rounded-full tabular-nums ${
                    wordCount >= 40 && wordCount <= 60
                      ? 'bg-primary-container text-primary font-semibold'
                      : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  {wordCount} words {wordCount > 0 ? '(target 40–60)' : ''}
                </span>
              </div>

              <button
                type="button"
                disabled={!isOnline || isGeneratingAi || isMutatingDb}
                onClick={() => void handleWriteDescription()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-primary-container text-primary border border-primary/25 font-label text-[12px] font-semibold hover:bg-primary hover:text-on-primary transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span
                  className={`material-symbols-outlined text-[16px] ${
                    isGeneratingAi ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  {isGeneratingAi ? 'progress_activity' : 'auto_awesome'}
                </span>
                <span>{isGeneratingAi ? 'Writing...' : 'Write Description'}</span>
              </button>
            </div>

            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Click 'Write Description' to draft a 40–60 word B2B description from name, category, and attributes, or type manually..."
              className="w-full rounded-[12px] border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-[14px] leading-[20px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />

            {aiSuccessMsg && (
              <p className="font-label text-[12px] text-primary font-medium">{aiSuccessMsg}</p>
            )}
            {aiError && (
              <div
                role="alert"
                className="bg-error-container text-on-error-container rounded-[10px] px-3 py-2 font-label text-[12px] font-medium"
              >
                {aiError}
              </div>
            )}
          </div>

          {/* Pricing, GST, MOQ, Stock */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-[12px] font-semibold text-on-surface">
                Cost Price (₹) *
              </span>
              <input
                type="number"
                step="0.01"
                value={costPriceText}
                onChange={(e) => {
                  setCostPriceText(e.target.value);
                  setFieldErrors((p) => ({ ...p, costPrice: '' }));
                }}
                className={`w-full rounded-[10px] border bg-surface px-3 py-2 font-body text-[14px] tabular-nums ${
                  fieldErrors.costPrice ? 'border-error' : 'border-outline-variant'
                }`}
              />
              {fieldErrors.costPrice && (
                <span className="font-label text-[11px] text-error">{fieldErrors.costPrice}</span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-[12px] font-semibold text-on-surface">
                B2B Price (₹) *
              </span>
              <input
                type="number"
                step="0.01"
                value={b2bPriceText}
                onChange={(e) => {
                  setB2bPriceText(e.target.value);
                  setFieldErrors((p) => ({ ...p, b2bPrice: '' }));
                }}
                className={`w-full rounded-[10px] border bg-surface px-3 py-2 font-body text-[14px] tabular-nums ${
                  fieldErrors.b2bPrice ? 'border-error' : 'border-outline-variant'
                }`}
              />
              {fieldErrors.b2bPrice && (
                <span className="font-label text-[11px] text-error">{fieldErrors.b2bPrice}</span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-[12px] font-semibold text-on-surface">GST % *</span>
              <input
                type="number"
                step="0.5"
                value={gstText}
                onChange={(e) => {
                  setGstText(e.target.value);
                  setFieldErrors((p) => ({ ...p, gst: '' }));
                }}
                className={`w-full rounded-[10px] border bg-surface px-3 py-2 font-body text-[14px] tabular-nums ${
                  fieldErrors.gst ? 'border-error' : 'border-outline-variant'
                }`}
              />
              {fieldErrors.gst && (
                <span className="font-label text-[11px] text-error">{fieldErrors.gst}</span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-[12px] font-semibold text-on-surface">
                Min Order Qty *
              </span>
              <input
                type="number"
                step="1"
                value={minOrderQtyText}
                onChange={(e) => {
                  setMinOrderQtyText(e.target.value);
                  setFieldErrors((p) => ({ ...p, minOrderQty: '' }));
                }}
                className={`w-full rounded-[10px] border bg-surface px-3 py-2 font-body text-[14px] tabular-nums ${
                  fieldErrors.minOrderQty ? 'border-error' : 'border-outline-variant'
                }`}
              />
              {fieldErrors.minOrderQty && (
                <span className="font-label text-[11px] text-error">{fieldErrors.minOrderQty}</span>
              )}
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-[12px] font-semibold text-on-surface">
                Stock Qty *
              </span>
              <input
                type="number"
                step="1"
                value={stockQtyText}
                onChange={(e) => {
                  setStockQtyText(e.target.value);
                  setFieldErrors((p) => ({ ...p, stockQty: '' }));
                }}
                className={`w-full rounded-[10px] border bg-surface px-3 py-2 font-body text-[14px] tabular-nums ${
                  fieldErrors.stockQty ? 'border-error' : 'border-outline-variant'
                }`}
              />
              {fieldErrors.stockQty && (
                <span className="font-label text-[11px] text-error">{fieldErrors.stockQty}</span>
              )}
            </label>

            <div className="flex flex-col justify-end pb-1">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 accent-primary rounded"
                />
                <span className="font-label text-[13px] font-semibold text-on-surface">
                  Active SKU
                </span>
              </label>
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-[12px] font-semibold text-on-surface">
              Image URL (optional)
            </span>
            <input
              type="text"
              value={imageUrl}
              onChange={(e) => {
                setImageUrl(e.target.value);
                setFieldErrors((p) => ({ ...p, imageUrl: '' }));
              }}
              placeholder="https://... or /src/assets/images/..."
              className={`w-full rounded-[10px] border bg-surface px-3.5 py-2 font-mono text-[13px] text-on-surface ${
                fieldErrors.imageUrl ? 'border-error' : 'border-outline-variant'
              }`}
            />
            {fieldErrors.imageUrl && (
              <span className="font-label text-[11px] text-error">{fieldErrors.imageUrl}</span>
            )}
          </label>

          {formError && (
            <p className="font-label text-[13px] font-semibold text-error">{formError}</p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-outline-variant">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-[12px] bg-surface-container text-on-surface font-label text-[14px] font-semibold hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isOnline || isMutatingDb}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-[12px] bg-primary text-on-primary font-label text-[14px] font-semibold hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                save
              </span>
              <span>
                {!isOnline
                  ? 'Offline — Saving Disabled'
                  : product
                  ? 'Save Changes'
                  : 'Save Product'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
