import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { EmailLogEntry, Order, Product } from '../types';
import {
  BUSINESS_RULES,
  calculateMarginPercent,
  isHighValueOrder,
} from '../config/businessRules';

interface OrderLineDraft {
  lineKey: string;
  productId: string;
  qtyText: string;
}

function parseWholePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return n;
}

function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatMoney(val: number): string {
  return val.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function NewOrderScreen() {
  const {
    role,
    products,
    clients,
    orders,
    draftCart,
    setDraftCartItems,
    placeBulkOrder,
    emailLogs,
    resendEmailLog,
    lastOrderEmailReport,
    clearLastOrderEmailReport,
    requestConfirmation,
    navigate,
    isMutatingDb,
    isOnline,
    dbError,
  } = useApp();

  const nextKeyRef = useRef(1);
  const makeLineKey = () => `line-${nextKeyRef.current++}`;

  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [dispatchDate, setDispatchDate] = useState('Next Morning');
  const [paymentTerms, setPaymentTerms] = useState('Net 15');
  const [poReference, setPoReference] = useState('PO-2026-001');
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);

  const [lines, setLines] = useState<OrderLineDraft[]>(() => {
    if (draftCart.length > 0) {
      return draftCart.map((item) => ({
        lineKey: `line-${nextKeyRef.current++}`,
        productId: item.product_id,
        qtyText: String(item.qty),
      }));
    }
    return [{ lineKey: `line-${nextKeyRef.current++}`, productId: '', qtyText: '1' }];
  });

  const [showAllErrors, setShowAllErrors] = useState(false);
  const [touchedClient, setTouchedClient] = useState(false);
  const [touchedLines, setTouchedLines] = useState<Record<string, { product?: boolean; qty?: boolean }>>({});
  const [resendFeedback, setResendFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Sync any items added from Catalogue into local lines when navigating back
  useEffect(() => {
    if (draftCart.length === 0) return;
    setLines((prev) => {
      const hasOnlyBlankLine =
        prev.length === 1 && !prev[0].productId && prev[0].qtyText === '1';
      if (hasOnlyBlankLine) {
        return draftCart.map((item) => ({
          lineKey: makeLineKey(),
          productId: item.product_id,
          qtyText: String(item.qty),
        }));
      }
      const next = [...prev];
      draftCart.forEach((ci) => {
        const existingIdx = next.findIndex((l) => l.productId === ci.product_id);
        if (existingIdx >= 0) {
          next[existingIdx] = { ...next[existingIdx], qtyText: String(ci.qty) };
        } else {
          next.push({ lineKey: makeLineKey(), productId: ci.product_id, qtyText: String(ci.qty) });
        }
      });
      return next;
    });
  }, [draftCart]);

  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active),
    [products]
  );

  const selectedClient = useMemo(
    () => clients.find((c) => c.client_id === selectedClientId) ?? null,
    [clients, selectedClientId]
  );

  const nextOrderPreview = `ORD-${1001 + orders.length}`;

  const parsedLines = useMemo(() => {
    return lines.map((line) => {
      const product = products.find((p) => p.product_id === line.productId) ?? null;
      const qty = parseWholePositiveInt(line.qtyText);
      const validQty = qty ?? 0;
      const lineTotal = product ? roundMoney(validQty * product.b2b_price) : 0;
      return {
        ...line,
        product,
        qty,
        lineTotal,
      };
    });
  }, [lines, products]);

  // Aggregate total requested qty per product_id to enforce live stock across duplicate lines
  const totalQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    parsedLines.forEach((l) => {
      if (l.productId && l.qty !== null) {
        map.set(l.productId, (map.get(l.productId) ?? 0) + l.qty);
      }
    });
    return map;
  }, [parsedLines]);

  const totals = useMemo(() => {
    const subtotal = roundMoney(parsedLines.reduce((sum, l) => sum + l.lineTotal, 0));
    const gst = roundMoney(
      parsedLines.reduce(
        (sum, l) =>
          l.product ? sum + l.lineTotal * (l.product.gst_percent / 100) : sum,
        0
      )
    );
    const grandTotal = roundMoney(subtotal + gst);
    const profit =
      role === 'admin'
        ? roundMoney(
            parsedLines.reduce(
              (sum, l) =>
                l.product && l.qty !== null
                  ? sum + (l.product.b2b_price - l.product.cost_price) * l.qty
                  : sum,
              0
            )
          )
        : 0;
    const marginPercent = role === 'admin' ? calculateMarginPercent(profit, subtotal) : 0;
    const highValue = isHighValueOrder(grandTotal);
    const totalUnits = parsedLines.reduce((sum, l) => sum + (l.qty ?? 0), 0);
    return { subtotal, gst, grandTotal, profit, marginPercent, highValue, totalUnits };
  }, [parsedLines, role]);

  // Field-level validation
  const validation = useMemo(() => {
    const clientError = !selectedClient ? 'Please select a wholesale client.' : null;

    const noLinesError =
      parsedLines.length === 0
        ? 'Add at least one product line before saving the order.'
        : null;

    const lineErrors: Record<string, { productError: string | null; qtyError: string | null }> = {};
    let hasAnyLineError = false;

    parsedLines.forEach((l) => {
      let productError: string | null = null;
      let qtyError: string | null = null;

      if (!l.product) {
        productError = 'Please select a product.';
      } else if (!l.product.is_active) {
        productError = 'This product is inactive and cannot be ordered.';
      }

      if (l.qty === null) {
        qtyError = 'Quantity must be a whole number above 0.';
      } else if (l.product) {
        if (l.qty < l.product.min_order_qty) {
          qtyError = `Quantity cannot be below minimum order qty (${l.product.min_order_qty}).`;
        } else {
          const combinedQty = totalQtyByProduct.get(l.product.product_id) ?? l.qty;
          if (combinedQty > l.product.stock_qty) {
            if (l.product.stock_qty <= 0) {
              qtyError = 'This product is out of stock (0 available).';
            } else if (combinedQty > l.qty) {
              qtyError = `Combined quantity (${combinedQty}) exceeds available stock (${l.product.stock_qty}).`;
            } else {
              qtyError = `Quantity exceeds available stock (${l.product.stock_qty} available).`;
            }
          }
        }
      }

      if (productError || qtyError) {
        hasAnyLineError = true;
      }

      lineErrors[l.lineKey] = { productError, qtyError };
    });

    let creditError: string | null = null;
    if (selectedClient && selectedClient.outstanding + totals.grandTotal > selectedClient.credit_limit) {
      const projected = roundMoney(selectedClient.outstanding + totals.grandTotal);
      creditError = `Credit limit exceeded: Outstanding (₹${formatMoney(
        selectedClient.outstanding
      )}) + Grand Total (₹${formatMoney(totals.grandTotal)}) = ₹${formatMoney(
        projected
      )} exceeds limit of ₹${formatMoney(selectedClient.credit_limit)}.`;
    }

    const isValid = !clientError && !noLinesError && !hasAnyLineError && !creditError;
    return { clientError, noLinesError, lineErrors, creditError, isValid };
  }, [selectedClient, parsedLines, totalQtyByProduct, totals.grandTotal]);

  const syncCartFromLines = (nextLines: OrderLineDraft[]) => {
    const validCartItems = nextLines
      .map((l) => {
        const qty = parseWholePositiveInt(l.qtyText);
        if (!l.productId || qty === null) return null;
        return { product_id: l.productId, qty };
      })
      .filter((x): x is { product_id: string; qty: number } => x !== null);
    setDraftCartItems(validCartItems);
  };

  const handleClientChange = (clientId: string) => {
    setSelectedClientId(clientId);
    setTouchedClient(true);
    setPlacedOrder(null);
    const cli = clients.find((c) => c.client_id === clientId);
    if (cli) {
      setPaymentTerms(cli.payment_terms || 'Net 15');
      setPoReference(`PO-${cli.client_id}-2026`);
    }
  };

  const handleAddProductLine = () => {
    setPlacedOrder(null);
    setLines((prev) => [
      ...prev,
      { lineKey: makeLineKey(), productId: '', qtyText: '1' },
    ]);
  };

  const handleLineProductChange = (lineKey: string, productId: string) => {
    setPlacedOrder(null);
    setTouchedLines((prev) => ({
      ...prev,
      [lineKey]: { ...prev[lineKey], product: true },
    }));
    const prod = products.find((p) => p.product_id === productId);
    setLines((prev) => {
      const next = prev.map((l) => {
        if (l.lineKey !== lineKey) return l;
        const currentQty = parseWholePositiveInt(l.qtyText);
        const defaultQty =
          prod && (currentQty === null || currentQty < prod.min_order_qty)
            ? String(Math.max(1, prod.min_order_qty))
            : l.qtyText;
        return { ...l, productId, qtyText: productId ? defaultQty : l.qtyText };
      });
      syncCartFromLines(next);
      return next;
    });
  };

  const handleLineQtyChange = (lineKey: string, qtyText: string) => {
    setPlacedOrder(null);
    setTouchedLines((prev) => ({
      ...prev,
      [lineKey]: { ...prev[lineKey], qty: true },
    }));
    setLines((prev) => {
      const next = prev.map((l) => (l.lineKey === lineKey ? { ...l, qtyText } : l));
      syncCartFromLines(next);
      return next;
    });
  };

  const handleLineStep = (lineKey: string, delta: number, product: Product | null) => {
    setPlacedOrder(null);
    setTouchedLines((prev) => ({
      ...prev,
      [lineKey]: { ...prev[lineKey], qty: true },
    }));
    setLines((prev) => {
      const next = prev.map((l) => {
        if (l.lineKey !== lineKey) return l;
        const parsed = parseWholePositiveInt(l.qtyText);
        const base = parsed ?? (product ? product.min_order_qty : 1);
        const minAllowed = product ? Math.max(1, product.min_order_qty) : 1;
        const nextQty = Math.max(minAllowed, base + delta);
        return { ...l, qtyText: String(nextQty) };
      });
      syncCartFromLines(next);
      return next;
    });
  };

  const handleRemoveLine = (lineKey: string) => {
    setPlacedOrder(null);
    setLines((prev) => {
      const next = prev.filter((l) => l.lineKey !== lineKey);
      syncCartFromLines(next);
      return next;
    });
  };

  const handlePlaceOrder = () => {
    if (!isOnline || isMutatingDb) return;
    setShowAllErrors(true);
    setResendFeedback(null);
    clearLastOrderEmailReport();

    if (!validation.isValid || !selectedClient) {
      return;
    }

    const orderItemsPayload = parsedLines.map((l) => ({
      product_id: l.productId,
      qty: l.qty!,
    }));

    const projectedOutstanding = roundMoney(selectedClient.outstanding + totals.grandTotal);
    const willPushBelow10 = Array.from(totalQtyByProduct.entries()).some(([pid, totalQty]) => {
      const p = products.find((item) => item.product_id === pid);
      return (
        p !== undefined &&
        p.stock_qty >= BUSINESS_RULES.stock.criticalBelow &&
        p.stock_qty - totalQty < BUSINESS_RULES.stock.criticalBelow
      );
    });

    const confirmDetails = [
      `Orders & Order_Items: ${orderItemsPayload.length} line(s), ${totals.totalUnits} total units`,
      `Subtotal: ₹${formatMoney(totals.subtotal)} · GST: ₹${formatMoney(totals.gst)} · Grand Total: ₹${formatMoney(totals.grandTotal)}`,
      ...(role === 'admin' ? [`Estimated Profit (excl. GST): ₹${formatMoney(totals.profit)}`] : []),
      `Client Outstanding: ₹${formatMoney(selectedClient.outstanding)} → ₹${formatMoney(projectedOutstanding)} (Limit: ₹${formatMoney(selectedClient.credit_limit)})`,
      `Gmail Receipt: Will be sent to ${selectedClient.email || '(missing client email)'}`,
      ...(totals.highValue ? ['High Value Alert: Will email all active Admins via Gmail'] : []),
      ...(willPushBelow10 ? ['Low Stock Alert: Will email active Admins for SKUs dropping below 10'] : []),
    ];

    requestConfirmation({
      title: 'Confirm Bulk Order in Google Sheet?',
      summary: `This will re-read live stock from Google Sheets, write order ${nextOrderPreview} for ${selectedClient.business_name}, reduce product stock, update client balance, and send Gmail notifications.`,
      details: confirmDetails,
      confirmLabel: 'Confirm & Save Order',
      onConfirm: async () => {
        const order = await placeBulkOrder({
          clientId: selectedClient.client_id,
          poReference,
          dispatchDate,
          paymentTerms,
          items: orderItemsPayload,
        });
        if (order) {
          setPlacedOrder(order);
          setShowAllErrors(false);
          setTouchedClient(false);
          setTouchedLines({});
          setLines([{ lineKey: makeLineKey(), productId: '', qtyText: '1' }]);
        }
      },
    });
  };

  const handleResendFailedEmail = (log: EmailLogEntry) => {
    if (!isOnline || isMutatingDb) return;
    setResendFeedback(null);
    requestConfirmation({
      title: `Resend ${log.type}?`,
      summary: `This will send the "${log.type}" email for ${log.order_id} to ${log.recipient} via Gmail.`,
      confirmLabel: 'Resend Email',
      onConfirm: async () => {
        const res = await resendEmailLog(log);
        setResendFeedback({
          ok: res.ok,
          msg: res.ok
            ? `${log.type} sent to ${log.recipient}.`
            : res.error || `Unable to resend ${log.type}.`,
        });
      },
    });
  };

  if (clients.length === 0 || products.length === 0) {
    return (
      <AppShell mode="contextual" title="New Order">
        <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[32px] text-primary" aria-hidden="true">
            database
          </span>
          <p className="font-title text-[16px] font-semibold text-on-surface">
            Database Setup Required
          </p>
          <p className="font-body text-[14px] text-on-surface-variant max-w-md">
            Load your Products and Clients from Google Sheets before placing bulk wholesale orders.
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

  const showClientErr = (showAllErrors || touchedClient) && validation.clientError;

  const stickyFooter = placedOrder ? (
    <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={() => navigate('invoice', { orderId: placedOrder.order_id })}
        className="flex-1 inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3.5 rounded-[12px] font-label text-[15px] font-semibold hover:opacity-90"
      >
        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
          receipt_long
        </span>
        <span>View Tax Invoice ({placedOrder.order_id})</span>
      </button>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col">
        <span className="font-label text-[12px] text-on-surface-variant">Grand Total (incl. GST)</span>
        <span className="font-headline text-[20px] font-semibold text-on-surface tabular-nums">
          ₹{formatMoney(totals.grandTotal)}
        </span>
      </div>
      <button
        type="button"
        disabled={!isOnline || isMutatingDb}
        onClick={handlePlaceOrder}
        className="flex-1 max-w-sm min-h-[48px] inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3.5 rounded-[12px] font-label text-[15px] font-semibold transition-opacity hover:opacity-90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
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
            ? 'Saving Order...'
            : 'Place Bulk Order'}
        </span>
      </button>
    </div>
  );

  return (
    <AppShell
      mode="contextual"
      title="New Order"
      subtitle={`Draft ${nextOrderPreview}`}
      subtitleMono
      rightSlot={
        <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-accent-container text-on-accent-container font-label text-[12px] font-medium">
          {role === 'admin' ? 'Admin Entry' : 'Service Entry'}
        </span>
      }
      stickyFooter={stickyFooter}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Client Dropdown & Multiple Product Lines */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          {/* Business Client Selection */}
          <section className="flex flex-col gap-2">
            <label htmlFor="new-order-client" className="font-title text-[16px] font-semibold text-on-surface">
              Business Client
            </label>

            <select
              id="new-order-client"
              value={selectedClientId}
              onChange={(e) => handleClientChange(e.target.value)}
              onBlur={() => setTouchedClient(true)}
              aria-invalid={Boolean(showClientErr || validation.creditError)}
              className={`w-full rounded-[12px] border bg-surface px-4 py-3 font-body text-[15px] text-on-surface focus:outline-none focus:ring-1 ${
                showClientErr || validation.creditError
                  ? 'border-error focus:border-error focus:ring-error'
                  : 'border-outline-variant focus:border-primary focus:ring-primary'
              }`}
            >
              <option value="">-- Select a wholesale client --</option>
              {clients.map((cli) => (
                <option key={cli.client_id} value={cli.client_id}>
                  {cli.business_name} ({cli.client_id} · {cli.region}) — Avail: ₹
                  {formatMoney(Math.max(0, cli.credit_limit - cli.outstanding))}
                </option>
              ))}
            </select>

            {showClientErr && (
              <p className="font-label text-[13px] font-medium text-error" role="alert">
                {validation.clientError}
              </p>
            )}

            {selectedClient && (
              <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex items-center justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <h3 className="font-title text-[16px] font-semibold text-on-surface">
                    {selectedClient.business_name}
                  </h3>
                  <p className="font-body text-[14px] text-on-surface-variant">
                    {selectedClient.client_id} · {selectedClient.region} · GSTIN: {selectedClient.gstin}
                  </p>
                  <p className="font-label text-[13px] text-on-surface-variant tabular-nums">
                    Credit Limit: ₹{formatMoney(selectedClient.credit_limit)} · Current Outstanding: ₹
                    {formatMoney(selectedClient.outstanding)} · Available: ₹
                    {formatMoney(Math.max(0, selectedClient.credit_limit - selectedClient.outstanding))}
                  </p>
                </div>
                <span className="material-symbols-outlined text-primary text-[22px] shrink-0" aria-hidden="true">
                  storefront
                </span>
              </div>
            )}

            {validation.creditError && (
              <p className="font-label text-[13px] font-medium text-error" role="alert">
                {validation.creditError}
              </p>
            )}
          </section>

          {/* Order Line Items */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-title text-[16px] font-semibold text-on-surface">
                Product Lines ({lines.length})
              </h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => navigate('catalogue')}
                  className="font-label text-[13px] font-semibold text-on-surface-variant hover:text-primary hover:underline"
                >
                  Browse Catalogue
                </button>
                <button
                  type="button"
                  onClick={handleAddProductLine}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[10px] bg-primary-container text-on-primary-container font-label text-[13px] font-semibold hover:bg-primary hover:text-on-primary transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    add
                  </span>
                  <span>Add Product</span>
                </button>
              </div>
            </div>

            {showAllErrors && validation.noLinesError && (
              <p className="font-label text-[13px] font-medium text-error" role="alert">
                {validation.noLinesError}
              </p>
            )}

            {parsedLines.length === 0 ? (
              <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-6 text-center flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[30px] text-on-surface-variant" aria-hidden="true">
                  shopping_bag
                </span>
                <p className="font-title text-[16px] font-semibold text-on-surface">
                  No product lines added
                </p>
                <p className="font-body text-[14px] text-on-surface-variant">
                  Add a product line below or pick SKUs from the Product Catalogue.
                </p>
                <button
                  type="button"
                  onClick={handleAddProductLine}
                  className="mt-2 px-4 py-2.5 rounded-[12px] bg-primary text-on-primary font-label text-[13px] font-semibold"
                >
                  + Add Product Line
                </button>
              </div>
            ) : (
              parsedLines.map((line, index) => {
                const errs = validation.lineErrors[line.lineKey];
                const lineTouched = touchedLines[line.lineKey] ?? {};
                const showProdErr = Boolean((showAllErrors || lineTouched.product) && errs?.productError);
                // Show qty error immediately if user entered a wrong value or on submit
                const showQtyErr = Boolean(
                  errs?.qtyError && (showAllErrors || lineTouched.qty || line.qtyText.trim() !== '')
                );

                return (
                  <article
                    key={line.lineKey}
                    className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                        <label
                          htmlFor={`order-product-${line.lineKey}`}
                          className="font-label text-[12px] font-semibold text-on-surface-variant"
                        >
                          Product #{index + 1}
                        </label>
                        <select
                          id={`order-product-${line.lineKey}`}
                          value={line.productId}
                          onChange={(e) => handleLineProductChange(line.lineKey, e.target.value)}
                          aria-invalid={showProdErr}
                          className={`w-full rounded-[10px] border bg-surface px-3 py-2.5 font-body text-[14px] text-on-surface focus:outline-none focus:ring-1 ${
                            showProdErr
                              ? 'border-error focus:border-error focus:ring-error'
                              : 'border-outline-variant focus:border-primary focus:ring-primary'
                          }`}
                        >
                          <option value="">-- Select a product --</option>
                          {activeProducts.map((p) => (
                            <option key={p.product_id} value={p.product_id}>
                              {p.name} ({p.product_id}) — ₹{formatMoney(p.b2b_price)} · Stock: {p.stock_qty} · MOQ: {p.min_order_qty}
                            </option>
                          ))}
                        </select>
                        {showProdErr && (
                          <p className="font-label text-[12px] font-medium text-error" role="alert">
                            {errs.productError}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-6">
                        <span className="font-title text-[16px] font-semibold text-on-surface tabular-nums">
                          ₹{formatMoney(line.lineTotal)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(line.lineKey)}
                          aria-label={`Remove product line ${index + 1}`}
                          className="w-8 h-8 rounded-[8px] text-on-surface-variant hover:bg-error-container hover:text-error flex items-center justify-center transition-colors"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            delete
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pt-2 border-t border-outline-variant">
                      <div className="flex flex-col gap-0.5">
                        {line.product ? (
                          <>
                            <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                              Unit: ₹{formatMoney(line.product.b2b_price)} · GST {line.product.gst_percent}%
                            </span>
                            <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                              MOQ: {line.product.min_order_qty} · Available Stock: {line.product.stock_qty}
                            </span>
                          </>
                        ) : (
                          <span className="font-label text-[12px] text-on-surface-variant">
                            Select a product to view price, MOQ, and stock
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col items-start sm:items-end gap-1">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLineStep(line.lineKey, -1, line.product)}
                            aria-label={`Decrease quantity for line ${index + 1}`}
                            className="w-9 h-9 rounded-[10px] bg-surface-container text-on-surface flex items-center justify-center hover:bg-surface-container-high"
                          >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                              remove
                            </span>
                          </button>
                          <input
                            type="number"
                            step="1"
                            min={1}
                            aria-label={`Quantity for line ${index + 1}`}
                            aria-invalid={showQtyErr}
                            value={line.qtyText}
                            onChange={(e) => handleLineQtyChange(line.lineKey, e.target.value)}
                            className={`w-24 rounded-[10px] border bg-surface px-3 py-1.5 text-center font-title text-[15px] font-semibold text-on-surface tabular-nums focus:outline-none focus:ring-1 ${
                              showQtyErr
                                ? 'border-error focus:border-error focus:ring-error'
                                : 'border-outline-variant focus:border-primary focus:ring-primary'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => handleLineStep(line.lineKey, 1, line.product)}
                            aria-label={`Increase quantity for line ${index + 1}`}
                            className="w-9 h-9 rounded-[10px] bg-primary-container text-on-primary-container flex items-center justify-center hover:bg-primary hover:text-on-primary transition-colors"
                          >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                              add
                            </span>
                          </button>
                        </div>
                        {showQtyErr && (
                          <p className="font-label text-[12px] font-medium text-error sm:text-right" role="alert">
                            {errs.qtyError}
                          </p>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </div>

        {/* Right: Dispatch & Order Summary */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <section className="flex flex-col gap-3">
            <h2 className="font-title text-[16px] font-semibold text-on-surface">
              Dispatch &amp; Terms
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="bg-surface border border-outline-variant rounded-[16px] p-3 flex flex-col gap-1">
                <span className="font-label text-[12px] text-on-surface-variant">Dispatch Slot</span>
                <select
                  value={dispatchDate}
                  onChange={(e) => setDispatchDate(e.target.value)}
                  className="bg-transparent font-title text-[15px] font-semibold text-on-surface focus:outline-none"
                >
                  <option>Same Day Afternoon</option>
                  <option>Next Morning</option>
                  <option>Next Afternoon</option>
                </select>
              </label>

              <label className="bg-surface border border-outline-variant rounded-[16px] p-3 flex flex-col gap-1">
                <span className="font-label text-[12px] text-on-surface-variant">Payment Terms</span>
                <select
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="bg-transparent font-title text-[15px] font-semibold text-on-surface focus:outline-none"
                >
                  <option value="Net 15">Credit · Net 15</option>
                  <option value="Net 30">Credit · Net 30</option>
                  <option value="Net 7">Credit · Net 7</option>
                  <option value="UPI">UPI / Credit Note</option>
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                Client PO Reference
              </span>
              <input
                type="text"
                value={poReference}
                onChange={(e) => setPoReference(e.target.value)}
                className="w-full rounded-[12px] border border-outline-variant bg-surface px-4 py-3 font-body text-[16px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </label>
          </section>

          <section className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-body text-[14px] text-on-surface-variant">
                Subtotal ({totals.totalUnits} units)
              </span>
              <span className="font-body text-[14px] text-on-surface tabular-nums">
                ₹{formatMoney(totals.subtotal)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-body text-[14px] text-on-surface-variant">GST</span>
              <span className="font-body text-[14px] text-on-surface tabular-nums">
                ₹{formatMoney(totals.gst)}
              </span>
            </div>
            {role === 'admin' && (
              <div className="flex items-center justify-between">
                <span className="font-body text-[14px] text-on-surface-variant">
                  Est. Profit &amp; Margin %
                </span>
                <span className="font-body text-[14px] text-primary font-medium tabular-nums">
                  ₹{formatMoney(totals.profit)} ({totals.marginPercent.toFixed(1)}%)
                </span>
              </div>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-outline-variant">
              <div className="flex items-center gap-2">
                <span className="font-title text-[16px] font-semibold text-on-surface">
                  Grand Total
                </span>
                {totals.highValue && (
                  <span className="px-2 py-0.5 rounded-full bg-accent text-on-accent font-label text-[10px] font-bold tracking-wide">
                    HIGH VALUE
                  </span>
                )}
              </div>
              <span className="font-headline text-[20px] font-semibold text-primary tabular-nums">
                ₹{formatMoney(totals.grandTotal)}
              </span>
            </div>

            {validation.creditError && (
              <p className="font-label text-[13px] font-medium text-error pt-1" role="alert">
                {validation.creditError}
              </p>
            )}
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
                Please fix the highlighted red field(s) before placing this order.
              </span>
            </div>
          )}

          {placedOrder && (() => {
            const failedLogsForOrder = emailLogs.filter(
              (l) =>
                l.order_id.trim() === placedOrder.order_id.trim() &&
                l.status.trim().toLowerCase() === 'failed'
            );
            const reportForOrder =
              lastOrderEmailReport?.orderId === placedOrder.order_id
                ? lastOrderEmailReport.attempts
                : [];
            const sentCount = reportForOrder.filter((a) => a.status === 'Sent').length;

            return (
              <div className="flex flex-col gap-3">
                <div className="bg-primary-container text-on-primary-container rounded-[16px] p-4 flex items-center gap-3">
                  <span className="material-symbols-outlined text-[24px] text-primary" aria-hidden="true">
                    check_circle
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold">
                      Order {placedOrder.order_id} Saved to Google Sheets
                    </span>
                    <span className="font-body text-[14px]">
                      {failedLogsForOrder.length > 0
                        ? `Order saved safely (${sentCount} email sent, ${failedLogsForOrder.length} email failed). Use Resend below.`
                        : 'Orders, Order_Items, stock, client balance, and Gmail notifications updated.'}
                    </span>
                  </div>
                </div>

                {failedLogsForOrder.length > 0 && (
                  <div className="bg-error-container border border-error/40 text-on-error-container rounded-[16px] p-4 flex flex-col gap-2.5">
                    <span className="font-label text-[13px] font-semibold text-error">
                      Failed Emails ({failedLogsForOrder.length}) — Order Not Cancelled
                    </span>
                    {failedLogsForOrder.map((log, idx) => (
                      <div
                        key={`${log.type}-${log.recipient}-${idx}`}
                        className="bg-surface rounded-[10px] px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="font-label text-[12px] font-semibold text-on-surface truncate">
                            {log.type}
                          </span>
                          <span className="font-mono text-[11px] text-on-surface-variant truncate">
                            {log.recipient}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={!isOnline || isMutatingDb}
                          onClick={() => handleResendFailedEmail(log)}
                          className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] rounded-[8px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            refresh
                          </span>
                          <span>Resend</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {resendFeedback && (
                  <div
                    role="status"
                    className={`rounded-[12px] px-3.5 py-2.5 font-label text-[12px] font-semibold ${
                      resendFeedback.ok
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-error-container text-error border border-error/40'
                    }`}
                  >
                    {resendFeedback.msg}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </AppShell>
  );
}
