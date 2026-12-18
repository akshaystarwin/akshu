import React from 'react';
import { useApp } from '../context/AppContext';
import { BrandLogo } from './BrandLogo';
import { AlertsDrawer } from './AlertsDrawer';
import { OfflineBanner } from './OfflineBanner';
import { PWAInstallButton } from './PWAInstallButton';
import { ScreenId } from '../types';

interface AppShellProps {
  children: React.ReactNode;
  mode?: 'tab' | 'contextual';
  title?: string;
  subtitle?: string;
  subtitleMono?: boolean;
  rightSlot?: React.ReactNode;
  stickyFooter?: React.ReactNode;
  headerTabs?: React.ReactNode;
}

const NAV_ITEMS: { id: ScreenId; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'catalogue', label: 'Products', icon: 'inventory_2' },
  { id: 'orders', label: 'Orders', icon: 'receipt_long' },
  { id: 'more', label: 'More', icon: 'more_horiz' },
];

export function AppShell({
  children,
  mode = 'tab',
  title,
  subtitle,
  subtitleMono = false,
  rightSlot,
  stickyFooter,
  headerTabs,
}: AppShellProps) {
  const {
    screen,
    role,
    authMode,
    currentUserDisplay,
    navigate,
    goBack,
    lowStockProducts,
    pendingReturnsCount,
    setAlertsOpen,
    signInWithGoogle,
    signOut,
    spreadsheetId,
    spreadsheetTitle,
    isOnline,
    isLoadingDb,
    isMutatingDb,
    dbError,
    clearDbError,
    missingTabs,
    lastSyncedAt,
    refreshDatabase,
  } = useApp();

  const totalAlerts = lowStockProducts.length + pendingReturnsCount;

  const isNavActive = (id: ScreenId) => {
    if (id === 'catalogue' && (screen === 'catalogue' || screen === 'product-detail')) return true;
    if (id === 'orders' && (screen === 'orders' || screen === 'new-order' || screen === 'invoice')) return true;
    if (
      id === 'more' &&
      (screen === 'more' ||
        screen === 'admin-kpi' ||
        screen === 'restock' ||
        screen === 'returns-approval' ||
        screen === 'credit-return' ||
        screen === 'database-setup' ||
        screen === 'share-app')
    ) {
      return true;
    }
    return screen === id;
  };

  return (
    <div className="min-h-screen bg-surface-container-low md:flex">
      {/* Desktop & Tablet Left Sidebar Rail */}
      <aside className="hidden md:flex md:w-56 lg:w-72 md:flex-col md:fixed md:inset-y-0 bg-surface border-r border-outline-variant z-30">
        <div className="p-5 border-b border-outline-variant flex items-center gap-3">
          <BrandLogo />
          <div className="flex flex-col min-w-0">
            <span className="font-title text-[16px] leading-[22px] font-semibold text-on-surface">
              Happy Mart
            </span>
            <span className="font-label text-[12px] leading-[16px] text-on-surface-variant truncate">
              {spreadsheetTitle ?? 'Wholesale Hub'}
            </span>
          </div>
        </div>

        {/* Verified Staff Role Badge */}
        <div className="p-4 border-b border-outline-variant flex items-center justify-between gap-2">
          <span className="font-label text-[12px] font-medium text-on-surface-variant">
            Verified Role
          </span>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-label text-[12px] font-semibold ${
              role === 'admin'
                ? 'bg-primary text-on-primary'
                : 'bg-accent-container text-on-accent-container'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {role === 'admin' ? 'admin_panel_settings' : 'local_shipping'}
            </span>
            <span>{role === 'admin' ? 'Admin' : 'Service'}</span>
          </span>
        </div>

        {/* Primary Desktop Navigation */}
        <nav aria-label="Sidebar Navigation" className="flex-1 p-3 flex flex-col gap-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active = isNavActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-[12px] font-label text-[14px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                <span
                  className={`material-symbols-outlined text-[20px] ${
                    active ? 'material-symbols-filled text-primary' : ''
                  }`}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="mt-4 pt-4 border-t border-outline-variant flex flex-col gap-1">
            <span className="px-3.5 pb-1 font-label text-[12px] font-medium text-on-surface-variant">
              Quick Workflows
            </span>

            {role === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('database-setup')}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-[10px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  screen === 'database-setup'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    database
                  </span>
                  <span>Google Sheet Link</span>
                </span>
                {!spreadsheetId && (
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-accent-container text-on-accent-container">
                    Connect
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('new-order')}
              className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-[10px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                screen === 'new-order'
                  ? 'bg-accent-container text-on-accent-container'
                  : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                add_shopping_cart
              </span>
              <span>New Bulk Order</span>
            </button>

            {role === 'admin' ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate('restock')}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-[10px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    screen === 'restock'
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      add_box
                    </span>
                    <span>Restock Item</span>
                  </span>
                  {lowStockProducts.length > 0 && (
                    <span className="font-mono text-[11px] text-error tabular-nums">
                      {lowStockProducts.length} low
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('returns-approval')}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-[10px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    screen === 'returns-approval'
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      assignment_turned_in
                    </span>
                    <span>Returns Approval</span>
                  </span>
                  {pendingReturnsCount > 0 && (
                    <span className="font-mono text-[11px] text-warning tabular-nums">
                      {pendingReturnsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('admin-kpi')}
                  className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-[10px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    screen === 'admin-kpi'
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    analytics
                  </span>
                  <span>Admin KPIs</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => navigate('credit-return')}
                className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-[10px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  screen === 'credit-return'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  assignment_return
                </span>
                <span>Credit Return</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('share-app')}
              className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-[10px] font-label text-[13px] font-semibold transition-colors whitespace-nowrap ${
                screen === 'share-app'
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                qr_code_2
              </span>
              <span>Share App</span>
            </button>
          </div>
        </nav>

        {/* Staff Footer */}
        <div className="p-4 border-t border-outline-variant flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-primary text-on-primary flex items-center justify-center font-title text-[13px] font-semibold shrink-0">
              {currentUserDisplay.initials}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-title text-[13px] font-semibold text-on-surface truncate">
                {currentUserDisplay.name}
              </span>
              <span className="font-label text-[11px] text-on-surface-variant truncate">
                {currentUserDisplay.email || currentUserDisplay.region}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            title="Sign Out"
            aria-label="Sign Out"
            className="w-9 h-9 rounded-[8px] text-error hover:bg-error-container flex items-center justify-center transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              logout
            </span>
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 md:pl-56 lg:pl-72 flex flex-col min-h-screen bg-surface min-w-0">
        {/* Top App Bar */}
        <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur-md border-b border-outline-variant">
          <div className="max-w-5xl mx-auto px-3 sm:px-4 md:px-6 py-2.5 flex items-center justify-between gap-2 sm:gap-3">
            {mode === 'contextual' ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="Go back"
                  className="inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-surface-container-low text-on-surface hover:bg-surface-container transition-colors shrink-0"
                >
                  <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                    arrow_back
                  </span>
                </button>
                <div className="flex flex-col min-w-0">
                  <h1 className="font-title text-[18px] leading-[24px] font-semibold text-on-surface truncate">
                    {title}
                  </h1>
                  {subtitle && (
                    <span
                      className={`${
                        subtitleMono ? 'font-mono text-[13px]' : 'font-label text-[12px]'
                      } text-on-surface-variant truncate`}
                    >
                      {subtitle}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="md:hidden">
                  <BrandLogo />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-[16px] leading-[22px] font-semibold text-on-surface truncate">
                    Happy Mart
                  </span>
                  <span className="font-label text-[12px] leading-[16px] text-on-surface-variant truncate">
                    {spreadsheetTitle
                      ? lastSyncedAt
                        ? `${spreadsheetTitle} · Synced ${lastSyncedAt}`
                        : spreadsheetTitle
                      : role === 'admin'
                      ? currentUserDisplay.name
                      : 'Wholesale Hub'}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton variant="compact" onOpenShare={() => navigate('share-app')} />

              {spreadsheetId && (
                <button
                  type="button"
                  onClick={() => void refreshDatabase()}
                  disabled={!isOnline || isLoadingDb || isMutatingDb}
                  title={!isOnline ? 'Offline — sync paused' : 'Refresh live data from Google Sheets'}
                  aria-label="Refresh from Google Sheets"
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] rounded-[10px] bg-surface-container-low border border-outline-variant text-on-surface font-label text-[12px] font-semibold hover:bg-surface-container transition-colors disabled:opacity-50"
                >
                  <span
                    className={`material-symbols-outlined text-[17px] text-primary ${
                      isLoadingDb ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  >
                    refresh
                  </span>
                  <span className="hidden lg:inline">
                    {isLoadingDb ? 'Refreshing...' : 'Refresh'}
                  </span>
                </button>
              )}

              <span
                aria-label={`Signed in role: ${role === 'admin' ? 'Admin' : 'Service'}`}
                className={`inline-flex items-center gap-1 px-2 sm:px-3 min-h-[32px] rounded-full font-label text-[11px] sm:text-[12px] font-semibold whitespace-nowrap ${
                  role === 'admin'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-accent-container text-on-accent-container'
                }`}
              >
                <span className="material-symbols-outlined text-[14px] sm:text-[15px]" aria-hidden="true">
                  {role === 'admin' ? 'admin_panel_settings' : 'local_shipping'}
                </span>
                <span>{role === 'admin' ? 'Admin' : 'Service'}</span>
              </span>

              {rightSlot ? (
                rightSlot
              ) : (
                <button
                  type="button"
                  onClick={() => setAlertsOpen(true)}
                  aria-label="Stock alerts"
                  className="relative inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-surface-container-low text-on-surface hover:bg-surface-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                    notifications
                  </span>
                  {totalAlerts > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-on-accent font-mono text-[10px] font-semibold flex items-center justify-center tabular-nums">
                      {totalAlerts}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>

          {headerTabs && (
            <div className="max-w-5xl mx-auto px-3 sm:px-4 md:px-6 border-t border-outline-variant">
              {headerTabs}
            </div>
          )}

          {/* Live Sync Progress Bar */}
          {(isLoadingDb || isMutatingDb) && (
            <div
              className="h-0.5 w-full bg-primary-container overflow-hidden"
              role="status"
              aria-label="Syncing with Google Sheets"
            >
              <div className="h-full w-1/2 bg-primary animate-pulse" />
            </div>
          )}
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-4 md:px-6 py-4 md:py-6 pb-28 md:pb-12">
          <OfflineBanner className="mb-4" />
          {authMode === 'name' && (
            <div className="mb-4 bg-accent-container text-on-accent-container border border-outline-variant rounded-[14px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-[19px] shrink-0 mt-0.5" aria-hidden="true">
                  person
                </span>
                <span className="font-body text-[13px]">
                  Signed in as <span className="font-semibold">{currentUserDisplay.name}</span> (Local Service workspace). Browse products, place orders, and submit returns now — connect Google to sync Sheets, send emails, or use Admin tools.
                </span>
              </div>
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => void signInWithGoogle()}
                className="shrink-0 self-start sm:self-auto px-3.5 py-2 rounded-[10px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90 disabled:opacity-50"
              >
                Connect Google
              </button>
            </div>
          )}
          {/* Global Clear Error Banner */}
          {dbError && screen !== 'database-setup' && (
            <div
              role="alert"
              className="mb-4 bg-error-container text-on-error-container border border-error rounded-[14px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">
                  error
                </span>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="font-label text-[13px] font-semibold">
                    Google Sheets Sync Issue
                  </span>
                  <span className="font-body text-[13px]">{dbError}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {spreadsheetId && (
                  <button
                    type="button"
                    disabled={isLoadingDb}
                    onClick={() => void refreshDatabase()}
                    className="px-3 py-1.5 rounded-[8px] bg-error text-on-error font-label text-[12px] font-semibold disabled:opacity-60"
                  >
                    Retry
                  </button>
                )}
                {role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => navigate('database-setup')}
                    className="px-3 py-1.5 rounded-[8px] bg-surface text-on-surface border border-outline-variant font-label text-[12px] font-semibold"
                  >
                    Sheet Settings
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearDbError}
                  aria-label="Dismiss error"
                  className="w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-black/10"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Missing Tabs Non-Destructive Warning */}
          {missingTabs.length > 0 && !dbError && screen !== 'database-setup' && (
            <div className="mb-4 bg-accent-container text-on-accent-container border border-outline-variant rounded-[14px] px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">
                  warning
                </span>
                <span className="font-body text-[13px]">
                  Missing sheet tab(s): <span className="font-mono font-semibold">{missingTabs.join(', ')}</span>
                </span>
              </div>
              {role === 'admin' && (
                <button
                  type="button"
                  onClick={() => navigate('database-setup')}
                  className="px-3 py-1 rounded-[8px] bg-accent text-on-accent font-label text-[12px] font-semibold shrink-0"
                >
                  Inspect Tabs
                </button>
              )}
            </div>
          )}

          {children}
        </main>

        {/* Contextual Sticky Footer */}
        {stickyFooter && (
          <div className="fixed bottom-0 left-0 right-0 md:left-56 lg:left-72 z-30 bg-surface border-t border-outline-variant shadow-lg">
            <div className="max-w-5xl mx-auto px-3 sm:px-4 md:px-6 py-3">{stickyFooter}</div>
          </div>
        )}

        {/* Mobile Bottom Navigation (Tab mode only) */}
        {mode === 'tab' && !stickyFooter && (
          <nav
            aria-label="Primary Navigation"
            className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface/95 backdrop-blur-md border-t border-outline-variant px-2 py-1.5 shadow-lg"
          >
            <div className="grid grid-cols-4 gap-1 max-w-md mx-auto">
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-[12px] transition-colors ${
                      active
                        ? 'text-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span
                      className={`px-3.5 py-1 rounded-full flex items-center justify-center ${
                        active ? 'bg-primary-container' : ''
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-[22px] ${
                          active ? 'material-symbols-filled' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {item.icon}
                      </span>
                    </span>
                    <span className="font-label text-[12px] leading-[16px] font-medium">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      <AlertsDrawer />
    </div>
  );
}
