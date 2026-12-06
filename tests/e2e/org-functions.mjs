// Callables και triggers ανά οργανισμό, με απευθείας κλήσεις (χωρίς UI). Τρεις οργανισμοί: Α και Β ενεργοί, Γ ανενεργός.
// Οι οργανισμοί και οι πρώτοι Διαχειριστές τους: με τη λογική του script create-organization (orgs.mjs).
import { writeFile } from 'node:fs/promises';
import { newOrganization } from './orgs.mjs';
import { passwordFor, signInWithPassword } from './helpers/auth.mjs';
import { COMMIT, DB, ROOT_COLLECTIONS, orgDocs, orgFs } from './paths.mjs';

const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const AUTH = 'http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const A = 'org-fn-a';
const B = 'org-fn-b';
const C = 'org-fn-c';
// Τα email των χρηστών: το ίδιο όνομα («Μαρία») σε δύο οργανισμούς είναι δύο διαφορετικοί λογαριασμοί.
const emailOf = (org, label) => `${org}-${Buffer.from(label, 'utf8').toString('hex')}@e2e.test`;
const COLLECTIONS = ['accessCodes', 'items', 'movements', 'locations', 'locationStats', 'jobs', 'jobConsumables', 'itemPrices', 'jobCosts', 'userPrefs', 'notificationSettings', 'notificationLog'];

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const section = (title) => results.push(`— ${title} —`);
const save = () => writeFile(new URL('./.output/org-functions.txt', import.meta.url), `${results.join('\n')}\n\n${results.filter((r) => !r.startsWith('—')).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`); failures += 1; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

// ── Βοηθοί ──
const S = (v) => ({ stringValue: v });
const I = (v) => ({ integerValue: String(v) });
const D = (v) => ({ doubleValue: v });
const NULL = { nullValue: null };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rand = () => Math.random().toString(36).slice(2, 8);
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
const waitFor = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return false; };

