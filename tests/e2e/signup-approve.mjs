// Έγκριση / απόρριψη / καθαρισμός αιτήσεων με το script signup-requests (functions/scripts/signup-requests.mjs):
//   requestSignup → approve → ο χρήστης συνδέεται ως Διαχειριστής του ΝΕΟΥ οργανισμού και δεν βλέπει άλλον οργανισμό·
//   reject → status rejected με τον λόγο και καμία πρόσβαση· cleanup → δεν αγγίζει μέλη οργανισμών·
//   browser: η οθόνη αναμονής γίνεται μόνη της η εφαρμογή μετά το approve (χωρίς reload).
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { newOrganization } from './orgs.mjs';
import { DB, orgFs } from './paths.mjs';
import { call, decodeToken, passwordFor, signInWithPassword } from './helpers/auth.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const SCRIPT = fileURLToPath(new URL('../../functions/scripts/signup-requests.mjs', import.meta.url));
const APP = 'http://localhost:5273/';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const EMU = 'http://127.0.0.1:8180/v1';
const OTHER_ORG = 'org-approve-other';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const section = (title) => results.push(`— ${title} —`);
const save = () => writeFile(path.join(HERE, 'signup-approve.txt'), `${results.join('\n')}\n\n${results.filter((r) => !r.startsWith('—')).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => {
  results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`);
  failures += 1;
  await save();
  process.exit(1);
};
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const S = (v) => ({ stringValue: v });
const rand = () => Math.random().toString(36).slice(2, 8);
const PASSWORD = passwordFor('approve');

/** Το script, στο δοκιμαστικό σετ (8180/9199): πάντα με ρητές μεταβλητές, ώστε να μην αγγίξει το κανονικό σετ. */
const run = (...args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199', GCLOUD_PROJECT: 'demo-stocktracer', RESEND_API_KEY: '' },
  });
  return { status, out: `${stdout}${stderr}` };
};
const orgIdOf = (out) => out.match(/\(([A-Za-z0-9]{20})\)/)?.[1];

const ownerGet = async (url) => {
  const res = await fetch(url, { headers: OWNER });
  return { status: res.status, fields: (await res.json()).fields ?? {} };
};
const ownerPut = async (url, fields) => {
  const res = await fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`owner ${url}: ${res.status} ${await res.text()}`);
};
const clearAttempts = async () => {
  const listed = await (await fetch(`${DB}/signupAttempts?pageSize=100`, { headers: OWNER })).json();
  for (const doc of listed.documents ?? []) await fetch(`${EMU}/${doc.name}`, { method: 'DELETE', headers: OWNER });
};
const send = async (user, method, url, body) =>
  (await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).status;
const get = (user, url) => send(user, 'GET', url);
const runQuery = (user, parent, collectionId) => send(user, 'POST', `${parent}:runQuery`, { structuredQuery: { from: [{ collectionId }] } });

/** Αίτηση μέσω της callable και σύνδεση του νέου λογαριασμού. */
const apply = async (orgName, name) => {
  const email = `apply-${rand()}@e2e.test`;
  const response = await call('requestSignup', { orgName, name, email, password: PASSWORD });
  if (response.result?.ok !== true) throw new Error(`requestSignup: ${JSON.stringify(response)}`);
  const session = await signInWithPassword(email, PASSWORD);
  return { email, uid: session.localId, token: session.idToken };
};
/** Νέο token μετά την αλλαγή claims (όπως κάνει ο client με getIdTokenResult(true)). */
const signInAgain = async (user) => {
  const session = await signInWithPassword(user.email, PASSWORD);
  return { ...user, token: session.idToken, claims: decodeToken(session.idToken) };
};
const requestOf = (uid) => ownerGet(`${DB}/signupRequests/${uid}`);

await clearAttempts();

// ── Ένας ΑΛΛΟΣ οργανισμός με δεδομένα ──
const otherOrg = await newOrganization('Άλλος οργανισμός', 'Άλλος Διαχειριστής', { orgId: OTHER_ORG, adminEmail: `other-${rand()}@e2e.test`, adminPassword: PASSWORD });
for (const coll of ['items', 'movements', 'jobs']) await ownerPut(`${orgFs(OTHER_ORG)}/${coll}/target`, { name: S('δεδομένα άλλου οργανισμού') });

