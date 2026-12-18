import {
  EmailLogEntry,
  Order,
  OrderItem,
  Product,
  RestockRecord,
  ReturnRequest,
  ReturnStatus,
  SheetCategory,
  SheetUser,
  TabSetupResult,
  WholesaleClient,
  ZoneRegion,
} from '../types';
import {
  buildInitialSeedRows,
  DATABASE_TABS,
  SetupSeedConfig,
} from './sheetsSchema';

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

export function formatSheetsErrorMessage(err: unknown): string {
  if (err instanceof SheetsApiError) {
    if (err.status === 401) {
      return 'Your Google Sheets session expired. Please sign in with Google again.';
    }
    if (err.status === 403) {
      return 'Permission denied for this Google Sheet. Verify your signed-in Google account has Editor access to this spreadsheet.';
    }
    if (err.status === 404) {
      return 'Google Sheet not found. Check that the pasted Google Sheet URL or Spreadsheet ID is correct.';
    }
    if (err.status === 429) {
      return 'Google Sheets API rate limit reached. Wait a few seconds and click Refresh.';
    }
    return `Google Sheets error (${err.status}): ${err.message}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'Unable to reach Google Sheets. Check your connection and try again.';
}

export function colIndexToA1(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || 'A';
}

export function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, '_');
}

export function findHeaderColumnIndex(headers: string[], targetColumn: string): number {
  const target = normalizeHeader(targetColumn);
  return headers.findIndex((h) => normalizeHeader(h) === target);
}

export function buildRowAlignedToHeaders(
  sheetHeaders: string[],
  fallbackHeaders: string[],
  record: Record<string, string | number | boolean>
): (string | number | boolean)[] {
  const effectiveHeaders = sheetHeaders.length > 0 ? sheetHeaders : fallbackHeaders;
  const normalizedRecord: Record<string, string | number | boolean> = {};
  Object.entries(record).forEach(([k, v]) => {
    normalizedRecord[normalizeHeader(k)] = v;
  });

  return effectiveHeaders.map((header) => {
    const key = normalizeHeader(header);
    return key in normalizedRecord ? normalizedRecord[key] : '';
  });
}

/**
 * Prevents spreadsheet formula injection when writing untrusted strings with
 * valueInputOption=USER_ENTERED. Numbers and booleans are preserved as-is.
 */
export function sanitizeSheetCellValue(
  value: string | number | boolean
): string | number | boolean {
  if (typeof value !== 'string') return value;
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  if (!res.ok) {
    let errMsg = `Google Sheets API error (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.error?.message) {
        errMsg = errBody.error.message;
      }
    } catch {
      // ignore JSON parse failure
    }
    throw new SheetsApiError(errMsg, res.status);
  }
  return res.json() as Promise<T>;
}

interface SpreadsheetMetadata {
  properties: { title: string };
  sheets: { properties: { sheetId: number; title: string } }[];
}

interface BatchGetResponse {
  spreadsheetId: string;
  valueRanges: { range: string; values?: string[][] }[];
}

function toBool(val: unknown, fallback = true): boolean {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  if (!s) return fallback;
  return s === 'true' || s === '1' || s === 'yes';
}

