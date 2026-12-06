import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import {
  bottleToRemove,
  changeDraftCount,
  draftFromAssigned,
  formatAssignedProduct,
  groupCheckinProducts,
  isPieceBottle,
  MAX_BOTTLES_PER_PRODUCT,
  packageLabel,
  parseCheckinDraft,
  parseLastSizes,
} from '../lib/consumption';
import type { CheckinDraft } from '../lib/consumption';
import { checkinKey, LAST_SIZES_KEY, readStored, writeStored } from '../lib/jobDrafts';
import { parseMeasureMode } from '../lib/measure';
import type { Job, JobConsumable, JobLocation, StockItem } from '../types';
import { JobStepHeader, StickyAction } from './JobParts';
import { JobProductPicker } from './JobProductPicker';
import type { PickerProduct } from './JobProductPicker';
import { JobSizeSheet } from './JobSizeSheet';

interface ProductCard {
  id: string;
  name: string;
  /** Η συσκευασία του είδους· χωρίς αυτή, το μέγεθος το διαλέγει ο εργάτης. */
  packageSizeMl?: number;
  usageActive?: boolean;
  /** Τεμάχιο: χωρίς μέγεθος, με ένα πάτημα. */
  piece: boolean;
  /** Λείπει αν το είδος διαγράφηκε ενώ υπάρχουν μπουκάλια: τότε μόνο αφαιρείται. */
  item?: StockItem;
}

