// Διαγράφει έναν οργανισμό ολόκληρο: τα δεδομένα του (organizations/{orgId}/…), τον ίδιο, τον κωδικό του (orgCodes),
// τους χρήστες Auth του και τις φωτογραφίες του στο Storage. Δεν αναιρείται. Για να σβηστεί ένας δοκιμαστικός
// οργανισμός πριν η εφαρμογή δοθεί σε πραγματική εταιρεία (docs/DEPLOY_CHECKLIST.md).
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9190 \
//               npm run delete-organization --prefix functions -- --org "k7m2 p9xa" [--dry-run]
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run delete-organization --prefix functions -- --org "k7m2 p9xa" [--dry-run]
//
// --dry-run: μόνο αναγνώσεις, τυπώνει τι θα σβηστεί. Στην παραγωγή ζητά να πληκτρολογηθεί το όνομα του οργανισμού.
// Κάδος Storage: ο προεπιλεγμένος του project, ή FIREBASE_STORAGE_BUCKET=<κάδος>.
import './require-node.mjs';
import { createInterface } from 'node:readline/promises';
import { connect, existingOrgCode, findOrg, resolveTarget, takeOrgArg } from './target.mjs';

const { confirmsName, deleteOrganization, planOrgDeletion } = await import('../src/delete-org.ts');
const { formatOrgCode } = await import('../src/org-logic.ts');

const org = await takeOrgArg(process.argv.slice(2));
const rest = org?.rest ?? [];
const dryRun = rest.includes('--dry-run');
if (!org || rest.some((arg) => arg !== '--dry-run')) {
  console.error('Χρήση: delete-organization.mjs --org <id ή κωδικός οργανισμού> [--dry-run]');
  process.exit(1);
}

let target;
try {
  target = resolveTarget(process.env, { storage: true });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
console.log(`Προορισμός: ${target.description}`);
const { db, auth, files } = await connect(target);

let orgId;
try {
  orgId = await findOrg(db, org.key);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

// Νέοι οργανισμοί δεν έχουν κωδικό (orgCodes): '' = τίποτα να σβηστεί εκεί.
const which = { orgId, orgCode: await existingOrgCode(db, org.orgCode, orgId) };
const plan = await planOrgDeletion({ db, auth, files }, which);
const collections = Object.entries(plan.byCollection).sort(([a], [b]) => a.localeCompare(b));
console.log(`
Οργανισμός:     «${plan.name}» (${plan.orgId})${plan.orgCode ? `, κωδικός ${formatOrgCode(plan.orgCode)}` : ''}
Έγγραφα:        ${plan.documents}${collections.length ? ` (${collections.map(([name, count]) => `${name} ${count}`).join(', ')})` : ''}
Χρήστες Auth:   ${plan.users.length}
Αρχεία Storage: ${plan.files.length}
Και:            organizations/${plan.orgId}${plan.orgCode ? `, orgCodes/${plan.orgCode} (αν υπάρχει), ο μετρητής αποτυχιών του κωδικού` : ''}.`);

if (dryRun) {
  console.log('\n--dry-run: δεν σβήστηκε τίποτα.');
  process.exit(0);
}

if (!target.emulator) {
  if (!process.stdin.isTTY) {
    console.error('\nΣτην παραγωγή η διαγραφή θέλει επιβεβαίωση από πληκτρολόγιο. Ακυρώθηκε.');
    process.exit(1);
  }
  console.log('\nΗ διαγραφή ΔΕΝ αναιρείται.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = await rl.question('Πληκτρολόγησε το όνομα του οργανισμού για επιβεβαίωση: ');
  rl.close();
  if (!confirmsName(typed, plan.name)) {
    console.error('Το όνομα δεν ταιριάζει. Ακυρώθηκε: δεν σβήστηκε τίποτα.');
    process.exit(1);
  }
}

try {
  const done = await deleteOrganization({ db, auth, files }, which, (line) => console.log(`  ${line}`));
  console.log(`\nΣβήστηκε ο οργανισμός «${plan.name}»: ${done.documents} έγγραφα, ${done.users} χρήστες, ${done.files} αρχεία.`);
} catch (err) {
  console.error(`\n${err.message}\nΞανατρέξε την ίδια εντολή: συνεχίζει από εκεί που σταμάτησε.`);
  process.exit(1);
}
process.exit(0);
