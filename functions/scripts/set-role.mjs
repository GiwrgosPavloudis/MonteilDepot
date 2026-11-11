// Ορίζει τον ρόλο ενός υπάρχοντος κωδικού (migration / διόρθωση με το χέρι).
//
//   Emulator:   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 GCLOUD_PROJECT=demo-stocktracer \
//               npm run set-role --prefix functions -- "NBAYUNGLIKOS" admin
//   Παραγωγή:   GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> GCLOUD_PROJECT=<project> \
//               npm run set-role --prefix functions -- "Όνομα" worker
//
// Το όνομα συγκρίνεται χωρίς κεφαλαία/τόνους, όπως και στη σύνδεση.
import './require-node.mjs';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const [, , label, role] = process.argv;
if (!label || !['admin', 'worker'].includes(role)) {
  console.error('Χρήση: set-role.mjs "<όνομα>" <admin|worker>');
  process.exit(1);
}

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

// Μέχρι το βήμα 9 (`--org`) ψάχνει το όνομα σε όλους τους οργανισμούς, και αρνείται όνομα που υπάρχει σε
// πολλούς. Κωδικός μόνο στο root (δεδομένα από πριν τους οργανισμούς, βλ. βήμα 8) αλλάζει εκεί.
const snap = await db.collectionGroup('accessCodes').get();
const byName = snap.docs.filter((doc) => normalize(doc.get('label')) === normalize(label));
const inOrgs = byName.filter((doc) => doc.ref.path.startsWith('organizations/'));
const matches = inOrgs.length > 0 ? inOrgs : byName;
if (matches.length === 0) {
  console.error(`Δεν βρέθηκε κωδικός με όνομα «${label}».`);
  process.exit(1);
}
if (matches.length > 1) {
  console.error(`Το όνομα «${label}» υπάρχει σε ${matches.length} οργανισμούς. Άλλαξε τον ρόλο από την εφαρμογή.`);
  process.exit(1);
}

const [match] = matches;
await match.ref.update({ role });
const orgId = match.ref.path.startsWith('organizations/') ? match.ref.parent.parent.id : null;
console.log(`«${match.get('label')}» (${match.id}${orgId ? `, ${orgId}` : ', root'}) → ${role}`);