// ── 1. list ──
section('list');
const approved = await apply('Εταιρεία Έγκρισης', 'Νίκος Έγκρισης');
const listed = run('list');
check('list: τυπώνει την εκκρεμή αίτηση (uid, εταιρεία, email, pending, ηλικία)', listed.status === 0 && listed.out.includes(approved.uid) && listed.out.includes('Εταιρεία Έγκρισης') && listed.out.includes(approved.email) && listed.out.includes('pending'), listed.out);
check('list: ο κωδικός δεν τυπώνεται πουθενά', !listed.out.includes(PASSWORD));
check('list --status rejected: δεν τη δείχνει', !run('list', '--status', 'rejected').out.includes(approved.uid));
check('list --status foo → σφάλμα χρήσης', run('list', '--status', 'foo').status === 1);

// ── 2. approve ──
section('approve');
const unknown = run('approve', `nope-${rand()}`);
check('approve άγνωστου uid → σφάλμα, καμία αλλαγή', unknown.status === 1 && unknown.out.includes('Δεν υπάρχει αίτηση'));

const dry = run('approve', approved.uid, '--dry-run');
check('approve --dry-run: τυπώνει τα βήματα με τη σειρά', dry.status === 0 && /1\. Firestore: organizations\/.*2\. Auth: claims.*3\. Firestore: organizations\/.*accessCodes.*4\. Firestore: signupRequests/s.test(dry.out), dry.out);
check('approve --dry-run: η αίτηση μένει pending, χωρίς claims', (await requestOf(approved.uid)).fields.status?.stringValue === 'pending' && decodeToken((await signInWithPassword(approved.email, PASSWORD)).idToken).orgId === undefined);

const done = run('approve', approved.uid);
const orgId = orgIdOf(done.out);
check('approve: εγκρίνεται, τυπώνει το id του οργανισμού', done.status === 0 && Boolean(orgId) && done.out.includes('Εγκρίθηκε ο οργανισμός «Εταιρεία Έγκρισης»'), done.out);
check('approve: χωρίς κλειδί Resend → προειδοποίηση (ή emulator), όχι αποτυχία', /Δεν στάλθηκε email/.test(done.out));
const stored = (await requestOf(approved.uid)).fields;
check('Η αίτηση: status approved, orgId, decidedAt, decidedBy script', stored.status?.stringValue === 'approved' && stored.orgId?.stringValue === orgId && Boolean(stored.decidedAt?.timestampValue) && stored.decidedBy?.stringValue === 'script', JSON.stringify(stored));
const org = await ownerGet(`${DB}/organizations/${orgId}`);
check('Ο οργανισμός: όνομα της αίτησης, active, createdAt', org.fields.name?.stringValue === 'Εταιρεία Έγκρισης' && org.fields.active?.booleanValue === true && Boolean(org.fields.createdAt));
const code = await ownerGet(`${orgFs(orgId)}/accessCodes/${approved.uid}`);
check('accessCodes/{uid}: label, email, role admin, orgId', code.fields.label?.stringValue === 'Νίκος Έγκρισης' && code.fields.email?.stringValue === approved.email && code.fields.role?.stringValue === 'admin' && code.fields.orgId?.stringValue === orgId, JSON.stringify(code.fields));

const member = await signInAgain(approved);
check('Μετά το approve το νέο token έχει claim orgId', member.claims.orgId === orgId, JSON.stringify(member.claims));
await ownerPut(`${orgFs(orgId)}/items/target`, { name: S('δεδομένα νέου οργανισμού') });
for (const coll of ['items', 'accessCodes']) {
  check(`Διαβάζει ${coll} του ΝΕΟΥ οργανισμού → 200`, (await runQuery(member, orgFs(orgId), coll)) === 200);
}
check('Διαβάζει το έγγραφο του οργανισμού του → 200', (await get(member, `${DB}/organizations/${orgId}`)) === 200);
const created = await call('createAccessCode', { label: 'Εργάτης Δοκιμής', email: `w-${rand()}@e2e.test`, password: PASSWORD, role: 'worker' }, member.token);
check('Είναι Διαχειριστής: η createAccessCode (requireAdmin) περνά', created.result !== undefined && created.error === undefined, JSON.stringify(created));

