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
