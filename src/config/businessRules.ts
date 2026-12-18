import { StockStatus } from '../types';

/**
 * Centralized business rule thresholds for Happy Mart.
 * Edit these values to adjust stock alerts, order badges, and form limits app-wide.
 */
export const BUSINESS_RULES = {
  stock: {
    /** stock_qty <= 0 => "OUT OF STOCK" */
    outOfStockMax: 0,
    /** stock_qty < 10 => "CRITICAL STATUS" */
    criticalBelow: 10,
    /** stock_qty < 25 => "LOW", otherwise "OK" */
    lowBelow: 25,
  },
  order: {
    /** grand_total >= 50000 => "HIGH VALUE" */
    highValueMinGrandTotal: 50000,
  },
  restock: {
    minQty: 1,
    maxQty: 10000,
  },
  kpi: {
    /** Monthly net sales (excluding GST) target */
    monthlySalesTarget: 500000,
  },
} as const;

export type StockLabel = 'OUT OF STOCK' | 'CRITICAL STATUS' | 'LOW' | 'OK';

export interface StockClassification {
  status: StockStatus;
  label: StockLabel;
  needsRestock: boolean;
  /** Soft pill/badge classes for cards and lists */
  badgeClass: string;
  /** High-contrast solid badge classes for image overlays */
  solidBadgeClass: string;
  /** Text emphasis color class */
  textClass: string;
  /** Progress bar fill color class */
  barClass: string;
}

export function getStockClassification(stockQty: number): StockClassification {
  if (stockQty <= BUSINESS_RULES.stock.outOfStockMax) {
    return {
      status: 'out-of-stock',
      label: 'OUT OF STOCK',
      needsRestock: true,
      badgeClass: 'bg-[#6B0F0F] text-white border border-[#4A0808]',
      solidBadgeClass: 'bg-[#6B0F0F] text-white',
      textClass: 'text-[#6B0F0F] font-semibold',
      barClass: 'bg-[#6B0F0F]',
    };
  }

  if (stockQty < BUSINESS_RULES.stock.criticalBelow) {
    return {
      status: 'critical',
      label: 'CRITICAL STATUS',
      needsRestock: true,
      badgeClass: 'bg-error-container text-error border border-error/30',
      solidBadgeClass: 'bg-error text-on-error',
      textClass: 'text-error font-semibold',
      barClass: 'bg-error',
    };
  }

  if (stockQty < BUSINESS_RULES.stock.lowBelow) {
    return {
      status: 'low',
      label: 'LOW',
      needsRestock: false,
      badgeClass: 'bg-accent-container text-warning border border-accent/40',
      solidBadgeClass: 'bg-accent text-on-accent',
      textClass: 'text-warning font-semibold',
      barClass: 'bg-accent',
    };
  }

  return {
    status: 'ok',
    label: 'OK',
    needsRestock: false,
    badgeClass: 'bg-primary-container text-primary border border-primary/20',
    solidBadgeClass: 'bg-primary text-on-primary',
    textClass: 'text-primary',
    barClass: 'bg-primary',
  };
}

export function isRestockNeeded(stockQty: number): boolean {
  return getStockClassification(stockQty).needsRestock;
}

export function isHighValueOrder(grandTotal: number): boolean {
  return grandTotal >= BUSINESS_RULES.order.highValueMinGrandTotal;
}

/**
 * Margin % = (profit / subtotal) * 100
 */
export function calculateMarginPercent(profit: number, subtotal: number): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0 || !Number.isFinite(profit)) {
    return 0;
  }
  return Math.round((profit / subtotal) * 1000) / 10;
}

export const RETURN_REASONS = ['Damaged', 'Wrong Item', 'Expired', 'Excess'] as const;

/**
 * Only Wrong Item and Excess returns add units back to sellable warehouse stock on approval.
 * Damaged and Expired returns MUST NOT be restocked.
 */
export function isRestockableReturnReason(reason: string): boolean {
  const norm = reason.trim().toLowerCase();
  return norm === 'wrong item' || norm === 'excess';
}

/**
 * T14 Credit Return formula: credit_amount = qty * unit_price * (1 + gst_percent / 100)
 */
export function calculateReturnCreditAmount(
  qty: number,
  unitPrice: number,
  gstPercent: number
): number {
  if (!Number.isFinite(qty) || !Number.isFinite(unitPrice) || qty <= 0 || unitPrice < 0) {
    return 0;
  }
  const safeGst = Number.isFinite(gstPercent) && gstPercent > 0 ? gstPercent : 0;
  return Math.round(qty * unitPrice * (1 + safeGst / 100) * 100) / 100;
}

/**
 * Sums Pending + Approved return quantities for a given order + product line.
 * Rejected returns release quantity back so it can be re-requested if needed.
 */
export function getCommittedReturnQty(
  returns: ReadonlyArray<{ order_id: string; product_id: string; qty: number; status: string }>,
  orderId: string,
  productId: string
): number {
  return returns
    .filter((r) => {
      if (r.order_id.trim() !== orderId.trim() || r.product_id.trim() !== productId.trim()) {
        return false;
      }
      const status = r.status.trim().toLowerCase();
      return status === 'pending' || status === 'approved';
    })
    .reduce((sum, r) => sum + (Number.isFinite(r.qty) ? r.qty : 0), 0);
}

