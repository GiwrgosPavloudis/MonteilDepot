/**
 * Με την υποβολή μιας εργασίας: οριστικά σύνολα, ένδειξη ανωμαλίας και ιστορικό της τοποθεσίας.
 * Γίνεται στον server, ώστε η ένδειξη να μην εξαρτάται από τη συσκευή του εργάτη, και ώστε ο
 * μέσος όρος να φτάνει στον Εργάτη (`locationStats`) χωρίς να διαβάζει ξένες εργασίες.
 *
 * Όλα διαβάζονται και γράφονται στον οργανισμό της εργασίας (από τη διαδρομή του trigger):
 *   organizations/{orgId}/locationStats/{locationId}  { products: { [productId]: number[] }, jobIds: string[] }
 *   organizations/{orgId}/jobCosts/{jobId}
 * Μέχρι το βήμα 9 το ίδιο γίνεται και για τις εργασίες του root (`legacyStore`).
 */
import type { Timestamp } from 'firebase-admin/firestore';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import type { Change, FirestoreEvent, QueryDocumentSnapshot } from 'firebase-functions/v2/firestore';

import { applyTotals, costOfProducts, JOB_CONFIG, totalsByProduct } from './jobs-logic.js';
import type { BottleRow } from './jobs-logic.js';
import { isFreshEvent } from './org-logic.js';
import { dataTriggerPath, orgTriggerPath } from './paths.js';
import { db, legacyStore, orgStore } from './shared.js';
import type { Store } from './shared.js';

// Αρκετά ids ώστε μια επανάληψη του trigger να μη μετρήσει την ίδια εργασία δύο φορές.
const MAX_TRACKED_JOBS = 100;

type JobEvent = FirestoreEvent<Change<QueryDocumentSnapshot> | undefined, Record<string, string>>;

const millis = (value: unknown): number | null =>
  value && typeof (value as Timestamp).toMillis === 'function' ? (value as Timestamp).toMillis() : null;

const handleJobSubmitted = async (store: Store, event: JobEvent) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || before.status === 'submitted' || after.status !== 'submitted') return;
  // Η υποβολή έχει ώρα server τη στιγμή που φτάνει· μια παλιά εργασία (π.χ. από τη μεταφορά) δεν ξαναμετρά.
  if (!isFreshEvent(millis(after.checkoutAt), Date.parse(event.time))) return;

  const jobId = event.params.jobId;
  const jobRef = store.doc('jobs', jobId);
  const statsRef = store.doc('locationStats', String(after.locationId));
  const bottlesSnap = await store.collection('jobConsumables').where('jobId', '==', jobId).get();
  const bottles: BottleRow[] = bottlesSnap.docs.map((doc) => ({
    productId: String(doc.get('productId')),
    productName: String(doc.get('productName') ?? ''),
    consumedAmount: typeof doc.get('consumedAmount') === 'number' ? doc.get('consumedAmount') : null,
    ...(doc.get('measureMode') === 'piece' ? { measureMode: 'piece' as const } : {}),
  }));
  const incompleteBottles = bottles.filter((bottle) => bottle.consumedAmount === null).length;
  const totals = totalsByProduct(bottles);
  // Στον οργανισμό η φωτογραφία είναι διαδρομή στο Storage· στο root (μέχρι το βήμα 9) download URL.
  const missingPhoto = JOB_CONFIG.requireCheckoutPhoto && !after.checkoutPhotoPath && !after.checkoutPhotoUrl && !after.photoPending;

  const productIds = totals.map((total) => total.productId);

  await db.runTransaction(async (tx) => {
    const [stats, itemSnaps, priceSnaps] = await Promise.all([
      tx.get(statsRef),
      productIds.length > 0 ? tx.getAll(...productIds.map((id) => store.doc('items', id))) : Promise.resolve([]),
      productIds.length > 0 ? tx.getAll(...productIds.map((id) => store.doc('itemPrices', id))) : Promise.resolve([]),
    ]);
    const jobIds: string[] = stats.get('jobIds') ?? [];
    if (jobIds.includes(jobId)) return;
    const { anomalies, history } = applyTotals(totals, stats.get('products') ?? {});
    tx.set(statsRef, { products: history, jobIds: [...jobIds, jobId].slice(-MAX_TRACKED_JOBS) });
    // Snapshot με τις τιμές αυτής της στιγμής, σε δική του συλλογή: την εργασία τη διαβάζει και ο Εργάτης.
    const numberField = (snap: { get: (field: string) => unknown }, field: string) => {
      const value = snap.get(field);
      return typeof value === 'number' ? value : undefined;
    };
    const prices = Object.fromEntries(priceSnaps.flatMap((snap) => {
      const price = numberField(snap, 'price');
      return price === undefined ? [] : [[snap.id, price]];
    }));
    const sizes = Object.fromEntries(itemSnaps.map((snap) => [snap.id, numberField(snap, 'packageSizeMl')]));
    tx.set(store.doc('jobCosts', jobId), {
      jobId,
      workerId: after.workerId,
      workerName: after.workerName,
      locationId: after.locationId,
      locationName: after.locationName,
      checkoutAt: after.checkoutAt,
      ...costOfProducts(totals, prices, sizes),
    });
    tx.update(jobRef, {
      totals,
      anomalies,
      anomaly: anomalies.length > 0,
      incompleteBottles,
      missingPhoto,
    });
  });
};

export const onJobSubmitted = onDocumentUpdated(orgTriggerPath('jobs', 'jobId'), (event) =>
  handleJobSubmitted(orgStore(event.params.orgId), event)
);

/** Τα παλιά δεδομένα του root (φεύγει στο βήμα 9). */
export const legacyOnJobSubmitted = onDocumentUpdated(dataTriggerPath('jobs', 'jobId'), (event) =>
  handleJobSubmitted(legacyStore, event)
);
