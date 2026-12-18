import React, { useEffect, useRef } from 'react';

export interface ConfirmDialogRequest {
  title: string;
  summary: string;
  details?: string[];
  confirmLabel?: string;
  variant?: 'primary' | 'danger';
  onConfirm: () => Promise<void> | void;
}

interface ConfirmDialogProps {
  request: ConfirmDialogRequest | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({ request, busy, onCancel, onConfirm }: ConfirmDialogProps) {
  const clickedRef = useRef(false);

  useEffect(() => {
    if (!request || !busy) {
      clickedRef.current = false;
    }
  }, [request, busy]);

  if (!request) return null;

  const isDanger = request.variant === 'danger';

  const handleConfirmClick = () => {
    if (busy || clickedRef.current) return;
    clickedRef.current = true;
    onConfirm();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={() => !busy && onCancel()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className="w-full max-w-md bg-surface rounded-t-[24px] md:rounded-[20px] border border-outline-variant p-5 flex flex-col gap-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
              isDanger
                ? 'bg-error-container text-on-error-container'
                : 'bg-primary-container text-on-primary-container'
            }`}
          >
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              {isDanger ? 'warning' : 'table_chart'}
            </span>
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <h3
              id="confirm-dialog-title"
              className="font-title text-[18px] leading-[24px] font-semibold text-on-surface"
            >
              {request.title}
            </h3>
            <p className="font-body text-[14px] leading-[20px] text-on-surface-variant">
              {request.summary}
            </p>
          </div>
        </div>

        {request.details && request.details.length > 0 && (
          <ul className="bg-surface-container-low border border-outline-variant rounded-[12px] p-3.5 flex flex-col gap-1.5">
            {request.details.map((line, i) => (
              <li
                key={i}
                className="font-label text-[13px] text-on-surface flex items-start gap-2"
              >
                <span
                  className="material-symbols-outlined text-[16px] text-primary shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  check_small
                </span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="flex-1 py-3 px-4 rounded-[12px] border border-outline-variant bg-surface text-on-surface font-label text-[14px] font-semibold hover:bg-surface-container-low transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirmClick}
            className={`flex-1 py-3 px-4 rounded-[12px] font-label text-[14px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-2 ${
              isDanger ? 'bg-error text-on-error' : 'bg-primary text-on-primary'
            }`}
          >
            {busy && (
              <span
                className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
                aria-hidden="true"
              />
            )}
            <span>{busy ? 'Updating Sheet...' : request.confirmLabel ?? 'Confirm & Write'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
