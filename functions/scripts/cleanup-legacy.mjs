// Σβήνει τα υπολείμματα της παλιάς σύνδεσης με κωδικό οργανισμού + 4ψήφιο: orgCodes, loginAttempts, τα nameIndex κάθε
// οργανισμού και το πεδίο `code` των οργανισμών. Δεν αγγίζει χρήστες Auth ούτε δεδομένα οργανισμών. Δεν αναιρείται.
// Τρέχει αφού ανέβει ο τελικός κώδικας (που δεν τα διαβάζει πια) — docs/DEPLOY_CHECKLIST.md.
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run cleanup-legacy --prefix functions -- [--dry-run]
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run cleanup-legacy --prefix functions -- [--dry-run]
//
// --dry-run: μόνο αναγνώσεις, τυπώνει τι θα σβηστεί. Στην παραγωγή ζητά να πληκτρολογηθεί το id του project.
// Idempotent: σε καθαρή βάση τυπώνει «Δεν υπάρχει τίποτα για καθαρισμό» και τελειώνει.
// Προειδοποίηση (δεν μπλοκάρει): χρήστες χωρίς email δεν μπορούν να συνδεθούν· θέλουν migrate-emails.
import './require-node.mjs';
import { createInterface } from 'node:readline/promises';
import { FieldValue } from 'firebase-admin/firestore';
import { connect, resolveTarget } from './target.mjs';

const { cleanupLegacy, isClean, planLegacyCleanup } = await import('../src/cleanup-legacy.ts');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
if (args.some((arg) => arg !== '--dry-run')) {
  console.error('Χρήση: cleanup-legacy.mjs [--dry-run]');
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

const plan = await planLegacyCleanup(db);
const globals = Object.entries(plan.global).map(([name, count]) => `${name} ${count}`).join(', ');
console.log(`
Global:                  ${globals}
Οργανισμοί:              ${plan.orgs.length}${plan.orgs.length ? ` (${plan.orgs.map((org) => `${org.orgId} «${org.name}»: nameIndex ${org.nameIndex}${org.hasCode ? ', πεδίο code' : ''}`).join('; ')})` : ''}
Θα σβηστούν:             ${plan.documents} έγγραφα και ${plan.codeFields} πεδία code`);

if (plan.usersWithoutEmail.length > 0) {
  console.log(
    `\nΠΡΟΣΟΧΗ: ${plan.usersWithoutEmail.length} χρήστες δεν έχουν email και δεν μπορούν να συνδεθούν (δεν σβήνονται εδώ): ` +
      `${plan.usersWithoutEmail.map((user) => `«${user.label}» (${user.orgId})`).join(', ')}. Βλ. migrate-emails.`
  );
}

if (isClean(plan)) {
  console.log('\nΔεν υπάρχει τίποτα για καθαρισμό.');
  process.exit(0);
}
if (dryRun) {
  console.log('\n--dry-run: δεν σβήστηκε τίποτα.');
  process.exit(0);
}

if (!target.emulator) {
  if (!process.stdin.isTTY) {
    console.error('\nΣτην παραγωγή ο καθαρισμός θέλει επιβεβαίωση από πληκτρολόγιο. Ακυρώθηκε.');
    process.exit(1);
  }
  console.log('\nΟ καθαρισμός ΔΕΝ αναιρείται.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = await rl.question(`Πληκτρολόγησε το id του project (${target.project}) για επιβεβαίωση: `);
  rl.close();
  if (typed.trim() !== target.project) {
    console.error('Το id δεν ταιριάζει. Ακυρώθηκε: δεν σβήστηκε τίποτα.');
    process.exit(1);
  }
}

try {
  const done = await cleanupLegacy({ db, deleteField: () => FieldValue.delete() }, (line) => console.log(`  ${line}`));
  console.log(`\nΚαθαρίστηκε: ${done.documents} έγγραφα και ${done.codeFields} πεδία code.`);
} catch (err) {
  console.error(`\n${err.message}\nΞανατρέξε την ίδια εντολή: συνεχίζει από εκεί που σταμάτησε.`);
  process.exit(1);
}
process.exit(0);
