// Προσθέτει τα βασικά προϊόντα για τις εργασίες. Τρέχει ΜΟΝΟ χειροκίνητα, καμία εγκατάσταση δεν τα
// παίρνει αυτόματα (η εφαρμογή ξεκινά άδεια). Δεν γράφει διπλά: σε είδος με ίδιο όνομα συμπληρώνει
// μόνο τη συσκευασία, αν λείπει, και δεν πειράζει τίποτε άλλο.
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-stocktracer \
//               npm run seed-products --prefix functions
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run seed-products --prefix functions
import './require-node.mjs';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const { dataCollectionPath } = await import('../src/paths.ts');

const PRODUCTS = [
  { name: 'Χλωρίνη', packageSizeMl: 1000 },
  { name: 'Υγρό τζαμιών', packageSizeMl: 750 },
  { name: 'Υγρό δαπέδου', packageSizeMl: 1000 },
  { name: 'Απολυμαντικό WC', packageSizeMl: 750 },
];

const normalize = (value) =>
  String(value)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('el')
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();

initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();
const existing = await db.collection(dataCollectionPath('items')).get();

for (const product of PRODUCTS) {
  const match = existing.docs.find((doc) => normalize(doc.get('name')) === normalize(product.name));
  if (match?.get('packageSizeMl')) {
    console.log(`«${product.name}»: υπάρχει ήδη με συσκευασία — δεν άλλαξε.`);
  } else if (match) {
    await match.ref.update({ packageSizeMl: product.packageSizeMl, usageActive: true });
    console.log(`«${product.name}»: προστέθηκε συσκευασία ${product.packageSizeMl} ml.`);
  } else {
    await db.collection(dataCollectionPath('items')).add({
      ...product,
      usageActive: true,
      category: 'Υγρά',
      kind: 'consumable',
      unit: 'τεμ.',
      quantity: 0,
      minQuantity: 0,
      location: 'Κεντρική αποθήκη',
      status: 'none',
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: 'Αρχικά προϊόντα',
    });
    console.log(`«${product.name}»: δημιουργήθηκε (${product.packageSizeMl} ml).`);
  }
}
