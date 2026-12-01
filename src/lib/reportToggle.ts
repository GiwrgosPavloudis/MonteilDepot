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
 *  - `no-report`: η κατάσταση μπήκε χωρίς αναφορά (χωρίς `statusReportId`, π.χ. από τον Διαχειριστή)·
 *    ο Εργάτης δεν έχει τι να ακυρώσει (τα rules θέλουν την κίνηση της αναφοράς), μόνο toast.
 *
 * Το UI δείχνει το κουμπί ανενεργό από πριν όταν η απόφαση για την τρέχουσα κατάσταση είναι
 * `not-owner` ή `no-report` (`workerCancelBlock`)· το toast μένει για όποιον πατήσει παρ' όλα αυτά.
 *
 * Το «δική του» εδώ είναι υπόδειξη του UI (το `statusBy` είναι όνομα, και ο Εργάτης δεν διαβάζει
 * το Ιστορικό)· την οριστική απόφαση παίρνουν τα rules (`isCancelByWorker`, με το userId της κίνησης).
 */
export type ReportToggle =
  | { kind: 'report' }
  | { kind: 'cancel' }
  | { kind: 'ordered' }
  | { kind: 'not-owner'; reportedBy: string }
  | { kind: 'no-report' };

export const decideReportToggle = (
  item: Pick<StockItem, 'status' | 'statusBy' | 'statusReportId' | 'orderedAt' | 'kind'>,
  pressed: 'low' | 'out',
  user: { isAdmin: boolean; label: string }
): ReportToggle => {
  if (isOrdered(item)) return { kind: item.status === pressed ? 'ordered' : 'report' };
  if (item.status !== pressed) return { kind: 'report' };
  if (user.isAdmin) return { kind: 'cancel' };
  // Χωρίς αναφορά (id της κίνησης) ο Εργάτης δεν μπορεί να ακυρώσει τίποτα, ούτε με το δικό του όνομα.
  if (!item.statusReportId) return { kind: 'no-report' };
  const reportedBy = item.statusBy ?? '';
  if (reportedBy !== '' && reportedBy === user.label) return { kind: 'cancel' };
  return { kind: 'not-owner', reportedBy };
};

/** Εξήγηση (title/γραμμή κάτω από τα κουμπιά και toast) όταν ο Εργάτης δεν ακυρώνει αναφορά άλλου. */
export const notOwnerMessage = (reportedBy: string): string =>
  reportedBy ? `Το δήλωσε ${reportedBy} — ακυρώνει ο ίδιος ή ο Διαχειριστής` : 'Ακυρώνει ο Διαχειριστής';

/** Εξήγηση όταν η κατάσταση μπήκε χωρίς αναφορά (π.χ. από τον Διαχειριστή). */
export const NO_REPORT_MESSAGE = 'Η κατάσταση μπήκε από τον Διαχειριστή — ακυρώνει ο Διαχειριστής';

/**
 * Ο Εργάτης δεν μπορεί να ακυρώσει την τρέχουσα κατάσταση του είδους (αναφορά άλλου, ή χωρίς αναφορά):
 * το μήνυμα για να μείνει το κουμπί ανενεργό με εξήγηση, αλλιώς null. Με παραγγελία δεν το κρίνει
 * (τα κουμπιά κλειδώνουν ήδη με δικό τους μήνυμα), ούτε για Διαχειριστή.
 */
export const workerCancelBlock = (
  item: Pick<StockItem, 'status' | 'statusBy' | 'statusReportId' | 'orderedAt' | 'kind'>,
  user: { isAdmin: boolean; label: string }
): string | null => {
  if (user.isAdmin || (item.status !== 'low' && item.status !== 'out')) return null;
  const decision = decideReportToggle(item, item.status, user);
  if (decision.kind === 'not-owner') return notOwnerMessage(decision.reportedBy);
  if (decision.kind === 'no-report') return NO_REPORT_MESSAGE;
  return null;
};

/** Ίδιο id για την κίνηση «ακύρωση» του Εργάτη — τα rules το απαιτούν (μία ακύρωση ανά αναφορά). */
export const workerCancelMovementId = (statusReportId: string): string => `${statusReportId}_c`;

/** Toast όταν ο Διαχειριστής πατά το κουμπί σε είδος με εκκρεμή παραγγελία. */
export const ORDERED_TOGGLE_MESSAGE = 'Έχει παραγγελθεί· ακύρωση από τη Λίστα παραγγελίας';
