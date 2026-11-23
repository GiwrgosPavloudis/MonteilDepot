import React, { useLayoutEffect, useState } from 'react';
import { AlertTriangle, Check, CloudOff, Info, X } from 'lucide-react';
import { useStock } from '../context/StockContext';
import type { ToastTone } from '../context/StockContext';

// Μόνο το `ok` έχει ✓ — ό,τι δεν αποθηκεύτηκε δεν πρέπει να μοιάζει με επιτυχία.
// Ουδέτερα και accent, χωρίς κόκκινο/πράσινο/κίτρινο: ο τόνος φαίνεται από το εικονίδιο και από τη λεπτή γραμμή αριστερά.
const TONE: Record<ToastTone, { icon: React.ElementType; iconClass: string; edge: string }> = {
  ok: { icon: Check, iconClass: 'text-accent', edge: 'border-l-accent' },
  pending: { icon: CloudOff, iconClass: 'text-fg-2', edge: 'border-l-fg-3' },
  info: { icon: Info, iconClass: 'text-fg-3', edge: 'border-l-line-2' },
  error: { icon: AlertTriangle, iconClass: 'text-fg', edge: 'border-l-fg' },
};

/** Ύψος της ψηλότερης σταθερής κάτω μπάρας (`data-bottom-bar`, π.χ. στις Εργασίες), ώστε τα toasts να μένουν από πάνω της. */
const bottomBarHeight = () =>
  Math.max(0, ...[...document.querySelectorAll<HTMLElement>('[data-bottom-bar]')].map((bar) => (bar.getBoundingClientRect().height > 0 ? window.innerHeight - bar.getBoundingClientRect().top : 0)));

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useStock();

  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    if (toasts.length === 0) return;
    const measure = () => setLift(bottomBarHeight());
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [toasts]);

  if (toasts.length === 0) return null;

  return (
    <div
      style={{ bottom: `calc(${lift ? lift + 12 : 16}px + ${lift ? '0px' : 'env(safe-area-inset-bottom)'})` }}
      className="pointer-events-none fixed left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 sm:left-auto sm:right-6 sm:translate-x-0">
      {toasts.map((t) => {
        const { icon: Icon, iconClass, edge } = TONE[t.tone];
        return (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-center gap-2.5 rounded-[2px] border border-l-2 border-line-2 bg-surface-2 px-4 py-3 animate-sheet ${edge}`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} strokeWidth={2.25} aria-hidden="true" />
            {/* Χωρίς truncate: τα μηνύματα χωρίς σύνδεση πρέπει να διαβάζονται ολόκληρα. */}
            <span className="min-w-0 flex-1 text-[13px] leading-snug text-fg">{t.message}</span>
            {t.action && (
              <button
                onClick={() => {
                  t.action?.onClick();
                  dismissToast(t.id);
                }}
                className="-my-2 h-11 shrink-0 rounded-[2px] px-3 text-[13px] font-medium text-accent transition-colors hover:bg-surface-3"
              >
                {t.action.label}
              </button>
            )}
            <button
              onClick={() => dismissToast(t.id)}
              className="grid h-11 w-11 -mr-2 shrink-0 place-items-center rounded-[2px] text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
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
