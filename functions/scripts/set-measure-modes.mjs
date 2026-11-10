// Εφάπαξ: δίνει «Τρόπο μέτρησης» σε όσα αναλώσιμα δεν έχουν ακόμη. Τρέχει ΜΟΝΟ χειροκίνητα. Δεν αλλάζει
// είδος που έχει ήδη τιμή, άρα ό,τι διόρθωσε ο Διαχειριστής μένει, και μπορεί να ξανατρέξει. Θέλει Node ≥ 22.18.
//
//   Δοκιμή (δεν γράφει): προσθέστε -- --dry-run
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-stocktracer \
//               npm run set-measure-modes --prefix functions -- --dry-run
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run set-measure-modes --prefix functions -- --dry-run
import './require-node.mjs';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const { inferMeasureMode, MEASURE_LABEL, parseMeasureMode } = await import('../../src/lib/measure.ts');
const { dataCollectionPath } = await import('../src/paths.ts');


const unknown = process.argv.slice(2).filter((arg) => arg !== '--dry-run');
if (unknown.length > 0) {
  console.error(`Άγνωστο όρισμα: ${unknown.join(' ')}. Χρήση: set-measure-modes.mjs [--dry-run]`);
  process.exit(1);
}
const dryRun = process.argv.includes('--dry-run');
const BATCH_LIMIT = 400;

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
const items = await db.collection(dataCollectionPath('items')).get();

const isMachine = (doc) => doc.get('kind') === 'machine';
const pending = items.docs.filter((doc) => !isMachine(doc) && parseMeasureMode(doc.get('measureMode')) === 'liquid' && doc.get('measureMode') === undefined);
const planned = pending.map((doc) => ({
  doc,
  mode: inferMeasureMode({ name: doc.get('name'), category: doc.get('category'), packageSizeMl: doc.get('packageSizeMl') }),
}));

console.log(`${dryRun ? 'ΔΟΚΙΜΗ, δεν γράφεται τίποτα. ' : ''}Project: ${process.env.GCLOUD_PROJECT ?? '(άγνωστο)'}`);
console.log(`Είδη: ${items.size}. Μηχανήματα: ${items.docs.filter(isMachine).length}. Έχουν ήδη τιμή: ${items.size - items.docs.filter(isMachine).length - pending.length}. Θα πάρουν τιμή: ${planned.length}.`);
for (const mode of Object.keys(MEASURE_LABEL)) {
  const names = planned.filter((row) => row.mode === mode).map((row) => String(row.doc.get('name'))).sort((a, b) => a.localeCompare(b, 'el'));
  console.log(`\n${MEASURE_LABEL[mode]} (${names.length})`);
  names.forEach((name) => console.log(`  ${name}`));
}

if (!dryRun) {
  for (let start = 0; start < planned.length; start += BATCH_LIMIT) {
    const batch = db.batch();
    planned.slice(start, start + BATCH_LIMIT).forEach(({ doc, mode }) => batch.update(doc.ref, { measureMode: mode }));
    await batch.commit();
  }
  console.log(`\nΓράφτηκαν ${planned.length} είδη.`);
}
