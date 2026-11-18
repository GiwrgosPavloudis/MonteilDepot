// Οι οργανισμοί των σεναρίων: με την ίδια λογική που χρησιμοποιεί το script create-organization
// (functions/src/create-org.ts). Τα σενάρια δεν έχουν δικό τους κώδικα για να στήνουν οργανισμούς.
//
// Πάντα στο δοκιμαστικό σετ (8180/9199): οι μεταβλητές ορίζονται εδώ, ώστε ένα FIRESTORE_EMULATOR_HOST του
// κανονικού σετ στο περιβάλλον να μην αγγίξει ποτέ τα δεδομένα του χρήστη.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8180';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9199';
process.env.GCLOUD_PROJECT = 'demo-stocktracer';

const { connect } = await import('../../functions/scripts/target.mjs');
const { createOrganization } = await import('../../functions/src/create-org.ts');

let target = null;

/**
 * Νέος οργανισμός με τον πρώτο Διαχειριστή, με email + κωδικό. Χωρίς `extra`: τυχαίο id και email από το όνομα
 * (`<όνομα>@e2e.test`), κωδικός «e2e-test-password». Επιστρέφει το σχέδιο (orgId, adminUid, adminEmail) και τον κωδικό.
 */
export const E2E_PASSWORD = 'E2e-test-password!';
export const newOrganization = async (name, adminLabel, extra = {}) => {
  target ??= await connect();
  const { orgId, adminEmail = `${encodeURIComponent(adminLabel).replace(/%/g, '').toLowerCase()}-${Date.now()}@e2e.test`, adminPassword = E2E_PASSWORD } = extra;
  const created = await createOrganization(target, { name, adminLabel, adminEmail, adminPassword }, orgId ? { orgId } : {});
  return { ...created, adminPassword };
};