section('approve: ο νέος Διαχειριστής δεν βλέπει άλλον οργανισμό (όπως το org-isolation)');
const foreign = {
  'get items/target': await get(member, `${orgFs(OTHER_ORG)}/items/target`),
  'list items': await get(member, `${orgFs(OTHER_ORG)}/items`),
  'runQuery items': await runQuery(member, orgFs(OTHER_ORG), 'items'),
  'runQuery movements': await runQuery(member, orgFs(OTHER_ORG), 'movements'),
  'runQuery jobs': await runQuery(member, orgFs(OTHER_ORG), 'jobs'),
  'runQuery accessCodes': await runQuery(member, orgFs(OTHER_ORG), 'accessCodes'),
  'get organizations/{άλλος}': await get(member, `${DB}/organizations/${OTHER_ORG}`),
  'update items/target': await send(member, 'PATCH', `${orgFs(OTHER_ORG)}/items/target?updateMask.fieldPaths=name&currentDocument.exists=true`, { fields: { name: S('x') } }),
  'delete items/target': await send(member, 'DELETE', `${orgFs(OTHER_ORG)}/items/target`),
  'create items': await send(member, 'POST', `${orgFs(OTHER_ORG)}/items?documentId=x-${rand()}`, { fields: { name: S('x') } }),
  collectionGroup: await send(member, 'POST', `${DB}:runQuery`, { structuredQuery: { from: [{ collectionId: 'items', allDescendants: true }] } }),
};
const leaked = Object.entries(foreign).filter(([, status]) => status !== 403);
check(`Άλλος οργανισμός: ${Object.keys(foreign).join(', ')} → 403`, leaked.length === 0, leaked.map(([op, status]) => `${op} ${status}`).join(', '));
check('Τα δεδομένα του άλλου οργανισμού έμειναν ανέπαφα', (await ownerGet(`${orgFs(OTHER_ORG)}/items/target`)).fields.name?.stringValue === 'δεδομένα άλλου οργανισμού');
const root = {
  'signupRequests άλλου': await get(member, `${DB}/signupRequests/${OTHER_ORG}`),
  'signupRequests (λίστα)': await runQuery(member, DB, 'signupRequests'),
  signupAttempts: await runQuery(member, DB, 'signupAttempts'),
};
check('signupRequests άλλων και signupAttempts → 403', Object.values(root).every((status) => status === 403), JSON.stringify(root));

section('approve: idempotent και αρνήσεις');
const again = run('approve', approved.uid);
check('Δεύτερο approve → «Έχει ήδη εγκριθεί (orgId …)», καμία αλλαγή', again.status === 0 && again.out.includes(`Έχει ήδη εγκριθεί (orgId ${orgId})`), again.out);
const orgCount = async () => ((await (await fetch(`${DB}/organizations?pageSize=100`, { headers: OWNER })).json()).documents ?? []).length;
check('…και δεν φτιάχτηκε δεύτερος οργανισμός', (await orgCount()) === 2, `${await orgCount()}`);
check('…ούτε άλλαξε το claim', (await signInAgain(approved)).claims.orgId === orgId);

// ── 3. reject ──
section('reject');
const rejected = await apply('Εταιρεία Απόρριψης', 'Ελένη Απόρριψης');
const dryReject = run('reject', rejected.uid, '--reason', 'δοκιμή', '--dry-run');
check('reject --dry-run: δεν γράφει τίποτα', dryReject.status === 0 && (await requestOf(rejected.uid)).fields.status?.stringValue === 'pending', dryReject.out);
const reasonText = 'Ελλιπή στοιχεία εταιρείας';
const reject = run('reject', rejected.uid, '--reason', reasonText);
check('reject: απορρίπτεται', reject.status === 0 && reject.out.includes('Απορρίφθηκε η αίτηση'), reject.out);
const rf = (await requestOf(rejected.uid)).fields;
check('Η αίτηση: status rejected, rejectReason, decidedAt, decidedBy script', rf.status?.stringValue === 'rejected' && rf.rejectReason?.stringValue === reasonText && Boolean(rf.decidedAt?.timestampValue) && rf.decidedBy?.stringValue === 'script', JSON.stringify(rf));
const rejSession = await signInWithPassword(rejected.email, PASSWORD);
check('Ο λογαριασμός Auth ΔΕΝ διαγράφηκε: ο χρήστης συνδέεται ακόμη', Boolean(rejSession.idToken), JSON.stringify(rejSession.error ?? {}));
const rejUser = { token: rejSession.idToken, uid: rejSession.localId };
check('Βλέπει το δικό του signupRequests με status rejected και τον λόγο', (await get(rejUser, `${DB}/signupRequests/${rejected.uid}`)) === 200);
check('Χωρίς claim orgId', decodeToken(rejSession.idToken).orgId === undefined);
const rejLeaks = {
  items: await runQuery(rejUser, orgFs(OTHER_ORG), 'items'),
  accessCodes: await runQuery(rejUser, orgFs(OTHER_ORG), 'accessCodes'),
  'νέος οργανισμός': await runQuery(rejUser, orgFs(orgId), 'items'),
  organization: await get(rejUser, `${DB}/organizations/${OTHER_ORG}`),
  'signupRequests άλλου': await get(rejUser, `${DB}/signupRequests/${approved.uid}`),
};
check(`Απορριφθείς: καμία πρόσβαση (${Object.keys(rejLeaks).join(', ')} → 403)`, Object.values(rejLeaks).every((status) => status === 403), JSON.stringify(rejLeaks));
check('createAccessCode ως απορριφθείς → permission-denied', (await call('createAccessCode', { label: 'x', email: `x-${rand()}@e2e.test`, password: PASSWORD, role: 'admin' }, rejSession.idToken)).error?.status === 'PERMISSION_DENIED');
const rejectAgain = run('reject', rejected.uid);
check('Δεύτερο reject → «Έχει ήδη απορριφθεί», καμία αλλαγή', rejectAgain.status === 0 && rejectAgain.out.includes('Έχει ήδη απορριφθεί'), rejectAgain.out);
const approveRejected = run('approve', rejected.uid);
check('approve σε απορριφθείσα → σφάλμα, καμία αλλαγή', approveRejected.status === 1 && approveRejected.out.includes('rejected') && (await orgCount()) === 2 && decodeToken((await signInWithPassword(rejected.email, PASSWORD)).idToken).orgId === undefined, approveRejected.out);
const rejectApproved = run('reject', approved.uid);
check('reject σε εγκεκριμένη → σφάλμα, μένει approved', rejectApproved.status === 1 && (await requestOf(approved.uid)).fields.status?.stringValue === 'approved', rejectApproved.out);

