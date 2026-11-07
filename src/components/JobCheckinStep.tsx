import React, { useMemo, useState } from 'react';
import { Minus, Plus, Search } from 'lucide-react';
import clsx from 'clsx';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import {
  bottleToRemove,
  changeDraftCount,
  MAX_BOTTLES_PER_PRODUCT,
  packageLabel,
  parseCheckinDraft,
} from '../lib/consumption';
import type { CheckinDraft } from '../lib/consumption';
import { checkinKey, readStored, writeStored } from '../lib/jobDrafts';
import { matchesSearch } from '../lib/search';
import type { Job, JobConsumable, JobLocation, StockItem } from '../types';
import { JobStepHeader, StickyAction } from './JobParts';

interface ProductCard {
  id: string;
  name: string;
  packageSizeMl: number;
  /** Λείπει αν το προϊόν απενεργοποιήθηκε ενώ υπάρχουν μπουκάλια: τότε μόνο αφαιρείται. */
  item?: StockItem;
}

/**
 * Βήμα 1: τι παίρνει μαζί του ο εργάτης. Πριν την «Έναρξη» οι επιλογές είναι πρόχειρο στη συσκευή
 * (ανά χρήστη και έργο, χωρίς εγγραφή στη βάση). Σε εργασία που έχει ξεκινήσει, όταν γυρίσει πίσω
 * για διόρθωση, κάθε πάτημα αλλάζει κατευθείαν τα μπουκάλια της.
 */
export const JobCheckinStep: React.FC<{
  project: JobLocation;
  job: Job | undefined;
  bottles: JobConsumable[];
  onContinue: () => void;
}> = ({ project, job, bottles, onContinue }) => {
  const { currentUser } = useAuth();
  const { items } = useStock();
  const { startJob, addBottle, removeBottle } = useJobs();
  const draftKey = checkinKey(currentUser?.id ?? '', project.id);
  const [draft, setDraftState] = useState<CheckinDraft>(() => parseCheckinDraft(readStored(draftKey)));
  const [search, setSearch] = useState('');
  const started = job?.status === 'in_progress';

  const setDraft = (next: CheckinDraft) => {
    setDraftState(next);
    writeStored(draftKey, Object.keys(next).length ? JSON.stringify(next) : '');
  };

  // Ενεργά προϊόντα + όσα έχουν ήδη μπουκάλια (ακόμη κι αν απενεργοποιήθηκαν στο μεταξύ).
  const cards = useMemo(() => {
    const byId = new Map<string, ProductCard>();
    items
      .filter((item) => item.kind === 'consumable' && item.usageActive && item.packageSizeMl)
      .forEach((item) => byId.set(item.id, { id: item.id, name: item.name, packageSizeMl: item.packageSizeMl ?? 0, item }));
    bottles.forEach((bottle) => {
      if (!byId.has(bottle.productId)) {
        byId.set(bottle.productId, { id: bottle.productId, name: bottle.productName, packageSizeMl: bottle.packageSizeSnapshot });
      }
    });
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'el'));
  }, [items, bottles]);
  const visible = cards.filter((card) => matchesSearch(card, search));

  const countOf = (card: ProductCard) =>
    started ? bottles.filter((bottle) => bottle.productId === card.id).length : card.item ? (draft[card.id] ?? 0) : 0;
  const total = cards.reduce((sum, card) => sum + countOf(card), 0);

  const add = (card: ProductCard) => {
    if (!card.item) return;
    if (started && job) addBottle(job, card.item);
    else setDraft(changeDraftCount(draft, card.id, 1));
  };

  const remove = (card: ProductCard) => {
    if (!started) {
      setDraft(changeDraftCount(draft, card.id, -1));
      return;
    }
    const bottle = bottleToRemove(bottles.filter((b) => b.productId === card.id));
    if (bottle) removeBottle(bottle);
  };

  const proceed = () => {
    if (started) {
      onContinue();
      return;
    }
    const picks = cards.flatMap((card) => (card.item ? [{ item: card.item, count: countOf(card) }] : []));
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

      {visible.length === 0 ? (
        <section className="panel px-4 py-10 text-center text-[12px] text-fg-3">
          {cards.length === 0 ? 'Δεν υπάρχουν ενεργά προϊόντα. Ζήτησε από τον Διαχειριστή να τα προσθέσει.' : 'Δεν βρέθηκε προϊόν.'}
        </section>
      ) : (
        <div className="space-y-2">
          {visible.map((card) => {
            const count = countOf(card);
            return (
              <div
                key={card.id}
                data-product={card.name}
                className={clsx('panel flex items-center gap-3 px-3 py-2.5 transition-colors', count > 0 && 'border-accent!')}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-fg">{card.name}</div>
                  <div className="mt-0.5 text-[11.5px] text-fg-3">{packageLabel(card.packageSizeMl)}</div>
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

      <p className="text-[11.5px] leading-5 text-fg-3">
        Δηλώνεις μόνο τι παίρνεις. Οι ποσότητες συσκευασίας είναι ήδη στο σύστημα.
      </p>

      <StickyAction disabled={total === 0} onClick={proceed}>
        {started ? 'Συνέχεια' : 'Έναρξη εργασίας'} · <span className="num">{total}</span> τεμ.
      </StickyAction>
    </>
  );
};
