// Σύνδεση με email + κωδικό: σωστή σύνδεση, λάθος κωδικός, διαγραμμένος χρήστης (απορρίπτεται αμέσως από τα rules),
// αλλαγή ρόλου, claim οργανισμού, παλιές συνεδρίες χωρίς claim, και η οθόνη σύνδεσης στα 360px.
import { mkdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { DB, FS, ORG_ID, ROOT } from './paths.mjs';
import { newOrganization } from './orgs.mjs';
import { call, clearAuth, decodeToken, emailFor, fillLogin, passwordFor, provision, signInWithPassword } from './helpers/auth.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const AUTH = 'http://127.0.0.1:9199';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const WRONG = 'Λάθος email ή κωδικός.';
const RESET_NOTICE = 'Αν υπάρχει λογαριασμός με αυτό το email, στάλθηκε σύνδεσμος επαναφοράς.';
const AGAIN = 'Συνδέσου ξανά';
const NO_ACCESS = 'Ο λογαριασμός δεν έχει πρόσβαση';
const ADMIN_TABS = 'Απόθεμα,Εργασίες,Παραγγελία,Βλάβες,Ιστορικό';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'org-login.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const outcome = (r) => (r.error ? r.error.status : 'OK');
const refresh = async (refreshToken) => (await fetch(`${AUTH}/securetoken.googleapis.com/v1/token?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}` })).json();
const authAdmin = (action, body) => fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-stocktracer/accounts:${action}`, { method: 'POST', headers: OWNER, body: JSON.stringify(body) });
const setClaims = (localId, claims) => authAdmin('update', { localId, customAttributes: JSON.stringify(claims) });
const status = async (url, token) => (await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })).status;
const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };

await fetch(ROOT, { method: 'DELETE' });
await clearAuth();
const admin = await provision('Διαχειριστής', '9999');
const maria = await provision('Μαρία', '1111');
await newOrganization('Β', 'Διαχειριστής Β', { orgId: 'org-b', adminEmail: 'admin-b@e2e.test', adminPassword: passwordFor('9999') });

// ── 1. Σωστή σύνδεση ──
const first = await signInWithPassword(emailFor('Μαρία'), passwordFor('1111'));
check('1. Σωστή σύνδεση: token με orgId του οργανισμού', Boolean(first.idToken) && decodeToken(first.idToken).orgId === ORG_ID, JSON.stringify(first.error ?? {}));
const mariaDoc = (await (await fetch(`${FS}/accessCodes/${maria.uid}`, { headers: OWNER })).json()).fields;
check('…ο ρόλος και το email έρχονται από το έγγραφο του χρήστη', mariaDoc.role.stringValue === 'worker' && mariaDoc.email.stringValue === emailFor('Μαρία') && mariaDoc.orgId.stringValue === ORG_ID);
const asMaria = first.idToken;
check('Εργάτης: βλέπει τον οργανισμό του', (await status(`${DB}/organizations/${ORG_ID}`, asMaria)) === 200);
check('Εργάτης: 403 σε άλλον οργανισμό', (await status(`${DB}/organizations/org-b`, asMaria)) === 403);
check('Εργάτης: 403 στο orgCodes', (await status(`${DB}/orgCodes/anything`, asMaria)) === 403);
check('Χωρίς σύνδεση: 403 στον οργανισμό', (await status(`${DB}/organizations/${ORG_ID}`)) === 403);

// ── 2. Λάθος κωδικός ──
const bad = await signInWithPassword(emailFor('Μαρία'), 'E2e-wrong-pass!');
check('2. Λάθος κωδικός: χωρίς token', !bad.idToken && Boolean(bad.error), bad.error?.message);
check('Άγνωστο email: χωρίς token', !(await signInWithPassword('kaneis@e2e.test', passwordFor('1111'))).idToken);
check('Κωδικός άλλου χρήστη: χωρίς token', !(await signInWithPassword(emailFor('Μαρία'), passwordFor('9999'))).idToken);
check('Κενός κωδικός: χωρίς token', !(await signInWithPassword(emailFor('Μαρία'), '')).idToken);

// ── 3. Το claim επιβιώνει ──
const uid = decodeToken(first.idToken).user_id;
// Ένα δευτερόλεπτο μετά, ώστε το νέο token να έχει άλλη ώρα έκδοσης και να φαίνεται ότι είναι πράγματι νέο.
await new Promise((resolve) => setTimeout(resolve, 1100));
const refreshed = await refresh(first.refreshToken);
check('3. Μετά από force refresh: ίδιο orgId', decodeToken(refreshed.id_token).orgId === ORG_ID, JSON.stringify(decodeToken(refreshed.id_token)));
check('Το refresh έδωσε νέο token', refreshed.id_token !== first.idToken);
const again = await refresh(refreshed.refresh_token);
check('Και μετά από δεύτερο refresh', decodeToken(again.id_token).orgId === ORG_ID);
const record = (await (await authAdmin('lookup', { localId: [uid] })).json()).users[0];
check('Το claim είναι και στον λογαριασμό Auth', JSON.parse(record.customAttributes ?? '{}').orgId === ORG_ID && record.email === emailFor('Μαρία'), record.customAttributes);

// ── 4. Αλλαγή ρόλου: ισχύει αμέσως, με το ίδιο token ──
const movements = () => status(`${FS}/movements`, asMaria);
check('4. Εργάτης: δεν διαβάζει το Ιστορικό', (await movements()) === 403);
check('Ο Διαχειριστής κάνει τη Μαρία Διαχειριστή', outcome(await call('setAccessCodeRole', { id: maria.uid, role: 'admin' }, admin.token)) === 'OK');
check('…και με το ίδιο token διαβάζει αμέσως το Ιστορικό', await waitFor(async () => (await movements()) === 200, 5000));
check('Ο Διαχειριστής την κάνει ξανά Εργάτη', outcome(await call('setAccessCodeRole', { id: maria.uid, role: 'worker' }, admin.token)) === 'OK');
check('…και χάνει αμέσως την πρόσβαση', (await movements()) === 403);
check('Η Μαρία δεν αλλάζει μόνη της τον ρόλο της', outcome(await call('setAccessCodeRole', { id: maria.uid, role: 'admin' }, asMaria)) === 'PERMISSION_DENIED');

// ── 5. Παλιά συνεδρία χωρίς claim ──
await setClaims(uid, {});
const legacy = await signInWithPassword(emailFor('Μαρία'), passwordFor('1111'));
check('5. Λογαριασμός χωρίς claim: το token δεν έχει orgId', decodeToken(legacy.idToken).orgId === undefined);
const refused = await call('createAccessCode', { label: 'Χ', email: 'x@e2e.test', password: 'E2e-valid-pass!', role: 'worker' }, legacy.idToken);
check('Callable με token χωρίς orgId: «Συνδέσου ξανά»', refused.error?.status === 'PERMISSION_DENIED' && refused.error?.message.includes(AGAIN), JSON.stringify(refused));
check('Βάση με token χωρίς orgId: 403', (await status(`${FS}/items`, legacy.idToken)) === 403);

// ── 6. Συσκευή (360px) ──
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const nav = (page) => page.locator('nav button', { hasText: 'Απόθεμα' });
const notice = (page) => page.locator('[data-session-notice]');
const emailField = (page) => page.locator('#login-email');
const tabs = async (page) => (await page.locator('nav button').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '').trim()).join(',');
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// Το checkbox είναι 16px, αλλά η περιοχή πατήματος είναι ολόκληρο το label (≥ 44px): μετρά το label.
const small = (page) => page.evaluate(() => [...document.querySelectorAll('button, input')].filter((b) => { const box = b.type === 'checkbox' ? b.closest('label') ?? b : b; const r = box.getBoundingClientRect(); return r.width > 0 && r.height < 44; }).map((b) => (b.textContent || b.id).trim().slice(0, 24)));
const logout = async (page, name) => {
  await page.locator('header button', { hasText: name }).first().click();
  await page.locator('header .animate-fade button', { hasText: 'Αποσύνδεση' }).click();
  await emailField(page).waitFor({ timeout: 10000 });
};

// 6α. Χωρίς claim και χωρίς αίτηση εγγραφής: «Ο λογαριασμός δεν έχει πρόσβαση», μένει στη σύνδεση.
const device = await phone();
await device.goto(APP);
await emailField(device).waitFor({ timeout: 15000 });
await fillLogin(device, 'Μαρία', '1111');
check('6. Λογαριασμός χωρίς claim και χωρίς αίτηση: γυρίζει στη σύνδεση με «Ο λογαριασμός δεν έχει πρόσβαση»', await notice(device).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(device).innerText()).includes(NO_ACCESS));
check('…δεν μπαίνει στην εφαρμογή', (await nav(device).count()) === 0 && (await emailField(device).count()) === 1);
await device.waitForTimeout(300);
await device.screenshot({ path: path.join(OUT, '950-session-notice.png') });
await device.reload();
await emailField(device).waitFor({ timeout: 15000 });
check('Η αποσύνδεση κράτησε, το μήνυμα δεν ξαναβγαίνει', (await nav(device).count()) === 0 && (await notice(device).count()) === 0);

// 6α2. Αίτηση εγγραφής σε αναμονή: μένει έξω από την εφαρμογή και δεν διαβάζει τίποτα από τον οργανισμό· μετά την
// έγκριση (claim + έγγραφο χρήστη + status approved) το token ανανεώνεται μόνο του και μπαίνει.
const applicantAccount = await call('requestSignup', { orgName: 'Νέα Εταιρεία', name: 'Αιτών', email: emailFor('Αιτών'), password: passwordFor('5555') });
check('6α2. requestSignup φτιάχνει λογαριασμό σε αναμονή', applicantAccount.result?.ok === true, JSON.stringify(applicantAccount));
const applicant = await phone();
const seen = { orgPaths: [], signupPaths: [] };
applicant.on('request', (r) => {
  const text = decodeURIComponent(`${r.url()} ${r.postData() ?? ''}`);
  if (text.includes('organizations/') && text.includes('firestore')) seen.orgPaths.push(r.url());
  if (text.includes('signupRequests/')) seen.signupPaths.push(r.url());
});
await applicant.goto(APP);
await emailField(applicant).waitFor({ timeout: 15000 });
await fillLogin(applicant, 'Αιτών', '5555');
await waitFor(async () => seen.signupPaths.length > 0, 10000);
await applicant.waitForTimeout(1500);
check('…συνδέεται αλλά δεν μπαίνει στην εφαρμογή και δεν βγαίνει μήνυμα', (await nav(applicant).count()) === 0 && (await notice(applicant).count()) === 0);
check('…ακούει μόνο το δικό της signupRequests', seen.signupPaths.length > 0, String(seen.signupPaths.length));
check('…καμία ανάγνωση ή listener σε organizations/ όσο δεν υπάρχει orgId', seen.orgPaths.length === 0, seen.orgPaths.join(' | '));
const applicantUid = (await signInWithPassword(emailFor('Αιτών'), passwordFor('5555'))).localId;
const ownerPatch = (url, fields) => fetch(url, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
await ownerPatch(`${FS}/accessCodes/${applicantUid}`, { label: { stringValue: 'Αιτών' }, email: { stringValue: emailFor('Αιτών') }, role: { stringValue: 'worker' }, createdAt: { integerValue: String(Date.now()) }, orgId: { stringValue: ORG_ID } });
await setClaims(applicantUid, { orgId: ORG_ID });
await ownerPatch(`${DB}/signupRequests/${applicantUid}`, { status: { stringValue: 'approved' } });
check('Μετά την έγκριση: ανανεώνει το token και μπαίνει στην εφαρμογή', await nav(applicant).waitFor({ timeout: 20000 }).then(() => true, () => false) && (await notice(applicant).count()) === 0);
await applicant.context().close();

// 6β. Χωρίς δίκτυο η ανανέωση αποτυγχάνει: η συσκευή δεν αποσυνδέεται.
const offline = await phone();
await offline.goto(APP);
await emailField(offline).waitFor({ timeout: 15000 });
await offline.route('**/securetoken.googleapis.com/**', (route) => route.abort());
await fillLogin(offline, 'Μαρία', '1111');
check('Χωρίς ανανέωση token: μένει μέσα, χωρίς να κολλάει', await nav(offline).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(offline).count()) === 0);
await offline.unroute('**/securetoken.googleapis.com/**');
await offline.reload();
check('Όταν επανέλθει το δίκτυο: «Συνδέσου ξανά»', await notice(offline).waitFor({ timeout: 15000 }).then(() => true, () => false));
await offline.context().close();

// 6γ. Κανονική σύνδεση, αλλαγή ρόλου και διαγραφή ζωντανά.
await setClaims(uid, { orgId: ORG_ID });
const live = await phone();
await live.goto(APP);
await emailField(live).waitFor({ timeout: 15000 });
await fillLogin(live, 'Μαρία', '1111');
check('6γ. Με claim, η σύνδεση πετυχαίνει', await nav(live).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(live).count()) === 0);
check('…ως Εργάτης (Απόθεμα, Εργασίες) και με το όνομα του χρήστη στην κορυφή', await waitFor(async () => (await tabs(live)) === 'Απόθεμα,Εργασίες') && (await live.locator('header button', { hasText: 'Μαρία' }).count()) > 0, await tabs(live));
await live.waitForTimeout(500);
await live.reload();
check('Μετά από άνοιγμα ξανά μένει συνδεδεμένη', await nav(live).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(live).count()) === 0);
await call('setAccessCodeRole', { id: maria.uid, role: 'admin' }, admin.token);
check('Αλλαγή ρόλου από τον Διαχειριστή: οι καρτέλες αλλάζουν ζωντανά', await waitFor(async () => (await tabs(live)) === ADMIN_TABS, 10000), await tabs(live));
await live.screenshot({ path: path.join(OUT, '953-role-changed.png') });
await call('setAccessCodeRole', { id: maria.uid, role: 'worker' }, admin.token);
check('…και γυρίζουν πίσω στον Εργάτη', await waitFor(async () => (await tabs(live)) === 'Απόθεμα,Εργασίες', 10000), await tabs(live));

// 6δ. Αποσύνδεση: η οθόνη θυμάται το email, όχι τον κωδικό.
await logout(live, 'Μαρία');
check('Μετά την αποσύνδεση θυμάται το email', (await emailField(live).inputValue()) === emailFor('Μαρία'));
check('…όχι τον κωδικό', (await live.locator('#login-password').inputValue()) === '');
check('Χωρίς οριζόντια κύλιση', (await overflow(live)) <= 0);
check('Χειριστήρια ≥ 44px', (await small(live)).length === 0, (await small(live)).join(', '));
await live.screenshot({ path: path.join(OUT, '951-login-remembered.png') });
const password = live.locator('#login-password');
await password.fill('E2e-1111-pw!');
check('Ο κωδικός είναι κρυμμένος (type=password)', (await password.getAttribute('type')) === 'password');
await live.getByRole('button', { name: 'Εμφάνιση κωδικού' }).click();
check('Το κουμπί «Εμφάνιση κωδικού» τον δείχνει (type=text)', (await password.getAttribute('type')) === 'text' && (await live.getByRole('button', { name: 'Απόκρυψη κωδικού' }).count()) === 1);
await live.getByRole('button', { name: 'Απόκρυψη κωδικού' }).click();
check('…και ξανά κρυμμένος', (await password.getAttribute('type')) === 'password');

// 6ε. Λάθος στοιχεία στην οθόνη: ίδιο μήνυμα, άδειος κωδικός, μένει στη σύνδεση.
const wrongCases = [
  ['λάθος κωδικός', emailFor('Μαρία'), 'E2e-wrong-pass!'],
  ['άγνωστο email', 'kaneis@e2e.test', passwordFor('1111')],
];
const uiOutcomes = [];
for (const [, email, pass] of wrongCases) {
  await emailField(live).fill(email);
  await live.locator('#login-password').fill(pass);
  await live.getByRole('button', { name: 'Σύνδεση', exact: true }).click();
  const shown = await live.getByText(WRONG, { exact: true }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  await live.waitForTimeout(300);
  uiOutcomes.push(JSON.stringify({ shown, password: await live.locator('#login-password').inputValue(), inside: await nav(live).count(), email: await emailField(live).inputValue() }));
  await live.screenshot({ path: path.join(OUT, `95${uiOutcomes.length + 3}-login-wrong.png`) });
}
check('6ε. Λάθος στοιχεία: το ίδιο μήνυμα, άδειος κωδικός, μένει στη σύνδεση (και για άγνωστο email)', uiOutcomes.every((o) => JSON.parse(o).shown && JSON.parse(o).password === '' && JSON.parse(o).inside === 0), uiOutcomes.join(' | '));
await emailField(live).fill('');
await live.locator('#login-password').fill('');
await live.getByRole('button', { name: 'Σύνδεση', exact: true }).click();
check('Κενά πεδία: μήνυμα, χωρίς κλήση στον server', await live.getByText('Εισάγετε email και κωδικό.').waitFor({ timeout: 5000 }).then(() => true, () => false));

// 6στ. «Ξέχασα τον κωδικό μου»: πάντα το ίδιο μήνυμα.
await live.getByRole('button', { name: 'Ξέχασα τον κωδικό μου' }).click();
check('6στ. «Ξέχασα τον κωδικό μου»: μένει μόνο το email', (await live.locator('#login-password').count()) === 0 && (await live.getByRole('button', { name: 'Αποστολή συνδέσμου' }).count()) === 1);
const resetNotices = [];
for (const email of [emailFor('Μαρία'), 'kaneis@e2e.test']) {
  await emailField(live).fill(email);
  await live.getByRole('button', { name: 'Αποστολή συνδέσμου' }).click();
  resetNotices.push(await live.getByText(RESET_NOTICE, { exact: true }).waitFor({ timeout: 8000 }).then(() => true, () => false));
  await emailField(live).fill(`${email}x`);
  await live.waitForTimeout(200);
}
check('Ίδιο ουδέτερο μήνυμα για υπαρκτό και άγνωστο email', resetNotices.every(Boolean), resetNotices.join(','));
await emailField(live).fill('xyz');
await live.getByRole('button', { name: 'Αποστολή συνδέσμου' }).click();
check('Άκυρο email: μήνυμα για το email', await live.getByText('Το email δεν είναι έγκυρο.').waitFor({ timeout: 5000 }).then(() => true, () => false));
await live.screenshot({ path: path.join(OUT, '955-login-reset.png') });
await live.getByRole('button', { name: 'Πίσω στη σύνδεση' }).click();
check('«Πίσω στη σύνδεση» φέρνει τον κωδικό', (await live.locator('#login-password').count()) === 1);
await live.context().close();

// 6ζ. Διαγραμμένος χρήστης: ανοιχτή συσκευή και token απορρίπτονται αμέσως.
const doomed = await phone();
await doomed.goto(APP);
await emailField(doomed).waitFor({ timeout: 15000 });
await fillLogin(doomed, 'Μαρία', '1111');
await nav(doomed).waitFor({ timeout: 15000 });
await doomed.waitForTimeout(800);
const token = (await signInWithPassword(emailFor('Μαρία'), passwordFor('1111'))).idToken;
check('6ζ. (Πριν τη διαγραφή το token διαβάζει τα είδη)', (await status(`${FS}/items`, token)) === 200);
check('Ο Διαχειριστής διαγράφει τη Μαρία', outcome(await call('deleteAccessCode', { id: maria.uid }, admin.token)) === 'OK');
check('…το token της δεν διαβάζει τίποτα πια (403)', (await status(`${FS}/items`, token)) === 403);
check('…ούτε τον οργανισμό', (await status(`${DB}/organizations/${ORG_ID}`, token)) === 403);
check('…και οι callables την απορρίπτουν', outcome(await call('setAccessCodeRole', { id: admin.uid, role: 'worker' }, token)) === 'PERMISSION_DENIED');
check('…δεν συνδέεται ξανά', !(await signInWithPassword(emailFor('Μαρία'), passwordFor('1111'))).idToken);
check('…και το refresh token της δεν ισχύει', !(await refresh(first.refreshToken)).id_token);
check('Η ανοιχτή συσκευή της αποσυνδέεται μόνη της', await emailField(doomed).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await nav(doomed).count()) === 0);
await doomed.context().close();

await browser.close();
const unexpected = pageErrors.filter((m) => !/Failed to fetch|network|ERR_FAILED|offline/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
