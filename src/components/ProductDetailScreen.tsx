import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { ProductImage } from './ProductImage';
import {
  BUSINESS_RULES,
  calculateMarginPercent,
  getStockClassification,
} from '../config/businessRules';
import { ProductFormModal } from './ProductFormModal';

export function ProductDetailScreen() {
  const {
    products,
    selectedProductId,
    role,
    addToDraftCart,
    navigate,
    spreadsheetId,
    isLoadingDb,
    refreshDatabase,
  } = useApp();

  const product =
    products.find((p) => p.product_id === selectedProductId) ?? products[0];

  const [qty, setQty] = useState(product?.min_order_qty ?? 1);
  const [addedMsg, setAddedMsg] = useState<string | null>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);

  useEffect(() => {
    if (product) {
      setQty(product.min_order_qty);
      setAddedMsg(null);
    }
  }, [product?.product_id, product?.min_order_qty]);

  if (isLoadingDb && !product) {
    return (
      <AppShell mode="contextual" title="Product Detail">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 h-72 rounded-[20px] bg-surface-container-low border border-outline-variant animate-pulse" />
          <div className="lg:col-span-7 h-72 rounded-[20px] bg-surface-container-low border border-outline-variant animate-pulse" />
        </div>
      </AppShell>
    );
  }

  if (!product) {
    return (
      <AppShell mode="contextual" title="Product Detail">
        <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-on-surface-variant" aria-hidden="true">
            inventory_2
          </span>
          <p className="font-title text-[16px] font-semibold text-on-surface">
            Product not found in Google Sheet
          </p>
          <p className="font-body text-[14px] text-on-surface-variant">
            Refresh from the sheet or connect your database to browse live SKUs.
          </p>
          <div className="flex items-center gap-2">
            {spreadsheetId && (
              <button
                type="button"
                onClick={() => void refreshDatabase()}
                className="px-4 py-2 rounded-[10px] bg-surface border border-outline-variant text-on-surface font-label text-[13px] font-semibold"
              >
                Refresh Sheet
              </button>
            )}
            {role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('database-setup')}
                className="px-4 py-2 rounded-[10px] bg-primary text-on-primary font-label text-[13px] font-semibold"
              >
                Sheet Setup
              </button>
            )}
          </div>
        </div>
      </AppShell>
    );
  }

  const stockClass = getStockClassification(product.stock_qty);
  const maxRef = Math.max(100, product.stock_qty);
  const stockPct = Math.min(100, Math.round((Math.max(0, product.stock_qty) / maxRef) * 100));
  const grossMarginPct =
    role === 'admin'
      ? calculateMarginPercent(product.b2b_price - product.cost_price, product.b2b_price).toFixed(1)
      : '0.0';

  const handleAddToOrder = () => {
    if (!product.is_active || product.stock_qty <= BUSINESS_RULES.stock.outOfStockMax) {
      setAddedMsg('This SKU is out of stock or inactive and cannot be ordered.');
      return;
    }
    const safeQty = Math.min(Math.max(product.min_order_qty, qty), product.stock_qty);
    addToDraftCart(product.product_id, safeQty);
    setAddedMsg(
      `Added ${safeQty} units (₹${(safeQty * product.b2b_price).toLocaleString('en-IN')}) to draft order.`
    );
  };

  const stickyFooter = (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-1.5 bg-surface-container-low border border-outline-variant rounded-[12px] p-1">
        <button
          type="button"
          onClick={() => setQty((q) => Math.max(product.min_order_qty, q - 1))}
          aria-label="Decrease quantity"
          className="w-9 h-9 rounded-[8px] bg-surface text-on-surface flex items-center justify-center hover:bg-surface-container"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            remove
          </span>
        </button>
        <span className="w-9 text-center font-title text-[16px] font-semibold text-on-surface tabular-nums">
          {qty}
        </span>
        <button
          type="button"
          disabled={qty >= product.stock_qty}
          onClick={() => setQty((q) => Math.min(Math.max(product.min_order_qty, product.stock_qty), q + 1))}
          aria-label="Increase quantity"
          className="w-9 h-9 rounded-[8px] bg-primary-container text-on-primary-container flex items-center justify-center hover:bg-primary hover:text-on-primary transition-colors disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
        </button>
      </div>

      <button
        type="button"
        disabled={!product.is_active || product.stock_qty <= BUSINESS_RULES.stock.outOfStockMax}
        onClick={handleAddToOrder}
        className="flex-1 inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-4 py-3 rounded-[12px] font-label text-[15px] font-semibold transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
      >
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          add_shopping_cart
        </span>
        <span>
          {!product.is_active
            ? 'INACTIVE SKU'
            : product.stock_qty <= BUSINESS_RULES.stock.outOfStockMax
            ? 'OUT OF STOCK'
            : 'Add to Order'}
        </span>
      </button>
    </div>
  );

  return (
    <AppShell
      mode="contextual"
      title="Product Detail"
      subtitle={`${product.product_id} · ${product.sku_barcode}`}
      subtitleMono
      stickyFooter={stickyFooter}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Visual & Warehouse Bar */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <section className="relative bg-surface-container-low border border-outline-variant rounded-[20px] overflow-hidden">
            <ProductImage product={product} className="w-full h-64 md:h-80 rounded-[20px] border-0" />
            <span
              className={`absolute top-3 left-3 px-3 py-1 rounded-full font-label text-[12px] font-bold tracking-wide ${stockClass.solidBadgeClass}`}
            >
              {stockClass.label}
            </span>
          </section>

          <section className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-title text-[16px] font-semibold text-on-surface">
                Warehouse Stock
              </span>
              <span className={`font-label text-[13px] tabular-nums ${stockClass.textClass}`}>
                {product.stock_qty} units available
              </span>
            </div>
            <div
              className="w-full h-3 rounded-full bg-surface-container overflow-hidden"
              role="progressbar"
              aria-valuenow={stockPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Warehouse stock level"
            >
              <div
                className={`h-full rounded-full ${stockClass.barClass}`}
                style={{ width: `${stockPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="font-label text-[12px] text-on-surface-variant">
                {product.region} Zone Warehouse
              </span>
              <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                Critical &lt; {BUSINESS_RULES.stock.criticalBelow} · Low &lt; {BUSINESS_RULES.stock.lowBelow}
              </span>
            </div>
          </section>
        </div>

        {/* Right Column: Info, Specs, Admin Controls */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="font-headline text-[24px] leading-[30px] font-bold text-on-surface text-balance">
                {product.name}
              </h2>
              <p className="font-body text-[14px] leading-[20px] text-on-surface-variant text-pretty">
                {product.description}
              </p>
            </div>

            <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-3.5 sm:p-4 grid grid-cols-3 gap-2.5 sm:gap-3 items-center">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-label text-[11px] sm:text-[12px] text-on-surface-variant">B2B Price</span>
                <span className="font-headline text-[17px] sm:text-[20px] font-semibold text-primary tabular-nums truncate">
                  ₹{product.b2b_price.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 border-l border-outline-variant pl-3">
                <span className="font-label text-[12px] text-on-surface-variant">GST Rate</span>
                <span className="font-title text-[16px] font-semibold text-on-surface tabular-nums">
                  {product.gst_percent}% GST
                </span>
              </div>
              <div className="flex flex-col gap-0.5 border-l border-outline-variant pl-3">
                <span className="font-label text-[12px] text-on-surface-variant">Min. Order</span>
                <span className="font-title text-[16px] font-semibold text-on-surface tabular-nums">
                  {product.min_order_qty} units
                </span>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-2.5">
            <h3 className="font-title text-[18px] font-semibold text-on-surface">
              Specifications
            </h3>
            <div className="bg-surface border border-outline-variant rounded-[16px] divide-y divide-outline-variant">
              <div className="flex items-center justify-between px-4 py-3">
                <span className="font-body text-[14px] text-on-surface-variant">Category</span>
                <span className="font-label text-[13px] font-semibold text-on-surface">
                  {product.category}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 gap-4">
                <span className="font-body text-[14px] text-on-surface-variant">Attributes</span>
                <span className="font-label text-[13px] font-semibold text-on-surface text-right">
                  {product.attributes || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="font-body text-[14px] text-on-surface-variant">SKU Barcode</span>
                <span className="font-mono text-[13px] font-medium text-on-surface">
                  {product.sku_barcode}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3">
                <span className="font-body text-[14px] text-on-surface-variant">Region</span>
                <span className="font-label text-[13px] font-semibold text-on-surface">
                  {product.region}
                </span>
              </div>
            </div>
          </section>

          {/* Admin Controls */}
          {role === 'admin' && (
            <section
              aria-label="Admin Pricing and Restock"
              className="bg-accent-container border border-accent rounded-[16px] p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="material-symbols-outlined text-[20px] text-on-accent-container"
                    aria-hidden="true"
                  >
                    admin_panel_settings
                  </span>
                  <h3 className="font-title text-[16px] font-semibold text-on-accent-container">
                    Admin Controls
                  </h3>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-accent text-on-accent font-label text-[12px] font-medium">
                  Admin Only
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 bg-surface rounded-[12px] p-3 border border-outline-variant">
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-[12px] text-on-surface-variant">Cost Price</span>
                  <span className="font-headline text-[20px] font-semibold text-on-surface tabular-nums">
                    ₹{product.cost_price.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 border-l border-outline-variant pl-3">
                  <span className="font-label text-[12px] text-on-surface-variant">Gross Margin</span>
                  <span className="font-headline text-[20px] font-semibold text-primary tabular-nums">
                    {grossMarginPct}%
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-2 bg-surface text-on-surface border border-outline-variant rounded-[12px] px-4 py-3 font-label text-[14px] font-semibold hover:bg-surface-container-low transition-colors"
                >
                  <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                    edit
                  </span>
                  <span>Edit Product</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('restock', { restockProductId: product.product_id })}
                  className="w-full inline-flex items-center justify-center gap-2 bg-surface text-primary border border-primary rounded-[12px] px-4 py-3 font-label text-[14px] font-semibold hover:bg-primary-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                    add_box
                  </span>
                  <span>Restock</span>
                </button>
              </div>
            </section>
          )}

          {addedMsg && (
            <div className="bg-primary-container text-on-primary-container rounded-[16px] p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="material-symbols-outlined text-[22px] text-primary" aria-hidden="true">
                  shopping_bag
                </span>
                <span className="font-label text-[13px] font-semibold">{addedMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => navigate('new-order')}
                className="font-label text-[13px] font-semibold text-primary underline shrink-0"
              >
                Review Order
              </button>
            </div>
          )}
        </div>
      </div>
      {role === 'admin' && (
        <ProductFormModal
          open={editModalOpen}
          product={product}
          onClose={() => setEditModalOpen(false)}
        />
      )}
    </AppShell>
  );
}
