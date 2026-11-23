import React from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight } from 'lucide-react';
import clsx from 'clsx';

import {
  consumedAmount,
  finishedLabel,
  formatAmount,
  formatCost,
  isPieceBottle,
  packageLabel,
  pieceText,
  REMAINING_OPTIONS,
  returningText,
  summarizeBottles,
} from '../lib/consumption';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import type { JobConsumable, JobCost } from '../types';

/**
 * Κάρτα μπουκαλιού: προϊόν, μέγεθος, «Μπουκάλι i/n», υπόλοιπο και κατανάλωση. Με `onRemaining`
 * επιλέγεται το υπόλοιπο (βήμα 2)· χωρίς αυτό είναι μόνο για ανάγνωση (λεπτομέρειες εργασίας).
 */
export const BottleCard: React.FC<{
  bottle: JobConsumable;
  label?: string | null;
  onRemaining?: (value: number) => void;
}> = ({ bottle, label, onRemaining }) => {
  const online = useOnlineStatus();
  const value = bottle.remainingFraction;
  if (isPieceBottle(bottle)) {
    return (
      <div data-bottle={bottle.productName} data-piece className={clsx('panel space-y-2 p-3', value === null && 'border-dashed! border-line-2!')}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-fg">{bottle.productName}</div>
            <div className="mt-0.5 text-[11.5px] text-fg-3">τεμ.</div>
          </div>
          {label && <span className="num shrink-0 text-[11.5px] text-fg-3">{label}</span>}
        </div>
        <p id={`piece-${bottle.id}`} className="text-[12px] text-fg-2">Τελείωσε;</p>
        <div className="grid grid-cols-2 gap-1" role="radiogroup" aria-labelledby={`piece-${bottle.id}`}>
          {([{ value: 0, label: 'Ναι' }, { value: 1, label: 'Όχι' }] as const).map((option) => {
            const active = value === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!onRemaining}
                onClick={() => onRemaining?.(option.value)}
                className={clsx(
                  'h-12 min-w-0 rounded-[2px] border text-[12px] font-medium transition-colors',
                  active && 'border-accent bg-surface-3 text-fg',
                  !active && onRemaining && 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg',
                  !active && !onRemaining && 'border-line bg-surface-2 text-fg-3'
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        {value === null ? (
          <p className="text-[11.5px] text-fg-3">Δεν έχει επιλεγεί ακόμα</p>
        ) : (
          <p className="text-[11.5px] font-medium text-ok">{value === 0 ? 'Τελείωσε' : 'Επέστρεψε στην αποθήκη'}</p>
        )}
        {bottle.pending && !online && <p className="text-[11.5px] text-warn">Δεν έχει αποθηκευτεί ακόμη</p>}
      </div>
    );
  }
  return (
    <div data-bottle={bottle.productName} className={clsx('panel space-y-2 p-3', value === null && 'border-dashed! border-line-2!')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-fg">{bottle.productName}</div>
          <div className="mt-0.5 text-[11.5px] text-fg-3">{packageLabel(bottle.packageSizeSnapshot)}</div>
        </div>
        {label && <span className="num shrink-0 text-[11.5px] text-fg-3">{label}</span>}
      </div>
      <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label={`Πόσο έμεινε: ${bottle.productName}`}>
        {REMAINING_OPTIONS.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={!onRemaining}
              onClick={() => onRemaining?.(option.value)}
              className={clsx(
                'h-12 min-w-0 rounded-[2px] border text-[12px] font-medium transition-colors',
                active && 'border-accent bg-surface-3 text-fg',
                !active && onRemaining && 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg',
                !active && !onRemaining && 'border-line bg-surface-2 text-fg-3'
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {value === null ? (
        <p className="text-[11.5px] text-fg-3">Δεν έχει επιλεγεί ακόμα</p>
      ) : (
        <p className="num text-[11.5px] font-medium text-ok">
          Κατανάλωση: {formatAmount(consumedAmount(bottle.packageSizeSnapshot, value))}
        </p>
      )}
      {bottle.pending && !online && <p className="text-[11.5px] text-warn">Δεν έχει αποθηκευτεί ακόμη</p>}
    </div>
  );
};

type TotalsCosts = { products: JobCost['products']; costTotal: number | null; uncosted: number };

/** Μία γραμμή ανά προϊόν. Με `showFinished` γράφει και όσα μπουκάλια τελείωσαν εντελώς. */
export const ProductTotals: React.FC<{
  bottles: JobConsumable[];
  costs?: TotalsCosts;
  showFinished?: boolean;
}> = ({ bottles, costs, showFinished = false }) => (
  <div className="divide-y divide-line">
    {summarizeBottles(bottles).map((total) => {
      const finished = showFinished ? finishedLabel(total) : null;
      const piece = total.measure === 'piece';
      return (
        <div key={`${total.productId}:${total.measure}`} data-total={total.productName} className="flex items-center justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-fg">{total.productName}</div>
            <div className="num mt-0.5 text-[11.5px] text-fg-3">
              {piece ? (
                <span data-piece-outcome>{pieceText(total)}</span>
              ) : (
                <>
                  {total.bottles} {total.bottles === 1 ? 'μπουκάλι' : 'μπουκάλια'}
                  {finished && <span data-finished className="text-fg-2"> · {finished}</span>}
                </>
              )}
            </div>
          </div>
          <span className="shrink-0 text-right">
            {!piece && <span className="num block text-[14px] font-semibold text-fg">{formatAmount(total.consumed)}</span>}
            {costs && (
              <span data-product-cost className="num block text-[11.5px] text-fg-2">
                {formatCost(costs.products.find((product) => product.productId === total.productId)?.cost)}
              </span>
            )}
          </span>
        </div>
      );
    })}
  </div>
);

/**
 * Σύνολα ανά προϊόν. Με `costs` (μόνο Διαχειριστής) δείχνει και το κόστος χωρίς ΦΠΑ. Ο Εργάτης
 * δεν το περνά ποτέ, και τα rules δεν του δίνουν τις τιμές.
 */
export const JobTotals: React.FC<{
  bottles: JobConsumable[];
  costs?: TotalsCosts;
}> = ({ bottles, costs }) => {
  return (
    <section className="panel overflow-hidden">
      <ProductTotals bottles={bottles} costs={costs} />
      <p className="border-t border-line px-3 py-2.5 text-[12px] text-fg-2">
        Επιστρέφουν στην αποθήκη: <span className="num font-medium text-fg">{returningText(bottles)}</span>
      </p>
      {costs && <CostTotal costTotal={costs.costTotal} uncosted={costs.uncosted} />}
    </section>
  );
};

/** «Κόστος υλικών χωρίς ΦΠΑ: 12,40 € · χωρίς 2 προϊόντα», ώστε ένα μερικό σύνολο να φαίνεται μερικό. */
export const CostTotal: React.FC<{ costTotal: number | null; uncosted: number }> = ({ costTotal, uncosted }) => (
  <p data-job-cost className="flex items-baseline justify-between gap-3 border-t border-line px-3 py-2.5 text-[12px] text-fg-2">
    <span>Κόστος υλικών χωρίς ΦΠΑ</span>
    <span className="num shrink-0 text-right font-semibold text-fg">
      {formatCost(costTotal)}
      {costTotal !== null && uncosted > 0 && (
        <span className="font-normal text-warn"> · χωρίς {uncosted} {uncosted === 1 ? 'προϊόν' : 'προϊόντα'}</span>
      )}
    </span>
  </p>
);

/** Η οριστική ένδειξη του server, στις λεπτομέρειες εργασίας του Διαχειριστή. */
export const AnomalyCard: React.FC<{ productName: string; consumed: number; average: number }> = ({
  productName,
  consumed,
  average,
}) => (
  <div role="status" data-anomaly={productName} className="rounded-[2px] border border-warn/50 bg-warn/10 px-3 py-2.5">
    <p className="flex items-center gap-1.5 text-[13px] font-medium text-warn">
      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.4} />
      Πάνω από το συνηθισμένο
    </p>
    <p className="mt-1 text-[12px] leading-5 text-fg-2">
      {productName}: <span className="num">{formatAmount(consumed)}</span> · μέσος όρος έργου{' '}
      <span className="num">{formatAmount(average)}</span>
    </p>
  </div>
);

/** Κεφαλίδα βήματος: μπάρα προόδου, ένδειξη (eyebrow), τίτλος, υπότιτλος και, από το βήμα 2, κουμπί «Πίσω». */
export const JobStepHeader: React.FC<{
  indicator: string;
  title: string;
  subtitle?: string;
  onBack?: () => void;
}> = ({ indicator, title, subtitle, onBack }) => {
  // «Βήμα 1 από 2 · …» → τρέχον βήμα 1· η σύνοψη («Check-out · Σύνοψη») ανήκει στο δεύτερο βήμα.
  const current = /^Βήμα (\d)/.exec(indicator)?.[1] === '1' ? 1 : 2;
  return (
    <div>
      <div className="flex items-center gap-1">
        {onBack && (
          <button type="button" onClick={onBack} aria-label="Πίσω" className="btn btn-ghost -ml-3 w-11 shrink-0 p-0">
            <ArrowLeft className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
          </button>
        )}
        <div className="flex w-[220px] max-w-full gap-1.5" role="presentation" aria-hidden="true">
          <span className="h-1 flex-1 rounded-[2px] bg-accent" />
          <span className={`h-1 flex-1 rounded-[2px] ${current === 2 ? 'bg-accent' : 'bg-line-2'}`} />
        </div>
      </div>
      <p data-step-indicator className="eyebrow mt-4">{indicator}</p>
      <h2 className="font-title mt-2 text-[31px] leading-[1.05] text-fg sm:text-[44px]">{title}</h2>
      {subtitle && <p className="mt-2 truncate text-[14px] text-fg-2">{subtitle}</p>}
    </div>
  );
};

/** Το κύριο κουμπί του βήματος, κολλημένο στο κάτω μέρος της οθόνης. */
export const StickyAction: React.FC<{
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  /** Μικρή γραμμή πάνω από το κουμπί: «Έργο: <όνομα> · N υλικά». */
  projectName?: string;
  materials?: number;
}> = ({ disabled, onClick, children, projectName, materials }) => (
  <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
    {/* Ίδιο πλάτος με το <main>: max-w-5xl μαζί με το padding, όχι έξω από αυτό. */}
    <div className="mx-auto max-w-5xl px-4">
      <div className="mx-auto max-w-[760px]">
        {projectName !== undefined && materials !== undefined && (
          <p data-sticky-summary className="mb-2 truncate text-[12px] text-fg-2">
            Έργο: {projectName} · <span className="num">{materials}</span> {materials === 1 ? 'υλικό' : 'υλικά'}
          </p>
        )}
        <button type="button" disabled={disabled} onClick={onClick} className="btn btn-primary h-[52px] w-full">
          {children}
          <ArrowRight className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
);
