// Διαγραφή οργανισμού με το ίδιο το script (functions/scripts/delete-organization.mjs): αρνείται ασαφή προορισμό,
// το --dry-run δεν αγγίζει τίποτα, και η διαγραφή του Α σβήνει ό,τι είναι του Α (έγγραφα σε κάθε βάθος, και παλιά
// nameIndex, χρήστες Auth, και ορφανό με claim, αρχεία Storage) χωρίς να αγγίξει τίποτα του Β. Τα παλιά global
// orgCodes και loginAttempts δεν τα αγγίζει (τα σβήνει το cleanup-legacy).
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newOrganization } from './orgs.mjs';
import { call, passwordFor, signInWithPassword } from './helpers/auth.mjs';
import { DB, STORAGE, jobPhotoPath, orgFs, photoExists } from './paths.mjs';

const { connect } = await import('../../functions/scripts/target.mjs');

const HERE = path.dirname(fileURLToPath(import.meta.url));
mkdirSync(path.join(HERE, '.output'), { recursive: true });
const SCRIPT = path.join(HERE, '../../functions/scripts/delete-organization.mjs');
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const FIRESTORE_V1 = 'http://127.0.0.1:8180/v1';
// Το δοκιμαστικό σετ, ρητά: ποτέ το κανονικό (8080/9099/9190) ή η παραγωγή.
const TEST_ENV = {
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199',
  FIREBASE_STORAGE_EMULATOR_HOST: '127.0.0.1:9290',
  GCLOUD_PROJECT: 'demo-stocktracer',
};

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () => writeFile(path.join(HERE, '.output', 'delete-org.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures += 1; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

// ── Βοηθοί ──
const S = (v) => ({ stringValue: v });
const emailOf = (orgId, who) => `${orgId}-${who}@e2e.test`;
const ADMIN_PASSWORD = passwordFor('1234');
const WORKER_PASSWORD = passwordFor('5678');
const signIn = async (orgId, who, password) => signInWithPassword(emailOf(orgId, who), password);
const ownerPut = async (url, fields) => {
  const res = await fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`owner ${url}: ${res.status} ${await res.text()}`);
};
const exists = async (url) => (await fetch(url, { headers: OWNER })).status === 200;
const ownerUpload = async (p) => {
  const res = await fetch(`${STORAGE}?name=${encodeURIComponent(p)}`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'image/jpeg' }, body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  if (!res.ok) throw new Error(`upload ${p}: ${res.status}`);
};

/** Όλα τα έγγραφα κάτω από ένα έγγραφο, σε κάθε βάθος (και «κενά» με υποσυλλογές), με την ώρα αλλαγής τους. */
const tree = async (docUrl) => {
  const out = [];
  const ids = (await (await fetch(`${docUrl}:listCollectionIds`, { method: 'POST', headers: OWNER, body: '{}' })).json()).collectionIds ?? [];
  for (const id of ids) {
    const page = await (await fetch(`${docUrl}/${id}?pageSize=300&showMissing=true`, { headers: OWNER })).json();
    for (const doc of page.documents ?? []) {
      out.push(`${doc.name} ${doc.updateTime ?? '(κενό)'}`);
      out.push(...(await tree(`${FIRESTORE_V1}/${doc.name}`)));
    }
  }
  return out.sort();
};

const { auth } = await connect();
const usersOf = async (orgId) => {
  const uids = [];
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const user of page.users) if (user.customClaims?.orgId === orgId) uids.push(user.uid);
    pageToken = page.pageToken;
  } while (pageToken);
  return uids.sort();
};

/** Τρέχει το script. `env` αντικαθιστά/σβήνει (undefined) μεταβλητές του δοκιμαστικού σετ. */
const runScript = (args, env = {}) => {
  const merged = { ...process.env, ...TEST_ENV, ...env };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete merged[key];
  return spawnSync(process.execPath, [SCRIPT, ...args], { env: merged, encoding: 'utf8' });
};

