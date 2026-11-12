// Νέος οργανισμός με τον πρώτο του Διαχειριστή. Είναι ο μόνος τρόπος να γίνει: η εφαρμογή δεν έχει δημόσια εγγραφή.
// Ο κωδικός οργανισμού και ο 4ψήφιος του Διαχειριστή παράγονται τυχαία και τυπώνονται ΜΙΑ φορά, εδώ. Δεν γράφονται
// σε αρχείο ή log, και δεν ανακτώνται: ξεχασμένος 4ψήφιος → «Νέος κωδικός» από άλλον Διαχειριστή.
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run create-organization --prefix functions -- "Καθαρότητα ΑΕ" "Μαρία" [--dry-run]
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run create-organization --prefix functions -- "Καθαρότητα ΑΕ" "Μαρία" [--dry-run]
//
// --dry-run: τυπώνει πού και τι θα γραφτεί, χωρίς να συνδεθεί στη βάση ή στο Auth.
import './require-node.mjs';
import { resolveTarget, connect } from './target.mjs';

const { createOrganization, planOrganization } = await import('../src/create-org.ts');
const { formatOrgCode } = await import('../src/org-logic.ts');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const unknown = args.filter((arg) => arg.startsWith('--') && arg !== '--dry-run');
const [name, adminLabel] = args.filter((arg) => !arg.startsWith('--'));
if (unknown.length > 0 || !name || !adminLabel) {
  console.error('Χρήση: create-organization.mjs "<όνομα οργανισμού>" "<όνομα Διαχειριστή>" [--dry-run]');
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

if (dryRun) {
  const plan = await planOrganization({ name, adminLabel });
  console.log('\n--dry-run: δεν γράφεται τίποτα. Θα γίνονταν:');
  console.log(`  Auth: χρήστης ${plan.adminUid} με claim { orgId: "${plan.orgId}" }`);
  for (const write of plan.writes) {
    // Το hash και το salt δεν τυπώνονται, ούτε ο 4ψήφιος.
    const shown = Object.fromEntries(Object.entries(write.data).map(([key, value]) => [key, key === 'hash' || key === 'salt' ? '‹scrypt›' : value]));
    console.log(`  Firestore: ${write.path} ${JSON.stringify(shown)}`);
  }
  console.log('\nΣτην κανονική εκτέλεση τα id, ο κωδικός οργανισμού και ο 4ψήφιος παράγονται ξανά.');
  process.exit(0);
}

const { db, auth } = await connect(target);
let created;
try {
  created = await createOrganization({ db, auth }, { name, adminLabel });
} catch (err) {
  console.error(`Ο οργανισμός δεν δημιουργήθηκε: ${err.message}`);
  process.exit(1);
}

console.log(`
Δημιουργήθηκε ο οργανισμός «${created.name}» (${created.orgId}).

  Κωδικός οργανισμού:  ${formatOrgCode(created.orgCode)}
  Διαχειριστής:        ${created.adminLabel}
  4ψήφιος κωδικός:     ${created.pin}

Δώσ' τα στον Διαχειριστή. Δεν εμφανίζονται ξανά και δεν αποθηκεύονται πουθενά σε καθαρό κείμενο.`);
process.exit(0);
