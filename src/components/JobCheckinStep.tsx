import React, { useMemo, useState } from 'react';
import { Minus, Plus, Search } from 'lucide-react';
import clsx from 'clsx';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import {
  bottleToRemove,
  changeDraftCount,
  groupCheckinProducts,
  MAX_BOTTLES_PER_PRODUCT,
  packageLabel,
  parseCheckinDraft,
  parseLastSizes,
} from '../lib/consumption';
import type { CheckinDraft } from '../lib/consumption';
import { checkinKey, LAST_SIZES_KEY, readStored, writeStored } from '../lib/jobDrafts';
import { matchesSearch, normalizeSearch } from '../lib/search';
import type { Job, JobConsumable, JobLocation, StockItem } from '../types';
import { JobStepHeader, StickyAction } from './JobParts';
import { JobSizeSheet } from './JobSizeSheet';

interface ProductCard {
  id: string;
  name: string;
  /** Η συσκευασία του είδους· χωρίς αυτή, το μέγεθος το διαλέγει ο εργάτης. */
  packageSizeMl?: number;
  usageActive?: boolean;
  /** Λείπει αν το είδος διαγράφηκε ενώ υπάρχουν μπουκάλια: τότε μόνο αφαιρείται. */
  item?: StockItem;
}

/**
 * Βήμα 1: τι παίρνει μαζί του ο εργάτης, από όλα τα αναλώσιμα. Πριν την «Έναρξη» οι επιλογές είναι
 * πρόχειρο στη συσκευή (ανά χρήστη και έργο, χωρίς εγγραφή στη βάση). Σε εργασία που έχει ξεκινήσει,
 * όταν γυρίσει πίσω για διόρθωση, κάθε πάτημα αλλάζει κατευθείαν τα μπουκάλια της.
 */