function toNum(val: unknown, fallback = 0): number {
  const raw = String(val ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

function toRegion(val: unknown): ZoneRegion {
  const s = String(val ?? '').trim().toLowerCase();
  if (s === 'north') return 'North';
  if (s === 'west') return 'West';
  return 'South';
}

export interface SheetRowNumbers {
  users: Record<string, number>;
  products: Record<string, number>;
  clients: Record<string, number>;
  orders: Record<string, number>;
  returns: Record<string, number>;
}

export interface LoadedDatabase {
  spreadsheetTitle: string;
  existingTabs: string[];
  missingTabs: string[];
  tabHeaders: Record<string, string[]>;
  tabRowCounts: Record<string, number>;
  rowNumbers: SheetRowNumbers;
  users: SheetUser[];
  categories: SheetCategory[];
  products: Product[];
  clients: WholesaleClient[];
  orders: Order[];
  orderItems: OrderItem[];
  restocks: RestockRecord[];
  returns: ReturnRequest[];
  emailLogs: EmailLogEntry[];
}

function buildHeaderIndexMap(headerRow: string[]): Map<string, number> {
  const map = new Map<string, number>();
  headerRow.forEach((h, idx) => {
    const norm = normalizeHeader(String(h ?? ''));
    if (norm && !map.has(norm)) {
      map.set(norm, idx);
    }
  });
  return map;
}

function getCell(row: string[], headerMap: Map<string, number>, colName: string): string {
  const idx = headerMap.get(normalizeHeader(colName));
  if (idx === undefined) return '';
  return String(row[idx] ?? '').trim();
}

export async function setupHappyMartDatabase(
  spreadsheetId: string,
  accessToken: string,
  seedConfig: SetupSeedConfig
): Promise<{ title: string; results: TabSetupResult[] }> {
  // 1. Inspect existing spreadsheet metadata
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    `${SHEETS_BASE}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  const existingTitles = new Set(meta.sheets.map((s) => s.properties.title));
  const missingTabs = DATABASE_TABS.filter((t) => !existingTitles.has(t.name));

  // 2. Create only missing tabs
  if (missingTabs.length > 0) {
    await sheetsFetch(`${SHEETS_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((t) => ({
          addSheet: {
            properties: {
              title: t.name,
            },
          },
        })),
      }),
    });
  }

  // 3. Read current values from all 9 tabs to guarantee we NEVER overwrite existing data
  const rangesParam = DATABASE_TABS.map(
    (t) => `ranges=${encodeURIComponent(`'${t.name}'!A1:Z1000`)}`
  ).join('&');

  const beforeGet = await sheetsFetch<BatchGetResponse>(
    `${SHEETS_BASE}/${spreadsheetId}/values:batchGet?${rangesParam}`,
    accessToken
  );

  const seedMap = buildInitialSeedRows(seedConfig);
  const updates: { range: string; values: (string | number | boolean)[][] }[] = [];
  const actionsByTab: Record<string, TabSetupResult['action']> = {};

  DATABASE_TABS.forEach((tab, idx) => {
    const existingRows = beforeGet.valueRanges[idx]?.values ?? [];
    const hasAnyData = existingRows.some((row) =>
      row.some((cell) => String(cell ?? '').trim() !== '')
    );

    if (hasAnyData) {
      actionsByTab[tab.name] = 'skipped_existing';
      return;
    }

    const sampleRows = seedMap[tab.name] ?? [];
    const payloadRows: (string | number | boolean)[][] = [tab.headers, ...sampleRows];
    updates.push({
      range: `'${tab.name}'!A1`,
      values: payloadRows,
    });
    actionsByTab[tab.name] = tab.headersOnly ? 'headers_created' : 'created_and_seeded';
  });

  // 4. Write only empty tabs
  if (updates.length > 0) {
    await sheetsFetch(`${SHEETS_BASE}/${spreadsheetId}/values:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: updates,
      }),
    });
  }

  // 5. Re-read all tabs to report exact live row counts
  const afterGet = await sheetsFetch<BatchGetResponse>(
    `${SHEETS_BASE}/${spreadsheetId}/values:batchGet?${rangesParam}`,
    accessToken
  );

  const results: TabSetupResult[] = DATABASE_TABS.map((tab, idx) => {
    const rows = afterGet.valueRanges[idx]?.values ?? [];
    const nonEmptyRows = rows.filter((row) =>
      row.some((cell) => String(cell ?? '').trim() !== '')
    );
    const totalRows = nonEmptyRows.length;
    const dataRows = Math.max(0, totalRows - 1);
    return {
      tabName: tab.name,
      action: actionsByTab[tab.name],
      totalRows,
      dataRows,
    };
  });

  return {
    title: meta.properties.title,
    results,
  };
}

/**
 * Creates a brand-new Google Sheet with all 9 Happy Mart tabs and initial sample data
 * using the existing https://www.googleapis.com/auth/spreadsheets OAuth scope.
 */
export async function createAndSetupHappyMartDatabase(
  accessToken: string,
  seedConfig: SetupSeedConfig,
  title = 'Happy Mart Wholesale Database'
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string; results: TabSetupResult[] }> {
  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
  }>(`${SHEETS_BASE}`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: DATABASE_TABS.map((tab) => ({
        properties: { title: tab.name },
      })),
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  const setup = await setupHappyMartDatabase(spreadsheetId, accessToken, seedConfig);
  return {
    spreadsheetId,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: setup.title,
    results: setup.results,
  };
}

export interface SheetPropertiesInfo {
  sheetId: number;
  title: string;
}

export interface UsersAuthSnapshot {
  spreadsheetTitle: string;
  hasUsersTab: boolean;
  users: SheetUser[];
  sheets: SheetPropertiesInfo[];
  usersHeaders: string[];
  userRowNumbers: Record<string, number>;
  usersTotalRows: number;
}

function parseUsersRows(rawRows: string[][]): {
  users: SheetUser[];
  usersHeaders: string[];
  userRowNumbers: Record<string, number>;
  usersTotalRows: number;
} {
  const headerRow = (rawRows[0] ?? []).map((cell) => String(cell ?? '').trim());
  const hm = buildHeaderIndexMap(headerRow);

  const users: SheetUser[] = [];
  const userRowNumbers: Record<string, number> = {};
  let nonEmptyDataRows = 0;

  for (let rIdx = 1; rIdx < rawRows.length; rIdx++) {
    const row = rawRows[rIdx] ?? [];
    const hasContent = row.some((c) => String(c ?? '').trim() !== '');
    if (!hasContent) continue;
    nonEmptyDataRows += 1;
    const email = getCell(row, hm, 'email');
    if (!email) continue;
    userRowNumbers[email.toLowerCase()] = rIdx + 1;
    users.push({
      email,
      name: getCell(row, hm, 'name'),
      role: getCell(row, hm, 'role').toLowerCase() === 'admin' ? 'Admin' : 'Service',
      region: toRegion(getCell(row, hm, 'region')),
      active: toBool(getCell(row, hm, 'active'), false),
    });
  }

  const headerPresent = headerRow.some((h) => h !== '');
  return {
    users,
    usersHeaders: headerRow,
    userRowNumbers,
    usersTotalRows: (headerPresent ? 1 : 0) + nonEmptyDataRows,
  };
}

/**
 * Reads ONLY the Users tab (and spreadsheet title/sheet list) so access and role can be
 * verified before any business data (Products, Clients, Orders, etc.) is fetched.
 */
export async function fetchSheetUsersForAuth(
  spreadsheetId: string,
  accessToken: string
): Promise<UsersAuthSnapshot> {
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    `${SHEETS_BASE}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  const sheets = meta.sheets.map((s) => s.properties);
  const usersSheetTitle = sheets.find(
    (s) => s.title.toLowerCase() === 'users'
  )?.title;

  if (!usersSheetTitle) {
    return {
      spreadsheetTitle: meta.properties.title,
      hasUsersTab: false,
      users: [],
      sheets,
      usersHeaders: [],
      userRowNumbers: {},
      usersTotalRows: 0,
    };
  }

  const rangeParam = encodeURIComponent(`'${usersSheetTitle}'!A1:Z500`);
  const batch = await sheetsFetch<BatchGetResponse>(
    `${SHEETS_BASE}/${spreadsheetId}/values:batchGet?ranges=${rangeParam}`,
    accessToken
  );

  const rawRows = batch.valueRanges[0]?.values ?? [];
  const parsed = parseUsersRows(rawRows);

  return {
    spreadsheetTitle: meta.properties.title,
    hasUsersTab: true,
    users: parsed.users,
    sheets,
    usersHeaders: parsed.usersHeaders,
    userRowNumbers: parsed.userRowNumbers,
    usersTotalRows: parsed.usersTotalRows,
  };
}

/**
 * Fast 1-request Users check for screen navigation checks. Falls back to metadata lookup
 * only if the canonical 'Users' tab name returns a 400 error.
 */
export async function verifyUserAccessOnly(
  spreadsheetId: string,
  accessToken: string
): Promise<{ hasUsersTab: boolean; users: SheetUser[] }> {
  try {
    const range = encodeURIComponent("'Users'!A1:Z500");
    const res = await sheetsFetch<{ range: string; values?: string[][] }>(
      `${SHEETS_BASE}/${spreadsheetId}/values/${range}`,
      accessToken
    );
    const parsed = parseUsersRows(res.values ?? []);
    return { hasUsersTab: true, users: parsed.users };
  } catch (err) {
    if (err instanceof SheetsApiError && err.status === 400) {
      const snap = await fetchSheetUsersForAuth(spreadsheetId, accessToken);
      return { hasUsersTab: snap.hasUsersTab, users: snap.users };
    }
    throw err;
  }
}

export async function loadDatabaseFromSheets(
  spreadsheetId: string,
  accessToken: string,
  preloadedAuth?: UsersAuthSnapshot
): Promise<LoadedDatabase> {
  // Never rename, add, or delete columns or tabs when reading
  let spreadsheetTitle = preloadedAuth?.spreadsheetTitle ?? '';
  let existingTabs: string[] = [];

  if (preloadedAuth && preloadedAuth.sheets.length > 0) {
    existingTabs = preloadedAuth.sheets.map((s) => s.title);
  } else {
    const meta = await sheetsFetch<SpreadsheetMetadata>(
      `${SHEETS_BASE}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title)`,
      accessToken
    );
    spreadsheetTitle = meta.properties.title;
    existingTabs = meta.sheets.map((s) => s.properties.title);
  }
  const existingMap = new Map<string, string>();
  existingTabs.forEach((t) => existingMap.set(t.toLowerCase(), t));

  const missingTabs = DATABASE_TABS.filter((t) => !existingMap.has(t.name.toLowerCase())).map(
    (t) => t.name
  );

  const skipUsersRead = Boolean(preloadedAuth?.hasUsersTab);
  const tabsToRead = DATABASE_TABS.filter((t) => !(skipUsersRead && t.name === 'Users'))
    .map((t) => ({
      canonicalName: t.name,
      actualTitle: existingMap.get(t.name.toLowerCase()),
    }))
    .filter((item): item is { canonicalName: string; actualTitle: string } =>
      Boolean(item.actualTitle)
    );

  const tabHeaders: Record<string, string[]> = {};
  const tabRowCounts: Record<string, number> = {};
  const parsedRowsByTab: Record<
    string,
    { headerMap: Map<string, number>; entries: { rowNumber: number; row: string[] }[] }
  > = {};

  if (tabsToRead.length > 0) {
    const rangesParam = tabsToRead
      .map((t) => `ranges=${encodeURIComponent(`'${t.actualTitle}'!A1:Z2000`)}`)
      .join('&');
    const batch = await sheetsFetch<BatchGetResponse>(
      `${SHEETS_BASE}/${spreadsheetId}/values:batchGet?${rangesParam}`,
      accessToken
    );

    tabsToRead.forEach((tab, idx) => {
      const rawRows = batch.valueRanges[idx]?.values ?? [];
      const headerRow = (rawRows[0] ?? []).map((cell) => String(cell ?? '').trim());
      tabHeaders[tab.canonicalName] = headerRow;

      const headerMap = buildHeaderIndexMap(headerRow);
      const entries: { rowNumber: number; row: string[] }[] = [];

      for (let rIdx = 1; rIdx < rawRows.length; rIdx++) {
        const row = rawRows[rIdx] ?? [];
        const hasContent = row.some((c) => String(c ?? '').trim() !== '');
        if (hasContent) {
          entries.push({ rowNumber: rIdx + 1, row });
        }
      }

      const headerPresent = headerRow.some((h) => h !== '');
      tabRowCounts[tab.canonicalName] = (headerPresent ? 1 : 0) + entries.length;
      parsedRowsByTab[tab.canonicalName] = { headerMap, entries };
    });
  }

  const rowNumbers: SheetRowNumbers = {
    users: skipUsersRead ? { ...(preloadedAuth?.userRowNumbers ?? {}) } : {},
    products: {},
    clients: {},
    orders: {},
    returns: {},
  };

  let users: SheetUser[];
  if (skipUsersRead && preloadedAuth) {
    tabHeaders['Users'] = preloadedAuth.usersHeaders;
    tabRowCounts['Users'] = preloadedAuth.usersTotalRows;
    users = preloadedAuth.users;
  } else {
    const usersTab = parsedRowsByTab['Users'];
    users = (usersTab?.entries ?? []).map(({ rowNumber, row }) => {
      const hm = usersTab.headerMap;
      const email = getCell(row, hm, 'email');
      if (email) rowNumbers.users[email.toLowerCase()] = rowNumber;
      return {
        email,
        name: getCell(row, hm, 'name'),
        role: getCell(row, hm, 'role').toLowerCase() === 'admin' ? 'Admin' : 'Service',
        region: toRegion(getCell(row, hm, 'region')),
        active: toBool(getCell(row, hm, 'active'), false),
      };
    });
  }

  const categoriesTab = parsedRowsByTab['Categories'];
  const categories: SheetCategory[] = (categoriesTab?.entries ?? []).map(({ row }) => {
    const hm = categoriesTab.headerMap;
    return {
      category: getCell(row, hm, 'category'),
      attribute_names: getCell(row, hm, 'attribute_names'),
    };
  });

  const productsTab = parsedRowsByTab['Products'];
  const products: Product[] = (productsTab?.entries ?? []).map(({ rowNumber, row }) => {
    const hm = productsTab.headerMap;
    const product_id = getCell(row, hm, 'product_id');
    if (product_id) rowNumbers.products[product_id] = rowNumber;
    return {
      product_id,
      sku_barcode: getCell(row, hm, 'sku_barcode'),
      name: getCell(row, hm, 'name'),
      category: getCell(row, hm, 'category'),
      region: toRegion(getCell(row, hm, 'region')),
      attributes: getCell(row, hm, 'attributes'),
      description: getCell(row, hm, 'description'),
      image_url: getCell(row, hm, 'image_url'),
      cost_price: toNum(getCell(row, hm, 'cost_price'), 0),
      b2b_price: toNum(getCell(row, hm, 'b2b_price'), 0),
      gst_percent: toNum(getCell(row, hm, 'gst_percent'), 5),
      min_order_qty: toNum(getCell(row, hm, 'min_order_qty'), 1),
      stock_qty: toNum(getCell(row, hm, 'stock_qty'), 0),
      is_active: toBool(getCell(row, hm, 'is_active'), true),
    };
  });

  const clientsTab = parsedRowsByTab['Clients'];
  const clients: WholesaleClient[] = (clientsTab?.entries ?? []).map(({ rowNumber, row }) => {
    const hm = clientsTab.headerMap;
    const client_id = getCell(row, hm, 'client_id');
    if (client_id) rowNumbers.clients[client_id] = rowNumber;
    return {
      client_id,
      business_name: getCell(row, hm, 'business_name'),
      gstin: getCell(row, hm, 'gstin'),
      contact_name: getCell(row, hm, 'contact_name'),
      email: getCell(row, hm, 'email'),
      phone: getCell(row, hm, 'phone'),
      region: toRegion(getCell(row, hm, 'region')),
      credit_limit: toNum(getCell(row, hm, 'credit_limit'), 0),
      outstanding: toNum(getCell(row, hm, 'outstanding'), 0),
      payment_terms: getCell(row, hm, 'payment_terms') || 'Net 15',
    };
  });

  const ordersTab = parsedRowsByTab['Orders'];
  const orders: Order[] = (ordersTab?.entries ?? []).map(({ rowNumber, row }) => {
    const hm = ordersTab.headerMap;
    const order_id = getCell(row, hm, 'order_id');
    if (order_id) rowNumbers.orders[order_id] = rowNumber;
    return {
      order_id,
      date: getCell(row, hm, 'date'),
      client_id: getCell(row, hm, 'client_id'),
      created_by: getCell(row, hm, 'created_by'),
      status: getCell(row, hm, 'status') || 'Packing',
      subtotal: toNum(getCell(row, hm, 'subtotal'), 0),
      gst_total: toNum(getCell(row, hm, 'gst_total'), 0),
      grand_total: toNum(getCell(row, hm, 'grand_total'), 0),
      profit: toNum(getCell(row, hm, 'profit'), 0),
      invoice_summary: getCell(row, hm, 'invoice_summary'),
    };
  });

  const orderItemsTab = parsedRowsByTab['Order_Items'];
  const orderItems: OrderItem[] = (orderItemsTab?.entries ?? []).map(({ row }) => {
    const hm = orderItemsTab.headerMap;
    return {
      order_id: getCell(row, hm, 'order_id'),
      product_id: getCell(row, hm, 'product_id'),
      qty: toNum(getCell(row, hm, 'qty'), 0),
      unit_price: toNum(getCell(row, hm, 'unit_price'), 0),
      cost_price: toNum(getCell(row, hm, 'cost_price'), 0),
      line_total: toNum(getCell(row, hm, 'line_total'), 0),
    };
  });

  const restocksTab = parsedRowsByTab['Restocks'];
  const restocks: RestockRecord[] = (restocksTab?.entries ?? []).map(({ row }) => {
    const hm = restocksTab.headerMap;
    return {
      restock_id: getCell(row, hm, 'restock_id'),
      date: getCell(row, hm, 'date'),
      product_id: getCell(row, hm, 'product_id'),
      qty: toNum(getCell(row, hm, 'qty'), 0),
      unit_cost: toNum(getCell(row, hm, 'unit_cost'), 0),
      done_by: getCell(row, hm, 'done_by'),
    };
  });

  const returnsTab = parsedRowsByTab['Returns'];
  const returns: ReturnRequest[] = (returnsTab?.entries ?? []).map(({ rowNumber, row }) => {
    const hm = returnsTab.headerMap;
    const return_id = getCell(row, hm, 'return_id');
    if (return_id) rowNumbers.returns[return_id] = rowNumber;
    const rawStatus = getCell(row, hm, 'status').toLowerCase();
    const status: ReturnStatus =
      rawStatus === 'approved' ? 'Approved' : rawStatus === 'rejected' ? 'Rejected' : 'Pending';
    return {
      return_id,
      date: getCell(row, hm, 'date'),
      order_id: getCell(row, hm, 'order_id'),
      client_id: getCell(row, hm, 'client_id'),
      product_id: getCell(row, hm, 'product_id'),
      qty: toNum(getCell(row, hm, 'qty'), 0),
      reason: getCell(row, hm, 'reason'),
      credit_amount: toNum(getCell(row, hm, 'credit_amount'), 0),
      status,
      handled_by: getCell(row, hm, 'handled_by'),
      proof_url: getCell(row, hm, 'proof_url'),
    };
  });

  const emailLogTab = parsedRowsByTab['Email_Log'];
  const emailLogs: EmailLogEntry[] = (emailLogTab?.entries ?? []).map(({ rowNumber, row }) => {
    const hm = emailLogTab.headerMap;
    return {
      time: getCell(row, hm, 'time'),
      type: getCell(row, hm, 'type'),
      recipient: getCell(row, hm, 'recipient'),
      order_id: getCell(row, hm, 'order_id'),
      status: getCell(row, hm, 'status'),
      rowNumber,
    };
  });

  return {
    spreadsheetTitle,
    existingTabs,
    missingTabs,
    tabHeaders,
    tabRowCounts,
    rowNumbers,
    users,
    categories,
    products,
    clients,
    orders,
    orderItems,
    restocks,
    returns,
    emailLogs,
  };
}

interface AppendSheetResponse {
  updates?: {
    updatedRange?: string;
    updatedRows?: number;
  };
}

export async function appendSheetRows(
  spreadsheetId: string,
  accessToken: string,
  tabName: string,
  rows: (string | number | boolean)[][]
): Promise<{ updatedRange?: string }> {
  if (rows.length === 0) return {};
  const range = encodeURIComponent(`'${tabName}'!A1`);
  const sanitizedRows = rows.map((row) => row.map(sanitizeSheetCellValue));
  const res = await sheetsFetch<AppendSheetResponse>(
    `${SHEETS_BASE}/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ values: sanitizedRows }),
    }
  );
  return { updatedRange: res?.updates?.updatedRange };
}

function parseA1RowRange(updatedRange: string): {
  sheetName: string;
  startRow: number;
  endRow: number;
} | null {
  const bangIdx = updatedRange.lastIndexOf('!');
  if (bangIdx < 0) return null;
  let sheetName = updatedRange.slice(0, bangIdx).trim();
  if (sheetName.startsWith("'") && sheetName.endsWith("'")) {
    sheetName = sheetName.slice(1, -1).replace(/''/g, "'");
  }
  const cellPart = updatedRange.slice(bangIdx + 1).trim();
  const match = cellPart.match(/^[A-Z]+(\d+)(?::[A-Z]+(\d+))?$/i);
  if (!match) return null;
  const startRow = parseInt(match[1], 10);
  const endRow = match[2] ? parseInt(match[2], 10) : startRow;
  if (!Number.isFinite(startRow) || !Number.isFinite(endRow) || startRow < 2 || endRow < startRow) {
    return null;
  }
  return { sheetName, startRow, endRow };
}

/**
 * Deletes rows appended in a failed multi-step write using the exact updatedRange returned
 * by Google Sheets :append. Never deletes row 1 (header row).
 */
export async function deleteSheetRowsFromRange(
  spreadsheetId: string,
  accessToken: string,
  updatedRange?: string,
  knownSheets?: SheetPropertiesInfo[]
): Promise<void> {
  if (!updatedRange) return;
  const parsed = parseA1RowRange(updatedRange);
  if (!parsed) return;

  let sheets = knownSheets;
  if (!sheets || sheets.length === 0) {
    const meta = await sheetsFetch<SpreadsheetMetadata>(
      `${SHEETS_BASE}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title)`,
      accessToken
    );
    sheets = meta.sheets.map((s) => s.properties);
  }

  const targetSheet = sheets.find(
    (s) => s.title.toLowerCase() === parsed.sheetName.toLowerCase()
  );
  if (!targetSheet) return;

  await sheetsFetch(`${SHEETS_BASE}/${spreadsheetId}:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId: targetSheet.sheetId,
              dimension: 'ROWS',
              startIndex: parsed.startRow - 1,
              endIndex: parsed.endRow,
            },
          },
        },
      ],
    }),
  });
}

