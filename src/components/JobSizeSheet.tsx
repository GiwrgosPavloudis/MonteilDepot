import React, { useState } from 'react';
import { X } from 'lucide-react';
import clsx from 'clsx';

import {
  formatAmount,
  PACKAGE_SIZE_CHIPS,
  PACKAGE_SIZE_MAX,
  PACKAGE_SIZE_MIN,
  parsePackageSize,
} from '../lib/consumption';

const isChip = (size: number | undefined) => PACKAGE_SIZE_CHIPS.some((chip) => chip === size);

/** Μέγεθος για είδος χωρίς συσκευασία: γράφεται μόνο στο μπουκάλι, ποτέ στο είδος. */
export const JobSizeSheet: React.FC<{
  productName: string;
  initialSize?: number;
  onConfirm: (size: number) => void;
  onClose: () => void;
}> = ({ productName, initialSize, onConfirm, onClose }) => {
  const [chip, setChip] = useState<number | 'other' | null>(
    initialSize === undefined ? null : isChip(initialSize) ? initialSize : 'other'
  );
  const [custom, setCustom] = useState(initialSize !== undefined && !isChip(initialSize) ? String(initialSize) : '');

  const size = chip === 'other' ? parsePackageSize(custom) : chip;
  const chipClass = (active: boolean) =>
    clsx(
      'h-11 min-w-0 rounded-[10px] border text-[12.5px] font-medium transition-colors',
      active ? 'border-accent bg-accent text-white' : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg'
    );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-label="Μέγεθος συσκευασίας"
        className="w-full max-w-lg overflow-hidden rounded-t-xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] animate-sheet sm:rounded-[14px]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-fg">Μέγεθος συσκευασίας</h2>
            <p className="mt-0.5 truncate text-[11.5px] text-fg-3">{productName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Κλείσιμο"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="space-y-3 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (size) onConfirm(size);
          }}
        >
          <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label="Μέγεθος">
            {PACKAGE_SIZE_CHIPS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={chip === value}
                onClick={() => setChip(value)}
                className={chipClass(chip === value)}
              >
                {formatAmount(value)}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={chip === 'other'} onClick={() => setChip('other')} className={chipClass(chip === 'other')}>
              Άλλο
            </button>
          </div>

          {chip === 'other' && (
            <div>
              <label className="label" htmlFor="job-size-custom">
                Μέγεθος σε ml ({PACKAGE_SIZE_MIN}–{PACKAGE_SIZE_MAX})
              </label>
              <input
                id="job-size-custom"
                type="text"
                inputMode="numeric"
                autoFocus
                autoComplete="off"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                className="input num h-11"
              />
            </div>
          )}

          <button type="submit" disabled={!size} className="btn btn-primary h-12 w-full">
            Προσθήκη{size ? ` · ${formatAmount(size)}` : ''}
          </button>
        </form>
      </div>
    </div>
  );
};
