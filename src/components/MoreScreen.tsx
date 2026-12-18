import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { AppShell } from './AppShell';
import { PWAInstallButton } from './PWAInstallButton';
import { ZoneRegion, EmailLogEntry } from '../types';

type ModalKind = null | 'clients' | 'users' | 'email-log' | 'settings' | 'profile';

export function MoreScreen() {
  const {
    role,
    currentUserDisplay,
    orders,
    clients,
    users,
    emailLogs,
    config,
    spreadsheetTitle,
    lowStockProducts,
    pendingReturnsCount,
    navigate,
    signOut,
    addClient,
    toggleUserActive,
    resendEmailLog,
    updateSettings,
    requestConfirmation,
    isMutatingDb,
    isOnline,
  } = useApp();

  const [modal, setModal] = useState<ModalKind>(null);

  // Add client form state
  const [newBusinessName, setNewBusinessName] = useState('');
  const [newGstin, setNewGstin] = useState('29DUMMY0007G1Z7');
  const [newContactName, setNewContactName] = useState('');
  const [newClientEmail, setNewClientEmail] = useState(config.clientTestEmail || '');
  const [newPhone, setNewPhone] = useState('+91 98450 90123');
  const [newRegion, setNewRegion] = useState<ZoneRegion>('South');
  const [newClientCredit, setNewClientCredit] = useState('150000');
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  // Local settings state
  const [draftSettings, setDraftSettings] = useState(config.settings);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [emailFeedback, setEmailFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const failedEmailsCount = emailLogs.filter(
    (l) => l.status.trim().toLowerCase() === 'failed'
  ).length;

  const handleResendEmail = (log: EmailLogEntry) => {
    if (role !== 'admin' || isMutatingDb || !isOnline) return;
    setEmailFeedback(null);
    requestConfirmation({
      title: `Resend ${log.type}?`,
      summary: `This will send the "${log.type}" email for ${log.order_id} to ${log.recipient} via Gmail and update its Email_Log status.`,
      details: [
        `Type: ${log.type}`,
        `Recipient: ${log.recipient}`,
        `Reference: ${log.order_id}`,
      ],
      confirmLabel: 'Resend Email',
      onConfirm: async () => {
        const res = await resendEmailLog(log);
        if (res.ok) {
          setEmailFeedback({
            ok: true,
            msg: `${log.type} resent to ${log.recipient} and marked Sent.`,
          });
        } else {
          setEmailFeedback({
            ok: false,
            msg: res.error || `Failed to resend ${log.type} to ${log.recipient}.`,
          });
        }
      },
    });
  };

  const handleCreateClient = (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'admin' || isMutatingDb || !isOnline) return;

    const cleanBusiness = newBusinessName.trim();
    const cleanGstin = newGstin.trim();
    const cleanContact = newContactName.trim();
    const cleanEmail = newClientEmail.trim();
    const cleanPhone = newPhone.trim();
    const creditText = newClientCredit.trim();
    const parsedCredit = creditText === '' ? Number.NaN : Number(creditText);

    const errs: Record<string, string> = {};
    if (!cleanBusiness) errs.businessName = 'Business name is required.';
    if (!cleanContact) errs.contactName = 'Contact name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errs.email = 'Enter a valid email address.';
    }
    if (cleanPhone.replace(/\D/g, '').length < 7) {
      errs.phone = 'Enter a valid phone number (at least 7 digits).';
    }
    if (cleanGstin.length < 5) {
      errs.gstin = 'Enter a valid GSTIN.';
    }
    if (!Number.isFinite(parsedCredit) || parsedCredit < 0) {
      errs.creditLimit = 'Credit limit must be 0 or greater.';
    }

    setClientErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const payload = {
      business_name: cleanBusiness,
      gstin: cleanGstin,
      contact_name: cleanContact,
      email: cleanEmail,
      phone: cleanPhone,
      region: newRegion,
      credit_limit: Math.round(parsedCredit * 100) / 100,
      payment_terms: 'Net 15',
    };

    requestConfirmation({
      title: `Add Client "${payload.business_name}"?`,
      summary: 'This will append a new wholesale client row to the Clients tab in Google Sheets.',
      details: [
        `Region: ${payload.region} · GSTIN: ${payload.gstin}`,
        `Credit Limit: ₹${payload.credit_limit.toLocaleString('en-IN')}`,
      ],
      confirmLabel: 'Save Client',
      onConfirm: async () => {
        await addClient(payload);
        setNewBusinessName('');
        setNewContactName('');
        setClientErrors({});
      },
    });
  };

  const handleToggleUser = (email: string, currentlyActive: boolean) => {
    if (role !== 'admin' || !isOnline) return;
    requestConfirmation({
      title: `${currentlyActive ? 'Pause' : 'Activate'} ${email}?`,
      summary: `This will update the active column in the Users Google Sheet tab to ${
        !currentlyActive ? 'TRUE' : 'FALSE'
      }.`,
      confirmLabel: currentlyActive ? 'Pause User' : 'Activate User',
      onConfirm: async () => {
        await toggleUserActive(email);
      },
    });
  };

  return (
    <AppShell mode="tab">
      <div className="flex flex-col gap-6 max-w-3xl">
        {/* Page Heading & Staff Profile Card */}
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-headline text-[24px] leading-[30px] font-bold text-on-surface">
              More
            </h1>
          </div>

          <div className="bg-surface-container-low border border-outline-variant rounded-[16px] p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-full bg-primary text-on-primary flex items-center justify-center font-title text-[18px] font-semibold shrink-0">
                {currentUserDisplay.initials}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-title text-[16px] font-semibold text-on-surface truncate">
                  {currentUserDisplay.name}
                </span>
                <span className="font-body text-[14px] text-on-surface-variant truncate">
                  {currentUserDisplay.email || currentUserDisplay.region}
                </span>
              </div>
            </div>
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full font-label text-[12px] font-semibold shrink-0 ${
                role === 'admin'
                  ? 'bg-primary text-on-primary'
                  : 'bg-accent-container text-on-accent-container'
              }`}
            >
              {role === 'admin' ? 'Admin' : 'Service'}
            </span>
          </div>
        </section>

        {/* Google Sheet Database Setup Card (Admin Only) */}
        {role === 'admin' && (
          <section className="flex flex-col gap-2">
            <h2 className="font-label text-[13px] font-semibold text-on-surface-variant px-1">
              Google Sheets Database
            </h2>
            <div className="bg-surface border border-outline-variant rounded-[16px] overflow-hidden">
              <button
                type="button"
                onClick={() => navigate('database-setup')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-primary text-on-primary flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      database
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Set Up Database
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      {spreadsheetTitle
                        ? `Connected: ${spreadsheetTitle}`
                        : 'Create 9 tabs, headers & sample data in Google Sheets'}
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>
            </div>
          </section>
        )}

        {role === 'admin' ? (
          /* Admin Operations Menu */
          <section className="flex flex-col gap-2">
            <h2 className="font-label text-[13px] font-semibold text-on-surface-variant px-1">
              Operations &amp; Management
            </h2>

            <div className="bg-surface border border-outline-variant rounded-[16px] divide-y divide-outline-variant overflow-hidden">
              <button
                type="button"
                onClick={() => navigate('admin-kpi')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      dashboard
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Dashboard
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Sales, profit &amp; zone KPIs
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate('restock')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      add_box
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Restock
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Replenish low &amp; critical SKUs
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container font-label text-[12px] font-medium tabular-nums">
                    {lowStockProducts.length} low
                  </span>
                  <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                    chevron_right
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate('returns-approval')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-accent-container text-on-accent-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      assignment_turned_in
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Returns Approval
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Review credit return requests
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-accent text-on-accent font-label text-[12px] font-semibold tabular-nums">
                    {pendingReturnsCount}
                  </span>
                  <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                    chevron_right
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setModal('clients')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      storefront
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Clients ({clients.length})
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Wholesale buyers &amp; credit terms
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModal('users')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      group
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Users ({users.length})
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Admin &amp; Service staff access
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEmailFeedback(null);
                  setModal('email-log');
                }}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-surface-container text-on-surface flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      mail
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Email Log ({emailLogs.length})
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Order, alert &amp; return Gmail trail
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {failedEmailsCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-error-container text-error font-label text-[12px] font-semibold tabular-nums">
                      {failedEmailsCount} failed
                    </span>
                  )}
                  <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                    chevron_right
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDraftSettings(config.settings);
                  setSavedNotice(null);
                  setModal('settings');
                }}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-surface-container text-on-surface flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      settings
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Settings
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Alert thresholds &amp; regional preferences
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>
            </div>
          </section>
        ) : (
          /* Service Staff Menu */
          <section className="flex flex-col gap-2">
            <h2 className="font-label text-[13px] font-semibold text-on-surface-variant px-1">
              Field &amp; Account
            </h2>

            <div className="bg-surface border border-outline-variant rounded-[16px] divide-y divide-outline-variant overflow-hidden">
              <button
                type="button"
                onClick={() => navigate('orders')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      receipt_long
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      My Orders
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      View assigned orders &amp; status
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-primary-container text-on-primary-container font-label text-[12px] font-semibold tabular-nums">
                    {orders.length}
                  </span>
                  <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                    chevron_right
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate('credit-return')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-accent-container text-on-accent-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      assignment_return
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      New Return Request
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Log damaged or excess stock return
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModal('profile')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-[12px] bg-surface-container text-on-surface flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      person
                    </span>
                  </span>
                  <div className="flex flex-col">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Profile
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Staff ID, zone &amp; Google account
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px]" aria-hidden="true">
                  chevron_right
                </span>
              </button>
            </div>
          </section>
        )}

        {/* App & Sharing (All Roles) */}
        <section className="flex flex-col gap-2">
          <h2 className="font-label text-[13px] font-semibold text-on-surface-variant px-1">
            App &amp; Sharing
          </h2>
          <div className="flex flex-col gap-2.5">
            <PWAInstallButton variant="full" onOpenShare={() => navigate('share-app')} />
            <div className="bg-surface border border-outline-variant rounded-[16px] overflow-hidden">
              <button
                type="button"
                onClick={() => navigate('share-app')}
                className="w-full text-left flex items-center justify-between gap-3 p-4 hover:bg-surface-container-low transition-colors min-h-[56px]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-[12px] bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      qr_code_2
                    </span>
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className="font-title text-[16px] font-semibold text-on-surface">
                      Share App (QR Code)
                    </span>
                    <span className="font-body text-[14px] text-on-surface-variant">
                      Show published link QR code for staff phones &amp; tablets
                    </span>
                  </div>
                </div>
                <span className="material-symbols-outlined text-on-surface-variant text-[20px] shrink-0" aria-hidden="true">
                  chevron_right
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Sign Out */}
        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full min-h-[48px] flex items-center justify-center gap-2 bg-surface border border-outline-variant text-error rounded-[12px] px-5 py-3.5 font-label text-[15px] font-semibold hover:bg-error-container transition-colors"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            logout
          </span>
          <span>Sign Out</span>
        </button>
      </div>

      {/* Sub-Dialogs */}
      {modal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-lg bg-surface rounded-t-[24px] md:rounded-[20px] border border-outline-variant p-5 flex flex-col gap-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
              <h3 className="font-title text-[18px] font-semibold text-on-surface">
                {modal === 'clients'
                  ? 'Wholesale Clients'
                  : modal === 'users'
                  ? 'Staff Access Directory'
                  : modal === 'email-log'
                  ? 'Email Notification Log'
                  : modal === 'settings'
                  ? 'Operations Settings'
                  : 'Staff Profile'}
              </h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="w-9 h-9 rounded-[10px] bg-surface-container-low flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {modal === 'clients' && role === 'admin' && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2.5">
                  {clients.length === 0 ? (
                    <p className="font-body text-[14px] text-on-surface-variant">
                      No clients loaded from Google Sheets yet.
                    </p>
                  ) : (
                    clients.map((cli) => (
                      <div
                        key={cli.client_id}
                        className="bg-surface-container-low border border-outline-variant rounded-[12px] p-3.5 flex items-start justify-between gap-2"
                      >
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="font-title text-[15px] font-semibold text-on-surface">
                            {cli.business_name} ({cli.client_id})
                          </span>
                          <span className="font-body text-[13px] text-on-surface-variant">
                            {cli.contact_name} · {cli.region} · {cli.email}
                          </span>
                          <span className="font-mono text-[12px] text-on-surface-variant">
                            GSTIN: {cli.gstin} · Limit ₹{cli.credit_limit.toLocaleString('en-IN')} · Due ₹
                            {cli.outstanding.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-[12px] font-medium shrink-0">
                          {cli.payment_terms}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <form
                  onSubmit={handleCreateClient}
                  noValidate
                  className="border-t border-outline-variant pt-4 flex flex-col gap-2.5"
                >
                  <span className="font-label text-[13px] font-semibold text-on-surface">
                    Add New Business Client
                  </span>
                  <div className="flex flex-col gap-1">
                    <input
                      type="text"
                      placeholder="Business name *"
                      value={newBusinessName}
                      onChange={(e) => {
                        setNewBusinessName(e.target.value);
                        setClientErrors((p) => ({ ...p, businessName: '' }));
                      }}
                      className={`w-full rounded-[10px] border px-3.5 py-2.5 font-body text-[14px] ${
                        clientErrors.businessName ? 'border-error' : 'border-outline-variant'
                      }`}
                    />
                    {clientErrors.businessName && (
                      <span className="font-label text-[11px] text-error">{clientErrors.businessName}</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <input
                        type="text"
                        placeholder="Contact name *"
                        value={newContactName}
                        onChange={(e) => {
                          setNewContactName(e.target.value);
                          setClientErrors((p) => ({ ...p, contactName: '' }));
                        }}
                        className={`w-full rounded-[10px] border px-3.5 py-2.5 font-body text-[14px] ${
                          clientErrors.contactName ? 'border-error' : 'border-outline-variant'
                        }`}
                      />
                      {clientErrors.contactName && (
                        <span className="font-label text-[11px] text-error">{clientErrors.contactName}</span>
                      )}
                    </div>
                    <select
                      value={newRegion}
                      onChange={(e) => setNewRegion(e.target.value as ZoneRegion)}
                      className="w-full rounded-[10px] border border-outline-variant px-3.5 py-2.5 font-body text-[14px] self-start"
                    >
                      <option value="North">North</option>
                      <option value="South">South</option>
                      <option value="West">West</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <input
                        type="email"
                        placeholder="Client email *"
                        value={newClientEmail}
                        onChange={(e) => {
                          setNewClientEmail(e.target.value);
                          setClientErrors((p) => ({ ...p, email: '' }));
                        }}
                        className={`w-full rounded-[10px] border px-3.5 py-2.5 font-body text-[14px] ${
                          clientErrors.email ? 'border-error' : 'border-outline-variant'
                        }`}
                      />
                      {clientErrors.email && (
                        <span className="font-label text-[11px] text-error">{clientErrors.email}</span>
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <input
                        type="text"
                        placeholder="Phone *"
                        value={newPhone}
                        onChange={(e) => {
                          setNewPhone(e.target.value);
                          setClientErrors((p) => ({ ...p, phone: '' }));
                        }}
                        className={`w-full rounded-[10px] border px-3.5 py-2.5 font-body text-[14px] ${
                          clientErrors.phone ? 'border-error' : 'border-outline-variant'
                        }`}
                      />
                      {clientErrors.phone && (
                        <span className="font-label text-[11px] text-error">{clientErrors.phone}</span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                      <input
                        type="text"
                        placeholder="Dummy GSTIN *"
                        value={newGstin}
                        onChange={(e) => {
                          setNewGstin(e.target.value);
                          setClientErrors((p) => ({ ...p, gstin: '' }));
                        }}
                        className={`w-full rounded-[10px] border px-3.5 py-2.5 font-mono text-[13px] ${
                          clientErrors.gstin ? 'border-error' : 'border-outline-variant'
                        }`}
                      />
                      {clientErrors.gstin && (
                        <span className="font-label text-[11px] text-error">{clientErrors.gstin}</span>
                      )}
                    </div>
                    <div className="flex flex-col gap-1">
                      <input
                        type="number"
                        min={0}
                        placeholder="Credit Limit ₹ *"
                        value={newClientCredit}
                        onChange={(e) => {
                          setNewClientCredit(e.target.value);
                          setClientErrors((p) => ({ ...p, creditLimit: '' }));
                        }}
                        className={`w-full rounded-[10px] border px-3.5 py-2.5 font-body text-[14px] tabular-nums ${
                          clientErrors.creditLimit ? 'border-error' : 'border-outline-variant'
                        }`}
                      />
                      {clientErrors.creditLimit && (
                        <span className="font-label text-[11px] text-error">{clientErrors.creditLimit}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={!isOnline || isMutatingDb}
                    className="w-full min-h-[44px] py-2.5 rounded-[10px] bg-primary text-on-primary font-label text-[14px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {!isOnline ? 'Offline — Saving Disabled' : 'Save Client to Sheet'}
                  </button>
                </form>
              </div>
            )}

            {modal === 'users' && role === 'admin' && (
              <div className="flex flex-col gap-2.5">
                {users.length === 0 ? (
                  <p className="font-body text-[14px] text-on-surface-variant">
                    No users loaded from Google Sheets yet.
                  </p>
                ) : (
                  users.map((usr) => (
                    <div
                      key={usr.email}
                      className="bg-surface-container-low border border-outline-variant rounded-[12px] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="font-title text-[15px] font-semibold text-on-surface truncate">
                          {usr.name}
                        </span>
                        <span className="font-body text-[13px] text-on-surface-variant truncate">
                          {usr.email} · {usr.role} · {usr.region}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={!isOnline || isMutatingDb}
                        onClick={() => handleToggleUser(usr.email, usr.active)}
                        className={`px-3 py-1.5 min-h-[38px] rounded-[8px] font-label text-[12px] font-semibold shrink-0 disabled:opacity-50 ${
                          usr.active
                            ? 'bg-primary-container text-on-primary-container'
                            : 'bg-surface-container text-on-surface-variant'
                        }`}
                      >
                        {usr.active ? 'Active' : 'Paused'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {modal === 'email-log' && role === 'admin' && (
              <div className="flex flex-col gap-2.5">
                {emailFeedback && (
                  <div
                    role="status"
                    className={`rounded-[12px] px-3.5 py-2.5 font-label text-[12px] font-semibold ${
                      emailFeedback.ok
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-error-container text-error border border-error/40'
                    }`}
                  >
                    {emailFeedback.msg}
                  </div>
                )}

                {emailLogs.length === 0 ? (
                  <p className="font-body text-[14px] text-on-surface-variant">
                    No email log entries recorded yet.
                  </p>
                ) : (
                  [...emailLogs].reverse().map((log, i) => {
                    const statusNorm = log.status.trim().toLowerCase();
                    const isFailed = statusNorm === 'failed';
                    const isSent = statusNorm === 'sent';
                    return (
                      <div
                        key={`${log.time}-${log.order_id}-${log.recipient}-${i}`}
                        className="bg-surface-container-low border border-outline-variant rounded-[12px] p-3 flex items-center justify-between gap-2.5"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="font-title text-[14px] font-semibold text-on-surface truncate">
                            {log.type} · {log.order_id}
                          </span>
                          <span className="font-mono text-[12px] text-on-surface-variant truncate">
                            {log.recipient} · {log.time}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-label text-[11px] font-semibold ${
                              isFailed
                                ? 'bg-error-container text-error'
                                : isSent
                                ? 'bg-primary-container text-primary'
                                : 'bg-surface-container text-on-surface-variant'
                            }`}
                          >
                            {log.status}
                          </span>
                          {isFailed && (
                            <button
                              type="button"
                              disabled={!isOnline || isMutatingDb}
                              onClick={() => handleResendEmail(log)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[36px] rounded-[8px] bg-primary text-on-primary font-label text-[11px] font-semibold hover:opacity-90 disabled:opacity-50"
                            >
                              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                                refresh
                              </span>
                              <span>Resend</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {modal === 'settings' && role === 'admin' && (
              <div className="flex flex-col gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-[13px] font-semibold text-on-surface">
                    Low Stock Alert Threshold (Units)
                  </span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={Number.isFinite(draftSettings.lowStockThreshold) ? draftSettings.lowStockThreshold : ''}
                    onChange={(e) => {
                      setSettingsError(null);
                      setSavedNotice(null);
                      const raw = e.target.value.trim();
                      setDraftSettings({
                        ...draftSettings,
                        lowStockThreshold: raw === '' ? Number.NaN : Number(raw),
                      });
                    }}
                    className="w-full rounded-[10px] border border-outline-variant px-3.5 py-2.5 font-body text-[14px] tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="font-label text-[13px] font-semibold text-on-surface">
                    Default Warehouse Zone
                  </span>
                  <select
                    value={draftSettings.defaultWarehouseHub}
                    onChange={(e) =>
                      setDraftSettings({ ...draftSettings, defaultWarehouseHub: e.target.value })
                    }
                    className="w-full rounded-[10px] border border-outline-variant px-3.5 py-2.5 font-body text-[14px]"
                  >
                    <option value="South">South Zone</option>
                    <option value="North">North Zone</option>
                    <option value="West">West Zone</option>
                  </select>
                </label>

                {settingsError && (
                  <p className="font-label text-[13px] font-semibold text-error">{settingsError}</p>
                )}

                {savedNotice && (
                  <p className="font-label text-[13px] font-semibold text-primary">{savedNotice}</p>
                )}

                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => {
                    if (!isOnline) return;
                    if (
                      !Number.isInteger(draftSettings.lowStockThreshold) ||
                      draftSettings.lowStockThreshold < 1
                    ) {
                      setSettingsError('Low Stock Alert Threshold must be a whole number of 1 or more.');
                      return;
                    }
                    setSettingsError(null);
                    updateSettings(draftSettings);
                    setSavedNotice('Settings saved.');
                  }}
                  className="w-full min-h-[46px] py-3 rounded-[12px] bg-primary text-on-primary font-label text-[14px] font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {!isOnline ? 'Offline — Saving Disabled' : 'Save Settings'}
                </button>
              </div>
            )}

            {modal === 'profile' && (
              <div className="bg-surface-container-low border border-outline-variant rounded-[12px] p-4 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-body text-[14px] text-on-surface-variant">Staff Name</span>
                  <span className="font-label text-[14px] font-semibold text-on-surface">
                    {currentUserDisplay.name}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-body text-[14px] text-on-surface-variant">Google Account</span>
                  <span className="font-mono text-[13px] text-on-surface break-all">
                    {currentUserDisplay.email}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-body text-[14px] text-on-surface-variant">Assigned Zone</span>
                  <span className="font-label text-[14px] font-semibold text-on-surface">
                    {currentUserDisplay.region}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-body text-[14px] text-on-surface-variant">Active View</span>
                  <span className="font-label text-[14px] font-semibold text-primary capitalize">
                    {role}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
