// Εφάπαξ: ενώνει τα κομμένα ονόματα που άφησε το παλιό σφάλμα της εισαγωγής PDF. Τρέχει ΜΟΝΟ χειροκίνητα.
// Το κομμάτι σβήνεται, και το όνομα και η περιγραφή του πάνε στο κανονικό είδος. Σταματά για κάθε κομμάτι
// που έχει τιμή, μπουκάλια, «Συχνά», παραγγελία ή άλλη κίνηση εκτός από αναφορά.
//
//   Δοκιμή (δεν γράφει): προσθέστε -- --dry-run
//   Οι αναφορές στα κομμάτια σβήνονται μόνο με --delete-reports, αφού τις δεις στη δοκιμή.
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-stocktracer \
//               npm run fix-name-fragments --prefix functions -- --dry-run
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run fix-name-fragments --prefix functions -- --dry-run
import './require-node.mjs';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const { dataCollectionPath, dataDocPath } = await import('../src/paths.ts');

const FIXES = [
  { fragment: '(όξινο)', target: 'Αλατοκαθαριστικό', name: 'Αλατοκαθαριστικό (όξινο)' },
  { fragment: '(flat mop)', target: 'Επίπεδη σφουγγαρίστρα', name: 'Επίπεδη σφουγγαρίστρα (flat mop)' },
];

const args = process.argv.slice(2);
const unknown = args.filter((arg) => !['--dry-run', '--delete-reports'].includes(arg));
if (unknown.length > 0) {
  console.error(`Άγνωστο όρισμα: ${unknown.join(' ')}. Χρήση: fix-name-fragments.mjs [--dry-run] [--delete-reports]`);
  process.exit(1);
}
const dryRun = args.includes('--dry-run');
const deleteReports = args.includes('--delete-reports');

const normalize = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('el')
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();

const parts = (text) => String(text ?? '').split(' · ').map((part) => part.trim()).filter(Boolean);

// Οι στήλες του PDF ενώνονται με « · », οπότε κάθε μέρος του κομματιού συνεχίζει το αντίστοιχο του είδους.
const joinDescriptions = (target, fragment) => {
  const base = parts(target);
  parts(fragment).forEach((part, index) => {
    base[index] = base[index] ? `${base[index]} ${part}` : part;
  });
  return base.join(' · ');
};

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
const items = await db.collection(dataCollectionPath('items')).get();
const byName = (name) => items.docs.filter((doc) => normalize(doc.get('name')) === normalize(name));

console.log(`${dryRun ? 'ΔΟΚΙΜΗ, δεν γράφεται τίποτα. ' : ''}Project: ${process.env.GCLOUD_PROJECT ?? '(άγνωστο)'}. Είδη: ${items.size}.`);

let fixed = 0;
let blocked = 0;
for (const fix of FIXES) {
  const fragments = byName(fix.fragment);
  const targets = byName(fix.target);
  console.log(`\n«${fix.fragment}» → «${fix.name}»`);
  if (fragments.length === 0) {
    console.log('  Δεν υπάρχει αυτό το κομμάτι. Τίποτα να γίνει.');
    continue;
  }

  const reasons = [];
  if (fragments.length > 1) reasons.push(`υπάρχουν ${fragments.length} είδη με αυτό το όνομα`);
  if (targets.length !== 1) reasons.push(`το κανονικό είδος βρέθηκε ${targets.length} φορές, αντί για 1`);
  const [fragment] = fragments;
  const [target] = targets;
  const [price, bottles, favorites, movements] = await Promise.all([
    db.doc(dataDocPath('itemPrices', fragment.id)).get(),
    db.collection(dataCollectionPath('jobConsumables')).where('productId', '==', fragment.id).get(),
    db.collection(dataCollectionPath('userPrefs')).where('favorites', 'array-contains', fragment.id).get(),
    db.collection(dataCollectionPath('movements')).where('itemId', '==', fragment.id).get(),
  ]);
  if (price.exists) reasons.push('το κομμάτι έχει τιμή');
  if (!bottles.empty) reasons.push(`το κομμάτι έχει ${bottles.size} μπουκάλια σε εργασίες`);
  if (!favorites.empty) reasons.push(`το κομμάτι είναι στα «Συχνά» ${favorites.size} χρηστών`);
  if (fragment.get('orderedAt')) reasons.push('το κομμάτι έχει εκκρεμή παραγγελία');
  const reports = movements.docs.filter((doc) => doc.get('type') === 'αναφορά');
  const others = movements.size - reports.length;
  if (others > 0) reasons.push(`το κομμάτι έχει ${others} κινήσεις εκτός από αναφορές`);
  if (reports.length > 0 && !deleteReports) reasons.push(`το κομμάτι έχει ${reports.length} αναφορές και δεν δόθηκε --delete-reports`);

  reports.forEach((doc) => console.log(`  Αναφορά: ${doc.get('userDisplayName')}, ${doc.get('timestamp')?.toDate?.().toISOString() ?? '?'}, ${doc.get('status')} (${doc.id})`));
  if (reasons.length > 0) {
    blocked += 1;
    console.log(`  ΔΕΝ ΑΛΛΑΖΕΙ: ${reasons.join('· ')}.`);
    continue;
  }

  const description = joinDescriptions(target.get('description'), fragment.get('description'));
  console.log(`  Όνομα: «${target.get('name')}» → «${fix.name}»`);
  console.log(`  Περιγραφή: «${target.get('description') ?? ''}» → «${description}»`);
  console.log(`  Σβήνεται το είδος ${fragment.id} και ${reports.length} αναφορές.`);
  fixed += 1;
  if (dryRun) continue;

  const batch = db.batch();
  batch.update(target.ref, { name: fix.name, description, updatedAt: FieldValue.serverTimestamp(), updatedBy: 'Διόρθωση ονομάτων' });
  batch.delete(fragment.ref);
  reports.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
}

const others = items.docs.filter((doc) => String(doc.get('name') ?? '').trim().startsWith('(') && !FIXES.some((fix) => normalize(fix.fragment) === normalize(doc.get('name'))));
if (others.length > 0) {
  console.log('\nΆλλα ονόματα που αρχίζουν με παρένθεση (δεν αλλάζουν, δες τα):');
  others.forEach((doc) => console.log(`  ${doc.get('name')} (${doc.id})`));
}
console.log(`\n${dryRun ? 'Θα διορθωθούν' : 'Διορθώθηκαν'}: ${fixed}. Δεν άλλαξαν λόγω ελέγχου: ${blocked}.`);
if (blocked > 0) process.exitCode = 2;
