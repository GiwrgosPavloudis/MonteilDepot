import React from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { useStock } from '../context/StockContext';
import { isAssignable, isPiece, needsSize, newAssignedRow } from '../lib/assignedRows';
import type { AssignedRow } from '../lib/assignedRows';
import { MAX_ASSIGNED_PRODUCTS, MAX_BOTTLES_PER_PRODUCT, PACKAGE_SIZE_CHIPS, PACKAGE_SIZE_MAX, PACKAGE_SIZE_MIN } from '../lib/consumption';

/** Προαιρετικά προϊόντα της ανάθεσης: επιλογή από το απόθεμα, πλήθος και μέγεθος μπουκαλιού. Χωρίς τιμές. */
export const AssignedProductsEditor: React.FC<{ rows: AssignedRow[]; onChange: (rows: AssignedRow[]) => void }> = ({ rows, onChange }) => {
  const { items } = useStock();
  const choices = items.filter(isAssignable).sort((a, b) => a.name.localeCompare(b.name, 'el'));
  const patch = (key: number, next: Partial<AssignedRow>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...next } : row)));
  const nextKey = rows.reduce((max, row) => Math.max(max, row.key), 0) + 1;

  return (
    <div data-assigned-products className="space-y-2">
      <p className="label">Προϊόντα (προαιρετικά)</p>
      {rows.map((row) => {
        const item = items.find((i) => i.id === row.productId);
        return (
          <div key={row.key} data-assigned-row className="space-y-2 rounded-xl border border-line p-2">
            <div className="flex items-center gap-2">
              <select
                aria-label="Προϊόν"
                value={row.productId}
                onChange={(e) => patch(row.key, { productId: e.target.value })}
                className="input h-11 min-w-0 flex-1"
              >
                <option value="">Επιλογή προϊόντος…</option>
                {choices.map((choice) => (
                  <option key={choice.id} value={choice.id} disabled={choice.id !== row.productId && rows.some((r) => r.productId === choice.id)}>
                    {choice.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
                aria-label="Αφαίρεση γραμμής"
                className="btn btn-ghost h-11 w-11 shrink-0 p-0 text-fg-3"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.4} />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                aria-label="Πλήθος"
                min={1}
                max={MAX_BOTTLES_PER_PRODUCT}
                value={row.count}
                onChange={(e) => patch(row.key, { count: Math.floor(Number(e.target.value)) })}
                className="input num h-11 w-20"
              />
              <span className="text-[12px] text-fg-3">×</span>
              {item && isPiece(item) && <span className="text-[12px] text-fg-2">τεμ.</span>}
              {item && !isPiece(item) && item.packageSizeMl ? (
                <span className="text-[12px] text-fg-2">Μπουκάλι {item.packageSizeMl} ml</span>
              ) : null}
              {needsSize(item) && (
                <>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="Μέγεθος μπουκαλιού σε ml"
                    list="assigned-size-chips"
                    min={PACKAGE_SIZE_MIN}
                    max={PACKAGE_SIZE_MAX}
                    placeholder="ml"
                    value={row.size}
                    onChange={(e) => patch(row.key, { size: e.target.value })}
                    className="input num h-11 w-28"
                  />
                  <span className="text-[12px] text-fg-3">ml</span>
                </>
              )}
            </div>
          </div>
        );
      })}
      <datalist id="assigned-size-chips">
        {PACKAGE_SIZE_CHIPS.map((size) => (
          <option key={size} value={size} />
        ))}
      </datalist>
      {rows.length < MAX_ASSIGNED_PRODUCTS && (
        <button type="button" onClick={() => onChange([...rows, newAssignedRow(nextKey)])} className="btn btn-outline h-11 px-3">
          <Plus className="h-3.5 w-3.5" strokeWidth={1.4} />
          <span>Προσθήκη προϊόντος</span>
        </button>
      )}
    </div>
  );
};
