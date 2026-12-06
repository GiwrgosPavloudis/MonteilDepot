/**
 * Κατανάλωση αναλώσιμων ανά εργασία: καθαρή λογική, χωρίς React ή Firebase. Ελέγχεται στο
 * `tests/consumption.test.ts`. Το ίδιο όριο ανωμαλίας υπάρχει στον server
 * (`functions/src/jobs-logic.ts`), που γράφει την οριστική ένδειξη στην εργασία.
 */
import type { AssignedProduct } from '../types/index.ts';
import { parseMeasureMode } from './measure.ts';

export const JOB_CONFIG = {
  /** Αν η «Ολοκλήρωση» θέλει φωτογραφία (ίδια τιμή στο functions/src/jobs-logic.ts). */
  requireCheckoutPhoto: false,
  /** Προειδοποίηση όταν η κατανάλωση ξεπερνά τόσες φορές τον μέσο όρο της τοποθεσίας. */
  anomalyMultiplier: 1.5,
  /** Πόσες τελευταίες ολοκληρωμένες εργασίες μετρούν στον μέσο όρο. */
  anomalyHistorySize: 10,
  /** Με λιγότερες προηγούμενες εργασίες δεν υπάρχει προειδοποίηση. */
  anomalyMinJobs: 3,
};

/** Κουμπιά της οθόνης «Πόσο έμεινε;» (ίδιες τιμές στα firestore.rules). */
export const REMAINING_OPTIONS = [
  { value: 1, label: 'Γεμάτο' },
  { value: 0.75, label: '¾' },
  { value: 0.5, label: '½' },
  { value: 0.25, label: '¼' },
  { value: 0, label: 'Άδειο' },
] as const;

export const isValidFraction = (value: unknown): value is number =>
  REMAINING_OPTIONS.some((option) => option.value === value);

/** Κατανάλωση ενός μπουκαλιού σε ml. */
export const consumedAmount = (packageSize: number, remainingFraction: number): number =>
  packageSize * (1 - remainingFraction);

/** «750 ml» κάτω από το 1 L, αλλιώς «1 L», «1,5 L», «2,25 L». */
export const formatAmount = (ml: number): string => {
  if (ml < 1000) return `${Math.round(ml)} ml`;
  const liters = Math.round((ml / 1000) * 100) / 100;
  return `${String(liters).replace('.', ',')} L`;
};

export const packageLabel = (packageSizeMl: number): string => `Μπουκάλι ${formatAmount(packageSizeMl)}`;

interface BottleLike {
  id: string;
  productId: string;
  productName: string;
  packageSizeSnapshot: number;
  remainingFraction: number | null;
  measureMode?: 'piece';
}

export const isPieceBottle = (bottle: { measureMode?: string }): boolean => bottle.measureMode === 'piece';

/** Κατανάλωση ανάλογα με τον τύπο: ml στα μπουκάλια, 1 ή 0 στα τεμάχια. */
export const consumedFor = (bottle: { measureMode?: string; packageSizeSnapshot: number }, remainingFraction: number): number =>
  isPieceBottle(bottle) ? 1 - remainingFraction : consumedAmount(bottle.packageSizeSnapshot, remainingFraction);

export interface ProductSummary {
  productId: string;
  productName: string;
  measure: 'liquid' | 'piece';
  /** ml στα μπουκάλια, πόσα τελείωσαν στα τεμάχια. */
  consumed: number;
  bottles: number;
  /** Μπουκάλια που επιστρέφουν στην αποθήκη (έμεινε κάτι μέσα). */
  returning: number;
  /** Μπουκάλια που τελείωσαν εντελώς (μόνο όσα έχουν τιμή). */
  finished: number;
}

