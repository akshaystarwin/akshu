import React, { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { EmailLogEntry, OrderStatus } from '../types';
import { calculateMarginPercent, isHighValueOrder } from '../config/businessRules';
import { generateInvoiceSummary } from '../lib/geminiClient';

export function OrderInvoiceScreen() {
  const {
    role,
    authMode,
    authProfile,
    orders,
    orderItems,
    products,
    clients,
    emailLogs,
    selectedOrderId,
    markOrderPaid,
    advanceOrderStatus,
    saveOrderInvoiceSummary,
    resendEmailLog,
    requestConfirmation,
    isMutatingDb,
    isOnline,
  } = useApp();

  const order = orders.find((o) => o.order_id === selectedOrderId) ?? orders[0];
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const summaryLockRef = useRef(false);

  if (!order) {
    return (
      <AppShell mode="contextual" title="Tax Invoice">
        <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center">
          <p className="font-body text-[14px] text-on-surface-variant">Order not found.</p>
        </div>
      </AppShell>
    );
  }

  const actorKey = (authProfile?.email || authProfile?.name || '').trim().toLowerCase();
  const isOwnOrder = order.created_by.trim().toLowerCase() === actorKey;
  if (role !== 'admin' && !isOwnOrder) {
    return (
      <AppShell mode="contextual" title="Tax Invoice">
        <div className="bg-error-container text-on-error-container border border-error rounded-[16px] p-6 text-center">
          <p className="font-title text-[16px] font-semibold">Access not allowed</p>
          <p className="font-body text-[14px] mt-1">
            Service staff can only view invoices for orders they created.
          </p>
        </div>
      </AppShell>
    );
  }

  const client = clients.find((c) => c.client_id === order.client_id);
  const items = orderItems.filter((li) => li.order_id === order.order_id);
  const totalUnits = items.reduce((sum, li) => sum + li.qty, 0);
  const isPaid = order.status.toLowerCase() === 'paid';
  const highValue = isHighValueOrder(order.grand_total);
  const marginPct = role === 'admin' ? calculateMarginPercent(order.profit, order.subtotal) : 0;

  const failedOrderEmails = emailLogs.filter(
    (l) =>
      l.order_id.trim() === order.order_id.trim() &&
      l.status.trim().toLowerCase() === 'failed'
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const handleResendFailed = (log: EmailLogEntry) => {
    if (!isOnline || isMutatingDb) return;
    setSummaryError(null);
    requestConfirmation({
      title: `Resend ${log.type}?`,
      summary: `This will send the "${log.type}" email for ${order.order_id} to ${log.recipient} via Gmail.`,
      confirmLabel: 'Resend Email',
      onConfirm: async () => {
        const res = await resendEmailLog(log);
        if (res.ok) {
          showToast(`${log.type} resent to ${log.recipient}`);
        } else {
          setSummaryError(res.error || `Failed to resend ${log.type} to ${log.recipient}.`);
        }
      },
    });
  };

  const handleShare = () => {
    const summary = `Happy Mart Invoice ${order.order_id} for ${
      client?.business_name ?? order.client_id
    }: ₹${order.grand_total.toLocaleString('en-IN')}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(summary).catch(() => {});
    }
    showToast(`Invoice summary copied for ${client?.business_name ?? order.client_id}`);
  };

  const handleMarkPaid = () => {
    if (role !== 'admin' || !isOnline) return;
    requestConfirmation({
      title: `Mark ${order.order_id} as Paid?`,
      summary:
        'This will update the order status to Paid in the Orders tab and settle the client outstanding balance in the Clients tab.',
      details: [
        `Order ID: ${order.order_id}`,
        `Amount: ₹${order.grand_total.toLocaleString('en-IN')}`,
      ],
      confirmLabel: 'Mark Paid',
      onConfirm: async () => {
        await markOrderPaid(order.order_id);
        showToast(`Order ${order.order_id} marked as Paid in Google Sheets`);
      },
    });
  };

  const nextStatusMap: Record<string, OrderStatus | null> = {
    packing: 'Dispatched',
    dispatched: 'Delivered',
    delivered: null,
    paid: null,
  };
  const nextStatus = nextStatusMap[order.status.toLowerCase()] ?? null;

  const handleAdvanceStatus = (target: OrderStatus) => {
    if (role !== 'admin' || !isOnline) return;
    requestConfirmation({
      title: `Advance ${order.order_id} to ${target}?`,
      summary: `This will update the status column in the Orders Google Sheet tab from ${order.status} to ${target}.`,
      confirmLabel: `Mark ${target}`,
      onConfirm: async () => {
        await advanceOrderStatus(order.order_id, target);
        showToast(`Order ${order.order_id} updated to ${target}`);
      },
    });
  };

  const handleGenerateInvoiceSummary = async () => {
    if (!isOnline || summaryLockRef.current || isGeneratingSummary || isMutatingDb) return;
    summaryLockRef.current = true;
    setSummaryError(null);
    setIsGeneratingSummary(true);
    try {
      const res = await generateInvoiceSummary({
        order,
        client,
        items,
        products,
      });
      await saveOrderInvoiceSummary(order.order_id, res.summary);
      showToast(`3-line summary saved to Orders.invoice_summary for ${order.order_id}`);
    } catch (err) {
      setSummaryError(
        err instanceof Error
          ? err.message
          : 'Unable to generate invoice summary right now. The rest of the invoice works normally.'
      );
    } finally {
      summaryLockRef.current = false;
      setIsGeneratingSummary(false);
    }
  };

  const stickyFooter = (
    <div className={`grid ${role === 'admin' ? 'grid-cols-2' : 'grid-cols-1'} gap-3 max-w-xl mx-auto`}>
      <button
        type="button"
        onClick={handleShare}
        className="inline-flex items-center justify-center gap-2 bg-surface border border-outline-variant text-on-surface px-4 py-3 rounded-[12px] font-label text-[13px] font-semibold hover:bg-surface-container-low"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          share
        </span>
        <span>Share Invoice</span>
      </button>
      {role === 'admin' && (
        <button
          type="button"
          disabled={!isOnline || isPaid || isMutatingDb}
          onClick={handleMarkPaid}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] bg-primary text-on-primary px-4 py-3 rounded-[12px] font-label text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            {isPaid ? 'check_circle' : 'payments'}
          </span>
          <span>{isPaid ? 'Paid' : !isOnline ? 'Offline' : 'Mark Paid'}</span>
        </button>
      )}
    </div>
  );

  return (
    <AppShell
      mode="contextual"
      title="Tax Invoice"
      subtitle={order.order_id}
      subtitleMono
      rightSlot={
        <div className="flex items-center gap-1.5">
          {highValue && (
            <span className="px-2.5 py-1 rounded-full bg-accent text-on-accent font-label text-[11px] font-bold tracking-wide">
              HIGH VALUE
            </span>
          )}
          <span
            className={`px-2.5 py-1 rounded-full font-label text-[12px] font-medium ${
              order.status.toLowerCase() === 'packing'
                ? 'bg-accent-container text-on-accent-container'
                : 'bg-primary-container text-on-primary-container'
            }`}
          >
            {order.status}
          </span>
        </div>
      }
      stickyFooter={stickyFooter}
    >
      <div className="flex flex-col gap-4 max-w-3xl">
        {/* Seller & Buyer Party Card */}
        <section className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-outline-variant">
            <div className="flex flex-col gap-0.5">
              <span className="font-title text-[16px] font-semibold text-primary">
                Happy Mart Wholesale Pvt Ltd
              </span>
              <span className="font-mono text-[13px] text-on-surface-variant">
                Created by: {order.created_by}
              </span>
            </div>
            <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
              {order.date}
            </span>
          </div>

          <div className="flex flex-col gap-0.5">
            <span className="font-label text-[12px] text-on-surface-variant">Bill To</span>
            <span className="font-title text-[16px] font-semibold text-on-surface">
              {client?.business_name ?? order.client_id}
            </span>
            {client && (
              <>
                <span className="font-body text-[14px] text-on-surface-variant">
                  {client.contact_name} · {client.region} Zone · {client.phone}
                </span>
                <span className="font-mono text-[13px] text-on-surface-variant">
                  GSTIN: {client.gstin}
                </span>
              </>
            )}
          </div>
        </section>

        {/* Itemized Goods */}
        <section className="bg-surface border border-outline-variant rounded-[16px] overflow-hidden">
          <div className="bg-surface-container px-4 py-2.5 flex items-center justify-between">
            <span className="font-label text-[13px] font-semibold text-on-surface">
              Itemized Goods
            </span>
            <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
              {items.length} SKUs · {totalUnits} Units
            </span>
          </div>

          {items.length === 0 ? (
            <div className="p-4">
              <p className="font-body text-[14px] text-on-surface-variant">
                {order.invoice_summary || 'Summary recorded in Orders tab.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-outline-variant">
              {items.map((item, idx) => {
                const prod = products.find((p) => p.product_id === item.product_id);
                return (
                  <div
                    key={`${item.product_id}-${idx}`}
                    className="p-4 flex items-start justify-between gap-3"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="font-title text-[16px] font-semibold text-on-surface">
                        {prod?.name ?? item.product_id}
                      </span>
                      <span className="font-body text-[14px] text-on-surface-variant tabular-nums">
                        {item.qty} x ₹{item.unit_price.toLocaleString('en-IN')} ·{' '}
                        {prod?.sku_barcode ?? item.product_id} · {prod?.gst_percent ?? 5}% GST
                      </span>
                    </div>
                    <span className="font-title text-[16px] font-semibold text-on-surface tabular-nums shrink-0">
                      ₹{item.line_total.toLocaleString('en-IN')}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Tax & Grand Total */}
        <section className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-body text-[14px] text-on-surface-variant">Taxable Subtotal</span>
            <span className="font-body text-[14px] text-on-surface tabular-nums">
              ₹{order.subtotal.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-body text-[14px] text-on-surface-variant">GST Total</span>
            <span className="font-body text-[14px] text-on-surface tabular-nums">
              ₹{order.gst_total.toLocaleString('en-IN')}
            </span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-outline-variant">
            <span className="font-title text-[18px] font-semibold text-on-surface">
              Invoice Total
            </span>
            <span className="font-headline text-[24px] font-bold text-primary tabular-nums">
              ₹{order.grand_total.toLocaleString('en-IN')}
            </span>
          </div>
          {role === 'admin' && (
            <div className="flex items-center justify-between pt-1">
              <span className="font-label text-[13px] text-on-surface-variant">
                Profit &amp; Margin %
              </span>
              <span className="font-label text-[13px] font-semibold text-primary tabular-nums">
                ₹{order.profit.toLocaleString('en-IN')} ({marginPct.toFixed(1)}%)
              </span>
            </div>
          )}
        </section>

        {/* 3-Line Invoice Summary (saved to Orders.invoice_summary) */}
        <section className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex flex-col">
              <span className="font-title text-[15px] font-semibold text-on-surface">
                Invoice Summary
              </span>
              <span className="font-mono text-[11px] text-on-surface-variant">
                Orders.invoice_summary (3-line order brief)
              </span>
            </div>
            <button
              type="button"
              disabled={authMode === 'name' || !isOnline || isGeneratingSummary || isMutatingDb}
              onClick={() => void handleGenerateInvoiceSummary()}
              title={
                authMode === 'name'
                  ? 'Connect Google to generate AI invoice summaries'
                  : 'Generate a 3-line summary'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-[10px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span
                className={`material-symbols-outlined text-[16px] ${
                  isGeneratingSummary ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              >
                {isGeneratingSummary ? 'progress_activity' : 'auto_awesome'}
              </span>
              <span>{isGeneratingSummary ? 'Summarizing...' : 'Invoice Summary'}</span>
            </button>
          </div>

          {order.invoice_summary ? (
            <p className="font-body text-[13px] leading-[20px] text-on-surface whitespace-pre-line bg-surface border border-outline-variant rounded-[12px] p-3">
              {order.invoice_summary}
            </p>
          ) : (
            <p className="font-body text-[13px] text-on-surface-variant">
              {authMode === 'name'
                ? 'No summary saved yet. Connect Google to generate AI summaries and sync them to Google Sheets.'
                : 'No summary saved yet. Click “Invoice Summary” to create a 3-line summary from live sheet data and save it to Google Sheets.'}
            </p>
          )}

          {summaryError && (
            <div
              role="alert"
              className="bg-error-container text-on-error-container rounded-[10px] px-3 py-2 font-label text-[12px] font-medium"
            >
              {summaryError}
            </div>
          )}
        </section>

        {/* Fulfillment Progress Action (Admin Only) */}
        {role === 'admin' && nextStatus && (
          <section className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex items-center justify-between gap-3">
            <div className="flex flex-col">
              <span className="font-title text-[15px] font-semibold text-on-surface">
                Dispatch Progression
              </span>
              <span className="font-body text-[13px] text-on-surface-variant">
                Advance order {order.order_id} from {order.status} to {nextStatus}
              </span>
            </div>
            <button
              type="button"
              disabled={!isOnline || isMutatingDb}
              onClick={() => handleAdvanceStatus(nextStatus)}
              className="px-3.5 py-2 min-h-[40px] rounded-[10px] bg-primary-container text-on-primary-container font-label text-[13px] font-semibold hover:bg-primary hover:text-on-primary transition-colors whitespace-nowrap disabled:opacity-50"
            >
              Mark {nextStatus}
            </button>
          </section>
        )}

        {failedOrderEmails.length > 0 && (
          <section className="bg-error-container border border-error/40 text-on-error-container rounded-[16px] p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-title text-[15px] font-semibold text-error">
                Failed Email Notifications ({failedOrderEmails.length})
              </span>
            </div>
            {failedOrderEmails.map((log, idx) => (
              <div
                key={`${log.type}-${log.recipient}-${idx}`}
                className="bg-surface rounded-[12px] px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-label text-[13px] font-semibold text-on-surface truncate">
                    {log.type}
                  </span>
                  <span className="font-mono text-[12px] text-on-surface-variant truncate">
                    {log.recipient}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!isOnline || isMutatingDb}
                  onClick={() => handleResendFailed(log)}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] rounded-[8px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    refresh
                  </span>
                  <span>Resend</span>
                </button>
              </div>
            ))}
          </section>
        )}

        {toastMsg && (
          <div className="bg-primary-container text-on-primary-container rounded-[12px] px-4 py-3 flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
              check_circle
            </span>
            <span className="font-label text-[13px] font-semibold">{toastMsg}</span>
          </div>
        )}
      </div>
    </AppShell>
  );
}
