import { BUSINESS_RULES, calculateMarginPercent, getStockClassification } from '../config/businessRules';
import { Order, OrderItem, Product, ReturnRequest, StockStatus, WholesaleClient, ZoneRegion } from '../types';

export type KpiDateRange = 'today' | '7d' | '30d' | 'all';
export type KpiRegionFilter = 'All' | ZoneRegion;

export interface SalesTrendPoint {
  dateKey: string;
  label: string;
  sales: number;
  ordersCount: number;
}

export interface CategorySalesEntry {
  category: string;
  sales: number;
}

export interface StockStatusBucket {
  status: StockStatus;
  label: string;
  count: number;
  color: string;
}

export interface TopProductEntry {
  product_id: string;
  name: string;
  category: string;
  qty: number;
  sales: number;
}

export interface TopClientEntry {
  client_id: string;
  business_name: string;
  region: string;
  ordersCount: number;
  sales: number;
}

export interface AdminKpiSnapshot {
  totalSalesExclGst: number;
  totalOrders: number;
  grossProfit: number;
  profitMarginPercent: number;
  averageOrderValue: number;
  stockValueAtCost: number;
  criticalItemsCount: number;
  returnsValue: number;
  approvedReturnsCount: number;
  pendingReturnsCount: number;
  outstandingCredit: number;
  clientsWithOutstandingCount: number;
  monthlySalesActual: number;
  monthlySalesTarget: number;
  monthlyProgressPercent: number;
  monthLabel: string;
  salesTrend: SalesTrendPoint[];
  categorySales: CategorySalesEntry[];
  stockStatusBuckets: StockStatusBucket[];
  totalStockSkus: number;
  topProducts: TopProductEntry[];
  topClients: TopClientEntry[];
}

function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Parses common Google Sheet date strings into a local calendar Date (at 00:00:00).
 * Supports YYYY-MM-DD, ISO timestamps, DD/MM/YYYY, DD-MM-YYYY, and generic Date strings.
 */
export function parseSheetDate(raw: string): Date | null {
  const s = (raw ?? '').trim();
  if (!s) return null;

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const d = new Date(year, month, day);
    if (d.getFullYear() === year && d.getMonth() === month && d.getDate() === day) {
      return d;
    }
  }

  const slashMatch = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (slashMatch) {
    const first = Number(slashMatch[1]);
    const second = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    // Interpret DD/MM/YYYY when first > 12 or default IN format DD/MM/YYYY
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second - 1 : second > 12 ? first - 1 : second - 1;
    const d = new Date(year, month, day);
    if (d.getFullYear() === year && d.getMonth() === month && d.getDate() === day) {
      return d;
    }
  }

  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  return null;
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function matchesDateRange(dateStr: string, range: KpiDateRange, now: Date): boolean {
  if (range === 'all') return true;
  const parsed = parseSheetDate(dateStr);
  if (!parsed) return false;

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msPerDay = 86_400_000;
  const diffDays = Math.round((todayStart.getTime() - parsed.getTime()) / msPerDay);

  if (range === 'today') return diffDays === 0;
  if (range === '7d') return diffDays >= 0 && diffDays < 7;
  if (range === '30d') return diffDays >= 0 && diffDays < 30;
  return true;
}

interface ReturnFinancials {
  salesReduction: number;
  profitReduction: number;
  unitPrice: number;
  costPrice: number;
}

function resolveReturnFinancials(
  ret: ReturnRequest,
  orderItemByOrderAndProduct: Map<string, OrderItem>,
  productById: Map<string, Product>
): ReturnFinancials {
  const orderItem = ret.order_id
    ? orderItemByOrderAndProduct.get(`${ret.order_id}::${ret.product_id}`)
    : undefined;
  const product = productById.get(ret.product_id);

  let unitPrice = 0;
  let costPrice = 0;

  if (orderItem) {
    unitPrice = orderItem.unit_price;
    costPrice = orderItem.cost_price;
  } else if (product) {
    unitPrice = product.b2b_price;
    costPrice = product.cost_price;
  } else if (ret.qty > 0 && ret.credit_amount > 0) {
    // Fallback when neither Order_Items nor Products has the SKU; assumes credit_amount is ex-GST only as last resort
    unitPrice = ret.credit_amount / ret.qty;
    costPrice = 0;
  }

  return {
    unitPrice,
    costPrice,
    salesReduction: roundMoney(ret.qty * unitPrice),
    profitReduction: roundMoney(ret.qty * (unitPrice - costPrice)),
  };
}

