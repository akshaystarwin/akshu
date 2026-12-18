import React from 'react';
import { ShieldAlert, LogOut, RefreshCw, Home as HomeIcon, Database } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { LoginScreen } from './components/LoginScreen';
import { HomeScreen } from './components/HomeScreen';
import { CatalogueScreen } from './components/CatalogueScreen';
import { ProductDetailScreen } from './components/ProductDetailScreen';
import { OrdersScreen } from './components/OrdersScreen';
import { NewOrderScreen } from './components/NewOrderScreen';
import { OrderInvoiceScreen } from './components/OrderInvoiceScreen';
import { CreditReturnScreen } from './components/CreditReturnScreen';
import { ReturnsApprovalScreen } from './components/ReturnsApprovalScreen';
import { RestockItemScreen } from './components/RestockItemScreen';
import { AdminKpiScreen } from './components/AdminKpiScreen';
import { MoreScreen } from './components/MoreScreen';
import { DatabaseSetupScreen } from './components/DatabaseSetupScreen';
import { ShareAppScreen } from './components/ShareAppScreen';
import { OfflineBanner } from './components/OfflineBanner';
import { BrandLogo } from './components/BrandLogo';
import { canAccessScreen } from './config/rbac';

function AccessDeniedView({
  reason,
  email,
  showHomeButton,
  onGoHome,
  onRetry,
  onChangeSheet,
  onSignOut,
  isOnline = true,
}: {
  reason: string;
  email?: string;
  showHomeButton?: boolean;
  onGoHome?: () => void;
  onRetry?: () => void;
  onChangeSheet?: () => void;
  onSignOut: () => void;
  isOnline?: boolean;
}) {
  return (
    <div className="min-h-screen bg-surface-container-low flex flex-col items-center justify-center p-4 sm:p-6">
      {!isOnline && <OfflineBanner className="w-full max-w-md mb-4" />}
      <div className="w-full max-w-md bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-ambient p-6 sm:p-8 text-center">
        <div className="mx-auto mb-5 flex justify-center">
          <BrandLogo size="lg" />
        </div>
        <div className="w-14 h-14 mx-auto rounded-2xl bg-error-container text-on-error-container flex items-center justify-center mb-4">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h1 className="font-headline font-bold text-2xl text-on-surface tracking-tight">
          Access denied
        </h1>
        <p className="mt-2 font-body text-[14px] text-on-surface-variant leading-relaxed">
          {reason}
        </p>
        {email && (
          <div className="mt-4 px-3.5 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 font-label text-[12px] text-on-surface">
            Signed in as <span className="font-semibold">{email}</span>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          {showHomeButton && onGoHome && (
            <button
              type="button"
              onClick={onGoHome}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary text-white font-label text-[14px] font-semibold hover:bg-primary-container transition-colors"
            >
              <HomeIcon className="w-4 h-4" />
              Return to Home
            </button>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-primary text-white font-label text-[14px] font-semibold hover:bg-primary-container transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Re-check Access in Users Tab
            </button>
          )}
          {onChangeSheet && (
            <button
              type="button"
              onClick={onChangeSheet}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-[13px] font-semibold hover:bg-surface-container-low transition-colors"
            >
              <Database className="w-4 h-4" />
              Switch Google Sheet Link
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-outline-variant bg-surface-container-lowest text-error font-label text-[13px] font-semibold hover:bg-error-container/30 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}

function AppRouter() {
  const {
    isCheckingAuth,
    needsAuth,
    authMode,
    isOnline,
    authProfile,
    accessStatus,
    accessDeniedReason,
    verifiedRole,
    routeAdminOnlyDenied,
    spreadsheetId,
    dbError,
    screen,
    navigate,
    refreshDatabase,
    clearSpreadsheetConnection,
    signOut,
  } = useApp();

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-surface-container-low flex flex-col items-center justify-center gap-4 px-4">
        <BrandLogo size="lg" />
        <div className="flex items-center gap-2.5 text-on-surface-variant font-label text-[14px] font-medium">
          <span
            className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin"
            aria-hidden="true"
          />
          <span>Checking Google Workspace session...</span>
        </div>
      </div>
    );
  }

  if (needsAuth || screen === 'login') {
    return <LoginScreen />;
  }

  // Sheet has not been connected or Users tab is not yet created/populated (Google mode only)
  if (authMode !== 'name' && (!spreadsheetId || accessStatus === 'needs_sheet_setup')) {
    return <DatabaseSetupScreen setupGate />;
  }

  // Verify user against Users tab BEFORE loading or rendering any business data
  if (accessStatus === 'checking' || accessStatus === 'pending') {
    return (
      <div className="min-h-screen bg-surface-container-low flex flex-col items-center justify-center gap-4 px-4 text-center">
        <BrandLogo size="lg" />
        <div className="flex items-center gap-2.5 text-on-surface-variant font-label text-[14px] font-medium">
          <span
            className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin"
            aria-hidden="true"
          />
          <span>Verifying staff access in Users tab...</span>
        </div>
        {!isOnline && <OfflineBanner className="w-full max-w-md" />}
        {dbError && (
          <div className="max-w-md mt-2 p-4 rounded-xl bg-error-container text-on-error-container font-body text-[13px]">
            <p>{dbError}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => void refreshDatabase()}
                className="px-3 py-1.5 rounded-lg bg-on-error-container text-white font-label text-[12px] font-semibold disabled:opacity-50"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={clearSpreadsheetConnection}
                className="px-3 py-1.5 rounded-lg border border-on-error-container/30 font-label text-[12px] font-semibold"
              >
                Change Sheet
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="px-3 py-1.5 rounded-lg border border-error/40 text-error font-label text-[12px] font-semibold"
              >
                Sign Out
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (accessStatus === 'denied' || !verifiedRole) {
    return (
      <AccessDeniedView
        isOnline={isOnline}
        reason={
          accessDeniedReason ||
          'Access not allowed. Your account is missing or inactive in the Users sheet.'
        }
        email={authProfile?.email}
        onRetry={isOnline ? () => void refreshDatabase() : undefined}
        onChangeSheet={clearSpreadsheetConnection}
        onSignOut={() => void signOut()}
      />
    );
  }

  // Re-check route & role permission before rendering any screen (including direct URL entry)
  if ((routeAdminOnlyDenied && verifiedRole !== 'admin') || !canAccessScreen(verifiedRole, screen)) {
    return (
      <AccessDeniedView
        isOnline={isOnline}
        reason="Access not allowed. This screen is restricted to Admin accounts in the Users tab."
        email={authProfile?.email}
        showHomeButton
        onGoHome={() => navigate('home')}
        onSignOut={() => void signOut()}
      />
    );
  }

  switch (screen) {
    case 'home':
      return <HomeScreen />;
    case 'catalogue':
      return <CatalogueScreen />;
    case 'product-detail':
      return <ProductDetailScreen />;
    case 'orders':
      return <OrdersScreen />;
    case 'new-order':
      return <NewOrderScreen />;
    case 'invoice':
      return <OrderInvoiceScreen />;
    case 'credit-return':
      return <CreditReturnScreen />;
    case 'returns-approval':
      return <ReturnsApprovalScreen />;
    case 'restock':
      return <RestockItemScreen />;
    case 'admin-kpi':
      return <AdminKpiScreen />;
    case 'database-setup':
      return <DatabaseSetupScreen />;
    case 'share-app':
      return <ShareAppScreen />;
    case 'more':
      return <MoreScreen />;
    default:
      return <HomeScreen />;
  }
}

export default function App() {
  return (
    <AppProvider>
      <AppRouter />
    </AppProvider>
  );
}
