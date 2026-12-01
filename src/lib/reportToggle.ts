import type { StockItem } from '../types';
import { isOrdered } from './stockStatus.ts';

/**
 * Διακόπτης στα κουμπιά «Λίγο έμεινε» / «Τελείωσε»: τι κάνει ένα πάτημα, με βάση την τρέχουσα
 * κατάσταση του είδους και τον χρήστη. Καθαρή λογική, ώστε να ελέγχεται με `npm test`.
 *
 *  - `report`: νέα αναφορά (είδος χωρίς αναφορά, ή άλλη κατάσταση χωρίς παραγγελία) → reportStatus.
 *  - `cancel`: ξαναπάτημα της ίδιας κατάστασης από τον δηλώσαντα (ή Διαχειριστή) → cancelReport.
 *  - `ordered`: υπάρχει εκκρεμής παραγγελία· τίποτα δεν αλλάζει, μόνο toast. Ο Εργάτης δεν φτάνει
 *    εδώ (τα κουμπιά είναι ανενεργά)· τη δήλωση με παραγγελία την ακυρώνει μόνο ο Διαχειριστής.
 *  - `not-owner`: αναφορά άλλου· ο Εργάτης δεν στέλνει τίποτα (μόνο toast με το όνομα), ο Διαχειριστής την ακυρώνει.
 *
 * Το «δική του» εδώ είναι υπόδειξη του UI (το `statusBy` είναι όνομα, και ο Εργάτης δεν διαβάζει
 * το Ιστορικό)· την οριστική απόφαση παίρνουν τα rules (`isCancelByWorker`, με το userId της κίνησης).
 */
export type ReportToggle = { kind: 'report' } | { kind: 'cancel' } | { kind: 'ordered' } | { kind: 'not-owner'; reportedBy: string };

export const decideReportToggle = (
  item: Pick<StockItem, 'status' | 'statusBy' | 'orderedAt' | 'kind'>,
  pressed: 'low' | 'out',
  user: { isAdmin: boolean; label: string }
): ReportToggle => {
  if (isOrdered(item)) return { kind: item.status === pressed ? 'ordered' : 'report' };
  if (item.status !== pressed) return { kind: 'report' };
  if (user.isAdmin) return { kind: 'cancel' };
  const reportedBy = item.statusBy ?? '';
  if (reportedBy !== '' && reportedBy === user.label) return { kind: 'cancel' };
  return { kind: 'not-owner', reportedBy };
};

/** Toast όταν ο Εργάτης πατά ενεργό κουμπί σε αναφορά άλλου: ακύρωση μόνο από τον ίδιο ή τον Διαχειριστή. */
export const notOwnerMessage = (reportedBy: string): string =>
  reportedBy ? `Το δήλωσε ${reportedBy}· ακύρωση μόνο από τον Διαχειριστή` : 'Ακύρωση μόνο από τον Διαχειριστή';

/** Ίδιο id για την κίνηση «ακύρωση» του Εργάτη — τα rules το απαιτούν (μία ακύρωση ανά αναφορά). */
export const workerCancelMovementId = (statusReportId: string): string => `${statusReportId}_c`;

/** Toast όταν ο Διαχειριστής πατά το κουμπί σε είδος με εκκρεμή παραγγελία. */
export const ORDERED_TOGGLE_MESSAGE = 'Έχει παραγγελθεί· ακύρωση από τη Λίστα παραγγελίας';
