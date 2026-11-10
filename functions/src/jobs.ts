/**
 * Με την υποβολή μιας εργασίας: οριστικά σύνολα, ένδειξη ανωμαλίας και ιστορικό της τοποθεσίας.
 * Γίνεται στον server, ώστε η ένδειξη να μην εξαρτάται από τη συσκευή του εργάτη, και ώστε ο
 * μέσος όρος να φτάνει στον Εργάτη (`locationStats`) χωρίς να διαβάζει ξένες εργασίες.
 *
 *   locationStats/{locationId}  { products: { [productId]: number[] }, jobIds: string[] }
 */
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';

import { applyTotals, costOfProducts, JOB_CONFIG, totalsByProduct } from './jobs-logic.js';
import type { BottleRow } from './jobs-logic.js';
import { dataTriggerPath } from './paths.js';
import { dataCollection, dataDoc, db } from './shared.js';

// Αρκετά ids ώστε μια επανάληψη του trigger να μη μετρήσει την ίδια εργασία δύο φορές.
const MAX_TRACKED_JOBS = 100;

export const onJobSubmitted = onDocumentUpdated(dataTriggerPath('jobs', 'jobId'), async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || before.status === 'submitted' || after.status !== 'submitted') return;

  const jobId = event.params.jobId;
  const jobRef = dataDoc('jobs', jobId);
  const statsRef = dataDoc('locationStats', String(after.locationId));
  const bottlesSnap = await dataCollection('jobConsumables').where('jobId', '==', jobId).get();
  const bottles: BottleRow[] = bottlesSnap.docs.map((doc) => ({
    productId: String(doc.get('productId')),
    productName: String(doc.get('productName') ?? ''),
    consumedAmount: typeof doc.get('consumedAmount') === 'number' ? doc.get('consumedAmount') : null,
    ...(doc.get('measureMode') === 'piece' ? { measureMode: 'piece' as const } : {}),
  }));
  const incompleteBottles = bottles.filter((bottle) => bottle.consumedAmount === null).length;
  const totals = totalsByProduct(bottles);
  const missingPhoto = JOB_CONFIG.requireCheckoutPhoto && !after.checkoutPhotoUrl && !after.photoPending;

  const productIds = totals.map((total) => total.productId);

  await db.runTransaction(async (tx) => {
    const [stats, itemSnaps, priceSnaps] = await Promise.all([
      tx.get(statsRef),
      productIds.length > 0 ? tx.getAll(...productIds.map((id) => dataDoc('items', id))) : Promise.resolve([]),
      productIds.length > 0 ? tx.getAll(...productIds.map((id) => dataDoc('itemPrices', id))) : Promise.resolve([]),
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
    tx.set(dataDoc('jobCosts', jobId), {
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
});
