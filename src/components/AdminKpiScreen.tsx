import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import {
  computeAdminKpiSnapshot,
  KpiDateRange,
  KpiRegionFilter,
} from '../lib/kpiMetrics';
import { BUSINESS_RULES } from '../config/businessRules';
import { CatalogueStockFilter } from '../types';

const DATE_RANGE_OPTIONS: { id: KpiDateRange; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'all', label: 'All' },
];

const REGION_OPTIONS: { id: KpiRegionFilter; label: string }[] = [
  { id: 'All', label: 'All Regions' },
  { id: 'North', label: 'North' },
  { id: 'South', label: 'South' },
  { id: 'West', label: 'West' },
];

function formatInr(value: number, showDecimals = false): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  });
  return value < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

function formatCompactInr(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function EmptyChartState({ heightClass = 'h-56' }: { heightClass?: string }) {
  return (
    <div
      className={`${heightClass} w-full rounded-[12px] bg-surface-container-low/70 border border-dashed border-outline-variant flex items-center justify-center p-4 text-center`}
    >
      <span className="font-body text-[14px] font-medium text-on-surface-variant">
        No data yet
      </span>
    </div>
  );
}

export function AdminKpiScreen() {
  const {
    role,
    orders,
    orderItems,
    products,
    clients,
    returns,
    spreadsheetId,
    isOnline,
    isLoadingDb,
    refreshDatabase,
    navigate,
  } = useApp();

  const [dateRange, setDateRange] = useState<KpiDateRange>('all');
  const [regionFilter, setRegionFilter] = useState<KpiRegionFilter>('All');
  const [activeTrendIdx, setActiveTrendIdx] = useState<number | null>(null);
  const [activeCatIdx, setActiveCatIdx] = useState<number | null>(null);

  const kpi = useMemo(
    () =>
      computeAdminKpiSnapshot({
        orders,
        orderItems,
        products,
        clients,
        returns,
        dateRange,
        regionFilter,
      }),
    [orders, orderItems, products, clients, returns, dateRange, regionFilter]
  );

  if (role !== 'admin') {
    return (
      <AppShell mode="contextual" title="KPI Dashboard">
        <div className="bg-error-container border border-error/40 text-on-error-container rounded-[16px] p-8 text-center flex flex-col items-center gap-2 max-w-lg mx-auto">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            block
          </span>
          <p className="font-title text-[16px] font-semibold">Access denied</p>
          <p className="font-body text-[14px]">
            KPI analytics, cost prices, profit, and margin data are restricted to Admin users.
          </p>
        </div>
      </AppShell>
    );
  }

  // Monthly target calculations
  const monthlyBarPct = Math.min(100, Math.max(0, kpi.monthlyProgressPercent));
  const monthlyRemaining = Math.max(0, kpi.monthlySalesTarget - kpi.monthlySalesActual);
  const monthlySurplus = Math.max(0, kpi.monthlySalesActual - kpi.monthlySalesTarget);

  // Line Chart SVG Geometry (Sales Trend)
  const lineWidth = 600;
  const lineHeight = 220;
  const linePad = { top: 18, right: 16, bottom: 32, left: 54 };
  const lineInnerW = lineWidth - linePad.left - linePad.right;
  const lineInnerH = lineHeight - linePad.top - linePad.bottom;

  const trendValues = kpi.salesTrend.map((p) => p.sales);
  const maxTrendVal = Math.max(1, ...trendValues);
  const minTrendVal = Math.min(0, ...trendValues);
  const trendSpan = Math.max(1, maxTrendVal - minTrendVal);

  const trendCoords = kpi.salesTrend.map((pt, idx) => {
    const x =
      kpi.salesTrend.length === 1
        ? linePad.left + lineInnerW / 2
        : linePad.left + (idx / (kpi.salesTrend.length - 1)) * lineInnerW;
    const y = linePad.top + ((maxTrendVal - pt.sales) / trendSpan) * lineInnerH;
    return { ...pt, x, y };
  });

  const polylinePoints = trendCoords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const baselineY = linePad.top + ((maxTrendVal - 0) / trendSpan) * lineInnerH;
  const areaPoints =
    trendCoords.length > 1
      ? `${trendCoords[0].x.toFixed(1)},${baselineY.toFixed(1)} ${polylinePoints} ${trendCoords[
          trendCoords.length - 1
        ].x.toFixed(1)},${baselineY.toFixed(1)}`
      : '';

  const selectedTrendPoint =
    activeTrendIdx !== null && trendCoords[activeTrendIdx]
      ? trendCoords[activeTrendIdx]
      : trendCoords.length > 0
      ? trendCoords[trendCoords.length - 1]
      : null;

  // Bar Chart SVG Geometry (Sales by Category)
  const barWidth = 620;
  const barHeight = 230;
  const barPad = { top: 24, right: 16, bottom: 44, left: 54 };
  const barInnerW = barWidth - barPad.left - barPad.right;
  const barInnerH = barHeight - barPad.top - barPad.bottom;
  const maxCatSales = Math.max(1, ...kpi.categorySales.map((c) => Math.max(0, c.sales)));
  const barCount = Math.max(1, kpi.categorySales.length);
  const barSlotW = barInnerW / barCount;
  const rectWidth = Math.min(54, Math.max(18, barSlotW * 0.56));

  // Donut Chart Geometry (Stock Status)
  const donutSize = 168;
  const donutRadius = 60;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let runningDashOffset = 0;

  const openStockCatalogue = (statusFilter: CatalogueStockFilter) => {
    navigate('catalogue', { stockFilter: statusFilter });
  };

  const maxTopProductSales = Math.max(1, ...kpi.topProducts.map((p) => p.sales));
  const maxTopClientSales = Math.max(1, ...kpi.topClients.map((c) => c.sales));

  return (
    <AppShell
      mode="contextual"
      title="KPI Dashboard"
      subtitle="Live Google Sheets Analytics · Admin"
    >
      <div className="flex flex-col gap-5">
        {/* Filter Bar: Date Range & Region + Refresh */}
        <section
          aria-label="Dashboard Filters"
          className="bg-surface border border-outline-variant rounded-[16px] p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
            {/* Date Range Segmented Buttons */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <span className="font-label text-[12px] font-semibold text-on-surface-variant whitespace-nowrap mr-1">
                Period
              </span>
              <div
                className="inline-flex items-center gap-1 p-1 bg-surface-container rounded-[10px] overflow-x-auto max-w-full"
                role="group"
                aria-label="Date range filter"
              >
                {DATE_RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={dateRange === opt.id}
                    onClick={() => {
                      setDateRange(opt.id);
                      setActiveTrendIdx(null);
                      setActiveCatIdx(null);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-[8px] font-label text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      dateRange === opt.id
                        ? 'bg-primary text-on-primary shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Region Filter */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <span className="font-label text-[12px] font-semibold text-on-surface-variant whitespace-nowrap mr-1">
                Region
              </span>
              <div
                className="inline-flex items-center gap-1 p-1 bg-surface-container rounded-[10px] overflow-x-auto max-w-full"
                role="group"
                aria-label="Region filter"
              >
                {REGION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={regionFilter === opt.id}
                    onClick={() => {
                      setRegionFilter(opt.id);
                      setActiveTrendIdx(null);
                      setActiveCatIdx(null);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-[8px] font-label text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      regionFilter === opt.id
                        ? 'bg-surface text-primary shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {spreadsheetId && (
            <button
              type="button"
              disabled={!isOnline || isLoadingDb}
              onClick={() => void refreshDatabase()}
              className="self-start lg:self-auto inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 rounded-[10px] bg-surface-container-low border border-outline-variant text-on-surface font-label text-[13px] font-semibold whitespace-nowrap shrink-0 hover:bg-surface-container transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span
                className={`material-symbols-outlined text-[18px] text-primary ${
                  isLoadingDb ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              >
                refresh
              </span>
              <span>{isLoadingDb ? 'Refreshing...' : 'Refresh Data'}</span>
            </button>
          )}
        </section>

        {/* Monthly Sales Target Progress Bar (₹5,00,000) */}
        <section
          aria-label="Monthly Sales Target"
          className="bg-surface border border-outline-variant rounded-[16px] p-4 sm:p-5 flex flex-col gap-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-title text-[16px] font-semibold text-on-surface">
                Monthly Sales Target
              </h2>
              <p className="font-body text-[13px] text-on-surface-variant">
                {kpi.monthLabel} · {regionFilter === 'All' ? 'All Regions' : `${regionFilter} Region`} · Net of approved returns
              </p>
            </div>
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="font-headline text-[22px] sm:text-[24px] font-bold text-primary">
                {formatInr(kpi.monthlySalesActual)}
              </span>
              <span className="font-body text-[13px] text-on-surface-variant">
                / {formatInr(kpi.monthlySalesTarget)} ({kpi.monthlyProgressPercent.toFixed(1)}%)
              </span>
            </div>
          </div>

          <div
            role="progressbar"
            aria-valuenow={Math.round(kpi.monthlyProgressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Monthly sales progress toward 500,000 target"
            className="w-full h-3 rounded-full bg-surface-container overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${monthlyBarPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[12px] font-label text-on-surface-variant tabular-nums">
            <span>
              {monthlySurplus > 0
                ? `Target exceeded by ${formatInr(monthlySurplus)}`
                : `${formatInr(monthlyRemaining)} remaining to reach ${formatInr(kpi.monthlySalesTarget)}`}
            </span>
            <span className="font-mono font-semibold text-on-surface">
              {kpi.monthlyProgressPercent.toFixed(1)}%
            </span>
          </div>
        </section>

        {/* 9 Live KPI Cards */}
        <section
          aria-label="Key Performance Metrics"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-stretch"
        >
          {/* 1. Total Sales (excluding GST) */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface-variant">
              Total Sales (excl. GST)
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-headline text-[22px] sm:text-[24px] font-bold text-primary tabular-nums truncate">
                {formatInr(kpi.totalSalesExclGst)}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                {kpi.returnsValue > 0
                  ? `Net after ${formatInr(kpi.returnsValue)} approved returns`
                  : 'Subtotal before GST'}
              </span>
            </div>
          </article>

          {/* 2. Total Orders */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface-variant">
              Total Orders
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-headline text-[22px] sm:text-[24px] font-bold text-on-surface tabular-nums">
                {kpi.totalOrders.toLocaleString('en-IN')}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant">
                {DATE_RANGE_OPTIONS.find((d) => d.id === dateRange)?.label} ·{' '}
                {regionFilter === 'All' ? 'All Regions' : `${regionFilter} Region`}
              </span>
            </div>
          </article>

          {/* 3. Gross Profit */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface-variant">
              Gross Profit
            </span>
            <div className="flex flex-col gap-0.5">
              <span
                className={`font-headline text-[22px] sm:text-[24px] font-bold tabular-nums truncate ${
                  kpi.grossProfit < 0 ? 'text-error' : 'text-on-surface'
                }`}
              >
                {formatInr(kpi.grossProfit)}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant">
                Net after approved return margin reversal
              </span>
            </div>
          </article>

          {/* 4. Profit Margin % */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface-variant">
              Profit Margin %
            </span>
            <div className="flex flex-col gap-0.5">
              <span
                className={`font-headline text-[22px] sm:text-[24px] font-bold tabular-nums ${
                  kpi.profitMarginPercent < 0 ? 'text-error' : 'text-primary'
                }`}
              >
                {kpi.profitMarginPercent.toFixed(1)}%
              </span>
              <span className="font-label text-[12px] text-on-surface-variant">
                Gross profit ÷ net sales (excl. GST)
              </span>
            </div>
          </article>

          {/* 5. Average Order Value */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface-variant">
              Average Order Value
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-headline text-[22px] sm:text-[24px] font-bold text-on-surface tabular-nums truncate">
                {formatInr(kpi.averageOrderValue)}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                {kpi.totalOrders > 0
                  ? `Across ${kpi.totalOrders} wholesale orders`
                  : 'No orders in selected range'}
              </span>
            </div>
          </article>

          {/* 6. Stock Value at cost */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface-variant">
              Stock Value at Cost
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-headline text-[22px] sm:text-[24px] font-bold text-on-surface tabular-nums truncate">
                {formatInr(kpi.stockValueAtCost)}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                {kpi.totalStockSkus} warehouse SKUs ({regionFilter === 'All' ? 'All Regions' : regionFilter})
              </span>
            </div>
          </article>

          {/* 7. Critical Items */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-[13px] font-semibold text-on-surface-variant">
                Critical Items
              </span>
              {kpi.criticalItemsCount > 0 && (
                <button
                  type="button"
                  onClick={() => openStockCatalogue('needs-restock')}
                  className="font-label text-[12px] font-semibold text-primary hover:underline whitespace-nowrap"
                >
                  Restock list
                </button>
              )}
            </div>
            <div className="flex flex-col gap-0.5">
              <span
                className={`font-headline text-[22px] sm:text-[24px] font-bold tabular-nums ${
                  kpi.criticalItemsCount > 0 ? 'text-error' : 'text-primary'
                }`}
              >
                {kpi.criticalItemsCount}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant">
                SKUs below {BUSINESS_RULES.stock.criticalBelow} units or out of stock
              </span>
            </div>
          </article>

          {/* 8. Returns Value */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-[13px] font-semibold text-on-surface-variant">
                Returns Value
              </span>
              {kpi.pendingReturnsCount > 0 && (
                <button
                  type="button"
                  onClick={() => navigate('returns-approval')}
                  className="font-label text-[12px] font-semibold text-primary hover:underline whitespace-nowrap"
                >
                  Review ({kpi.pendingReturnsCount})
                </button>
              )}
            </div>
            <div className="flex flex-col gap-0.5">
              <span
                className={`font-headline text-[22px] sm:text-[24px] font-bold tabular-nums truncate ${
                  kpi.returnsValue > 0 ? 'text-warning' : 'text-on-surface'
                }`}
              >
                {formatInr(kpi.returnsValue)}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                {kpi.approvedReturnsCount} approved · {kpi.pendingReturnsCount} pending
              </span>
            </div>
          </article>

          {/* 9. Outstanding Credit */}
          <article className="bg-surface border border-outline-variant rounded-[16px] p-4 flex flex-col justify-between gap-2">
            <span className="font-label text-[13px] font-semibold text-on-surface-variant">
              Outstanding Credit
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="font-headline text-[22px] sm:text-[24px] font-bold text-on-surface tabular-nums truncate">
                {formatInr(kpi.outstandingCredit)}
              </span>
              <span className="font-label text-[12px] text-on-surface-variant tabular-nums">
                Open balance across {kpi.clientsWithOutstandingCount}{' '}
                {kpi.clientsWithOutstandingCount === 1 ? 'client' : 'clients'}
              </span>
            </div>
          </article>
        </section>

        {/* Row 1 of Charts: Sales Trend (Line) & Stock Status (Donut) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Chart 1: Sales Trend (Line Chart) */}
          <section className="lg:col-span-7 bg-surface border border-outline-variant rounded-[16px] p-4 sm:p-5 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
              <div>
                <h2 className="font-title text-[16px] font-semibold text-on-surface">
                  Sales Trend
                </h2>
                <p className="font-body text-[12px] text-on-surface-variant">
                  Daily net sales excluding GST (after approved returns)
                </p>
              </div>
              {selectedTrendPoint && (
                <div className="font-mono text-[12px] font-semibold text-primary tabular-nums">
                  {selectedTrendPoint.label} · {formatInr(selectedTrendPoint.sales)} (
                  {selectedTrendPoint.ordersCount}{' '}
                  {selectedTrendPoint.ordersCount === 1 ? 'order' : 'orders'})
                </div>
              )}
            </div>

            {kpi.salesTrend.length === 0 ? (
              <EmptyChartState heightClass="h-56" />
            ) : (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${lineWidth} ${lineHeight}`}
                  className="w-full h-56 min-w-[320px] select-none"
                  role="img"
                  aria-label="Sales trend line chart"
                >
                  <defs>
                    <linearGradient id="kpi-trend-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0B6E4F" stopOpacity="0.18" />
                      <stop offset="100%" stopColor="#0B6E4F" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Gridlines & Y Labels */}
                  {[0, 0.5, 1].map((fraction) => {
                    const val = minTrendVal + fraction * trendSpan;
                    const yPos = linePad.top + (1 - fraction) * lineInnerH;
                    return (
                      <g key={fraction}>
                        <line
                          x1={linePad.left}
                          x2={lineWidth - linePad.right}
                          y1={yPos}
                          y2={yPos}
                          stroke="#DDE4DF"
                          strokeWidth="1"
                          strokeDasharray={fraction === 0 ? undefined : '4 4'}
                        />
                        <text
                          x={linePad.left - 8}
                          y={yPos + 4}
                          textAnchor="end"
                          fill="#414845"
                          fontSize="11"
                          fontFamily="Source Code Pro, monospace"
                        >
                          {formatCompactInr(val)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Area under curve */}
                  {areaPoints && <polygon points={areaPoints} fill="url(#kpi-trend-fill)" />}

                  {/* Trend polyline */}
                  {trendCoords.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#0B6E4F"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polylinePoints}
                    />
                  )}

                  {/* Data points + X-axis labels */}
                  {trendCoords.map((pt, idx) => {
                    const isSelected = selectedTrendPoint?.dateKey === pt.dateKey;
                    const showLabel =
                      trendCoords.length <= 7 ||
                      idx === 0 ||
                      idx === trendCoords.length - 1 ||
                      idx % Math.ceil(trendCoords.length / 5) === 0;

                    return (
                      <g key={pt.dateKey}>
                        {showLabel && (
                          <text
                            x={pt.x}
                            y={lineHeight - 8}
                            textAnchor="middle"
                            fill="#414845"
                            fontSize="11"
                            fontFamily="Instrument Sans, sans-serif"
                          >
                            {pt.label}
                          </text>
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isSelected ? 5.5 : 4}
                          fill={isSelected ? '#F28C28' : '#0B6E4F'}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                          className="cursor-pointer"
                          onMouseEnter={() => setActiveTrendIdx(idx)}
                          onClick={() => setActiveTrendIdx(idx)}
                        >
                          <title>{`${pt.label}: ${formatInr(pt.sales)} (${pt.ordersCount} orders)`}</title>
                        </circle>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </section>

          {/* Chart 2: Stock Status (Donut Chart) */}
          <section className="lg:col-span-5 bg-surface border border-outline-variant rounded-[16px] p-4 sm:p-5 flex flex-col gap-4">
            <div>
              <h2 className="font-title text-[16px] font-semibold text-on-surface">
                Stock Status
              </h2>
              <p className="font-body text-[12px] text-on-surface-variant">
                Live warehouse SKUs by inventory threshold
              </p>
            </div>

            {kpi.totalStockSkus === 0 ? (
              <EmptyChartState heightClass="h-56" />
            ) : (
              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5 my-auto">
                <div className="relative shrink-0 flex items-center justify-center">
                  <svg
                    width={donutSize}
                    height={donutSize}
                    viewBox={`0 0 ${donutSize} ${donutSize}`}
                    role="img"
                    aria-label="Stock status donut chart"
                  >
                    <circle
                      cx={donutSize / 2}
                      cy={donutSize / 2}
                      r={donutRadius}
                      fill="none"
                      stroke="#ECF2ED"
                      strokeWidth="22"
                    />
                    {kpi.stockStatusBuckets.map((bucket) => {
                      if (bucket.count <= 0) return null;
                      const segLength =
                        (bucket.count / kpi.totalStockSkus) * donutCircumference;
                      const dashArray = `${segLength} ${donutCircumference - segLength}`;
                      const dashOffset = -runningDashOffset;
                      runningDashOffset += segLength;
                      return (
                        <circle
                          key={bucket.status}
                          cx={donutSize / 2}
                          cy={donutSize / 2}
                          r={donutRadius}
                          fill="none"
                          stroke={bucket.color}
                          strokeWidth="22"
                          strokeDasharray={dashArray}
                          strokeDashoffset={dashOffset}
                          transform={`rotate(-90 ${donutSize / 2} ${donutSize / 2})`}
                          className="cursor-pointer transition-opacity hover:opacity-85"
                          onClick={() => openStockCatalogue(bucket.status)}
                        >
                          <title>{`${bucket.label}: ${bucket.count} SKUs`}</title>
                        </circle>
                      );
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="font-headline text-[24px] font-bold text-on-surface tabular-nums leading-none">
                      {kpi.totalStockSkus}
                    </span>
                    <span className="font-label text-[11px] text-on-surface-variant mt-1">
                      Total SKUs
                    </span>
                  </div>
                </div>

                <div className="w-full flex-1 flex flex-col gap-1.5">
                  {kpi.stockStatusBuckets.map((bucket) => {
                    const pct =
                      kpi.totalStockSkus > 0
                        ? Math.round((bucket.count / kpi.totalStockSkus) * 100)
                        : 0;
                    return (
                      <button
                        key={bucket.status}
                        type="button"
                        onClick={() => openStockCatalogue(bucket.status)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] hover:bg-surface-container-low transition-colors text-left"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-[3px] shrink-0"
                            style={{ backgroundColor: bucket.color }}
                            aria-hidden="true"
                          />
                          <span className="font-label text-[13px] font-medium text-on-surface truncate">
                            {bucket.label}
                          </span>
                        </div>
                        <span className="font-mono text-[12px] font-semibold text-on-surface tabular-nums shrink-0">
                          {bucket.count} ({pct}%)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Row 2 of Charts: Sales by Category (Bar Chart) */}
        <section className="bg-surface border border-outline-variant rounded-[16px] p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
            <div>
              <h2 className="font-title text-[16px] font-semibold text-on-surface">
                Sales by Category
              </h2>
              <p className="font-body text-[12px] text-on-surface-variant">
                Net product category revenue excluding GST
              </p>
            </div>
            {activeCatIdx !== null && kpi.categorySales[activeCatIdx] && (
              <div className="font-mono text-[12px] font-semibold text-primary tabular-nums">
                {kpi.categorySales[activeCatIdx].category} ·{' '}
                {formatInr(kpi.categorySales[activeCatIdx].sales)}
              </div>
            )}
          </div>

          {kpi.categorySales.length === 0 ? (
            <EmptyChartState heightClass="h-56" />
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${barWidth} ${barHeight}`}
                className="w-full h-60 min-w-[340px] select-none"
                role="img"
                aria-label="Sales by category bar chart"
              >
                {[0, 0.5, 1].map((fraction) => {
                  const val = fraction * maxCatSales;
                  const yPos = barPad.top + (1 - fraction) * barInnerH;
                  return (
                    <g key={fraction}>
                      <line
                        x1={barPad.left}
                        x2={barWidth - barPad.right}
                        y1={yPos}
                        y2={yPos}
                        stroke="#DDE4DF"
                        strokeWidth="1"
                        strokeDasharray={fraction === 0 ? undefined : '4 4'}
                      />
                      <text
                        x={barPad.left - 8}
                        y={yPos + 4}
                        textAnchor="end"
                        fill="#414845"
                        fontSize="11"
                        fontFamily="Source Code Pro, monospace"
                      >
                        {formatCompactInr(val)}
                      </text>
                    </g>
                  );
                })}

                {kpi.categorySales.map((cat, idx) => {
                  const val = Math.max(0, cat.sales);
                  const rectH = Math.max(2, (val / maxCatSales) * barInnerH);
                  const x = barPad.left + idx * barSlotW + (barSlotW - rectWidth) / 2;
                  const y = barPad.top + barInnerH - rectH;
                  const isActive = activeCatIdx === idx;
                  const maxChars = Math.max(6, Math.min(16, Math.floor(barSlotW / 7)));
                  const shortLabel =
                    cat.category.length > maxChars
                      ? `${cat.category.slice(0, maxChars - 1)}…`
                      : cat.category;

                  return (
                    <g
                      key={cat.category}
                      className="cursor-pointer"
                      onMouseEnter={() => setActiveCatIdx(idx)}
                      onClick={() => setActiveCatIdx(idx)}
                    >
                      <rect
                        x={x}
                        y={y}
                        width={rectWidth}
                        height={rectH}
                        rx="6"
                        fill={isActive ? '#F28C28' : '#0B6E4F'}
                      >
                        <title>{`${cat.category}: ${formatInr(cat.sales)}`}</title>
                      </rect>
                      <text
                        x={x + rectWidth / 2}
                        y={Math.max(12, y - 6)}
                        textAnchor="middle"
                        fill="#161D1A"
                        fontSize="11"
                        fontWeight="600"
                        fontFamily="Source Code Pro, monospace"
                      >
                        {formatCompactInr(cat.sales)}
                      </text>
                      <text
                        x={x + rectWidth / 2}
                        y={barHeight - 16}
                        textAnchor="middle"
                        fill="#414845"
                        fontSize="11"
                        fontFamily="Instrument Sans, sans-serif"
                      >
                        {shortLabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        {/* Row 3 of Charts: Top 5 Products & Top 5 Clients */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Chart 4: Top 5 Products */}
          <section className="bg-surface border border-outline-variant rounded-[16px] p-4 sm:p-5 flex flex-col gap-3">
            <div>
              <h2 className="font-title text-[16px] font-semibold text-on-surface">
                Top 5 Products
              </h2>
              <p className="font-body text-[12px] text-on-surface-variant">
                Highest net revenue SKUs in selected period
              </p>
            </div>

            {kpi.topProducts.length === 0 ? (
              <EmptyChartState heightClass="h-48" />
            ) : (
              <div className="flex flex-col gap-3">
                {kpi.topProducts.map((prod, idx) => {
                  const pct = Math.max(4, Math.round((prod.sales / maxTopProductSales) * 100));
                  return (
                    <button
                      key={prod.product_id}
                      type="button"
                      onClick={() => navigate('product-detail', { productId: prod.product_id })}
                      className="w-full text-left flex flex-col gap-1.5 group"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="font-mono text-[12px] font-semibold text-on-surface-variant shrink-0">
                            0{idx + 1}.
                          </span>
                          <span className="font-label text-[13px] font-semibold text-on-surface group-hover:text-primary transition-colors truncate">
                            {prod.name}
                          </span>
                          <span className="font-label text-[12px] text-on-surface-variant shrink-0 hidden sm:inline">
                            · {prod.qty} units
                          </span>
                        </div>
                        <span className="font-mono text-[13px] font-semibold text-primary tabular-nums shrink-0">
                          {formatInr(prod.sales)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Chart 5: Top 5 Clients */}
          <section className="bg-surface border border-outline-variant rounded-[16px] p-4 sm:p-5 flex flex-col gap-3">
            <div>
              <h2 className="font-title text-[16px] font-semibold text-on-surface">
                Top 5 Clients
              </h2>
              <p className="font-body text-[12px] text-on-surface-variant">
                Highest net sales wholesale accounts
              </p>
            </div>

            {kpi.topClients.length === 0 ? (
              <EmptyChartState heightClass="h-48" />
            ) : (
              <div className="flex flex-col gap-3">
                {kpi.topClients.map((cli, idx) => {
                  const pct = Math.max(4, Math.round((cli.sales / maxTopClientSales) * 100));
                  return (
                    <div key={cli.client_id} className="flex flex-col gap-1.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="font-mono text-[12px] font-semibold text-on-surface-variant shrink-0">
                            0{idx + 1}.
                          </span>
                          <span className="font-label text-[13px] font-semibold text-on-surface truncate">
                            {cli.business_name}
                          </span>
                          <span className="font-label text-[12px] text-on-surface-variant shrink-0 hidden sm:inline">
                            · {cli.region} · {cli.ordersCount}{' '}
                            {cli.ordersCount === 1 ? 'order' : 'orders'}
                          </span>
                        </div>
                        <span className="font-mono text-[13px] font-semibold text-primary tabular-nums shrink-0">
                          {formatInr(cli.sales)}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
