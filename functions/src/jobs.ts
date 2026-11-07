/**
 * Με την υποβολή μιας εργασίας: οριστικά σύνολα, ένδειξη ανωμαλίας και ιστορικό της τοποθεσίας.
 * Γίνεται στον server, ώστε η ένδειξη να μην εξαρτάται από τη συσκευή του εργάτη, και ώστε ο
 * μέσος όρος να φτάνει στον Εργάτη (`locationStats`) χωρίς να διαβάζει ξένες εργασίες.
 *
 *   locationStats/{locationId}  { products: { [productId]: number[] }, jobIds: string[] }
 */
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';

import { applyTotals, JOB_CONFIG, totalsByProduct } from './jobs-logic.js';
import type { BottleRow } from './jobs-logic.js';
import { db } from './shared.js';

// Αρκετά ids ώστε μια επανάληψη του trigger να μη μετρήσει την ίδια εργασία δύο φορές.
const MAX_TRACKED_JOBS = 100;

export const onJobSubmitted = onDocumentUpdated('jobs/{jobId}', async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || before.status === 'submitted' || after.status !== 'submitted') return;

  const jobId = event.params.jobId;
  const jobRef = db.doc(`jobs/${jobId}`);
  const statsRef = db.doc(`locationStats/${String(after.locationId)}`);
  const bottlesSnap = await db.collection('jobConsumables').where('jobId', '==', jobId).get();
  const bottles: BottleRow[] = bottlesSnap.docs.map((doc) => ({
    productId: String(doc.get('productId')),
    productName: String(doc.get('productName') ?? ''),
    consumedAmount: typeof doc.get('consumedAmount') === 'number' ? doc.get('consumedAmount') : null,
  }));
  const incompleteBottles = bottles.filter((bottle) => bottle.consumedAmount === null).length;
  const totals = totalsByProduct(bottles);
  const missingPhoto = JOB_CONFIG.requireCheckoutPhoto && !after.checkoutPhotoUrl && !after.photoPending;

  await db.runTransaction(async (tx) => {
    const stats = await tx.get(statsRef);
    const jobIds: string[] = stats.get('jobIds') ?? [];
    if (jobIds.includes(jobId)) return;
    const { anomalies, history } = applyTotals(totals, stats.get('products') ?? {});
    tx.set(statsRef, { products: history, jobIds: [...jobIds, jobId].slice(-MAX_TRACKED_JOBS) });
    tx.update(jobRef, {
      totals,
      anomalies,
      anomaly: anomalies.length > 0,
      incompleteBottles,
      missingPhoto,
    });
  });
});
