import type { StockItem } from '../types';
import { isOrdered } from './stockStatus.ts';

/**
 * Διακόπτης στα κουμπιά «Λίγο έμεινε» / «Τελείωσε»: τι κάνει ένα πάτημα, με βάση την τρέχουσα
 * κατάσταση του είδους και τον χρήστη. Καθαρή λογική, ώστε να ελέγχεται με `npm test`.
 *
 *  - `report`: νέα αναφορά (είδος χωρίς αναφορά, ή άλλη κατάσταση χωρίς παραγγελία) → reportStatus.
 *  - `cancel`: ξαναπάτημα της ίδιας κατάστασης από τον δηλώσαντα (ή Διαχειριστή) → cancelReport.
 *  - `ordered`: υπάρχει εκκρεμής παραγγελία· τίποτα δεν αλλάζει, μόνο toast.
 *  - `not-owner`: αναφορά άλλου· μόνο ο Διαχειριστής την ακυρώνει (toast με το όνομα).
 *
 * Το «δική του» εδώ είναι υπόδειξη του UI (το `statusBy` είναι όνομα, και ο Εργάτης δεν διαβάζει
 * το Ιστορικό)· την οριστική απόφαση παίρνουν τα rules (`isOwnCancel`, με το userId της κίνησης).
 */
export type ReportToggle =
  | { kind: 'report' }
  | { kind: 'cancel' }
  | { kind: 'ordered' }
  | { kind: 'not-owner'; reportedBy: string };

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

/** Ίδιο id για την κίνηση «ακύρωση» του Εργάτη — τα rules το απαιτούν (μία ακύρωση ανά αναφορά). */
export const workerCancelMovementId = (statusReportId: string): string => `${statusReportId}_c`;

/** Toast όταν το κουμπί πατιέται σε είδος με εκκρεμή παραγγελία. Ο Εργάτης δεν έχει Λίστα παραγγελίας. */
export const orderedToggleMessage = (isAdmin: boolean): string =>
  isAdmin
    ? 'Έχει παραγγελθεί· ακύρωση από τη Λίστα παραγγελίας'
    : 'Έχει ήδη παραγγελθεί· ακύρωση μόνο από τον Διαχειριστή';
