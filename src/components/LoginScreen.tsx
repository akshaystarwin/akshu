import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { BrandLogo } from './BrandLogo';
import { OfflineBanner } from './OfflineBanner';
import { PWAInstallButton } from './PWAInstallButton';

type LoginPortal = 'user' | 'admin';

export function LoginScreen() {
  const { signInWithGoogle, signInWithName, authError, isOnline } = useApp();
  const [portal, setPortal] = useState<LoginPortal>('user');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [nameErrors, setNameErrors] = useState<{ firstName?: string; lastName?: string }>({});
  const [connecting, setConnecting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const switchPortal = (next: LoginPortal) => {
    setPortal(next);
    setLocalError(null);
    setNameErrors({});
  };

  const handleNameSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const errs: { firstName?: string; lastName?: string } = {};
    const namePattern = /^[a-zA-Z\s'.-]{1,40}$/;

    if (!cleanFirst) {
      errs.firstName = 'Enter your first name.';
    } else if (!namePattern.test(cleanFirst)) {
      errs.firstName = 'Use letters, spaces, hyphens, or apostrophes only.';
    }
    if (!cleanLast) {
      errs.lastName = 'Enter your last name.';
    } else if (!namePattern.test(cleanLast)) {
      errs.lastName = 'Use letters, spaces, hyphens, or apostrophes only.';
    }

    setNameErrors(errs);
    if (Object.keys(errs).length > 0) return;

    try {
      signInWithName(cleanFirst, cleanLast);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to sign in with name.');
    }
  };

  const handleGoogleSignIn = async () => {
    if (!isOnline) {
      setLocalError('You are offline. Reconnect to the internet to sign in with Google.');
      return;
    }
    setConnecting(true);
    setLocalError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const displayError = localError || authError;

  return (
    <div className="min-h-screen bg-surface md:bg-surface-container-low flex flex-col justify-between px-4 py-6 sm:py-8">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col justify-between gap-6">
        <OfflineBanner />

        {/* Top Brand Header */}
        <header className="flex flex-col items-center text-center gap-4 pt-4">
          <BrandLogo size="lg" />
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-[28px] leading-[34px] tracking-[-0.25px] font-bold text-on-surface text-balance">
              Happy Mart
            </h1>
            <p className="font-body text-[16px] leading-[24px] text-on-surface-variant text-pretty">
              B2B Wholesale Ordering &amp; Inventory
            </p>
          </div>
          <PWAInstallButton variant="compact" />
        </header>

        {/* Main Separate Login Portals */}
        <main className="my-auto flex flex-col gap-4">
          {/* Portal Switcher */}
          <div
            role="tablist"
            aria-label="Select login portal"
            className="grid grid-cols-2 gap-1.5 bg-surface-container rounded-[14px] p-1.5 border border-outline-variant"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'user'}
              onClick={() => switchPortal('user')}
              className={`min-h-[42px] flex items-center justify-center gap-2 rounded-[10px] font-label text-[14px] font-semibold transition-colors ${
                portal === 'user'
                  ? 'bg-surface text-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                person
              </span>
              <span>User Login</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'admin'}
              onClick={() => switchPortal('admin')}
              className={`min-h-[42px] flex items-center justify-center gap-2 rounded-[10px] font-label text-[14px] font-semibold transition-colors ${
                portal === 'admin'
                  ? 'bg-surface text-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                admin_panel_settings
              </span>
              <span>Admin Login</span>
            </button>
          </div>

          {portal === 'user' ? (
            <section
              role="tabpanel"
              aria-label="User Login"
              className="bg-surface border border-outline-variant rounded-[20px] p-5 sm:p-6 flex flex-col gap-5 shadow-sm"
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-[20px] leading-[26px] font-semibold text-on-surface">
                    User Login
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-accent-container text-on-accent-container font-label text-[11px] font-semibold">
                    Service Role
                  </span>
                </div>
                <p className="font-body text-[14px] leading-[20px] text-on-surface-variant">
                  Enter your first and last name to sign in to the staff workspace.
                </p>
              </div>

              {displayError && (
                <div
                  role="alert"
                  className="bg-error-container text-on-error-container border border-error rounded-[12px] px-4 py-3 flex items-start gap-2.5"
                >
                  <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                    error
                  </span>
                  <span className="font-body text-[13px]">{displayError}</span>
                </div>
              )}

              <form onSubmit={handleNameSignIn} noValidate className="flex flex-col gap-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-[13px] font-semibold text-on-surface">
                      First Name
                    </span>
                    <input
                      type="text"
                      name="firstName"
                      autoComplete="given-name"
                      maxLength={40}
                      value={firstName}
                      onChange={(e) => {
                        setFirstName(e.target.value);
                        if (nameErrors.firstName) {
                          setNameErrors((prev) => ({ ...prev, firstName: undefined }));
                        }
                      }}
                      placeholder="e.g. Asha"
                      aria-invalid={Boolean(nameErrors.firstName)}
                      className={`w-full rounded-[12px] border bg-surface px-3.5 py-2.5 font-body text-[15px] text-on-surface placeholder:text-on-surface-variant/70 focus:outline-none focus:ring-1 ${
                        nameErrors.firstName
                          ? 'border-error focus:border-error focus:ring-error'
                          : 'border-outline-variant focus:border-primary focus:ring-primary'
                      }`}
                    />
                    {nameErrors.firstName && (
                      <span className="font-label text-[12px] text-error" role="alert">
                        {nameErrors.firstName}
                      </span>
                    )}
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="font-label text-[13px] font-semibold text-on-surface">
                      Last Name
                    </span>
                    <input
                      type="text"
                      name="lastName"
                      autoComplete="family-name"
                      maxLength={40}
                      value={lastName}
                      onChange={(e) => {
                        setLastName(e.target.value);
                        if (nameErrors.lastName) {
                          setNameErrors((prev) => ({ ...prev, lastName: undefined }));
                        }
                      }}
                      placeholder="e.g. Rao"
                      aria-invalid={Boolean(nameErrors.lastName)}
                      className={`w-full rounded-[12px] border bg-surface px-3.5 py-2.5 font-body text-[15px] text-on-surface placeholder:text-on-surface-variant/70 focus:outline-none focus:ring-1 ${
                        nameErrors.lastName
                          ? 'border-error focus:border-error focus:ring-error'
                          : 'border-outline-variant focus:border-primary focus:ring-primary'
                      }`}
                    />
                    {nameErrors.lastName && (
                      <span className="font-label text-[12px] text-error" role="alert">
                        {nameErrors.lastName}
                      </span>
                    )}
                  </label>
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[48px] flex items-center justify-center gap-2 bg-primary text-on-primary rounded-[12px] px-5 py-3 font-label text-[15px] font-semibold transition-opacity hover:opacity-90 active:scale-[0.98]"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    login
                  </span>
                  <span>Sign In as User</span>
                </button>
              </form>

              <p className="font-body text-[12px] text-on-surface-variant text-center">
                Are you an administrator?{' '}
                <button
                  type="button"
                  onClick={() => switchPortal('admin')}
                  className="font-semibold text-primary hover:underline"
                >
                  Go to Admin Login
                </button>
              </p>
            </section>
          ) : (
            <section
              role="tabpanel"
              aria-label="Admin Login"
              className="bg-surface border border-outline-variant rounded-[20px] p-5 sm:p-6 flex flex-col gap-5 shadow-sm"
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-[20px] leading-[26px] font-semibold text-on-surface">
                    Admin Login
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary-container font-label text-[11px] font-semibold">
                    Verified Only
                  </span>
                </div>
                <p className="font-body text-[14px] leading-[20px] text-on-surface-variant">
                  Sign in with your authorized Google Workspace account to access KPI analytics, restocking, return approvals, and Google Sheet setup.
                </p>
              </div>

              <div className="bg-surface-container-low border border-outline-variant rounded-[12px] px-4 py-3 flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[18px] text-primary shrink-0 mt-0.5" aria-hidden="true">
                  shield_person
                </span>
                <p className="font-body text-[13px] leading-[18px] text-on-surface-variant">
                  Admin privileges are verified automatically against the Google Sheet <span className="font-mono font-semibold text-on-surface">Users</span> tab (<span className="font-mono">role = Admin</span>, <span className="font-mono">active = TRUE</span>).
                </p>
              </div>

              {displayError && (
                <div
                  role="alert"
                  className="bg-error-container text-on-error-container border border-error rounded-[12px] px-4 py-3 flex items-start gap-2.5"
                >
                  <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                    error
                  </span>
                  <span className="font-body text-[13px]">{displayError}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={connecting || !isOnline}
                className="w-full min-h-[48px] flex items-center justify-center gap-3 bg-white text-[#1f1f1f] border border-[#747775] rounded-[12px] px-5 py-3.5 shadow-sm transition-colors hover:bg-[#f8f9fa] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.22 7.21 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.02 14.03A7.2 7.2 0 0 1 4.64 12c0-.71.13-1.4.38-2.03V6.83H1.01A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.01 5.17l4.01-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.77c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.78 1.01 6.83l4.01 3.14C6 6.96 8.75 4.77 12 4.77Z"
                  />
                </svg>
                <span className="font-label text-[15px] font-semibold">
                  {!isOnline
                    ? 'Sign In Disabled (Offline)'
                    : connecting
                    ? 'Connecting Google Account...'
                    : 'Sign in with Google'}
                </span>
              </button>

              <p className="font-body text-[12px] text-on-surface-variant text-center">
                Service staff member?{' '}
                <button
                  type="button"
                  onClick={() => switchPortal('user')}
                  className="font-semibold text-primary hover:underline"
                >
                  Go to User Login
                </button>
              </p>
            </section>
          )}

          {portal === 'admin' && (
            <div className="flex items-center justify-center gap-2 text-center px-4">
              <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                verified_user
              </span>
              <p className="font-body text-[13px] text-on-surface-variant">
                Requests access for Google Sheets database sync and Gmail notifications
              </p>
            </div>
          )}
        </main>

        {/* Footer */}
        <footer className="flex flex-col items-center gap-1 text-center pt-4">
          <p className="font-label text-[12px] font-medium text-on-surface-variant">
            Wholesale Ops · North, South &amp; West Zones
          </p>
          <button
            type="button"
            onClick={() => setHelpOpen(!helpOpen)}
            className="font-label text-[12px] font-semibold text-primary hover:underline"
          >
            Need setup help?
          </button>
          {helpOpen && (
            <p className="mt-2 bg-surface-container-low border border-outline-variant rounded-[12px] px-4 py-2.5 font-body text-[13px] text-on-surface-variant">
              Use the User Login tab with your first and last name for Service access, or switch to Admin Login and sign in with Google to connect your Google Sheet and manage operations.
            </p>
          )}
        </footer>
      </div>
    </div>
  );
}
