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

const { dataCollectionPath } = await import('../src/paths.ts');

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

const snap = await db.collection(dataCollectionPath('accessCodes')).get();
const match = snap.docs.find((doc) => normalize(doc.get('label')) === normalize(label));
if (!match) {
  console.error(`Δεν βρέθηκε κωδικός με όνομα «${label}».`);
  process.exit(1);
}

await match.ref.update({ role });
console.log(`«${match.get('label')}» (${match.id}) → ${role}`);
