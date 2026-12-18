import React from 'react';
import { useApp } from '../context/AppContext';
import { BUSINESS_RULES, getStockClassification } from '../config/businessRules';

export function AlertsDrawer() {
  const {
    alertsOpen,
    setAlertsOpen,
    lowStockProducts,
    returns,
    clients,
    emailLogs,
    resendEmailLog,
    requestConfirmation,
    isOnline,
    isMutatingDb,
    role,
    navigate,
  } = useApp();

  if (!alertsOpen) return null;

  const isAdmin = role === 'admin';
  const pendingReturns = isAdmin ? returns.filter((r) => r.status === 'Pending') : [];
  const failedEmails = isAdmin
    ? emailLogs.filter((l) => l.status.trim().toLowerCase() === 'failed')
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
      onClick={() => setAlertsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Stock & Return Alerts"
    >
      <div
        className="w-full max-w-md bg-surface h-full shadow-2xl border-l border-outline-variant flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-4 py-3.5 border-b border-outline-variant flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <h2 className="font-title text-[18px] leading-[24px] font-semibold text-on-surface">
              Operations Alerts
            </h2>
            <span className="font-label text-[12px] text-on-surface-variant">
              {lowStockProducts.length} stock alerts
              {isAdmin ? ` · ${pendingReturns.length} pending returns` : ''}
              {isAdmin && failedEmails.length > 0 ? ` · ${failedEmails.length} failed emails` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAlertsOpen(false)}
            aria-label="Close alerts"
            className="w-10 h-10 rounded-[12px] bg-surface-container-low text-on-surface flex items-center justify-center hover:bg-surface-container transition-colors"
          >
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              close
            </span>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-5">
          {/* Low & Critical Stock */}
          <section className="flex flex-col gap-2.5">
            <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
              Inventory Threshold Alerts (&lt; {BUSINESS_RULES.stock.lowBelow} units)
            </h3>
            {lowStockProducts.length === 0 ? (
              <div className="bg-surface-container-low border border-outline-variant rounded-[12px] p-4 text-center">
                <p className="font-body text-[14px] text-on-surface-variant">
                  All wholesale SKUs are sufficiently stocked.
                </p>
              </div>
            ) : (
              lowStockProducts.map((item) => {
                const cls = getStockClassification(item.stock_qty);
                const isRestock = cls.needsRestock;
                return (
                  <button
                    key={item.product_id}
                    type="button"
                    onClick={() =>
                      role === 'admin'
                        ? navigate('restock', { restockProductId: item.product_id })
                        : navigate('product-detail', { productId: item.product_id })
                    }
                    className={`w-full text-left border rounded-[12px] p-3.5 flex items-center justify-between gap-3 transition-colors ${
                      cls.status === 'out-of-stock'
                        ? 'bg-[#FFF0F0] border-[#6B0F0F] text-[#4A0808] hover:opacity-95'
                        : isRestock
                        ? 'bg-error-container border-error text-on-error-container hover:opacity-95'
                        : 'bg-accent-container border-outline-variant text-on-accent-container hover:opacity-95'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-[8px] flex items-center justify-center shrink-0 ${cls.solidBadgeClass}`}
                      >
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          {isRestock ? 'error' : 'warning'}
                        </span>
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-title text-[15px] font-semibold truncate">
                          {item.name}
                        </span>
                        <span className="font-mono text-[12px] opacity-85">
                          {cls.label} · {item.stock_qty} left
                        </span>
                      </div>
                    </div>
                    <span className="font-label text-[12px] font-semibold shrink-0 flex items-center gap-1">
                      {role === 'admin' ? 'Restock' : 'Inspect'}
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        chevron_right
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </section>

          {/* Pending Returns (Admin only) */}
          {isAdmin && (
            <section className="flex flex-col gap-2.5">
              <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
                Pending Credit Returns
              </h3>
              {pendingReturns.length === 0 ? (
                <div className="bg-surface-container-low border border-outline-variant rounded-[12px] p-4 text-center">
                  <p className="font-body text-[14px] text-on-surface-variant">
                    No pending credit return approvals.
                  </p>
                </div>
              ) : (
                pendingReturns.map((ret) => {
                  const clientName =
                    clients.find((c) => c.client_id === ret.client_id)?.business_name ??
                    ret.client_id;
                  return (
                    <button
                      key={ret.return_id}
                      type="button"
                      onClick={() => navigate('returns-approval')}
                      className="w-full text-left bg-surface border border-outline-variant rounded-[12px] p-3.5 flex items-center justify-between gap-3 hover:bg-surface-container-low transition-colors"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="font-title text-[15px] font-semibold text-on-surface truncate">
                          {clientName}
                        </span>
                        <span className="font-mono text-[12px] text-on-surface-variant">
                          {ret.return_id} · {ret.reason} · ₹
                          {ret.credit_amount.toLocaleString('en-IN')}
                        </span>
                      </div>
                      <span
                        className="material-symbols-outlined text-on-surface-variant text-[20px] shrink-0"
                        aria-hidden="true"
                      >
                        chevron_right
                      </span>
                    </button>
                  );
                })
              )}
            </section>
          )}

          {/* Failed Emails (Admin only) */}
          {isAdmin && failedEmails.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <h3 className="font-label text-[13px] font-semibold text-error">
                Failed Gmail Notifications ({failedEmails.length})
              </h3>
              {failedEmails.map((log, idx) => (
                <div
                  key={`${log.time}-${log.order_id}-${log.recipient}-${idx}`}
                  className="bg-error-container border border-error/40 rounded-[12px] p-3 flex items-center justify-between gap-2.5"
                >
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="font-title text-[14px] font-semibold text-on-surface truncate">
                      {log.type} · {log.order_id}
                    </span>
                    <span className="font-mono text-[12px] text-on-surface-variant truncate">
                      {log.recipient}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!isOnline || isMutatingDb}
                    onClick={() =>
                      requestConfirmation({
                        title: `Resend ${log.type}?`,
                        summary: `This will send the "${log.type}" email for ${log.order_id} to ${log.recipient} via Gmail.`,
                        confirmLabel: 'Resend Email',
                        onConfirm: async () => {
                          await resendEmailLog(log);
                        },
                      })
                    }
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      refresh
                    </span>
                    <span>{!isOnline ? 'Offline' : 'Resend'}</span>
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