export const JobCheckinStep: React.FC<{
  project: JobLocation;
  job: Job | undefined;
  bottles: JobConsumable[];
  onContinue: () => void;
  onNewItem?: () => void;
}> = ({ project, job, bottles, onContinue, onNewItem }) => {
  const { currentUser, isAdmin } = useAuth();
  const { items } = useStock();
  const { startJob, addBottle, removeBottle, locationHistory } = useJobs();
  const draftKey = checkinKey(currentUser?.id ?? '', project.id);
  const [draft, setDraftState] = useState<CheckinDraft>(() => parseCheckinDraft(readStored(draftKey)));
  const [search, setSearch] = useState('');
  const [sizing, setSizing] = useState<ProductCard | null>(null);
  const started = job?.status === 'in_progress';

  const setDraft = (next: CheckinDraft) => {
    setDraftState(next);
    writeStored(draftKey, Object.keys(next).length ? JSON.stringify(next) : '');
  };

  // Όλα τα αναλώσιμα + όσα έχουν ήδη μπουκάλια (ακόμη κι αν το είδος δεν υπάρχει πια).
  const cards = useMemo(() => {
    const byId = new Map<string, ProductCard>();
    items
      .filter((item) => item.kind === 'consumable')
      .forEach((item) =>
        byId.set(item.id, { id: item.id, name: item.name, packageSizeMl: item.packageSizeMl || undefined, usageActive: item.usageActive, item })
      );
    bottles.forEach((bottle) => {
      if (!byId.has(bottle.productId)) byId.set(bottle.productId, { id: bottle.productId, name: bottle.productName });
    });
    return Array.from(byId.values());
  }, [items, bottles]);

  const bottlesOf = (card: ProductCard) => bottles.filter((bottle) => bottle.productId === card.id);
  const countOf = (card: ProductCard) => (started ? bottlesOf(card).length : card.item ? (draft[card.id]?.count ?? 0) : 0);
  const total = cards.reduce((sum, card) => sum + countOf(card), 0);

  const usedInProject = new Set(cards.filter((card) => locationHistory(project.id, card.id).length > 0).map((card) => card.id));
  const { suggested, others } = groupCheckinProducts(cards, usedInProject);
  const searching = normalizeSearch(search) !== '';
  // Χωρίς αναζήτηση ό,τι έχει επιλεγεί μένει ορατό, αλλιώς θα χανόταν μόλις σβηστεί η αναζήτηση.
  const visible = searching
    ? [...suggested, ...others].filter((card) => matchesSearch(card, search))
    : [...suggested, ...others.filter((card) => countOf(card) > 0)];
  const hasMore = !searching && others.some((card) => countOf(card) === 0);

  /** Το μέγεθος που ισχύει ήδη: του είδους, αλλιώς όσο έχει διαλεχτεί σε αυτή την εργασία. */
  const sizeOf = (card: ProductCard) =>
    card.packageSizeMl ?? (started ? bottlesOf(card).at(-1)?.packageSizeSnapshot : draft[card.id]?.size);

  const addOne = (card: ProductCard, size?: number) => {
    if (!card.item) return;
    if (started && job) addBottle(job, card.item, size ?? sizeOf(card) ?? 0);
    else setDraft(changeDraftCount(draft, card.id, 1, size));
  };

  const add = (card: ProductCard) => {
    if (sizeOf(card)) addOne(card);
    else setSizing(card);
  };

  const remove = (card: ProductCard) => {
    if (!started) {
      setDraft(changeDraftCount(draft, card.id, -1));
      return;
    }
    const bottle = bottleToRemove(bottlesOf(card));
    if (bottle) removeBottle(bottle);
  };

  const proceed = () => {
    if (started) {
      onContinue();
      return;
    }
    const picks = cards.flatMap((card) => (card.item ? [{ item: card.item, count: countOf(card), size: draft[card.id]?.size }] : []));
    startJob(project, job, picks);
    setDraft({});
  };

  return (
    <>
      <JobStepHeader
        indicator="Βήμα 1 από 2 · Check-in"
        title="Τι παίρνεις μαζί σου;"
        subtitle={[project.name, project.address].filter(Boolean).join(' · ')}
      />

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3" strokeWidth={1.75} />
        <input
          type="text"
          placeholder="Αναζήτηση προϊόντος"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input h-11 pl-8"
        />
      </div>

      {visible.length === 0 && !hasMore && (
        <section data-checkin-empty className="panel space-y-3 px-4 py-8 text-center">
          <p className="text-[12px] leading-5 text-fg-3">Δεν βρέθηκε. Ζήτησε από τον Διαχειριστή να το προσθέσει στο Απόθεμα.</p>
          {isAdmin && onNewItem && (
            <button type="button" onClick={onNewItem} className="btn btn-outline h-11 px-4">
              <Plus className="h-4 w-4" strokeWidth={2} />
              Νέο είδος
            </button>
          )}
        </section>
      )}

      {visible.length > 0 && (
        <div className="space-y-2">
          {visible.map((card) => {
            const count = countOf(card);
            const size = sizeOf(card);
            return (
              <div
                key={card.id}
                data-product={card.name}
                className={clsx('panel flex items-center gap-3 px-3 py-2.5 transition-colors', count > 0 && 'border-accent!')}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-fg">{card.name}</div>
                  <div className="mt-0.5 text-[11.5px] text-fg-3">{size ? packageLabel(size) : 'Διαλέγεις μέγεθος στην προσθήκη'}</div>
                </div>
                {count === 0 ? (
                  <button type="button" onClick={() => add(card)} disabled={!card.item} className="btn btn-outline h-11 shrink-0 px-3">
                    Προσθήκη
                  </button>
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => remove(card)} aria-label={`Ένα λιγότερο: ${card.name}`} className="btn btn-outline h-11 w-11 p-0">
                      <Minus className="h-4 w-4" strokeWidth={2} />
                    </button>
                    <span className="num w-7 text-center text-[14px] font-semibold text-fg">{count}</span>
                    <button
                      type="button"
                      onClick={() => add(card)}
                      disabled={!card.item || (!started && count >= MAX_BOTTLES_PER_PRODUCT)}
                      aria-label={`Ένα περισσότερο: ${card.name}`}
                      className="btn btn-outline h-11 w-11 p-0"
                    >
                      <Plus className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {hasMore && <p data-checkin-more className="text-center text-[12px] text-fg-2">Γράψε για να βρεις κι άλλα προϊόντα</p>}

      <p className="text-[11.5px] leading-5 text-fg-3">
        Διάλεξε τι παίρνεις μαζί σου. Αν ένα προϊόν δεν έχει μέγεθος, θα σε ρωτήσουμε μία φορά.
      </p>

      <StickyAction disabled={total === 0} onClick={proceed}>
        {started ? 'Συνέχεια' : 'Έναρξη εργασίας'} · <span className="num">{total}</span> τεμ.
      </StickyAction>

      {sizing && (
        <JobSizeSheet
          productName={sizing.name}
          initialSize={parseLastSizes(readStored(LAST_SIZES_KEY))[sizing.id]}
          onClose={() => setSizing(null)}
          onConfirm={(size) => {
            writeStored(LAST_SIZES_KEY, JSON.stringify({ ...parseLastSizes(readStored(LAST_SIZES_KEY)), [sizing.id]: size }));
            addOne(sizing, size);
            setSizing(null);
          }}
        />
      )}
    </>
  );
};
