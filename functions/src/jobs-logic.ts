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

/**
 * Λείπει φωτογραφία που ζητά η ρύθμιση; Η εργασία κρατά τη διαδρομή της στο Storage του οργανισμού
 * (`checkoutPhotoPath`)· με `photoPending` η φωτογραφία τραβήχτηκε και περιμένει να ανέβει, άρα δεν λείπει.
 */
export const isMissingPhoto = (
  job: { checkoutPhotoPath?: unknown; photoPending?: unknown },
  config: Pick<typeof JOB_CONFIG, 'requireCheckoutPhoto'> = JOB_CONFIG
): boolean =>
  config.requireCheckoutPhoto
  && !(typeof job.checkoutPhotoPath === 'string' && job.checkoutPhotoPath !== '')
  && job.photoPending !== true;

export interface BottleRow {
  productId: string;
  productName: string;
  consumedAmount: number | null;
  measureMode?: 'piece';
}

export interface ProductTotal {
  productId: string;
  productName: string;
  /** ml στα μπουκάλια, πόσα τελείωσαν στα τεμάχια. */
  consumed: number;
  /** Μόνο σε τεμάχια. */
  measure?: 'piece';
}

export interface JobAnomaly extends ProductTotal {
  average: number;
}

/** Μπουκάλια χωρίς τιμή δεν μετρούν (τα σημειώνει ξεχωριστά το `incompleteBottles`). */
export const totalsByProduct = (bottles: BottleRow[]): ProductTotal[] => {
  const totals = new Map<string, ProductTotal>();
  bottles.forEach((bottle) => {
    const piece = bottle.measureMode === 'piece';
    const key = `${bottle.productId}:${piece ? 'piece' : 'liquid'}`;
    const entry = totals.get(key) ?? {
      productId: bottle.productId,
      productName: bottle.productName,
      consumed: 0,
      ...(piece ? { measure: 'piece' as const } : {}),
    };
    entry.consumed += bottle.consumedAmount ?? 0;
    totals.set(key, entry);
  });
  return Array.from(totals.values());
};

/** Ίδια λογική με το src/lib/consumption.ts. Οι τιμές είναι χωρίς ΦΠΑ. */
export const bottleCost = (consumed: number | null, price: number | undefined, packageSizeMl: number | undefined): number | null =>
  consumed === null || !price || price <= 0 || !packageSizeMl || packageSizeMl <= 0 ? null : (consumed * price) / packageSizeMl;

/** Ίδια λογική με το src/lib/consumption.ts: το τεμάχιο χρεώνεται ολόκληρο μόνο αν τελείωσε. */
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

export interface ProductCost extends ProductTotal {
  price: number | null;
  packageSizeMl: number | null;
  cost: number | null;
}

export const costOfProducts = (
  totals: ProductTotal[],
  prices: Readonly<Record<string, number>>,
  sizes: Readonly<Record<string, number | undefined>>
): { products: ProductCost[]; costTotal: number | null; uncosted: number } => {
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
  // Η ανωμαλία και το ιστορικό αφορούν μόνο τα υγρά.
  totals.filter((total) => total.measure !== 'piece').forEach((total) => {
    const past = history[total.productId] ?? [];
    const average = anomalyAverage(total.consumed, past);
    if (average !== null) anomalies.push({ ...total, average });
    next[total.productId] = [...past, total.consumed].slice(-JOB_CONFIG.anomalyHistorySize);
  });
  return { anomalies, history: next };
};
