import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
  onOpenShare?: () => void;
}

export function PWAInstallButton({ variant = 'compact', onOpenShare }: PWAInstallButtonProps) {
  const { isInstalled, isIOS, canNativePrompt, promptInstall } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (canNativePrompt) {
      const outcome = await promptInstall();
      if (outcome !== 'unavailable') return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === 'full' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full flex items-center justify-between gap-3 p-4 bg-primary-container border border-primary/25 rounded-[16px] hover:opacity-95 transition-opacity text-left min-h-[56px]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-[12px] bg-primary text-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                install_mobile
              </span>
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-title text-[15px] font-semibold text-on-primary-container">
                Install App
              </span>
              <span className="font-body text-[13px] text-on-primary-container/85">
                {canNativePrompt
                  ? 'Add Happy Mart to your home screen or desktop'
                  : isIOS
                  ? 'Tap for iPhone / iPad Safari install steps'
                  : 'Install Happy Mart for standalone quick launch'}
              </span>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-[10px] bg-primary text-on-primary font-label text-[12px] font-semibold shrink-0">
            Install App
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          title="Install Happy Mart App"
          aria-label="Install App"
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] rounded-[10px] bg-primary text-on-primary font-label text-[12px] font-semibold hover:opacity-90 transition-opacity shrink-0 whitespace-nowrap"
        >
          <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
            download
          </span>
          <span className="hidden sm:inline">Install App</span>
          <span className="sm:hidden">Install</span>
        </button>
      )}

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setGuideOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Install Happy Mart App"
        >
          <div
            className="w-full max-w-md bg-surface rounded-t-[24px] sm:rounded-[20px] border border-outline-variant p-5 flex flex-col gap-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-outline-variant">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-[10px] bg-primary text-on-primary flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    install_mobile
                  </span>
                </span>
                <h3 className="font-title text-[17px] font-semibold text-on-surface">
                  Install Happy Mart
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="w-10 h-10 rounded-[10px] bg-surface-container-low flex items-center justify-center hover:bg-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {isIOS ? (
              <ol className="flex flex-col gap-2.5 font-body text-[14px] text-on-surface-variant list-decimal pl-5">
                <li>
                  Open Happy Mart in <strong className="text-on-surface">Safari</strong> (if viewing inside an embedded preview, open the published link first).
                </li>
                <li>
                  Tap the <strong className="text-on-surface">Share</strong> button at the bottom of Safari.
                </li>
                <li>
                  Scroll down and tap <strong className="text-on-surface">Add to Home Screen</strong>.
                </li>
              </ol>
            ) : (
              <ol className="flex flex-col gap-2.5 font-body text-[14px] text-on-surface-variant list-decimal pl-5">
                <li>
                  Open Happy Mart directly in its own browser tab (Chrome, Edge, or Android Chrome).
                </li>
                <li>
                  Click the <strong className="text-on-surface">Install</strong> icon in the address bar or open browser menu → <strong className="text-on-surface">Install Happy Mart</strong> / <strong className="text-on-surface">Add to Home Screen</strong>.
                </li>
              </ol>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant">
              {onOpenShare && (
                <button
                  type="button"
                  onClick={() => {
                    setGuideOpen(false);
                    onOpenShare();
                  }}
                  className="px-4 min-h-[44px] rounded-[12px] bg-primary-container text-on-primary-container font-label text-[13px] font-semibold"
                >
                  Open Share QR Code
                </button>
              )}
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="px-4 min-h-[44px] rounded-[12px] bg-primary text-on-primary font-label text-[13px] font-semibold"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
