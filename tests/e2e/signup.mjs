// Αίτηση εγγραφής (requestSignup) και rules των signupRequests / signupAttempts, με απευθείας κλήσεις API, χωρίς UI.
// Ένας νέος λογαριασμός (χωρίς claims) διαβάζει μόνο το δικό του signupRequests και δεν αγγίζει τίποτα άλλο.
//
// Rollback της εγγραφής: ΔΕΝ καλύπτεται εδώ. Στον emulator δεν υπάρχει καθαρός τρόπος να αποτύχει το write του
// signupRequests αφού πέρασε το createUser (το uid βγαίνει από το Auth και τα rules δεν ισχύουν για τον server)·
// καλύπτεται μόνο από το unit test (tests/signup.test.ts, «αποτυχία εγγραφής → rollback με deleteUser»).
import { writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { newOrganization } from './orgs.mjs';
import { DB, orgFs } from './paths.mjs';
import { AUTH_HOST, call, decodeToken, passwordFor, signInWithPassword } from './helpers/auth.mjs';

const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const ORG = 'org-signup';
const IDENTITY = `${AUTH_HOST}/identitytoolkit.googleapis.com/v1`;

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const section = (title) => results.push(`— ${title} —`);
const save = () =>
  writeFile(new URL('./.output/signup.txt', import.meta.url), `${results.join('\n')}\n\n${results.filter((r) => !r.startsWith('—')).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => {
  results.push(`✗ ΔΙΑΚΟΠΗ: ${e?.stack || e}`);
  failures += 1;
  await save();
  process.exit(1);
};
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const S = (v) => ({ stringValue: v });
const rand = () => Math.random().toString(36).slice(2, 8);

// Το όριο ανά IP μετρά όλες τις κλήσεις του emulator μαζί (όλες από το ίδιο socket): καθαρίζεται πριν και μετά,
// ώστε να μην επηρεάσει ούτε αυτό το σενάριο ούτε τα επόμενα.
const clearAttempts = async () => {
  const listed = await (await fetch(`${DB}/signupAttempts?pageSize=100`, { headers: OWNER })).json();
  for (const doc of listed.documents ?? []) await fetch(`http://127.0.0.1:8180/v1/${doc.name}`, { method: 'DELETE', headers: OWNER });
};

const ownerPut = async (url, fields) => {
  const res = await fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`owner ${url}: ${res.status} ${await res.text()}`);
};
const ownerGet = async (url) => {
  const res = await fetch(url, { headers: OWNER });
  return { status: res.status, body: await res.json() };
};

const send = async (user, method, url, body) =>
  (await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).status;
const getDoc = (user, url) => send(user, 'GET', url);
const query = (user, parent, from) => send(user, 'POST', `${parent}:runQuery`, { structuredQuery: { from: [from] } });

const PASSWORD = passwordFor('signup');
const request = (overrides = {}) => ({ orgName: 'Εταιρεία Δοκιμής', name: 'Νέος Χρήστης', email: `new-${rand()}@e2e.test`, password: PASSWORD, ...overrides });
const statusOf = (response) => response.error?.status ?? (response.result ? 'OK' : 'ΑΓΝΩΣΤΟ');

await clearAttempts();

