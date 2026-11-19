import React from 'react';
import { ArrowRight } from 'lucide-react';

interface LowStockStripProps {
  totalWarehouseLowCount: number; // Always the warehouse-wide total regardless of category filter
  /** Μόνο για Διαχειριστή: χωρίς αυτό η μπάρα είναι απλή ένδειξη, χωρίς «Λίστα παραγγελίας». */
  onGoToOrders?: () => void;
}

export const LowStockStrip: React.FC<LowStockStripProps> = ({
  totalWarehouseLowCount,
  onGoToOrders,
}) => {
  if (totalWarehouseLowCount === 0) return null;

  const summary = (
    <span className="flex min-w-0 items-center gap-2">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
      <span className="truncate text-fg-2">
        <span className="num text-[13px] font-bold text-fg">{totalWarehouseLowCount}</span>{' '}
        {totalWarehouseLowCount === 1 ? 'είδος σε έλλειψη' : 'είδη σε έλλειψη'}
      </span>
    </span>
  );

  if (!onGoToOrders) {
    return (
      <div className="flex h-11 w-full items-center rounded-[12px] border border-line bg-surface px-4 text-[12.5px]">
        {summary}
      </div>
    );
  }

  return (
    <button
      onClick={onGoToOrders}
      className="flex h-10 w-full items-center justify-between rounded-[12px] border border-line bg-surface px-4 text-[12.5px] transition-colors hover:border-line-2 hover:bg-surface-2"
    >
      {summary}
      <span className="flex shrink-0 items-center gap-1.5 text-fg-3">
        <span className="hidden sm:inline">Λίστα παραγγελίας</span>
        <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      </span>
    </button>
  );
};
