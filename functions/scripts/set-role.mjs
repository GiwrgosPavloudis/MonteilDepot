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

const { dataCollectionPath, orgDocPath } = await import('../src/paths.ts');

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

// Μέχρι το βήμα 9 (`--org`) ψάχνει στα αντίγραφα του root, που έχουν το `orgId` κάθε χρήστη, και
// αλλάζει τον ρόλο στον οργανισμό του (εκεί τον διαβάζουν functions και rules) και στο αντίγραφο.
const snap = await db.collection(dataCollectionPath('accessCodes')).get();
const matches = snap.docs.filter((doc) => normalize(doc.get('label')) === normalize(label));
if (matches.length === 0) {
  console.error(`Δεν βρέθηκε κωδικός με όνομα «${label}».`);
  process.exit(1);
}
if (matches.length > 1) {
  console.error(`Το όνομα «${label}» υπάρχει σε ${matches.length} οργανισμούς. Άλλαξε τον ρόλο από την εφαρμογή.`);
  process.exit(1);
}

const [match] = matches;
const orgId = match.get('orgId');
const inOrg = typeof orgId === 'string' && orgId ? db.doc(orgDocPath(orgId, 'accessCodes', match.id)) : null;
if (inOrg && !(await inOrg.get()).exists) {
  console.error(`Ο κωδικός «${match.get('label')}» δεν υπάρχει στον οργανισμό ${orgId}.`);
  process.exit(1);
}
const batch = db.batch();
batch.update(match.ref, { role });
if (inOrg) batch.update(inOrg, { role });
await batch.commit();
console.log(`«${match.get('label')}» (${match.id}${inOrg ? `, ${orgId}` : ''}) → ${role}`);
