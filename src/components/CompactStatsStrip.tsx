import React from 'react';
import { useStock } from '../context/StockContext';
import { REPORT_LABEL } from '../lib/stockStatus';
import { FAVORITES_CATEGORY } from '../lib/search';
import type { ItemCategory } from '../types';

interface CompactStatsStripProps {
  totalCount: number;
  lowCount: number; // μόνο «Λίγο έμεινε» — κάθε είδος μετράει σε ένα μόνο φίλτρο
  outCount: number; // μόνο «Τελείωσε»
  favoriteCount: number;
}

/**
 * Φίλτρα κατάστασης. Από `md`: τέσσερις κάρτες (Όλα / Λίγο έμεινε / Τελείωσε / Συχνά)· στο κινητό:
 * segmented control με τα τρία φίλτρα κατάστασης. Η λογική είναι ίδια και στα δύο: `filters.status`, και
 * για τα «Συχνά» η ειδική κατηγορία `FAVORITES_CATEGORY`.
 */
export const CompactStatsStrip: React.FC<CompactStatsStripProps> = ({
  totalCount,
  lowCount,
  outCount,
  favoriteCount,
}) => {
  const { filters, setFilters } = useStock();
  const favoritesActive = filters.category === FAVORITES_CATEGORY;

  const segments = [
    { id: 'all' as const, label: 'Όλα', cardLabel: 'Όλα τα είδη', count: totalCount, color: 'var(--color-fg)', dot: null as null | 'out' | 'low' },
    { id: 'low' as const, label: REPORT_LABEL.low, cardLabel: REPORT_LABEL.low, count: lowCount, color: 'var(--color-warn)', dot: 'low' as null | 'out' | 'low' },
    { id: 'out' as const, label: REPORT_LABEL.out, cardLabel: REPORT_LABEL.out, count: outCount, color: 'var(--color-fg)', dot: 'out' as null | 'out' | 'low' },
  ];

  const cardClass = (active: boolean) =>
    `flex flex-col items-start gap-2 rounded-[2px] border p-4 text-left transition-colors duration-[280ms] ease-out ${
      active ? 'border-line-2 bg-surface-3' : 'border-line bg-surface hover:bg-surface-2'
    }`;

  return (
    <>
      {/* Desktop: κάρτες-φίλτρα */}
      <div className="hidden gap-3 md:grid md:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
        {segments.map(({ id, cardLabel, count, color }) => {
          const active = filters.status === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilters((prev) => ({ ...prev, status: id }))}
              className={cardClass(active)}
            >
              <span className="th">{cardLabel}</span>
              <span className="num-serif text-[40px] leading-none" style={{ color: count > 0 ? color : 'var(--color-fg-3)' }}>
                {count}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={favoritesActive}
          onClick={() =>
            setFilters((prev) => ({
              ...prev,
              category: prev.category === FAVORITES_CATEGORY ? 'all' : (FAVORITES_CATEGORY as ItemCategory),
            }))
          }
          className={cardClass(favoritesActive)}
        >
          <span className="th">Συχνά</span>
          <span className={`num-serif text-[40px] leading-none ${favoriteCount > 0 ? 'text-fg' : 'text-fg-3'}`}>{favoriteCount}</span>
        </button>
      </div>

      {/* Κινητό: segmented control */}
      <div className="grid grid-cols-3 gap-0 rounded-[2px] border border-line-2 bg-transparent p-0 md:hidden">
        {segments.map(({ id, label, count, dot }) => {
          const active = filters.status === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilters((prev) => ({ ...prev, status: id }))}
              className={`flex h-11 items-center justify-center gap-2 rounded-[2px] text-[12.5px] font-medium transition-colors duration-[280ms] ease-out ${
                active ? 'bg-surface-3 text-fg' : 'text-fg-2 hover:bg-surface-2 hover:text-fg'
              }`}
            >
              {dot && (
                <span
                  className={`diamond ${dot === 'out' ? 'diamond-filled' : ''}`}
                  style={{ color: dot === 'out' ? 'var(--color-fg)' : 'var(--color-accent)' }}
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{label}</span>
              <span className="num text-[13px] font-bold text-fg-3">{count}</span>
            </button>
          );
        })}
      </div>
    </>
  );
};
