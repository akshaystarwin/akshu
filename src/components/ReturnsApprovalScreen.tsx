import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { ReturnStatus } from '../types';
import { isRestockableReturnReason } from '../config/businessRules';
import { sanitizeExternalHttpUrl } from '../lib/urlSafety';

export function ReturnsApprovalScreen() {
  const {
    role,
    returns,
    clients,
    products,
    decideReturn,
    requestConfirmation,
    isOnline,
    isMutatingDb,
  } = useApp();
  const [tab, setTab] = useState<ReturnStatus>('Pending');

  const counts = useMemo(
    () => ({
      Pending: returns.filter((r) => r.status === 'Pending').length,
      Approved: returns.filter((r) => r.status === 'Approved').length,
      Rejected: returns.filter((r) => r.status === 'Rejected').length,
    }),
    [returns]
  );

  const visibleReturns = useMemo(
    () => returns.filter((r) => r.status === tab),
    [returns, tab]
  );

  const reasonBadgeClass = (reason: string) => {
    const norm = reason.trim().toLowerCase();
    if (norm === 'expired' || norm === 'near expiry') {
      return 'bg-error-container text-on-error-container';
    }
    if (norm === 'damaged' || norm === 'damaged transit') {
      return 'bg-accent-container text-on-accent-container';
    }
    return 'bg-primary-container text-on-primary-container';
  };

  const handleDecision = (
    returnId: string,
    outcome: 'Approved' | 'Rejected',
    amount: number,
    reason: string,
    qty: number,
    productName: string
  ) => {
    if (role !== 'admin' || !isOnline) return;
    const restocks = isRestockableReturnReason(reason);
    const stockNote = restocks
      ? `Stock will INCREASE by +${qty} units for ${productName} (reason: ${reason}).`
      : `Stock will NOT change for ${productName} (reason: ${reason}).`;

    requestConfirmation({
      title: `${outcome === 'Approved' ? 'Approve' : 'Reject'} Return ${returnId}?`,
      summary:
        outcome === 'Approved'
          ? `This will mark ${returnId} as Approved in Returns, deduct ₹${amount.toLocaleString(
              'en-IN'
            )} from the client's outstanding balance, and email the client via Gmail. ${stockNote}`
          : `This will mark ${returnId} as Rejected in the Returns Google Sheet tab (no stock or balance change) and email the client via Gmail.`,
      details:
        outcome === 'Approved'
          ? [
              `Credit Deduction: ₹${amount.toLocaleString('en-IN')}`,
              restocks ? `Warehouse Restock: +${qty} units` : 'Warehouse Restock: None',
            ]
          : undefined,
      confirmLabel: outcome === 'Approved' ? 'Approve Credit' : 'Reject Return',
      variant: outcome === 'Rejected' ? 'danger' : 'primary',
      onConfirm: async () => {
        await decideReturn(returnId, outcome);
      },
    });
  };

  if (role !== 'admin') {
    return (
      <AppShell mode="contextual" title="Returns Approval">
        <div className="bg-error-container border border-error/40 text-on-error-container rounded-[16px] p-8 text-center flex flex-col items-center gap-2 max-w-lg mx-auto">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            block
          </span>
          <p className="font-title text-[16px] font-semibold">Access denied</p>
          <p className="font-body text-[14px]">
            Approving or rejecting credit returns is restricted to Admin users.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      mode="contextual"
      title="Returns Approval"
      subtitle="Credit Note Queue"
    >
      <div className="flex flex-col gap-4 max-w-3xl">
        {/* Queue Filter Tabs */}
        <div
          className="grid grid-cols-3 gap-1 bg-surface-container rounded-[12px] p-1"
          role="tablist"
          aria-label="Approval Queue"
        >
          {(
            [
              { id: 'Pending', label: `Pending (${counts.Pending})` },
              { id: 'Approved', label: `Approved (${counts.Approved})` },
              { id: 'Rejected', label: `Rejected (${counts.Rejected})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`py-2 px-1 rounded-[8px] font-label text-[12px] sm:text-[13px] font-semibold tabular-nums transition-colors truncate ${
                tab === t.id
                  ? 'bg-surface text-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Return Cards */}
        {visibleReturns.length === 0 ? (
          <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[32px] text-on-surface-variant" aria-hidden="true">
              assignment_turned_in
            </span>
            <p className="font-title text-[16px] font-semibold text-on-surface">
              No {tab.toLowerCase()} return requests
            </p>
            <p className="font-body text-[14px] text-on-surface-variant">
              Return requests submitted by staff appear here for credit note approval.
            </p>
          </div>
        ) : (
          <section className="flex flex-col gap-3">
            {visibleReturns.map((ret) => {
              const clientName =
                clients.find((c) => c.client_id === ret.client_id)?.business_name ??
                ret.client_id;
              const productName =
                products.find((p) => p.product_id === ret.product_id)?.name ??
                ret.product_id;
              const restocks = isRestockableReturnReason(ret.reason);
              const safeProofHref = sanitizeExternalHttpUrl(ret.proof_url);

              return (
                <article
                  key={ret.return_id}
                  className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <h2 className="font-title text-[16px] font-semibold text-on-surface">
                        {clientName}
                      </h2>
                      <p className="font-mono text-[13px] text-on-surface-variant">
                        {ret.return_id} · Order {ret.order_id} · {ret.date}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-label text-[12px] font-medium shrink-0 ${reasonBadgeClass(
                        ret.reason
                      )}`}
                    >
                      {ret.reason}
                    </span>
                  </div>

                  <div className="bg-surface-container-low rounded-[12px] p-3 flex items-center justify-between gap-2">
                    <div className="flex flex-col min-w-0">
                      <span className="font-label text-[13px] font-semibold text-on-surface truncate">
                        {productName}
                      </span>
                      <span className="font-body text-[14px] text-on-surface-variant">
                        {ret.qty} units · {restocks ? 'Restocks on approval' : 'No restock'} · Handled by {ret.handled_by || 'Pending'}
                      </span>
                      {safeProofHref ? (
                        <a
                          href={safeProofHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-label text-[12px] text-primary underline mt-0.5 truncate"
                        >
                          View Proof Attachment
                        </a>
                      ) : ret.proof_url.trim() ? (
                        <span className="font-label text-[12px] text-error mt-0.5">
                          Unsafe proof link blocked
                        </span>
                      ) : null}
                    </div>
                    <span className="font-headline text-[20px] font-semibold text-primary tabular-nums shrink-0">
                      ₹{ret.credit_amount.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {ret.status === 'Pending' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={!isOnline || isMutatingDb}
                        onClick={() =>
                          handleDecision(
                            ret.return_id,
                            'Rejected',
                            ret.credit_amount,
                            ret.reason,
                            ret.qty,
                            productName
                          )
                        }
                        className="py-2.5 px-3 rounded-[12px] border border-outline-variant text-error font-label text-[13px] font-semibold hover:bg-error-container transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {!isOnline ? 'Offline — Disabled' : 'Reject'}
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline || isMutatingDb}
                        onClick={() =>
                          handleDecision(
                            ret.return_id,
                            'Approved',
                            ret.credit_amount,
                            ret.reason,
                            ret.qty,
                            productName
                          )
                        }
                        className="py-2.5 px-3 rounded-[12px] bg-primary text-on-primary font-label text-[13px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {!isOnline ? 'Offline — Saving Disabled' : 'Approve Credit'}
                      </button>
                    </div>
                  ) : (
                    <p
                      className={`font-label text-[13px] font-semibold ${
                        ret.status === 'Approved' ? 'text-primary' : 'text-error'
                      }`}
                    >
                      Credit Note {ret.status}
                    </p>
                  )}
                </article>
              );
            })}
          </section>
        )}
      </div>
    </AppShell>
  );
}
