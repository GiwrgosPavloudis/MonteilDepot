// Απομόνωση οργανισμών στα rules (Firestore και Storage), με απευθείας κλήσεις API, χωρίς UI.
// Δύο οργανισμοί Α και Β, με Διαχειριστή και Εργάτη ο καθένας. Ο Διαχειριστής φτιάχνεται όπως από το script, ο
// Εργάτης από τη callable createAccessCode, και όλοι συνδέονται με email + κωδικό (helpers/auth.mjs). Τα πλαστά
// token (tokenFor) μένουν μόνο για τις επιθέσεις με πλαστά claims.
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { newOrganization } from './orgs.mjs';
import { COMMIT, DB, STORAGE, jobPhotoPath, orgDocs, orgFs } from './paths.mjs';
import { call, passwordFor, signInWithPassword } from './helpers/auth.mjs';

const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const AUTH = 'http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key';
const A = 'org-iso-a';
const B = 'org-iso-b';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const section = (title) => results.push(`— ${title} —`);
const save = () => writeFile(new URL('./.output/org-isolation.txt', import.meta.url), `${results.join('\n')}\n\n${results.filter((r) => !r.startsWith('—')).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures += 1; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

// ── Βοηθοί ──
const S = (v) => ({ stringValue: v });
const I = (v) => ({ integerValue: String(v) });
const D = (v) => ({ doubleValue: v });
const NULL = { nullValue: null };
const NOW = { timestampValue: new Date().toISOString() };
const rand = () => Math.random().toString(36).slice(2, 8);
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());

/** Custom token του emulator (δέχεται ανυπόγραφα), με ή χωρίς claim οργανισμού. */
const tokenFor = async (uid, claims) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const custom = `${part({ alg: 'none', typ: 'JWT' })}.${part({ iss: 'firebase-auth-emulator@example.com', sub: 'firebase-auth-emulator@example.com', aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 3600, uid, claims })}.`;
  const body = await (await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }) })).json();
  if (!body.idToken) throw new Error(`token ${uid}: ${JSON.stringify(body)}`);
  return body.idToken;
};

const ownerPut = async (url, fields) => {
  const res = await fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`owner ${url}: ${res.status} ${await res.text()}`);
};

const PASSWORD = passwordFor('iso');
const founders = {};

/** Χρήστης του οργανισμού: τον φτιάχνει ο Διαχειριστής του (createAccessCode) και συνδέεται με email + κωδικό. */
const member = async (org, role, label) => {
  const email = `${org}-${role}-${rand()}@e2e.test`;
  const created = await call('createAccessCode', { label, email, password: PASSWORD, role }, founders[org].token);
  if (created.error) throw new Error(`createAccessCode ${label}: ${created.error.message}`);
  const session = await signInWithPassword(email, PASSWORD);
  return { uid: session.localId, label, org, role, token: session.idToken };
};

const headers = (user) => ({ Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' });
const send = async (user, method, url, body) =>
  (await fetch(url, { method, headers: user ? headers(user) : { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).status;
const getDoc = (user, url) => send(user, 'GET', url);
const create = (user, base, coll, id, fields) => send(user, 'POST', `${base}/${coll}?documentId=${encodeURIComponent(id)}`, { fields });
const update = (user, url, fields) =>
  send(user, 'PATCH', `${url}?${Object.keys(fields).map((f) => `updateMask.fieldPaths=${f}`).join('&')}&currentDocument.exists=true`, { fields });
const remove = (user, url) => send(user, 'DELETE', url);
const commit = (user, writes) => send(user, 'POST', `${COMMIT}`, { writes });
const query = (user, parent, from, where) =>
  send(user, 'POST', `${parent}:runQuery`, { structuredQuery: { from: [from], ...(where ? { where } : {}) } });
const mine = (user) => ({ fieldFilter: { field: { fieldPath: 'workerId' }, op: 'EQUAL', value: S(user.uid) } });

// Storage: όπως ο client, με «Firebase <token>».
const photoUrl = (p) => `${STORAGE}/${encodeURIComponent(p)}`;
const storageAuth = (user) => (user ? { Authorization: `Firebase ${user.token}` } : {});
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);
const upload = async (user, p) =>
  (await fetch(`${STORAGE}?name=${encodeURIComponent(p)}`, { method: 'POST', headers: { ...storageAuth(user), 'Content-Type': 'image/jpeg' }, body: JPEG })).status;
const download = async (user, p) => (await fetch(`${photoUrl(p)}?alt=media`, { headers: storageAuth(user) })).status;
// Τα rules της λίστας εφαρμόζονται στον φάκελο της εργασίας, με delimiter όπως στο SDK (`list()`).
const listPhotos = async (user, org, uid, jobId) =>
  (await fetch(`${STORAGE}?prefix=${encodeURIComponent(jobPhotoPath(org, uid, jobId, ''))}&delimiter=%2F`, { headers: storageAuth(user) })).status;
const setMetadata = async (user, p) =>
  (await fetch(photoUrl(p), { method: 'PATCH', headers: { ...storageAuth(user), 'Content-Type': 'application/json' }, body: JSON.stringify({ customMetadata: { x: 'y' } }) })).status;
const deletePhoto = async (user, p) => (await fetch(photoUrl(p), { method: 'DELETE', headers: storageAuth(user) })).status;

// ── Setup ──
// Οι οργανισμοί και οι πρώτοι Διαχειριστές τους: με τη λογική του script (orgs.mjs).
const founder = async (org, name, label) => {
  const email = `${org}-admin@e2e.test`;
  const plan = await newOrganization(name, label, { orgId: org, adminEmail: email, adminPassword: PASSWORD });
  const session = await signInWithPassword(email, PASSWORD);
  founders[org] = { uid: plan.adminUid, label, org, role: 'admin', token: session.idToken };
  return founders[org];
};
const aAdmin = await founder(A, 'Α', 'Άλφα Διαχειριστής');
const aWorker = await member(A, 'worker', 'Άλφα Εργάτης');
const bAdmin = await founder(B, 'Β', 'Βήτα Διαχειριστής');
const bWorker = await member(B, 'worker', 'Βήτα Εργάτης');
check('Setup: το token έχει το claim του οργανισμού', decode(aWorker.token).orgId === A && decode(bWorker.token).orgId === B);

// Ένα έγγραφο σε κάθε συλλογή του Β: ο στόχος για get/update/delete. Το `own` είναι το id που θα
// έδινε ο ίδιος ο επιτιθέμενος (π.χ. «το δικό μου» accessCodes/{uid} στον Β, για να μπει στον οργανισμό).
const B_ITEM = 'b-item';
const B_JOB = 'b-job';
const B_LOC = 'b-loc';
const TARGETS = {
  items: { id: B_ITEM, fields: { name: S('Υγρό Β'), category: S('Υγρά'), unit: S('τεμ.'), status: S('none'), kind: S('consumable'), quantity: I(3) }, patch: { name: S('Άλλαξε') } },
  movements: { id: 'b-mov', fields: { itemId: S(B_ITEM), type: S('αναφορά'), status: S('out'), previousStatus: S('none'), userId: S(bWorker.uid), timestamp: NOW }, patch: { undone: { booleanValue: true } } },
  locations: { id: B_LOC, fields: { name: S('Έργο Β'), address: S(''), active: { booleanValue: true }, createdBy: S(bAdmin.uid) }, patch: { address: S('Κάπου') } },
  locationStats: { id: B_LOC, fields: { products: { mapValue: { fields: {} } } }, patch: { products: { mapValue: { fields: {} } } } },
  jobs: { id: B_JOB, fields: { locationId: S(B_LOC), locationName: S('Έργο Β'), locationAddress: S(''), workerId: S(bWorker.uid), workerName: S(bWorker.label), status: S('in_progress'), createdAt: NOW, checkinAt: NOW }, patch: { status: S('submitted') } },
  jobConsumables: { id: 'b-bottle', fields: { jobId: S(B_JOB), workerId: S(bWorker.uid), locationId: S(B_LOC), productId: S(B_ITEM), productName: S('Υγρό Β'), packageSizeSnapshot: I(750), remainingFraction: NULL, consumedAmount: NULL }, patch: { remainingFraction: D(0.5), consumedAmount: D(375) } },
  itemPrices: { id: B_ITEM, fields: { price: D(2.5) }, patch: { price: D(0.01) } },
  jobCosts: { id: B_JOB, fields: { costTotal: D(3), uncosted: I(0) }, patch: { costTotal: D(0) } },
  accessCodes: { id: bWorker.uid, own: true, fields: null, patch: { role: S('admin') } },
  userPrefs: { id: bWorker.uid, own: true, fields: { favorites: { arrayValue: { values: [S(B_ITEM)] } } }, patch: { favorites: { arrayValue: { values: [] } } } },
  notificationSettings: { id: bAdmin.uid, own: true, fields: { email: S('b@example.com') }, patch: { email: S('a@example.com') } },
};
for (const [coll, target] of Object.entries(TARGETS)) {
  if (target.fields) await ownerPut(`${orgFs(B)}/${coll}/${target.id}`, target.fields);
}

// ── 1. Κάθε συλλογή του οργανισμού έχει δοκιμή ──
section('Οι συλλογές του οργανισμού, από τα firestore.rules');
const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const orgBlock = rules.slice(rules.indexOf('match /organizations/{orgId} {'));
const ruled = [...orgBlock.matchAll(/^ {6}match \/(\w+)\/\{/gm)].map((m) => m[1]).sort();
const tested = Object.keys(TARGETS).sort();
check(`Κάθε συλλογή στα rules έχει δοκιμή (${ruled.length})`, ruled.length > 0 && ruled.every((c) => tested.includes(c)), `χωρίς δοκιμή: ${ruled.filter((c) => !tested.includes(c)).join(', ') || '—'}`);
check('Καμία δοκιμή για συλλογή που δεν υπάρχει στα rules', tested.every((c) => ruled.includes(c)), tested.filter((c) => !ruled.includes(c)).join(', '));

// ── 2. Ο Α στον Β: όλα 403 ──
const attackers = [['Διαχειριστής Α', aAdmin], ['Εργάτης Α', aWorker]];
for (const [who, user] of attackers) {
  section(`${who} → οργανισμός Β`);
  check('organizations/Β: get', (await getDoc(user, `${DB}/organizations/${B}`)) === 403);
  check('organizations/Β: update', (await update(user, `${DB}/organizations/${B}`, { active: { booleanValue: false } })) === 403);
  check('organizations/Β: delete', (await remove(user, `${DB}/organizations/${B}`)) === 403);
  check('orgCodes: get', (await getDoc(user, `${DB}/orgCodes/${B}-code`)) === 403);
  for (const [coll, target] of Object.entries(TARGETS)) {
    const url = `${orgFs(B)}/${coll}/${target.id}`;
    const newId = target.own ? user.uid : `x-${rand()}`;
    const fields = target.fields ?? { label: S(user.label), role: S('admin'), orgId: S(B) };
    const statuses = {
      get: await getDoc(user, url),
      list: await getDoc(user, `${orgFs(B)}/${coll}`),
      create: await create(user, orgFs(B), coll, newId, coll === 'userPrefs' ? { favorites: { arrayValue: { values: [] } } } : fields),
      update: await update(user, url, target.patch),
      delete: await remove(user, url),
      runQuery: await query(user, orgFs(B), { collectionId: coll }),
      'runQuery (workerId = εγώ)': await query(user, orgFs(B), { collectionId: coll }, mine(user)),
      collectionGroup: await query(user, DB, { collectionId: coll, allDescendants: true }),
      'collectionGroup (workerId = εγώ)': await query(user, DB, { collectionId: coll, allDescendants: true }, mine(user)),
    };
    const leaked = Object.entries(statuses).filter(([, status]) => status !== 403);
    check(`${coll}: ${Object.keys(statuses).join(', ')} → 403`, leaked.length === 0, leaked.map(([op, status]) => `${op} ${status}`).join(', '));
  }
}
// Τίποτα δεν άλλαξε στον Β.
const bItem = await (await fetch(`${orgFs(B)}/items/${B_ITEM}`, { headers: OWNER })).json();
const bCode = await (await fetch(`${orgFs(B)}/accessCodes/${bWorker.uid}`, { headers: OWNER })).json();
const intruders = await Promise.all([aAdmin, aWorker].map(async (u) => (await fetch(`${orgFs(B)}/accessCodes/${u.uid}`, { headers: OWNER })).status));
check('Ο Β έμεινε ανέπαφος (είδος, ρόλος, κανένας νέος κωδικός)', bItem.fields?.name?.stringValue === 'Υγρό Β' && bCode.fields?.role?.stringValue === 'worker' && intruders.every((s) => s === 404), `${bItem.fields?.name?.stringValue}, ${bCode.fields?.role?.stringValue}, ${intruders}`);

// ── 3. Μέσα στον Α: ό,τι επιτρέπουν τα rules ──
section('Μέσα στον Α');
check('Διαχειριστής: διαβάζει τον οργανισμό του', (await getDoc(aAdmin, `${DB}/organizations/${A}`)) === 200);
check('Εργάτης: διαβάζει τον οργανισμό του', (await getDoc(aWorker, `${DB}/organizations/${A}`)) === 200);
check('Εργάτης: δεν αλλάζει τον οργανισμό του', (await update(aWorker, `${DB}/organizations/${A}`, { active: { booleanValue: false } })) === 403);
check('Διαχειριστής: δεν αλλάζει τον οργανισμό του (μόνο server)', (await update(aAdmin, `${DB}/organizations/${A}`, { name: S('Άλλο') })) === 403);
check('orgCodes του Α: 403 και για τον Διαχειριστή', (await getDoc(aAdmin, `${DB}/orgCodes/${A}-code`)) === 403);

const A_ITEM = `a-item-${rand()}`;
check('Διαχειριστής: νέο είδος', (await create(aAdmin, orgFs(A), 'items', A_ITEM, { name: S('Υγρό Α'), category: S('Υγρά'), unit: S('τεμ.'), status: S('none'), kind: S('consumable'), quantity: I(2) })) === 200);
check('Εργάτης: βλέπει τα είδη', (await getDoc(aWorker, `${orgFs(A)}/items`)) === 200);
check('Εργάτης: δεν φτιάχνει είδος', (await create(aWorker, orgFs(A), 'items', `w-${rand()}`, { name: S('x'), status: S('none') })) === 403);
check('Εργάτης: δεν αλλάζει όνομα είδους', (await update(aWorker, `${orgFs(A)}/items/${A_ITEM}`, { name: S('x') })) === 403);

const movId = `rep-${rand()}`;
const itemName = `${orgDocs(A)}/items/${A_ITEM}`;
check('Εργάτης: αναφορά «Τελείωσε» (είδος + κίνηση)', (await commit(aWorker, [
  { update: { name: itemName, fields: { status: S('out'), statusBy: S(aWorker.label), statusReportId: S(movId), updatedBy: S(aWorker.label) } },
    updateMask: { fieldPaths: ['status', 'statusBy', 'statusReportId', 'updatedBy'] },
    updateTransforms: [{ fieldPath: 'statusAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
  { update: { name: `${orgDocs(A)}/movements/${movId}`, fields: { itemId: S(A_ITEM), itemName: S('Υγρό Α'), type: S('αναφορά'), amount: { integerValue: '0' }, quantityBefore: { integerValue: '1' }, quantityAfter: { integerValue: '1' }, status: S('out'), previousStatus: S('none'), userId: S(aWorker.uid), userDisplayName: S(aWorker.label) } },
    currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
])) === 200);
check('Εργάτης: αναφορά με «Το δήλωσε» άλλου → 403', (await commit(aWorker, [
  { update: { name: itemName, fields: { status: S('low'), statusBy: S('Κάποιος'), statusReportId: S(`f-${rand()}`) } }, updateMask: { fieldPaths: ['status', 'statusBy', 'statusReportId'] },
    updateTransforms: [{ fieldPath: 'statusAt', setToServerValue: 'REQUEST_TIME' }] },
])) === 403);
check('Εργάτης: αναίρεση της δικής του αναφοράς', (await commit(aWorker, [
  { update: { name: itemName, fields: { status: S('none'), updatedBy: S(aWorker.label) } }, updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId', 'updatedBy'] },
    updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
  { update: { name: `${orgDocs(A)}/movements/${movId}`, fields: { undone: { booleanValue: true } } }, updateMask: { fieldPaths: ['undone'] } },
])) === 200);
check('Διαχειριστής: διαβάζει το Ιστορικό', (await getDoc(aAdmin, `${orgFs(A)}/movements`)) === 200);
check('Εργάτης: δεν διαβάζει το Ιστορικό', (await getDoc(aWorker, `${orgFs(A)}/movements`)) === 403);

const A_LOC = `a-loc-${rand()}`;
const A_JOB = `a-job-${rand()}`;
const A_BOTTLE = `a-bottle-${rand()}`;
check('Εργάτης: νέο έργο μόνο με όνομα', (await create(aWorker, orgFs(A), 'locations', A_LOC, { name: S('Έργο Α'), address: S(''), active: { booleanValue: true }, createdBy: S(aWorker.uid) })) === 200);
check('Διαχειριστής: Απενεργοποίηση έργου (update active)', (await update(aAdmin, `${orgFs(A)}/locations/${A_LOC}`, { active: { booleanValue: false } })) === 200);
check('Διαχειριστής: ΔΕΝ σβήνει έργο από τον client (μόνο η callable deleteLocation)', (await remove(aAdmin, `${orgFs(A)}/locations/${A_LOC}`)) === 403);
check('Εργάτης: δεν σβήνει έργο', (await remove(aWorker, `${orgFs(A)}/locations/${A_LOC}`)) === 403);
check('…και το έργο υπάρχει ακόμη', (await getDoc(aAdmin, `${orgFs(A)}/locations/${A_LOC}`)) === 200);
await update(aAdmin, `${orgFs(A)}/locations/${A_LOC}`, { active: { booleanValue: true } });
{
  // Όρια κειμένων (SEC4 §4): όνομα έργου ≤ 80, διεύθυνση ≤ 200, productName ≤ 120 και string.
  const jobAndBottle = (jobId, bottleId, { locationName = 'Έργο Α', locationAddress = S(''), productName = S('Υγρό Α') } = {}) => [
    { update: { name: `${orgDocs(A)}/jobs/${jobId}`, fields: { locationId: S(A_LOC), locationName: S(locationName), locationAddress, workerId: S(aWorker.uid), workerName: S(aWorker.label), status: S('in_progress') } },
      currentDocument: { exists: false },
      updateTransforms: ['createdAt', 'checkinAt', 'updatedAt'].map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) },
    { update: { name: `${orgDocs(A)}/jobConsumables/${bottleId}`, fields: { jobId: S(jobId), workerId: S(aWorker.uid), locationId: S(A_LOC), productId: S(A_ITEM), productName, packageSizeSnapshot: I(750), remainingFraction: NULL, consumedAmount: NULL } },
      currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] },
  ];
  const n = rand();
  check('jobs: locationName 81 χαρακτήρες → 403', (await commit(aWorker, jobAndBottle(`neg-job-1-${n}`, `neg-b-1-${n}`, { locationName: 'x'.repeat(81) }))) === 403);
  check('jobs: locationAddress 201 χαρακτήρες → 403', (await commit(aWorker, jobAndBottle(`neg-job-2-${n}`, `neg-b-2-${n}`, { locationAddress: S('x'.repeat(201)) }))) === 403);
  check('jobConsumables: productName 121 χαρακτήρες → 403', (await commit(aWorker, jobAndBottle(`neg-job-3-${n}`, `neg-b-3-${n}`, { productName: S('x'.repeat(121)) }))) === 403);
  check('jobConsumables: productName όχι string → 403', (await commit(aWorker, jobAndBottle(`neg-job-4-${n}`, `neg-b-4-${n}`, { productName: I(5) }))) === 403);
}
check('Εργάτης: εργασία στο όνομά του + μπουκάλι, σε ένα batch', (await commit(aWorker, [
  { update: { name: `${orgDocs(A)}/jobs/${A_JOB}`, fields: { locationId: S(A_LOC), locationName: S('Έργο Α'), locationAddress: S(''), workerId: S(aWorker.uid), workerName: S(aWorker.label), status: S('in_progress') } },
    currentDocument: { exists: false },
    updateTransforms: ['createdAt', 'checkinAt', 'updatedAt'].map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) },
  { update: { name: `${orgDocs(A)}/jobConsumables/${A_BOTTLE}`, fields: { jobId: S(A_JOB), workerId: S(aWorker.uid), locationId: S(A_LOC), productId: S(A_ITEM), productName: S('Υγρό Α'), packageSizeSnapshot: I(750), remainingFraction: NULL, consumedAmount: NULL } },
    currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] },
])) === 200);
check('Εργάτης: «½» στο μπουκάλι του', (await update(aWorker, `${orgFs(A)}/jobConsumables/${A_BOTTLE}`, { remainingFraction: D(0.5), consumedAmount: D(375) })) === 200);
check('Εργάτης: βλέπει τις δικές του εργασίες (ερώτημα με workerId)', (await query(aWorker, orgFs(A), { collectionId: 'jobs' }, mine(aWorker))) === 200);
check('Εργάτης: όχι όλες τις εργασίες', (await query(aWorker, orgFs(A), { collectionId: 'jobs' })) === 403);
check('Διαχειριστής: όλες τις εργασίες', (await query(aAdmin, orgFs(A), { collectionId: 'jobs' })) === 200);
await ownerPut(`${orgFs(A)}/locationStats/${A_LOC}`, { products: { mapValue: { fields: {} } } });
check('Εργάτης: βλέπει το locationStats', (await getDoc(aWorker, `${orgFs(A)}/locationStats/${A_LOC}`)) === 200);
check('Εργάτης: δεν γράφει στο locationStats', (await update(aWorker, `${orgFs(A)}/locationStats/${A_LOC}`, { products: { mapValue: { fields: {} } } })) === 403);

check('Διαχειριστής: τιμή είδους', (await create(aAdmin, orgFs(A), 'itemPrices', A_ITEM, { price: D(4.2) })) === 200);
check('Εργάτης: δεν βλέπει τιμές', (await getDoc(aWorker, `${orgFs(A)}/itemPrices/${A_ITEM}`)) === 403);
await ownerPut(`${orgFs(A)}/jobCosts/${A_JOB}`, { costTotal: D(1), uncosted: I(0) });
check('Διαχειριστής: διαβάζει κόστος εργασίας', (await getDoc(aAdmin, `${orgFs(A)}/jobCosts/${A_JOB}`)) === 200);
check('Εργάτης: δεν διαβάζει κόστος εργασίας', (await getDoc(aWorker, `${orgFs(A)}/jobCosts/${A_JOB}`)) === 403);

check('Εργάτης: ο δικός του κωδικός', (await getDoc(aWorker, `${orgFs(A)}/accessCodes/${aWorker.uid}`)) === 200);
check('Εργάτης: όχι τη λίστα κωδικών', (await getDoc(aWorker, `${orgFs(A)}/accessCodes`)) === 403);
check('Εργάτης: δεν γράφει στον κωδικό του', (await update(aWorker, `${orgFs(A)}/accessCodes/${aWorker.uid}`, { role: S('admin') })) === 403);
check('Διαχειριστής: τη λίστα κωδικών', (await getDoc(aAdmin, `${orgFs(A)}/accessCodes`)) === 200);
check('Εργάτης: δικά του «Συχνά»', (await create(aWorker, orgFs(A), 'userPrefs', aWorker.uid, { favorites: { arrayValue: { values: [S(A_ITEM)] } } })) === 200);
check('Εργάτης: όχι «Συχνά» άλλου', (await create(aWorker, orgFs(A), 'userPrefs', aAdmin.uid, { favorites: { arrayValue: { values: [] } } })) === 403);
check('Διαχειριστής: δικές του ρυθμίσεις ειδοποιήσεων', (await create(aAdmin, orgFs(A), 'notificationSettings', aAdmin.uid, { email: S('a@example.com') })) === 200);
check('Εργάτης: όχι ρυθμίσεις ειδοποιήσεων', (await create(aWorker, orgFs(A), 'notificationSettings', aWorker.uid, { email: S('w@example.com') })) === 403);

// ── 4. Storage ──
section('Storage');
const bPhoto = jobPhotoPath(B, bWorker.uid, B_JOB, 'checkout.jpg');
const aPhoto = jobPhotoPath(A, aWorker.uid, A_JOB, 'checkout.jpg');
check('Β: ο Εργάτης ανεβάζει στον φάκελό του', (await upload(bWorker, bPhoto)) === 200);
check('Β: ο Διαχειριστής βλέπει τη λίστα του Εργάτη του', (await listPhotos(bAdmin, B, bWorker.uid, B_JOB)) === 200);
check('Α: ο Εργάτης ανεβάζει στον φάκελό του',(await upload(aWorker, aPhoto)) === 200);
check('Α: ο Εργάτης βλέπει τη δική του', (await download(aWorker, aPhoto)) === 200);
check('Α: ο Διαχειριστής βλέπει του Εργάτη του', (await download(aAdmin, aPhoto)) === 200);
check('Α: ο Διαχειριστής βλέπει τη λίστα του οργανισμού του', (await listPhotos(aAdmin, A, aWorker.uid, A_JOB)) === 200);
check('Α: ο Εργάτης βλέπει τη λίστα του φακέλου του', (await listPhotos(aWorker, A, aWorker.uid, A_JOB)) === 200);
check('Α: ο Εργάτης όχι τη λίστα άλλου', (await listPhotos(aWorker, A, aAdmin.uid, A_JOB)) === 403);
check('Α: ο Εργάτης δεν γράφει σε φάκελο άλλου', (await upload(aWorker, jobPhotoPath(A, aAdmin.uid, A_JOB, 'x.jpg'))) === 403);
check('Α: κανείς δεν σβήνει (ούτε ο ίδιος)', (await deletePhoto(aWorker, aPhoto)) === 403 && (await deletePhoto(aAdmin, aPhoto)) === 403);
check('Α: ο Διαχειριστής δεν γράφει στον φάκελο του Εργάτη', (await upload(aAdmin, jobPhotoPath(A, aWorker.uid, A_JOB, 'y.jpg'))) === 403);
// Η εργασία κρατά τη διαδρομή της φωτογραφίας, και μόνο τη δική της.
const jobUrl = `${orgFs(A)}/jobs/${A_JOB}`;
check('Εργασία: όχι διαδρομή άλλου οργανισμού', (await update(aWorker, jobUrl, { checkoutPhotoPath: S(jobPhotoPath(B, aWorker.uid, A_JOB, 'checkout.jpg')) })) === 403);
check('Εργασία: όχι διαδρομή άλλης εργασίας', (await update(aWorker, jobUrl, { checkoutPhotoPath: S(jobPhotoPath(A, aWorker.uid, 'other', 'checkout.jpg')) })) === 403);
check('Εργασία: όχι παλιά διαδρομή στο root', (await update(aWorker, jobUrl, { checkoutPhotoPath: S(`jobPhotos/${aWorker.uid}/${A_JOB}/checkout.jpg`) })) === 403);
check('Εργασία: όχι download URL', (await update(aWorker, jobUrl, { checkoutPhotoUrl: S('https://example.com/x.jpg') })) === 403);
check('Εργασία: η δική της διαδρομή', (await update(aWorker, jobUrl, { checkoutPhotoPath: S(aPhoto), photoPending: { booleanValue: false } })) === 200);
// Προϊόντα ανάθεσης: μόνο ο Διαχειριστής τα ορίζει και τα αλλάζει, όσο η εργασία είναι «assigned».
section('Firestore: assignedProducts');
{
  const line = (n) => ({ mapValue: { fields: { productId: S(`p${n}`), productName: S(`Προϊόν ${n}`), count: I(2), sizeMl: I(1000) } } });
  const list = (n) => ({ arrayValue: { values: Array.from({ length: n }, (_, i) => line(i)) } });
  const base = { locationId: S(A_LOC), locationName: S('Έργο Α'), locationAddress: S(''), workerId: S(aWorker.uid), workerName: S(aWorker.label), status: S('assigned'), createdAt: NOW };
  const id = (tag) => `a-assigned-${tag}-${Math.random().toString(36).slice(2, 8)}`;
  const orgBase = orgFs(A);
  check('Διαχειριστής: ανάθεση με προϊόντα → 200', (await create(aAdmin, orgBase, 'jobs', id('ok'), { ...base, assignedProducts: list(3) })) === 200);
  check('Διαχειριστής: ανάθεση χωρίς προϊόντα → 200', (await create(aAdmin, orgBase, 'jobs', id('none'), base)) === 200);
  check('Διαχειριστής: 21 προϊόντα → 403', (await create(aAdmin, orgBase, 'jobs', id('big'), { ...base, assignedProducts: list(21) })) === 403);
  check('Διαχειριστής: assignedProducts όχι λίστα → 403', (await create(aAdmin, orgBase, 'jobs', id('str'), { ...base, assignedProducts: S('x') })) === 403);
  check('Εργάτης: δεν φτιάχνει εργασία με assignedProducts → 403', (await create(aWorker, orgBase, 'jobs', id('w'), { ...base, assignedProducts: list(1) })) === 403);

  const mineId = id('mine');
  await ownerPut(`${orgBase}/jobs/${mineId}`, { ...base, assignedProducts: list(2) });
  const mineUrl = `${orgBase}/jobs/${mineId}`;
  check('Εργάτης: δεν αλλάζει τα assignedProducts του → 403', (await update(aWorker, mineUrl, { assignedProducts: list(1) })) === 403);
  check('Εργάτης: ούτε μαζί με το check-in → 403', (await update(aWorker, mineUrl, { status: S('in_progress'), checkinAt: NOW, assignedProducts: list(1), updatedAt: NOW })) === 403);
  check('Διαχειριστής: αλλάζει τα assignedProducts όσο είναι assigned → 200', (await update(aAdmin, mineUrl, { assignedProducts: list(1) })) === 200);
  check('Διαχειριστής: 21 στην αλλαγή → 403', (await update(aAdmin, mineUrl, { assignedProducts: list(21) })) === 403);
  const started = id('started');
  await ownerPut(`${orgBase}/jobs/${started}`, { ...base, status: S('in_progress'), checkinAt: NOW, assignedProducts: list(2) });
  check('Διαχειριστής: όχι αλλαγή μετά την έναρξη → 403', (await update(aAdmin, `${orgBase}/jobs/${started}`, { assignedProducts: list(1) })) === 403);
}
// Ρυθμίσεις ειδοποιήσεων: ο Εργάτης γράφει μόνο tokens και newJob, μόνο στο δικό του έγγραφο.
section('Firestore: notificationSettings (Εργάτης)');
{
  const url = (uid) => `${orgFs(A)}/notificationSettings/${uid}`;
  const list = { arrayValue: { values: [S('tok-1')] } };
  check('Εργάτης: δημιουργεί το δικό του έγγραφο (tokens + newJob) → 200', (await create(aWorker, `${orgFs(A)}`, 'notificationSettings', aWorker.uid, { tokens: list, newJob: { booleanValue: true }, updatedAt: NOW })) === 200);
  check('Εργάτης: δημιουργία με email → 403', (await create(aWorker, `${orgFs(A)}`, 'notificationSettings', `${aWorker.uid}-x`, { email: S('x@example.com') })) === 403);
  check('Εργάτης: αλλαγή newJob → 200', (await update(aWorker, url(aWorker.uid), { newJob: { booleanValue: false }, updatedAt: NOW })) === 200);
  check('Εργάτης: newJob όχι boolean → 403', (await update(aWorker, url(aWorker.uid), { newJob: S('yes') })) === 403);
  check('Εργάτης: email → 403', (await update(aWorker, url(aWorker.uid), { email: S('x@example.com') })) === 403);
  check('Εργάτης: instantOut → 403', (await update(aWorker, url(aWorker.uid), { instantOut: { mapValue: { fields: { push: { booleanValue: true } } } } })) === 403);
  check('Εργάτης: 21 tokens → 403', (await update(aWorker, url(aWorker.uid), { tokens: { arrayValue: { values: Array.from({ length: 21 }, (_, i) => S(`t${i}`)) } } })) === 403);
  check('Εργάτης: ρυθμίσεις άλλου → 403', (await update(aWorker, url(aAdmin.uid), { newJob: { booleanValue: true } })) === 403);
  check('Εργάτης: δεν διαβάζει ρυθμίσεις άλλου → 403', (await getDoc(aWorker, url(aAdmin.uid))) === 403);
  check('Διαχειριστής: newJob → 200', (await update(aAdmin, url(aAdmin.uid), { newJob: { booleanValue: false } })) === 200);
  check('Διαχειριστής: assignedBy άλλου στην ανάθεση → 403', (await create(aAdmin, orgFs(A), 'jobs', `a-by-${Math.random().toString(36).slice(2, 8)}`, { locationId: S(A_LOC), locationName: S('Έργο Α'), locationAddress: S(''), workerId: S(aWorker.uid), workerName: S(aWorker.label), status: S('assigned'), createdAt: NOW, assignedBy: S(aWorker.uid) })) === 403);
}
// Φωτογραφία και υποβολή: κλείδωμα μετά το submitted, τύπος, μέγεθος, όνομα, ξένη εργασία.
section('Storage: φωτογραφία εργασίας');
const uploadWith = async (user, p, { type = 'image/jpeg', body = JPEG } = {}) =>
  (await fetch(`${STORAGE}?name=${encodeURIComponent(p)}`, { method: 'POST', headers: { ...storageAuth(user), 'Content-Type': type }, body })).status;
const ownerPhoto = async (p) =>
  (await fetch(`${STORAGE}?name=${encodeURIComponent(p)}`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'image/jpeg' }, body: JPEG })).status;
const newJob = async (status, extra = {}, worker = aWorker) => {
  const id = `a-photo-${rand()}`;
  await ownerPut(`${orgFs(A)}/jobs/${id}`, { locationId: S(A_LOC), locationName: S('Έργο Α'), locationAddress: S(''), workerId: S(worker.uid), workerName: S(worker.label), status: S(status), ...extra });
  return id;
};
const photoOf = (id, uid = aWorker.uid, file = 'checkout.jpg') => jobPhotoPath(A, uid, id, file);
const FALSE = { booleanValue: false };
const TRUE = { booleanValue: true };
const big = (mb) => Buffer.alloc(mb * 1024 * 1024, 1);

{
  // Κανονική ροή: in_progress → πρώτο ανέβασμα, αντικατάσταση (ξανατράβηγμα) πριν την υποβολή.
  const live = await newJob('in_progress');
  check('Κανονική ροή: create σε in_progress → OK', (await uploadWith(aWorker, photoOf(live))) === 200);
  check('Κανονική ροή: αντικατάσταση πριν την υποβολή → OK', (await uploadWith(aWorker, photoOf(live), { type: 'image/png' })) === 200);
  check('Κανονική ροή: webp → OK', (await uploadWith(aWorker, photoOf(live), { type: 'image/webp' })) === 200);

  // Αντικατάσταση σε υποβληθείσα εργασία που έχει ήδη φωτογραφία → 403, ακόμη και με photoPending true.
  const done = await newJob('submitted', { photoPending: FALSE, checkoutPhotoPath: S(photoOf('x')) });
  check('Setup: υπάρχουσα φωτογραφία σε submitted', (await ownerPhoto(photoOf(done))) === 200);
  check('submitted: αντικατάσταση υπάρχουσας φωτογραφίας → 403', (await uploadWith(aWorker, photoOf(done))) === 403);
  const doneTrue = await newJob('submitted', { photoPending: TRUE });
  check('Setup: υπάρχουσα φωτογραφία σε submitted με photoPending', (await ownerPhoto(photoOf(doneTrue))) === 200);
  check('submitted + photoPending true: αντικατάσταση υπάρχουσας → 403', (await uploadWith(aWorker, photoOf(doneTrue))) === 403);

  // create σε submitted χωρίς photoPending → 403.
  const noPending = await newJob('submitted', { photoPending: FALSE });
  check('submitted, photoPending false: create → 403', (await uploadWith(aWorker, photoOf(noPending))) === 403);
  const noField = await newJob('submitted');
  check('submitted, χωρίς photoPending: create → 403', (await uploadWith(aWorker, photoOf(noField))) === 403);

  // Υποβολή χωρίς σύνδεση: photoPending true → submitted → πρώτο upload → photoPending false.
  const offline = await newJob('in_progress', { photoPending: TRUE });
  const offlineUrl = `${orgFs(A)}/jobs/${offline}`;
  await ownerPut(offlineUrl, { locationId: S(A_LOC), locationName: S('Έργο Α'), locationAddress: S(''), workerId: S(aWorker.uid), workerName: S(aWorker.label), status: S('submitted'), photoPending: TRUE });
  check('Offline: πρώτο upload μετά το submitted → OK', (await uploadWith(aWorker, photoOf(offline))) === 200);
  check('Offline: η εργασία κρατά τη διαδρομή και photoPending false', (await update(aWorker, offlineUrl, { checkoutPhotoPath: S(photoOf(offline)), photoPending: FALSE, updatedAt: NOW })) === 200);
  check('Offline: δεύτερο upload (αντικατάσταση) → 403', (await uploadWith(aWorker, photoOf(offline))) === 403);
  check('Offline: ο Εργάτης δεν ξαναβάζει photoPending true → 403 (Firestore)', (await update(aWorker, offlineUrl, { photoPending: TRUE, updatedAt: NOW })) === 403);

  // Firestore: Εργάτης βάζει photoPending true σε submitted εργασία που δεν περίμενε φωτογραφία.
  check('Firestore: photoPending true σε submitted (από false) → 403', (await update(aWorker, `${orgFs(A)}/jobs/${noPending}`, { photoPending: TRUE, updatedAt: NOW })) === 403);
  check('Firestore: photoPending true σε submitted (χωρίς πεδίο) → 403', (await update(aWorker, `${orgFs(A)}/jobs/${noField}`, { photoPending: TRUE, updatedAt: NOW })) === 403);
  check('Firestore: submitted με photoPending true: μόνο true → false (όχι αλλαγή διαδρομής με true)', (await update(aWorker, `${orgFs(A)}/jobs/${doneTrue}`, { checkoutPhotoPath: S(photoOf(doneTrue)), updatedAt: NOW })) === 403);
  check('Firestore: submitted με photoPending true → false → OK', (await update(aWorker, `${orgFs(A)}/jobs/${doneTrue}`, { photoPending: FALSE, checkoutPhotoPath: S(photoOf(doneTrue)), updatedAt: NOW })) === 200);

  // Κάθε άλλη επίθεση, σε εργασία που δέχεται φωτογραφία.
  const open = await newJob('in_progress');
  check('Ξένο jobId (δεν υπάρχει εργασία) → 403', (await uploadWith(aWorker, photoOf(`nope-${rand()}`))) === 403);
  const others = await newJob('in_progress', {}, aAdmin);
  check('Εργασία άλλου χρήστη, δικός του φάκελος → 403', (await uploadWith(aWorker, photoOf(others))) === 403);
  check('Εργασία άλλου χρήστη, φάκελος του άλλου → 403', (await uploadWith(aWorker, photoOf(others, aAdmin.uid))) === 403);
  check('Ξένος uid στη διαδρομή → 403', (await uploadWith(aWorker, photoOf(open, aAdmin.uid))) === 403);
  check('Εργασία του Β από τον Α → 403', (await uploadWith(aWorker, jobPhotoPath(B, aWorker.uid, B_JOB, 'checkout.jpg'))) === 403);
  check('image/svg+xml → 403', (await uploadWith(aWorker, photoOf(open), { type: 'image/svg+xml', body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') })) === 403);
  check('image/heic → 403', (await uploadWith(aWorker, photoOf(open), { type: 'image/heic' })) === 403);
  check('image/gif → 403', (await uploadWith(aWorker, photoOf(open), { type: 'image/gif' })) === 403);
  check('Άλλο όνομα αρχείου → 403', (await uploadWith(aWorker, photoOf(open, aWorker.uid, 'other.jpg'))) === 403);
  check('6 MB → 403', (await uploadWith(aWorker, photoOf(open), { body: big(6) })) === 403);
  check('Κάτω από 5 MB (4 MB) → OK', (await uploadWith(aWorker, photoOf(open), { body: big(4) })) === 200);
  check('Χωρίς σύνδεση (token) → 403', (await uploadWith(null, photoOf(open))) === 403);
}
for (const [who, user] of attackers) {
  const statuses = {
    get: await download(user, bPhoto),
    list: await listPhotos(user, B, bWorker.uid, B_JOB),
    'create (φάκελος του Β)': await upload(user, jobPhotoPath(B, bWorker.uid, B_JOB, 'x.jpg')),
    'create (δικός του φάκελος στον Β)': await upload(user, jobPhotoPath(B, user.uid, 'j', 'x.jpg')),
    update: await setMetadata(user, bPhoto),
    delete: await deletePhoto(user, bPhoto),
  };
  const leaked = Object.entries(statuses).filter(([, status]) => status !== 403);
  check(`${who} → Storage του Β: ${Object.keys(statuses).join(', ')} → 403`, leaked.length === 0, leaked.map(([op, status]) => `${op} ${status}`).join(', '));
}
check('Χωρίς σύνδεση → Storage του Β: 403', (await download(null, bPhoto)) === 403);
check('Η φωτογραφία του Β είναι ακόμη εκεί', (await download(bWorker, bPhoto)) === 200);

// ── 5. Token χωρίς claim ή με claim άλλου οργανισμού ──
section('Token χωρίς claim ή με άλλον οργανισμό');
// Ένας χρήστης του Α που έχει έγγραφο και στο root, ώστε να φαίνεται ότι ούτε έτσι ανοίγει τίποτα στο root.
const forgerUid = `${A}-forger-${rand()}`;
const forgerDoc = { label: S('Πλαστός'), role: S('admin'), orgId: S(A), createdAt: NOW };
await ownerPut(`${orgFs(A)}/accessCodes/${forgerUid}`, forgerDoc);
await ownerPut(`${DB}/accessCodes/${forgerUid}`, forgerDoc);
await ownerPut(`${DB}/items/root-item`, { name: S('Παλιό είδος'), status: S('none') });
const as = async (claims) => {
  const token = await tokenFor(forgerUid, claims);
  return { uid: forgerUid, label: 'Πλαστός', token, claim: decode(token).orgId };
};
const proper = await as({ orgId: A });
const noClaim = await as({});
const otherClaim = await as({ orgId: B });
check('Setup: τα tokens έχουν το claim που ζητήθηκε', proper.claim === A && noClaim.claim === undefined && otherClaim.claim === B, `${proper.claim}, ${noClaim.claim}, ${otherClaim.claim}`);
check('Σωστό claim: ο Α δουλεύει', (await getDoc(proper, `${orgFs(A)}/items`)) === 200);
check('Σωστό claim, και με έγγραφο κωδικού στο root: το root → 403', (await getDoc(proper, `${DB}/items/root-item`)) === 403);
for (const [name, user] of [['Χωρίς claim', noClaim], ['Με claim του Β', otherClaim]]) {
  const statuses = {
    'Α items': await getDoc(user, `${orgFs(A)}/items`),
    'Α accessCodes': await getDoc(user, `${orgFs(A)}/accessCodes`),
    'Β items': await getDoc(user, `${orgFs(B)}/items`),
    'Β accessCodes': await getDoc(user, `${orgFs(B)}/accessCodes/${bWorker.uid}`),
    'root items': await getDoc(user, `${DB}/items/root-item`),
    'root accessCodes': await getDoc(user, `${DB}/accessCodes`),
    'Storage Β': await download(user, bPhoto),
    'Storage Α': await download(user, aPhoto),
  };
  const leaked = Object.entries(statuses).filter(([, status]) => status !== 403);
  check(`${name}: ${Object.keys(statuses).join(', ')} → 403`, leaked.length === 0, leaked.map(([op, status]) => `${op} ${status}`).join(', '));
}
check('Χωρίς σύνδεση: Α και root → 403', (await getDoc(null, `${orgFs(A)}/items`)) === 403 && (await getDoc(null, `${DB}/items/root-item`)) === 403);

// ── 6. Το root: καμία πρόσβαση, για κανέναν ρόλο ──
section('Root: deny by default');
// Ένα έγγραφο-στόχος σε κάθε συλλογή δεδομένων του root (γραμμένο ως owner), και μία παλιά φωτογραφία στο Storage.
for (const [coll, target] of Object.entries(TARGETS)) {
  await ownerPut(`${DB}/${coll}/root-${target.id}`, target.fields ?? { label: S('Παλιός'), role: S('worker'), orgId: S(A) });
}
const legacyPhoto = (uid) => `jobPhotos/${uid}/${A_JOB}/checkout.jpg`;
const ownerUpload = await fetch(`${STORAGE}?name=${encodeURIComponent(legacyPhoto(aWorker.uid))}`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'image/jpeg' }, body: JPEG });
check('Setup: παλιά φωτογραφία στο root του Storage', ownerUpload.status === 200);
for (const [who, user] of [['Διαχειριστής Α', aAdmin], ['Εργάτης Α', aWorker]]) {
  for (const [coll, target] of Object.entries(TARGETS)) {
    const doc = `${DB}/${coll}/root-${target.id}`;
    const statuses = {
      get: await getDoc(user, doc),
      list: await getDoc(user, `${DB}/${coll}`),
      query: await query(user, DB, { collectionId: coll }),
      create: await create(user, DB, coll, target.own ? user.uid : `new-${rand()}`, target.fields ?? { label: S(user.label), role: S('admin'), orgId: S(A) }),
      update: await update(user, doc, target.patch),
      delete: await remove(user, doc),
    };
    const leaked = Object.entries(statuses).filter(([, status]) => status !== 403);
    check(`${who} → root/${coll}: ${Object.keys(statuses).join(', ')} → 403`, leaked.length === 0, leaked.map(([op, status]) => `${op} ${status}`).join(', '));
  }
  const storage = {
    'get (δική του παλιά)': await download(user, legacyPhoto(aWorker.uid)),
    'create (δικός του παλιός φάκελος)': await upload(user, legacyPhoto(user.uid).replace('checkout', `n-${rand()}`)),
    'update': await setMetadata(user, legacyPhoto(aWorker.uid)),
    'delete': await deletePhoto(user, legacyPhoto(aWorker.uid)),
  };
  const leaked = Object.entries(storage).filter(([, status]) => status !== 403);
  check(`${who} → Storage jobPhotos/{uid}/… του root: ${Object.keys(storage).join(', ')} → 403`, leaked.length === 0, leaked.map(([op, status]) => `${op} ${status}`).join(', '));
}
check('Τα έγγραφα του root έμειναν ίδια (κανένα δεν σβήστηκε)', (await Promise.all(Object.entries(TARGETS).map(async ([coll, target]) => (await fetch(`${DB}/${coll}/root-${target.id}`, { headers: OWNER })).status))).every((status) => status === 200));

// ── 7. Διαγραμμένος χρήστης ──
section('Διαγραμμένος χρήστης');
check('(Πριν τη διαγραφή ο Εργάτης Α διαβάζει είδη)', (await getDoc(aWorker, `${orgFs(A)}/items`)) === 200);
const deleted = await fetch(`${orgFs(A)}/accessCodes/${aWorker.uid}`, { method: 'DELETE', headers: OWNER });
check('Διαγραφή του εγγράφου του', deleted.ok);
check('Ίδιο, ακόμη έγκυρο token: είδη → 403', (await getDoc(aWorker, `${orgFs(A)}/items`)) === 403);
check('…ο οργανισμός → 403', (await getDoc(aWorker, `${DB}/organizations/${A}`)) === 403);
check('…«Συχνά» → 403', (await getDoc(aWorker, `${orgFs(A)}/userPrefs/${aWorker.uid}`)) === 403);
check('…η φωτογραφία του → 403', (await download(aWorker, aPhoto)) === 403);
check('…νέα φωτογραφία → 403', (await upload(aWorker, jobPhotoPath(A, aWorker.uid, A_JOB, 'z.jpg'))) === 403);

await save();