/** Σύνολο ανά προϊόν· όσα μπουκάλια δεν έχουν ακόμη τιμή δεν μετρούν στην κατανάλωση. */
export const summarizeBottles = (bottles: BottleLike[]): ProductSummary[] => {
  const byProduct = new Map<string, ProductSummary>();
  bottles.forEach((bottle) => {
    const measure = isPieceBottle(bottle) ? 'piece' : 'liquid';
    const key = `${bottle.productId}:${measure}`;
    const entry = byProduct.get(key) ?? {
      productId: bottle.productId,
      productName: bottle.productName,
      measure,
      consumed: 0,
      bottles: 0,
      returning: 0,
      finished: 0,
    };
    entry.bottles += 1;
    if (bottle.remainingFraction !== null) {
      entry.consumed += consumedFor(bottle, bottle.remainingFraction);
      if (bottle.remainingFraction > 0) entry.returning += 1;
      else entry.finished += 1;
    }
    byProduct.set(key, entry);
  });
  return Array.from(byProduct.values()).sort((a, b) => a.productName.localeCompare(b.productName, 'el'));
};

/** «τελείωσε», «τελείωσαν» ή «το 1 τελείωσε»: εξηγεί γιατί επιστρέφουν λιγότερα μπουκάλια. */
export const finishedLabel = ({ bottles, finished }: Pick<ProductSummary, 'bottles' | 'finished'>): string | null => {
  if (finished === 0) return null;
  if (finished === bottles) return bottles === 1 ? 'τελείωσε' : 'τελείωσαν';
  return finished === 1 ? 'το 1 τελείωσε' : `τα ${finished} τελείωσαν`;
};

