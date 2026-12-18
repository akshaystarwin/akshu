import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppSettings,
  CatalogueStockFilter,
  DraftCartItem,
  EmailLogEntry,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  RestockRecord,
  ReturnRequest,
  ScreenId,
  SheetCategory,
  SheetUser,
  StaffRole,
  TabSetupResult,
  WholesaleClient,
  ZoneRegion,
} from '../types';
import { getAccessToken, googleSignIn, initAuth, logout } from '../lib/googleAuth';
import {
  appendSheetRows,
  BatchCellUpdateEntry,
  batchUpdateSheetCellsByHeaders,
  buildRowAlignedToHeaders,
  createAndSetupHappyMartDatabase,
  deleteSheetRowsFromRange,
  extractSpreadsheetId,
  fetchSheetUsersForAuth,
  formatSheetsErrorMessage,
  loadDatabaseFromSheets,
  setupHappyMartDatabase,
  SheetsApiError,
  SheetRowNumbers,
  updateSheetCellByHeader,
  updateSheetFieldsByHeaders,
  UsersAuthSnapshot,
  verifyUserAccessOnly,
} from '../lib/sheetsDb';
import { buildInitialSeedRows, DATABASE_TABS } from '../lib/sheetsSchema';
import {
  BUSINESS_RULES,
  calculateReturnCreditAmount,
  getCommittedReturnQty,
  isRestockableReturnReason,
  isRestockNeeded,
  RETURN_REASONS,
} from '../config/businessRules';
import { sanitizeExternalHttpUrl } from '../lib/urlSafety';
import { canAccessScreen, resolveScreenFromLocation, screenToUrl } from '../config/rbac';
import {
  buildEmailDedupKey,
  buildHighValueOrderEmail,
  buildLowStockAlertEmail,
  buildOrderReceiptEmail,
  buildReturnDecisionEmail,
  buildReturnRequestedEmail,
  formatReturnLogReference,
  LowStockAlertItem,
  ReceiptLineItem,
  sendGmailMessage,
} from '../lib/gmailService';
import { ConfirmDialog, ConfirmDialogRequest } from '../components/ConfirmDialog';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

const CONFIG_STORAGE_KEY = 'happymart_sheets_config_v2';
const LOCAL_WORKSPACE_STORAGE_KEY = 'happymart_local_workspace_v1';

export type AccessStatus = 'pending' | 'checking' | 'needs_sheet_setup' | 'allowed' | 'denied';

export interface SheetsConfig {
  spreadsheetInput: string;
  adminEmail: string;
  serviceEmail: string;
  clientTestEmail: string;
  settings: AppSettings;
}

const DEFAULT_SETTINGS: AppSettings = {
  lowStockThreshold: BUSINESS_RULES.stock.lowBelow,
  criticalStockThreshold: BUSINESS_RULES.stock.criticalBelow,
  autoLowStockAlerts: true,
  defaultWarehouseHub: 'South',
};

const EMPTY_ROW_NUMBERS: SheetRowNumbers = {
  users: {},
  products: {},
  clients: {},
  orders: {},
  returns: {},
};

function loadConfig(): SheetsConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SheetsConfig>;
      return {
        spreadsheetInput: parsed.spreadsheetInput ?? '',
        adminEmail: parsed.adminEmail ?? '',
        serviceEmail: parsed.serviceEmail ?? '',
        clientTestEmail: parsed.clientTestEmail ?? '',
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    spreadsheetInput: '',
    adminEmail: '',
    serviceEmail: '',
    clientTestEmail: '',
    settings: DEFAULT_SETTINGS,
  };
}

function getFallbackHeaders(tabName: string): string[] {
  return DATABASE_TABS.find((t) => t.name === tabName)?.headers ?? [];
}

function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

interface LocalWorkspaceData {
  categories: SheetCategory[];
  products: Product[];
  clients: WholesaleClient[];
  orders: Order[];
  orderItems: OrderItem[];
  returns: ReturnRequest[];
}

function asZoneRegion(value: unknown): ZoneRegion {
  if (value === 'North' || value === 'South' || value === 'West') return value;
  return 'South';
}

function createSeedLocalWorkspace(): LocalWorkspaceData {
  const seed = buildInitialSeedRows({
    adminEmail: 'admin@happymart.local',
    serviceEmail: 'service@happymart.local',
    clientTestEmail: 'client@happymart.local',
  });

  const categories: SheetCategory[] = seed.Categories.map((row) => ({
    category: String(row[0] ?? ''),
    attribute_names: String(row[1] ?? ''),
  }));

  const products: Product[] = seed.Products.map((row) => ({
    product_id: String(row[0] ?? ''),
    sku_barcode: String(row[1] ?? ''),
    name: String(row[2] ?? ''),
    category: String(row[3] ?? ''),
    region: asZoneRegion(row[4]),
    attributes: String(row[5] ?? ''),
    description: String(row[6] ?? ''),
    image_url: String(row[7] ?? ''),
    cost_price: 0,
    b2b_price: Number(row[9] ?? 0),
    gst_percent: Number(row[10] ?? 0),
    min_order_qty: Math.max(1, Number(row[11] ?? 1)),
    stock_qty: Math.max(0, Number(row[12] ?? 0)),
    is_active: Boolean(row[13]),
  }));

  const clients: WholesaleClient[] = seed.Clients.map((row) => ({
    client_id: String(row[0] ?? ''),
    business_name: String(row[1] ?? ''),
    gstin: String(row[2] ?? ''),
    contact_name: String(row[3] ?? ''),
    email: String(row[4] ?? ''),
    phone: String(row[5] ?? ''),
    region: asZoneRegion(row[6]),
    credit_limit: Number(row[7] ?? 0),
    outstanding: Number(row[8] ?? 0),
    payment_terms: String(row[9] ?? 'Net 15'),
  }));

  return {
    categories,
    products,
    clients,
    orders: [],
    orderItems: [],
    returns: [],
  };
}

function loadLocalWorkspace(): LocalWorkspaceData {
  try {
    const raw = localStorage.getItem(LOCAL_WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalWorkspaceData>;
      if (
        Array.isArray(parsed.categories) &&
        Array.isArray(parsed.products) &&
        parsed.products.length > 0 &&
        Array.isArray(parsed.clients) &&
        parsed.clients.length > 0
      ) {
        return {
          categories: parsed.categories,
          products: parsed.products.map((p) => ({ ...p, cost_price: 0 })),
          clients: parsed.clients,
          orders: Array.isArray(parsed.orders)
            ? parsed.orders.map((o) => ({ ...o, profit: 0 }))
            : [],
          orderItems: Array.isArray(parsed.orderItems)
            ? parsed.orderItems.map((li) => ({ ...li, cost_price: 0 }))
            : [],
          returns: Array.isArray(parsed.returns) ? parsed.returns : [],
        };
      }
    }
  } catch {
    // ignore storage parse errors and reseed cleanly
  }
  const seeded = createSeedLocalWorkspace();
  saveLocalWorkspace(seeded);
  return seeded;
}