export function computeAdminKpiSnapshot(params: {
  orders: Order[];
  orderItems: OrderItem[];
  products: Product[];
  clients: WholesaleClient[];
  returns: ReturnRequest[];
  dateRange: KpiDateRange;
  regionFilter: KpiRegionFilter;
  now?: Date;
}): AdminKpiSnapshot {
  const {
    orders,
    orderItems,
    products,
    clients,
    returns,
    dateRange,
    regionFilter,
    now = new Date(),
  } = params;

  const clientById = new Map<string, WholesaleClient>(clients.map((c) => [c.client_id, c]));
  const productById = new Map<string, Product>(products.map((p) => [p.product_id, p]));
  const orderItemByOrderAndProduct = new Map<string, OrderItem>();
  orderItems.forEach((li) => {
    const key = `${li.order_id}::${li.product_id}`;
    if (!orderItemByOrderAndProduct.has(key)) {
      orderItemByOrderAndProduct.set(key, li);
    }
  });

  const getOrderRegion = (order: Order): ZoneRegion | undefined => {
    return clientById.get(order.client_id)?.region;
  };

  const getReturnRegion = (ret: ReturnRequest): ZoneRegion | undefined => {
    return clientById.get(ret.client_id)?.region ?? productById.get(ret.product_id)?.region;
  };

  const matchesRegion = (r: ZoneRegion | undefined): boolean => {
    if (regionFilter === 'All') return true;
    return r === regionFilter;
  };

  // Filtered Orders & Order Items
  const filteredOrders = orders.filter(
    (o) => matchesRegion(getOrderRegion(o)) && matchesDateRange(o.date, dateRange, now)
  );
  const filteredOrderIdSet = new Set(filteredOrders.map((o) => o.order_id));
  const filteredOrderItems = orderItems.filter((li) => filteredOrderIdSet.has(li.order_id));

  // Filtered Returns
  const filteredReturns = returns.filter(
    (ret) => matchesRegion(getReturnRegion(ret)) && matchesDateRange(ret.date, dateRange, now)
  );
  const approvedReturns = filteredReturns.filter(
    (ret) => ret.status.trim().toLowerCase() === 'approved'
  );
  const pendingReturns = filteredReturns.filter(
    (ret) => ret.status.trim().toLowerCase() === 'pending'
  );

  // Gross order totals (Orders.subtotal = sales excluding GST)
  const rawSalesSubtotal = filteredOrders.reduce((sum, o) => sum + o.subtotal, 0);
  const rawGrossProfit = filteredOrders.reduce((sum, o) => sum + o.profit, 0);

  // Approved return deductions:
  // sales -= qty * unit_price
  // profit -= qty * (unit_price - cost_price)
  let approvedReturnSales = 0;
  let approvedReturnProfit = 0;
  const approvedWithFinancials = approvedReturns.map((ret) => {
    const fin = resolveReturnFinancials(ret, orderItemByOrderAndProduct, productById);
    approvedReturnSales += fin.salesReduction;
    approvedReturnProfit += fin.profitReduction;
    return { ret, fin };
  });

  const totalSalesExclGst = roundMoney(rawSalesSubtotal - approvedReturnSales);
  const grossProfit = roundMoney(rawGrossProfit - approvedReturnProfit);
  const profitMarginPercent = calculateMarginPercent(grossProfit, totalSalesExclGst);
  const totalOrders = filteredOrders.length;
  const averageOrderValue = totalOrders > 0 ? roundMoney(totalSalesExclGst / totalOrders) : 0;
  const returnsValue = roundMoney(approvedReturnSales);

  // Stock KPIs (region-scoped live warehouse snapshot)
  const filteredProducts = products.filter((p) => matchesRegion(p.region));
  const stockValueAtCost = roundMoney(
    filteredProducts.reduce(
      (sum, p) => sum + Math.max(0, p.stock_qty) * Math.max(0, p.cost_price),
      0
    )
  );
  const criticalItemsCount = filteredProducts.filter(
    (p) => getStockClassification(p.stock_qty).needsRestock
  ).length;

  // Clients Outstanding Credit (region-scoped live snapshot)
  const filteredClients = clients.filter((c) => matchesRegion(c.region));
  const outstandingCredit = roundMoney(
    filteredClients.reduce((sum, c) => sum + Math.max(0, c.outstanding), 0)
  );
  const clientsWithOutstandingCount = filteredClients.filter((c) => c.outstanding > 0).length;

  // Monthly Sales vs 500,000 target (current calendar month, respecting region filter)
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const isCurrentMonth = (dateStr: string): boolean => {
    const d = parseSheetDate(dateStr);
    return Boolean(d && d.getFullYear() === currentYear && d.getMonth() === currentMonth);
  };

  const monthOrderSales = orders
    .filter((o) => matchesRegion(getOrderRegion(o)) && isCurrentMonth(o.date))
    .reduce((sum, o) => sum + o.subtotal, 0);

  const monthApprovedReturnSales = returns
    .filter(
      (r) =>
        r.status.trim().toLowerCase() === 'approved' &&
        matchesRegion(getReturnRegion(r)) &&
        isCurrentMonth(r.date)
    )
    .reduce(
      (sum, r) =>
        sum + resolveReturnFinancials(r, orderItemByOrderAndProduct, productById).salesReduction,
      0
    );

  const monthlySalesActual = roundMoney(monthOrderSales - monthApprovedReturnSales);
  const monthlySalesTarget = BUSINESS_RULES.kpi.monthlySalesTarget;
  const monthlyProgressPercent =
    monthlySalesTarget > 0
      ? Math.max(0, Math.round((monthlySalesActual / monthlySalesTarget) * 1000) / 10)
      : 0;
  const monthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  // 1. Sales Trend (daily line chart)
  const trendMap = new Map<string, { dateObj: Date; sales: number; ordersCount: number }>();
  filteredOrders.forEach((o) => {
    const parsed = parseSheetDate(o.date);
    if (!parsed) return;
    const key = toDateKey(parsed);
    const prev = trendMap.get(key) ?? { dateObj: parsed, sales: 0, ordersCount: 0 };
    prev.sales += o.subtotal;
    prev.ordersCount += 1;
    trendMap.set(key, prev);
  });
  approvedWithFinancials.forEach(({ ret, fin }) => {
    const parsed = parseSheetDate(ret.date);
    if (!parsed) return;
    const key = toDateKey(parsed);
    const prev = trendMap.get(key) ?? { dateObj: parsed, sales: 0, ordersCount: 0 };
    prev.sales -= fin.salesReduction;
    trendMap.set(key, prev);
  });

  const salesTrend: SalesTrendPoint[] = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, entry]) => ({
      dateKey,
      label: formatShortDate(entry.dateObj),
      sales: roundMoney(entry.sales),
      ordersCount: entry.ordersCount,
    }));

  // 2. Sales by Category (bar chart)
  const categoryMap = new Map<string, number>();
  filteredOrderItems.forEach((li) => {
    const cat = productById.get(li.product_id)?.category?.trim() || 'Other';
    categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + li.line_total);
  });
  approvedWithFinancials.forEach(({ ret, fin }) => {
    const cat = productById.get(ret.product_id)?.category?.trim() || 'Other';
    categoryMap.set(cat, (categoryMap.get(cat) ?? 0) - fin.salesReduction);
  });

  const categorySales: CategorySalesEntry[] = Array.from(categoryMap.entries())
    .map(([category, sales]) => ({ category, sales: roundMoney(sales) }))
    .filter((entry) => entry.sales > 0)
    .sort((a, b) => b.sales - a.sales);

  // 3. Stock Status Donut
  const statusCounts: Record<StockStatus, number> = {
    ok: 0,
    low: 0,
    critical: 0,
    'out-of-stock': 0,
  };
  filteredProducts.forEach((p) => {
    const cls = getStockClassification(p.stock_qty);
    statusCounts[cls.status] += 1;
  });

  const stockStatusBuckets: StockStatusBucket[] = [
    { status: 'ok', label: 'OK (25+)', count: statusCounts.ok, color: '#0B6E4F' },
    { status: 'low', label: 'Low (10–24)', count: statusCounts.low, color: '#F28C28' },
    { status: 'critical', label: 'Critical (1–9)', count: statusCounts.critical, color: '#BA1A1A' },
    {
      status: 'out-of-stock',
      label: 'Out of Stock (0)',
      count: statusCounts['out-of-stock'],
      color: '#6B0F0F',
    },
  ];

  // 4. Top 5 Products
  const productAgg = new Map<string, { qty: number; sales: number }>();
  filteredOrderItems.forEach((li) => {
    const prev = productAgg.get(li.product_id) ?? { qty: 0, sales: 0 };
    prev.qty += li.qty;
    prev.sales += li.line_total;
    productAgg.set(li.product_id, prev);
  });
  approvedWithFinancials.forEach(({ ret, fin }) => {
    const prev = productAgg.get(ret.product_id) ?? { qty: 0, sales: 0 };
    prev.qty -= ret.qty;
    prev.sales -= fin.salesReduction;
    productAgg.set(ret.product_id, prev);
  });

  const topProducts: TopProductEntry[] = Array.from(productAgg.entries())
    .map(([productId, agg]) => {
      const prod = productById.get(productId);
      return {
        product_id: productId,
        name: prod?.name ?? productId,
        category: prod?.category ?? 'Other',
        qty: Math.max(0, agg.qty),
        sales: roundMoney(agg.sales),
      };
    })
    .filter((entry) => entry.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 5);

  // 5. Top 5 Clients
  const clientAgg = new Map<string, { ordersCount: number; sales: number }>();
  filteredOrders.forEach((o) => {
    const prev = clientAgg.get(o.client_id) ?? { ordersCount: 0, sales: 0 };
    prev.ordersCount += 1;
    prev.sales += o.subtotal;
    clientAgg.set(o.client_id, prev);
  });
  approvedWithFinancials.forEach(({ ret, fin }) => {
    const prev = clientAgg.get(ret.client_id) ?? { ordersCount: 0, sales: 0 };
    prev.sales -= fin.salesReduction;
    clientAgg.set(ret.client_id, prev);
  });

  const topClients: TopClientEntry[] = Array.from(clientAgg.entries())
    .map(([clientId, agg]) => {
      const cli = clientById.get(clientId);
      return {
        client_id: clientId,
        business_name: cli?.business_name ?? clientId,
        region: cli?.region ?? 'South',
        ordersCount: agg.ordersCount,
        sales: roundMoney(agg.sales),
      };
    })
    .filter((entry) => entry.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 5);

  return {
    totalSalesExclGst,
    totalOrders,
    grossProfit,
    profitMarginPercent,
    averageOrderValue,
    stockValueAtCost,
    criticalItemsCount,
    returnsValue,
    approvedReturnsCount: approvedReturns.length,
    pendingReturnsCount: pendingReturns.length,
    outstandingCredit,
    clientsWithOutstandingCount,
    monthlySalesActual,
    monthlySalesTarget,
    monthlyProgressPercent,
    monthLabel,
    salesTrend,
    categorySales,
    stockStatusBuckets,
    totalStockSkus: filteredProducts.length,
    topProducts,
    topClients,
  };
}
