import React from 'react';
import { AlertTriangle, Check, CloudOff, Info, X } from 'lucide-react';
import { useStock } from '../context/StockContext';
import type { ToastTone } from '../context/StockContext';

// Μόνο το `ok` έχει ✓ — ό,τι δεν αποθηκεύτηκε δεν πρέπει να μοιάζει με επιτυχία.
const TONE_ICON: Record<ToastTone, { icon: React.ElementType; className: string }> = {
  ok: { icon: Check, className: 'text-ok' },
  pending: { icon: CloudOff, className: 'text-warn' },
  info: { icon: Info, className: 'text-fg-2' },
  error: { icon: AlertTriangle, className: 'text-danger' },
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useStock();

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 sm:left-auto sm:right-6 sm:translate-x-0">
      {toasts.map((t) => {
        const { icon: Icon, className } = TONE_ICON[t.tone];
        return (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex items-center gap-2.5 rounded-[12px] border border-line-2 bg-surface-2 px-4 py-3 shadow-lg shadow-black/40 animate-sheet"
          >
            <Icon className={`h-4 w-4 shrink-0 ${className}`} strokeWidth={2.25} aria-hidden="true" />
            {/* Χωρίς truncate: τα μηνύματα χωρίς σύνδεση πρέπει να διαβάζονται ολόκληρα. */}
            <span className="min-w-0 flex-1 text-[13px] leading-snug text-fg">{t.message}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action?.onClick();
                  dismissToast(t.id);
                }}
                className="-my-2 h-11 shrink-0 rounded-[10px] px-3 text-[13px] font-semibold text-gold transition-colors hover:bg-surface-3"
              >
                {t.action.label}
              </button>
            )}
            <button
              onClick={() => dismissToast(t.id)}
              className="grid h-11 w-11 -mr-2 shrink-0 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
              aria-label="Κλείσιμο"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
