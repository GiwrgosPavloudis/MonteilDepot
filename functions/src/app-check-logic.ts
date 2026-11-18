/**
 * App Check στις callables: καθαρή λογική (χωρίς Firebase), ώστε να ελέγχεται απευθείας (tests/app-check.test.ts).
 * Το `enforceAppCheck` του SDK δέχεται μόνο boolean (όχι παράμετρο), άρα η τιμή διαβάζεται από το περιβάλλον κατά τη φόρτωση:
 * `APP_CHECK_ENFORCE=true` στο `functions/.env` (ή στο περιβάλλον του deploy). Κάθε άλλη τιμή, ή καμία, σημαίνει όχι.
 */

export const isAppCheckEnforced = (value: string | undefined): boolean => value?.trim().toLowerCase() === 'true';

/**
 * Η γραμμή που γράφεται για κάθε αίτημα όσο το enforcement είναι κλειστό: πόσα θα απορρίπτονταν αν άνοιγε.
 * Μόνο όνομα function και αν υπήρχε έγκυρο token — κανένα uid, email, IP ή δεδομένα του αιτήματος.
 * Σταθερή μορφή, για να φιλτράρεται στο Logs Explorer: `jsonPayload.message="appcheck"`.
 */
export const appCheckLogEntry = (functionName: string, hasValidToken: boolean) => ({
  message: 'appcheck' as const,
  function: functionName,
  valid: hasValidToken,
  enforced: false,
});