// ── Δύο οργανισμοί με δεδομένα ──
// `legacy`: ο Α είναι «παλιός» οργανισμός, με orgCodes, πεδίο code, μετρητή αποτυχιών και nameIndex (όπως πριν το email).
// Ο Β είναι νέος: χωρίς τίποτα από αυτά.
const LEGACY_CODE = 'del-a-code';
const LEGACY_ATTEMPT = 'org_del-a';
const setupOrg = async (orgId, legacy, name) => {
  const plan = await newOrganization(name, 'Διαχειριστής', { orgId, adminEmail: emailOf(orgId, 'admin'), adminPassword: ADMIN_PASSWORD });
  const adminToken = (await signIn(orgId, 'admin', ADMIN_PASSWORD)).idToken;
  const created = await call('createAccessCode', { label: 'Εργάτης', email: emailOf(orgId, 'worker'), password: WORKER_PASSWORD, role: 'worker' }, adminToken);
  if (created.error) throw new Error(`createAccessCode ${orgId}: ${JSON.stringify(created.error)}`);
  const workerSession = await signIn(orgId, 'worker', WORKER_PASSWORD);
  const workerToken = workerSession.idToken;
  const workerUid = workerSession.localId;

  const fs = orgFs(orgId);
  await ownerPut(`${fs}/items/x`, { name: S('Χλωρίνη'), category: S('Υγρά'), unit: S('τεμ.'), status: S('none') });
  await ownerPut(`${fs}/items/x/extra/y`, { note: S('υποσυλλογή') });
  await ownerPut(`${fs}/movements/m`, { itemId: S('x'), type: S('αναφορά') });
  await ownerPut(`${fs}/jobs/j`, { workerId: S(workerUid), status: S('submitted') });
  await ownerPut(`${fs}/jobConsumables/b`, { jobId: S('j'), workerId: S(workerUid) });
  // «Κενό» έγγραφο: δεν υπάρχει, αλλά έχει υποσυλλογή.
  await ownerPut(`${fs}/locations/ghost/notes/n`, { note: S('χωρίς γονικό') });
  const photos = [jobPhotoPath(orgId, workerUid, 'j', 'checkout.jpg'), jobPhotoPath(orgId, workerUid, 'j2', 'checkout.jpg')];
  for (const p of photos) await ownerUpload(p);
  // Ορφανός χρήστης Auth με claim του οργανισμού, χωρίς έγγραφο (σαν κομμένο create-organization).
  const orphan = `${orgId}-orphan`;
  await auth.createUser({ uid: orphan });
  await auth.setCustomUserClaims(orphan, { orgId });
  if (legacy) {
    // Τα έγγραφα του παλιού μοντέλου: κωδικός οργανισμού, μετρητής αποτυχιών και nameIndex μέσα στον οργανισμό.
    await ownerPut(`${DB}/orgCodes/${LEGACY_CODE}`, { orgId: S(orgId) });
    await ownerPut(`${DB}/organizations/${orgId}?updateMask.fieldPaths=code`, { code: S(LEGACY_CODE) });
    await ownerPut(`${DB}/loginAttempts/${LEGACY_ATTEMPT}`, { failures: { integerValue: '1' }, windowStart: { integerValue: String(Date.now()) }, lockedUntil: { integerValue: '0' } });
    await ownerPut(`${fs}/nameIndex/h1`, { codeId: S(workerUid), salt: S('00'), hash: S('11') });
  }
  return { orgId, name, adminUid: plan.adminUid, adminToken, workerUid, workerToken, photos, orphan };
};