/** «1 τεμ. τελείωσε · 2 τεμ. επέστρεψαν». Χωρίς απαντήσεις ακόμη: «3 τεμ.». */
export const pieceText = ({ bottles, finished, returning }: Pick<ProductSummary, 'bottles' | 'finished' | 'returning'>): string => {
  const parts = [
    finished > 0 ? `${finished} τεμ. ${finished === 1 ? 'τελείωσε' : 'τελείωσαν'}` : '',
    returning > 0 ? `${returning} τεμ. ${returning === 1 ? 'επέστρεψε' : 'επέστρεψαν'}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : `${bottles} τεμ.`;
};

/** Όσα αφορούν μόνο τα υγρά: η ανωμαλία δεν μετρά τεμάχια. */
export const liquidTotals = <T extends { measure?: string }>(totals: T[]): T[] => totals.filter((total) => total.measure !== 'piece');

/** Κατανάλωση μιας ομάδας για την αναφορά: «1,5 L · 2 τεμ. τελείωσαν». `rank` για ταξινόμηση. */
export const usageOf = (
  bottles: Array<BottleLike & { consumedAmount: number | null }>
): { text: string; rank: number } => {
  const liquids = bottles.filter((bottle) => !isPieceBottle(bottle));
  const pieces = bottles.filter(isPieceBottle);
  const ml = liquids.reduce((sum, bottle) => sum + (bottle.consumedAmount ?? consumedAmount(bottle.packageSizeSnapshot, bottle.remainingFraction ?? 1)), 0);
  const finished = pieces.filter((bottle) => bottle.remainingFraction === 0).length;
  const returning = pieces.filter((bottle) => bottle.remainingFraction !== null && bottle.remainingFraction > 0).length;
  const parts = [liquids.length > 0 ? formatAmount(ml) : '', pieces.length > 0 ? pieceText({ bottles: pieces.length, finished, returning }) : ''];
  return { text: parts.filter(Boolean).join(' · '), rank: ml + finished };
};

/** «Μπουκάλι 2/3» ή «Τεμάχιο 2/3» όταν υπάρχουν πολλά από το ίδιο προϊόν, αλλιώς τίποτα. */
export const bottleLabels = (bottles: BottleLike[]): Map<string, string | null> => {
  const totals = new Map<string, number>();
  bottles.forEach((b) => totals.set(b.productId, (totals.get(b.productId) ?? 0) + 1));
  const seen = new Map<string, number>();
  const labels = new Map<string, string | null>();
  bottles.forEach((bottle) => {
    const index = (seen.get(bottle.productId) ?? 0) + 1;
    seen.set(bottle.productId, index);
    const total = totals.get(bottle.productId) ?? 1;
    labels.set(bottle.id, total > 1 ? `${isPieceBottle(bottle) ? 'Τεμάχιο' : 'Μπουκάλι'} ${index}/${total}` : null);
  });
  return labels;
};

export const JOB_STATUS_LABEL: Record<string, string> = {
  assigned: 'Προς εκτέλεση',
  in_progress: 'Σε εξέλιξη',
  submitted: 'Ολοκληρώθηκε',
};

/**
 * «7 Νοεμβρίου 2026 · 10:30–12:15 · 1 ώρα 45 λεπτά». Σε εργασία που πέρασε τα μεσάνυχτα γράφει και
 * τις δύο ημερομηνίες. Χωρίς κάποια από τις δύο ώρες δείχνει όποια υπάρχει.
 */
export const formatJobPeriod = (checkinAt?: number, checkoutAt?: number, timeZone?: string): string => {
  const date = (ms: number) => new Date(ms).toLocaleDateString('el-GR', { day: 'numeric', month: 'long', year: 'numeric', timeZone });
  const time = (ms: number) => new Date(ms).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  if (checkinAt !== undefined && checkoutAt !== undefined) {
    const duration = formatDuration(checkinAt, checkoutAt, 'Κάτω από 1 λεπτό');
    return date(checkinAt) === date(checkoutAt)
      ? `${date(checkinAt)} · ${time(checkinAt)}–${time(checkoutAt)} · ${duration}`
      : `${date(checkinAt)} ${time(checkinAt)} – ${date(checkoutAt)} ${time(checkoutAt)} · ${duration}`;
  }
  if (checkinAt !== undefined) return `${date(checkinAt)} · Έναρξη ${time(checkinAt)}`;
  if (checkoutAt !== undefined) return `${date(checkoutAt)} · Υποβολή ${time(checkoutAt)}`;
  return '';
};

/** Κατά προϊόν, ώστε τα μπουκάλια του ίδιου προϊόντος να είναι μαζί και το «i/n» σταθερό. */
export const sortBottles = <T extends BottleLike & { createdAt: number }>(bottles: T[]): T[] =>
  [...bottles].sort(
    (a, b) => a.productName.localeCompare(b.productName, 'el') || a.createdAt - b.createdAt || a.id.localeCompare(b.id)
  );

/**
 * Κόστος σε €: ποσότητα × τιμή / επίσημο μέγεθος. Null αν λείπει τιμή ή επίσημο μέγεθος. Οι τιμές
 * είναι χωρίς ΦΠΑ. Ίδια λογική στο functions/src/jobs-logic.ts (το ελέγχει το test).
 */
export const bottleCost = (consumed: number | null, price: number | undefined, packageSizeMl: number | undefined): number | null =>
  consumed === null || !price || price <= 0 || !packageSizeMl || packageSizeMl <= 0 ? null : (consumed * price) / packageSizeMl;

/**
 * Κόστος προϊόντος. Τεμάχιο: ολόκληρη η τιμή για όσα τελείωσαν, 0 αν δεν τελείωσε κανένα, null αν
 * τελείωσε και δεν έχει τιμή. Ίδια λογική στο functions/src/jobs-logic.ts (το ελέγχει το test).
 */
export const productCost = (
  consumed: number,
  price: number | undefined,
  packageSizeMl: number | undefined,
  measure?: string
): number | null => {
  if (measure !== 'piece') return bottleCost(consumed, price, packageSizeMl);
  if (consumed === 0) return 0;
  return price && price > 0 ? consumed * price : null;
};

export interface ProductCost {
  productId: string;
  productName: string;
  consumed: number;
  price: number | null;
  packageSizeMl: number | null;
  cost: number | null;
  measure?: 'piece';
}

export interface CostSummary {
  products: ProductCost[];
  /** Το άθροισμα όσων υπολογίστηκαν· null αν δεν υπολογίστηκε κανένα. */
  costTotal: number | null;
  /** Προϊόντα χωρίς κόστος (λείπει τιμή ή επίσημο μέγεθος). */
  uncosted: number;
}

export const costOfProducts = (
  totals: Array<{ productId: string; productName: string; consumed: number; measure?: string }>,
  prices: Readonly<Record<string, number>>,
  sizes: Readonly<Record<string, number | undefined>>
): CostSummary => {
  const products = totals.map(({ productId, productName, consumed, measure }) => ({
    productId,
    productName,
    consumed,
    price: prices[productId] ?? null,
    packageSizeMl: measure === 'piece' ? null : (sizes[productId] ?? null),
    cost: productCost(consumed, prices[productId], sizes[productId], measure),
    ...(measure === 'piece' ? { measure: 'piece' as const } : {}),
  }));
  const known = products.filter((product) => product.cost !== null);
  return {
    products,
    costTotal: known.length > 0 ? known.reduce((sum, product) => sum + (product.cost ?? 0), 0) : null,
    uncosted: products.length - known.length,
  };
};

/** «1,20 €», «1.234,50 €», και «—» όταν δεν υπάρχει κόστος. Στρογγυλοποίηση μόνο εδώ. */
export const formatCost = (cost: number | null | undefined): string =>
  cost === null || cost === undefined
    ? '—'
    : `${cost.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** Από/Έως (yyyy-mm-dd, ώρα συσκευής) → όρια σε ms. Το «Έως» μετρά ολόκληρη την ημέρα. */
export const periodBounds = (from: string, to: string): { start: number; end: number } => {
  const day = (value: string) => {
    const [year, month, date] = value.split('-').map(Number);
    return new Date(year, month - 1, date);
  };
  const end = to ? day(to) : null;
  if (end) end.setDate(end.getDate() + 1);
  return { start: from ? day(from).getTime() : -Infinity, end: end ? end.getTime() : Infinity };
};

/** Πόσα μπουκάλια επιστρέφουν στην αποθήκη (έχουν κάτι μέσα). Τα τεμάχια μετρούν χωριστά. */
export const returningCount = (bottles: BottleLike[]): number =>
  bottles.filter((bottle) => !isPieceBottle(bottle) && bottle.remainingFraction !== null && bottle.remainingFraction > 0).length;

/** «2 μπουκάλια · 3 τεμ.»: κάθε είδος μετρά χωριστά και φαίνεται μόνο αν υπάρχει στην εργασία. */
export const returningText = (bottles: BottleLike[]): string => {
  const pieces = bottles.filter(isPieceBottle);
  const back = returningCount(bottles);
  const parts: string[] = [];
  if (pieces.length < bottles.length || bottles.length === 0) parts.push(`${back} ${back === 1 ? 'μπουκάλι' : 'μπουκάλια'}`);
  if (pieces.length > 0) parts.push(`${pieces.filter((piece) => piece.remainingFraction === 1).length} τεμ.`);
  return parts.join(' · ');
};

/** Διόρθωση: φεύγει πρώτα μπουκάλι χωρίς τιμή, αλλιώς το τελευταίο. */
export const bottleToRemove = <T extends BottleLike>(bottles: T[]): T | undefined =>
  [...bottles].reverse().find((bottle) => bottle.remainingFraction === null) ?? bottles[bottles.length - 1];

/** Έτοιμη για σύνοψη: όλα τα μπουκάλια έχουν τιμή, και φωτογραφία μόνο αν το ζητά η ρύθμιση. */
export const isCheckoutReady = (bottles: BottleLike[], hasPhoto: boolean, config = JOB_CONFIG): boolean =>
  bottles.length > 0 &&
  bottles.every((bottle) => bottle.remainingFraction !== null) &&
  (hasPhoto || !config.requireCheckoutPhoto);

/** Τι ζήτησε ο χρήστης πέρα από το βήμα της εργασίας: πίσω στο check-in ή μπροστά στη σύνοψη. */
export type JobStepOverride = 'checkin' | 'summary' | null;

/**
 * Το βήμα προκύπτει από την κατάσταση της εργασίας: χωρίς εργασία ή ανατεθειμένη → 1, σε εξέλιξη → 2.
 * Η σύνοψη (3) ανοίγει μόνο αν το check-out είναι έτοιμο· μετά από reload η εργασία ξαναγίνεται 2.
 */
export const jobStep = (status: string | undefined, override: JobStepOverride, checkoutReady: boolean): 1 | 2 | 3 => {
  if (status !== 'in_progress' || override === 'checkin') return 1;
  return override === 'summary' && checkoutReady ? 3 : 2;
};

/** «45 λεπτά», «1 ώρα», «2 ώρες 15 λεπτά»· κάτω από ένα λεπτό το `zeroLabel`. */
export const formatDuration = (fromMs: number, toMs: number, zeroLabel = 'Μόλις τώρα'): string => {
  const totalMinutes = Math.floor(Math.max(0, toMs - fromMs) / 60000);
  if (totalMinutes === 0) return zeroLabel;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'ώρα' : 'ώρες'}`);
  if (minutes > 0) parts.push(`${minutes} ${minutes === 1 ? 'λεπτό' : 'λεπτά'}`);
  return parts.join(' ');
};

/** Όρια μεγέθους που διαλέγει ο εργάτης, σε ml (ίδια στο `isValidBottleSize` των firestore.rules). */
export const PACKAGE_SIZE_MIN = 50;
export const PACKAGE_SIZE_MAX = 20000;
export const PACKAGE_SIZE_CHIPS = [500, 750, 1000, 4000] as const;

export const isValidPackageSize = (size: unknown): size is number =>
  Number.isInteger(size) && (size as number) >= PACKAGE_SIZE_MIN && (size as number) <= PACKAGE_SIZE_MAX;

/** Το «Άλλο»: ακέραια ml (`Math.round`), ή null αν είναι εκτός ορίων ή δεν είναι αριθμός. */
export const parsePackageSize = (input: string): number | null => {
  const text = input.trim().replace(',', '.');
  if (!text) return null;
  const size = Math.round(Number(text));
  return isValidPackageSize(size) ? size : null;
};

/** Το τελευταίο μέγεθος ανά είδος στη συσκευή: ό,τι δεν είναι έγκυρο αγνοείται. */
export const parseLastSizes = (raw: string): Record<string, number> => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, size]) => isValidPackageSize(size))) as Record<string, number>;
  } catch {
    return {};
  }
};

/**
 * Πρόχειρο του check-in, μόνο στη συσκευή, μέχρι την «Έναρξη εργασίας»: τεμάχια ανά προϊόν και,
 * για είδος χωρίς συσκευασία, το μέγεθος που διάλεξε ο εργάτης.
 */
export interface CheckinDraftEntry {
  count: number;
  size?: number;
}
export type CheckinDraft = Record<string, CheckinDraftEntry>;

/** Όριο τεμαχίων ανά προϊόν: κρατά την «Έναρξη» κάτω από το όριο εγγραφών ενός batch. */
export const MAX_BOTTLES_PER_PRODUCT = 20;

/** Από το αποθηκευμένο κείμενο: κρατά μόνο θετικούς ακέραιους και έγκυρα μεγέθη. */
export const parseCheckinDraft = (raw: string): CheckinDraft => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).flatMap(([productId, value]) => {
        const { count, size } = (value ?? {}) as { count?: unknown; size?: unknown };
        if (!Number.isInteger(count) || (count as number) <= 0) return [];
        const capped = Math.min(count as number, MAX_BOTTLES_PER_PRODUCT);
        return [[productId, isValidPackageSize(size) ? { count: capped, size } : { count: capped }]];
      })
    );
  } catch {
    return {};
  }
};

/** Ένα τεμάχιο πάνω ή κάτω· στο μηδέν το προϊόν φεύγει από το πρόχειρο. Το μέγεθος κρατιέται. */
export const changeDraftCount = (draft: CheckinDraft, productId: string, delta: number, size?: number): CheckinDraft => {
  const { [productId]: current, ...rest } = draft;
  const count = Math.min((current?.count ?? 0) + delta, MAX_BOTTLES_PER_PRODUCT);
  if (count <= 0) return rest;
  const nextSize = size ?? current?.size;
  return { ...rest, [productId]: nextSize === undefined ? { count } : { count, size: nextSize } };
};

/** Όριο προϊόντων ανά ανάθεση (ίδιο στα firestore.rules). */
export const MAX_ASSIGNED_PRODUCTS = 20;

/** Από το έγγραφο της εργασίας: κρατά μόνο έγκυρες γραμμές, χωρίς διπλά προϊόντα. */
export const parseAssignedProducts = (raw: unknown): AssignedProduct[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const products = raw.slice(0, MAX_ASSIGNED_PRODUCTS).flatMap((entry): AssignedProduct[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { productId, productName, count, sizeMl } = entry as Record<string, unknown>;
    if (typeof productId !== 'string' || !productId || seen.has(productId)) return [];
    if (!Number.isInteger(count) || (count as number) < 1) return [];
    seen.add(productId);
    const base = { productId, productName: typeof productName === 'string' ? productName : '', count: Math.min(count as number, MAX_BOTTLES_PER_PRODUCT) };
    return [isValidPackageSize(sizeMl) ? { ...base, sizeMl } : base];
  });
  return products.length > 0 ? products : undefined;
};

/** «2 × Σαπούνι · 1 L», «3 × Σφουγγάρι» (τεμάχιο: χωρίς μέγεθος). Χωρίς τιμές. */
export const formatAssignedProduct = (product: AssignedProduct): string =>
  `${product.count} × ${product.productName}${product.sizeMl ? ` · ${formatAmount(product.sizeMl)}` : ''}`;

/** «1 προϊόν» / «3 προϊόντα» για το banner. */
export const assignedProductsText = (count: number): string => `${count} ${count === 1 ? 'προϊόν' : 'προϊόντα'}`;

/**
 * Το πρόχειρο του check-in από την ανάθεση. Μόνο προϊόντα που υπάρχουν ακόμη ως αναλώσιμα (όχι εξοπλισμός).
 * Το μέγεθος μπαίνει μόνο για υγρό χωρίς δική του συσκευασία: η συσκευασία του είδους υπερισχύει πάντα.
 */
export const draftFromAssigned = (
  assigned: readonly AssignedProduct[] | undefined,
  items: ReadonlyArray<{ id: string; kind: string; measureMode?: string; packageSizeMl?: number }>
): CheckinDraft => {
  const byId = new Map(items.map((item) => [item.id, item]));
  return Object.fromEntries(
    (assigned ?? []).flatMap((product): Array<[string, CheckinDraftEntry]> => {
      const item = byId.get(product.productId);
      if (!item || item.kind !== 'consumable') return [];
      const mode = parseMeasureMode(item.measureMode);
      if (mode === 'equipment') return [];
      const count = Math.min(product.count, MAX_BOTTLES_PER_PRODUCT);
      const needsSize = mode === 'liquid' && !item.packageSizeMl && isValidPackageSize(product.sizeMl);
      return [[product.productId, needsSize ? { count, size: product.sizeMl } : { count }]];
    })
  );
};

/**
 * Ομάδες του check-in: όσα χρησιμοποιήθηκαν στο έργο, τα ενεργά για εργασίες και τα υπόλοιπα.
 * Κάθε προϊόν σε μία ομάδα, αλφαβητικά μέσα σε αυτή.
 */
export const groupCheckinProducts = <T extends { id: string; name: string; usageActive?: boolean }>(
  products: T[],
  usedInProject: ReadonlySet<string>
): { used: T[]; active: T[]; others: T[] } => {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, 'el');
  return {
    used: products.filter((p) => usedInProject.has(p.id)).sort(byName),
    active: products.filter((p) => !usedInProject.has(p.id) && p.usageActive).sort(byName),
    others: products.filter((p) => !usedInProject.has(p.id) && !p.usageActive).sort(byName),
  };
};

export interface WorkerSizeSuggestion {
  productId: string;
  productName: string;
  /** Το πιο συχνό πρώτο. */
  sizes: Array<{ size: number; bottles: number }>;
}

/** «Μεγέθη από εργάτες»: είδη που εξακολουθούν χωρίς συσκευασία, με τα μεγέθη που δηλώθηκαν. */
export const workerSizeSuggestions = (
  bottles: Array<{ productId: string; productName: string; packageSizeSnapshot: number; measureMode?: string }>,
  items: Array<{ id: string; kind?: string; packageSizeMl?: number; measureMode?: string }>
): WorkerSizeSuggestion[] => {
  const unsized = new Set(
    items.filter((item) => item.kind === 'consumable' && !item.packageSizeMl && parseMeasureMode(item.measureMode) === 'liquid').map((item) => item.id)
  );
  const byProduct = new Map<string, { productName: string; sizes: Map<number, number> }>();
  bottles
    .filter((bottle) => !isPieceBottle(bottle) && unsized.has(bottle.productId))
    .forEach((bottle) => {
      const entry = byProduct.get(bottle.productId) ?? { productName: bottle.productName, sizes: new Map<number, number>() };
      entry.sizes.set(bottle.packageSizeSnapshot, (entry.sizes.get(bottle.packageSizeSnapshot) ?? 0) + 1);
      byProduct.set(bottle.productId, entry);
    });
  return Array.from(byProduct.entries())
    .map(([productId, { productName, sizes }]) => ({
      productId,
      productName,
      sizes: Array.from(sizes.entries())
        .map(([size, count]) => ({ size, bottles: count }))
        .sort((a, b) => b.bottles - a.bottles || a.size - b.size),
    }))
    .sort((a, b) => a.productName.localeCompare(b.productName, 'el'));
};

/** Μήνυμα όταν ο server απέρριψε μπουκάλια που φαίνονταν στη συσκευή. */
export const rejectedBottlesMessage = (names: string[]): string => {
  const unique = Array.from(new Set(names));
  return names.length === 1
    ? `Το «${names[0]}» δεν αποθηκεύτηκε. Πρόσθεσέ το ξανά.`
    : `${names.length} μπουκάλια δεν αποθηκεύτηκαν (${unique.join(', ')}). Πρόσθεσέ τα ξανά.`;
};

/**
 * Ο μέσος όρος αν η κατανάλωση είναι πάνω από το συνηθισμένο, αλλιώς null. `history`: οι
 * καταναλώσεις του ίδιου προϊόντος στην ίδια τοποθεσία, από τις παλαιότερες στις νεότερες —
 * μόνο εργασίες που το χρησιμοποίησαν (μια εργασία χωρίς το προϊόν δεν είναι «μηδενική χρήση»).
 */
export const anomalyAverage = (consumed: number, history: number[], config = JOB_CONFIG): number | null => {
  const recent = history.slice(-config.anomalyHistorySize);
  if (recent.length < config.anomalyMinJobs) return null;
  const average = recent.reduce((sum, value) => sum + value, 0) / recent.length;
  return consumed > average * config.anomalyMultiplier ? average : null;
};