export async function updateSheetCell(
  spreadsheetId: string,
  accessToken: string,
  rangeA1: string,
  value: string | number | boolean
): Promise<void> {
  const range = encodeURIComponent(rangeA1);
  await sheetsFetch(
    `${SHEETS_BASE}/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values: [[sanitizeSheetCellValue(value)]] }),
    }
  );
}

export async function updateSheetCellByHeader(
  spreadsheetId: string,
  accessToken: string,
  tabName: string,
  headers: string[],
  columnName: string,
  rowNumber: number,
  value: string | number | boolean
): Promise<void> {
  const colIdx = findHeaderColumnIndex(headers, columnName);
  if (colIdx < 0) {
    throw new Error(`Column "${columnName}" not found in "${tabName}" header row.`);
  }
  const colLetter = colIndexToA1(colIdx);
  await updateSheetCell(spreadsheetId, accessToken, `'${tabName}'!${colLetter}${rowNumber}`, value);
}

export async function updateSheetFieldsByHeaders(
  spreadsheetId: string,
  accessToken: string,
  tabName: string,
  headers: string[],
  rowNumber: number,
  fields: Record<string, string | number | boolean>
): Promise<void> {
  const data: { range: string; values: (string | number | boolean)[][] }[] = [];
  Object.entries(fields).forEach(([colName, value]) => {
    const colIdx = findHeaderColumnIndex(headers, colName);
    if (colIdx >= 0) {
      const colLetter = colIndexToA1(colIdx);
      data.push({
        range: `'${tabName}'!${colLetter}${rowNumber}`,
        values: [[sanitizeSheetCellValue(value)]],
      });
    }
  });
  if (data.length === 0) return;

  await sheetsFetch(`${SHEETS_BASE}/${spreadsheetId}/values:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data,
    }),
  });
}

export interface BatchCellUpdateEntry {
  tabName: string;
  headers: string[];
  rowNumber: number;
  fields: Record<string, string | number | boolean>;
}

/**
 * Executes multiple cell updates across one or more tabs in a single atomic
 * Google Sheets values:batchUpdate API call.
 */
export async function batchUpdateSheetCellsByHeaders(
  spreadsheetId: string,
  accessToken: string,
  entries: BatchCellUpdateEntry[]
): Promise<void> {
  const data: { range: string; values: (string | number | boolean)[][] }[] = [];

  entries.forEach(({ tabName, headers, rowNumber, fields }) => {
    Object.entries(fields).forEach(([colName, value]) => {
      const colIdx = findHeaderColumnIndex(headers, colName);
      if (colIdx < 0) {
        throw new Error(`Column "${colName}" not found in "${tabName}" header row.`);
      }
      const colLetter = colIndexToA1(colIdx);
      data.push({
        range: `'${tabName}'!${colLetter}${rowNumber}`,
        values: [[sanitizeSheetCellValue(value)]],
      });
    });
  });

  if (data.length === 0) return;

  await sheetsFetch(`${SHEETS_BASE}/${spreadsheetId}/values:batchUpdate`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data,
    }),
  });
}
