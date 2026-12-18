import { ScreenId, StaffRole } from '../types';

export const ADMIN_ONLY_SCREENS: ReadonlySet<ScreenId> = new Set<ScreenId>([
  'admin-kpi',
  'restock',
  'returns-approval',
  'database-setup',
]);

export const SERVICE_ALLOWED_SCREENS: ReadonlySet<ScreenId> = new Set<ScreenId>([
  'home',
  'catalogue',
  'product-detail',
  'orders',
  'new-order',
  'invoice',
  'credit-return',
  'share-app',
  'more',
]);

export function canAccessScreen(role: StaffRole | null, screen: ScreenId): boolean {
  if (!role) return false;
  if (role === 'admin') return true;
  return SERVICE_ALLOWED_SCREENS.has(screen);
}

const SCREEN_TO_PATH: Record<ScreenId, string> = {
  login: '/login',
  home: '/',
  catalogue: '/catalogue',
  'product-detail': '/product-detail',
  orders: '/orders',
  'new-order': '/new-order',
  invoice: '/invoice',
  'credit-return': '/credit-return',
  'returns-approval': '/returns-approval',
  restock: '/restock',
  'admin-kpi': '/admin-kpi',
  'database-setup': '/database-setup',
  'share-app': '/share-app',
  more: '/more',
};

const ALIAS_TO_SCREEN: Record<string, ScreenId> = {
  '': 'home',
  home: 'home',
  login: 'login',
  catalogue: 'catalogue',
  catalog: 'catalogue',
  products: 'catalogue',
  'product-detail': 'product-detail',
  product: 'product-detail',
  orders: 'orders',
  'new-order': 'new-order',
  invoice: 'invoice',
  'credit-return': 'credit-return',
  'returns-approval': 'returns-approval',
  returns: 'returns-approval',
  restock: 'restock',
  'admin-kpi': 'admin-kpi',
  dashboard: 'admin-kpi',
  kpi: 'admin-kpi',
  'database-setup': 'database-setup',
  setup: 'database-setup',
  'share-app': 'share-app',
  share: 'share-app',
  more: 'more',
  users: 'more',
  clients: 'more',
};

const ADMIN_ALIAS_PATHS = new Set<string>(['users', 'clients']);

export interface ParsedRoute {
  screen: ScreenId;
  entityId?: string;
  adminOnlyAlias?: boolean;
}

export function resolveScreenFromLocation(): ParsedRoute {
  if (typeof window === 'undefined') {
    return { screen: 'home' };
  }

  const hashRaw = window.location.hash.replace(/^#\/?/, '').trim();
  const pathRaw = window.location.pathname.replace(/^\/+|\/+$/g, '').trim();
  const target = hashRaw || pathRaw;
  const [segmentPart, queryPart] = target.split('?');
  const firstSegment = (segmentPart ?? '').split('/')[0]?.toLowerCase() ?? '';

  const searchParams = new URLSearchParams(queryPart || window.location.search);
  const queryScreen = searchParams.get('screen')?.toLowerCase().trim() ?? '';
  const entityId = searchParams.get('id')?.trim() || undefined;

  const matched =
    ALIAS_TO_SCREEN[queryScreen] ??
    ALIAS_TO_SCREEN[firstSegment] ??
    'home';

  const adminOnlyAlias =
    ADMIN_ALIAS_PATHS.has(queryScreen) || ADMIN_ALIAS_PATHS.has(firstSegment);

  return { screen: matched, entityId, adminOnlyAlias };
}

export function screenToUrl(screen: ScreenId, entityId?: string): string {
  const base = SCREEN_TO_PATH[screen] ?? '/';
  if (entityId && (screen === 'product-detail' || screen === 'invoice')) {
    return `${base}?id=${encodeURIComponent(entityId)}`;
  }
  return base;
}
