/**
 * Καθαρή λογική κατανάλωσης στον server: ίδιοι κανόνες με το src/lib/consumption.ts, γιατί οι
 * functions χτίζονται ξεχωριστά. Ελέγχεται στο tests/consumption.test.ts.
 */
export const JOB_CONFIG = {
  requireCheckoutPhoto: false,
  anomalyMultiplier: 1.5,
  anomalyHistorySize: 10,
  anomalyMinJobs: 3,
};

export interface BottleRow {
  productId: string;
  productName: string;
  consumedAmount: number | null;
}

export interface ProductTotal {
  productId: string;
  productName: string;
  consumed: number;
}

export interface JobAnomaly extends ProductTotal {
  average: number;
}

/** Μπουκάλια χωρίς τιμή δεν μετρούν (τα σημειώνει ξεχωριστά το `incompleteBottles`). */
export const totalsByProduct = (bottles: BottleRow[]): ProductTotal[] => {
  const totals = new Map<string, ProductTotal>();
  bottles.forEach((bottle) => {
    const entry = totals.get(bottle.productId) ?? {
      productId: bottle.productId,
      productName: bottle.productName,
      consumed: 0,
    };
    entry.consumed += bottle.consumedAmount ?? 0;
    totals.set(bottle.productId, entry);
  });
  return Array.from(totals.values());
};

export const anomalyAverage = (consumed: number, history: number[]): number | null => {
  const recent = history.slice(-JOB_CONFIG.anomalyHistorySize);
  if (recent.length < JOB_CONFIG.anomalyMinJobs) return null;
  const average = recent.reduce((sum, value) => sum + value, 0) / recent.length;
  return consumed > average * JOB_CONFIG.anomalyMultiplier ? average : null;
};

/** Ελέγχει τα σύνολα με το ιστορικό της τοποθεσίας και επιστρέφει το νέο ιστορικό. */
export const applyTotals = (
  totals: ProductTotal[],
  history: Record<string, number[]>
): { anomalies: JobAnomaly[]; history: Record<string, number[]> } => {
  const next = { ...history };
  const anomalies: JobAnomaly[] = [];
  totals.forEach((total) => {
    const past = history[total.productId] ?? [];
    const average = anomalyAverage(total.consumed, past);
    if (average !== null) anomalies.push({ ...total, average });
    next[total.productId] = [...past, total.consumed].slice(-JOB_CONFIG.anomalyHistorySize);
  });
  return { anomalies, history: next };
};
