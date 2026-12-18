export type StaffRole = 'service' | 'admin';

export type ScreenId =
  | 'login'
  | 'home'
  | 'catalogue'
  | 'product-detail'
  | 'orders'
  | 'new-order'
  | 'invoice'
  | 'credit-return'
  | 'returns-approval'
  | 'restock'
  | 'admin-kpi'
  | 'database-setup'
  | 'share-app'
  | 'more';

export type ZoneRegion = 'North' | 'South' | 'West';
export type StockStatus = 'out-of-stock' | 'critical' | 'low' | 'ok';
export type CatalogueStockFilter = 'all' | 'needs-restock' | StockStatus;

export interface SheetUser {
  email: string;
  name: string;
  role: 'Admin' | 'Service';
  region: ZoneRegion;
  active: boolean;
}

export interface SheetCategory {
  category: string;
  attribute_names: string;
}

export interface Product {
  product_id: string;
  sku_barcode: string;
  name: string;
  category: string;
  region: ZoneRegion;
  attributes: string;
  description: string;
  image_url: string;
  cost_price: number;
  b2b_price: number;
  gst_percent: number;
  min_order_qty: number;
  stock_qty: number;
  is_active: boolean;
}

export interface WholesaleClient {
  client_id: string;
  business_name: string;
  gstin: string;
  contact_name: string;
  email: string;
  phone: string;
  region: ZoneRegion;
  credit_limit: number;
  outstanding: number;
  payment_terms: string;
}

export type OrderStatus = 'Packing' | 'Dispatched' | 'Delivered' | 'Paid';

export interface Order {
  order_id: string;
  date: string;
  client_id: string;
  created_by: string;
  status: string;
  subtotal: number;
  gst_total: number;
  grand_total: number;
  profit: number;
  invoice_summary: string;
}

export interface OrderItem {
  order_id: string;
  product_id: string;
  qty: number;
  unit_price: number;
  cost_price: number;
  line_total: number;
}

export interface RestockRecord {
  restock_id: string;
  date: string;
  product_id: string;
  qty: number;
  unit_cost: number;
  done_by: string;
}

export type ReturnReason = 'Damaged' | 'Wrong Item' | 'Expired' | 'Excess';
export type ReturnStatus = 'Pending' | 'Approved' | 'Rejected';

export interface ReturnRequest {
  return_id: string;
  date: string;
  order_id: string;
  client_id: string;
  product_id: string;
  qty: number;
  reason: string;
  credit_amount: number;
  status: ReturnStatus;
  handled_by: string;
  proof_url: string;
}

export interface EmailLogEntry {
  time: string;
  type: string;
  recipient: string;
  order_id: string;
  status: string;
  rowNumber?: number;
}

export interface DraftCartItem {
  product_id: string;
  qty: number;
}

export interface TabSetupResult {
  tabName: string;
  action: 'created_and_seeded' | 'headers_created' | 'skipped_existing';
  totalRows: number;
  dataRows: number;
}

export interface AppSettings {
  lowStockThreshold: number;
  criticalStockThreshold: number;
  autoLowStockAlerts: boolean;
  defaultWarehouseHub: string;
}
