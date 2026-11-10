// Οι διαδρομές Firestore των σεναρίων. Η δομή της βάσης αλλάζει μόνο εδώ (το ελέγχει το tests/paths.test.ts).
const FIRESTORE = 'http://127.0.0.1:8180';
const DATABASE = 'projects/demo-stocktracer/databases/(default)/documents';

/** Όνομα εγγράφου για `:commit`, π.χ. `${DOCS}/items/a`. */
export const DOCS = DATABASE;
/** Βάση για REST κλήσεις, π.χ. `${FS}/items/a`. */
export const FS = `${FIRESTORE}/v1/${DOCS}`;
/** Το endpoint που αδειάζει ολόκληρη τη δοκιμαστική βάση. */
export const ROOT = `${FIRESTORE}/emulator/v1/${DATABASE}`;

/** Τα δεδομένα ενός οργανισμού: REST βάση και όνομα εγγράφου για `:commit`. */
export const orgFs = (orgId) => `${FS}/organizations/${orgId}`;
export const orgDocs = (orgId) => `${DOCS}/organizations/${orgId}`;

/** Ο κάδος του Storage στο δοκιμαστικό σετ, και η διαδρομή μιας φωτογραφίας εργασίας. */
export const STORAGE = 'http://127.0.0.1:9290/v0/b/demo-stocktracer.appspot.com/o';
export const jobPhotoPath = (orgId, uid, jobId, file) => `organizations/${orgId}/jobPhotos/${uid}/${jobId}/${file}`;

/** Ο οργανισμός των σεναρίων. Το έγγραφο το φτιάχνει το ensureOrg του provision.mjs. */
export const ORG_ID = 'org-e2e';
export const ORG_CODE = 'δοκιμη-e2e';
/** Στην οθόνη σύνδεσης το πεδίο υπάρχει μόνο όσο η συσκευή δεν θυμάται οργανισμό. */
export const fillOrg = async (page) => {
  const field = page.locator('#login-org');
  if (await field.count()) await field.fill(ORG_CODE);
};
