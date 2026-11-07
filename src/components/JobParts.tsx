import React from 'react';
import { AlertTriangle, ArrowLeft } from 'lucide-react';

import { formatAmount, returningCount, summarizeBottles } from '../lib/consumption';
import type { JobConsumable } from '../types';

export const JobTotals: React.FC<{ bottles: JobConsumable[] }> = ({ bottles }) => {
  const returning = returningCount(bottles);
  return (
    <section className="panel overflow-hidden">
      <div className="divide-y divide-line">
        {summarizeBottles(bottles).map((total) => (
          <div key={total.productId} data-total={total.productName} className="flex items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-fg">{total.productName}</div>
              <div className="num mt-0.5 text-[11.5px] text-fg-3">
                {total.bottles} {total.bottles === 1 ? 'μπουκάλι' : 'μπουκάλια'}
              </div>
            </div>
            <span className="num shrink-0 text-[14px] font-semibold text-fg">{formatAmount(total.consumed)}</span>
          </div>
        ))}
      </div>
      <p className="border-t border-line px-3 py-2.5 text-[12px] text-fg-2">
        Επιστρέφουν στην αποθήκη: <span className="num font-medium text-fg">{returning}</span>{' '}
        {returning === 1 ? 'μπουκάλι' : 'μπουκάλια'}
      </p>
    </section>
  );
};

/** Η οριστική ένδειξη του server, στις λεπτομέρειες εργασίας του Διαχειριστή. */
export const AnomalyCard: React.FC<{ productName: string; consumed: number; average: number }> = ({
  productName,
  consumed,
  average,
}) => (
  <div role="status" data-anomaly={productName} className="rounded-lg border border-warn/50 bg-warn/10 px-3 py-2.5">
    <p className="flex items-center gap-1.5 text-[13px] font-medium text-warn">
      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
      Πάνω από το συνηθισμένο
    </p>
    <p className="mt-1 text-[12px] leading-5 text-fg-2">
      {productName}: <span className="num">{formatAmount(consumed)}</span> · μέσος όρος έργου{' '}
      <span className="num">{formatAmount(average)}</span>
    </p>
  </div>
);

/** Κεφαλίδα βήματος: ένδειξη, τίτλος, υπότιτλος και, από το βήμα 2, κουμπί «Πίσω». */
export const JobStepHeader: React.FC<{
  indicator: string;
  title: string;
  subtitle?: string;
  onBack?: () => void;
}> = ({ indicator, title, subtitle, onBack }) => (
  <div className="flex items-start gap-1">
    {onBack && (
      <button type="button" onClick={onBack} aria-label="Πίσω" className="btn btn-ghost -ml-2 h-11 w-11 shrink-0 p-0">
        <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
      </button>
    )}
    <div className="min-w-0">
      <p data-step-indicator className="text-[11.5px] font-medium text-accent-2">{indicator}</p>
      <h2 className="mt-0.5 text-[17px] font-semibold tracking-[-0.01em] text-fg">{title}</h2>
      {subtitle && <p className="mt-0.5 truncate text-[12px] text-fg-3">{subtitle}</p>}
    </div>
  </div>
);

/** Το κύριο κουμπί του βήματος, κολλημένο στο κάτω μέρος της οθόνης. */
export const StickyAction: React.FC<{
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ disabled, onClick, children }) => (
  <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl">
    {/* Ίδιο πλάτος με το <main>: max-w-5xl μαζί με το padding, όχι έξω από αυτό. */}
    <div className="mx-auto max-w-5xl px-4">
      <button type="button" disabled={disabled} onClick={onClick} className="btn btn-primary h-12 w-full">
        {children}
      </button>
    </div>
  </div>
);
