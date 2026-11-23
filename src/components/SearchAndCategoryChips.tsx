import React, { useEffect, useRef } from 'react';
import { Search, X, RotateCw, Star } from 'lucide-react';
import clsx from 'clsx';
import { useStock } from '../context/StockContext';
import { FAVORITES_CATEGORY } from '../lib/search';
import { HorizontalScroller } from './HorizontalScroller';
import type { ItemCategory } from '../types';

interface SearchAndCategoryChipsProps {
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export const SearchAndCategoryChips: React.FC<SearchAndCategoryChipsProps> = ({
  onRefresh,
  isRefreshing = false,
}) => {
  const { filters, setFilters, categories, favorites, items } = useStock();
  // Μόνο υπαρκτά είδη (ένα αστέρι μπορεί να έχει μείνει σε είδος που διαγράφηκε).
  const favoriteCount = items.filter((item) => favorites.has(item.id)).length;
  const favoritesActive = filters.category === FAVORITES_CATEGORY;
  // Χωρίς είδη μένει μόνο η αναζήτηση (τίποτα να φιλτράρει).
  const isEmpty = items.length === 0;

  // Συντόμευση «/»: εστίαση στην αναζήτηση (όταν δεν γράφεις ήδη κάπου).
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const chipClass = (active: boolean) =>
    clsx(
      'flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-3.5 text-[12px] font-medium transition-colors duration-[280ms] ease-out',
      active
        ? 'border-line-2 bg-surface-3 text-fg'
        : 'border-line-2 bg-transparent text-fg-2 hover:bg-surface-3 hover:text-fg'
    );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <label htmlFor="stock-search" className="sr-only">
            Αναζήτηση είδους
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3"
            strokeWidth={1.4}
            aria-hidden="true"
          />
          <input
            ref={searchRef}
            id="stock-search"
            type="text"
            placeholder="Αναζήτηση είδους"
            value={filters.search}
            onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
            className="input h-12 pl-10 pr-12"
          />
          {filters.search ? (
            <button
              onClick={() => setFilters((prev) => ({ ...prev, search: '' }))}
              className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-[2px] text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
              aria-label="Καθαρισμός αναζήτησης"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 hidden h-6 min-w-6 -translate-y-1/2 place-items-center rounded-[2px] border border-line-2 px-1.5 font-sans text-[11px] font-semibold text-fg-3 sm:grid"
            >
              /
            </kbd>
          )}
        </div>

        {/* Segmented «Συχνά / Όλα» (desktop): ίδια λογική με το φίλτρο κατηγορίας «Συχνά». */}
        {!isEmpty && (
        <div
          role="group"
          aria-label="Συχνά ή όλα τα είδη"
          className="hidden h-12 shrink-0 items-center gap-1 rounded-[2px] border border-line-2 bg-transparent p-1 sm:flex"
        >
          {[
            { id: 'fav', label: 'Συχνά', active: favoritesActive, category: FAVORITES_CATEGORY as ItemCategory },
            { id: 'all', label: 'Όλα', active: filters.category === 'all', category: 'all' as ItemCategory },
          ].map(({ id, label, active, category }) => (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilters((prev) => ({ ...prev, category }))}
              className={clsx(
                'h-full rounded-[2px] px-4 text-[12.5px] font-medium transition-colors duration-[280ms] ease-out',
                active ? 'bg-surface-3 text-fg' : 'text-fg-2 hover:text-fg'
              )}
            >
              {label}
            </button>
          ))}
        </div>

        )}

        {onRefresh && !isEmpty && (
          <button
            onClick={onRefresh}
            className="grid h-12 w-12 shrink-0 place-items-center rounded-[2px] border border-line-2 bg-surface text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
            title="Επαναφορά σειράς"
            aria-label="Επαναφορά σειράς"
          >
            <RotateCw
              className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-fg' : ''}`}
              strokeWidth={1.4}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      {/* Ορατή μπάρα κύλισης από κάτω όταν οι κατηγορίες δεν χωράνε (HorizontalScroller). */}
      {!isEmpty && (
      <HorizontalScroller
        className="-mx-1 flex gap-2 px-1"
        activeKey={filters.category}
        contentKey={`${categories.length}-${favoriteCount}`}
        ariaLabel="Κατηγορίες"
      >
        {/* «Συχνά» πρώτο στο κινητό: τα είδη με αστέρι του συγκεκριμένου χρήστη. Στο desktop υπάρχει η κάρτα και το segmented. */}
        <button
          onClick={() => setFilters((prev) => ({ ...prev, category: FAVORITES_CATEGORY }))}
          aria-pressed={favoritesActive}
          data-active={favoritesActive}
          className={clsx(chipClass(favoritesActive), 'sm:hidden')}
        >
          <Star className="h-3.5 w-3.5" strokeWidth={1.4} fill={favoriteCount > 0 ? 'currentColor' : 'none'} aria-hidden="true" />
          <span>Συχνά</span>
          <span className="num text-[11px] font-bold text-fg-3">{favoriteCount}</span>
        </button>

        {(
          [
            'all',
            ...categories,
            // Αν η ενεργή κατηγορία εξαφανίστηκε (π.χ. μετά από αντικατάσταση
            // αρχείου), κρατάμε το chip ώστε να μπορεί να ξε-επιλεγεί.
            ...(filters.category !== 'all' &&
            filters.category !== FAVORITES_CATEGORY &&
            !categories.includes(filters.category)
              ? [filters.category]
              : []),
          ] as string[]
        ).map((cat) => {
          const active = filters.category === cat;
          return (
            <button
              key={cat}
              data-active={active}
              aria-pressed={active}
              onClick={() =>
                setFilters((prev) => ({
                  ...prev,
                  category: cat === 'all' ? 'all' : (cat as ItemCategory),
                }))
              }
              className={clsx(chipClass(active), cat === 'all' && 'sm:hidden')}
            >
              {cat === 'all' ? 'Όλα' : cat}
            </button>
          );
        })}
      </HorizontalScroller>
      )}
    </div>
  );
};
