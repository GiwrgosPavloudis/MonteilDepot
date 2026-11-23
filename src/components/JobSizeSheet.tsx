import React, { useState } from 'react';
import clsx from 'clsx';
import { ModalShell } from './ModalShell';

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
      'h-11 min-w-0 rounded-[2px] border text-[12.5px] font-medium transition-colors',
      active ? 'border-accent bg-surface-3 text-fg' : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg'
    );

  return (
    <ModalShell
      onClose={onClose}
      eyebrow="Συσκευασία"
      title="Μέγεθος συσκευασίας"
      meta={<p className="truncate">{productName}</p>}
      className="max-h-none pb-[env(safe-area-inset-bottom)]"
    >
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
    </ModalShell>
  );
};
