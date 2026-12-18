import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { BrandLogo } from './BrandLogo';
import { OfflineBanner } from './OfflineBanner';
import { extractSpreadsheetId } from '../lib/sheetsDb';
import { sanitizeSpreadsheetId } from '../lib/urlSafety';
import { DATABASE_TABS } from '../lib/sheetsSchema';
import { TabSetupResult } from '../types';

interface DatabaseSetupScreenProps {
  setupGate?: boolean;
}

export function DatabaseSetupScreen({ setupGate = false }: DatabaseSetupScreenProps) {
  const {
    role,
    accessStatus,
    authProfile,
    config,
    spreadsheetId,
    spreadsheetTitle,
    tabHeaders,
    tabRowCounts,
    lastSetupResults,
    isOnline,
    isLoadingDb,
    isMutatingDb,
    dbError,
    clearDbError,
    connectSpreadsheet,
    runDatabaseSetup,
    createAndSetupSpreadsheet,
    refreshDatabase,
    requestConfirmation,
    clearSpreadsheetConnection,
    signOut,
    navigate,
  } = useApp();

  const [sheetUrl, setSheetUrl] = useState(config.spreadsheetInput);
  const [adminEmail, setAdminEmail] = useState(
    config.adminEmail || authProfile?.email || ''
  );
  const [serviceEmail, setServiceEmail] = useState(config.serviceEmail || '');
  const [clientTestEmail, setClientTestEmail] = useState(
    config.clientTestEmail || authProfile?.email || ''
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [setupBanner, setSetupBanner] = useState<string | null>(null);

  useEffect(() => {
    if (config.spreadsheetInput && !sheetUrl) {
      setSheetUrl(config.spreadsheetInput);
    }
  }, [config.spreadsheetInput, sheetUrl]);

  useEffect(() => {
    if (authProfile?.email) {
      setAdminEmail((prev) => prev || authProfile.email);
      setClientTestEmail((prev) => prev || authProfile.email);
    }
  }, [authProfile?.email]);

  const parsedSheetId = extractSpreadsheetId(sheetUrl);
  const signedInEmail = authProfile?.email?.trim() ?? '';
  const adminEmailMismatch =
    Boolean(signedInEmail) &&
    Boolean(adminEmail.trim()) &&
    adminEmail.trim().toLowerCase() !== signedInEmail.toLowerCase();

  const handleLoadExisting = async () => {
    setLocalError(null);
    setSetupBanner(null);
    clearDbError();
    if (!isOnline) {
      setLocalError('You are offline. Reconnect to load your Google Sheet.');
      return;
    }
    if (!parsedSheetId) {
      setLocalError('Please paste a valid Google Sheet link or Spreadsheet ID.');
      return;
    }
    try {
      await connectSpreadsheet(sheetUrl);
      if (!setupGate) {
        setSetupBanner('Refreshed Google Sheet check. Check tab counts below.');
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to read from Google Sheet.'
      );
    }
  };

  const handleCreateNewSheet = async () => {
    setLocalError(null);
    setSetupBanner(null);
    clearDbError();
    if (!isOnline) {
      setLocalError('You are offline. Reconnect to create a Google Sheet.');
      return;
    }
    const targetAdminEmail = adminEmail.trim() || signedInEmail;
    const targetClientEmail = clientTestEmail.trim() || signedInEmail;
    if (!targetAdminEmail || !targetAdminEmail.includes('@')) {
      setLocalError('Please enter a valid Admin Gmail address.');
      return;
    }
    if (serviceEmail.trim() && !serviceEmail.includes('@')) {
      setLocalError('Please enter a valid Service Gmail address, or leave it blank.');
      return;
    }
    if (!targetClientEmail || !targetClientEmail.includes('@')) {
      setLocalError('Please enter a valid Client Test Email address.');
      return;
    }
    try {
      const res = await createAndSetupSpreadsheet({
        adminEmail: targetAdminEmail,
        serviceEmail: serviceEmail.trim(),
        clientTestEmail: targetClientEmail,
      });
      setSheetUrl(res.spreadsheetUrl);
      setSetupBanner(`Created "${res.title}" with all 9 tabs and sample wholesale data.`);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to create Google Sheet.'
      );
    }
  };

  const handleSetUpClick = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSetupBanner(null);
    clearDbError();
    if (!isOnline) {
      setLocalError('You are offline. Saving is disabled until your connection returns.');
      return;
    }

    if (!parsedSheetId) {
      setLocalError('Please paste a valid Google Sheet link or Spreadsheet ID, or click "Create New Google Sheet" above.');
      return;
    }
    if (!adminEmail.trim() || !adminEmail.includes('@')) {
      setLocalError('Please enter a valid Admin Gmail address.');
      return;
    }
    if (serviceEmail.trim() && !serviceEmail.includes('@')) {
      setLocalError('Please enter a valid Service Gmail address, or leave it blank.');
      return;
    }
    if (!clientTestEmail.trim() || !clientTestEmail.includes('@')) {
      setLocalError('Please enter a valid Client Test Email address.');
      return;
    }

    requestConfirmation({
      title: 'Run One-Time Database Setup?',
      summary:
        'This will create any missing tabs and fill only completely empty tabs with headers and initial sample data. Existing populated tabs will never be overwritten or altered.',
      details: [
        `Spreadsheet ID: ${parsedSheetId}`,
        `Admin User: ${adminEmail.trim()}`,
        serviceEmail.trim() ? `Service User: ${serviceEmail.trim()}` : 'Service User: Skipped (can add later)',
        `Client Test Email (C001–C006): ${clientTestEmail.trim()}`,
        '9 Tabs: Users, Categories, Products, Clients, Orders, Order_Items, Restocks, Returns, Email_Log',
      ],
      confirmLabel: 'Set Up Database',
      onConfirm: async () => {
        const res = await runDatabaseSetup({
          spreadsheetInput: sheetUrl,
          adminEmail,
          serviceEmail,
          clientTestEmail,
        });
        setSetupBanner(
          `Database ready in "${res.title}". Existing populated tabs were preserved without changes.`
        );
      },
    });
  };

  const actionBadge = (action?: TabSetupResult['action']) => {
    if (action === 'created_and_seeded') {
      return {
        label: 'Seeded',
        cls: 'bg-primary-container text-on-primary-container',
      };
    }
    if (action === 'headers_created') {
      return {
        label: 'Headers Created',
        cls: 'bg-accent-container text-on-accent-container',
      };
    }
    if (action === 'skipped_existing') {
      return {
        label: 'Preserved (Existing Data)',
        cls: 'bg-surface-container text-on-surface-variant',
      };
    }
    return null;
  };

  const setupMap = new Map(
    (lastSetupResults ?? []).map((r) => [r.tabName, r])
  );

  if (!setupGate && accessStatus === 'allowed' && role !== 'admin') {
    return (
      <AppShell mode="contextual" title="Google Sheet Database">
        <div className="bg-error-container border border-error/40 text-on-error-container rounded-[16px] p-8 text-center flex flex-col items-center gap-2 max-w-lg mx-auto">
          <span className="material-symbols-outlined text-[32px] text-error" aria-hidden="true">
            block
          </span>
          <p className="font-title text-[16px] font-semibold">Access not allowed</p>
          <p className="font-body text-[14px]">
            Database connection settings and setup are restricted to Admin users.
          </p>
        </div>
      </AppShell>
    );
  }

  const content = (
    <div className="flex flex-col gap-6 max-w-3xl mx-auto w-full">
      {/* Quick Start: Create a Brand-New Google Sheet in One Click */}
      {!spreadsheetId && (
        <section className="bg-primary-container border border-primary/30 rounded-[20px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-[14px] bg-primary text-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                add_circle
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <h2 className="font-title text-[17px] font-semibold text-on-primary-container">
                Don&apos;t have a Happy Mart Google Sheet yet?
              </h2>
              <p className="font-body text-[14px] text-on-primary-container/85">
                Create a fresh spreadsheet in your Google Drive with all 9 tabs and sample inventory, and sign straight into the Admin dashboard.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!isOnline || isLoadingDb || isMutatingDb}
            onClick={() => void handleCreateNewSheet()}
            className="shrink-0 inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3 min-h-[46px] rounded-[12px] font-label text-[14px] font-semibold hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <span
              className={`material-symbols-outlined text-[18px] ${
                isMutatingDb ? 'animate-spin' : ''
              }`}
              aria-hidden="true"
            >
              {isMutatingDb ? 'progress_activity' : 'table_chart'}
            </span>
            <span>{isMutatingDb ? 'Creating Sheet...' : 'Create New Sheet & Launch'}</span>
          </button>
        </section>
      )}

      {/* Connection & One-Time Setup Card */}
      <form
        onSubmit={handleSetUpClick}
        className="bg-surface border border-outline-variant rounded-[20px] p-5 flex flex-col gap-4 shadow-sm"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex flex-col gap-1">
            <h2 className="font-title text-[18px] font-semibold text-on-surface">
              Google Sheet Connection
            </h2>
            <p className="font-body text-[14px] text-on-surface-variant">
              Connect your existing Happy Mart Google Sheet to read live tabs and column headers without modifying them, or run the one-time setup on a fresh sheet.
            </p>
          </div>
          {sanitizeSpreadsheetId(spreadsheetId) && (
            <div className="flex items-center gap-2">
              <a
                href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
                  sanitizeSpreadsheetId(spreadsheetId)!
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-primary-container text-on-primary-container font-label text-[12px] font-semibold hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  open_in_new
                </span>
                <span>Open Sheet</span>
              </a>
              <button
                type="button"
                onClick={clearSpreadsheetConnection}
                className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-[10px] border border-outline-variant bg-surface-container-low text-on-surface font-label text-[12px] font-semibold hover:bg-surface-container"
              >
                <span>Disconnect</span>
              </button>
            </div>
          )}
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-[13px] font-semibold text-on-surface">
            Google Sheet Link or ID
          </span>
          <input
            type="text"
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/..."
            className="w-full rounded-[12px] border border-outline-variant bg-surface-container-low px-4 py-3 font-mono text-[13px] text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          {sheetUrl.trim() && (
            <span
              className={`font-label text-[12px] ${
                parsedSheetId ? 'text-primary' : 'text-error'
              }`}
            >
              {parsedSheetId
                ? `Detected Sheet ID: ${parsedSheetId}`
                : 'Could not detect a valid Spreadsheet ID from that input.'}
            </span>
          )}
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!isOnline || isLoadingDb || isMutatingDb || !parsedSheetId}
            onClick={() => void handleLoadExisting()}
            className="inline-flex items-center justify-center gap-2 bg-primary text-on-primary px-5 py-3 rounded-[12px] font-label text-[14px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <span
              className={`material-symbols-outlined text-[18px] ${
                isLoadingDb ? 'animate-spin' : ''
              }`}
              aria-hidden="true"
            >
              sync
            </span>
            <span>
              {!isOnline
                ? 'Offline — Sheet Unavailable'
                : isLoadingDb
                ? 'Loading Sheet...'
                : 'Connect & Read Live Sheet'}
            </span>
          </button>

          {spreadsheetId && (
            <button
              type="button"
              disabled={!isOnline || isLoadingDb || isMutatingDb}
              onClick={() => void refreshDatabase()}
              className="inline-flex items-center justify-center gap-2 bg-surface-container-low border border-outline-variant text-on-surface px-4 py-3 rounded-[12px] font-label text-[14px] font-semibold hover:bg-surface-container transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                refresh
              </span>
              <span>Refresh</span>
            </button>
          )}
        </div>

        <div className="border-t border-outline-variant pt-4 flex flex-col gap-3">
          <span className="font-label text-[12px] font-semibold text-on-surface-variant">
            One-Time Initial Setup Emails (only used for empty tabs)
          </span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                Admin Gmail *
              </span>
              <input
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@gmail.com"
                className="w-full rounded-[12px] border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-[14px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                Service Gmail (optional)
              </span>
              <input
                type="email"
                value={serviceEmail}
                onChange={(e) => setServiceEmail(e.target.value)}
                placeholder="service@gmail.com"
                className="w-full rounded-[12px] border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-[14px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-[13px] font-semibold text-on-surface">
                Client Test Email *
              </span>
              <input
                type="email"
                value={clientTestEmail}
                onChange={(e) => setClientTestEmail(e.target.value)}
                placeholder="client.test@gmail.com"
                className="w-full rounded-[12px] border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-[14px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </label>
          </div>

          {adminEmailMismatch && (
            <div className="bg-accent-container text-on-accent-container border border-accent/40 rounded-[10px] px-3.5 py-2.5 font-label text-[12px]">
              Note: Admin Gmail doesn&apos;t match your signed-in account ({signedInEmail}). Use your signed-in email so you can access the Admin dashboard after setup.
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={!isOnline || isMutatingDb || isLoadingDb}
              className="inline-flex items-center justify-center gap-2 bg-surface-container-low border border-outline-variant text-on-surface px-4 py-2.5 rounded-[12px] font-label text-[13px] font-semibold hover:bg-surface-container transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                database
              </span>
              <span>
                {!isOnline
                  ? 'Offline — Saving Disabled'
                  : isMutatingDb
                  ? 'Setting Up Database...'
                  : 'Run One-Time Setup'}
              </span>
            </button>

            {spreadsheetId && (
              <button
                type="button"
                disabled={!isOnline || isMutatingDb || isLoadingDb}
                onClick={() => void handleCreateNewSheet()}
                className="inline-flex items-center justify-center gap-2 bg-surface-container-low border border-outline-variant text-on-surface px-4 py-2.5 rounded-[12px] font-label text-[13px] font-semibold hover:bg-surface-container transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                  add_circle
                </span>
                <span>Create New Sheet</span>
              </button>
            )}
          </div>
        </div>

        {(localError || dbError) && (
          <div className="bg-error-container text-on-error-container border border-error rounded-[12px] px-4 py-3 flex items-start gap-2.5">
            <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">
              error
            </span>
            <span className="font-body text-[13px]">{localError || dbError}</span>
          </div>
        )}

        {setupBanner && (
          <div className="bg-primary-container text-on-primary-container rounded-[12px] px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                check_circle
              </span>
              <span className="font-label text-[13px] font-semibold">{setupBanner}</span>
            </div>
            {!setupGate && (
              <button
                type="button"
                onClick={() => navigate('catalogue')}
                className="px-3 py-1.5 rounded-[8px] bg-primary text-on-primary font-label text-[12px] font-semibold shrink-0"
              >
                Open Catalogue
              </button>
            )}
          </div>
        )}
      </form>

      {/* Live Detected Headers & Row Counts */}
      <section className="bg-surface border border-outline-variant rounded-[20px] overflow-hidden">
        <div className="bg-surface-container-low px-5 py-3.5 border-b border-outline-variant flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <h3 className="font-title text-[16px] font-semibold text-on-surface">
              Live Sheet Tabs, Headers &amp; Row Counts
            </h3>
            <span className="font-body text-[13px] text-on-surface-variant">
              Column headers are read directly from Row 1 of your Google Sheet
            </span>
          </div>
          <span className="font-mono text-[12px] font-medium text-primary">
            {DATABASE_TABS.length} Tabs
          </span>
        </div>

        <div className="divide-y divide-outline-variant">
          {DATABASE_TABS.map((tab) => {
            const setupInfo = setupMap.get(tab.name);
            const totalRows =
              setupInfo?.totalRows ?? tabRowCounts[tab.name] ?? 0;
            const dataRows =
              setupInfo?.dataRows ?? Math.max(0, totalRows - 1);
            const badge = actionBadge(setupInfo?.action);
            const liveHeaders = tabHeaders[tab.name];

            return (
              <div
                key={tab.name}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[14px] font-semibold text-on-surface">
                      {tab.name}
                    </span>
                    {badge && (
                      <span
                        className={`px-2 py-0.5 rounded-full font-label text-[11px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    )}
                    {liveHeaders && liveHeaders.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-[11px] font-medium">
                        {liveHeaders.length} cols read
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-on-surface-variant truncate">
                    {(liveHeaders && liveHeaders.length > 0 ? liveHeaders : tab.headers).join(', ')}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-3 py-1 rounded-[8px] bg-surface-container-low border border-outline-variant font-mono text-[12px] font-semibold text-on-surface tabular-nums">
                    {totalRows === 0
                      ? '0 rows'
                      : `${totalRows} total (${dataRows} data)`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );

  if (setupGate) {
    return (
      <div className="min-h-screen bg-surface-container-low flex flex-col">
        <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur-md border-b border-outline-variant">
          <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo />
              <div className="flex flex-col min-w-0">
                <h1 className="font-title text-[17px] leading-[22px] font-semibold text-on-surface truncate">
                  Happy Mart — Admin Setup
                </h1>
                <span className="font-label text-[12px] text-on-surface-variant truncate">
                  {signedInEmail ? `Signed in as ${signedInEmail}` : 'Connect your Google Sheet to unlock Admin tools'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-[10px] border border-outline-variant bg-surface text-error font-label text-[13px] font-semibold hover:bg-error-container transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                logout
              </span>
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:py-8">
          <div className="max-w-3xl mx-auto mb-4">
            <OfflineBanner />
          </div>
          {content}
        </main>
      </div>
    );
  }

  return (
    <AppShell
      mode="contextual"
      title="Google Sheet Database"
      subtitle={spreadsheetTitle ? `Connected: ${spreadsheetTitle}` : 'Live Sheet Connection & Setup'}
    >
      {content}
    </AppShell>
  );
}
