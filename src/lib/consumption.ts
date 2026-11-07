/**
 * Κατανάλωση αναλώσιμων ανά εργασία: καθαρή λογική, χωρίς React ή Firebase. Ελέγχεται στο
 * `tests/consumption.test.ts`. Το ίδιο όριο ανωμαλίας υπάρχει στον server
 * (`functions/src/jobs-logic.ts`), που γράφει την οριστική ένδειξη στην εργασία.
 */
export const JOB_CONFIG = {
  /** Η «Ολοκλήρωση» θέλει φωτογραφία (ίδια τιμή στο functions/src/jobs-logic.ts). */
  requireCheckoutPhoto: true,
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
}

export interface ProductSummary {
  productId: string;
  productName: string;
  consumed: number;
  bottles: number;
  /** Μπουκάλια που επιστρέφουν στην αποθήκη (έμεινε κάτι μέσα). */
  returning: number;
}

/** Σύνολο ανά προϊόν· όσα μπουκάλια δεν έχουν ακόμη τιμή δεν μετρούν στην κατανάλωση. */
export const summarizeBottles = (bottles: BottleLike[]): ProductSummary[] => {
  const byProduct = new Map<string, ProductSummary>();
  bottles.forEach((bottle) => {
    const entry = byProduct.get(bottle.productId) ?? {
      productId: bottle.productId,
      productName: bottle.productName,
      consumed: 0,
      bottles: 0,
      returning: 0,
    };
    entry.bottles += 1;
    if (bottle.remainingFraction !== null) {
      entry.consumed += consumedAmount(bottle.packageSizeSnapshot, bottle.remainingFraction);
      if (bottle.remainingFraction > 0) entry.returning += 1;
    }
    byProduct.set(bottle.productId, entry);
  });
  return Array.from(byProduct.values()).sort((a, b) => a.productName.localeCompare(b.productName, 'el'));
};

/** «Μπουκάλι 2/3» όταν υπάρχουν πολλά από το ίδιο προϊόν, αλλιώς τίποτα. */
export const bottleLabels = (bottles: BottleLike[]): Map<string, string | null> => {
  const totals = new Map<string, number>();
  bottles.forEach((b) => totals.set(b.productId, (totals.get(b.productId) ?? 0) + 1));
  const seen = new Map<string, number>();
  const labels = new Map<string, string | null>();
  bottles.forEach((bottle) => {
    const index = (seen.get(bottle.productId) ?? 0) + 1;
    seen.set(bottle.productId, index);
    const total = totals.get(bottle.productId) ?? 1;
    labels.set(bottle.id, total > 1 ? `Μπουκάλι ${index}/${total}` : null);
  });
  return labels;
};

/** Πόσα μπουκάλια επιστρέφουν στην αποθήκη (έχουν κάτι μέσα). */
export const returningCount = (bottles: BottleLike[]): number =>
  bottles.filter((bottle) => bottle.remainingFraction !== null && bottle.remainingFraction > 0).length;

/** Διόρθωση: φεύγει πρώτα μπουκάλι χωρίς τιμή, αλλιώς το τελευταίο. */
export const bottleToRemove = <T extends BottleLike>(bottles: T[]): T | undefined =>
  [...bottles].reverse().find((bottle) => bottle.remainingFraction === null) ?? bottles[bottles.length - 1];

/** Έτοιμη για σύνοψη: όλα τα μπουκάλια έχουν τιμή και υπάρχει φωτογραφία (αν απαιτείται). */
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

/** «45 λεπτά», «1 ώρα», «2 ώρες 15 λεπτά»· κάτω από ένα λεπτό «Μόλις τώρα». */
export const formatDuration = (fromMs: number, toMs: number): string => {
  const totalMinutes = Math.floor(Math.max(0, toMs - fromMs) / 60000);
  if (totalMinutes === 0) return 'Μόλις τώρα';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'ώρα' : 'ώρες'}`);
  if (minutes > 0) parts.push(`${minutes} ${minutes === 1 ? 'λεπτό' : 'λεπτά'}`);
  return parts.join(' ');
};

/** Πρόχειρο του check-in: τεμάχια ανά προϊόν, μόνο στη συσκευή, μέχρι την «Έναρξη εργασίας». */
export type CheckinDraft = Record<string, number>;

/** Όριο τεμαχίων ανά προϊόν: κρατά την «Έναρξη» κάτω από το όριο εγγραφών ενός batch. */
export const MAX_BOTTLES_PER_PRODUCT = 20;

/** Από το αποθηκευμένο κείμενο: κρατά μόνο θετικούς ακέραιους, ό,τι άλλο αγνοείται. */
export const parseCheckinDraft = (raw: string): CheckinDraft => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).flatMap(([productId, count]) =>
        Number.isInteger(count) && (count as number) > 0
          ? [[productId, Math.min(count as number, MAX_BOTTLES_PER_PRODUCT)]]
          : []
      )
    );
  } catch {
    return {};
  }
};

/** Ένα τεμάχιο πάνω ή κάτω· στο μηδέν το προϊόν φεύγει από το πρόχειρο. */
export const changeDraftCount = (draft: CheckinDraft, productId: string, delta: number): CheckinDraft => {
  const { [productId]: current = 0, ...rest } = draft;
  const next = Math.min(current + delta, MAX_BOTTLES_PER_PRODUCT);
  return next > 0 ? { ...rest, [productId]: next } : rest;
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

/**
 * Ιστορικό από ολοκληρωμένες εργασίες, για το local mode (με Firebase το κρατά ο server στο
 * `locationStats`, γιατί ο Εργάτης δεν διαβάζει ξένες εργασίες).
 */
export const historyFromJobs = (
  jobs: Array<{ id: string; locationId: string; status: string; checkoutAt?: number }>,
  bottles: Array<{ jobId: string; productId: string; consumedAmount: number | null }>,
  locationId: string,
  productId: string,
  excludeJobId?: string
): number[] =>
  jobs
    .filter((job) => job.locationId === locationId && job.status === 'submitted' && job.id !== excludeJobId)
    .sort((a, b) => (a.checkoutAt ?? 0) - (b.checkoutAt ?? 0))
    .flatMap((job) => {
      const own = bottles.filter((b) => b.jobId === job.id && b.productId === productId);
      return own.length ? [own.reduce((sum, b) => sum + (b.consumedAmount ?? 0), 0)] : [];
    });
