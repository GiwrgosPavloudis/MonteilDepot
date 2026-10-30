import React from 'react';
import { Search, X, RotateCw } from 'lucide-react';
import { useStock } from '../context/StockContext';
import type { ItemCategory } from '../types';

interface SearchAndCategoryChipsProps {
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export const SearchAndCategoryChips: React.FC<SearchAndCategoryChipsProps> = ({
  onRefresh,
  isRefreshing = false,
}) => {
  const { filters, setFilters, categories } = useStock();

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3"
            strokeWidth={1.75}
          />
          <input
            type="text"
            placeholder="Αναζήτηση είδους ή τοποθεσίας"
            value={filters.search}
            onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
            className="input pl-8 pr-8"
          />
          {filters.search && (
            <button
              onClick={() => setFilters((prev) => ({ ...prev, search: '' }))}
              className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
              aria-label="Καθαρισμός αναζήτησης"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {onRefresh && (
          <button
            onClick={onRefresh}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-line text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
            title="Επαναφορά σειράς"
          >
            <RotateCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-fg' : ''}`}
              strokeWidth={1.75}
            />
          </button>
        )}
      </div>

      <div className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1">
        {(
          [
            'all',
            ...categories,
            // Αν η ενεργή κατηγορία εξαφανίστηκε (π.χ. μετά από αντικατάσταση
            // αρχείου), κρατάμε το chip ώστε να μπορεί να ξε-επιλεγεί.
            ...(filters.category !== 'all' && !categories.includes(filters.category)
              ? [filters.category]
              : []),
          ] as string[]
        ).map((cat) => {
          const active = filters.category === cat;
          return (
            <button
              key={cat}
              onClick={() =>
                setFilters((prev) => ({
                  ...prev,
                  category: cat === 'all' ? 'all' : (cat as ItemCategory),
                }))
              }
              className={`h-7 shrink-0 whitespace-nowrap rounded-md px-2.5 text-[11.5px] font-medium transition-colors ${
                active
                  ? 'bg-surface-3 text-fg'
                  : 'text-fg-3 hover:bg-surface-2 hover:text-fg-2'
              }`}
            >
              {cat === 'all' ? 'Όλα' : cat}
            </button>
          );
        })}
      </div>
    </div>
  );
};