// Το `clear` του run-all αδειάζει μόνο τη Firestore: χρήστες Auth και αρχεία αυτού του σεναρίου από προηγούμενη
// εκτέλεση (ο Β δεν σβήνεται ποτέ) φεύγουν εδώ, και μόνο αυτά.
for (const orgId of ['org-del-a', 'org-del-b']) {
  for (const uid of await usersOf(orgId)) await auth.deleteUser(uid);
  const listed = await (await fetch(`${STORAGE}?prefix=${encodeURIComponent(`organizations/${orgId}/`)}`, { headers: { Authorization: 'Bearer owner' } })).json();
  for (const item of listed.items ?? []) await fetch(`${STORAGE}/${encodeURIComponent(item.name)}`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
}

const A = await setupOrg('org-del-a', true, 'ΔΟΚΙΜΗ Α – να σβηστεί');
const B = await setupOrg('org-del-b', false, 'Οργανισμός Β');
const attemptUrl = `${DB}/loginAttempts/${LEGACY_ATTEMPT}`;

const treeA0 = await tree(orgFs(A.orgId));
const treeB0 = await tree(orgFs(B.orgId));
const usersA0 = await usersOf(A.orgId);
const usersB0 = await usersOf(B.orgId);
check(
  'Setup: δεδομένα, χρήστες, αρχεία και στους δύο· ο Α με παλιά orgCodes, μετρητή και nameIndex, ο Β χωρίς',
  treeA0.length >= 8 && treeB0.length + 1 === treeA0.length && usersA0.length === 3 && usersB0.length === 3 &&
    (await photoExists(A.photos[0])) && (await photoExists(B.photos[0])) && (await exists(attemptUrl)) && (await exists(`${DB}/orgCodes/${LEGACY_CODE}`)),
  `Α: ${treeA0.length} έγγραφα, ${usersA0.length} χρήστες· Β: ${treeB0.length}, ${usersB0.length}`
);

const unchanged = async (label) => {
  const same =
    JSON.stringify(await tree(orgFs(A.orgId))) === JSON.stringify(treeA0) &&
    JSON.stringify(await usersOf(A.orgId)) === JSON.stringify(usersA0) &&
    (await exists(`${DB}/organizations/${A.orgId}`)) && (await exists(`${DB}/orgCodes/${LEGACY_CODE}`)) &&
    (await photoExists(A.photos[0])) && (await photoExists(A.photos[1]));
  check(`…${label}: τίποτα του Α δεν άλλαξε`, same);
};

// ── 1. Άρνηση ──
{
  const run = runScript([]);
  check('1. Χωρίς --org: άρνηση', run.status === 1 && run.stderr.includes('Χρήση'), run.stderr.trim());
  const unknown = runScript(['--org', 'zzzz-zzzz']);
  check('Άγνωστο id: άρνηση', unknown.status === 1 && unknown.stderr.includes('Δεν βρέθηκε οργανισμός'), unknown.stderr.trim());
  const half = runScript(['--org', A.orgId], { FIREBASE_AUTH_EMULATOR_HOST: undefined });
  check('Μόνο ο emulator της Firestore: άρνηση', half.status === 1 && half.stderr.includes('και τα δύο'), half.stderr.trim());
  const noStorage = runScript(['--org', A.orgId], { FIREBASE_STORAGE_EMULATOR_HOST: undefined });
  check('Χωρίς τον emulator του Storage: άρνηση', noStorage.status === 1 && noStorage.stderr.includes('FIREBASE_STORAGE_EMULATOR_HOST'), noStorage.stderr.trim());
  const demoProd = runScript(['--org', A.orgId], { FIRESTORE_EMULATOR_HOST: undefined, FIREBASE_AUTH_EMULATOR_HOST: undefined, FIREBASE_STORAGE_EMULATOR_HOST: undefined });
  check('Χωρίς emulators με project demo-: άρνηση (ποτέ παραγωγή)', demoProd.status === 1 && demoProd.stderr.includes('δοκιμαστικό'), demoProd.stderr.trim());
  const extra = runScript(['--org', A.orgId, '--force']);
  check('Άγνωστο όρισμα: άρνηση', extra.status === 1 && extra.stderr.includes('Χρήση'));
  await unchanged('μετά τις αρνήσεις');
}

// ── 2. --dry-run ──
{
  const run = runScript(['--org', A.orgId, '--dry-run']);
  const out = run.stdout;
  check('2. --dry-run: τελείωσε κανονικά', run.status === 0 && out.includes('--dry-run: δεν σβήστηκε τίποτα'), run.stderr.trim());
  check('…τύπωσε πρώτα τον προορισμό, με το Storage', out.startsWith('Προορισμός: emulator (Firestore 127.0.0.1:8180, Auth 127.0.0.1:9199, Storage 127.0.0.1:9290), project demo-stocktracer'));
  check('…βρήκε τον Α από το id του', out.includes(`«${A.name}» (${A.orgId})`));
  check('…σωστά πλήθη', out.includes(`Έγγραφα:        ${treeA0.length} (`) && out.includes('Χρήστες Auth:   3') && out.includes('Αρχεία Storage: 2'), out.split('\n').slice(2, 7).join(' | '));
  check('…και σε βάθος (υποσυλλογές, κενά έγγραφα)', out.includes('items 2') && out.includes('locations 2'));
  await unchanged('μετά το --dry-run');
}

// ── 3. Διαγραφή του Α ──
{
  const run = runScript(['--org', A.orgId]);
  check('3. Διαγραφή του Α: τελείωσε κανονικά', run.status === 0 && run.stdout.includes(`Σβήστηκε ο οργανισμός «${A.name}»`), (run.stderr || run.stdout).trim().slice(-300));
  check('…κανένα έγγραφο κάτω από τον Α', (await tree(orgFs(A.orgId))).length === 0);
  check('…ούτε ο ίδιος ο οργανισμός (ούτε το παλιό nameIndex του)', !(await exists(`${DB}/organizations/${A.orgId}`)) && !(await exists(`${orgFs(A.orgId)}/nameIndex/h1`)));
  check('…τα παλιά global orgCodes και loginAttempts δεν αγγίχτηκαν (τα σβήνει το cleanup-legacy)', (await exists(`${DB}/orgCodes/${LEGACY_CODE}`)) && (await exists(attemptUrl)));
  check('…κανένας χρήστης Auth του, ούτε ο ορφανός', (await usersOf(A.orgId)).length === 0 && !(await auth.getUser(A.workerUid).then(() => true, () => false)));
  check('…κανένα αρχείο του', !(await photoExists(A.photos[0])) && !(await photoExists(A.photos[1])));
  const read = await fetch(`${orgFs(A.orgId)}/items/x`, { headers: { Authorization: `Bearer ${A.workerToken}` } });
  check('…το παλιό token του Εργάτη δεν διαβάζει τίποτα', read.status === 403, String(read.status));
  const relogin = await signIn(A.orgId, 'admin', ADMIN_PASSWORD);
  check('…και ο Διαχειριστής του δεν μπορεί να συνδεθεί ξανά (ο λογαριασμός Auth έφυγε)', !relogin.idToken && Boolean(relogin.error), JSON.stringify(relogin.error ?? relogin).slice(0, 80));
}

// ── 4. Ο Β ανέγγιχτος ──
{
  check('4. Β: ίδια έγγραφα, με την ίδια ώρα αλλαγής', JSON.stringify(await tree(orgFs(B.orgId))) === JSON.stringify(treeB0));
  check('Β: ο οργανισμός του', await exists(`${DB}/organizations/${B.orgId}`));
  check('Β: ίδιοι χρήστες Auth', JSON.stringify(await usersOf(B.orgId)) === JSON.stringify(usersB0));
  check('Β: τα αρχεία του', (await photoExists(B.photos[0])) && (await photoExists(B.photos[1])));
  const token = (await signIn(B.orgId, 'admin', ADMIN_PASSWORD)).idToken ?? null;
  const read = token ? await fetch(`${orgFs(B.orgId)}/items/x`, { headers: { Authorization: `Bearer ${token}` } }) : null;
  check('Β: ο Διαχειριστής συνδέεται και διαβάζει τα είδη του', read?.status === 200, String(read?.status));
}

// ── 5. Ξανά για τον Α ──
{
  const treeB1 = await tree(orgFs(B.orgId));
  const run = runScript(['--org', A.orgId]);
  check('5. Ξανά για τον Α: «Δεν βρέθηκε οργανισμός», τίποτα δεν σβήνεται', run.status === 1 && run.stderr.includes('Δεν βρέθηκε οργανισμός'), run.stderr.trim());
  check('…και ο Β ακόμη ίδιος', JSON.stringify(await tree(orgFs(B.orgId))) === JSON.stringify(treeB1) && JSON.stringify(await usersOf(B.orgId)) === JSON.stringify(usersB0));
}

// ── 6. Οργανισμός χωρίς παλιά δεδομένα: σβήνεται κανονικά ──
{
  const dry = runScript(['--org', B.orgId, '--dry-run']);
  check('6. Β, --dry-run: βρέθηκε', dry.status === 0 && dry.stdout.includes(`«${B.name}» (${B.orgId})`) && !dry.stdout.includes('orgCodes'), (dry.stderr || dry.stdout).trim().slice(-300));
  const run = runScript(['--org', B.orgId]);
  check('Β: η διαγραφή τελείωσε', run.status === 0 && run.stdout.includes(`Σβήστηκε ο οργανισμός «${B.name}»`), (run.stderr || run.stdout).trim().slice(-300));
  check('…κανένα έγγραφο, κανένας χρήστης Auth, κανένα αρχείο', (await tree(orgFs(B.orgId))).length === 0 && !(await exists(`${DB}/organizations/${B.orgId}`)) && (await usersOf(B.orgId)).length === 0 && !(await photoExists(B.photos[0])));
}

await save();
process.exit(failures === 0 ? 0 : 1);
