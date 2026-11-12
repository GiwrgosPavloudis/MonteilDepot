/**
 * Με την υποβολή μιας εργασίας: οριστικά σύνολα, ένδειξη ανωμαλίας και ιστορικό της τοποθεσίας.
 * Γίνεται στον server, ώστε η ένδειξη να μην εξαρτάται από τη συσκευή του εργάτη, και ώστε ο
 * μέσος όρος να φτάνει στον Εργάτη (`locationStats`) χωρίς να διαβάζει ξένες εργασίες.
 *
 * Όλα διαβάζονται και γράφονται στον οργανισμό της εργασίας (από τη διαδρομή του trigger):
 *   organizations/{orgId}/locationStats/{locationId}  { products: { [productId]: number[] }, jobIds: string[] }
 *   organizations/{orgId}/jobCosts/{jobId}
 *
 * **Idempotent:** όλες οι εγγραφές (σύνολα και ανωμαλία στο `jobs`, `locationStats`, `jobCosts`) γίνονται σε ΕΝΑ
 * transaction, και το `jobCosts/{jobId}` είναι το σημάδι «ήδη μετρήθηκε»: αν υπάρχει, δεύτερη εκτέλεση για την ίδια
 * εργασία δεν αλλάζει τίποτα, όσο αργά κι αν έρθει. Γι' αυτό εδώ δεν υπάρχει όριο χρόνου (`isFreshEvent`): μια
 * καθυστερημένη εκτέλεση πρέπει να δώσει σύνολα και κόστος.
 */
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import type { Change, FirestoreEvent, QueryDocumentSnapshot } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { applyTotals, costOfProducts, isMissingPhoto, totalsByProduct } from './jobs-logic.js';
import type { BottleRow } from './jobs-logic.js';
import { isValidOrgId } from './org-logic.js';
import { orgTriggerPath } from './paths.js';
import { db, orgStore } from './shared.js';
import type { Store } from './shared.js';

// Τα τελευταία ids εργασιών ανά έργο, για τον μέσο όρο. Η προστασία από διπλή μέτρηση είναι το `jobCosts`.
const MAX_TRACKED_JOBS = 100;

const IN_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';

type JobData = Record<string, unknown>;

/** Το trigger χωρίς το Firebase: η αλλαγή του εγγράφου, ο οργανισμός και το id της εργασίας. */
export interface JobChange {
  orgId: string;
  jobId: string;
  before: JobData | undefined;
  after: JobData | undefined;
}

const handleJobSubmitted = async (store: Store, { jobId, before, after }: JobChange) => {
  if (!before || !after || before.status === 'submitted' || after.status !== 'submitted') return;

  const jobRef = store.doc('jobs', jobId);
  const costRef = store.doc('jobCosts', jobId);
  const statsRef = store.doc('locationStats', String(after.locationId));
  // Τα μπουκάλια δεν αλλάζουν μετά την υποβολή (rules), οπότε διαβάζονται πριν το transaction.
  const bottlesSnap = await store.collection('jobConsumables').where('jobId', '==', jobId).get();
  const bottles: BottleRow[] = bottlesSnap.docs.map((doc) => ({
    productId: String(doc.get('productId')),
    productName: String(doc.get('productName') ?? ''),
    consumedAmount: typeof doc.get('consumedAmount') === 'number' ? doc.get('consumedAmount') : null,
    ...(doc.get('measureMode') === 'piece' ? { measureMode: 'piece' as const } : {}),
  }));
  const incompleteBottles = bottles.filter((bottle) => bottle.consumedAmount === null).length;
  const totals = totalsByProduct(bottles);
  const missingPhoto = isMissingPhoto(after);

  const productIds = totals.map((total) => total.productId);

  await db.runTransaction(async (tx) => {
    const [counted, stats, itemSnaps, priceSnaps] = await Promise.all([
      tx.get(costRef),
      tx.get(statsRef),
      productIds.length > 0 ? tx.getAll(...productIds.map((id) => store.doc('items', id))) : Promise.resolve([]),
      productIds.length > 0 ? tx.getAll(...productIds.map((id) => store.doc('itemPrices', id))) : Promise.resolve([]),
    ]);
    // Ήδη μετρήθηκε (επανάληψη του trigger): τίποτα δεν αλλάζει, ούτε το κόστος με τις σημερινές τιμές.
    if (counted.exists) return;
    const jobIds: string[] = stats.get('jobIds') ?? [];
    const { anomalies, history } = applyTotals(totals, stats.get('products') ?? {});
    tx.set(statsRef, { products: history, jobIds: [...jobIds.filter((id) => id !== jobId), jobId].slice(-MAX_TRACKED_JOBS) });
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
    tx.set(costRef, {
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

type JobEvent = FirestoreEvent<Change<QueryDocumentSnapshot> | undefined, Record<string, string>>;

export const onJobSubmitted = onDocumentUpdated(orgTriggerPath('jobs', 'jobId'), (event: JobEvent) =>
  handleJobSubmitted(orgStore(event.params.orgId), {
    orgId: event.params.orgId,
    jobId: event.params.jobId,
    before: event.data?.before.data(),
    after: event.data?.after.data(),
  })
);

/**
 * Μόνο στους emulators: ξανατρέχει τον handler του `onJobSubmitted` για μια υποβληθείσα εργασία, σαν το trigger να
 * ερχόταν τώρα (καθυστερημένη εκτέλεση ή επανάληψη). Εκτός emulator η τιμή είναι `undefined`, οπότε ο loader του
 * Firebase δεν τη βρίσκει και δεν ανεβαίνει (το ελέγχει το σενάριο `create-org`).
 */
export const e2eRunJobSubmitted = IN_EMULATOR
  ? onCall(async (request) => {
      const orgId = String(request.data?.orgId ?? '');
      const jobId = String(request.data?.jobId ?? '');
      if (!isValidOrgId(orgId) || !jobId || jobId.includes('/')) throw new HttpsError('invalid-argument', 'orgId, jobId');
      const store = orgStore(orgId);
      const after = (await store.doc('jobs', jobId).get()).data();
      if (!after) throw new HttpsError('not-found', jobId);
      await handleJobSubmitted(store, { orgId, jobId, before: { ...after, status: 'in_progress' }, after });
      return { ok: true };
    })
  : undefined;
