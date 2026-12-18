import React, { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { AppShell } from './AppShell';
import { PWAInstallButton } from './PWAInstallButton';

export const PUBLISHED_APP_URL =
  'https://ais-pre-gaohrecdxy44a5wndo3x2d-889039257415.asia-southeast1.run.app';

export function ShareAppScreen() {
  const [appUrl, setAppUrl] = useState(PUBLISHED_APP_URL);
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  const cleanUrl = appUrl.trim() || PUBLISHED_APP_URL;

  const handleCopy = async () => {
    setShareNote(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cleanUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } else {
        setShareNote('Copy from the address box above.');
      }
    } catch {
      setShareNote('Unable to access clipboard. Please copy the address manually.');
    }
  };

  const handleNativeShare = async () => {
    setShareNote(null);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Happy Mart — B2B Wholesale App',
          text: 'Open and install Happy Mart B2B Wholesale Ordering & Inventory:',
          url: cleanUrl,
        });
      } catch {
        // User cancelled share sheet
      }
    } else {
      await handleCopy();
    }
  };

  const handleDownloadQr = () => {
    const canvas = qrContainerRef.current?.querySelector('canvas');
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = 'happy-mart-app-qr.png';
    link.click();
  };

  return (
    <AppShell mode="contextual" title="Share App" subtitle="Published App QR & Install Link">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Scannable QR Code Card */}
        <section className="lg:col-span-5 bg-surface border border-outline-variant rounded-[20px] p-5 sm:p-6 flex flex-col items-center text-center gap-4">
          <div className="flex flex-col gap-1">
            <span className="inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full bg-primary-container text-on-primary-container font-label text-[12px] font-semibold mx-auto">
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                qr_code_2
              </span>
              <span>Scan to Open &amp; Install</span>
            </span>
            <h2 className="font-title text-[18px] font-semibold text-on-surface mt-1">
              Happy Mart Mobile &amp; Tablet Access
            </h2>
            <p className="font-body text-[13px] text-on-surface-variant">
              Point any phone or tablet camera at this QR code to open the published Happy Mart app.
            </p>
          </div>

          <div
            ref={qrContainerRef}
            className="bg-white p-4 sm:p-5 rounded-[20px] border border-outline-variant shadow-sm inline-flex items-center justify-center"
          >
            <QRCodeCanvas
              value={cleanUrl}
              size={220}
              bgColor="#FFFFFF"
              fgColor="#0B6E4F"
              level="M"
              includeMargin={false}
            />
          </div>

          <div className="w-full grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadQr}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-[12px] bg-surface-container-low border border-outline-variant text-on-surface font-label text-[13px] font-semibold hover:bg-surface-container transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                download
              </span>
              <span>Save QR PNG</span>
            </button>
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 rounded-[12px] bg-primary text-on-primary font-label text-[13px] font-semibold hover:opacity-90 transition-opacity"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                share
              </span>
              <span>Share Link</span>
            </button>
          </div>
        </section>

        {/* Right: Published URL, Copy & Install Instructions */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <section className="bg-surface border border-outline-variant rounded-[20px] p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-title text-[17px] font-semibold text-on-surface">
                Published App Address
              </h2>
              {appUrl !== PUBLISHED_APP_URL && (
                <button
                  type="button"
                  onClick={() => setAppUrl(PUBLISHED_APP_URL)}
                  className="font-label text-[12px] font-semibold text-primary hover:underline"
                >
                  Reset to Default URL
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="url"
                value={appUrl}
                onChange={(e) => setAppUrl(e.target.value)}
                aria-label="Published app address"
                className="flex-1 min-w-0 rounded-[12px] border border-outline-variant bg-surface-container-low px-3.5 py-3 font-mono text-[12px] sm:text-[13px] text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-[12px] bg-primary text-on-primary font-label text-[13px] font-semibold hover:opacity-90 transition-opacity"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {copied ? 'check' : 'content_copy'}
                </span>
                <span>{copied ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>

            {shareNote && (
              <p className="font-label text-[12px] text-on-surface-variant">{shareNote}</p>
            )}
          </section>

          <PWAInstallButton variant="full" />

          <section className="bg-surface-container-low border border-outline-variant rounded-[20px] p-5 flex flex-col gap-3">
            <h3 className="font-title text-[16px] font-semibold text-on-surface">
              How Staff Can Install on Any Device
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-surface border border-outline-variant rounded-[14px] p-3.5 flex flex-col gap-1">
                <span className="font-label text-[13px] font-semibold text-primary">
                  Android Phone
                </span>
                <p className="font-body text-[13px] text-on-surface-variant">
                  Scan the QR code in Chrome and tap <strong>Install App</strong> or menu →{' '}
                  <strong>Add to Home screen</strong>.
                </p>
              </div>
              <div className="bg-surface border border-outline-variant rounded-[14px] p-3.5 flex flex-col gap-1">
                <span className="font-label text-[13px] font-semibold text-primary">
                  iPhone / iPad
                </span>
                <p className="font-body text-[13px] text-on-surface-variant">
                  Open the link in Safari, tap <strong>Share</strong>, then tap{' '}
                  <strong>Add to Home Screen</strong>.
                </p>
              </div>
              <div className="bg-surface border border-outline-variant rounded-[14px] p-3.5 flex flex-col gap-1">
                <span className="font-label text-[13px] font-semibold text-primary">
                  Laptop / Desktop
                </span>
                <p className="font-body text-[13px] text-on-surface-variant">
                  Click <strong>Install App</strong> in the top bar or browser address bar to open standalone.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
