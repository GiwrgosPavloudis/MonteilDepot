// Οι διαδρομές Firestore των σεναρίων. Η δομή της βάσης αλλάζει μόνο εδώ (το ελέγχει το tests/paths.test.ts).
const FIRESTORE = 'http://127.0.0.1:8180';
const DATABASE = 'projects/demo-stocktracer/databases/(default)/documents';

/** Ο οργανισμός των σεναρίων. Το έγγραφο το φτιάχνει το ensureOrg του provision.mjs. */
export const ORG_ID = 'org-e2e';
export const ORG_CODE = 'δοκιμη-e2e';

/**
 * Το root της βάσης: μόνο για ό,τι είναι έξω από τους οργανισμούς (organizations, orgCodes,
 * loginAttempts, meta) και για έλεγχο ότι εκεί δεν γράφεται τίποτα άλλο.
 */
export const DB = `${FIRESTORE}/v1/${DATABASE}`;
/** Το endpoint του `:commit` (ένα για όλη τη βάση· τα ονόματα των εγγράφων λένε πού γράφουν). */
export const COMMIT = `${DB}:commit`;
/** Το endpoint που αδειάζει ολόκληρη τη δοκιμαστική βάση. */
export const ROOT = `${FIRESTORE}/emulator/v1/${DATABASE}`;

/** Τα δεδομένα ενός οργανισμού: REST βάση και όνομα εγγράφου για `:commit`. */
export const orgFs = (orgId) => `${DB}/organizations/${orgId}`;
export const orgDocs = (orgId) => `${DATABASE}/organizations/${orgId}`;

/** Τα δεδομένα του οργανισμού των σεναρίων, όπως τα διαβάζει και τα γράφει η εφαρμογή, π.χ. `${FS}/items/a`. */
export const FS = orgFs(ORG_ID);
/** Όνομα εγγράφου του οργανισμού των σεναρίων για `:commit`, π.χ. `${DOCS}/items/a`. */
export const DOCS = orgDocs(ORG_ID);

/** Ο κάδος του Storage στο δοκιμαστικό σετ, και η διαδρομή μιας φωτογραφίας εργασίας. */
export const STORAGE = 'http://127.0.0.1:9290/v0/b/demo-stocktracer.appspot.com/o';
export const jobPhotoPath = (orgId, uid, jobId, file) => `organizations/${orgId}/jobPhotos/${uid}/${jobId}/${file}`;
/** Η διαδρομή που κρατά η εργασία του οργανισμού των σεναρίων (όχι download URL). */
export const ORG_PHOTO = new RegExp(`^organizations/${ORG_ID}/jobPhotos/[^/]+/[^/]+/checkout[.]jpg$`);
/** Αν το αρχείο υπάρχει στο Storage (ως owner, χωρίς rules). */
export const photoExists = async (p) =>
  (await fetch(`${STORAGE}/${encodeURIComponent(p)}`, { headers: { Authorization: 'Bearer owner' } })).status === 200;

/** Οι συλλογές που επιτρέπεται να υπάρχουν στο root: όλα τα άλλα ζουν μέσα στους οργανισμούς. */
export const ROOT_COLLECTIONS = ['loginAttempts', 'meta', 'orgCodes', 'organizations'];

/** Στην οθόνη σύνδεσης το πεδίο υπάρχει μόνο όσο η συσκευή δεν θυμάται οργανισμό. */
export const fillOrg = async (page) => {
  const field = page.locator('#login-org');
  if (await field.count()) await field.fill(ORG_CODE);
};