// ── 4. cleanup ──
section('cleanup');
const oldRejected = await apply('Παλιά Απόρριψη', 'Παλιός Χρήστης');
check('Setup: απόρριψη της παλιάς αίτησης', run('reject', oldRejected.uid, '--reason', 'παλιά').status === 0);
const longAgo = new Date(Date.now() - 60 * 24 * 60 * 60_000).toISOString();
await fetch(`${DB}/signupRequests/${oldRejected.uid}?updateMask.fieldPaths=decidedAt&updateMask.fieldPaths=createdAt`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { decidedAt: { timestampValue: longAgo }, createdAt: { timestampValue: longAgo } } }) });
const oldPending = await apply('Παλιά Εκκρεμής', 'Εκκρεμής Χρήστης');
await fetch(`${DB}/signupRequests/${oldPending.uid}?updateMask.fieldPaths=createdAt`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { createdAt: { timestampValue: longAgo } } }) });
await ownerPut(`${DB}/signupAttempts/ip_oldattempt`, { count: { integerValue: '1' }, windowStart: { integerValue: String(Date.now() - 30 * 60 * 60_000) } });
await ownerPut(`${DB}/signupAttempts/ip_freshattempt`, { count: { integerValue: '1' }, windowStart: { integerValue: String(Date.now() - 60_000) } });
// Μέλος οργανισμού με παλιά ΑΠΟΡΡΙΦΘΕΙΣΑ αίτηση (π.χ. λάθος δεδομένα): δεν πρέπει να αγγιχτεί.
await ownerPut(`${DB}/signupRequests/${otherOrg.adminUid}`, { status: S('rejected'), orgName: S('x'), name: S('x'), email: S('x@e2e.test'), decidedAt: { timestampValue: longAgo }, createdAt: { timestampValue: longAgo } });

const preview = run('cleanup', '--dry-run');
check('cleanup --dry-run: δείχνει την παλιά απορριφθείσα και την παλιά pending, δεν σβήνει τίποτα', preview.status === 0 && preview.out.includes(oldRejected.uid) && preview.out.includes(oldPending.uid) && preview.out.includes('--dry-run: δεν σβήστηκε τίποτα') && (await requestOf(oldRejected.uid)).status === 200 && Boolean((await signInWithPassword(oldRejected.email, PASSWORD)).idToken), preview.out);

