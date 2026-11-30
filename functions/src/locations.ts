/**
 * Οριστική διαγραφή έργου (`locations`), μόνο Διαχειριστής.
 *
 * Σβήνεται μόνο έργο χωρίς καμία συνδεδεμένη εγγραφή: ούτε εργασία, ούτε μπουκάλι, ούτε κόστος (κάθε κατάσταση,
 * και απενεργοποιημένων). Αλλιώς σφάλμα που λέει τι βρέθηκε — ποτέ cascade. Ο έλεγχος και η διαγραφή γίνονται στο
 * ίδιο transaction, και ο client δεν έχει δικαίωμα delete στα rules: αυτός είναι ο μοναδικός δρόμος.
 */
import { HttpsError } from 'firebase-functions/v2/https';

import { db, onAppCheckedCall, requireAdmin } from './shared.js';

export interface LinkedCounts {
  jobs: number;
  bottles: number;
  costs: number;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** «Το έργο έχει 3 εργασίες και 12 μπουκάλια. Απενεργοποιήστε το αντί να το διαγράψετε.» — ή null αν δεν έχει τίποτα. */
export const linkedRecordsMessage = ({ jobs, bottles, costs }: LinkedCounts): string | null => {
  const parts = [
    jobs > 0 ? plural(jobs, 'εργασία', 'εργασίες') : '',
    bottles > 0 ? plural(bottles, 'μπουκάλι', 'μπουκάλια') : '',
    costs > 0 ? plural(costs, 'εγγραφή κόστους', 'εγγραφές κόστους') : '',
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} και ${parts[parts.length - 1]}`;
  return `Το έργο έχει ${list}. Απενεργοποιήστε το αντί να το διαγράψετε.`;
};

export const deleteLocation = onAppCheckedCall('deleteLocation', {}, async (request) => {
  const { store } = await requireAdmin(request);

  const id = (request.data as Record<string, unknown> | undefined)?.id;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128 || id.includes('/')) {
    throw new HttpsError('invalid-argument', 'Λείπει το έργο προς διαγραφή.');
  }

  await db.runTransaction(async (tx) => {
    const ref = store.doc('locations', id);
    const [location, jobs, bottles, costs] = await Promise.all([
      tx.get(ref),
      tx.get(store.collection('jobs').where('locationId', '==', id).select()),
      tx.get(store.collection('jobConsumables').where('locationId', '==', id).select()),
      tx.get(store.collection('jobCosts').where('locationId', '==', id).select()),
    ]);
    // Έργο άλλου οργανισμού δεν υπάρχει εδώ: ίδια απάντηση με άγνωστο id.
    if (!location.exists) throw new HttpsError('not-found', 'Το έργο δεν υπάρχει πλέον.');
    const problem = linkedRecordsMessage({ jobs: jobs.size, bottles: bottles.size, costs: costs.size });
    if (problem) throw new HttpsError('failed-precondition', problem);
    tx.delete(ref);
    tx.delete(store.doc('locationStats', id));
  });

  return { ok: true };
});
