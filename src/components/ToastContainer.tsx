import React from 'react';
import { Check, X } from 'lucide-react';
import { useStock } from '../context/StockContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useStock();

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 sm:left-auto sm:right-6 sm:translate-x-0">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-center gap-2.5 rounded-md border border-line-2 bg-surface-2 px-3 py-2.5 shadow-lg shadow-black/40 animate-sheet"
        >
          <Check className="h-3.5 w-3.5 shrink-0 text-ok" strokeWidth={2.25} />
          <span className="min-w-0 flex-1 truncate text-[12px] text-fg">{t.message}</span>
          <button
            onClick={() => dismissToast(t.id)}
            className="grid h-5 w-5 shrink-0 place-items-center rounded text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
            aria-label="Κλείσιμο"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
    </div>
  );
};
