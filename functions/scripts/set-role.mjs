// Ορίζει τον ρόλο ενός υπάρχοντος κωδικού μέσα σε έναν οργανισμό (π.χ. αν χαθεί κάθε Διαχειριστής).
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run set-role --prefix functions -- --org "k7m2 p9xa" "Μαρία" admin
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run set-role --prefix functions -- --org "k7m2 p9xa" "Μαρία" worker
//
// Ο κωδικός οργανισμού και το όνομα συγκρίνονται χωρίς κεφαλαία/τόνους/κενά, όπως και στη σύνδεση.
import './require-node.mjs';
import { connect, resolveTarget } from './target.mjs';

const { globalDocPath, orgCollectionPath } = await import('../src/paths.ts');
const { normalizeOrgCode, isValidOrgCode } = await import('../src/org-logic.ts');
const { normalizeLabel } = await import('../src/codes.ts');

const args = process.argv.slice(2);
const orgAt = args.indexOf('--org');
const orgCode = orgAt >= 0 ? normalizeOrgCode(args[orgAt + 1]) : '';
const [label, role] = args.filter((_, i) => orgAt < 0 || (i !== orgAt && i !== orgAt + 1));
if (!orgCode || !isValidOrgCode(orgCode) || !label || !['admin', 'worker'].includes(role)) {
  console.error('Χρήση: set-role.mjs --org <κωδικός οργανισμού> "<όνομα>" <admin|worker>');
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

const codeSnap = await db.doc(globalDocPath('orgCodes', orgCode)).get();
if (!codeSnap.exists) {
  console.error(`Δεν βρέθηκε οργανισμός με κωδικό «${orgCode}».`);
  process.exit(1);
}
const orgId = String(codeSnap.get('orgId'));
const snap = await db.collection(orgCollectionPath(orgId, 'accessCodes')).get();
const match = snap.docs.find((doc) => normalizeLabel(String(doc.get('label') ?? '')) === normalizeLabel(label));
if (!match) {
  console.error(`Δεν βρέθηκε κωδικός με όνομα «${label}» στον οργανισμό ${orgId}.`);
  process.exit(1);
}

await match.ref.update({ role });
console.log(`«${match.get('label')}» (${match.id}, ${orgId}) → ${role}`);
process.exit(0);