/**
 * Βήμα 1: τι παίρνει μαζί του ο εργάτης. Τα προϊόντα διαλέγονται από την αναζήτηση (`JobProductPicker`)
 * και από κάτω μένουν μόνο τα επιλεγμένα, με −/+. Πριν την «Έναρξη» οι επιλογές είναι πρόχειρο στη
 * συσκευή (ανά χρήστη και έργο, χωρίς εγγραφή στη βάση). Σε εργασία που έχει ξεκινήσει, όταν γυρίσει
 * πίσω για διόρθωση, κάθε πάτημα αλλάζει κατευθείαν τα μπουκάλια της.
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
  const { startJob, addBottle, removeBottle, locationHistory, consumables } = useJobs();
  const draftKey = checkinKey(currentUser?.id ?? '', project.id);
  const [draft, setDraftState] = useState<CheckinDraft>(() => parseCheckinDraft(readStored(draftKey)));
  const [sizing, setSizing] = useState<ProductCard | null>(null);
  const started = job?.status === 'in_progress';

  // Ανάθεση με προϊόντα: το πρόχειρο προσυμπληρώνεται μία φορά (μόλις φορτώσει το απόθεμα), μόνο αν δεν
  // υπάρχει ήδη πρόχειρο της συσκευής. Ο εργάτης αλλάζει ελεύθερα· δεν γράφεται τίποτα μέχρι την πρώτη αλλαγή.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || started || !job?.assignedProducts || items.length === 0) return;
    prefilled.current = true;
    if (Object.keys(parseCheckinDraft(readStored(draftKey))).length > 0) return;
    const fromAssigned = draftFromAssigned(job.assignedProducts, items);
    if (Object.keys(fromAssigned).length > 0) setDraftState(fromAssigned);
  }, [job, items, started, draftKey]);

  const setDraft = (next: CheckinDraft) => {
    setDraftState(next);
    writeStored(draftKey, Object.keys(next).length ? JSON.stringify(next) : '');
  };

  // Όλα τα αναλώσιμα εκτός από τον εξοπλισμό + όσα έχουν ήδη μπουκάλια (ακόμη κι αν το είδος δεν υπάρχει πια).
  const cards = useMemo(() => {
    const byId = new Map<string, ProductCard>();
    items
      .filter((item) => item.kind === 'consumable' && parseMeasureMode(item.measureMode) !== 'equipment')
      .forEach((item) => {
        const piece = parseMeasureMode(item.measureMode) === 'piece';
        byId.set(item.id, { id: item.id, name: item.name, packageSizeMl: piece ? undefined : item.packageSizeMl || undefined, usageActive: item.usageActive, piece, item });
      });
    bottles.forEach((bottle) => {
      if (!byId.has(bottle.productId)) byId.set(bottle.productId, { id: bottle.productId, name: bottle.productName, piece: isPieceBottle(bottle) });
    });
    return Array.from(byId.values());
  }, [items, bottles]);

  const bottlesOf = (card: ProductCard) => bottles.filter((bottle) => bottle.productId === card.id);
  const countOf = (card: ProductCard) => (started ? bottlesOf(card).length : card.item ? (draft[card.id]?.count ?? 0) : 0);
  const total = cards.reduce((sum, card) => sum + countOf(card), 0);
  const selected = cards.filter((card) => countOf(card) > 0).sort((a, b) => a.name.localeCompare(b.name, 'el'));

  /** Το μέγεθος που ισχύει ήδη: του είδους, αλλιώς όσο έχει διαλεχτεί σε αυτή την εργασία. */
  const sizeOf = (card: ProductCard) =>
    card.packageSizeMl ?? (started ? bottlesOf(card).at(-1)?.packageSizeSnapshot : draft[card.id]?.size);
  const atLimit = (card: ProductCard) => !started && countOf(card) >= MAX_BOTTLES_PER_PRODUCT;

  // Το ιστορικό του έργου κρατά μόνο υγρά: τα τεμάχια φαίνονται από τις εργασίες του ίδιου χρήστη.
  const usedInProject = new Set(
    cards
      .filter((card) => locationHistory(project.id, card.id).length > 0 || (card.piece && consumables.some((b) => b.locationId === project.id && b.productId === card.id)))
      .map((card) => card.id)
  );
  const sizeText = (card: ProductCard, size: number | undefined) => (card.piece ? 'τεμ.' : size ? packageLabel(size) : null);
  const groups = groupCheckinProducts(cards.filter((card) => card.item), usedInProject);
  const toPicker = (card: ProductCard): PickerProduct => {
    const size = sizeOf(card);
    return {
      id: card.id,
      name: card.name,
      sizeLabel: sizeText(card, size) ?? 'Διαλέγεις μέγεθος',
      count: countOf(card),
      disabled: atLimit(card),
    };
  };
  const sections = [
    { title: 'Χρησιμοποιήθηκαν στο έργο', products: groups.used.map(toPicker) },
    { title: 'Ενεργά', products: groups.active.map(toPicker) },
    { title: 'Υπόλοιπα', products: groups.others.map(toPicker) },
  ];

  const addOne = (card: ProductCard, size?: number) => {
    if (!card.item) return;
    if (started && job) addBottle(job, card.item, size ?? sizeOf(card) ?? 0);
    else setDraft(changeDraftCount(draft, card.id, 1, size));
  };

  const add = (card: ProductCard) => {
    if (card.piece || sizeOf(card)) addOne(card);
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
        title="Τι παίρνετε μαζί σας;"
        subtitle={[project.name, project.address].filter(Boolean).join(' · ')}
      />

      {job?.assignedProducts && (
        <p data-checkin-assigned className="text-[12px] leading-5 text-fg-2">
          Ανατέθηκαν: {job.assignedProducts.map(formatAssignedProduct).join(' · ')}
        </p>
      )}

      <JobProductPicker
        sections={sections}
        onPick={(id) => {
          const card = cards.find((c) => c.id === id);
          if (card) add(card);
        }}
        onNewItem={isAdmin ? onNewItem : undefined}
      />

      {selected.length === 0 ? (
        <section data-checkin-none className="panel px-4 py-8 text-center text-[12px] text-fg-3">
          Πάτα στην αναζήτηση για να διαλέξεις προϊόντα
        </section>
      ) : (
        <div className="space-y-2">
          {selected.map((card) => {
            const size = sizeText(card, sizeOf(card));
            return (
              <div key={card.id} data-product={card.name} className="panel flex items-center gap-3 border-accent! px-3 py-2.5 transition-colors">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-fg">{card.name}</div>
                  {size && <div className="mt-0.5 text-[11.5px] text-fg-3">{size}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" onClick={() => remove(card)} aria-label={`Ένα λιγότερο: ${card.name}`} className="btn btn-outline h-11 w-11 p-0">
                    <Minus className="h-4 w-4" strokeWidth={1.4} />
                  </button>
                  <span className="num w-7 text-center text-[14px] font-semibold text-fg">{countOf(card)}</span>
                  <button
                    type="button"
                    onClick={() => add(card)}
                    disabled={!card.item || atLimit(card)}
                    aria-label={`Ένα περισσότερο: ${card.name}`}
                    className="btn btn-outline h-11 w-11 p-0"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.4} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11.5px] leading-5 text-fg-3">
        Διαλέξτε τι παίρνετε μαζί σας. Αν ένα προϊόν δεν έχει μέγεθος, θα σας ρωτήσουμε μία φορά.
      </p>

      <StickyAction disabled={total === 0} onClick={proceed} projectName={project.name} materials={selected.length}>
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
