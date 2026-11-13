// Προσθέτει τα βασικά προϊόντα για τις εργασίες σε έναν οργανισμό. Τρέχει ΜΟΝΟ χειροκίνητα, καμία εγκατάσταση δεν
// τα παίρνει αυτόματα (η εφαρμογή ξεκινά άδεια). Δεν γράφει διπλά: σε είδος με ίδιο όνομα συμπληρώνει μόνο τη
// συσκευασία, αν λείπει, και δεν πειράζει τίποτε άλλο.
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//               npm run seed-products --prefix functions -- --org "<id οργανισμού>"
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run seed-products --prefix functions -- --org "<id οργανισμού>"
import './require-node.mjs';
import { FieldValue } from 'firebase-admin/firestore';
import { connect, findOrg, resolveTarget, takeOrgArg } from './target.mjs';

const { orgCollectionPath } = await import('../src/paths.ts');
const { normalizeLabel } = await import('../src/org-logic.ts');

const PRODUCTS = [
  { name: 'Χλωρίνη', packageSizeMl: 1000 },
  { name: 'Υγρό τζαμιών', packageSizeMl: 750 },
  { name: 'Υγρό δαπέδου', packageSizeMl: 1000 },
  { name: 'Απολυμαντικό WC', packageSizeMl: 750 },
];

const org = await takeOrgArg(process.argv.slice(2));
if (!org || org.rest.length > 0) {
  console.error('Χρήση: seed-products.mjs --org <id οργανισμού>');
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
const items = db.collection(orgCollectionPath(orgId, 'items'));
const existing = await items.get();

for (const product of PRODUCTS) {
  // Ίδια σύγκριση ονομάτων με τη σύνδεση: χωρίς κεφαλαία, τόνους και διπλά κενά.
  const match = existing.docs.find((doc) => normalizeLabel(String(doc.get('name') ?? '')) === normalizeLabel(product.name));
  if (match?.get('packageSizeMl')) {
    console.log(`«${product.name}»: υπάρχει ήδη με συσκευασία — δεν άλλαξε.`);
  } else if (match) {
    await match.ref.update({ packageSizeMl: product.packageSizeMl, usageActive: true });
    console.log(`«${product.name}»: προστέθηκε συσκευασία ${product.packageSizeMl} ml.`);
  } else {
    await items.add({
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
    console.log(`«${product.name}»: δημιουργήθηκε (${product.packageSizeMl} ml) στον οργανισμό ${orgId}.`);
  }
}
process.exit(0);
