import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import {
  BUSINESS_RULES,
  calculateMarginPercent,
  isHighValueOrder,
} from '../config/businessRules';

export function OrdersScreen() {
  const {
    role,
    authProfile,
    orders,
    orderItems,
    clients,
    navigate,
    spreadsheetId,
    isOnline,
    isLoadingDb,
    refreshDatabase,
  } = useApp();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const visibleOrders = useMemo(() => {
    if (role === 'admin') return orders;
    const actorKey = (authProfile?.email || authProfile?.name || '').trim().toLowerCase();
    return orders.filter((o) => o.created_by.trim().toLowerCase() === actorKey);
  }, [orders, role, authProfile?.email, authProfile?.name]);

  const clientNameFor = (clientId: string) =>
    clients.find((c) => c.client_id === clientId)?.business_name ?? clientId;

  const unitsForOrder = (orderId: string) =>
    orderItems
      .filter((li) => li.order_id === orderId)
      .reduce((sum, li) => sum + li.qty, 0);

  const statusTabs = useMemo(() => {
    const base = ['Packing', 'Dispatched', 'Delivered', 'Paid'];
    const seen = new Set(base.map((s) => s.toLowerCase()));
    const extra: string[] = [];
    visibleOrders.forEach((o) => {
      const s = o.status.trim();
      if (s && !seen.has(s.toLowerCase())) {
        seen.add(s.toLowerCase());
        extra.push(s);
      }
    });
    return [
      { id: 'all', label: 'All' },
      ...[...base, ...extra].map((s) => ({ id: s, label: s })),
      { id: 'high-value', label: `High Value (≥₹${(BUSINESS_RULES.order.highValueMinGrandTotal / 1000).toFixed(0)}k)` },
    ];
  }, [visibleOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.toLowerCase().trim();
    return visibleOrders.filter((ord) => {
      const highValue = isHighValueOrder(ord.grand_total);
      const okStatus =
        statusFilter === 'all'
          ? true
          : statusFilter === 'high-value'
          ? highValue
          : ord.status.trim().toLowerCase() === statusFilter.toLowerCase();
      const cliName = clientNameFor(ord.client_id).toLowerCase();
      const okSearch =
        !q ||
        cliName.includes(q) ||
        ord.order_id.toLowerCase().includes(q) ||
        ord.client_id.toLowerCase().includes(q) ||
        ord.invoice_summary.toLowerCase().includes(q) ||
        ord.status.toLowerCase().includes(q) ||
        (highValue && 'high value'.includes(q));
      return okStatus && okSearch;
    });
  }, [visibleOrders, clients, search, statusFilter]);

  return (
    <AppShell mode="tab">
      <div className="flex flex-col gap-4">
        {/* Title, Refresh & New Order CTA */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <h1 className="font-headline text-[24px] leading-[30px] font-bold text-on-surface">
              Orders
            </h1>
            <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
              {isLoadingDb
                ? 'Loading live orders...'
                : `${filteredOrders.length} wholesale ${filteredOrders.length === 1 ? 'order' : 'orders'}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {spreadsheetId && (
              <button
                type="button"
                disabled={!isOnline || isLoadingDb}
                onClick={() => void refreshDatabase()}
                aria-label="Refresh orders"
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-[12px] bg-surface-container-low border border-outline-variant text-on-surface font-label text-[13px] font-semibold hover:bg-surface-container disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span
                  className={`material-symbols-outlined text-[18px] text-primary ${
                    isLoadingDb ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  refresh
                </span>
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('new-order')}
              className="inline-flex items-center gap-1.5 bg-accent text-on-accent px-4 py-2.5 rounded-[12px] font-label text-[13px] font-semibold transition-opacity hover:opacity-90 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                add
              </span>
              <span>New Order</span>
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative flex items-center">
          <span
            aria-hidden="true"
            className="material-symbols-outlined absolute left-3.5 text-on-surface-variant text-[20px]"
          >
            search
          </span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order ID, client, or summary..."
            aria-label="Search Orders"
            className="w-full rounded-[12px] border border-outline-variant bg-surface-container-low pl-11 pr-4 py-3 font-body text-[16px] text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        {/* Status Chips */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5" role="tablist" aria-label="Order Status">
          {statusTabs.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStatusFilter(st.id)}
              className={`shrink-0 px-3.5 py-1.5 rounded-full font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                statusFilter === st.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container text-on-surface-variant hover:bg-primary-container'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        {/* Order Cards */}
        {isLoadingDb && orders.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-28 rounded-[16px] bg-surface-container-low border border-outline-variant animate-pulse"
              />
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-8 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[32px] text-on-surface-variant" aria-hidden="true">
              receipt_long
            </span>
            <p className="font-title text-[16px] font-semibold text-on-surface">
              {visibleOrders.length === 0 ? 'No orders placed yet' : 'No matching orders'}
            </p>
            <p className="font-body text-[14px] text-on-surface-variant">
              {visibleOrders.length === 0
                ? 'Orders placed in New Order appear right here.'
                : 'Try a different status tab or clear your search query.'}
            </p>
            {visibleOrders.length === 0 && (
              <button
                type="button"
                onClick={() => navigate('new-order')}
                className="mt-2 px-4 py-2 rounded-[10px] bg-primary text-on-primary font-label text-[13px] font-semibold"
              >
                Create New Order
              </button>
            )}
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredOrders.map((ord) => {
              const badgeCls =
                ord.status.toLowerCase() === 'packing'
                  ? 'bg-accent-container text-on-accent-container'
                  : 'bg-primary-container text-on-primary-container';
              const highValue = isHighValueOrder(ord.grand_total);
              const marginPct =
                role === 'admin' ? calculateMarginPercent(ord.profit, ord.subtotal) : 0;
              return (
                <button
                  key={ord.order_id}
                  type="button"
                  onClick={() => navigate('invoice', { orderId: ord.order_id })}
                  className="text-left bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2.5 transition-colors hover:bg-surface-container-low"
                >
                  <div className="flex items-start justify-between gap-2 w-full">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <h2 className="font-title text-[16px] font-semibold text-on-surface truncate">
                        {clientNameFor(ord.client_id)}
                      </h2>
                      <p className="font-mono text-[13px] text-on-surface-variant">
                        {ord.order_id} · {unitsForOrder(ord.order_id)} Units
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className={`px-2.5 py-0.5 rounded-full font-label text-[12px] font-medium ${badgeCls}`}>
                        {ord.status}
                      </span>
                      {highValue && (
                        <span className="px-2 py-0.5 rounded-full bg-accent text-on-accent font-label text-[10px] font-bold tracking-wide">
                          HIGH VALUE
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-outline-variant w-full">
                    <span className="font-body text-[13px] text-on-surface-variant tabular-nums">
                      {role === 'admin'
                        ? `${ord.date} · Margin ${marginPct.toFixed(1)}%`
                        : ord.date}
                    </span>
                    <span className="font-headline text-[20px] font-semibold text-primary tabular-nums">
                      ₹{ord.grand_total.toLocaleString('en-IN')}
                    </span>
                  </div>
                </button>
              );
            })}
          </section>
        )}
      </div>
    </AppShell>
  );
}
