// Οι διαδρομές Firestore των σεναρίων. Η δομή της βάσης αλλάζει μόνο εδώ (το ελέγχει το tests/paths.test.ts).
const FIRESTORE = 'http://127.0.0.1:8180';
const DATABASE = 'projects/demo-stocktracer/databases/(default)/documents';

/** Όνομα εγγράφου για `:commit`, π.χ. `${DOCS}/items/a`. */
export const DOCS = DATABASE;
/** Βάση για REST κλήσεις, π.χ. `${FS}/items/a`. */
export const FS = `${FIRESTORE}/v1/${DOCS}`;
/** Το endpoint που αδειάζει ολόκληρη τη δοκιμαστική βάση. */
export const ROOT = `${FIRESTORE}/emulator/v1/${DATABASE}`;

/** Ο οργανισμός των σεναρίων. Το έγγραφο το φτιάχνει το ensureOrg του provision.mjs. */
export const ORG_ID = 'org-e2e';
export const ORG_CODE = 'δοκιμη-e2e';
/** Στην οθόνη σύνδεσης το πεδίο υπάρχει μόνο όσο η συσκευή δεν θυμάται οργανισμό. */
export const fillOrg = async (page) => {
  const field = page.locator('#login-org');
  if (await field.count()) await field.fill(ORG_CODE);
};