const cleaned = run('cleanup');
check('cleanup: εκτελείται', cleaned.status === 0 && /Σβήστηκαν: 1 αιτήσεις, 1 χρήστες Auth, 1 signupAttempts/.test(cleaned.out), cleaned.out);
check('Η παλιά απορριφθείσα: αίτηση ΚΑΙ χρήστης Auth σβήστηκαν', (await requestOf(oldRejected.uid)).status === 404 && !(await signInWithPassword(oldRejected.email, PASSWORD)).idToken);
check('Η παλιά pending ΜΕΝΕΙ (μόνο προβολή)', (await requestOf(oldPending.uid)).status === 200 && Boolean((await signInWithPassword(oldPending.email, PASSWORD)).idToken) && cleaned.out.includes(oldPending.uid));
check('Η πρόσφατη απορριφθείσα και η εγκεκριμένη αίτηση μένουν', (await requestOf(rejected.uid)).status === 200 && (await requestOf(approved.uid)).status === 200);
check('Ο Διαχειριστής του νέου οργανισμού (claim + accessCodes) δεν αγγίχτηκε', decodeToken((await signInWithPassword(approved.email, PASSWORD)).idToken).orgId === orgId && (await ownerGet(`${orgFs(orgId)}/accessCodes/${approved.uid}`)).status === 200);
check('Οι υπόλοιποι χρήστες οργανισμών (άλλος οργανισμός, εργάτης) δεν αγγίχτηκαν', (await ownerGet(`${orgFs(OTHER_ORG)}/accessCodes`)).status === 200 && (await runQuery(member, orgFs(orgId), 'accessCodes')) === 200);
check('signupAttempts: το παλιό σβήστηκε, το πρόσφατο μένει', (await ownerGet(`${DB}/signupAttempts/ip_oldattempt`)).status === 404 && (await ownerGet(`${DB}/signupAttempts/ip_freshattempt`)).status === 200);
check('Η παλιά απορριφθείσα αίτηση μέλους οργανισμού αναφέρεται ως παραλείφθηκε και μένει, μαζί με τον χρήστη', cleaned.out.includes('ΠΑΡΑΛΕΙΦΘΗΚΑΝ') && cleaned.out.includes(otherOrg.adminUid) && (await requestOf(otherOrg.adminUid)).status === 200 && Boolean((await signInWithPassword(otherOrg.adminEmail, PASSWORD)).idToken));
check('cleanup --days 0 → σφάλμα χρήσης', run('cleanup', '--days', '0').status === 1);
check('Άγνωστη εντολή → χρήση', run('foo').status === 1);

await fetch(`${DB}/signupRequests/${otherOrg.adminUid}`, { method: 'DELETE', headers: OWNER });
await clearAttempts();

// ── 5. Browser: η οθόνη αναμονής γίνεται μόνη της η εφαρμογή ──
section('Browser (360px)');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })).newPage();
  const seen = (selector, ms = 20000) => page.locator(selector).first().waitFor({ timeout: ms }).then(() => true, () => false);
  const email = `browser-${rand()}@e2e.test`;
  await page.goto(APP);
  await page.getByRole('button', { name: /Δημιουργία λογαριασμού/ }).click();
  await page.locator('#signup-org').fill('Εταιρεία Browser');
  await page.locator('#signup-name').fill('Κώστας Browser');
  await page.locator('#signup-email').fill(email);
  await page.locator('#signup-password').fill(PASSWORD);
  await page.locator('#signup-confirm').fill(PASSWORD);
  await page.getByRole('button', { name: 'Υποβολή αίτησης' }).click();
  check('Η οθόνη αναμονής εμφανίζεται', await seen('[data-signup-status=pending]'));

  const mine = ((await (await fetch(`${DB}/signupRequests?pageSize=100`, { headers: OWNER })).json()).documents ?? []).find((d) => d.fields?.email?.stringValue === email);
  const uid = mine?.name.split('/').pop();
  check('Setup: υπάρχει η αίτηση στον server', Boolean(uid));
  const result = run('approve', uid);
  const browserOrg = orgIdOf(result.out);
  check('approve από το script', result.status === 0 && Boolean(browserOrg), result.out);

  const entered = await page.getByText('Απόθεμα', { exact: true }).first().waitFor({ timeout: 30000 }).then(() => true, () => false);
  check('Μετά το approve η οθόνη αναμονής αλλάζει ΜΟΝΗ της στην εφαρμογή (χωρίς reload)', entered && (await page.locator('[data-signup-status]').count()) === 0);
  check('…χωρίς οριζόντια κύλιση στα 360px', (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
  check('…και ο χρήστης είναι Διαχειριστής (βλέπει καρτέλες Διαχειριστή)', (await page.getByText('Παραγγελία', { exact: true }).count()) > 0);
  await page.screenshot({ path: path.join(HERE, 'signup-approve.png') });
} finally {
  await browser.close();
}

await save();
process.exit(failures === 0 ? 0 : 1);
