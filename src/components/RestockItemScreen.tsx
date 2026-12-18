import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { ProductImage } from './ProductImage';
import { BUSINESS_RULES, getStockClassification } from '../config/businessRules';
import { RestockRecord } from '../types';

function parseWholeQtyInRange(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (
    !Number.isSafeInteger(n) ||
    n < BUSINESS_RULES.restock.minQty ||
    n > BUSINESS_RULES.restock.maxQty
  ) {
    return null;
  }
  return n;
}

function parsePositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

function formatMoney(val: number): string {
  return val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function RestockItemScreen() {
  const {
    role,
    products,
    restocks,
    restockProductId,
    confirmRestock,
    requestConfirmation,
    navigate,
    isOnline,
    isMutatingDb,
    dbError,
  } = useApp();

  const [selectedId, setSelectedId] = useState(restockProductId);
  const [qtyText, setQtyText] = useState('50');
  const [unitCostText, setUnitCostText] = useState(() => {
    const initialProd = products.find((p) => p.product_id === restockProductId);
    return initialProd ? String(initialProd.cost_price) : '';
  });

  const [showAllErrors, setShowAllErrors] = useState(false);
  const [touched, setTouched] = useState<{ product?: boolean; qty?: boolean; unitCost?: boolean }>({});
  const [submittedRecord, setSubmittedRecord] = useState<RestockRecord | null>(null);

  useEffect(() => {
    if (restockProductId && !selectedId) {
      setSelectedId(restockProductId);
    }
  }, [restockProductId, selectedId]);

  const product = useMemo(
    () => products.find((p) => p.product_id === selectedId) ?? null,
    [products, selectedId]
  );

  useEffect(() => {
    if (product) {
      setUnitCostText(String(product.cost_price));
    }
  }, [product?.product_id]);

  const parsedQty = parseWholeQtyInRange(qtyText);
  const parsedCost = parsePositiveNumber(unitCostText);

  const validation = useMemo(() => {
    const productError = !product ? 'Please select a product to restock.' : null;
    const qtyError =
      parsedQty === null
        ? `Quantity must be a whole number from ${BUSINESS_RULES.restock.minQty} to ${BUSINESS_RULES.restock.maxQty.toLocaleString(
            'en-IN'
          )}.`
        : null;
    const unitCostError =
      parsedCost === null ? 'Unit cost must be greater than 0.' : null;

    return {
      productError,
      qtyError,
      unitCostError,
      isValid: !productError && !qtyError && !unitCostError,
    };
  }, [product, parsedQty, parsedCost]);

  if (role !== 'admin') {
    return (
      <AppShell mode="contextual" title="Restock Item">
        <div className="bg-error-container border border-error/40 text-on-error-container rounded-[16px] p-8 text-center flex flex-col items-center gap-2 max-w-lg mx-auto">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            block
          </span>
          <p className="font-title text-[16px] font-semibold">Access not allowed</p>
          <p className="font-body text-[14px]">
            Inventory restocking and cost price entries are restricted to Admin users.
          </p>
        </div>
      </AppShell>
    );
  }

  if (products.length === 0) {
    return (
      <AppShell mode="contextual" title="Restock Item">
        <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-3">
          <p className="font-title text-[16px] font-semibold text-on-surface">
            No products loaded yet
          </p>
          <button
            type="button"
            onClick={() => navigate('database-setup')}
            className="px-4 py-2.5 rounded-[10px] bg-primary text-on-primary font-label text-[13px] font-semibold"
          >
            Set Up Database
          </button>
        </div>
      </AppShell>
    );
  }

  const previewQty = parsedQty ?? 0;
  const previewCost = parsedCost ?? 0;
  const totalPoCost = Math.round(previewQty * previewCost * 100) / 100;

  const stockClass = product ? getStockClassification(product.stock_qty) : null;
  const maxRef = product ? Math.max(100, product.stock_qty + previewQty) : 100;
  const stockPct = product
    ? Math.min(100, Math.round((Math.max(0, product.stock_qty) / maxRef) * 100))
    : 0;

  const handleProductChange = (nextId: string) => {
    setSelectedId(nextId);
    setTouched((prev) => ({ ...prev, product: true }));
    setSubmittedRecord(null);
    const nextProd = products.find((p) => p.product_id === nextId);
    if (nextProd) {
      setUnitCostText(String(nextProd.cost_price));
    } else {
      setUnitCostText('');
    }
  };

  const handleConfirm = () => {
    if (role !== 'admin' || !isOnline || isMutatingDb) return;
    setShowAllErrors(true);

    if (!validation.isValid || !product || parsedQty === null || parsedCost === null) {
      return;
    }

    requestConfirmation({
      title: `Restock ${product.name}?`,
      summary: `This will log a restock entry in Restocks and increase ${product.name} stock_qty by ${parsedQty} units. Product cost_price will stay unchanged.`,
      details: [
        `Product: ${product.product_id} (${product.name})`,
        `Quantity Added: +${parsedQty} units (Stock: ${product.stock_qty} → ${product.stock_qty + parsedQty})`,
        `Restock Unit Cost: ₹${formatMoney(parsedCost)} · Total: ₹${formatMoney(totalPoCost)}`,
        `Catalog Cost Price: Remains unchanged at ₹${formatMoney(product.cost_price)}`,
      ],
      confirmLabel: 'Confirm & Save Restock',
      onConfirm: async () => {
        const rec = await confirmRestock({
          productId: product.product_id,
          qty: parsedQty,
          unitCost: parsedCost,
        });
        if (rec) {
          setSubmittedRecord(rec);
          setShowAllErrors(false);
          setTouched({});
        }
      },
    });
  };

  const showProductErr = Boolean((showAllErrors || touched.product) && validation.productError);
  const showQtyErr = Boolean((showAllErrors || touched.qty || qtyText.trim() !== '') && validation.qtyError);
  const showCostErr = Boolean(
    (showAllErrors || touched.unitCost || unitCostText.trim() !== '') && validation.unitCostError
  );

  const stickyFooter = (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 max-w-2xl mx-auto">
      <div className="flex sm:flex-col items-baseline sm:items-start justify-between">
        <span className="font-label text-[12px] text-on-surface-variant">Total Restock Cost</span>
        <span className="font-headline text-[18px] sm:text-[20px] font-semibold text-on-surface tabular-nums">
          ₹{formatMoney(totalPoCost)}
        </span>
      </div>
      <button
        type="button"
        disabled={!isOnline || isMutatingDb}
        onClick={handleConfirm}
        className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3.5 rounded-[12px] font-label text-[15px] font-semibold transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isMutatingDb && (
          <span
            className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
            aria-hidden="true"
          />
        )}
        <span>
          {!isOnline
            ? 'Offline — Saving Disabled'
            : isMutatingDb
            ? 'Saving Restock...'
            : 'Confirm Restock'}
        </span>
      </button>
    </div>
  );

  return (
    <AppShell
      mode="contextual"
      title="Restock Item"
      subtitle="Warehouse Replenishment"
      stickyFooter={stickyFooter}
    >
      <div className="flex flex-col gap-6 max-w-2xl">
        {/* Product Dropdown */}
        <section className="flex flex-col gap-2">
          <label
            htmlFor="restock-product-select"
            className="font-title text-[16px] font-semibold text-on-surface"
          >
            Product to Restock
          </label>
          <select
            id="restock-product-select"
            value={selectedId}
            onChange={(e) => handleProductChange(e.target.value)}
            onBlur={() => setTouched((prev) => ({ ...prev, product: true }))}
            aria-invalid={showProductErr}
            className={`w-full rounded-[12px] border bg-surface px-4 py-3 font-body text-[15px] text-on-surface focus:outline-none focus:ring-1 ${
              showProductErr
                ? 'border-error focus:border-error focus:ring-error'
                : 'border-outline-variant focus:border-primary focus:ring-primary'
            }`}
          >
            <option value="">-- Select a product --</option>
            {products.map((p) => (
              <option key={p.product_id} value={p.product_id}>
                {p.name} ({p.product_id}) — Stock: {p.stock_qty} · Cost: ₹{formatMoney(p.cost_price)}
              </option>
            ))}
          </select>
          {showProductErr && (
            <p className="font-label text-[13px] font-medium text-error" role="alert">
              {validation.productError}
            </p>
          )}

          {product && stockClass && (
            <article className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex flex-col gap-3 mt-1">
              <div className="flex items-center gap-3">
                <ProductImage product={product} className="w-16 h-16 rounded-[12px] shrink-0" />
                <div className="flex-1 flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-title text-[16px] font-semibold text-on-surface truncate">
                      {product.name}
                    </h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-label text-[11px] font-bold tracking-wide shrink-0 ${stockClass.badgeClass}`}
                    >
                      {stockClass.label}
                    </span>
                  </div>
                  <p className="font-mono text-[13px] text-on-surface-variant">
                    {product.product_id} · {product.sku_barcode} · {product.region}
                  </p>
                  <p className="font-label text-[12px] text-on-surface-variant">
                    Catalog Cost Price: ₹{formatMoney(product.cost_price)} (unchanged on restock)
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 pt-2 border-t border-outline-variant">
                <div className="flex items-center justify-between">
                  <span className="font-label text-[12px] text-on-surface-variant">Current Stock</span>
                  <span className={`font-label text-[12px] tabular-nums ${stockClass.textClass}`}>
                    {product.stock_qty} units available
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-surface-container overflow-hidden">
                  <div
                    className={`h-full rounded-full ${stockClass.barClass}`}
                    style={{ width: `${stockPct}%` }}
                  />
                </div>
              </div>
            </article>
          )}
        </section>

        {/* Quantity & Unit Cost */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="restock-qty-input"
              className="font-label text-[13px] font-semibold text-on-surface"
            >
              Quantity to Add (1 – 10,000)
            </label>
            <input
              id="restock-qty-input"
              type="number"
              step="1"
              min={1}
              max={10000}
              value={qtyText}
              onChange={(e) => {
                setQtyText(e.target.value);
                setTouched((prev) => ({ ...prev, qty: true }));
                setSubmittedRecord(null);
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, qty: true }))}
              aria-invalid={showQtyErr}
              className={`w-full rounded-[12px] border bg-surface px-4 py-3 font-body text-[16px] text-on-surface tabular-nums focus:outline-none focus:ring-1 ${
                showQtyErr
                  ? 'border-error focus:border-error focus:ring-error'
                  : 'border-outline-variant focus:border-primary focus:ring-primary'
              }`}
            />
            {showQtyErr && (
              <p className="font-label text-[12px] font-medium text-error" role="alert">
                {validation.qtyError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="restock-unit-cost-input"
              className="font-label text-[13px] font-semibold text-on-surface"
            >
              Unit Cost (₹)
            </label>
            <input
              id="restock-unit-cost-input"
              type="number"
              step="0.01"
              min="0.01"
              value={unitCostText}
              onChange={(e) => {
                setUnitCostText(e.target.value);
                setTouched((prev) => ({ ...prev, unitCost: true }));
                setSubmittedRecord(null);
              }}
              onBlur={() => setTouched((prev) => ({ ...prev, unitCost: true }))}
              aria-invalid={showCostErr}
              className={`w-full rounded-[12px] border bg-surface px-4 py-3 font-body text-[16px] text-on-surface tabular-nums focus:outline-none focus:ring-1 ${
                showCostErr
                  ? 'border-error focus:border-error focus:ring-error'
                  : 'border-outline-variant focus:border-primary focus:ring-primary'
              }`}
            />
            {showCostErr && (
              <p className="font-label text-[12px] font-medium text-error" role="alert">
                {validation.unitCostError}
              </p>
            )}
          </div>
        </section>

        {/* Purchase Order Summary */}
        <section className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-body text-[14px] text-on-surface-variant">
              New Stock After Restock
            </span>
            <span className="font-label text-[13px] font-semibold text-primary tabular-nums">
              {product ? `${product.stock_qty + previewQty} units` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-outline-variant">
            <span className="font-title text-[16px] font-semibold text-on-surface">
              Estimated Restock Value
            </span>
            <span className="font-headline text-[20px] font-semibold text-on-surface tabular-nums">
              ₹{formatMoney(totalPoCost)}
            </span>
          </div>
        </section>

        {showAllErrors && !validation.isValid && !dbError && (
          <div
            className="bg-error-container text-on-error-container border border-error rounded-[14px] p-3.5 flex items-start gap-2.5"
            role="alert"
          >
            <span className="material-symbols-outlined text-[20px] text-error shrink-0 mt-0.5" aria-hidden="true">
              error
            </span>
            <span className="font-label text-[13px] font-medium">
              Please fix the highlighted red field(s) before confirming this restock.
            </span>
          </div>
        )}

        {submittedRecord && (
          <div className="bg-primary-container text-on-primary-container rounded-[16px] p-4 flex items-center gap-3">
            <span className="material-symbols-outlined text-[22px] text-primary" aria-hidden="true">
              check_circle
            </span>
            <span className="font-label text-[13px] font-semibold">
              Restock {submittedRecord.restock_id} saved to Restocks tab · Product stock_qty increased
              {product ? ` to ${product.stock_qty} units` : ''} (cost_price unchanged).
            </span>
          </div>
        )}

        {/* Recent Restock Log */}
        {restocks.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <h3 className="font-title text-[16px] font-semibold text-on-surface">
              Recent Restocks ({restocks.length})
            </h3>
            <div className="bg-surface border border-outline-variant rounded-[16px] divide-y divide-outline-variant">
              {restocks.slice(0, 5).map((r) => {
                const pName =
                  products.find((p) => p.product_id === r.product_id)?.name ?? r.product_id;
                return (
                  <div
                    key={r.restock_id}
                    className="px-4 py-3 flex items-center justify-between gap-2"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="font-label text-[13px] font-semibold text-on-surface truncate">
                        {pName}
                      </span>
                      <span className="font-mono text-[12px] text-on-surface-variant">
                        {r.restock_id} · {r.date} · {r.done_by}
                      </span>
                    </div>
                    <span className="font-mono text-[13px] font-semibold text-primary shrink-0">
                      +{r.qty} @ ₹{formatMoney(r.unit_cost)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