// ── Ένας υπαρκτός οργανισμός με δεδομένα σε κάθε συλλογή ──
const admin = await newOrganization('Υπαρκτός', 'Διαχειριστής', { orgId: ORG, adminEmail: `admin-${rand()}@e2e.test`, adminPassword: PASSWORD });
const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const orgBlock = rules.slice(rules.indexOf('match /organizations/{orgId} {'));
const collections = [...orgBlock.matchAll(/^ {6}match \/(\w+)\/\{/gm)].map((m) => m[1]).sort();
check(`Setup: βρέθηκαν οι συλλογές του οργανισμού από τα rules (${collections.length})`, collections.length >= 10, collections.join(', '));
for (const coll of collections) await ownerPut(`${orgFs(ORG)}/${coll}/target`, { name: S('δεδομένα οργανισμού') });

// ── 1. Επιτυχημένη αίτηση ──
section('Αίτηση εγγραφής');
const first = request();
const ok = await call('requestSignup', first);
check('requestSignup → { ok: true }, χωρίς σύνδεση', ok.result?.ok === true, JSON.stringify(ok));

const session = await signInWithPassword(first.email, first.password);
check('Ο νέος λογαριασμός συνδέεται με email + κωδικό', Boolean(session.idToken), JSON.stringify(session.error ?? {}));
const user = { uid: session.localId, token: session.idToken };
const claims = decodeToken(session.idToken);
check('Το token δεν έχει claim orgId', claims.orgId === undefined, JSON.stringify(claims));
const lookup = await (await fetch(`${IDENTITY}/accounts:lookup?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: user.token }) })).json();
const account = lookup.users?.[0];
check('Ο λογαριασμός Auth δεν έχει custom claims και έχει displayName', account !== undefined && !account.customAttributes && account.displayName === first.name, JSON.stringify(account));

const stored = await ownerGet(`${DB}/signupRequests/${user.uid}`);
const f = stored.body.fields ?? {};
check(
  'signupRequests/{uid}: status pending, orgName, name, email, createdAt',
  stored.status === 200 && f.status?.stringValue === 'pending' && f.orgName?.stringValue === first.orgName && f.name?.stringValue === first.name && f.email?.stringValue === first.email.toLowerCase() && Boolean(f.createdAt?.timestampValue),
  JSON.stringify(f)
);
check('Ο κωδικός δεν γράφηκε πουθενά στην αίτηση', !JSON.stringify(stored.body).includes(first.password));
const accessCode = await ownerGet(`${orgFs(ORG)}/accessCodes/${user.uid}`);
check('Η αίτηση δεν έφτιαξε χρήστη σε οργανισμό', accessCode.status === 404);

// ── 2. Σφάλματα ──
section('Σφάλματα');
const dup = await call('requestSignup', request({ email: first.email.toUpperCase() }));
check('Διπλό email (και με κεφαλαία) → already-exists', statusOf(dup) === 'ALREADY_EXISTS' && dup.error?.message === 'Το email χρησιμοποιείται ήδη', JSON.stringify(dup));
const invalid = {
  'κενό orgName': request({ orgName: '   ' }),
  'orgName 1 χαρακτήρα': request({ orgName: 'Α' }),
  'κωδικός 7 χαρακτήρες': request({ password: '1234567' }),
  'κωδικός χωρίς κεφαλαίο': request({ password: 'abcdefg1!' }),
  'κωδικός χωρίς σύμβολο': request({ password: 'Abcdefgh1' }),
  'κωδικός με ελληνικό κεφαλαίο': request({ password: 'Αβγδεζη!1' }),
  'άκυρο email': request({ email: 'not-an-email' }),
  'κενό όνομα': request({ name: '' }),
};
for (const [what, data] of Object.entries(invalid)) {
  const response = await call('requestSignup', data);
  check(`${what} → invalid-argument`, statusOf(response) === 'INVALID_ARGUMENT', JSON.stringify(response));
}
const ghost = await signInWithPassword(invalid['κωδικός 7 χαρακτήρες'].email, '1234567');
check('Η άκυρη αίτηση δεν άφησε λογαριασμό Auth', !ghost.idToken);

// ── 3. Ο νέος λογαριασμός: τι βλέπει ──
section('Ο νέος λογαριασμός στα rules');
const second = request();
check('Δεύτερη αίτηση άλλου χρήστη', (await call('requestSignup', second)).result?.ok === true);
const other = await signInWithPassword(second.email, second.password);
const requestUrl = `${DB}/signupRequests/${user.uid}`;
const otherUrl = `${DB}/signupRequests/${other.localId}`;

check('Διαβάζει το δικό του signupRequests/{uid} → επιτρέπεται (200)', (await getDoc(user, requestUrl)) === 200);
const writes = {
  'update status → approved': await send(user, 'PATCH', `${requestUrl}?updateMask.fieldPaths=status&currentDocument.exists=true`, { fields: { status: S('approved') } }),
  'update orgName': await send(user, 'PATCH', `${requestUrl}?updateMask.fieldPaths=orgName&currentDocument.exists=true`, { fields: { orgName: S('Άλλη') } }),
  delete: await send(user, 'DELETE', requestUrl),
  'create νέο έγγραφο στο δικό του id': await send(user, 'POST', `${DB}/signupRequests?documentId=${encodeURIComponent(`x-${rand()}`)}`, { fields: { status: S('approved') } }),
};
const leakedWrites = Object.entries(writes).filter(([, status]) => status !== 403);
check(`Δικό του signupRequests: ${Object.keys(writes).join(', ')} → 403`, leakedWrites.length === 0, leakedWrites.map(([op, status]) => `${op} ${status}`).join(', '));
const after = await ownerGet(requestUrl);
check('Η αίτηση έμεινε pending', after.body.fields?.status?.stringValue === 'pending' && after.body.fields?.orgName?.stringValue === first.orgName);

const others = {
  get: await getDoc(user, otherUrl),
  update: await send(user, 'PATCH', `${otherUrl}?updateMask.fieldPaths=status&currentDocument.exists=true`, { fields: { status: S('approved') } }),
  delete: await send(user, 'DELETE', otherUrl),
  'list (collection)': await getDoc(user, `${DB}/signupRequests`),
  runQuery: await query(user, DB, { collectionId: 'signupRequests' }),
  collectionGroup: await query(user, DB, { collectionId: 'signupRequests', allDescendants: true }),
};
const leakedOthers = Object.entries(others).filter(([, status]) => status !== 403);
check(`signupRequests άλλου χρήστη: ${Object.keys(others).join(', ')} → 403`, leakedOthers.length === 0, leakedOthers.map(([op, status]) => `${op} ${status}`).join(', '));
check('Χωρίς σύνδεση: signupRequests → 403', (await getDoc(null, requestUrl)) === 403);

const attemptDocs = (await (await fetch(`${DB}/signupAttempts?pageSize=10`, { headers: OWNER })).json()).documents ?? [];
check('Setup: υπάρχει έγγραφο ορίου στο signupAttempts (το γράφει ο server)', attemptDocs.length > 0);
const attemptUrl = `http://127.0.0.1:8180/v1/${attemptDocs[0]?.name}`;
const attempts = {
  get: await getDoc(user, attemptUrl),
  list: await getDoc(user, `${DB}/signupAttempts`),
  runQuery: await query(user, DB, { collectionId: 'signupAttempts' }),
  create: await send(user, 'POST', `${DB}/signupAttempts?documentId=ip_${rand()}`, { fields: { count: { integerValue: '0' } } }),
  update: await send(user, 'PATCH', `${attemptUrl}?updateMask.fieldPaths=count&currentDocument.exists=true`, { fields: { count: { integerValue: '0' } } }),
  delete: await send(user, 'DELETE', attemptUrl),
};
const leakedAttempts = Object.entries(attempts).filter(([, status]) => status !== 403);
check(`signupAttempts: ${Object.keys(attempts).join(', ')} → 403`, leakedAttempts.length === 0, leakedAttempts.map(([op, status]) => `${op} ${status}`).join(', '));

// ── 4. Καμία πρόσβαση σε οργανισμό ──
section('Χωρίς claim orgId, καμία πρόσβαση σε οργανισμό');
check(`organizations/${ORG}: get, update, delete → 403`, [await getDoc(user, `${DB}/organizations/${ORG}`), await send(user, 'PATCH', `${DB}/organizations/${ORG}?updateMask.fieldPaths=active&currentDocument.exists=true`, { fields: { active: { booleanValue: false } } }), await send(user, 'DELETE', `${DB}/organizations/${ORG}`)].every((s) => s === 403));
for (const coll of collections) {
  const statuses = {
    get: await getDoc(user, `${orgFs(ORG)}/${coll}/target`),
    list: await getDoc(user, `${orgFs(ORG)}/${coll}`),
    runQuery: await query(user, orgFs(ORG), { collectionId: coll }),
    collectionGroup: await query(user, DB, { collectionId: coll, allDescendants: true }),
    create: await send(user, 'POST', `${orgFs(ORG)}/${coll}?documentId=x-${rand()}`, { fields: { name: S('x') } }),
    update: await send(user, 'PATCH', `${orgFs(ORG)}/${coll}/target?updateMask.fieldPaths=name&currentDocument.exists=true`, { fields: { name: S('x') } }),
    delete: await send(user, 'DELETE', `${orgFs(ORG)}/${coll}/target`),
  };
  const leaked = Object.entries(statuses).filter(([, status]) => status !== 403);
  check(`${coll}: ${Object.keys(statuses).join(', ')} → 403`, leaked.length === 0, leaked.map(([op, status]) => `${op} ${status}`).join(', '));
}
const intact = await Promise.all(collections.map(async (coll) => (await ownerGet(`${orgFs(ORG)}/${coll}/target`)).body.fields?.name?.stringValue));
check('Τα δεδομένα του οργανισμού έμειναν ανέπαφα', intact.every((value) => value === 'δεδομένα οργανισμού'));
const members = await ownerGet(`${orgFs(ORG)}/accessCodes`);
check('Ο νέος λογαριασμός δεν μπήκε στον οργανισμό', !(members.body.documents ?? []).some((d) => d.name.endsWith(`/accessCodes/${user.uid}`)));

// ── 5. Callable με requireMember ──
section('Callables που θέλουν μέλος');
const memberCalls = {
  createAccessCode: { label: 'Εισβολέας', email: `x-${rand()}@e2e.test`, password: PASSWORD, role: 'admin' },
  setAccessCodeRole: { uid: user.uid, role: 'admin' },
  resetAccessCode: { uid: admin.adminUid, password: PASSWORD },
};
for (const [name, data] of Object.entries(memberCalls)) {
  const signedIn = await call(name, data, user.token);
  check(`${name} ως νέος λογαριασμός → permission-denied`, statusOf(signedIn) === 'PERMISSION_DENIED', JSON.stringify(signedIn));
  const anonymous = await call(name, data);
  check(`${name} χωρίς σύνδεση → unauthenticated`, statusOf(anonymous) === 'UNAUTHENTICATED', JSON.stringify(anonymous));
}
const afterCalls = await signInWithPassword(first.email, first.password);
check('Ο νέος λογαριασμός δεν απέκτησε claim ούτε μετά τις κλήσεις', decodeToken(afterCalls.idToken).orgId === undefined);

// ── 6. Όριο ανά IP ──
section('Όριο αιτήσεων ανά IP');
// Έχουν μετρηθεί: η πρώτη, το διπλό email και η δεύτερη (οι άκυρες δεν μετρούν, γιατί ελέγχονται πριν το όριο).
const counted = (await ownerGet(attemptDocs[0].name ? `http://127.0.0.1:8180/v1/${attemptDocs[0].name}` : '')).body.fields?.count?.integerValue;
check('Το όριο μέτρησε 3 αιτήσεις (όχι τις άκυρες)', counted === '3', `count=${counted}`);
const extra = [request(), request()];
const extraResults = [];
for (const data of extra) extraResults.push(statusOf(await call('requestSignup', data)));
check('4η και 5η αίτηση της ώρας περνούν', extraResults.every((s) => s === 'OK'), extraResults.join(', '));
const blocked = request();
const sixth = await call('requestSignup', blocked);
check('6η αίτηση με την ίδια IP → resource-exhausted', statusOf(sixth) === 'RESOURCE_EXHAUSTED', JSON.stringify(sixth));
const noAccount = await signInWithPassword(blocked.email, blocked.password);
check('Η απορριφθείσα αίτηση δεν έφτιαξε λογαριασμό', !noAccount.idToken);
const blockedInvalid = await call('requestSignup', request({ orgName: '' }));
check('Άκυρη αίτηση μετά το όριο → πάλι invalid-argument (ελέγχεται πρώτη)', statusOf(blockedInvalid) === 'INVALID_ARGUMENT');
const requestsAfter = (await (await fetch(`${DB}/signupRequests?pageSize=100`, { headers: OWNER })).json()).documents ?? [];
check('Στο signupRequests υπάρχουν μόνο οι 4 επιτυχημένες', requestsAfter.length === 4, `${requestsAfter.length}`);

await clearAttempts();
const leftover = (await (await fetch(`${DB}/signupAttempts?pageSize=10`, { headers: OWNER })).json()).documents ?? [];
check('Το signupAttempts καθαρίστηκε για τα επόμενα σενάρια', leftover.length === 0);

await save();
process.exit(failures === 0 ? 0 : 1);
