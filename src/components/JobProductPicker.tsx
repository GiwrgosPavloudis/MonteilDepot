import React, { useEffect, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import clsx from 'clsx';

import { matchesSearch } from '../lib/search';

export interface PickerProduct {
  id: string;
  name: string;
  /** «Μπουκάλι 750 ml» ή «Διαλέγεις μέγεθος». */
  sizeLabel: string;
  count: number;
  /** Έφτασε το όριο τεμαχίων: φαίνεται, αλλά δεν προστίθεται. */
  disabled?: boolean;
}

const LIST_ID = 'job-product-list';
const optionId = (index: number) => `job-product-option-${index}`;
const MAX_HEIGHT_PX = 320;
const MAX_SCREEN_SHARE = 0.5;
// Τουλάχιστον τρεις γραμμές, ακόμη κι αν το πληκτρολόγιο αφήνει λιγότερο χώρο.
const MIN_HEIGHT_PX = 132;

/**
 * Αναζήτηση προϊόντος ως combobox: με το άνοιγμα δείχνει όλα τα αναλώσιμα κατά ομάδες, καθώς γράφεις
 * φιλτράρει, και το πάτημα διαλέγει ένα. Το πλαίσιο έχει δικό του scroll και ύψος που χωρά πάνω από
 * το πληκτρολόγιο του κινητού (`visualViewport`).
 */
export const JobProductPicker: React.FC<{
  sections: Array<{ title: string; products: PickerProduct[] }>;
  onPick: (productId: string) => void;
  onNewItem?: () => void;
}> = ({ sections, onPick, onNewItem }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [maxHeight, setMaxHeight] = useState(MAX_HEIGHT_PX);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const visible = sections
    .map((section) => ({ ...section, products: section.products.filter((product) => matchesSearch(product, query)) }))
    .filter((section) => section.products.length > 0);
  const options = visible.flatMap((section) => section.products);
  const activeIndex = active < options.length ? active : -1;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const reset = () => {
    setQuery('');
    close();
    inputRef.current?.blur();
  };

  const pick = (product: PickerProduct) => {
    if (product.disabled) return;
    reset();
    onPick(product.id);
  };

  // Όσο είναι ανοιχτό: κλείνει με πάτημα έξω, και το ύψος ακολουθεί το πληκτρολόγιο και την κύλιση.
  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const fit = () => {
      const input = inputRef.current;
      if (!input) return;
      const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const available = bottom - input.getBoundingClientRect().bottom - 12;
      setMaxHeight(Math.max(MIN_HEIGHT_PX, Math.min(MAX_HEIGHT_PX, window.innerHeight * MAX_SCREEN_SHARE, available)));
    };
    // Μόνο σε κινητό: το πληκτρολόγιο ανοίγει και κρύβει το πεδίο· στον υπολογιστή η σελίδα δεν πηδά.
    const reveal = () => {
      if (window.matchMedia('(pointer: coarse)').matches) rootRef.current?.scrollIntoView({ block: 'start' });
      fit();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      setActive(-1);
    };
    const frame = requestAnimationFrame(reveal);
    document.addEventListener('pointerdown', onPointerDown);
    viewport?.addEventListener('resize', reveal);
    window.addEventListener('scroll', fit, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      viewport?.removeEventListener('resize', reveal);
      window.removeEventListener('scroll', fit);
    };
  }, [open]);

  // Με τα βελάκια η επιλεγμένη γραμμή μένει ορατή, χωρίς να κυλά η σελίδα (όχι scrollIntoView).
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || activeIndex < 0) return;
    const option = document.getElementById(optionId(activeIndex));
    if (!option) return;
    const top = option.offsetTop;
    const end = top + option.offsetHeight;
    if (top < panel.scrollTop) panel.scrollTop = top;
    else if (end > panel.scrollTop + panel.clientHeight) panel.scrollTop = end - panel.clientHeight;
  }, [activeIndex]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const count = options.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (count === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(activeIndex < 0 ? (step === 1 ? 0 : count - 1) : (activeIndex + step + count) % count);
    } else if (event.key === 'Enter') {
      if (!open || activeIndex < 0) return;
      event.preventDefault();
      pick(options[activeIndex]);
    } else if (event.key === 'Escape') {
      if (open) event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      close();
    }
  };

  return (
    <div ref={rootRef} className="relative scroll-mt-[calc(var(--app-header-h,0px)+0.5rem)]">
      <Search className="pointer-events-none absolute left-2.5 top-3.5 h-4 w-4 text-fg-3" strokeWidth={1.75} />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Αναζήτηση προϊόντος"
        aria-expanded={open}
        aria-controls={LIST_ID}
        aria-autocomplete="list"
        aria-activedescendant={open && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        autoComplete="off"
        placeholder="Αναζήτηση προϊόντος"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(e.target.value.trim() ? 0 : -1);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="input h-11 pl-8 pr-11"
      />
      {(open || query) && (
        <button
          type="button"
          onClick={reset}
          aria-label="Κλείσιμο αναζήτησης"
          className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-fg-3 transition-colors hover:text-fg"
        >
          <X className="h-4 w-4" />
        </button>
      )}

      {open && (
        <div
          ref={panelRef}
          data-product-panel
          style={{ maxHeight }}
          // Το πάτημα μέσα στο πλαίσιο δεν παίρνει το focus από το πεδίο.
          onMouseDown={(e) => e.preventDefault()}
          className="panel absolute inset-x-0 top-full z-[45] mt-1 overflow-y-auto overscroll-contain shadow-lg shadow-black/40"
        >
          {options.length === 0 ? (
            <div data-checkin-empty id={LIST_ID} className="space-y-3 px-4 py-6 text-center">
              <p className="text-[12px] leading-5 text-fg-3">Δεν βρέθηκε. Ζήτησε από τον Διαχειριστή να το προσθέσει στο Απόθεμα.</p>
              {onNewItem && (
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    onNewItem();
                  }}
                  className="btn btn-outline h-11 px-4"
                >
                  <Plus className="h-4 w-4" strokeWidth={2} />
                  Νέο είδος
                </button>
              )}
            </div>
          ) : (
            <div id={LIST_ID} role="listbox" aria-label="Προϊόντα">
              {visible.map((section) => (
                <div key={section.title} role="group" aria-label={section.title}>
                  <div role="presentation" className="px-3 pb-1 pt-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                    {section.title}
                  </div>
                  {section.products.map((product) => {
                    const current = options.indexOf(product);
                    return (
                      <div
                        key={product.id}
                        id={optionId(current)}
                        role="option"
                        aria-selected={current === activeIndex}
                        aria-disabled={product.disabled || undefined}
                        data-option={product.name}
                        onClick={() => pick(product)}
                        onPointerMove={() => setActive(current)}
                        className={clsx(
                          'flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5',
                          current === activeIndex && 'bg-surface-3',
                          product.disabled && 'cursor-default opacity-50'
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-fg">{product.name}</span>
                          <span className="block truncate text-[11.5px] text-fg-3">{product.sizeLabel}</span>
                        </span>
                        {product.count > 0 && (
                          <span data-option-count className="num shrink-0 text-[13px] font-semibold text-accent-2">×{product.count}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