function saveLocalWorkspace(data: LocalWorkspaceData): void {
  try {
    localStorage.setItem(LOCAL_WORKSPACE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export interface AuthProfile {
  email: string;
  name: string;
  photoURL: string | null;
}

export interface SetupDbPayload {
  spreadsheetInput: string;
  adminEmail: string;
  serviceEmail: string;
  clientTestEmail: string;
}

export interface PlaceOrderPayload {
  clientId: string;
  poReference: string;
  dispatchDate: string;
  paymentTerms: string;
  items?: DraftCartItem[];
}

export interface SubmitReturnPayload {
  orderId: string;
  clientId: string;
  productId: string;
  qty: number;
  reason: string;
  proofUrl: string;
}

export interface ConfirmRestockPayload {
  productId: string;
  qty: number;
  unitCost: number;
}

export interface NewClientPayload {
  business_name: string;
  gstin: string;
  contact_name: string;
  email: string;
  phone: string;
  region: ZoneRegion;
  credit_limit: number;
  payment_terms: string;
}

export interface SaveProductPayload {
  product_id?: string;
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

export interface EmailAttemptSummary {
  type: string;
  recipient: string;
  order_id: string;
  status: 'Sent' | 'Failed';
  error?: string;
}

export interface OrderEmailReport {
  orderId: string;
  attempts: EmailAttemptSummary[];
}

interface AppContextValue {
  // Auth & RBAC
  isCheckingAuth: boolean;
  needsAuth: boolean;
  authMode: 'google' | 'name' | null;
  authProfile: AuthProfile | null;
  authError: string | null;
  accessStatus: AccessStatus;
  accessDeniedReason: string | null;
  verifiedUser: SheetUser | null;
  verifiedRole: StaffRole | null;
  role: StaffRole;
  routeAdminOnlyDenied: boolean;
  currentUserDisplay: { name: string; email: string; initials: string; region: string };
  signInWithGoogle: () => Promise<void>;
  signInWithName: (firstName: string, lastName: string) => void;
  signOut: () => Promise<void>;

  // Navigation
  screen: ScreenId;
  selectedProductId: string;
  selectedOrderId: string;
  restockProductId: string;
  catalogueStockFilter: CatalogueStockFilter;
  setCatalogueStockFilter: (filter: CatalogueStockFilter) => void;
  alertsOpen: boolean;
  setAlertsOpen: (open: boolean) => void;
  navigate: (
    screen: ScreenId,
    opts?: {
      productId?: string;
      orderId?: string;
      restockProductId?: string;
      stockFilter?: CatalogueStockFilter;
    }
  ) => void;
  goBack: () => void;

  // Sheets Config & Database Status
  isOnline: boolean;
  config: SheetsConfig;
  spreadsheetId: string | null;
  spreadsheetTitle: string | null;
  isLoadingDb: boolean;
  isMutatingDb: boolean;
  dbError: string | null;
  clearDbError: () => void;
  lastSyncedAt: string | null;
  missingTabs: string[];
  tabHeaders: Record<string, string[]>;
  tabRowCounts: Record<string, number>;
  lastSetupResults: TabSetupResult[] | null;
  saveConfig: (partial: Partial<SheetsConfig>) => void;
  connectSpreadsheet: (sheetInput: string) => Promise<void>;
  clearSpreadsheetConnection: () => void;
  refreshDatabase: (overrideSheetId?: string) => Promise<void>;
  runDatabaseSetup: (payload: SetupDbPayload) => Promise<{ title: string; results: TabSetupResult[] }>;
  createAndSetupSpreadsheet: (payload?: {
    adminEmail?: string;
    serviceEmail?: string;
    clientTestEmail?: string;
  }) => Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string; results: TabSetupResult[] }>;

  // Live Sheet Data
  users: SheetUser[];
  categories: SheetCategory[];
  products: Product[];
  clients: WholesaleClient[];
  orders: Order[];
  orderItems: OrderItem[];
  restocks: RestockRecord[];
  returns: ReturnRequest[];
  emailLogs: EmailLogEntry[];

  // Cart & Computed
  draftCart: DraftCartItem[];
  lowStockProducts: Product[];
  criticalStockProducts: Product[];
  pendingReturnsCount: number;

  // Cart Actions (local draft before confirmed order placement)
  addToDraftCart: (productId: string, qty?: number) => void;
  updateDraftCartQty: (productId: string, delta: number) => void;
  removeFromDraftCart: (productId: string) => void;
  setDraftCartItems: (items: DraftCartItem[]) => void;

  // Confirmation helper + Sheet Write Mutations
  requestConfirmation: (req: ConfirmDialogRequest) => void;
  placeBulkOrder: (payload: PlaceOrderPayload) => Promise<Order | null>;
  markOrderPaid: (orderId: string) => Promise<void>;
  advanceOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  submitReturnRequest: (payload: SubmitReturnPayload) => Promise<ReturnRequest | null>;
  decideReturn: (returnId: string, outcome: 'Approved' | 'Rejected') => Promise<void>;
  confirmRestock: (payload: ConfirmRestockPayload) => Promise<RestockRecord | null>;
  addClient: (payload: NewClientPayload) => Promise<void>;
  saveProduct: (payload: SaveProductPayload) => Promise<Product | null>;
  saveOrderInvoiceSummary: (orderId: string, summary: string) => Promise<void>;
  resendEmailLog: (log: EmailLogEntry) => Promise<{ ok: boolean; error?: string }>;
  lastOrderEmailReport: OrderEmailReport | null;
  clearLastOrderEmailReport: () => void;
  toggleUserActive: (email: string) => Promise<void>;
  updateSettings: (next: AppSettings) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function makeInitials(nameOrEmail: string): string {
  const cleaned = nameOrEmail.trim();
  if (!cleaned) return 'HM';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function nextSequentialId(prefix: string, existingIds: string[], startAt = 1001): string {
  let maxNum = startAt - 1;
  existingIds.forEach((id) => {
    const m = id.match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  });
  return `${prefix}${maxNum + 1}`;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const isOnline = useOnlineStatus();
  const [config, setConfig] = useState<SheetsConfig>(loadConfig);
  const initialRoute = useMemo(() => resolveScreenFromLocation(), []);

  // Auth & RBAC state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [authMode, setAuthMode] = useState<'google' | 'name' | null>(null);
  const [authProfile, setAuthProfile] = useState<AuthProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [accessStatus, setAccessStatus] = useState<AccessStatus>('pending');
  const [accessDeniedReason, setAccessDeniedReason] = useState<string | null>(null);
  const [verifiedUser, setVerifiedUser] = useState<SheetUser | null>(null);
  const [verifiedRole, setVerifiedRole] = useState<StaffRole | null>(null);
  const authEmailRef = useRef<string>('');
  const authModeRef = useRef<'google' | 'name' | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);

  // Navigation state (supports direct URL entry & history)
  const [screen, setScreen] = useState<ScreenId>(
    initialRoute.screen === 'login' ? 'home' : initialRoute.screen
  );
  const [routeAdminOnlyDenied, setRouteAdminOnlyDenied] = useState<boolean>(
    Boolean(initialRoute.adminOnlyAlias)
  );
  const [history, setHistory] = useState<ScreenId[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialRoute.screen === 'product-detail' && initialRoute.entityId ? initialRoute.entityId : ''
  );
  const [selectedOrderId, setSelectedOrderId] = useState<string>(
    initialRoute.screen === 'invoice' && initialRoute.entityId ? initialRoute.entityId : ''
  );
  const [restockProductId, setRestockProductId] = useState<string>('');
  const [catalogueStockFilter, setCatalogueStockFilter] = useState<CatalogueStockFilter>('all');
  const [alertsOpen, setAlertsOpen] = useState(false);

  // Live database state (always empty until Users check passes & read live from Google Sheets)
  const [spreadsheetTitle, setSpreadsheetTitle] = useState<string | null>(null);
  const [isLoadingDb, setIsLoadingDb] = useState(false);
  const [isMutatingDb, setIsMutatingDb] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [missingTabs, setMissingTabs] = useState<string[]>([]);
  const [tabHeaders, setTabHeaders] = useState<Record<string, string[]>>({});
  const [tabRowCounts, setTabRowCounts] = useState<Record<string, number>>({});
  const [rowNumbers, setRowNumbers] = useState<SheetRowNumbers>(EMPTY_ROW_NUMBERS);
  const [lastSetupResults, setLastSetupResults] = useState<TabSetupResult[] | null>(null);

  const [users, setUsers] = useState<SheetUser[]>([]);
  const [categories, setCategories] = useState<SheetCategory[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<WholesaleClient[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [restocks, setRestocks] = useState<RestockRecord[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLogEntry[]>([]);

  const [draftCart, setDraftCart] = useState<DraftCartItem[]>([]);
  const [lastOrderEmailReport, setLastOrderEmailReport] = useState<OrderEmailReport | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmDialogRequest | null>(null);

  // Synchronous double-tap guards so rapid clicks never issue duplicate writes
  const mutationLockRef = useRef(false);
  const confirmLockRef = useRef(false);
  const confirmOpenRef = useRef(false);

  const spreadsheetId = useMemo(
    () => extractSpreadsheetId(config.spreadsheetInput),
    [config.spreadsheetInput]
  );

  useEffect(() => {
    authEmailRef.current = authProfile?.email ?? '';
  }, [authProfile]);

  useEffect(() => {
    authModeRef.current = authMode;
  }, [authMode]);

  useEffect(() => {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  const clearLoadedData = useCallback(() => {
    setSpreadsheetTitle(null);
    setLastSyncedAt(null);
    setMissingTabs([]);
    setTabHeaders({});
    setTabRowCounts({});
    setRowNumbers(EMPTY_ROW_NUMBERS);
    setUsers([]);
    setCategories([]);
    setProducts([]);
    setClients([]);
    setOrders([]);
    setOrderItems([]);
    setRestocks([]);
    setReturns([]);
    setEmailLogs([]);
  }, []);

  const applyLocalWorkspace = useCallback((data: LocalWorkspaceData, fullName: string) => {
    const actorLower = fullName.trim().toLowerCase();
    const ownOrders = data.orders
      .filter((o) => !actorLower || o.created_by.trim().toLowerCase() === actorLower)
      .map((o) => ({ ...o, profit: 0 }));
    const ownOrderIds = new Set(ownOrders.map((o) => o.order_id));
    const safeProducts = data.products.map((p) => ({ ...p, cost_price: 0 }));
    const ownItems = data.orderItems
      .filter((li) => ownOrderIds.has(li.order_id))
      .map((li) => ({ ...li, cost_price: 0 }));
    const ownReturns = data.returns.filter(
      (r) => r.handled_by.trim().toLowerCase() === actorLower || ownOrderIds.has(r.order_id)
    );

    setSpreadsheetTitle(null);
    setMissingTabs([]);
    setTabHeaders({});
    setTabRowCounts({
      Categories: data.categories.length,
      Products: safeProducts.length,
      Clients: data.clients.length,
      Orders: ownOrders.length,
      Order_Items: ownItems.length,
      Returns: ownReturns.length,
    });
    setRowNumbers(EMPTY_ROW_NUMBERS);
    setUsers([]);
    setCategories(data.categories);
    setProducts(safeProducts);
    setClients(data.clients);
    setOrders(ownOrders);
    setOrderItems(ownItems);
    setRestocks([]);
    setReturns(ownReturns);
    setEmailLogs([]);
    setDbError(null);
    setSelectedProductId((prev) =>
      prev && safeProducts.some((p) => p.product_id === prev)
        ? prev
        : safeProducts[0]?.product_id ?? ''
    );
    setRestockProductId('');
    setSelectedOrderId((prev) =>
      prev && ownOrders.some((o) => o.order_id === prev)
        ? prev
        : ownOrders[0]?.order_id ?? ''
    );
    setLastSyncedAt(
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        const email = user.email ?? '';
        authEmailRef.current = email;
        authModeRef.current = 'google';
        setAuthMode('google');
        setAuthProfile({
          email,
          name: user.displayName ?? email ?? 'Staff User',
          photoURL: user.photoURL,
        });
        setAuthError(null);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        if (authModeRef.current === 'name') {
          setIsCheckingAuth(false);
          return;
        }
        authEmailRef.current = '';
        authModeRef.current = null;
        setAuthMode(null);
        setAuthProfile(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
        setAccessStatus('pending');
        setAccessDeniedReason(null);
        setVerifiedUser(null);
        setVerifiedRole(null);
        clearLoadedData();
      }
    );
    return unsubscribe;
  }, [clearLoadedData]);

  const handleApiError = useCallback((err: unknown): never => {
    if (err instanceof SheetsApiError && err.status === 401) {
      setNeedsAuth(true);
      setAuthError('Google Sheets session expired. Please sign in with Google again.');
    }
    setDbError(formatSheetsErrorMessage(err));
    throw err;
  }, []);

  const applyLoadedDatabase = useCallback(
    (
      loaded: Awaited<ReturnType<typeof loadDatabaseFromSheets>>,
      liveRole: StaffRole,
      activeEmail: string
    ) => {
      const emailLower = activeEmail.trim().toLowerCase();
      setSpreadsheetTitle(loaded.spreadsheetTitle);
      setMissingTabs(loaded.missingTabs);
      setTabHeaders(loaded.tabHeaders);
      setTabRowCounts(loaded.tabRowCounts);
      setRowNumbers(loaded.rowNumbers);

      if (liveRole === 'service') {
        const ownOrders = loaded.orders
          .filter((o) => o.created_by.trim().toLowerCase() === emailLower)
          .map((o) => ({ ...o, profit: 0 }));
        const ownOrderIds = new Set(ownOrders.map((o) => o.order_id));
        const safeProducts = loaded.products.map((p) => ({ ...p, cost_price: 0 }));
        const ownItems = loaded.orderItems
          .filter((item) => ownOrderIds.has(item.order_id))
          .map((item) => ({ ...item, cost_price: 0 }));
        const ownReturns = loaded.returns.filter(
          (r) => r.handled_by.trim().toLowerCase() === emailLower || ownOrderIds.has(r.order_id)
        );
        const selfUser = loaded.users.filter((u) => u.email.trim().toLowerCase() === emailLower);

        const ownFailedReceipts = loaded.emailLogs.filter(
          (e) =>
            e.type.trim().toLowerCase() === 'order receipt' &&
            e.status.trim().toLowerCase() === 'failed' &&
            ownOrderIds.has(e.order_id.trim())
        );

        setUsers(selfUser);
        setCategories(loaded.categories);
        setProducts(safeProducts);
        setClients(loaded.clients);
        setOrders(ownOrders);
        setOrderItems(ownItems);
        setRestocks([]);
        setReturns(ownReturns);
        // Service sees only failed Order Receipts for their own orders (never Admin alerts or other logs)
        setEmailLogs(ownFailedReceipts);
        setSelectedProductId((prev) =>
          prev && safeProducts.some((p) => p.product_id === prev)
            ? prev
            : safeProducts[0]?.product_id ?? ''
        );
        setRestockProductId('');
        setSelectedOrderId((prev) =>
          prev && ownOrders.some((o) => o.order_id === prev)
            ? prev
            : ownOrders[0]?.order_id ?? ''
        );
      } else {
        setUsers(loaded.users);
        setCategories(loaded.categories);
        setProducts(loaded.products);
        setClients(loaded.clients);
        setOrders(loaded.orders);
        setOrderItems(loaded.orderItems);
        setRestocks(loaded.restocks);
        setReturns(loaded.returns);
        setEmailLogs(loaded.emailLogs);
        setSelectedProductId((prev) =>
          prev && loaded.products.some((p) => p.product_id === prev)
            ? prev
            : loaded.products[0]?.product_id ?? ''
        );
        setRestockProductId((prev) =>
          prev && loaded.products.some((p) => p.product_id === prev)
            ? prev
            : loaded.products.find((p) => p.stock_qty < BUSINESS_RULES.stock.criticalBelow)
                ?.product_id ??
              loaded.products[0]?.product_id ??
              ''
        );
        setSelectedOrderId((prev) =>
          prev && loaded.orders.some((o) => o.order_id === prev)
            ? prev
            : loaded.orders[0]?.order_id ?? ''
        );
      }

      setLastSyncedAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    },
    []
  );

  const verifyUserInSheet = useCallback(
    async (
      targetId: string,
      token: string,
      emailToCheck: string
    ): Promise<
      | { status: 'needs_sheet_setup'; spreadsheetTitle: string }
      | { status: 'denied'; spreadsheetTitle: string; reason: string }
      | {
          status: 'allowed';
          spreadsheetTitle: string;
          user: SheetUser;
          role: StaffRole;
          snapshot: UsersAuthSnapshot;
        }
    > => {
      const snapshot = await fetchSheetUsersForAuth(targetId, token);
      if (!snapshot.hasUsersTab || snapshot.users.length === 0) {
        return {
          status: 'needs_sheet_setup',
          spreadsheetTitle: snapshot.spreadsheetTitle,
        };
      }

      const normalized = emailToCheck.trim().toLowerCase();
      const matched = snapshot.users.find((u) => u.email.trim().toLowerCase() === normalized);

      if (!matched) {
        return {
          status: 'denied',
          spreadsheetTitle: snapshot.spreadsheetTitle,
          reason: `Access not allowed. "${emailToCheck}" was not found in the Users tab.`,
        };
      }
      if (!matched.active) {
        return {
          status: 'denied',
          spreadsheetTitle: snapshot.spreadsheetTitle,
          reason: `Access not allowed. "${emailToCheck}" is marked inactive (active = FALSE) in the Users tab.`,
        };
      }

      const liveRole: StaffRole = matched.role === 'Admin' ? 'admin' : 'service';
      return {
        status: 'allowed',
        spreadsheetTitle: snapshot.spreadsheetTitle,
        user: matched,
        role: liveRole,
        snapshot,
      };
    },
    []
  );

  const refreshDatabase = useCallback(
    async (overrideSheetId?: string) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setDbError('You are offline. Sync and saving are disabled until your connection returns.');
        return;
      }
      const targetId = overrideSheetId ?? spreadsheetId;
      const token = getAccessToken();
      const activeEmail = (authEmailRef.current || authProfile?.email || '').trim();
      if (!targetId || !token || !activeEmail) return;

      if (refreshInFlightRef.current) {
        return refreshInFlightRef.current;
      }

      const run = (async () => {
        setIsLoadingDb(true);
        setDbError(null);
        setAccessStatus((prev) => (prev === 'allowed' ? 'allowed' : 'checking'));

        try {
          const authCheck = await verifyUserInSheet(targetId, token, activeEmail);

          if (authCheck.status === 'needs_sheet_setup') {
            clearLoadedData();
            setVerifiedUser(null);
            setVerifiedRole(null);
            setSpreadsheetTitle(authCheck.spreadsheetTitle);
            setAccessDeniedReason(null);
            setAccessStatus('needs_sheet_setup');
            return;
          }

          if (authCheck.status === 'denied') {
            clearLoadedData();
            setVerifiedUser(null);
            setVerifiedRole(null);
            setSpreadsheetTitle(authCheck.spreadsheetTitle);
            setAccessDeniedReason(authCheck.reason);
            setAccessStatus('denied');
            return;
          }

          setVerifiedUser(authCheck.user);
          setVerifiedRole(authCheck.role);
          setAccessDeniedReason(null);
          setAccessStatus('allowed');

          const loaded = await loadDatabaseFromSheets(targetId, token, authCheck.snapshot);
          applyLoadedDatabase(loaded, authCheck.role, authCheck.user.email);
        } catch (err) {
          if (err instanceof SheetsApiError && err.status === 401) {
            setNeedsAuth(true);
            setAuthError('Google Sheets session expired. Please sign in with Google again.');
          } else {
            setDbError(formatSheetsErrorMessage(err));
          }
        } finally {
          setIsLoadingDb(false);
          refreshInFlightRef.current = null;
        }
      })();

      refreshInFlightRef.current = run;
      return run;
    },
    [spreadsheetId, authProfile?.email, verifyUserInSheet, clearLoadedData, applyLoadedDatabase]
  );

  useEffect(() => {
    if (authMode === 'name' || authModeRef.current === 'name') return;
    if (!needsAuth && authProfile?.email && spreadsheetId && getAccessToken()) {
      void refreshDatabase(spreadsheetId);
    } else if (!needsAuth && !spreadsheetId) {
      setAccessStatus('needs_sheet_setup');
      setAccessDeniedReason(null);
      setVerifiedUser(null);
      setVerifiedRole(null);
    }
  }, [needsAuth, authMode, authProfile?.email, spreadsheetId, refreshDatabase]);

  // Re-check live role & active status from Users tab before every screen visit (1-request check)
  const verifyScreenAccess = useCallback(async () => {
    if (needsAuth || authModeRef.current === 'name' || !spreadsheetId || accessStatus !== 'allowed') return;
    const token = getAccessToken();
    const activeEmail = (authEmailRef.current || authProfile?.email || '').trim();
    if (!token || !activeEmail) return;

    try {
      const check = await verifyUserAccessOnly(spreadsheetId, token);
      if (!check.hasUsersTab || check.users.length === 0) {
        clearLoadedData();
        setVerifiedUser(null);
        setVerifiedRole(null);
        setAccessStatus('needs_sheet_setup');
        return;
      }

      const normalized = activeEmail.trim().toLowerCase();
      const matched = check.users.find((u) => u.email.trim().toLowerCase() === normalized);
      if (!matched || !matched.active) {
        clearLoadedData();
        setVerifiedUser(null);
        setVerifiedRole(null);
        setAccessDeniedReason(
          !matched
            ? `Access not allowed. "${activeEmail}" was not found in the Users tab.`
            : `Access not allowed. "${activeEmail}" is marked inactive (active = FALSE) in the Users tab.`
        );
        setAccessStatus('denied');
        return;
      }

      const liveRole: StaffRole = matched.role === 'Admin' ? 'admin' : 'service';
      setVerifiedUser(matched);
      if (liveRole !== verifiedRole) {
        setVerifiedRole(liveRole);
        await refreshDatabase(spreadsheetId);
      }
    } catch (err) {
      if (err instanceof SheetsApiError && err.status === 401) {
        setNeedsAuth(true);
        setAuthError('Google Sheets session expired. Please sign in with Google again.');
      }
    }
  }, [
    needsAuth,
    spreadsheetId,
    accessStatus,
    authProfile?.email,
    clearLoadedData,
    verifiedRole,
    refreshDatabase,
  ]);

  // Sync direct URL edits / browser back-forward navigation
  useEffect(() => {
    const syncFromLocation = () => {
      const parsed = resolveScreenFromLocation();
      const targetScreen = parsed.screen === 'login' ? 'home' : parsed.screen;
      setRouteAdminOnlyDenied(Boolean(parsed.adminOnlyAlias));
      if (parsed.screen === 'product-detail' && parsed.entityId) {
        setSelectedProductId(parsed.entityId);
      }
      if (parsed.screen === 'invoice' && parsed.entityId) {
        setSelectedOrderId(parsed.entityId);
      }
      setScreen(targetScreen);
      void verifyScreenAccess();
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, [verifyScreenAccess]);

  const saveConfig = useCallback((partial: Partial<SheetsConfig>) => {
    setConfig((prev) => ({ ...prev, ...partial }));
  }, []);

  const connectSpreadsheet = async (sheetInput: string) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('You are offline. Connect and saving are disabled until your internet connection returns.');
    }
    const parsed = extractSpreadsheetId(sheetInput);
    if (!parsed) {
      throw new Error('Please paste a valid Google Sheet link or Spreadsheet ID.');
    }
    clearLoadedData();
    setVerifiedUser(null);
    setVerifiedRole(null);
    setAccessStatus('checking');
    saveConfig({ spreadsheetInput: sheetInput.trim() });
    await refreshDatabase(parsed);
  };

  const clearSpreadsheetConnection = useCallback(() => {
    clearLoadedData();
    setVerifiedUser(null);
    setVerifiedRole(null);
    setAccessStatus('needs_sheet_setup');
    setAccessDeniedReason(null);
    saveConfig({ spreadsheetInput: '' });
  }, [clearLoadedData, saveConfig]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const { user } = await googleSignIn();
      const email = user.email ?? '';
      clearLoadedData();
      setDraftCart([]);
      setLastOrderEmailReport(null);
      authEmailRef.current = email;
      authModeRef.current = 'google';
      setAuthMode('google');
      setAuthProfile({
        email,
        name: user.displayName ?? email ?? 'Staff User',
        photoURL: user.photoURL,
      });
      setAccessStatus('pending');
      setVerifiedUser(null);
      setVerifiedRole(null);
      setAccessDeniedReason(null);
      setNeedsAuth(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or blocked.';
      setAuthError(msg);
      throw err;
    }
  };

  /**
   * First & Last Name sign-in creates a local Service-role workspace backed by localStorage.
   * Never grants Admin access or bypasses Google OAuth for Sheets/Gmail writes.
   */
  const signInWithName = (firstName: string, lastName: string) => {
    const cleanFirst = firstName.trim().replace(/\s+/g, ' ');
    const cleanLast = lastName.trim().replace(/\s+/g, ' ');
    if (!cleanFirst || !cleanLast) {
      throw new Error('Please enter both your first name and last name.');
    }
    const fullName = `${cleanFirst} ${cleanLast}`;
    const localData = loadLocalWorkspace();
    authEmailRef.current = '';
    authModeRef.current = 'name';
    setAuthError(null);
    setAuthMode('name');
    setAuthProfile({
      email: '',
      name: fullName,
      photoURL: null,
    });
    setVerifiedUser({
      email: '',
      name: fullName,
      role: 'Service',
      region: 'South',
      active: true,
    });
    setVerifiedRole('service');
    setAccessDeniedReason(null);
    setAccessStatus('allowed');
    setRouteAdminOnlyDenied(false);
    setDraftCart([]);
    setLastOrderEmailReport(null);
    applyLocalWorkspace(localData, fullName);
    setNeedsAuth(false);
    setScreen('home');
  };

  const signOut = async () => {
    if (authModeRef.current === 'google') {
      await logout();
    }
    authEmailRef.current = '';
    authModeRef.current = null;
    clearLoadedData();
    setAuthMode(null);
    setVerifiedUser(null);
    setVerifiedRole(null);
    setAccessStatus('pending');
    setAccessDeniedReason(null);
    setDraftCart([]);
    setLastOrderEmailReport(null);
    setLastSetupResults(null);
    setHistory([]);
    setNeedsAuth(true);
    setAuthProfile(null);
  };

  const effectiveRole: StaffRole = verifiedRole ?? 'service';

  const currentUserDisplay = useMemo(() => {
    const email = verifiedUser?.email || authProfile?.email || '';
    const name = verifiedUser?.name || authProfile?.name || 'Happy Mart Staff';
    const region = verifiedUser?.region || 'South';
    return {
      name,
      email,
      initials: makeInitials(name),
      region: `${region} Zone`,
    };
  }, [verifiedUser, authProfile]);

  const lowStockProducts = useMemo(
    () => products.filter((p) => p.is_active && p.stock_qty < BUSINESS_RULES.stock.lowBelow),
    [products]
  );

  const criticalStockProducts = useMemo(
    () => products.filter((p) => p.is_active && isRestockNeeded(p.stock_qty)),
    [products]
  );

  const pendingReturnsCount = useMemo(
    () => (effectiveRole === 'admin' ? returns.filter((r) => r.status === 'Pending').length : 0),
    [effectiveRole, returns]
  );

  const navigate = (
    nextScreen: ScreenId,
    opts?: {
      productId?: string;
      orderId?: string;
      restockProductId?: string;
      stockFilter?: CatalogueStockFilter;
    }
  ) => {
    if (opts?.productId) setSelectedProductId(opts.productId);
    if (opts?.orderId) setSelectedOrderId(opts.orderId);
    if (opts?.restockProductId) setRestockProductId(opts.restockProductId);
    if (opts?.stockFilter !== undefined) setCatalogueStockFilter(opts.stockFilter);

    setRouteAdminOnlyDenied(false);
    setHistory((prev) => {
      if (screen === nextScreen) return prev;
      return [...prev.slice(-15), screen];
    });
    setScreen(nextScreen);
    setAlertsOpen(false);

    const entityId =
      nextScreen === 'product-detail'
        ? opts?.productId ?? selectedProductId
        : nextScreen === 'invoice'
          ? opts?.orderId ?? selectedOrderId
          : undefined;
    try {
      window.history.pushState(null, '', screenToUrl(nextScreen, entityId));
    } catch {
      // Ignore history errors in restricted iframes
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    void verifyScreenAccess();
  };

  const goBack = () => {
    setRouteAdminOnlyDenied(false);
    setHistory((prev) => {
      if (prev.length === 0) {
        setScreen('home');
        try {
          window.history.pushState(null, '', screenToUrl('home'));
        } catch {
          // ignore
        }
        return [];
      }
      const next = [...prev];
      const rawLast = next.pop() ?? 'home';
      const safeLast =
        rawLast === 'login' || !canAccessScreen(effectiveRole, rawLast) ? 'home' : rawLast;
      setScreen(safeLast);
      try {
        window.history.pushState(null, '', screenToUrl(safeLast));
      } catch {
        // ignore
      }
      return next;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void verifyScreenAccess();
  };

  const verifyLivePermission = useCallback(
    async (
      requiredRole: 'any' | 'admin',
      targetSheetId: string,
      token: string
    ): Promise<{ user: SheetUser; role: StaffRole; snapshot: UsersAuthSnapshot }> => {
      const activeEmail = (authEmailRef.current || authProfile?.email || '').trim();
      if (!activeEmail) {
        throw new Error('Access not allowed. Please sign in with Google.');
      }
      const check = await verifyUserInSheet(targetSheetId, token, activeEmail);
      if (check.status === 'needs_sheet_setup') {
        throw new Error('Database setup is incomplete. Users tab is missing or empty.');
      }
      if (check.status === 'denied') {
        clearLoadedData();
        setVerifiedUser(null);
        setVerifiedRole(null);
        setAccessDeniedReason(check.reason);
        setAccessStatus('denied');
        throw new Error(check.reason);
      }

      setVerifiedUser(check.user);
      setVerifiedRole(check.role);
      setAccessDeniedReason(null);
      setAccessStatus('allowed');

      if (requiredRole === 'admin' && check.role !== 'admin') {
        await refreshDatabase(targetSheetId);
        throw new Error('Access not allowed. Admin permission is required for this action.');
      }
      return { user: check.user, role: check.role, snapshot: check.snapshot };
    },
    [authProfile?.email, verifyUserInSheet, clearLoadedData, refreshDatabase]
  );

  const runDatabaseSetup = async (payload: SetupDbPayload) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('You are offline. Saving is disabled until your internet connection returns.');
    }
    if (mutationLockRef.current) {
      throw new Error('Another database operation is already in progress.');
    }
    const token = getAccessToken();
    const activeEmail = (authEmailRef.current || authProfile?.email || '').trim();
    if (!token || !activeEmail) {
      setNeedsAuth(true);
      throw new Error('Please sign in with Google before setting up the database.');
    }
    const parsedId = extractSpreadsheetId(payload.spreadsheetInput);
    if (!parsedId) {
      throw new Error('Please paste a valid Google Sheet URL or Spreadsheet ID.');
    }
    if (!payload.adminEmail.trim() || !payload.adminEmail.includes('@')) {
      throw new Error('Please enter a valid Admin Gmail address.');
    }
    if (payload.serviceEmail.trim() && !payload.serviceEmail.includes('@')) {
      throw new Error('Please enter a valid Service Gmail address, or leave it blank.');
    }
    if (!payload.clientTestEmail.trim() || !payload.clientTestEmail.includes('@')) {
      throw new Error('Please enter a valid Client Test Email address.');
    }

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      // If Users tab already has rows, strictly verify that the signed-in user is an active Admin
      const preCheck = await verifyUserInSheet(parsedId, token, activeEmail);
      if (preCheck.status === 'denied') {
        clearLoadedData();
        setVerifiedUser(null);
        setVerifiedRole(null);
        setAccessDeniedReason(preCheck.reason);
        setAccessStatus('denied');
        throw new Error(preCheck.reason);
      }
      if (preCheck.status === 'allowed' && preCheck.role !== 'admin') {
        throw new Error('Access not allowed. Only an active Admin can run database setup.');
      }

      const setupOut = await setupHappyMartDatabase(parsedId, token, {
        adminEmail: payload.adminEmail.trim(),
        adminName: authProfile?.name || undefined,
        serviceEmail: payload.serviceEmail.trim() || undefined,
        clientTestEmail: payload.clientTestEmail.trim(),
      });
      saveConfig({
        spreadsheetInput: payload.spreadsheetInput.trim(),
        adminEmail: payload.adminEmail.trim(),
        serviceEmail: payload.serviceEmail.trim(),
        clientTestEmail: payload.clientTestEmail.trim(),
      });
      setLastSetupResults(setupOut.results);
      await refreshDatabase(parsedId);
      setScreen('home');
      return setupOut;
    } catch (err) {
      return handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const createAndSetupSpreadsheet = async (payload?: {
    adminEmail?: string;
    serviceEmail?: string;
    clientTestEmail?: string;
  }) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('You are offline. Saving is disabled until your internet connection returns.');
    }
    if (mutationLockRef.current) {
      throw new Error('Another database operation is already in progress.');
    }
    const token = getAccessToken();
    const activeEmail = (authEmailRef.current || authProfile?.email || '').trim();
    if (!token || !activeEmail) {
      setNeedsAuth(true);
      throw new Error('Please sign in with Google before creating a spreadsheet.');
    }

    const adminEmail = (payload?.adminEmail?.trim() || activeEmail);
    const serviceEmail = (payload?.serviceEmail?.trim() || '');
    const clientTestEmail = (payload?.clientTestEmail?.trim() || activeEmail);

    if (!adminEmail.includes('@')) {
      throw new Error('Please enter a valid Admin Gmail address.');
    }
    if (serviceEmail && !serviceEmail.includes('@')) {
      throw new Error('Please enter a valid Service Gmail address, or leave it blank.');
    }
    if (!clientTestEmail.includes('@')) {
      throw new Error('Please enter a valid Client Test Email address.');
    }

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const created = await createAndSetupHappyMartDatabase(token, {
        adminEmail,
        adminName: authProfile?.name || undefined,
        serviceEmail: serviceEmail || undefined,
        clientTestEmail,
      });
      saveConfig({
        spreadsheetInput: created.spreadsheetUrl,
        adminEmail,
        serviceEmail,
        clientTestEmail,
      });
      setLastSetupResults(created.results);
      await refreshDatabase(created.spreadsheetId);
      setScreen('home');
      return created;
    } catch (err) {
      return handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const addToDraftCart = (productId: string, qty?: number) => {
    const product = products.find((p) => p.product_id === productId);
    if (!product) return;
    const addQty = Math.max(product.min_order_qty, qty ?? product.min_order_qty);
    setDraftCart((prev) => {
      const existing = prev.find((item) => item.product_id === productId);
      if (existing) {
        return prev.map((item) =>
          item.product_id === productId ? { ...item, qty: item.qty + (qty ?? 1) } : item
        );
      }
      return [...prev, { product_id: productId, qty: addQty }];
    });
  };

  const updateDraftCartQty = (productId: string, delta: number) => {
    const product = products.find((p) => p.product_id === productId);
    if (!product) return;
    setDraftCart((prev) =>
      prev.map((item) => {
        if (item.product_id !== productId) return item;
        const nextQty = item.qty + delta;
        if (nextQty < product.min_order_qty) return item;
        return { ...item, qty: nextQty };
      })
    );
  };

  const removeFromDraftCart = (productId: string) => {
    setDraftCart((prev) => prev.filter((item) => item.product_id !== productId));
  };

  const setDraftCartItems = useCallback((items: DraftCartItem[]) => {
    setDraftCart(items);
  }, []);

  const requireSheetAndToken = (): { sheetId: string; token: string } => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('You are offline. Saving is disabled until your internet connection returns.');
    }
    const token = getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      throw new Error('Google Sheets session expired. Please sign in again.');
    }
    if (!spreadsheetId) {
      throw new Error('No Google Sheet connected. Paste your Google Sheet link first.');
    }
    return { sheetId: spreadsheetId, token };
  };

  interface PlannedEmail {
    type: string;
    recipient: string;
    orderIdRef: string;
    subject: string;
    bodyText: string;
  }

  const dispatchAndLogEmails = async (params: {
    sheetId: string;
    token: string;
    existingLogs: EmailLogEntry[];
    emailLogHeaders: string[];
    planned: PlannedEmail[];
  }): Promise<EmailAttemptSummary[]> => {
    const { sheetId, token, existingLogs, emailLogHeaders, planned } = params;

    const alreadySentKeys = new Set<string>();
    existingLogs.forEach((entry) => {
      if (entry.status.trim().toLowerCase() === 'sent') {
        alreadySentKeys.add(buildEmailDedupKey(entry.type, entry.recipient, entry.order_id));
      }
    });

    const batchKeys = new Set<string>();
    const results: EmailAttemptSummary[] = [];

    for (const item of planned) {
      const recipient = item.recipient.trim();
      if (!recipient) continue;

      const dedupKey = buildEmailDedupKey(item.type, recipient, item.orderIdRef);
      if (alreadySentKeys.has(dedupKey) || batchKeys.has(dedupKey)) {
        continue;
      }
      batchKeys.add(dedupKey);

      const sendRes = await sendGmailMessage({
        accessToken: token,
        to: recipient,
        subject: item.subject,
        bodyText: item.bodyText,
      });

      const status: 'Sent' | 'Failed' = sendRes.ok ? 'Sent' : 'Failed';
      if (status === 'Sent') {
        alreadySentKeys.add(dedupKey);
      }

      try {
        await appendSheetRows(sheetId, token, 'Email_Log', [
          buildRowAlignedToHeaders(emailLogHeaders, getFallbackHeaders('Email_Log'), {
            time: new Date().toISOString(),
            type: item.type,
            recipient,
            order_id: item.orderIdRef,
            status,
          }),
        ]);
      } catch {
        // Never cancel the order or abort remaining emails if Email_Log append fails
      }

      results.push({
        type: item.type,
        recipient,
        order_id: item.orderIdRef,
        status,
        error: sendRes.error,
      });
    }

    return results;
  };

  const placeBulkOrder = async (payload: PlaceOrderPayload): Promise<Order | null> => {
    if (mutationLockRef.current) return null;

    const requestedItems = payload.items && payload.items.length > 0 ? payload.items : draftCart;
    if (!payload.clientId || requestedItems.length === 0) {
      throw new Error('Select a client and at least one product before saving.');
    }

    for (const item of requestedItems) {
      if (!item.product_id) {
        throw new Error('Each order line must have a selected product.');
      }
      if (!Number.isInteger(item.qty) || item.qty <= 0) {
        throw new Error('Every product quantity must be a whole number above 0.');
      }
    }

    if (authModeRef.current === 'name') {
      mutationLockRef.current = true;
      setIsMutatingDb(true);
      setDbError(null);
      try {
        const localData = loadLocalWorkspace();
        const client = localData.clients.find((c) => c.client_id === payload.clientId);
        if (!client) {
          throw new Error('Selected client was not found.');
        }

        const qtyByProduct = new Map<string, number>();
        const lines = requestedItems.map((ci) => {
          const prod = localData.products.find((p) => p.product_id === ci.product_id);
          if (!prod) {
            throw new Error(`Product ${ci.product_id} was not found.`);
          }
          if (!prod.is_active) {
            throw new Error(`${prod.name} is inactive and cannot be ordered.`);
          }
          if (ci.qty < prod.min_order_qty) {
            throw new Error(
              `${prod.name}: quantity (${ci.qty}) is below minimum order quantity (${prod.min_order_qty}).`
            );
          }
          qtyByProduct.set(prod.product_id, (qtyByProduct.get(prod.product_id) ?? 0) + ci.qty);
          return { prod, qty: ci.qty };
        });

        for (const [productId, totalQty] of qtyByProduct.entries()) {
          const prod = localData.products.find((p) => p.product_id === productId)!;
          if (totalQty > prod.stock_qty) {
            throw new Error(
              `Insufficient stock for ${prod.name}: requested ${totalQty}, only ${prod.stock_qty} available.`
            );
          }
        }

        const subtotal = roundMoney(lines.reduce((sum, l) => sum + l.qty * l.prod.b2b_price, 0));
        const gst_total = roundMoney(
          lines.reduce((sum, l) => sum + l.qty * l.prod.b2b_price * (l.prod.gst_percent / 100), 0)
        );
        const grand_total = roundMoney(subtotal + gst_total);

        if (client.outstanding + grand_total > client.credit_limit) {
          throw new Error(
            `Credit limit exceeded for ${client.business_name}: outstanding (₹${client.outstanding.toLocaleString(
              'en-IN'
            )}) + order total (₹${grand_total.toLocaleString(
              'en-IN'
            )}) exceeds limit (₹${client.credit_limit.toLocaleString('en-IN')}).`
          );
        }

        const orderId = nextSequentialId(
          'ORD-',
          localData.orders.map((o) => o.order_id),
          1001
        );
        const today = new Date().toISOString().slice(0, 10);
        const createdBy = (authProfile?.name || currentUserDisplay.name || 'Staff User').trim();
        const invoice_summary = `${lines
          .map((l) => `${l.qty}x ${l.prod.name}`)
          .join(', ')} | ${payload.paymentTerms} | PO: ${payload.poReference} | Dispatch: ${payload.dispatchDate}`;

        const newOrder: Order = {
          order_id: orderId,
          date: today,
          client_id: client.client_id,
          created_by: createdBy,
          status: 'Packing',
          subtotal,
          gst_total,
          grand_total,
          profit: 0,
          invoice_summary,
        };

        const newItems: OrderItem[] = lines.map((l) => ({
          order_id: orderId,
          product_id: l.prod.product_id,
          qty: l.qty,
          unit_price: l.prod.b2b_price,
          cost_price: 0,
          line_total: roundMoney(l.qty * l.prod.b2b_price),
        }));

        const nextData: LocalWorkspaceData = {
          ...localData,
          products: localData.products.map((p) => {
            const used = qtyByProduct.get(p.product_id) ?? 0;
            return used > 0 ? { ...p, stock_qty: Math.max(0, p.stock_qty - used) } : p;
          }),
          clients: localData.clients.map((c) =>
            c.client_id === client.client_id
              ? { ...c, outstanding: roundMoney(c.outstanding + grand_total) }
              : c
          ),
          orders: [...localData.orders, newOrder],
          orderItems: [...localData.orderItems, ...newItems],
        };

        saveLocalWorkspace(nextData);
        applyLocalWorkspace(nextData, createdBy);
        setSelectedOrderId(orderId);
        setDraftCart([]);
        setLastOrderEmailReport({ orderId, attempts: [] });
        return newOrder;
      } finally {
        mutationLockRef.current = false;
        setIsMutatingDb(false);
      }
    }

    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('any', sheetId, token);
      // Re-read the latest stock, prices, and client outstanding from Google Sheets
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const client = latest.clients.find((c) => c.client_id === payload.clientId);
      const clientRow = latest.rowNumbers.clients[payload.clientId];
      if (!client || !clientRow) {
        throw new Error('Selected client was not found in the Google Sheet.');
      }

      const qtyByProduct = new Map<string, number>();
      const lines = requestedItems.map((ci) => {
        const prod = latest.products.find((p) => p.product_id === ci.product_id);
        const prodRow = latest.rowNumbers.products[ci.product_id];
        if (!prod || !prodRow) {
          throw new Error(`Product ${ci.product_id} was not found in the Google Sheet.`);
        }
        if (!prod.is_active) {
          throw new Error(`${prod.name} is inactive and cannot be ordered.`);
        }
        if (ci.qty < prod.min_order_qty) {
          throw new Error(
            `${prod.name}: quantity (${ci.qty}) is below minimum order quantity (${prod.min_order_qty}).`
          );
        }
        qtyByProduct.set(prod.product_id, (qtyByProduct.get(prod.product_id) ?? 0) + ci.qty);
        return { prod, prodRow, qty: ci.qty };
      });

      for (const [productId, totalQty] of qtyByProduct.entries()) {
        const prod = latest.products.find((p) => p.product_id === productId)!;
        if (totalQty > prod.stock_qty) {
          throw new Error(
            `Live stock changed for ${prod.name}: requested ${totalQty}, only ${prod.stock_qty} available in Google Sheets.`
          );
        }
      }

      const subtotal = roundMoney(lines.reduce((sum, l) => sum + l.qty * l.prod.b2b_price, 0));
      const gst_total = roundMoney(
        lines.reduce((sum, l) => sum + l.qty * l.prod.b2b_price * (l.prod.gst_percent / 100), 0)
      );
      const grand_total = roundMoney(subtotal + gst_total);
      // profit = sum of (unit_price - cost_price) x qty, excluding GST
      const profit = roundMoney(
        lines.reduce((sum, l) => sum + (l.prod.b2b_price - l.prod.cost_price) * l.qty, 0)
      );

      if (client.outstanding + grand_total > client.credit_limit) {
        throw new Error(
          `Credit limit exceeded for ${client.business_name}: outstanding (₹${client.outstanding.toLocaleString(
            'en-IN'
          )}) + order total (₹${grand_total.toLocaleString(
            'en-IN'
          )}) exceeds limit (₹${client.credit_limit.toLocaleString('en-IN')}).`
        );
      }

      const orderId = nextSequentialId(
        'ORD-',
        latest.orders.map((o) => o.order_id),
        1001
      );
      const today = new Date().toISOString().slice(0, 10);
      const status: OrderStatus = 'Packing';
      const invoice_summary = `${lines
        .map((l) => `${l.qty}x ${l.prod.name}`)
        .join(', ')} | ${payload.paymentTerms} | PO: ${payload.poReference} | Dispatch: ${payload.dispatchDate}`;

      const newOrder: Order = {
        order_id: orderId,
        date: today,
        client_id: client.client_id,
        created_by: perm.user.email || currentUserDisplay.email || currentUserDisplay.name,
        status,
        subtotal,
        gst_total,
        grand_total,
        profit,
        invoice_summary,
      };

      const ordersHeaders = latest.tabHeaders['Orders'] ?? getFallbackHeaders('Orders');
      const itemsHeaders = latest.tabHeaders['Order_Items'] ?? getFallbackHeaders('Order_Items');
      const productsHeaders = latest.tabHeaders['Products'] ?? getFallbackHeaders('Products');
      const clientsHeaders = latest.tabHeaders['Clients'] ?? getFallbackHeaders('Clients');
      const emailLogHeaders = latest.tabHeaders['Email_Log'] ?? getFallbackHeaders('Email_Log');

      const ordersAppend = await appendSheetRows(sheetId, token, 'Orders', [
        buildRowAlignedToHeaders(ordersHeaders, getFallbackHeaders('Orders'), { ...newOrder }),
      ]);

      let itemsAppend: { updatedRange?: string } = {};
      try {
        itemsAppend = await appendSheetRows(
          sheetId,
          token,
          'Order_Items',
          lines.map((l) =>
            buildRowAlignedToHeaders(itemsHeaders, getFallbackHeaders('Order_Items'), {
              order_id: orderId,
              product_id: l.prod.product_id,
              qty: l.qty,
              unit_price: l.prod.b2b_price,
              cost_price: l.prod.cost_price,
              line_total: roundMoney(l.qty * l.prod.b2b_price),
            })
          )
        );
      } catch (itemsErr) {
        try {
          await deleteSheetRowsFromRange(
            sheetId,
            token,
            ordersAppend.updatedRange,
            perm.snapshot.sheets
          );
        } catch {
          // ignore rollback error; primary error will be reported
        }
        throw itemsErr;
      }

      const pushedLowStockItems: LowStockAlertItem[] = [];
      const atomicUpdates: BatchCellUpdateEntry[] = [];

      for (const [productId, totalQty] of qtyByProduct.entries()) {
        const prod = latest.products.find((p) => p.product_id === productId)!;
        const prodRow = latest.rowNumbers.products[productId];
        const nextStock = Math.max(0, prod.stock_qty - totalQty);
        atomicUpdates.push({
          tabName: 'Products',
          headers: productsHeaders,
          rowNumber: prodRow,
          fields: { stock_qty: nextStock },
        });
        if (
          prod.stock_qty >= BUSINESS_RULES.stock.criticalBelow &&
          nextStock < BUSINESS_RULES.stock.criticalBelow
        ) {
          pushedLowStockItems.push({
            product_id: prod.product_id,
            sku_barcode: prod.sku_barcode,
            name: prod.name,
            region: prod.region,
            previousStock: prod.stock_qty,
            newStock: nextStock,
          });
        }
      }

      const nextOutstanding = roundMoney(client.outstanding + grand_total);
      atomicUpdates.push({
        tabName: 'Clients',
        headers: clientsHeaders,
        rowNumber: clientRow,
        fields: { outstanding: nextOutstanding },
      });

      try {
        await batchUpdateSheetCellsByHeaders(sheetId, token, atomicUpdates);
      } catch (batchErr) {
        // Roll back newly appended Order_Items and Orders rows so no half-saved order remains
        await Promise.allSettled([
          deleteSheetRowsFromRange(sheetId, token, itemsAppend.updatedRange, perm.snapshot.sheets),
          deleteSheetRowsFromRange(sheetId, token, ordersAppend.updatedRange, perm.snapshot.sheets),
        ]);
        throw batchErr;
      }

      // Order is saved above. Now send automatic Gmail notifications (failures never cancel the order).
      const receiptLines: ReceiptLineItem[] = lines.map((l) => ({
        name: l.prod.name,
        skuBarcode: l.prod.sku_barcode,
        qty: l.qty,
        unitPrice: l.prod.b2b_price,
        gstPercent: l.prod.gst_percent,
        lineTotal: roundMoney(l.qty * l.prod.b2b_price),
      }));

      const activeAdmins = latest.users.filter(
        (u) => u.role === 'Admin' && u.active && u.email.trim()
      );
      const uniqueAdminEmails = Array.from(
        new Map(activeAdmins.map((a) => [a.email.trim().toLowerCase(), a.email.trim()])).values()
      );

      const plannedEmails: PlannedEmail[] = [];

      // 1. Receipt to client (strictly no cost or profit)
      const receiptEmail = buildOrderReceiptEmail({
        order: newOrder,
        client,
        lines: receiptLines,
      });
      plannedEmails.push({
        type: 'Order Receipt',
        recipient: client.email.trim() || 'missing-client-email',
        orderIdRef: orderId,
        subject: receiptEmail.subject,
        bodyText: receiptEmail.bodyText,
      });

      // 2. High Value order alert (>= 50000) to all active Admins
      if (grand_total >= BUSINESS_RULES.order.highValueMinGrandTotal) {
        const hvEmail = buildHighValueOrderEmail({
          order: newOrder,
          client,
          staffName: perm.user.name || currentUserDisplay.name,
          staffEmail: perm.user.email,
        });
        uniqueAdminEmails.forEach((adminEmail) => {
          plannedEmails.push({
            type: 'High Value Order Alert',
            recipient: adminEmail,
            orderIdRef: orderId,
            subject: hvEmail.subject,
            bodyText: hvEmail.bodyText,
          });
        });
      }

      // 3. Low stock alert if order pushed any product below 10
      if (pushedLowStockItems.length > 0) {
        const lowEmail = buildLowStockAlertEmail({
          order: newOrder,
          items: pushedLowStockItems,
        });
        uniqueAdminEmails.forEach((adminEmail) => {
          plannedEmails.push({
            type: 'Low Stock Alert',
            recipient: adminEmail,
            orderIdRef: orderId,
            subject: lowEmail.subject,
            bodyText: lowEmail.bodyText,
          });
        });
      }

      const emailAttempts = await dispatchAndLogEmails({
        sheetId,
        token,
        existingLogs: latest.emailLogs,
        emailLogHeaders,
        planned: plannedEmails,
      });
      setLastOrderEmailReport({ orderId, attempts: emailAttempts });

      setDraftCart([]);
      try {
        await refreshDatabase(sheetId);
      } catch {
        // Order is already persisted; ignore post-save refresh warnings
      }
      return newOrder;
    } catch (err) {
      return handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const markOrderPaid = async (orderId: string) => {
    if (mutationLockRef.current) return;
    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('admin', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const order = latest.orders.find((o) => o.order_id === orderId);
      const orderRow = latest.rowNumbers.orders[orderId];
      if (!order || !orderRow) {
        throw new Error(`Order ${orderId} was not found in the Google Sheet.`);
      }
      if (order.status.toLowerCase() === 'paid') {
        throw new Error(`Order ${orderId} is already marked Paid.`);
      }

      const ordersHeaders = latest.tabHeaders['Orders'] ?? getFallbackHeaders('Orders');
      const clientsHeaders = latest.tabHeaders['Clients'] ?? getFallbackHeaders('Clients');

      const updates: BatchCellUpdateEntry[] = [
        {
          tabName: 'Orders',
          headers: ordersHeaders,
          rowNumber: orderRow,
          fields: { status: 'Paid' },
        },
      ];

      const client = latest.clients.find((c) => c.client_id === order.client_id);
      const clientRow = latest.rowNumbers.clients[order.client_id];
      if (client && clientRow) {
        const nextOutstanding = Math.max(0, roundMoney(client.outstanding - order.grand_total));
        updates.push({
          tabName: 'Clients',
          headers: clientsHeaders,
          rowNumber: clientRow,
          fields: { outstanding: nextOutstanding },
        });
      }

      await batchUpdateSheetCellsByHeaders(sheetId, token, updates);
      await refreshDatabase(sheetId);
    } catch (err) {
      handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const advanceOrderStatus = async (orderId: string, status: OrderStatus) => {
    if (mutationLockRef.current) return;
    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('admin', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const order = latest.orders.find((o) => o.order_id === orderId);
      const orderRow = latest.rowNumbers.orders[orderId];
      if (!order || !orderRow) {
        throw new Error(`Order ${orderId} was not found in the Google Sheet.`);
      }

      const ordersHeaders = latest.tabHeaders['Orders'] ?? getFallbackHeaders('Orders');
      await updateSheetCellByHeader(
        sheetId,
        token,
        'Orders',
        ordersHeaders,
        'status',
        orderRow,
        status
      );
      await refreshDatabase(sheetId);
    } catch (err) {
      handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const submitReturnRequest = async (
    payload: SubmitReturnPayload
  ): Promise<ReturnRequest | null> => {
    if (mutationLockRef.current) return null;

    if (!payload.clientId) {
      throw new Error('Select a business client.');
    }
    if (!payload.productId) {
      throw new Error('Select a product SKU.');
    }
    if (!Number.isInteger(payload.qty) || payload.qty <= 0 || payload.qty > 10000) {
      throw new Error('Return quantity must be a whole number from 1 to 10,000.');
    }
    if (!(RETURN_REASONS as readonly string[]).includes(payload.reason)) {
      throw new Error(`Select a valid return reason (${RETURN_REASONS.join(', ')}).`);
    }
    const cleanProofUrl = payload.proofUrl.trim();
    if (cleanProofUrl && !sanitizeExternalHttpUrl(cleanProofUrl)) {
      throw new Error('Proof URL must be a valid http:// or https:// link.');
    }

    if (authModeRef.current === 'name') {
      mutationLockRef.current = true;
      setIsMutatingDb(true);
      setDbError(null);
      try {
        const localData = loadLocalWorkspace();
        const client = localData.clients.find((c) => c.client_id === payload.clientId);
        if (!client) {
          throw new Error('Selected client was not found.');
        }
        const product = localData.products.find((p) => p.product_id === payload.productId);
        if (!product) {
          throw new Error('Selected product was not found.');
        }
        if (!payload.orderId || payload.orderId === 'DIRECT') {
          throw new Error('Select a valid order belonging to this client.');
        }
        const linkedOrder = localData.orders.find((o) => o.order_id === payload.orderId);
        if (!linkedOrder) {
          throw new Error(`Linked order ${payload.orderId} was not found.`);
        }
        if (linkedOrder.client_id !== payload.clientId) {
          throw new Error(`Order ${payload.orderId} belongs to a different client than the one selected.`);
        }
        const actorName = (authProfile?.name || currentUserDisplay.name || 'Staff User').trim();
        if (linkedOrder.created_by.trim().toLowerCase() !== actorName.toLowerCase()) {
          throw new Error('Access denied. Service staff can only submit returns for their own orders.');
        }

        const matchingOrderItems = localData.orderItems.filter(
          (li) => li.order_id === payload.orderId && li.product_id === payload.productId
        );
        if (matchingOrderItems.length === 0) {
          throw new Error(
            `Product ${product.name} (${product.product_id}) was not found on order ${payload.orderId}.`
          );
        }
        const orderedQty = matchingOrderItems.reduce((sum, li) => sum + li.qty, 0);
        const orderedValue = matchingOrderItems.reduce((sum, li) => sum + li.qty * li.unit_price, 0);
        const effectiveUnitPrice = orderedQty > 0 ? orderedValue / orderedQty : product.b2b_price;

        const committedQty = getCommittedReturnQty(
          localData.returns,
          payload.orderId,
          payload.productId
        );
        const remainingQty = Math.max(0, orderedQty - committedQty);
        if (payload.qty > remainingQty) {
          throw new Error(
            `Return quantity (${payload.qty}) exceeds remaining returnable quantity (${remainingQty} of ${orderedQty} bought, ${committedQty} already returned or pending).`
          );
        }

        const returnId = nextSequentialId(
          'RET-',
          localData.returns.map((r) => r.return_id),
          301
        );
        const today = new Date().toISOString().slice(0, 10);
        const creditAmount = calculateReturnCreditAmount(
          payload.qty,
          effectiveUnitPrice,
          product.gst_percent
        );

        const newReturn: ReturnRequest = {
          return_id: returnId,
          date: today,
          order_id: payload.orderId,
          client_id: payload.clientId,
          product_id: product.product_id,
          qty: payload.qty,
          reason: payload.reason,
          credit_amount: creditAmount,
          status: 'Pending',
          handled_by: actorName,
          proof_url: cleanProofUrl,
        };

        const nextData: LocalWorkspaceData = {
          ...localData,
          returns: [...localData.returns, newReturn],
        };
        saveLocalWorkspace(nextData);
        applyLocalWorkspace(nextData, actorName);
        return newReturn;
      } finally {
        mutationLockRef.current = false;
        setIsMutatingDb(false);
      }
    }

    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('any', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const client = latest.clients.find((c) => c.client_id === payload.clientId);
      if (!client) {
        throw new Error('Selected client was not found in the Google Sheet.');
      }
      const product = latest.products.find((p) => p.product_id === payload.productId);
      if (!product) {
        throw new Error('Selected product was not found in the Google Sheet.');
      }

      if (!payload.orderId || payload.orderId === 'DIRECT') {
        throw new Error('Select a valid order belonging to this client.');
      }

      const linkedOrder = latest.orders.find((o) => o.order_id === payload.orderId);
      if (!linkedOrder) {
        throw new Error(`Linked order ${payload.orderId} was not found in the Google Sheet.`);
      }
      if (linkedOrder.client_id !== payload.clientId) {
        throw new Error(
          `Order ${payload.orderId} belongs to a different client than the one selected.`
        );
      }
      if (
        perm.role === 'service' &&
        linkedOrder.created_by.trim().toLowerCase() !== perm.user.email.trim().toLowerCase()
      ) {
        throw new Error(
          'Access denied. Service staff can only submit returns for their own orders.'
        );
      }

      const matchingOrderItems = latest.orderItems.filter(
        (li) => li.order_id === payload.orderId && li.product_id === payload.productId
      );
      if (matchingOrderItems.length === 0) {
        throw new Error(
          `Product ${product.name} (${product.product_id}) was not found on order ${payload.orderId}.`
        );
      }
      const orderedQty = matchingOrderItems.reduce((sum, li) => sum + li.qty, 0);
      const orderedValue = matchingOrderItems.reduce((sum, li) => sum + li.qty * li.unit_price, 0);
      const effectiveUnitPrice = orderedQty > 0 ? orderedValue / orderedQty : product.b2b_price;

      const committedQty = getCommittedReturnQty(latest.returns, payload.orderId, payload.productId);
      const remainingQty = Math.max(0, orderedQty - committedQty);
      if (payload.qty > remainingQty) {
        throw new Error(
          `Return quantity (${payload.qty}) exceeds remaining returnable quantity (${remainingQty} of ${orderedQty} bought, ${committedQty} already returned or pending).`
        );
      }

      const returnsHeaders = latest.tabHeaders['Returns'] ?? getFallbackHeaders('Returns');
      const emailLogHeaders = latest.tabHeaders['Email_Log'] ?? getFallbackHeaders('Email_Log');

      const returnId = nextSequentialId(
        'RET-',
        latest.returns.map((r) => r.return_id),
        301
      );
      const today = new Date().toISOString().slice(0, 10);
      // T14 formula: credit_amount = qty * unit_price * (1 + gst_percent / 100)
      const creditAmount = calculateReturnCreditAmount(
        payload.qty,
        effectiveUnitPrice,
        product.gst_percent
      );

      const newReturn: ReturnRequest = {
        return_id: returnId,
        date: today,
        order_id: payload.orderId,
        client_id: payload.clientId,
        product_id: product.product_id,
        qty: payload.qty,
        reason: payload.reason,
        credit_amount: creditAmount,
        status: 'Pending',
        handled_by: perm.user.email || currentUserDisplay.email || currentUserDisplay.name,
        proof_url: cleanProofUrl,
      };

      await appendSheetRows(sheetId, token, 'Returns', [
        buildRowAlignedToHeaders(returnsHeaders, getFallbackHeaders('Returns'), { ...newReturn }),
      ]);

      // Email all active Admins about the new return request (failures never cancel return)
      const requestedByName =
        perm.user.name && perm.user.email
          ? `${perm.user.name} (${perm.user.email})`
          : perm.user.email || currentUserDisplay.name;
      const returnEmail = buildReturnRequestedEmail({
        ret: newReturn,
        client,
        product,
        requestedByName,
      });

      const activeAdmins = latest.users.filter(
        (u) => u.role === 'Admin' && u.active && u.email.trim()
      );
      const uniqueAdminEmails = Array.from(
        new Map(activeAdmins.map((a) => [a.email.trim().toLowerCase(), a.email.trim()])).values()
      );

      await dispatchAndLogEmails({
        sheetId,
        token,
        existingLogs: latest.emailLogs,
        emailLogHeaders,
        planned: uniqueAdminEmails.map((adminEmail) => ({
          type: 'Return Requested',
          recipient: adminEmail,
          orderIdRef: formatReturnLogReference(newReturn),
          subject: returnEmail.subject,
          bodyText: returnEmail.bodyText,
        })),
      });

      await refreshDatabase(sheetId);
      return newReturn;
    } catch (err) {
      return handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const decideReturn = async (returnId: string, outcome: 'Approved' | 'Rejected') => {
    if (mutationLockRef.current) return;

    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('admin', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const ret = latest.returns.find((r) => r.return_id === returnId);
      const retRow = latest.rowNumbers.returns[returnId];
      if (!ret || !retRow) {
        throw new Error(`Return ${returnId} was not found in the Google Sheet.`);
      }
      if (ret.status !== 'Pending') {
        throw new Error(`Return ${returnId} is already ${ret.status}. Duplicate decision prevented.`);
      }

      const returnsHeaders = latest.tabHeaders['Returns'] ?? getFallbackHeaders('Returns');
      const clientsHeaders = latest.tabHeaders['Clients'] ?? getFallbackHeaders('Clients');
      const productsHeaders = latest.tabHeaders['Products'] ?? getFallbackHeaders('Products');
      const emailLogHeaders = latest.tabHeaders['Email_Log'] ?? getFallbackHeaders('Email_Log');

      const handler = perm.user.email || currentUserDisplay.email || currentUserDisplay.name;
      const client = latest.clients.find((c) => c.client_id === ret.client_id);
      const clientRow = latest.rowNumbers.clients[ret.client_id];
      const product = latest.products.find((p) => p.product_id === ret.product_id);
      const productRow = latest.rowNumbers.products[ret.product_id];
      let updatedOutstanding: number | undefined;

      const batchEntries: BatchCellUpdateEntry[] = [
        {
          tabName: 'Returns',
          headers: returnsHeaders,
          rowNumber: retRow,
          fields: { status: outcome, handled_by: handler },
        },
      ];

      if (outcome === 'Approved') {
        if (client && clientRow) {
          updatedOutstanding = Math.max(0, roundMoney(client.outstanding - ret.credit_amount));
          batchEntries.push({
            tabName: 'Clients',
            headers: clientsHeaders,
            rowNumber: clientRow,
            fields: { outstanding: updatedOutstanding },
          });
        }
        // T14: Add stock back ONLY if reason is Wrong Item or Excess (never Damaged/Expired)
        if (isRestockableReturnReason(ret.reason) && product && productRow) {
          batchEntries.push({
            tabName: 'Products',
            headers: productsHeaders,
            rowNumber: productRow,
            fields: { stock_qty: product.stock_qty + ret.qty },
          });
        }
      }

      await batchUpdateSheetCellsByHeaders(sheetId, token, batchEntries);

      if (client) {
        const product = latest.products.find((p) => p.product_id === ret.product_id);
        const decisionEmail = buildReturnDecisionEmail({
          ret,
          client,
          product,
          outcome,
          handledByName: perm.user.name ? `${perm.user.name} (${handler})` : handler,
          updatedOutstanding,
        });

        await dispatchAndLogEmails({
          sheetId,
          token,
          existingLogs: latest.emailLogs,
          emailLogHeaders,
          planned: [
            {
              type: outcome === 'Approved' ? 'Return Approved' : 'Return Rejected',
              recipient: client.email.trim() || 'missing-client-email',
              orderIdRef: formatReturnLogReference(ret),
              subject: decisionEmail.subject,
              bodyText: decisionEmail.bodyText,
            },
          ],
        });
      }

      await refreshDatabase(sheetId);
    } catch (err) {
      handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const confirmRestock = async (
    payload: ConfirmRestockPayload
  ): Promise<RestockRecord | null> => {
    if (mutationLockRef.current) return null;

    if (!payload.productId) {
      throw new Error('Select a product to restock.');
    }
    if (
      !Number.isInteger(payload.qty) ||
      payload.qty < BUSINESS_RULES.restock.minQty ||
      payload.qty > BUSINESS_RULES.restock.maxQty
    ) {
      throw new Error(
        `Restock quantity must be a whole number from ${BUSINESS_RULES.restock.minQty} to ${BUSINESS_RULES.restock.maxQty.toLocaleString(
          'en-IN'
        )}.`
      );
    }
    if (!Number.isFinite(payload.unitCost) || payload.unitCost <= 0) {
      throw new Error('Unit cost must be greater than 0.');
    }

    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('admin', sheetId, token);
      // Re-read the latest stock from Google Sheets before increasing stock_qty
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const product = latest.products.find((p) => p.product_id === payload.productId);
      const prodRow = latest.rowNumbers.products[payload.productId];
      if (!product || !prodRow) {
        throw new Error('Selected product was not found in the Google Sheet.');
      }

      const restockId = nextSequentialId(
        'RST-',
        latest.restocks.map((r) => r.restock_id),
        4001
      );
      const today = new Date().toISOString().slice(0, 10);
      const doneBy = perm.user.email || currentUserDisplay.email || currentUserDisplay.name;

      const record: RestockRecord = {
        restock_id: restockId,
        date: today,
        product_id: product.product_id,
        qty: payload.qty,
        unit_cost: roundMoney(payload.unitCost),
        done_by: doneBy,
      };

      const restocksHeaders = latest.tabHeaders['Restocks'] ?? getFallbackHeaders('Restocks');
      const productsHeaders = latest.tabHeaders['Products'] ?? getFallbackHeaders('Products');

      const restockAppend = await appendSheetRows(sheetId, token, 'Restocks', [
        buildRowAlignedToHeaders(restocksHeaders, getFallbackHeaders('Restocks'), { ...record }),
      ]);
      // Increase stock_qty while keeping product cost_price unchanged
      try {
        await updateSheetCellByHeader(
          sheetId,
          token,
          'Products',
          productsHeaders,
          'stock_qty',
          prodRow,
          product.stock_qty + payload.qty
        );
      } catch (stockErr) {
        try {
          await deleteSheetRowsFromRange(
            sheetId,
            token,
            restockAppend.updatedRange,
            perm.snapshot.sheets
          );
        } catch {
          // ignore rollback error
        }
        throw stockErr;
      }

      await refreshDatabase(sheetId);
      return record;
    } catch (err) {
      return handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const addClient = async (payload: NewClientPayload) => {
    if (mutationLockRef.current) return;

    const cleanBusiness = payload.business_name.trim();
    const cleanGstin = payload.gstin.trim();
    const cleanContact = payload.contact_name.trim();
    const cleanEmail = payload.email.trim();
    const cleanPhone = payload.phone.trim();

    if (!cleanBusiness) {
      throw new Error('Business name is required.');
    }
    if (!cleanContact) {
      throw new Error('Contact name is required.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid client email address.');
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      throw new Error('Please enter a valid phone number.');
    }
    if (cleanGstin.length < 5) {
      throw new Error('Please enter a valid GSTIN.');
    }
    if (!Number.isFinite(payload.credit_limit) || payload.credit_limit < 0) {
      throw new Error('Credit limit must be 0 or greater.');
    }

    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('admin', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const clientId = nextSequentialId(
        'C',
        latest.clients.map((c) => c.client_id),
        1
      );
      const paddedId = clientId.replace(/^C(\d+)$/, (_, n) => `C${String(n).padStart(3, '0')}`);
      const clientsHeaders = latest.tabHeaders['Clients'] ?? getFallbackHeaders('Clients');

      await appendSheetRows(sheetId, token, 'Clients', [
        buildRowAlignedToHeaders(clientsHeaders, getFallbackHeaders('Clients'), {
          client_id: paddedId,
          business_name: cleanBusiness,
          gstin: cleanGstin,
          contact_name: cleanContact,
          email: cleanEmail,
          phone: cleanPhone,
          region: payload.region,
          credit_limit: roundMoney(payload.credit_limit),
          outstanding: 0,
          payment_terms: payload.payment_terms.trim() || 'Net 15',
        }),
      ]);
      await refreshDatabase(sheetId);
    } catch (err) {
      handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const toggleUserActive = async (email: string) => {
    if (mutationLockRef.current) return;
    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('admin', sheetId, token);
      const usr = perm.snapshot.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      const userRow = perm.snapshot.userRowNumbers[email.toLowerCase()];
      if (!usr || !userRow) {
        throw new Error(`User ${email} was not found in the Users tab.`);
      }
      const nextVal = !usr.active;
      const usersHeaders = perm.snapshot.usersHeaders.length
        ? perm.snapshot.usersHeaders
        : getFallbackHeaders('Users');

      await updateSheetCellByHeader(
        sheetId,
        token,
        'Users',
        usersHeaders,
        'active',
        userRow,
        nextVal
      );
      await refreshDatabase(sheetId);
    } catch (err) {
      handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const saveProduct = async (payload: SaveProductPayload): Promise<Product | null> => {
    if (mutationLockRef.current) return null;

    const cleanName = payload.name.trim();
    const cleanSku = payload.sku_barcode.trim();
    const cleanCategory = payload.category.trim();
    if (!cleanName || !cleanSku || !cleanCategory) {
      throw new Error('Product name, SKU barcode, and category are required.');
    }
    if (!Number.isFinite(payload.cost_price) || payload.cost_price < 0) {
      throw new Error('Cost price must be 0 or greater.');
    }
    if (!Number.isFinite(payload.b2b_price) || payload.b2b_price <= 0) {
      throw new Error('B2B price must be greater than 0.');
    }
    if (!Number.isFinite(payload.gst_percent) || payload.gst_percent < 0 || payload.gst_percent > 28) {
      throw new Error('GST % must be between 0 and 28.');
    }
    if (!Number.isInteger(payload.min_order_qty) || payload.min_order_qty <= 0) {
      throw new Error('Minimum order quantity must be a whole number above 0.');
    }
    if (!Number.isInteger(payload.stock_qty) || payload.stock_qty < 0) {
      throw new Error('Stock quantity must be a whole number (0 or more).');
    }

    const { sheetId, token } = requireSheetAndToken();
    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);

    try {
      const perm = await verifyLivePermission('admin', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const dupSku = latest.products.find(
        (p) =>
          p.sku_barcode.trim().toLowerCase() === cleanSku.toLowerCase() &&
          p.product_id !== payload.product_id
      );
      if (dupSku) {
        throw new Error(`SKU barcode "${cleanSku}" is already used by ${dupSku.name} (${dupSku.product_id}).`);
      }

      const productsHeaders = latest.tabHeaders['Products'] ?? getFallbackHeaders('Products');
      const existingRow = payload.product_id ? latest.rowNumbers.products[payload.product_id] : undefined;

      const productId =
        payload.product_id && existingRow
          ? payload.product_id
          : nextSequentialId(
              'P',
              latest.products.map((p) => p.product_id),
              1
            ).replace(/^P(\d+)$/, (_, n) => `P${String(n).padStart(3, '0')}`);

      const record: Product = {
        product_id: productId,
        sku_barcode: cleanSku,
        name: cleanName,
        category: cleanCategory,
        region: payload.region,
        attributes: payload.attributes.trim(),
        description: payload.description.trim(),
        image_url: payload.image_url.trim(),
        cost_price: roundMoney(payload.cost_price),
        b2b_price: roundMoney(payload.b2b_price),
        gst_percent: roundMoney(payload.gst_percent),
        min_order_qty: Math.max(1, Math.round(payload.min_order_qty)),
        stock_qty: Math.max(0, Math.round(payload.stock_qty)),
        is_active: payload.is_active,
      };

      if (existingRow) {
        await updateSheetFieldsByHeaders(sheetId, token, 'Products', productsHeaders, existingRow, {
          ...record,
        });
      } else {
        await appendSheetRows(sheetId, token, 'Products', [
          buildRowAlignedToHeaders(productsHeaders, getFallbackHeaders('Products'), { ...record }),
        ]);
      }

      await refreshDatabase(sheetId);
      setSelectedProductId(productId);
      return record;
    } catch (err) {
      return handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const saveOrderInvoiceSummary = async (orderId: string, summary: string) => {
    const cleanSummary = summary.trim();
    if (!cleanSummary || mutationLockRef.current) return;

    if (authModeRef.current === 'name') {
      const localData = loadLocalWorkspace();
      const actorName = (authProfile?.name || currentUserDisplay.name || 'Staff User').trim();
      const targetOrder = localData.orders.find((o) => o.order_id === orderId);
      if (!targetOrder) {
        throw new Error(`Order ${orderId} was not found.`);
      }
      if (targetOrder.created_by.trim().toLowerCase() !== actorName.toLowerCase()) {
        throw new Error('Access not allowed. You can only update summaries for your own orders.');
      }
      const nextData: LocalWorkspaceData = {
        ...localData,
        orders: localData.orders.map((o) =>
          o.order_id === orderId ? { ...o, invoice_summary: cleanSummary } : o
        ),
      };
      saveLocalWorkspace(nextData);
      applyLocalWorkspace(nextData, actorName);
      return;
    }

    const { sheetId, token } = requireSheetAndToken();

    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);
    try {
      const perm = await verifyLivePermission('any', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const targetOrder = latest.orders.find((o) => o.order_id === orderId);
      const targetRow = latest.rowNumbers.orders[orderId];
      const targetHeaders = latest.tabHeaders['Orders'] ?? getFallbackHeaders('Orders');

      if (!targetOrder || !targetRow) {
        throw new Error(`Order ${orderId} was not found in the Orders Google Sheet tab.`);
      }
      if (
        perm.role === 'service' &&
        targetOrder.created_by.trim().toLowerCase() !== perm.user.email.trim().toLowerCase()
      ) {
        throw new Error('Access not allowed. You can only update summaries for your own orders.');
      }

      await updateSheetCellByHeader(
        sheetId,
        token,
        'Orders',
        targetHeaders,
        'invoice_summary',
        targetRow,
        cleanSummary
      );
      setOrders((prev) =>
        prev.map((o) => (o.order_id === orderId ? { ...o, invoice_summary: cleanSummary } : o))
      );
      await refreshDatabase(sheetId);
    } catch (err) {
      handleApiError(err);
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const resendEmailLog = async (
    targetLog: EmailLogEntry
  ): Promise<{ ok: boolean; error?: string }> => {
    if (mutationLockRef.current) {
      return { ok: false, error: 'Another operation is already in progress.' };
    }

    const { sheetId, token } = requireSheetAndToken();
    mutationLockRef.current = true;
    setIsMutatingDb(true);
    setDbError(null);

    try {
      const perm = await verifyLivePermission('any', sheetId, token);
      const latest = await loadDatabaseFromSheets(sheetId, token, perm.snapshot);
      applyLoadedDatabase(latest, perm.role, perm.user.email);

      const typeNorm = targetLog.type.trim().toLowerCase();
      if (perm.role === 'service') {
        const orderMatch = latest.orders.find((o) => o.order_id === targetLog.order_id);
        if (
          typeNorm !== 'order receipt' ||
          !orderMatch ||
          orderMatch.created_by.trim().toLowerCase() !== perm.user.email.trim().toLowerCase()
        ) {
          throw new Error('Access not allowed. Only Admins can resend alert emails.');
        }
      }

      const emailLogHeaders = latest.tabHeaders['Email_Log'] ?? getFallbackHeaders('Email_Log');
      const targetDedup = buildEmailDedupKey(
        targetLog.type,
        targetLog.recipient,
        targetLog.order_id
      );

      // Never send the same alert twice if another row already recorded it as Sent
      const alreadySent = latest.emailLogs.some(
        (entry) =>
          entry.status.trim().toLowerCase() === 'sent' &&
          buildEmailDedupKey(entry.type, entry.recipient, entry.order_id) === targetDedup
      );
      if (alreadySent) {
        if (targetLog.rowNumber) {
          await updateSheetFieldsByHeaders(
            sheetId,
            token,
            'Email_Log',
            emailLogHeaders,
            targetLog.rowNumber,
            { status: 'Sent' }
          );
          await refreshDatabase(sheetId);
        }
        return {
          ok: false,
          error: 'This email has already been sent for this record. Duplicate send prevented.',
        };
      }

      // Reconstruct the email payload from live Google Sheet data
      let subject = `Happy Mart Notification — ${targetLog.order_id}`;
      let bodyText = '';

      if (typeNorm === 'order receipt') {
        const order = latest.orders.find((o) => o.order_id === targetLog.order_id);
        const client = order
          ? latest.clients.find((c) => c.client_id === order.client_id)
          : undefined;
        if (!order || !client) {
          throw new Error(`Order ${targetLog.order_id} or its client was not found in the sheet.`);
        }
        const items = latest.orderItems
          .filter((li) => li.order_id === order.order_id)
          .map((li) => {
            const prod = latest.products.find((p) => p.product_id === li.product_id);
            return {
              name: prod?.name ?? li.product_id,
              skuBarcode: prod?.sku_barcode,
              qty: li.qty,
              unitPrice: li.unit_price,
              gstPercent: prod?.gst_percent ?? 5,
              lineTotal: li.line_total,
            };
          });
        ({ subject, bodyText } = buildOrderReceiptEmail({ order, client, lines: items }));
      } else if (typeNorm === 'high value order alert') {
        const order = latest.orders.find((o) => o.order_id === targetLog.order_id);
        const client = order
          ? latest.clients.find((c) => c.client_id === order.client_id)
          : undefined;
        if (!order || !client) {
          throw new Error(`Order ${targetLog.order_id} or its client was not found in the sheet.`);
        }
        const creator = latest.users.find(
          (u) => u.email.trim().toLowerCase() === order.created_by.trim().toLowerCase()
        );
        ({ subject, bodyText } = buildHighValueOrderEmail({
          order,
          client,
          staffName: creator?.name ?? order.created_by,
          staffEmail: order.created_by,
        }));
      } else if (typeNorm === 'low stock alert') {
        const order = latest.orders.find((o) => o.order_id === targetLog.order_id);
        if (!order) {
          throw new Error(`Order ${targetLog.order_id} was not found in the sheet.`);
        }
        const itemsInOrder = latest.orderItems.filter((li) => li.order_id === order.order_id);
        const lowItems: LowStockAlertItem[] = [];
        const seenProd = new Set<string>();
        itemsInOrder.forEach((li) => {
          if (seenProd.has(li.product_id)) return;
          seenProd.add(li.product_id);
          const prod = latest.products.find((p) => p.product_id === li.product_id);
          if (prod && prod.stock_qty < BUSINESS_RULES.stock.criticalBelow) {
            lowItems.push({
              product_id: prod.product_id,
              sku_barcode: prod.sku_barcode,
              name: prod.name,
              region: prod.region,
              newStock: prod.stock_qty,
            });
          }
        });
        if (lowItems.length === 0) {
          itemsInOrder.forEach((li) => {
            const prod = latest.products.find((p) => p.product_id === li.product_id);
            if (prod) {
              lowItems.push({
                product_id: prod.product_id,
                sku_barcode: prod.sku_barcode,
                name: prod.name,
                region: prod.region,
                newStock: prod.stock_qty,
              });
            }
          });
        }
        ({ subject, bodyText } = buildLowStockAlertEmail({ order, items: lowItems }));
      } else if (
        typeNorm === 'return requested' ||
        typeNorm === 'return approved' ||
        typeNorm === 'return rejected'
      ) {
        const retIdMatch = targetLog.order_id.match(/RET-\d+/i);
        const ret =
          (retIdMatch
            ? latest.returns.find(
                (r) => r.return_id.toUpperCase() === retIdMatch[0].toUpperCase()
              )
            : undefined) ??
          latest.returns.find(
            (r) => formatReturnLogReference(r).toLowerCase() === targetLog.order_id.toLowerCase()
          ) ??
          latest.returns.find((r) => r.order_id === targetLog.order_id);

        if (!ret) {
          throw new Error(`Return record for "${targetLog.order_id}" was not found in the sheet.`);
        }
        const client = latest.clients.find((c) => c.client_id === ret.client_id);
        const product = latest.products.find((p) => p.product_id === ret.product_id);

        if (typeNorm === 'return requested') {
          const reqUser = latest.users.find(
            (u) => u.email.trim().toLowerCase() === ret.handled_by.trim().toLowerCase()
          );
          ({ subject, bodyText } = buildReturnRequestedEmail({
            ret,
            client,
            product,
            requestedByName: reqUser?.name ? `${reqUser.name} (${ret.handled_by})` : ret.handled_by,
          }));
        } else {
          if (!client) {
            throw new Error(`Client ${ret.client_id} was not found in the sheet.`);
          }
          const handlerUser = latest.users.find(
            (u) => u.email.trim().toLowerCase() === ret.handled_by.trim().toLowerCase()
          );
          ({ subject, bodyText } = buildReturnDecisionEmail({
            ret,
            client,
            product,
            outcome: typeNorm === 'return approved' ? 'Approved' : 'Rejected',
            handledByName: handlerUser?.name
              ? `${handlerUser.name} (${ret.handled_by})`
              : ret.handled_by,
            updatedOutstanding: typeNorm === 'return approved' ? client.outstanding : undefined,
          }));
        }
      } else {
        throw new Error(`Unsupported email log type "${targetLog.type}".`);
      }

      const sendRes = await sendGmailMessage({
        accessToken: token,
        to: targetLog.recipient,
        subject,
        bodyText,
      });

      const nextStatus: 'Sent' | 'Failed' = sendRes.ok ? 'Sent' : 'Failed';
      const nowIso = new Date().toISOString();

      const matchedLiveRow =
        targetLog.rowNumber ??
        latest.emailLogs.find(
          (e) =>
            e.status.trim().toLowerCase() === 'failed' &&
            buildEmailDedupKey(e.type, e.recipient, e.order_id) === targetDedup
        )?.rowNumber;

      if (matchedLiveRow) {
        await updateSheetFieldsByHeaders(
          sheetId,
          token,
          'Email_Log',
          emailLogHeaders,
          matchedLiveRow,
          { time: nowIso, status: nextStatus }
        );
      } else {
        await appendSheetRows(sheetId, token, 'Email_Log', [
          buildRowAlignedToHeaders(emailLogHeaders, getFallbackHeaders('Email_Log'), {
            time: nowIso,
            type: targetLog.type,
            recipient: targetLog.recipient,
            order_id: targetLog.order_id,
            status: nextStatus,
          }),
        ]);
      }

      await refreshDatabase(sheetId);
      return { ok: sendRes.ok, error: sendRes.error };
    } catch (err) {
      return {
        ok: false,
        error: formatSheetsErrorMessage(err),
      };
    } finally {
      mutationLockRef.current = false;
      setIsMutatingDb(false);
    }
  };

  const updateSettings = (next: AppSettings) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setDbError('You are offline. Saving settings is disabled until your internet connection returns.');
      return;
    }
    if (verifiedRole !== 'admin') return;
    saveConfig({ settings: next });
  };

  const requestConfirmation = useCallback((req: ConfirmDialogRequest) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setDbError('You are offline. Saving is disabled until your internet connection returns.');
      return;
    }
    if (confirmOpenRef.current || confirmLockRef.current || mutationLockRef.current) return;
    confirmOpenRef.current = true;
    setConfirmReq(req);
  }, []);

  const handleConfirmProceed = async () => {
    if (!confirmReq || confirmLockRef.current || mutationLockRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setDbError('You are offline. Saving is disabled until your internet connection returns.');
      confirmOpenRef.current = false;
      setConfirmReq(null);
      return;
    }
    confirmLockRef.current = true;
    try {
      await confirmReq.onConfirm();
      confirmOpenRef.current = false;
      setConfirmReq(null);
    } catch (err) {
      setDbError(formatSheetsErrorMessage(err));
      confirmOpenRef.current = false;
      setConfirmReq(null);
    } finally {
      confirmLockRef.current = false;
    }
  };

  return (
    <AppContext.Provider
      value={{
        isCheckingAuth,
        needsAuth,
        authMode,
        authProfile,
        authError,
        accessStatus,
        accessDeniedReason,
        verifiedUser,
        verifiedRole,
        role: effectiveRole,
        routeAdminOnlyDenied,
        currentUserDisplay,
        signInWithGoogle,
        signInWithName,
        signOut,
        screen,
        selectedProductId,
        selectedOrderId,
        restockProductId,
        catalogueStockFilter,
        setCatalogueStockFilter,
        alertsOpen,
        setAlertsOpen,
        navigate,
        goBack,
        isOnline,
        config,
        spreadsheetId,
        spreadsheetTitle,
        isLoadingDb,
        isMutatingDb,
        dbError,
        clearDbError: () => setDbError(null),
        lastSyncedAt,
        missingTabs,
        tabHeaders,
        tabRowCounts,
        lastSetupResults,
        saveConfig,
        connectSpreadsheet,
        clearSpreadsheetConnection,
        refreshDatabase,
        runDatabaseSetup,
        createAndSetupSpreadsheet,
        users,
        categories,
        products,
        clients,
        orders,
        orderItems,
        restocks,
        returns,
        emailLogs,
        draftCart,
        lowStockProducts,
        criticalStockProducts,
        pendingReturnsCount,
        addToDraftCart,
        updateDraftCartQty,
        removeFromDraftCart,
        setDraftCartItems,
        requestConfirmation,
        placeBulkOrder,
        markOrderPaid,
        advanceOrderStatus,
        submitReturnRequest,
        decideReturn,
        confirmRestock,
        addClient,
        saveProduct,
        saveOrderInvoiceSummary,
        resendEmailLog,
        lastOrderEmailReport,
        clearLastOrderEmailReport: () => setLastOrderEmailReport(null),
        toggleUserActive,
        updateSettings,
      }}
    >
      {children}
      <ConfirmDialog
        request={confirmReq}
        busy={isMutatingDb}
        onCancel={() => {
          confirmOpenRef.current = false;
          setConfirmReq(null);
        }}
        onConfirm={handleConfirmProceed}
      />
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
