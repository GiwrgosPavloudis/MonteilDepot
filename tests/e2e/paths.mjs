// Οι διαδρομές Firestore των σεναρίων. Η δομή της βάσης αλλάζει μόνο εδώ (το ελέγχει το tests/paths.test.ts).
const FIRESTORE = 'http://127.0.0.1:8180';
const DATABASE = 'projects/demo-stocktracer/databases/(default)/documents';

/** Όνομα εγγράφου για `:commit`, π.χ. `${DOCS}/items/a`. */
export const DOCS = DATABASE;
/** Βάση για REST κλήσεις, π.χ. `${FS}/items/a`. */
export const FS = `${FIRESTORE}/v1/${DOCS}`;
/** Το endpoint που αδειάζει ολόκληρη τη δοκιμαστική βάση. */
export const ROOT = `${FIRESTORE}/emulator/v1/${DATABASE}`;
