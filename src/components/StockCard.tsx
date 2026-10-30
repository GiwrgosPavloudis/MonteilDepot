import React from 'react';
import { Plus, Minus } from 'lucide-react';
import type { StockItem } from '../types';
import { useStock } from '../context/StockContext';

interface StockCardProps {
  item: StockItem;
  onOpenDetails: (item: StockItem) => void;
  onOpenNumpad: (item: StockItem) => void;
}

export const StockCard: React.FC<StockCardProps> = ({
  item,
  onOpenDetails,
  onOpenNumpad,
}) => {
  const { adjustQuantity } = useStock();

  const isOut = item.quantity === 0;
  const isLow = item.quantity > 0 && item.quantity <= item.minQuantity;

  return (
    <div className="group flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2/40">
      {/* Identity */}
      <button
        onClick={() => onOpenDetails(item)}
        className="min-w-0 flex-1 py-0.5 text-left"
      >
        <div className="truncate text-[13px] font-medium leading-5 text-fg">
          {item.name}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-4 text-fg-3">
          <span className="truncate">{item.location}</span>
          {isOut && (
            <>
              <span className="text-line-2">·</span>
              <span className="shrink-0 font-medium text-danger">Εξαντλήθηκε</span>
            </>
          )}
          {isLow && (
            <>
              <span className="text-line-2">·</span>
              <span className="shrink-0 font-medium text-warn">Έλλειψη</span>
            </>
          )}
        </div>
      </button>

      {/* Stepper */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          onClick={() => adjustQuantity(item.id, -1)}
          disabled={item.quantity <= 0}
          className="grid h-11 w-11 place-items-center rounded-md bg-surface-2 text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg disabled:pointer-events-none disabled:opacity-25"
          title="Μείωση κατά 1"
          aria-label={`Μείωση ${item.name} κατά 1`}
        >
          <Minus className="h-4 w-4" strokeWidth={2} />
        </button>

        <button
          onClick={() => onOpenNumpad(item)}
          className="flex h-11 min-w-[72px] flex-col items-center justify-center rounded-md border border-line bg-surface-2 px-2 transition-colors hover:border-line-2 hover:bg-surface-3"
          title="Ορισμός ακριβούς ποσότητας"
        >
          <span
            className={`num text-[14px] font-semibold leading-none ${
              isOut ? 'text-danger' : isLow ? 'text-warn' : 'text-fg'
            }`}
          >
            {item.quantity}
          </span>
          <span className="mt-1 text-[9px] uppercase leading-none tracking-wide text-fg-3">
            {item.unit}
          </span>
        </button>

        <button
          onClick={() => adjustQuantity(item.id, 1)}
          className="grid h-11 w-11 place-items-center rounded-md bg-surface-3 text-fg transition-colors hover:bg-fg hover:text-canvas active:bg-fg/90"
          title="Αύξηση κατά 1"
          aria-label={`Αύξηση ${item.name} κατά 1`}
        >
          <Plus className="h-4 w-4" strokeWidth={2.25} />
        </button>
      </div>
    </div>
  );
};
