import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import {
  BUSINESS_RULES,
  calculateMarginPercent,
  getStockClassification,
  isHighValueOrder,
} from '../config/businessRules';

type HubTab = 'overview' | 'stock' | 'orders' | 'clients';

export function HomeScreen() {
  const {
    role,
    authMode,
    currentUserDisplay,
    spreadsheetId,
    isOnline,
    isLoadingDb,
    lastSyncedAt,
    products,
    orders,
    orderItems,
    clients,
    lowStockProducts,
    criticalStockProducts,
    pendingReturnsCount,
    returns,
    connectSpreadsheet,
    refreshDatabase,
    signInWithGoogle,
    navigate,
  } = useApp();

  const [hubTab, setHubTab] = useState<HubTab>('overview');
  const [quickSheetInput, setQuickSheetInput] = useState('');
  const [quickConnectErr, setQuickConnectErr] = useState<string | null>(null);

  const todayOrderValue = orders.reduce((acc, o) => acc + o.grand_total, 0);
  const pendingDispatches = orders.filter(
    (o) => o.status.toLowerCase() === 'packing'
  ).length;
  const pendingCreditTotal = returns
    .filter((r) => r.status === 'Pending')
    .reduce((acc, r) => acc + r.credit_amount, 0);

  const clientNameFor = (clientId: string) =>
    clients.find((c) => c.client_id === clientId)?.business_name ?? clientId;

  const unitsForOrder = (orderId: string) =>
    orderItems
      .filter((li) => li.order_id === orderId)
      .reduce((sum, li) => sum + li.qty, 0);

  const statusBadgeClass = (status: string) => {
    if (status.toLowerCase() === 'packing') {
      return 'bg-accent-container text-on-accent-container';
    }
    return 'bg-primary-container text-on-primary-container';
  };

  const handleQuickConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickConnectErr(null);
    try {
      await connectSpreadsheet(quickSheetInput);
    } catch (err) {
      setQuickConnectErr(
        err instanceof Error ? err.message : 'Unable to connect to Google Sheet.'
      );
    }
  };

  const setupPromptCard = authMode === 'name' ? (
    <section className="bg-primary-container border border-primary/30 rounded-[20px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <div className="w-11 h-11 rounded-[14px] bg-primary text-on-primary flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
            sync
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="font-title text-[17px] font-semibold text-on-primary-container">
            Welcome, {currentUserDisplay.name}
          </h2>
          <p className="font-body text-[14px] text-on-primary-container/85">
            Your local Service workspace is ready — browse products, create orders, view invoices, and request returns. Sign in with Google anytime to sync Google Sheets, send Gmail receipts, or unlock Admin access.
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={!isOnline}
        onClick={() => void signInWithGoogle()}
        className="shrink-0 inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3 min-h-[44px] rounded-[12px] font-label text-[14px] font-semibold hover:opacity-90 disabled:opacity-50"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          login
        </span>
        <span>Connect Google</span>
      </button>
    </section>
  ) : !spreadsheetId ? (
    <section className="bg-primary-container border border-primary/30 rounded-[20px] p-5 flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-[14px] bg-primary text-on-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
              table_chart
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <h2 className="font-title text-[17px] font-semibold text-on-primary-container">
              Connect Your Happy Mart Google Sheet
            </h2>
            <p className="font-body text-[14px] text-on-primary-container/85">
              Paste your existing Happy Mart Google Sheet URL or ID to read live data across Home, Catalogue, Product Detail, and Orders.
            </p>
          </div>
        </div>
        {role === 'admin' && (
          <button
            type="button"
            onClick={() => navigate('database-setup')}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 bg-surface text-primary border border-primary/30 px-4 py-2.5 rounded-[12px] font-label text-[13px] font-semibold hover:bg-surface-container-low"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              settings
            </span>
            <span>First-Time Setup</span>
          </button>
        )}
      </div>

      <form onSubmit={handleQuickConnect} className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          required
          value={quickSheetInput}
          onChange={(e) => setQuickSheetInput(e.target.value)}
          placeholder="Paste Google Sheet link (https://docs.google.com/spreadsheets/d/...)"
          aria-label="Google Sheet link or ID"
          className="flex-1 rounded-[12px] border border-outline-variant bg-surface px-4 py-3 font-mono text-[13px] text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
        />
        <button
          type="submit"
          disabled={!isOnline || isLoadingDb}
          className="inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3 min-h-[44px] rounded-[12px] font-label text-[14px] font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            sync
          </span>
          <span>{!isOnline ? 'Offline' : isLoadingDb ? 'Connecting...' : 'Connect & Load'}</span>
        </button>
      </form>

      {quickConnectErr && (
        <p className="font-body text-[13px] text-error font-medium">{quickConnectErr}</p>
      )}
    </section>
  ) : products.length === 0 && !isLoadingDb ? (
    <section className="bg-primary-container border border-primary/30 rounded-[20px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3">
        <div className="w-11 h-11 rounded-[14px] bg-primary text-on-primary flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
            database
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="font-title text-[17px] font-semibold text-on-primary-container">
            Connected Sheet Has No Products Yet
          </h2>
          <p className="font-body text-[14px] text-on-primary-container/85">
            Run the one-time Set Up Database if this is a blank sheet, or click Refresh if you just added rows.
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void refreshDatabase()}
          className="inline-flex items-center justify-center gap-1.5 bg-surface text-on-surface border border-outline-variant px-4 py-2.5 rounded-[12px] font-label text-[13px] font-semibold"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            refresh
          </span>
          <span>Refresh</span>
        </button>
        {role === 'admin' && (
          <button
            type="button"
            onClick={() => navigate('database-setup')}
            className="inline-flex items-center justify-center gap-1.5 bg-primary text-on-primary px-4 py-2.5 rounded-[12px] font-label text-[13px] font-semibold"
          >
            <span>Set Up Database</span>
          </button>
        )}
      </div>
    </section>
  ) : null;

  const loadingKpiSkeleton = isLoadingDb && products.length === 0 && (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[1, 2, 3, 4].map((n) => (
        <div
          key={n}
          className="h-28 rounded-[16px] bg-surface-container-low border border-outline-variant animate-pulse"
        />
      ))}
    </div>
  );

  if (role === 'service') {
    return (
      <AppShell mode="tab">
        <div className="flex flex-col gap-6">
          {setupPromptCard}

          {/* Staff Greeting & Primary Actions */}
          <section className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h1 className="font-headline text-[24px] leading-[30px] font-bold text-on-surface">
                  Hello, {currentUserDisplay.name.split(' ')[0]}
                </h1>
                <p className="font-body text-[14px] text-on-surface-variant">
                  {currentUserDisplay.region} ·{' '}
                  {isLoadingDb
                    ? 'Syncing live from Google Sheets...'
                    : lastSyncedAt
                    ? `Live from Sheets · ${lastSyncedAt}`
                    : 'Google Sheets Database'}
                </p>
              </div>
              {spreadsheetId && (
                <button
                  type="button"
                  disabled={!isOnline || isLoadingDb}
                  onClick={() => void refreshDatabase()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[10px] bg-surface-container-low border border-outline-variant text-on-surface font-label text-[13px] font-semibold hover:bg-surface-container disabled:opacity-50 shrink-0"
                >
                  <span
                    className={`material-symbols-outlined text-[18px] text-primary ${
                      isLoadingDb ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  >
                    refresh
                  </span>
                  <span>{isLoadingDb ? 'Syncing...' : 'Refresh'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-w-2xl">
              <button
                type="button"
                onClick={() => navigate('new-order')}
                className="flex items-center justify-center gap-2 bg-accent text-on-accent px-4 py-3.5 rounded-[12px] font-label text-[15px] font-semibold transition-opacity hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  add_circle
                </span>
                <span>New Order</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('catalogue')}
                className="flex items-center justify-center gap-2 bg-primary text-on-primary px-4 py-3.5 rounded-[12px] font-label text-[15px] font-semibold transition-opacity hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  inventory_2
                </span>
                <span>Catalogue</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('orders')}
                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-2 bg-surface-container-low border border-outline-variant text-on-surface px-4 py-3.5 rounded-[12px] font-label text-[14px] font-semibold hover:bg-surface-container transition-colors"
              >
                <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                  receipt_long
                </span>
                <span>Orders ({orders.length})</span>
              </button>
            </div>
          </section>

          {/* Wholesale KPIs */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-[18px] leading-[24px] font-semibold text-on-surface">
                Operations Snapshot
              </h2>
              <span className="font-label text-[12px] text-on-surface-variant">
                {products.length} Active SKUs · {clients.length} Clients
              </span>
            </div>

            {loadingKpiSkeleton || (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 items-stretch">
                <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
                  <header className="flex items-center justify-between gap-2">
                    <h3 className="font-label text-[13px] font-semibold text-on-surface-variant whitespace-nowrap">
                      Order Value
                    </h3>
                    <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                      payments
                    </span>
                  </header>
                  <div className="flex flex-col gap-0.5">
                    <p className="font-headline text-[20px] sm:text-[24px] leading-[28px] sm:leading-[30px] font-bold text-on-surface tabular-nums break-words">
                      ₹{todayOrderValue.toLocaleString('en-IN')}
                    </p>
                    <p className="font-body text-[14px] text-on-surface-variant tabular-nums">
                      {orders.length} client {orders.length === 1 ? 'order' : 'orders'}
                    </p>
                  </div>
                </article>

                <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
                  <header className="flex items-center justify-between gap-2">
                    <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
                      Packing Queue
                    </h3>
                    <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">
                      schedule
                    </span>
                  </header>
                  <div className="flex flex-col gap-0.5">
                    <p className="font-headline text-[24px] leading-[30px] font-bold text-on-surface tabular-nums">
                      {pendingDispatches}
                    </p>
                    <p className="font-body text-[14px] text-on-surface-variant">
                      Awaiting dispatch
                    </p>
                  </div>
                </article>

                <article
                  onClick={() => navigate('credit-return')}
                  className="col-span-2 md:col-span-1 bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2 cursor-pointer hover:bg-surface-container transition-colors"
                >
                  <header className="flex items-center justify-between gap-2">
                    <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
                      Credit Returns
                    </h3>
                    <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                      assignment_return
                    </span>
                  </header>
                  <div className="flex flex-col gap-0.5">
                    <p className="font-headline text-[20px] leading-[28px] font-bold text-on-surface">
                      New Request
                    </p>
                    <p className="font-body text-[14px] text-primary font-medium">
                      Log return request
                    </p>
                  </div>
                </article>
              </div>
            )}
          </section>

          {/* Critical / Out of Stock Restocking Banner */}
          {criticalStockProducts.length > 0 && (
            <section aria-label="Items needing restocking">
              <button
                type="button"
                onClick={() => navigate('catalogue', { stockFilter: 'needs-restock' })}
                className="w-full text-left bg-error-container border border-error rounded-[16px] p-4 flex items-center justify-between gap-3 transition-opacity hover:opacity-95"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-[12px] bg-error text-on-error flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      error
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <h3 className="font-title text-[16px] font-semibold text-on-error-container">
                      {criticalStockProducts.length} items need restocking
                    </h3>
                    <p className="font-body text-[14px] text-on-error-container">
                      {criticalStockProducts
                        .slice(0, 3)
                        .map((p) => `${p.name} (${p.stock_qty})`)
                        .join(' · ')}{' '}
                      — tap to view filtered list
                    </p>
                  </div>
                </div>
                <span
                  className="material-symbols-outlined text-on-error-container text-[22px] shrink-0"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </button>
            </section>
          )}

          {/* Low Stock (<25) Secondary Alert */}
          {lowStockProducts.length > criticalStockProducts.length && (
            <section>
              <button
                type="button"
                onClick={() => navigate('catalogue', { stockFilter: 'low' })}
                className="w-full text-left bg-accent-container border border-outline-variant rounded-[16px] p-4 flex items-center justify-between gap-3 transition-opacity hover:opacity-95"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-[12px] bg-accent text-on-accent flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      warning
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <h3 className="font-title text-[16px] font-semibold text-on-accent-container">
                      {lowStockProducts.length} Bulk SKUs Below {BUSINESS_RULES.stock.lowBelow} Units
                    </h3>
                    <p className="font-body text-[14px] text-on-accent-container">
                      {lowStockProducts
                        .slice(0, 3)
                        .map((p) => `${p.name} (${p.stock_qty})`)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <span
                  className="material-symbols-outlined text-on-accent-container text-[22px] shrink-0"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </button>
            </section>
          )}

          {/* Recent Business Client Orders */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-[18px] leading-[24px] font-semibold text-on-surface">
                Recent Client Orders
              </h2>
              <button
                type="button"
                onClick={() => navigate('orders')}
                className="font-label text-[13px] font-semibold text-primary hover:underline"
              >
                View All
              </button>
            </div>

            {orders.length === 0 ? (
              <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-6 text-center flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[28px] text-on-surface-variant" aria-hidden="true">
                  receipt_long
                </span>
                <p className="font-title text-[15px] font-semibold text-on-surface">
                  No wholesale orders in the Orders tab yet
                </p>
                <p className="font-body text-[14px] text-on-surface-variant">
                  Create an order from the catalogue to record it live in Google Sheets.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {orders.slice(0, 3).map((ord) => {
                  const highValue = isHighValueOrder(ord.grand_total);
                  return (
                    <button
                      key={ord.order_id}
                      type="button"
                      onClick={() => navigate('invoice', { orderId: ord.order_id })}
                      className="text-left bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2.5 hover:bg-surface-container-low transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2 w-full">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <h3 className="font-title text-[16px] font-semibold text-on-surface truncate">
                            {clientNameFor(ord.client_id)}
                          </h3>
                          <p className="font-mono text-[13px] text-on-surface-variant">
                            {ord.order_id} · {unitsForOrder(ord.order_id)} Units
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-label text-[12px] font-medium ${statusBadgeClass(
                              ord.status
                            )}`}
                          >
                            {ord.status}
                          </span>
                          {highValue && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-accent text-on-accent font-label text-[10px] font-bold tracking-wide">
                              HIGH VALUE
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-outline-variant w-full">
                        <span className="font-body text-[13px] text-on-surface-variant tabular-nums">
                          {ord.date}
                        </span>
                        <span className="font-title text-[16px] font-semibold text-on-surface tabular-nums">
                          ₹{ord.grand_total.toLocaleString('en-IN')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </AppShell>
    );
  }

  // ADMIN ROLE: Corporate Tracking Hub
  const headerTabs = (
    <div
      className="grid grid-cols-4 gap-1 max-w-lg"
      role="tablist"
      aria-label="Tracking Hub Sections"
    >
      {(
        [
          { id: 'overview', label: 'Overview' },
          { id: 'stock', label: 'Stock' },
          { id: 'orders', label: 'Orders' },
          { id: 'clients', label: 'Clients' },
        ] as { id: HubTab; label: string }[]
      ).map((tab) => {
        const active = hubTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setHubTab(tab.id)}
            className={`py-2.5 text-center font-label text-[13px] font-semibold border-b-2 transition-colors ${
              active
                ? 'text-primary border-primary'
                : 'text-on-surface-variant border-transparent hover:text-on-surface'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <AppShell mode="tab" headerTabs={headerTabs}>
      <div className="flex flex-col gap-6">
        {setupPromptCard}

        {hubTab === 'overview' && (
          <div className="flex flex-col gap-6">
            {/* Critical / Out of Stock Restocking Banner */}
            {criticalStockProducts.length > 0 && (
              <section aria-label="Items needing restocking">
                <button
                  type="button"
                  onClick={() => navigate('catalogue', { stockFilter: 'needs-restock' })}
                  className="w-full text-left bg-error-container border border-error rounded-[16px] p-4 flex items-center justify-between gap-3 transition-opacity hover:opacity-95"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-[12px] bg-error text-on-error flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                        error
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <h1 className="font-title text-[16px] font-semibold text-on-error-container">
                        {criticalStockProducts.length} items need restocking
                      </h1>
                      <p className="font-body text-[14px] text-on-error-container">
                        {criticalStockProducts
                          .map((p) => `${p.name} (${p.stock_qty} left)`)
                          .join(' · ')}{' '}
                        — tap to open filtered list.
                      </p>
                    </div>
                  </div>
                  <span
                    className="material-symbols-outlined text-on-error-container text-[22px] shrink-0"
                    aria-hidden="true"
                  >
                    chevron_right
                  </span>
                </button>
              </section>
            )}

            {/* 4 Summary Cards */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-[18px] leading-[24px] font-semibold text-on-surface">
                  Operations Summary
                </h2>
                <div className="flex items-center gap-3 flex-wrap">
                  {spreadsheetId && (
                    <button
                      type="button"
                      disabled={!isOnline || isLoadingDb}
                      onClick={() => void refreshDatabase()}
                      className="inline-flex items-center gap-1 font-label text-[13px] font-semibold text-on-surface-variant hover:text-primary disabled:opacity-50"
                    >
                      <span
                        className={`material-symbols-outlined text-[16px] ${
                          isLoadingDb ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        refresh
                      </span>
                      <span>{isLoadingDb ? 'Syncing...' : 'Refresh'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate('admin-kpi')}
                    className="font-label text-[13px] font-semibold text-primary hover:underline"
                  >
                    Full KPI Dashboard →
                  </button>
                </div>
              </div>

              {loadingKpiSkeleton || (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
                  <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
                    <header className="flex items-center justify-between gap-2">
                      <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
                        Total Orders
                      </h3>
                      <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                        receipt_long
                      </span>
                    </header>
                    <div className="flex flex-col gap-0.5">
                      <p className="font-headline text-[24px] font-bold text-on-surface tabular-nums">
                        {orders.length}
                      </p>
                      <p className="font-body text-[14px] text-primary tabular-nums">
                        {pendingDispatches} packing
                      </p>
                    </div>
                  </article>

                  <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
                    <header className="flex items-center justify-between gap-2">
                      <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
                        Total Billing
                      </h3>
                      <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                        payments
                      </span>
                    </header>
                    <div className="flex flex-col gap-0.5">
                      <p className="font-headline text-[20px] sm:text-[24px] font-bold text-on-surface tabular-nums break-words">
                        ₹{todayOrderValue.toLocaleString('en-IN')}
                      </p>
                      <p className="font-body text-[14px] text-on-surface-variant tabular-nums">
                        {clients.length} active clients
                      </p>
                    </div>
                  </article>

                  <article
                    onClick={() => navigate('catalogue', { stockFilter: 'needs-restock' })}
                    className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2 cursor-pointer hover:bg-surface-container-low transition-colors"
                  >
                    <header className="flex items-center justify-between gap-2">
                      <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
                        Stock Alerts (&lt;{BUSINESS_RULES.stock.lowBelow})
                      </h3>
                      <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">
                        inventory
                      </span>
                    </header>
                    <div className="flex flex-col gap-0.5">
                      <p className="font-headline text-[24px] font-bold text-error tabular-nums">
                        {lowStockProducts.length}
                      </p>
                      <p className="font-body text-[14px] text-on-surface-variant tabular-nums">
                        {criticalStockProducts.length} critical/out · {products.length} SKUs
                      </p>
                    </div>
                  </article>

                  <article
                    onClick={() => navigate('returns-approval')}
                    className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2 cursor-pointer hover:bg-surface-container-low transition-colors"
                  >
                    <header className="flex items-center justify-between gap-2">
                      <h3 className="font-label text-[13px] font-semibold text-on-surface-variant">
                        Pending Returns
                      </h3>
                      <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">
                        assignment_return
                      </span>
                    </header>
                    <div className="flex flex-col gap-0.5">
                      <p className="font-headline text-[24px] font-bold text-on-surface tabular-nums">
                        {pendingReturnsCount}
                      </p>
                      <p className="font-body text-[14px] text-on-surface-variant tabular-nums">
                        ₹{pendingCreditTotal.toLocaleString('en-IN')} credit
                      </p>
                    </div>
                  </article>
                </div>
              )}
            </section>

            {/* Quick Actions */}
            <section className="flex flex-col gap-3">
              <h2 className="font-title text-[18px] leading-[24px] font-semibold text-on-surface">
                Quick Actions
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-w-3xl">
                <button
                  type="button"
                  onClick={() => navigate('catalogue')}
                  className="flex flex-col items-center justify-center gap-2 bg-surface-container-low border border-outline-variant text-on-surface p-3.5 rounded-[12px] font-label text-[13px] font-semibold text-center transition-colors hover:bg-surface-container"
                >
                  <span className="material-symbols-outlined text-[24px] text-primary" aria-hidden="true">
                    inventory_2
                  </span>
                  <span>Catalogue ({products.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('new-order')}
                  className="flex flex-col items-center justify-center gap-2 bg-accent text-on-accent p-3.5 rounded-[12px] font-label text-[13px] font-semibold text-center transition-opacity hover:opacity-90"
                >
                  <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                    add_shopping_cart
                  </span>
                  <span>New Order</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('restock')}
                  className="flex flex-col items-center justify-center gap-2 bg-primary text-on-primary p-3.5 rounded-[12px] font-label text-[13px] font-semibold text-center transition-opacity hover:opacity-90"
                >
                  <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                    add_box
                  </span>
                  <span>Restock Item</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('credit-return')}
                  className="flex flex-col items-center justify-center gap-2 bg-primary-container text-on-primary-container border border-outline-variant p-3.5 rounded-[12px] font-label text-[13px] font-semibold text-center transition-colors hover:bg-surface-container"
                >
                  <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                    currency_rupee
                  </span>
                  <span>Credit Return</span>
                </button>
              </div>
            </section>

            {/* Live Order Feed */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-[18px] leading-[24px] font-semibold text-on-surface">
                  Live Order Feed
                </h2>
                <button
                  type="button"
                  onClick={() => setHubTab('orders')}
                  className="font-label text-[13px] font-semibold text-primary hover:underline"
                >
                  All Orders
                </button>
              </div>

              {orders.length === 0 ? (
                <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-6 text-center">
                  <p className="font-body text-[14px] text-on-surface-variant">
                    No orders recorded in the Orders tab yet. Use New Order to create one.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {orders.slice(0, 4).map((ord) => {
                    const highValue = isHighValueOrder(ord.grand_total);
                    const marginPct = calculateMarginPercent(ord.profit, ord.subtotal);
                    return (
                      <button
                        key={ord.order_id}
                        type="button"
                        onClick={() => navigate('invoice', { orderId: ord.order_id })}
                        className="text-left bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col gap-2 hover:bg-surface-container-low transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2 w-full">
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <h3 className="font-title text-[16px] font-semibold text-on-surface truncate">
                              {clientNameFor(ord.client_id)}
                            </h3>
                            <p className="font-mono text-[13px] text-on-surface-variant">
                              {ord.order_id} · {unitsForOrder(ord.order_id)} Units
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-label text-[12px] font-medium ${statusBadgeClass(
                                ord.status
                              )}`}
                            >
                              {ord.status}
                            </span>
                            {highValue && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-accent text-on-accent font-label text-[10px] font-bold tracking-wide">
                                HIGH VALUE
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-outline-variant w-full">
                          <span className="font-body text-[13px] text-on-surface-variant tabular-nums">
                            {ord.date} · {marginPct.toFixed(1)}% margin
                          </span>
                          <span className="font-title text-[16px] font-semibold text-on-surface tabular-nums">
                            ₹{ord.grand_total.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {hubTab === 'stock' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-[18px] font-semibold text-on-surface">
                Warehouse Stock Monitor
              </h2>
              <button
                type="button"
                onClick={() => navigate('restock')}
                className="font-label text-[13px] font-semibold text-primary hover:underline"
              >
                Restock Wizard →
              </button>
            </div>
            {products.length === 0 ? (
              <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-6 text-center">
                <p className="font-body text-[14px] text-on-surface-variant">
                  No products loaded yet. Connect your Google Sheet or run Set Up Database first.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {products.map((p) => {
                  const cls = getStockClassification(p.stock_qty);
                  return (
                    <div
                      key={p.product_id}
                      onClick={() => navigate('product-detail', { productId: p.product_id })}
                      className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-surface-container-low transition-colors"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <h3 className="font-title text-[16px] font-semibold text-on-surface truncate">
                          {p.name}
                        </h3>
                        <p className="font-mono text-[13px] text-on-surface-variant">
                          {p.product_id} · {p.stock_qty} left · {p.region}
                        </p>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-full font-label text-[11px] font-bold tracking-wide tabular-nums ${cls.badgeClass}`}
                        >
                          {cls.label}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate('restock', { restockProductId: p.product_id });
                          }}
                          className="px-3 py-1.5 min-h-[38px] rounded-[8px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90"
                        >
                          Restock
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {hubTab === 'orders' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-[18px] font-semibold text-on-surface">
                Active Wholesale Orders
              </h2>
              <button
                type="button"
                onClick={() => navigate('orders')}
                className="font-label text-[13px] font-semibold text-primary hover:underline"
              >
                Open Full Orders List →
              </button>
            </div>
            {orders.length === 0 ? (
              <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-6 text-center">
                <p className="font-body text-[14px] text-on-surface-variant">
                  No orders logged in Google Sheets yet.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {orders.map((ord) => {
                  const highValue = isHighValueOrder(ord.grand_total);
                  const marginPct = calculateMarginPercent(ord.profit, ord.subtotal);
                  return (
                    <button
                      key={ord.order_id}
                      type="button"
                      onClick={() => navigate('invoice', { orderId: ord.order_id })}
                      className="text-left bg-surface border border-outline-variant rounded-[16px] p-4 flex items-center justify-between gap-3 hover:bg-surface-container-low transition-colors"
                    >
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-title text-[16px] font-semibold text-on-surface truncate">
                            {clientNameFor(ord.client_id)}
                          </h3>
                          {highValue && (
                            <span className="px-2 py-0.5 rounded-full bg-accent text-on-accent font-label text-[10px] font-bold tracking-wide shrink-0">
                              HIGH VALUE
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[13px] text-on-surface-variant">
                          {ord.order_id} · {unitsForOrder(ord.order_id)} Units · {ord.status} ·{' '}
                          {marginPct.toFixed(1)}% margin
                        </p>
                      </div>
                      <span className="font-title text-[16px] font-semibold text-primary tabular-nums shrink-0">
                        ₹{ord.grand_total.toLocaleString('en-IN')}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {hubTab === 'clients' && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-[18px] font-semibold text-on-surface">
                Wholesale Clients ({clients.length})
              </h2>
              <button
                type="button"
                onClick={() => navigate('more')}
                className="font-label text-[13px] font-semibold text-primary hover:underline"
              >
                Manage Clients →
              </button>
            </div>
            {clients.length === 0 ? (
              <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-6 text-center">
                <p className="font-body text-[14px] text-on-surface-variant">
                  No clients loaded yet. Connect your Google Sheet or run Set Up Database first.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {clients.map((cli) => (
                  <div
                    key={cli.client_id}
                    className="bg-surface border border-outline-variant rounded-[16px] p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <h3 className="font-title text-[16px] font-semibold text-on-surface truncate">
                        {cli.business_name}
                      </h3>
                      <p className="font-body text-[14px] text-on-surface-variant truncate">
                        {cli.region} · Limit ₹{cli.credit_limit.toLocaleString('en-IN')} · Due ₹
                        {cli.outstanding.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-[12px] font-medium shrink-0">
                      {cli.payment_terms}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
