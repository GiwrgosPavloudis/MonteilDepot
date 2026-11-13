// Νέος οργανισμός με τον πρώτο του Διαχειριστή. Είναι ο μόνος τρόπος να γίνει: η εφαρμογή δεν έχει δημόσια εγγραφή.
// Ο Διαχειριστής συνδέεται με email + κωδικό (Firebase Auth). Ο κωδικός δεν τυπώνεται, δεν γράφεται σε αρχείο ή log
// και δεν αποθηκεύεται από εμάς: τον κρατά μόνο το Auth. Ξεχασμένος κωδικός → «Νέος κωδικός» από άλλον Διαχειριστή.
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run create-organization --prefix functions -- --org "Καθαρότητα ΑΕ" --name "Μαρία" \
//               --email maria@example.com [--password <κωδικός>] [--dry-run]
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run create-organization --prefix functions -- --org ... --name ... --email ... [--dry-run]
//
// Χωρίς --password ζητείται από το πληκτρολόγιο, χωρίς echo (προτιμήστε το: το --password μένει στο ιστορικό
// του shell). --dry-run: τυπώνει πού και τι θα γραφτεί, χωρίς να συνδεθεί στη βάση ή στο Auth.
import './require-node.mjs';
import { resolveTarget, connect } from './target.mjs';

const { createOrganization, planOrganization } = await import('../src/create-org.ts');
const { MIN_PASSWORD_LENGTH } = await import('../src/org-logic.ts');

const USAGE =
  'Χρήση: create-organization.mjs --org "<όνομα οργανισμού>" --name "<όνομα Διαχειριστή>" --email <email> [--password <κωδικός>] [--dry-run]';

const args = process.argv.slice(2);
const options = { '--org': undefined, '--name': undefined, '--email': undefined, '--password': undefined };
let dryRun = false;
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--dry-run') dryRun = true;
  else if (arg in options && options[arg] === undefined && args[i + 1] !== undefined) options[arg] = args[(i += 1)];
  else {
    console.error(USAGE);
    process.exit(1);
  }
}
const { '--org': name, '--name': adminLabel, '--email': adminEmail } = options;
if (!name || !adminLabel || !adminEmail) {
  console.error(USAGE);
  process.exit(1);
}

/** Κωδικός από το πληκτρολόγιο, χωρίς echo. */
const askPassword = (prompt) =>
  new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) return reject(new Error('Χωρίς --password χρειάζεται τερματικό για να πληκτρολογηθεί ο κωδικός.'));
    stdout.write(prompt);
    let typed = '';
    const done = (fn, value) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
      fn(value);
    };
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n') return done(resolve, typed);
        if (char === '\u0003') return done(reject, new Error('Ακυρώθηκε.'));
        if (char === '\u007f' || char === '\b') typed = typed.slice(0, -1);
        else typed += char;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });

let target;
try {
  target = resolveTarget();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
console.log(`Προορισμός: ${target.description}`);

if (dryRun) {
  let plan;
  try {
    // Ο κωδικός δεν χρειάζεται εδώ: ελέγχεται μόνο αν δόθηκε, και δεν τυπώνεται ποτέ.
    plan = planOrganization({ name, adminLabel, adminEmail, adminPassword: options['--password'] });
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log('\n--dry-run: δεν γράφεται τίποτα. Θα γίνονταν:');
  console.log(`  Auth: χρήστης ${plan.adminEmail} (displayName «${plan.adminLabel}») με claim { orgId: "${plan.orgId}" } και κωδικό της επιλογής σας`);
  for (const write of plan.writes) console.log(`  Firestore: ${write.path} ${JSON.stringify(write.data)}`);
  console.log('\nΣτην κανονική εκτέλεση το id του οργανισμού και το uid παράγονται ξανά.');
  process.exit(0);
}

let adminPassword = options['--password'];
try {
  if (adminPassword === undefined) {
    adminPassword = await askPassword(`Κωδικός Διαχειριστή (τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες): `);
    if (adminPassword !== (await askPassword('Ξανά ο κωδικός: '))) throw new Error('Οι κωδικοί δεν ταιριάζουν.');
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const { db, auth } = await connect(target);
let created;
try {
  created = await createOrganization({ db, auth }, { name, adminLabel, adminEmail, adminPassword });
} catch (err) {
  console.error(`Ο οργανισμός δεν δημιουργήθηκε: ${err.message}`);
  process.exit(1);
}

console.log(`
Δημιουργήθηκε ο οργανισμός «${created.name}» (${created.orgId}).

  Διαχειριστής:  ${created.adminLabel}
  Email:         ${created.adminEmail}

Ο κωδικός δεν εμφανίζεται και δεν αποθηκεύεται πουθενά από εμάς.`);
process.exit(0);
