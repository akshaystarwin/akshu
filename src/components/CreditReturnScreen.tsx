import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { ReturnReason, ReturnRequest } from '../types';
import {
  calculateReturnCreditAmount,
  getCommittedReturnQty,
  isRestockableReturnReason,
  RETURN_REASONS,
} from '../config/businessRules';
import { sanitizeExternalHttpUrl } from '../lib/urlSafety';

function parseReturnQty(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 10000) return null;
  return n;
}

function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return sanitizeExternalHttpUrl(trimmed) !== null;
}

export function CreditReturnScreen() {
  const {
    role,
    clients,
    orders,
    orderItems,
    products,
    returns,
    submitReturnRequest,
    requestConfirmation,
    navigate,
    isOnline,
    isMutatingDb,
    dbError,
  } = useApp();

  const [selectedClientId, setSelectedClientId] = useState(clients[0]?.client_id ?? '');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [reason, setReason] = useState<ReturnReason>('Damaged');
  const [proofUrl, setProofUrl] = useState('');
  const [submitted, setSubmitted] = useState<ReturnRequest | null>(null);
  const [showAllErrors, setShowAllErrors] = useState(false);
  const [touched, setTouched] = useState<{ qty?: boolean; proof?: boolean }>({});

  useEffect(() => {
    if (!selectedClientId && clients[0]) {
      setSelectedClientId(clients[0].client_id);
    }
  }, [clients, selectedClientId]);

  const selectedClient =
    clients.find((c) => c.client_id === selectedClientId) ?? null;

  const clientOrders = useMemo(
    () => orders.filter((o) => o.client_id === selectedClientId),
    [orders, selectedClientId]
  );

  // Auto-select the client's most recent order when switching clients or when current order doesn't belong to client
  useEffect(() => {
    if (selectedOrderId && clientOrders.some((o) => o.order_id === selectedOrderId)) {
      return;
    }
    if (clientOrders.length > 0) {
      setSelectedOrderId(clientOrders[clientOrders.length - 1].order_id);
    } else {
      setSelectedOrderId('');
    }
  }, [clientOrders, selectedOrderId]);

  // Products belonging to the selected order (with aggregated qty and weighted unit_price)
  const orderProductOptions = useMemo(() => {
    if (!selectedOrderId) return [];
    const byProd = new Map<string, { qty: number; value: number }>();
    orderItems
      .filter((li) => li.order_id === selectedOrderId)
      .forEach((li) => {
        const prev = byProd.get(li.product_id) ?? { qty: 0, value: 0 };
        prev.qty += li.qty;
        prev.value += li.qty * li.unit_price;
        byProd.set(li.product_id, prev);
      });

    return Array.from(byProd.entries()).map(([productId, agg]) => {
      const product = products.find((p) => p.product_id === productId);
      const unitPrice = agg.qty > 0 ? agg.value / agg.qty : product?.b2b_price ?? 0;
      const alreadyCommitted = getCommittedReturnQty(returns, selectedOrderId, productId);
      const remainingQty = Math.max(0, agg.qty - alreadyCommitted);
      return {
        product_id: productId,
        name: product?.name ?? productId,
        sku_barcode: product?.sku_barcode ?? productId,
        unitPrice,
        gstPercent: product?.gst_percent ?? 0,
        orderedQty: agg.qty,
        alreadyCommitted,
        remainingQty,
      };
    });
  }, [selectedOrderId, orderItems, products, returns]);

  // Keep selectedProductId valid inside the selected order's products
  useEffect(() => {
    if (orderProductOptions.length > 0) {
      if (!orderProductOptions.some((op) => op.product_id === selectedProductId)) {
        const firstAvailable =
          orderProductOptions.find((op) => op.remainingQty > 0) ?? orderProductOptions[0];
        setSelectedProductId(firstAvailable.product_id);
      }
    } else if (!selectedOrderId && !selectedProductId && products[0]) {
      setSelectedProductId(products[0].product_id);
    }
  }, [orderProductOptions, selectedOrderId, selectedProductId, products]);

  const selectedOrderOption =
    orderProductOptions.find((op) => op.product_id === selectedProductId) ?? null;
  const selectedProduct =
    products.find((p) => p.product_id === selectedProductId) ?? null;

  const effectiveUnitPrice = selectedOrderOption
    ? selectedOrderOption.unitPrice
    : selectedProduct?.b2b_price ?? 0;
  const effectiveGstPercent = selectedOrderOption
    ? selectedOrderOption.gstPercent
    : selectedProduct?.gst_percent ?? 0;

  const parsedQty = parseReturnQty(qtyText);

  const orderedQtyForLinked = selectedOrderOption?.orderedQty ?? null;
  const alreadyCommittedQty = selectedOrderOption?.alreadyCommitted ?? 0;
  const remainingReturnableQty = selectedOrderOption?.remainingQty ?? null;

  const validation = useMemo(() => {
    const clientError = !selectedClient ? 'Please select a business client.' : null;
    const orderError = !selectedOrderId
      ? clientOrders.length === 0
        ? 'This client has no eligible orders yet. Place an order first before submitting a return.'
        : 'Please select an order belonging to this client.'
      : !clientOrders.some((o) => o.order_id === selectedOrderId)
      ? 'Selected order belongs to a different client.'
      : null;

    const productError = !selectedProduct
      ? 'Please select a product from the selected order.'
      : selectedOrderId && orderProductOptions.length > 0 && !selectedOrderOption
      ? 'Selected product is not part of this order.'
      : null;

    let qtyError: string | null = null;
    if (remainingReturnableQty !== null && remainingReturnableQty <= 0) {
      qtyError = `All ${orderedQtyForLinked} units of this product on ${selectedOrderId} are already returned or pending approval.`;
    } else if (parsedQty === null) {
      qtyError = 'Return quantity must be a whole number from 1 to 10,000.';
    } else if (remainingReturnableQty !== null && parsedQty > remainingReturnableQty) {
      qtyError = `Return quantity (${parsedQty}) exceeds remaining returnable qty (${remainingReturnableQty} of ${orderedQtyForLinked} bought, ${alreadyCommittedQty} already returned/pending).`;
    }

    const proofError = !isValidHttpUrl(proofUrl)
      ? 'Proof URL must start with https:// or http://.'
      : null;

    return {
      clientError,
      orderError,
      productError,
      qtyError,
      proofError,
      isValid: !clientError && !orderError && !productError && !qtyError && !proofError,
    };
  }, [
    selectedClient,
    selectedOrderId,
    clientOrders,
    selectedProduct,
    orderProductOptions.length,
    selectedOrderOption,
    remainingReturnableQty,
    orderedQtyForLinked,
    alreadyCommittedQty,
    parsedQty,
    proofUrl,
  ]);

  const estimatedBase = (parsedQty ?? 0) * effectiveUnitPrice;
  const estimatedCredit = calculateReturnCreditAmount(
    parsedQty ?? 0,
    effectiveUnitPrice,
    effectiveGstPercent
  );
  const estimatedGst = Math.round((estimatedCredit - estimatedBase) * 100) / 100;
  const willRestock = isRestockableReturnReason(reason);

  const recentReturns = useMemo(() => {
    return [...returns].reverse().slice(0, 6);
  }, [returns]);

  if (clients.length === 0 || products.length === 0) {
    return (
      <AppShell mode="contextual" title="Credit Return">
        <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-3">
          <p className="font-title text-[16px] font-semibold text-on-surface">
            Database Setup Required
          </p>
          <p className="font-body text-[14px] text-on-surface-variant">
            {role === 'admin'
              ? 'Initialize your Google Sheet database first to log credit returns.'
              : 'Ask your Admin to load or initialize the Google Sheet database first.'}
          </p>
          {role === 'admin' && (
            <button
              type="button"
              onClick={() => navigate('database-setup')}
              className="px-4 py-2.5 rounded-[10px] bg-primary text-on-primary font-label text-[13px] font-semibold"
            >
              Set Up Database
            </button>
          )}
        </div>
      </AppShell>
    );
  }

  const handleSubmit = () => {
    if (!isOnline || isMutatingDb) return;
    setShowAllErrors(true);
    if (!validation.isValid || !selectedClient || !selectedProduct || !selectedOrderId || parsedQty === null) {
      return;
    }

    requestConfirmation({
      title: 'Submit Credit Return & Notify Admins?',
      summary: `This will append a Pending return request for ${selectedClient.business_name} to the Returns tab and email all active Admins via Gmail.`,
      details: [
        `Order: ${selectedOrderId}`,
        `Product: ${selectedProduct.name} x ${parsedQty}`,
        `Reason: ${reason} (${willRestock ? 'Restocks on approval' : 'No restock on approval'})`,
        `Credit (incl. ${effectiveGstPercent}% GST): ₹${estimatedCredit.toLocaleString('en-IN')}`,
      ],
      confirmLabel: 'Submit Return',
      onConfirm: async () => {
        const res = await submitReturnRequest({
          orderId: selectedOrderId,
          clientId: selectedClient.client_id,
          productId: selectedProduct.product_id,
          qty: parsedQty,
          reason,
          proofUrl: proofUrl.trim(),
        });
        if (res) {
          setSubmitted(res);
          setShowAllErrors(false);
          setTouched({});
          setQtyText('1');
          setProofUrl('');
        }
      },
    });
  };

  const showQtyErr = Boolean(
    (showAllErrors || touched.qty || qtyText.trim() !== '') && validation.qtyError
  );
  const showProofErr = Boolean(
    (showAllErrors || touched.proof || proofUrl.trim() !== '') && validation.proofError
  );

  const stickyFooter = (
    <div className="max-w-xl mx-auto">
      <button
        type="button"
        disabled={!isOnline || isMutatingDb}
        onClick={handleSubmit}
        className="w-full inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3.5 rounded-[12px] font-label text-[15px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
      >
        <span>
          {!isOnline
            ? 'Offline — Saving Disabled'
            : isMutatingDb
            ? 'Submitting Return...'
            : 'Submit Return Request'}
        </span>
      </button>
    </div>
  );

  return (
    <AppShell
      mode="contextual"
      title="Credit Return"
      subtitle="Customer Service Credit Return"
      stickyFooter={stickyFooter}
    >
      <div className="flex flex-col gap-4 max-w-2xl">
        {/* Client */}
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-[13px] font-semibold text-on-surface">
            Business Client
          </span>
          <select
            value={selectedClient?.client_id ?? ''}
            onChange={(e) => {
              setSelectedClientId(e.target.value);
              setSelectedOrderId('');
              setSelectedProductId('');
              setSubmitted(null);
            }}
            aria-invalid={Boolean(showAllErrors && validation.clientError)}
            className="w-full rounded-[12px] border border-outline-variant bg-surface px-4 py-3 font-body text-[16px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          >
            {clients.map((cli) => (
              <option key={cli.client_id} value={cli.client_id}>
                {cli.business_name} ({cli.client_id})
              </option>
            ))}
          </select>
          {showAllErrors && validation.clientError && (
            <p className="font-label text-[12px] font-medium text-error" role="alert">
              {validation.clientError}
            </p>
          )}
        </label>

        {/* Their Order */}
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-[13px] font-semibold text-on-surface">
            Client Order
          </span>
          <select
            value={selectedOrderId}
            onChange={(e) => {
              setSelectedOrderId(e.target.value);
              setSelectedProductId('');
              setSubmitted(null);
            }}
            disabled={clientOrders.length === 0}
            aria-invalid={Boolean(showAllErrors && validation.orderError)}
            className="w-full rounded-[12px] border border-outline-variant bg-surface px-4 py-3 font-body text-[16px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60"
          >
            {clientOrders.length === 0 ? (
              <option value="">No orders found for this client</option>
            ) : (
              clientOrders.map((ord) => (
                <option key={ord.order_id} value={ord.order_id}>
                  {ord.order_id} · ₹{ord.grand_total.toLocaleString('en-IN')} ({ord.date})
                </option>
              ))
            )}
          </select>
          {(showAllErrors || clientOrders.length === 0) && validation.orderError && (
            <p className="font-label text-[12px] font-medium text-error" role="alert">
              {validation.orderError}
            </p>
          )}
        </label>

        {/* Product from that order */}
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-[13px] font-semibold text-on-surface">
            Product from Selected Order
          </span>
          <select
            value={selectedProduct?.product_id ?? ''}
            onChange={(e) => {
              setSelectedProductId(e.target.value);
              setSubmitted(null);
            }}
            disabled={orderProductOptions.length === 0}
            aria-invalid={Boolean(showAllErrors && validation.productError)}
            className="w-full rounded-[12px] border border-outline-variant bg-surface px-4 py-3 font-body text-[16px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60"
          >
            {orderProductOptions.length === 0 ? (
              <option value="">Select an order with items first</option>
            ) : (
              orderProductOptions.map((op) => (
                <option key={op.product_id} value={op.product_id}>
                  {op.name} ({op.product_id}) — Bought: {op.orderedQty}, Returnable: {op.remainingQty} · ₹
                  {op.unitPrice.toLocaleString('en-IN')} (+{op.gstPercent}% GST)
                </option>
              ))
            )}
          </select>
          {showAllErrors && validation.productError && (
            <p className="font-label text-[12px] font-medium text-error" role="alert">
              {validation.productError}
            </p>
          )}
        </label>

        {/* Return Quantity */}
        <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-col">
              <span className="font-title text-[16px] font-semibold text-on-surface">
                Return Quantity
              </span>
              <span className="font-body text-[13px] text-on-surface-variant tabular-nums">
                {selectedOrderOption
                  ? `Bought ${orderedQtyForLinked} · Returned/Pending ${alreadyCommittedQty} · Max ${remainingReturnableQty}`
                  : 'Whole units being returned'}
              </span>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  const base = parsedQty ?? 1;
                  setQtyText(String(Math.max(1, base - 1)));
                  setTouched((p) => ({ ...p, qty: true }));
                }}
                aria-label="Decrease return quantity"
                className="w-9 h-9 rounded-[10px] bg-surface border border-outline-variant flex items-center justify-center hover:bg-surface-container"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  remove
                </span>
              </button>
              <input
                type="number"
                step="1"
                min={1}
                max={remainingReturnableQty !== null ? Math.max(1, remainingReturnableQty) : 10000}
                aria-label="Return quantity"
                aria-invalid={showQtyErr}
                value={qtyText}
                onChange={(e) => {
                  setQtyText(e.target.value);
                  setTouched((p) => ({ ...p, qty: true }));
                  setSubmitted(null);
                }}
                onBlur={() => setTouched((p) => ({ ...p, qty: true }))}
                className={`w-20 rounded-[10px] border bg-surface px-2.5 py-1.5 text-center font-title text-[16px] font-semibold text-on-surface tabular-nums focus:outline-none focus:ring-1 ${
                  showQtyErr
                    ? 'border-error focus:border-error focus:ring-error'
                    : 'border-outline-variant focus:border-primary focus:ring-primary'
                }`}
              />
              <button
                type="button"
                onClick={() => {
                  const base = parsedQty ?? 0;
                  const maxCap = remainingReturnableQty !== null ? Math.max(1, remainingReturnableQty) : 10000;
                  setQtyText(String(Math.min(maxCap, base + 1)));
                  setTouched((p) => ({ ...p, qty: true }));
                }}
                aria-label="Increase return quantity"
                className="w-9 h-9 rounded-[10px] bg-primary-container text-on-primary-container flex items-center justify-center hover:bg-primary hover:text-on-primary transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
              </button>
            </div>
          </div>
          {showQtyErr && (
            <p className="font-label text-[12px] font-medium text-error" role="alert">
              {validation.qtyError}
            </p>
          )}
        </div>

        {/* Reason Chips */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface">
              Return Reason
            </span>
            <span className="font-label text-[12px] text-on-surface-variant">
              {willRestock ? 'Adds stock back on approval' : 'Does not restock on approval'}
            </span>
          </div>
          <div
            className="grid grid-cols-2 gap-2"
            role="radiogroup"
            aria-label="Return reason"
          >
            {RETURN_REASONS.map((r) => {
              const restocks = isRestockableReturnReason(r);
              return (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={reason === r}
                  onClick={() => setReason(r)}
                  className={`px-3.5 py-2.5 rounded-[12px] font-label text-[13px] font-semibold text-left transition-colors flex flex-col gap-0.5 ${
                    reason === r
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-container text-on-surface-variant hover:bg-primary-container'
                  }`}
                >
                  <span>{r}</span>
                  <span
                    className={`font-label text-[11px] font-normal ${
                      reason === r ? 'text-on-primary/85' : 'text-on-surface-variant/80'
                    }`}
                  >
                    {restocks ? 'Restocks on approval' : 'No restock'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Proof URL */}
        <label className="flex flex-col gap-1.5">
          <span className="font-label text-[13px] font-semibold text-on-surface">
            Photo / Proof URL (Optional)
          </span>
          <input
            type="url"
            value={proofUrl}
            onChange={(e) => {
              setProofUrl(e.target.value);
              setTouched((p) => ({ ...p, proof: true }));
            }}
            onBlur={() => setTouched((p) => ({ ...p, proof: true }))}
            aria-invalid={showProofErr}
            placeholder="https://drive.google.com/..."
            className={`w-full rounded-[12px] border bg-surface px-4 py-3 font-body text-[14px] text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:ring-1 ${
              showProofErr
                ? 'border-error focus:border-error focus:ring-error'
                : 'border-outline-variant focus:border-primary focus:ring-primary'
            }`}
          />
          {showProofErr && (
            <p className="font-label text-[12px] font-medium text-error" role="alert">
              {validation.proofError}
            </p>
          )}
        </label>

        {/* Credit Summary (GST Inclusive) */}
        <section className="bg-accent-container border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-[12px] text-on-accent-container/80">
              Base ({parsedQty ?? 0} × ₹{effectiveUnitPrice.toLocaleString('en-IN')})
            </span>
            <span className="font-mono text-[13px] text-on-accent-container tabular-nums">
              ₹{estimatedBase.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-label text-[12px] text-on-accent-container/80">
              GST ({effectiveGstPercent}%)
            </span>
            <span className="font-mono text-[13px] text-on-accent-container tabular-nums">
              ₹{estimatedGst.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-on-accent-container/15">
            <span className="font-title text-[16px] font-semibold text-on-accent-container">
              Estimated Credit Note
            </span>
            <span className="font-headline text-[22px] font-bold text-on-accent-container tabular-nums">
              ₹{estimatedCredit.toLocaleString('en-IN')}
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
              Please fix the highlighted red field(s) before submitting this return request.
            </span>
          </div>
        )}

        {submitted && (
          <div className="bg-primary-container text-on-primary-container rounded-[16px] p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-[22px] text-primary" aria-hidden="true">
                check_circle
              </span>
              <div className="flex flex-col">
                <span className="font-label text-[13px] font-semibold">
                  Return {submitted.return_id} logged as Pending
                </span>
                <span className="font-body text-[12px]">
                  Credit: ₹{submitted.credit_amount.toLocaleString('en-IN')} · Reason: {submitted.reason}
                </span>
              </div>
            </div>
            {role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('returns-approval')}
                className="font-label text-[13px] font-semibold text-primary underline shrink-0"
              >
                Review Queue
              </button>
            )}
          </div>
        )}

        {/* Recent Return Requests */}
        {recentReturns.length > 0 && (
          <section className="flex flex-col gap-2.5 pt-2">
            <h2 className="font-label text-[13px] font-semibold text-on-surface-variant">
              Recent Return Requests
            </h2>
            <div className="flex flex-col gap-2">
              {recentReturns.map((ret) => {
                const statusClass =
                  ret.status === 'Approved'
                    ? 'bg-primary-container text-primary'
                    : ret.status === 'Rejected'
                    ? 'bg-error-container text-error'
                    : 'bg-accent-container text-warning';
                return (
                  <div
                    key={ret.return_id}
                    className="bg-surface border border-outline-variant rounded-[12px] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex flex-col min-w-0">
                      <span className="font-title text-[14px] font-semibold text-on-surface truncate">
                        {ret.return_id} · {ret.product_id} × {ret.qty} ({ret.reason})
                      </span>
                      <span className="font-mono text-[12px] text-on-surface-variant truncate">
                        Order {ret.order_id} · {ret.date}
                      </span>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="font-mono text-[13px] font-semibold text-on-surface tabular-nums">
                        ₹{ret.credit_amount.toLocaleString('en-IN')}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full font-label text-[11px] font-semibold ${statusClass}`}>
                        {ret.status}
                      </span>
                    </div>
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
