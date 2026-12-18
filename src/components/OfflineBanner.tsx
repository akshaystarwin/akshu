import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineBanner({ className = '' }: { className?: string }) {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`bg-error-container text-on-error-container border border-error rounded-[14px] px-4 py-3 flex items-start sm:items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <span className="material-symbols-outlined text-[20px] text-error shrink-0 mt-0.5 sm:mt-0" aria-hidden="true">
          wifi_off
        </span>
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-title text-[14px] font-semibold text-on-error-container">
            You are offline
          </span>
          <span className="font-body text-[13px] text-on-error-container/90">
            Saving is disabled until your internet connection returns. Private business data is not cached offline.
          </span>
        </div>
      </div>
      <span className="shrink-0 px-2.5 py-1 rounded-full bg-error text-on-error font-label text-[11px] font-bold tracking-wide whitespace-nowrap">
        Saving Disabled
      </span>
    </div>
  );
}
