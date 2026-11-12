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
 * Νέος οργανισμός με τον πρώτο Διαχειριστή. Χωρίς `fixed`: όλα τυχαία, όπως στο script. Με `fixed` (orgId,
 * orgCode, pin): γνωστές τιμές για σενάρια που τις χρειάζονται. Επιστρέφει το σχέδιο (orgId, orgCode, adminUid, pin).
 */
export const newOrganization = async (name, adminLabel, fixed = {}) => {
  target ??= await connect();
  return createOrganization(target, { name, adminLabel }, fixed);
};