const call = async (name, data, token) =>
  (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();
const outcome = (r) => (r.error ? r.error.status : 'OK');
const exchange = async (customToken) => {
  const body = await (await fetch(`${AUTH}/accounts:signInWithCustomToken?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: customToken, returnSecureToken: true }) })).json();
  if (!body.idToken) throw new Error(JSON.stringify(body));
  return body.idToken;
};
const login = async (org, label, code) => {
  const r = await signInWithPassword(emailOf(org, label), passwordFor(code));
  if (!r.idToken) throw new Error(`login ${label}: ${r.error?.message ?? JSON.stringify(r)}`);
  return { token: r.idToken, uid: decode(r.idToken).user_id, label, org };
};
const authUser = async (uid) => (await (await fetch(`${AUTH}/projects/demo-stocktracer/accounts:lookup`, { method: 'POST', headers: OWNER, body: JSON.stringify({ localId: [uid] }) })).json()).users?.[0];

const ownerPut = async (url, fields) => {
  const res = await fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`owner ${url}: ${res.status} ${await res.text()}`);
};
const ownerGet = async (url) => (await (await fetch(url, { headers: OWNER })).json()).fields;
const ownerList = async (url) => (await (await fetch(`${url}?pageSize=300`, { headers: OWNER })).json()).documents || [];

/** Λίστα συλλογών στο root (μόνο το όνομα της συλλογής, όχι πλήρης διαδρομή). */
const listRootCollections = async () => {
  const body = await (await fetch(`${DB}:listCollectionIds`, { method: 'POST', headers: OWNER, body: '{}' })).json();
  return (body.collectionIds ?? []).sort();
};
const headers = (user) => ({ Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' });
const commit = async (user, writes) => (await fetch(`${COMMIT}`, { method: 'POST', headers: headers(user), body: JSON.stringify({ writes }) })).status;

/** Όλα τα έγγραφα του οργανισμού, με την ώρα τελευταίας αλλαγής: οποιαδήποτε εγγραφή φαίνεται. */
const snapshotOrg = async (org) => {
  const parts = await Promise.all(COLLECTIONS.map(async (coll) => (await ownerList(`${orgFs(org)}/${coll}`)).map((d) => `${d.name} ${d.updateTime} ${JSON.stringify(d.fields)}`)));
  const orgDoc = await (await fetch(`${DB}/organizations/${org}`, { headers: OWNER })).json();
  return [`${orgDoc.name} ${orgDoc.updateTime}`, ...parts.flat()].sort().join('\n');
};

// ── Setup ──
const founded = {};
for (const [org, label, pin] of [[A, 'Άλφα Διαχειριστής', '1000'], [B, 'Βήτα Διαχειριστής', '2000'], [C, 'Γάμμα Διαχειριστής', '3000']]) {
  founded[org] = await newOrganization(org, label, { orgId: org, adminEmail: emailOf(org, label), adminPassword: passwordFor(pin) });
}
// Ο Γ απενεργοποιείται: η σύνδεση κλείνει, η σύνοψη τον παραλείπει.
await fetch(`${DB}/organizations/${C}?updateMask.fieldPaths=active`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { active: { booleanValue: false } } }) });
const cAdminUid = founded[C].adminUid;

const aAdmin = await login(A, 'Άλφα Διαχειριστής', '1000');
const bAdmin = await login(B, 'Βήτα Διαχειριστής', '2000');
const created = {};
for (const [admin, label, code, role] of [[aAdmin, 'Μαρία', '1111', 'worker'], [bAdmin, 'Μαρία', '2111', 'worker'], [bAdmin, 'Βήτα Δεύτερος', '2222', 'admin']]) {
  const r = await call('createAccessCode', { label, email: emailOf(admin.org, label), password: passwordFor(code), role }, admin.token);
  if (r.error) throw new Error(`createAccessCode ${label}: ${r.error.message}`);
  created[`${admin.org}:${label}`] = r.result.id;
}
check('Setup: ίδιο όνομα («Μαρία») σε δύο οργανισμούς', Boolean(created[`${A}:Μαρία`] && created[`${B}:Μαρία`]));
const aWorker = await login(A, 'Μαρία', '1111');
const bWorker = await login(B, 'Μαρία', '2111');
const bAdmin2 = await login(B, 'Βήτα Δεύτερος', '2222');
check('Setup: κάθε «Μαρία» μπαίνει στον δικό της οργανισμό', decode(aWorker.token).orgId === A && decode(bWorker.token).orgId === B && aWorker.uid !== bWorker.uid);
check('Ο νέος κωδικός γράφτηκε στον οργανισμό του Διαχειριστή', Boolean(await ownerGet(`${orgFs(A)}/accessCodes/${aWorker.uid}`)) && !(await ownerGet(`${orgFs(B)}/accessCodes/${aWorker.uid}`)));
check('…και κανένα αντίγραφο στο root', !(await ownerGet(`${DB}/accessCodes/${aWorker.uid}`)));
check('Το email της Μαρίας του Β με τον κωδικό της Μαρίας του Α → λάθος', !(await signInWithPassword(emailOf(B, 'Μαρία'), passwordFor('1111'))).idToken);

// Στοιχεία για τη σύνοψη: ένα είδος σε έλλειψη σε κάθε οργανισμό.
await ownerPut(`${orgFs(B)}/items/b-item`, { name: S('Υγρό Β'), category: S('Υγρά'), status: S('low'), kind: S('consumable') });
await ownerPut(`${orgFs(C)}/items/c-item`, { name: S('Υγρό Γ'), category: S('Υγρά'), status: S('out'), kind: S('consumable') });

// ── 1. Το orgId μόνο από το token ──
section('Ο Διαχειριστής του Α με id/orgId του Β στο αίτημα');
const before = await snapshotOrg(B);
const bWorkerAuth = await authUser(bWorker.uid);
const injected = await call('createAccessCode', { label: 'Εισβολέας', email: emailOf(A, 'Εισβολέας'), password: passwordFor('9999'), role: 'admin', orgId: B }, aAdmin.token);
check('createAccessCode με orgId του Β → γράφεται στον Α', Boolean(injected.result?.id) && Boolean(await ownerGet(`${orgFs(A)}/accessCodes/${injected.result?.id}`)) && !(await ownerGet(`${orgFs(B)}/accessCodes/${injected.result?.id}`)), JSON.stringify(injected));
const attacks = {
  'setAccessCodeRole (Εργάτης Β → admin)': await call('setAccessCodeRole', { id: bWorker.uid, role: 'admin', orgId: B }, aAdmin.token),
  'setAccessCodeRole (Διαχειριστής Β → worker)': await call('setAccessCodeRole', { id: bAdmin.uid, role: 'worker', orgId: B }, aAdmin.token),
  resetAccessCode: await call('resetAccessCode', { uid: bWorker.uid, password: passwordFor('0000'), orgId: B }, aAdmin.token),
  deleteAccessCode: await call('deleteAccessCode', { id: bWorker.uid, orgId: B }, aAdmin.token),
  'deleteAccessCode (Διαχειριστής Β)': await call('deleteAccessCode', { id: bAdmin.uid, orgId: B }, aAdmin.token),
  sendSummaryNow: await call('sendSummaryNow', { orgId: B }, aAdmin.token),
  sendTestNotification: await call('sendTestNotification', { orgId: B, uid: bAdmin.uid }, aAdmin.token),
};
for (const [name, r] of Object.entries(attacks)) results.push(`  · ${name}: ${outcome(r)}${r.error ? ` (${r.error.message})` : ''}`);
check('Ρόλος/νέος κωδικός σε χρήστη του Β → «δεν υπάρχει»', ['setAccessCodeRole (Εργάτης Β → admin)', 'setAccessCodeRole (Διαχειριστής Β → worker)', 'resetAccessCode'].every((k) => outcome(attacks[k]) === 'NOT_FOUND'));
check('Διαγραφή χρήστη του Β → ίδια απάντηση με άγνωστο id, τίποτα δεν σβήνεται', outcome(attacks.deleteAccessCode) === 'OK' && outcome(attacks['deleteAccessCode (Διαχειριστής Β)']) === 'OK');
// Ο Εργάτης του Α, και token με πλαστό claim του Β.
const workerAttack = await call('setAccessCodeRole', { id: bWorker.uid, role: 'admin', orgId: B }, aWorker.token);
check('Εργάτης του Α με orgId του Β → PERMISSION_DENIED', outcome(workerAttack) === 'PERMISSION_DENIED');
const forge = async (uid, claims) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return exchange(`${part({ alg: 'none', typ: 'JWT' })}.${part({ iss: 'firebase-auth-emulator@example.com', sub: 'firebase-auth-emulator@example.com', aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 3600, uid, claims })}.`);
};
const forged = await forge(aAdmin.uid, { orgId: B, role: 'admin' });
check('Πλαστό token: claim του Β, χρήστης του Α', decode(forged).orgId === B);
const forgedCalls = {
  createAccessCode: await call('createAccessCode', { label: 'Πλαστός', email: emailOf(B, 'Πλαστός'), password: passwordFor('8888'), role: 'admin' }, forged),
  setAccessCodeRole: await call('setAccessCodeRole', { id: bWorker.uid, role: 'admin' }, forged),
  deleteAccessCode: await call('deleteAccessCode', { id: bWorker.uid }, forged),
  sendSummaryNow: await call('sendSummaryNow', {}, forged),
};
const forgedLeaks = Object.entries(forgedCalls).filter(([, r]) => outcome(r) !== 'PERMISSION_DENIED');
check('…κάθε callable → PERMISSION_DENIED', forgedLeaks.length === 0, forgedLeaks.map(([k, r]) => `${k} ${outcome(r)}`).join(', '));
await sleep(1500);
const after = await snapshotOrg(B);
check('Ο Β έμεινε ανέπαφος (όλα τα έγγραφα και οι ώρες αλλαγής τους)', before === after, before === after ? '' : 'διαφορά στο στιγμιότυπο');
const bWorkerAuthAfter = await authUser(bWorker.uid);
check('…και ο λογαριασμός Auth της Μαρίας του Β', Boolean(bWorkerAuthAfter) && JSON.stringify(bWorkerAuthAfter.customAttributes) === JSON.stringify(bWorkerAuth.customAttributes));
check('…και συνδέεται ακόμη με τον παλιό κωδικό', Boolean((await signInWithPassword(emailOf(B, 'Μαρία'), passwordFor('2111'))).idToken));
const aLog = await ownerList(`${orgFs(A)}/notificationLog`);
check('Οι ειδοποιήσεις «τώρα» του Α γράφτηκαν στον Α', aLog.length > 0 && aLog.every((d) => d.fields.uid.stringValue === aAdmin.uid), `${aLog.length} εγγραφές`);
check('Το root δεν πήρε τίποτα από τα παραπάνω', (await ownerList(`${DB}/notificationLog`)).length === 0);

// ── 2. «Τουλάχιστον ένας Διαχειριστής» ανά οργανισμό ──
section('Τουλάχιστον ένας Διαχειριστής, ανά οργανισμό');
const adminCount = async (org) => (await ownerList(`${orgFs(org)}/accessCodes`)).filter((d) => d.fields.role.stringValue === 'admin').length;
// Ο «Εισβολέας» φτιάχτηκε admin στον Α: φεύγει, ώστε ο Α να μείνει με έναν και ο Β να έχει δύο.
check('(Διαγραφή του δεύτερου Διαχειριστή του Α)', outcome(await call('deleteAccessCode', { id: injected.result.id }, aAdmin.token)) === 'OK');
check('(Ο Α έχει έναν Διαχειριστή, ο Β δύο)', (await adminCount(A)) === 1 && (await adminCount(B)) === 2);
const lastDemote = await call('setAccessCodeRole', { id: aAdmin.uid, role: 'worker' }, aAdmin.token);
check('Ο τελευταίος Διαχειριστής του Α δεν υποβιβάζεται', outcome(lastDemote) === 'FAILED_PRECONDITION', lastDemote.error?.message);
const lastDelete = await call('deleteAccessCode', { id: aAdmin.uid }, aAdmin.token);
check('Ο τελευταίος Διαχειριστής του Α δεν διαγράφεται', outcome(lastDelete) === 'FAILED_PRECONDITION', lastDelete.error?.message);
check('…και είναι ακόμη Διαχειριστής', (await ownerGet(`${orgFs(A)}/accessCodes/${aAdmin.uid}`))?.role?.stringValue === 'admin');
check('Ο Β, με δύο, υποβιβάζει τον έναν', outcome(await call('setAccessCodeRole', { id: bAdmin2.uid, role: 'worker' }, bAdmin.token)) === 'OK');
check('…και μετά ούτε ο Β υποβιβάζει τον τελευταίο του', outcome(await call('setAccessCodeRole', { id: bAdmin.uid, role: 'worker' }, bAdmin.token)) === 'FAILED_PRECONDITION');
check('Η αλλαγή ρόλου δεν έγραψε τίποτα στο root', (await ownerList(`${DB}/accessCodes`)).length === 0);
check('Ο Β ξαναδίνει τον ρόλο', outcome(await call('setAccessCodeRole', { id: bAdmin2.uid, role: 'admin' }, bAdmin.token)) === 'OK');

// ── 2β. Διαγραφή έργου ──
section('deleteLocation');
const LOC_EMPTY = `del-empty-${rand()}`;
const LOC_USED = `del-used-${rand()}`;
const locFields = (name) => ({ name: S(name), address: S(''), active: { booleanValue: false }, createdBy: S(aAdmin.uid) });
await ownerPut(`${orgFs(A)}/locations/${LOC_EMPTY}`, locFields('Κενό έργο'));
await ownerPut(`${orgFs(A)}/locationStats/${LOC_EMPTY}`, { products: { mapValue: { fields: {} } } });
await ownerPut(`${orgFs(A)}/locations/${LOC_USED}`, locFields('Έργο με εργασίες'));
await ownerPut(`${orgFs(A)}/jobs/del-job-${LOC_USED}`, { locationId: S(LOC_USED), locationName: S('Έργο με εργασίες'), workerId: S(aWorker.uid), workerName: S('Μαρία'), status: S('assigned') });
await ownerPut(`${orgFs(A)}/jobConsumables/del-bottle-${LOC_USED}`, { jobId: S(`del-job-${LOC_USED}`), workerId: S(aWorker.uid), locationId: S(LOC_USED), productId: S('x'), productName: S('Υγρό'), packageSizeSnapshot: I(1000), remainingFraction: NULL, consumedAmount: NULL });
const exists = async (org, coll, id) => Boolean(await ownerGet(`${orgFs(org)}/${coll}/${id}`));

const workerDelete = await call('deleteLocation', { id: LOC_EMPTY }, aWorker.token);
check('Εργάτης → permission-denied', outcome(workerDelete) === 'PERMISSION_DENIED', workerDelete.error?.message);
check('…και το έργο υπάρχει ακόμη', await exists(A, 'locations', LOC_EMPTY));
check('Χωρίς σύνδεση → unauthenticated', outcome(await call('deleteLocation', { id: LOC_EMPTY })) === 'UNAUTHENTICATED');
check('Χωρίς id → invalid-argument', outcome(await call('deleteLocation', {}, aAdmin.token)) === 'INVALID_ARGUMENT');
check('Διαχειριστής του Β δεν βρίσκει έργο του Α (not-found, τίποτα δεν σβήνεται)', outcome(await call('deleteLocation', { id: LOC_EMPTY }, bAdmin.token)) === 'NOT_FOUND' && (await exists(A, 'locations', LOC_EMPTY)));

const usedDelete = await call('deleteLocation', { id: LOC_USED }, aAdmin.token);
check('Έργο με εργασία και μπουκάλι → failed-precondition', outcome(usedDelete) === 'FAILED_PRECONDITION', usedDelete.error?.message);
check('…με μήνυμα που λέει τι βρέθηκε (μόνο πλήθη > 0)', usedDelete.error?.message === 'Το έργο έχει 1 εργασία και 1 μπουκάλι. Απενεργοποιήστε το αντί να το διαγράψετε.', usedDelete.error?.message);
check('…και δεν σβήστηκε τίποτα', (await exists(A, 'locations', LOC_USED)) && (await exists(A, 'jobs', `del-job-${LOC_USED}`)) && (await exists(A, 'jobConsumables', `del-bottle-${LOC_USED}`)));

const emptyDelete = await call('deleteLocation', { id: LOC_EMPTY }, aAdmin.token);
check('Διαχειριστής σβήνει κενό έργο', outcome(emptyDelete) === 'OK', emptyDelete.error?.message);
check('…σβήστηκαν το έργο και το locationStats του', !(await exists(A, 'locations', LOC_EMPTY)) && !(await exists(A, 'locationStats', LOC_EMPTY)));
check('Δεύτερη διαγραφή → not-found', outcome(await call('deleteLocation', { id: LOC_EMPTY }, aAdmin.token)) === 'NOT_FOUND');

// ── 3. Triggers ──
section('Triggers: αναφορά «Τελείωσε»');
// Κάθε Διαχειριστής, και των δύο οργανισμών, έχει μία συσκευή: ο Β θα ήταν έγκυρος παραλήπτης αν διέρρεε κάτι.
const device = (name) => ({ tokens: { arrayValue: { values: [S(`device-${name}`)] } } });
await ownerPut(`${orgFs(A)}/notificationSettings/${aAdmin.uid}`, device('a'));
await ownerPut(`${orgFs(B)}/notificationSettings/${bAdmin.uid}`, device('b'));
await ownerPut(`${orgFs(B)}/notificationSettings/${bAdmin2.uid}`, device('b2'));
const pushOf = (docs) => docs.filter((d) => d.fields.channel.stringValue === 'push');
const deliveryOf = (d) => `${d.fields.status.stringValue} (${d.fields.detail?.stringValue ?? ''})`;
const A_ITEM = `a-item-${rand()}`;
await fetch(`${orgFs(A)}/items?documentId=${A_ITEM}`, { method: 'POST', headers: headers(aAdmin), body: JSON.stringify({ fields: { name: S('Υγρό Α'), category: S('Υγρά'), unit: S('τεμ.'), status: S('none'), kind: S('consumable'), quantity: I(2) } }) });
const bLogBefore = (await ownerList(`${orgFs(B)}/notificationLog`)).length;
const instantOf = async (org, itemName) => (await ownerList(`${orgFs(org)}/notificationLog`)).filter((d) => d.fields.kind.stringValue === 'instant-out' && d.fields.title.stringValue === `Τελείωσε: ${itemName}`);

// Συσκευή που ήταν εκτός δικτύου: η ώρα στο έγγραφο είναι 2 ώρες πίσω, αλλά η εγγραφή φτάνει στον server τώρα.
const OFFLINE = new Date(Date.now() - 2 * 3600_000).toISOString();
const movId = `rep-${rand()}`;
check('Ο Εργάτης του Α δηλώνει «Τελείωσε»', (await commit(aWorker, [
  { update: { name: `${orgDocs(A)}/items/${A_ITEM}`, fields: { status: S('out'), statusBy: S('Μαρία'), statusReportId: S(movId), updatedBy: S('Μαρία') } },
    updateMask: { fieldPaths: ['status', 'statusBy', 'statusReportId', 'updatedBy'] },
    updateTransforms: [{ fieldPath: 'statusAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
  { update: { name: `${orgDocs(A)}/movements/${movId}`, fields: { itemId: S(A_ITEM), itemName: S('Υγρό Α'), type: S('αναφορά'), amount: I(0), quantityBefore: I(1), quantityAfter: I(1), status: S('out'), previousStatus: S('none'), userId: S(aWorker.uid), userDisplayName: S('Μαρία') } },
    currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
])) === 200);
check('Ειδοποιήθηκε ο Διαχειριστής του Α', await waitFor(async () => (await instantOf(A, 'Υγρό Α')).some((d) => d.fields.uid.stringValue === aAdmin.uid)));
await sleep(2000);
const aInstant = await instantOf(A, 'Υγρό Α');
check('…μόνο Διαχειριστές του Α (όχι ο ίδιος ο Εργάτης)', aInstant.length > 0 && aInstant.every((d) => d.fields.uid.stringValue === aAdmin.uid), aInstant.map((d) => d.fields.recipient.stringValue).join(', '));
const aInstantPush = pushOf(aInstant);
check('Η εγγραφή στο notificationLog του Α: push, skipped-emulator, 1 συσκευή', aInstantPush.length === 1 && aInstantPush[0].fields.status.stringValue === 'skipped-emulator' && aInstantPush[0].fields.detail?.stringValue === '1 συσκευές', aInstantPush.map(deliveryOf).join(', '));
check('Κανένας Διαχειριστής του Β δεν ειδοποιήθηκε (κι ας έχουν συσκευές)', (await ownerList(`${orgFs(B)}/notificationLog`)).length === bLogBefore);
check('Κανένας παραλήπτης έξω από τους Διαχειριστές του Α', aInstant.every((d) => d.fields.uid.stringValue === aAdmin.uid) && ![bAdmin.uid, bAdmin2.uid, aWorker.uid].some((uid) => aInstant.some((d) => d.fields.uid.stringValue === uid)));
// Η κίνηση του Εργάτη ΠΡΕΠΕΙ να έχει ώρα server (rules: timestamp == request.time): ώρα συσκευής → 403.
// Μια συσκευή εκτός δικτύου στέλνει serverTimestamp(), που η Firestore λύνει στην άφιξη — άρα 200 (παρακάτω).
const OFF_ITEM = `a-offline-${rand()}`;
const OFF_ITEM2 = `a-offline2-${rand()}`;
for (const id of [OFF_ITEM, OFF_ITEM2]) await fetch(`${orgFs(A)}/items?documentId=${id}`, { method: 'POST', headers: headers(aAdmin), body: JSON.stringify({ fields: { name: S(id === OFF_ITEM ? 'Υγρό εκτός δικτύου' : 'Υγρό μετά τη σύνδεση'), category: S('Υγρά'), unit: S('τεμ.'), status: S('none'), kind: S('consumable'), quantity: I(1) } }) });
const reportOf = (itemId, name, movId, user, timestamp) => [
  { update: { name: `${orgDocs(A)}/items/${itemId}`, fields: { status: S('out'), statusBy: S('Μαρία'), statusReportId: S(movId), updatedBy: S('Μαρία') } },
    updateMask: { fieldPaths: ['status', 'statusBy', 'statusReportId', 'updatedBy'] },
    updateTransforms: [{ fieldPath: 'statusAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
  { update: { name: `${orgDocs(A)}/movements/${movId}`, fields: { itemId: S(itemId), itemName: S(name), type: S('αναφορά'), amount: I(0), quantityBefore: I(1), quantityAfter: I(1), status: S('out'), previousStatus: S('none'), userId: S(user.uid), userDisplayName: S('Μαρία'), ...(timestamp ? { timestamp: { timestampValue: timestamp } } : {}) } },
    currentDocument: { exists: false }, updateTransforms: timestamp ? [] : [{ fieldPath: 'timestamp', setToServerValue: 'REQUEST_TIME' }] },
];
check('Ο Εργάτης στέλνει κίνηση με ώρα συσκευής 2 ώρες πίσω → 403', (await commit(aWorker, reportOf(OFF_ITEM, 'Υγρό εκτός δικτύου', `rep-bad-${rand()}`, aWorker, OFFLINE))) === 403);
check('Εκτός δικτύου → online: ο Εργάτης στέλνει «Τελείωσε» με serverTimestamp (ώρα server στην άφιξη)', (await commit(aWorker, reportOf(OFF_ITEM2, 'Υγρό μετά τη σύνδεση', `rep-on-${rand()}`, aWorker))) === 200);
// Το trigger δεν πρέπει να κοιτά το πεδίο `timestamp` του εγγράφου: κίνηση με ώρα 2 ώρες πίσω (γραμμένη από τον owner, γιατί ο Εργάτης δεν μπορεί πια) ειδοποιεί κανονικά.
check('(owner) κίνηση με παλιό timestamp, που φτάνει τώρα', (await commit({ token: 'owner' }, reportOf(OFF_ITEM, 'Υγρό εκτός δικτύου', `rep-off-${rand()}`, aWorker, OFFLINE))) === 200);
check('…ειδοποιείται ο Διαχειριστής (εγγραφή στο notificationLog του Α)', await waitFor(async () => (await instantOf(A, 'Υγρό εκτός δικτύου')).some((d) => d.fields.uid.stringValue === aAdmin.uid && d.fields.channel.stringValue === 'push')));
check('Τίποτα στο root', (await ownerList(`${DB}/notificationLog`)).length === 0);

section('Triggers: νέα ανάθεση εργασίας (push στον εργάτη)');
{
  const assignJob = (worker, locationName, extra = {}) => fetch(`${orgFs(A)}/jobs?documentId=assign-${rand()}`, { method: 'POST', headers: headers(aAdmin), body: JSON.stringify({ fields: {
    locationId: S('assign-loc'), locationName: S(locationName), locationAddress: S(''), workerId: S(worker.uid), workerName: S(worker.label), status: S('assigned'),
    assignedBy: S(aAdmin.uid), createdAt: { timestampValue: new Date().toISOString() }, ...extra } }) }).then((r) => r.status);
  const products = { assignedProducts: { arrayValue: { values: [1, 2].map((n) => ({ mapValue: { fields: { productId: S(`p${n}`), productName: S(`Π${n}`), count: I(1), sizeMl: I(1000) } } })) } } };
  const newJobLog = async (uid, title) => (await ownerList(`${orgFs(A)}/notificationLog`)).filter((d) => d.fields.kind.stringValue === 'new-job' && d.fields.uid.stringValue === uid && d.fields.title.stringValue === title);
  const bBefore = (await ownerList(`${orgFs(B)}/notificationLog`)).length;

  await ownerPut(`${orgFs(A)}/notificationSettings/${aWorker.uid}`, device('worker'));
  check('Ο Διαχειριστής αναθέτει με 2 προϊόντα', (await assignJob(aWorker, 'Έργο Ν1', products)) === 200);
  check('Ειδοποιείται ο εργάτης: push, με έργο και αριθμό προϊόντων',
    await waitFor(async () => (await newJobLog(aWorker.uid, 'Νέο έργο: Έργο Ν1')).some((d) => d.fields.channel.stringValue === 'push' && d.fields.status.stringValue === 'skipped-emulator' && d.fields.body.stringValue === 'Ανατέθηκε σε εσάς · 2 προϊόντα')));
  check('…μόνο push (καμία εγγραφή email)', (await newJobLog(aWorker.uid, 'Νέο έργο: Έργο Ν1')).every((d) => d.fields.channel.stringValue === 'push' || d.fields.status.stringValue === 'skipped-disabled'));

  check('Ο Διαχειριστής αναθέτει στον εαυτό του', (await assignJob(aAdmin, 'Έργο Ν2')) === 200);
  await sleep(3000);
  check('…δεν παίρνει push (ούτε με συσκευή)', (await newJobLog(aAdmin.uid, 'Νέο έργο: Έργο Ν2')).length === 0);

  await ownerPut(`${orgFs(A)}/notificationSettings/${aWorker.uid}`, { ...device('worker'), newJob: { booleanValue: false } });
  check('Ανάθεση σε εργάτη με κλειστή ρύθμιση', (await assignJob(aWorker, 'Έργο Ν3')) === 200);
  await sleep(3000);
  check('…δεν στέλνεται τίποτα', (await newJobLog(aWorker.uid, 'Νέο έργο: Έργο Ν3')).length === 0);

  await ownerPut(`${orgFs(A)}/notificationSettings/${aWorker.uid}`, { newJob: { booleanValue: true } });
  check('Ανάθεση σε εργάτη χωρίς συσκευή', (await assignJob(aWorker, 'Έργο Ν4')) === 200);
  await waitFor(async () => (await newJobLog(aWorker.uid, 'Νέο έργο: Έργο Ν4')).length > 0);
  check('…καταγράφεται «skipped-no-device»', (await newJobLog(aWorker.uid, 'Νέο έργο: Έργο Ν4')).some((d) => d.fields.status.stringValue === 'skipped-no-device'));
  check('Ο οργανισμός Β δεν ειδοποιήθηκε', (await ownerList(`${orgFs(B)}/notificationLog`)).length === bBefore);
  check('Τίποτα στο root', (await ownerList(`${DB}/notificationLog`)).length === 0);
}

section('Triggers: υποβολή εργασίας');
const A_LOC = `a-loc-${rand()}`;
const A_JOB = `a-job-${rand()}`;
const OFF_JOB = `a-offline-${rand()}`;
await fetch(`${orgFs(A)}/locations?documentId=${A_LOC}`, { method: 'POST', headers: headers(aWorker), body: JSON.stringify({ fields: { name: S('Έργο Α'), address: S(''), active: { booleanValue: true }, createdBy: S(aWorker.uid) } }) });
// Υποβολή με `checkoutAt` 2 ώρες πίσω, που φτάνει στον server τώρα. Ο Εργάτης δεν μπορεί να το γράψει έτσι (τα rules
// ζητούν checkoutAt == ώρα server), οπότε τη γράφει ο owner: ελέγχεται ότι το trigger δεν κοιτά το πεδίο του εγγράφου.
await ownerPut(`${orgFs(A)}/jobs/${OFF_JOB}`, { locationId: S(A_LOC), locationName: S('Έργο Α'), workerId: S(aWorker.uid), workerName: S('Μαρία'), status: S('in_progress') });
await ownerPut(`${orgFs(A)}/jobConsumables/${OFF_JOB}-1`, { jobId: S(OFF_JOB), workerId: S(aWorker.uid), locationId: S(A_LOC), productId: S(A_ITEM), productName: S('Υγρό Α'), packageSizeSnapshot: I(1000), remainingFraction: D(0), consumedAmount: D(1000) });
await ownerPut(`${orgFs(A)}/jobs/${OFF_JOB}`, { locationId: S(A_LOC), locationName: S('Έργο Α'), workerId: S(aWorker.uid), workerName: S('Μαρία'), status: S('submitted'), checkoutAt: { timestampValue: OFFLINE } });
check('Εκτός δικτύου: η υποβολή παίρνει jobCosts', await waitFor(async () => Boolean(await ownerGet(`${orgFs(A)}/jobCosts/${OFF_JOB}`))));
const offCost = await ownerGet(`${orgFs(A)}/jobCosts/${OFF_JOB}`);
check('…με την ώρα της συσκευής (2 ώρες πίσω)', offCost?.checkoutAt?.timestampValue && Math.abs(Date.parse(offCost.checkoutAt.timestampValue) - Date.parse(OFFLINE)) < 1000, offCost?.checkoutAt?.timestampValue);
check('…και σύνολα στην εργασία', await waitFor(async () => Boolean((await ownerGet(`${orgFs(A)}/jobs/${OFF_JOB}`))?.totals)));

const bottle = `${A_JOB}-1`;
check('Ο Εργάτης ξεκινά εργασία με μπουκάλι', (await commit(aWorker, [
  { update: { name: `${orgDocs(A)}/jobs/${A_JOB}`, fields: { locationId: S(A_LOC), locationName: S('Έργο Α'), locationAddress: S(''), workerId: S(aWorker.uid), workerName: S('Μαρία'), status: S('in_progress') } },
    currentDocument: { exists: false }, updateTransforms: ['createdAt', 'checkinAt', 'updatedAt'].map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' })) },
  { update: { name: `${orgDocs(A)}/jobConsumables/${bottle}`, fields: { jobId: S(A_JOB), workerId: S(aWorker.uid), locationId: S(A_LOC), productId: S(A_ITEM), productName: S('Υγρό Α'), packageSizeSnapshot: I(750), remainingFraction: NULL, consumedAmount: NULL } },
    currentDocument: { exists: false }, updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }] },
])) === 200);
const patch = async (user, url, fields, transforms = []) => commit(user, [{ update: { name: url, fields }, updateMask: { fieldPaths: Object.keys(fields) }, updateTransforms: transforms }]);
check('…«Άδειο»', (await patch(aWorker, `${orgDocs(A)}/jobConsumables/${bottle}`, { remainingFraction: I(0), consumedAmount: I(750) })) === 200);
check('…και υποβάλλει', (await patch(aWorker, `${orgDocs(A)}/jobs/${A_JOB}`, { status: S('submitted'), workerNote: S('') }, [{ fieldPath: 'checkoutAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }])) === 200);
check('Το κόστος γράφτηκε στον Α', await waitFor(async () => Boolean(await ownerGet(`${orgFs(A)}/jobCosts/${A_JOB}`))));
const stats = await ownerGet(`${orgFs(A)}/locationStats/${A_LOC}`);
const amounts = (stats?.products?.mapValue?.fields?.[A_ITEM]?.arrayValue?.values ?? []).map((v) => Number(v.integerValue ?? v.doubleValue)).sort((a, b) => a - b);
check('Το locationStats γράφτηκε στον Α: 750 ml και 1000 ml (και η υποβολή εκτός δικτύου)', JSON.stringify(amounts) === '[750,1000]', JSON.stringify(amounts));
check('…και τα σύνολα στην εργασία', Boolean((await ownerGet(`${orgFs(A)}/jobs/${A_JOB}`))?.totals));
check('…και η υποβολή εκτός δικτύου μέτρησε στον μέσο όρο του έργου', (stats?.jobIds?.arrayValue?.values ?? []).some((v) => v.stringValue === OFF_JOB));
check('Τίποτα στον Β', (await ownerList(`${orgFs(B)}/jobCosts`)).length === 0 && (await ownerList(`${orgFs(B)}/locationStats`)).length === 0);
check('Τίποτα στο root', (await ownerList(`${DB}/jobCosts`)).length === 0 && (await ownerList(`${DB}/locationStats`)).length === 0);

section('Triggers: καθυστερημένη και δεύτερη εκτέλεση της υποβολής');
const ownerDoc = async (url) => (await fetch(url, { headers: OWNER })).json();
const LATE_JOB = `a-late-${rand()}`;
const TEN_MIN_AGO = new Date(Date.now() - 10 * 60_000).toISOString();
await ownerPut(`${orgFs(A)}/itemPrices/${A_ITEM}`, { price: D(10) });
// Επίσημο μέγεθος συσκευασίας: χωρίς αυτό το κόστος είναι «—» (null).
await fetch(`${orgFs(A)}/items/${A_ITEM}?updateMask.fieldPaths=packageSizeMl`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { packageSizeMl: I(1000) } }) });
await ownerPut(`${orgFs(A)}/jobConsumables/${LATE_JOB}-1`, { jobId: S(LATE_JOB), workerId: S(aWorker.uid), locationId: S(A_LOC), productId: S(A_ITEM), productName: S('Υγρό Α'), packageSizeSnapshot: I(500), remainingFraction: D(0), consumedAmount: D(500) });
// Η εργασία γράφεται κατευθείαν ως υποβληθείσα (δημιουργία, όχι αλλαγή): το onDocumentUpdated δεν τρέχει, σαν το
// trigger να μην έχει έρθει ακόμη. Η υποβολή έγινε πριν από 10 λεπτά.
await ownerPut(`${orgFs(A)}/jobs/${LATE_JOB}`, { locationId: S(A_LOC), locationName: S('Έργο Α'), workerId: S(aWorker.uid), workerName: S('Μαρία'), status: S('submitted'), checkoutAt: { timestampValue: TEN_MIN_AGO } });
await sleep(1500);
check('Πριν τρέξει ο handler: χωρίς σύνολα και χωρίς jobCosts', !(await ownerGet(`${orgFs(A)}/jobs/${LATE_JOB}`))?.totals && !(await ownerGet(`${orgFs(A)}/jobCosts/${LATE_JOB}`)));
const late = await call('e2eRunJobSubmitted', { orgId: A, jobId: LATE_JOB });
const lateCost = await ownerGet(`${orgFs(A)}/jobCosts/${LATE_JOB}`);
check('Καθυστερημένη εκτέλεση (10\' μετά την υποβολή): σύνολα στην εργασία', late.result?.ok === true && Boolean((await ownerGet(`${orgFs(A)}/jobs/${LATE_JOB}`))?.totals), JSON.stringify(late.error ?? ''));
check('…και jobCosts με την τιμή της στιγμής (500 ml από 1000 ml × 10 € = 5 €)', Number(lateCost?.costTotal?.doubleValue ?? lateCost?.costTotal?.integerValue) === 5, JSON.stringify(lateCost?.costTotal));
const statsLate = await ownerGet(`${orgFs(A)}/locationStats/${A_LOC}`);
check('…και μέτρησε στον μέσο όρο του έργου', (statsLate?.jobIds?.arrayValue?.values ?? []).some((v) => v.stringValue === LATE_JOB));

// Δεύτερη εκτέλεση, αφού η εργασία έχει φύγει από το jobIds (σαν να ακολούθησαν 100 υποβολές στο ίδιο έργο) και η
// τιμή έχει αλλάξει: τίποτα δεν πρέπει να αλλάξει.
const keptIds = (statsLate?.jobIds?.arrayValue?.values ?? []).filter((v) => v.stringValue !== LATE_JOB);
await fetch(`${orgFs(A)}/locationStats/${A_LOC}?updateMask.fieldPaths=jobIds`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { jobIds: { arrayValue: { values: keptIds } } } }) });
await ownerPut(`${orgFs(A)}/itemPrices/${A_ITEM}`, { price: D(99) });
const snapshot = async () => JSON.stringify(await Promise.all([`jobCosts/${LATE_JOB}`, `jobs/${LATE_JOB}`, `locationStats/${A_LOC}`].map(async (p) => {
  const doc = await ownerDoc(`${orgFs(A)}/${p}`);
  return [doc.updateTime, doc.fields];
})));
const beforeRetry = await snapshot();
const retry = await call('e2eRunJobSubmitted', { orgId: A, jobId: LATE_JOB });
check('Δεύτερη εκτέλεση (εκτός jobIds, νέα τιμή): ο handler τελειώνει κανονικά', retry.result?.ok === true, JSON.stringify(retry.error ?? ''));
check('…και jobCosts, σύνολα, locationStats και μέσος όρος μένουν ίδια, έγγραφο προς έγγραφο', (await snapshot()) === beforeRetry);

// ── 4. Ημερήσια σύνοψη ──
section('Ημερήσια σύνοψη');
const clock = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((p) => [p.type, p.value]));
const time = `${clock.hour}:${clock.minute}`;
const dueSettings = { dailySummary: { mapValue: { fields: { push: { booleanValue: true }, email: { booleanValue: false }, time: S(time) } } }, ...device('summary') };
for (const [org, uid] of [[A, aAdmin.uid], [B, bAdmin.uid], [C, cAdminUid]]) await ownerPut(`${orgFs(org)}/notificationSettings/${uid}`, dueSettings);
const summaryLog = async (org) => (await ownerList(`${orgFs(org)}/notificationLog`)).filter((d) => d.fields.kind.stringValue === 'daily-summary');

const run = await call('e2eRunDailySummaries', { now: new Date().toISOString() });
const byOrg = Object.fromEntries((run.result?.results ?? []).map((r) => [r.id, r]));
check('Ο βρόχος πέρασε μόνο από τους ενεργούς (Α, Β)', Object.keys(byOrg).sort().join(',') === [A, B].join(','), JSON.stringify(Object.keys(byOrg)) + (run.error ? JSON.stringify(run.error) : ''));
const textOf = (org) => byOrg[org]?.value?.summary ?? '';
check('Σύνοψη Α: μόνο το είδος του Α', textOf(A).includes('Υγρό Α') && !textOf(A).includes('Υγρό Β') && !textOf(A).includes('Υγρό Γ'), textOf(A).split('\n')[0]);
check('Σύνοψη Β: μόνο το είδος του Β', textOf(B).includes('Υγρό Β') && !textOf(B).includes('Υγρό Α') && !textOf(B).includes('Υγρό Γ'), textOf(B).split('\n')[0]);
check('Κάθε σύνοψη πήγε στον Διαχειριστή του οργανισμού της', byOrg[A]?.value?.recipients === 1 && byOrg[B]?.value?.recipients === 1);
const [aSummary, bSummary, cSummary] = await Promise.all([summaryLog(A), summaryLog(B), summaryLog(C)]);
check('Καταγραφή στον Α: μόνο ο Διαχειριστής του Α, μόνο «Υγρό Α»', aSummary.length > 0 && aSummary.every((d) => d.fields.uid.stringValue === aAdmin.uid && d.fields.body.stringValue.includes('Υγρό Α') && !d.fields.body.stringValue.includes('Υγρό Β')));
check('Καταγραφή στον Β: μόνο ο Διαχειριστής του Β, μόνο «Υγρό Β»', bSummary.length > 0 && bSummary.every((d) => d.fields.uid.stringValue === bAdmin.uid && d.fields.body.stringValue.includes('Υγρό Β') && !d.fields.body.stringValue.includes('Υγρό Α')));
check('Οι συνόψεις: push, skipped-emulator, 1 συσκευή', [...pushOf(aSummary), ...pushOf(bSummary)].length === 2 && [...pushOf(aSummary), ...pushOf(bSummary)].every((d) => d.fields.status.stringValue === 'skipped-emulator' && d.fields.detail?.stringValue === '1 συσκευές'), [...pushOf(aSummary), ...pushOf(bSummary)].map(deliveryOf).join(', '));
// Μετά τη σύνοψη και το «Τελείωσε» ο server δεν έγραψε στο root καμία συλλογή εκτός από τις global
// (το meta/setup μένει στη λίστα μέχρι το βήμα 7, αλλά εδώ δεν το γράφει κανείς).
const rootCols = await listRootCollections();
const strays = rootCols.filter((name) => !ROOT_COLLECTIONS.includes(name));
check('Στο root: καμία συλλογή εκτός από τις global', strays.length === 0, `υπάρχουν: ${rootCols.join(',')}`);
check('…ούτε notificationLog ούτε notificationSettings', !rootCols.includes('notificationLog') && !rootCols.includes('notificationSettings'));
check('Ο ανενεργός Γ: καμία σύνοψη', cSummary.length === 0 && !(await ownerGet(`${orgFs(C)}/notificationSettings/${cAdminUid}`))?.lastSummaryDate);

// Δεύτερη φορά, με σφάλμα στον Α: ο Β συνεχίζει. Ο Α ταξινομείται πρώτος, άρα το σφάλμα γίνεται πριν τον Β.
for (const [org, uid] of [[A, aAdmin.uid], [B, bAdmin.uid]]) await ownerPut(`${orgFs(org)}/notificationSettings/${uid}`, dueSettings);
const failing = await call('e2eRunDailySummaries', { now: new Date().toISOString(), failOrgs: [A] });
const failed = Object.fromEntries((failing.result?.results ?? []).map((r) => [r.id, r]));
check('Σφάλμα στον Α: καταγράφεται', failed[A]?.ok === false && /δοκιμαστικό σφάλμα/.test(failed[A]?.error ?? ''), JSON.stringify(failed[A]));
check('…και ο Β στέλνει κανονικά', failed[B]?.ok === true && failed[B]?.value?.recipients === 1 && (await summaryLog(B)).length === bSummary.length * 2, JSON.stringify(failed[B]?.value?.recipients));
check('…ο Α δεν έστειλε δεύτερη φορά', (await summaryLog(A)).length === aSummary.length);

await save();
