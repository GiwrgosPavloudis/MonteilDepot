// Ορίζει τον ρόλο ενός υπάρχοντος κωδικού μέσα σε έναν οργανισμό (π.χ. αν χαθεί κάθε Διαχειριστής).
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run set-role --prefix functions -- --org "<id οργανισμού>" "Μαρία" admin
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run set-role --prefix functions -- --org "<id οργανισμού>" "Μαρία" worker
//
// Το όνομα συγκρίνεται χωρίς κεφαλαία/τόνους/κενά. Το id του οργανισμού το τυπώνει το create-organization.
import './require-node.mjs';
import { connect, findOrg, resolveTarget, takeOrgArg } from './target.mjs';

const { orgCollectionPath } = await import('../src/paths.ts');
const { normalizeLabel } = await import('../src/org-logic.ts');

const org = await takeOrgArg(process.argv.slice(2));
const [label, role] = org?.rest ?? [];
if (!org || !label || !['admin', 'worker'].includes(role)) {
  console.error('Χρήση: set-role.mjs --org <id οργανισμού> "<όνομα>" <admin|worker>');
  process.exit(1);
}

let target;
try {
  target = resolveTarget();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
console.log(`Προορισμός: ${target.description}`);
const { db } = await connect(target);

let orgId;
try {
  orgId = await findOrg(db, org.key);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const snap = await db.collection(orgCollectionPath(orgId, 'accessCodes')).get();
const match = snap.docs.find((doc) => normalizeLabel(String(doc.get('label') ?? '')) === normalizeLabel(label));
if (!match) {
  console.error(`Δεν βρέθηκε χρήστης με όνομα «${label}» στον οργανισμό ${orgId}.`);
  process.exit(1);
}

await match.ref.update({ role });
console.log(`«${match.get('label')}» (${match.id}, ${orgId}) → ${role}`);
process.exit(0);
