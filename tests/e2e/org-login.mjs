// Σύνδεση με κωδικό οργανισμού: claim, ανανέωση token, παλιές συνεδρίες, ομοιόμορφη αποτυχία (360px).
import { mkdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { DB, FS, ORG_CODE, ORG_ID, ROOT } from './paths.mjs';
import { ensureOrg, provision } from './provision.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const AUTH = 'http://127.0.0.1:9199';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const WRONG = 'Λάθος στοιχεία. Δοκιμάστε ξανά.';
const AGAIN = 'Συνδέσου ξανά';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'org-login.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const S = (v) => ({ stringValue: v });
const call = async (name, data, token) => (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();
const login = (orgCode, label, code) => call('loginWithCode', { orgCode, label, code });
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
const exchange = async (token) => (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) })).json();
const refresh = async (refreshToken) => (await fetch(`${AUTH}/securetoken.googleapis.com/v1/token?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}` })).json();
const authAdmin = (action, body) => fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-stocktracer/accounts:${action}`, { method: 'POST', headers: OWNER, body: JSON.stringify(body) });
const clearClaims = (localId) => authAdmin('update', { localId, customAttributes: '{}' });
const attemptsReset = async () => {
  const docs = (await (await fetch(`${DB}/loginAttempts?pageSize=300`, { headers: OWNER })).json()).documents || [];
  await Promise.all(docs.map((d) => fetch(`http://127.0.0.1:8180/v1/${d.name}`, { method: 'DELETE', headers: OWNER })));
};
/** Custom token χωρίς orgId, όπως μιας συσκευής από πριν τους οργανισμούς. Ο emulator δέχεται ανυπόγραφα. */
const legacyToken = (uid) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${part({ alg: 'none', typ: 'JWT' })}.${part({ iss: 'firebase-auth-emulator@example.com', sub: 'firebase-auth-emulator@example.com', aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 3600, uid, claims: { label: 'Μαρία', role: 'worker' } })}.`;
};

await fetch(ROOT, { method: 'DELETE' });
await ensureOrg();
await provision('Διαχειριστής', '9999');
await provision('Μαρία', '1111');
await fetch(`${DB}/organizations/org-b`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Β'), code: S('οργανισμος-β'), active: { booleanValue: true } } }) });
await fetch(`${DB}/orgCodes/οργανισμος-β`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { orgId: S('org-b') } }) });
await fetch(`${DB}/organizations/org-off`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Off'), code: S('ανενεργος'), active: { booleanValue: false } } }) });
await fetch(`${DB}/orgCodes/ανενεργος`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { orgId: S('org-off') } }) });
const adminLogin = await login(ORG_CODE, 'Διαχειριστής', '9999');
const adminToken = (await exchange(adminLogin.result.token)).idToken;
const created = await call('createAccessCode', { label: 'Νίκος', code: '2222', role: 'worker' }, adminToken);
const orgOf = async (id) => (await (await fetch(`${FS}/accessCodes/${id}`, { headers: OWNER })).json()).fields.orgId?.stringValue;
check('Ο νέος χρήστης παίρνει τον οργανισμό του Διαχειριστή', (await orgOf(created.result.id)) === ORG_ID, JSON.stringify(created));

// ── 1. Κωδικός οργανισμού ──
for (const variant of [ORG_CODE.toUpperCase(), ` ${ORG_CODE} `, 'ΔΟΚΙΜΉ-E2E', 'δοκιμή-e2e']) {
  check(`1. Χωρίς διάκριση πεζών/κεφαλαίων/τόνων: «${variant}»`, Boolean((await login(variant, 'Μαρία', '1111')).result?.token));
}

// ── 2. Ίδια αποτυχία ──
const failure = (r) => `${r.error?.status}|${r.error?.message}`;
const expected = `PERMISSION_DENIED|${WRONG}`;
await attemptsReset();
const cases = [
  ['λάθος κωδικός χρήστη', ORG_CODE, 'Μαρία', '0000'],
  ['άγνωστος οργανισμός', 'δεν-υπαρχει-123', 'Μαρία', '1111'],
  ['άγνωστο όνομα', ORG_CODE, 'Κανένας', '1111'],
  ['κενός οργανισμός', '', 'Μαρία', '1111'],
  ['οργανισμός με «/»', '../x', 'Μαρία', '1111'],
  ['ανενεργός οργανισμός', 'ανενεργος', 'Μαρία', '1111'],
];
for (const [name, org, label, code] of cases) {
  await attemptsReset();
  const r = await login(org, label, code);
  check(`2. Ίδιο μήνυμα: ${name}`, failure(r) === expected, failure(r));
}
await attemptsReset();
check('Σωστά στοιχεία, άλλος οργανισμός: ίδιο μήνυμα', failure(await login('οργανισμος-β', 'Μαρία', '1111')) === expected);

// ── 3. Ίδιος χρόνος ──
const SAMPLES = 15;
const timed = async (org, label, code) => {
  await attemptsReset();
  const started = performance.now();
  await login(org, label, code);
  return performance.now() - started;
};
const kinds = { wrongCode: [ORG_CODE, 'Μαρία', '0000'], unknownOrg: ['δεν-υπαρχει-123', 'Μαρία', '1111'], unknownName: [ORG_CODE, 'Κανένας', '1111'] };
await timed(...kinds.wrongCode);
const samples = { wrongCode: [], unknownOrg: [], unknownName: [] };
for (let round = 0; round < SAMPLES; round += 1) {
  for (const kind of Object.keys(kinds)) samples[kind].push(await timed(...kinds[kind]));
}
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const medians = Object.fromEntries(Object.entries(samples).map(([kind, values]) => [kind, Math.round(median(values))]));
const spread = Math.max(...Object.values(medians)) - Math.min(...Object.values(medians));
const limit = Math.max(30, Math.max(...Object.values(medians)) * 0.25);
check(`3. Ίδιος χρόνος απόκρισης (διάμεσος, ms): ${JSON.stringify(medians)}`, spread <= limit, `διαφορά ${spread} ms, όριο ${Math.round(limit)} ms`);
await attemptsReset();

// ── 4. Το claim επιβιώνει ──
const first = await exchange((await login(ORG_CODE, 'Μαρία', '1111')).result.token);
check('4. Το token έχει orgId', decode(first.idToken).orgId === ORG_ID, JSON.stringify(decode(first.idToken)));
const uid = decode(first.idToken).user_id;
// Ένα δευτερόλεπτο μετά, ώστε το νέο token να έχει άλλη ώρα έκδοσης και να φαίνεται ότι είναι πράγματι νέο.
await new Promise((resolve) => setTimeout(resolve, 1100));
const refreshed = await refresh(first.refreshToken);
check('Μετά από force refresh: ίδιο orgId', decode(refreshed.id_token).orgId === ORG_ID, JSON.stringify(decode(refreshed.id_token)));
check('Το refresh έδωσε νέο token', refreshed.id_token !== first.idToken);
const again = await refresh(refreshed.refresh_token);
check('Και μετά από δεύτερο refresh', decode(again.id_token).orgId === ORG_ID);
const record = (await (await authAdmin('lookup', { localId: [uid] })).json()).users[0];
check('Το claim είναι και στον λογαριασμό Auth', JSON.parse(record.customAttributes ?? '{}').orgId === ORG_ID, record.customAttributes);

// ── 5. Δικαιώματα ──
const asMaria = { Authorization: `Bearer ${first.idToken}` };
check('5. Εργάτης: βλέπει τον οργανισμό του', (await fetch(`${DB}/organizations/${ORG_ID}`, { headers: asMaria })).status === 200);
check('Εργάτης: 403 σε άλλον οργανισμό', (await fetch(`${DB}/organizations/org-b`, { headers: asMaria })).status === 403);
check('Εργάτης: 403 στο orgCodes', (await fetch(`${DB}/orgCodes/${encodeURIComponent(ORG_CODE)}`, { headers: asMaria })).status === 403);
check('Χωρίς σύνδεση: 403 στο orgCodes', (await fetch(`${DB}/orgCodes/${encodeURIComponent(ORG_CODE)}`)).status === 403);

await clearClaims(uid);
const legacy = await exchange(legacyToken(uid));
check('Παλιό token: χωρίς orgId', decode(legacy.idToken).orgId === undefined);
const refused = await call('createAccessCode', { label: 'Χ', code: '3333' }, legacy.idToken);
check('Callable με παλιό token: «Συνδέσου ξανά»', refused.error?.status === 'PERMISSION_DENIED' && refused.error?.message.includes(AGAIN), JSON.stringify(refused));

// ── 6. Συσκευή με παλιά συνεδρία ──
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const giveLegacyToken = (page) => page.route('**/loginWithCode', (route) => route.request().method() === 'OPTIONS'
  ? route.fulfill({ status: 204, headers: CORS })
  : route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ result: { token: legacyToken(uid) } }) }));
const nav = (page) => page.locator('nav button', { hasText: 'Απόθεμα' });
const notice = (page) => page.locator('[data-session-notice]');
const signInScreen = (page) => page.getByText('Εισάγετε τον κωδικό σας');
// Η συσκευή θυμάται τον οργανισμό μετά από κάθε σύνδεση: τότε το πεδίο δεν υπάρχει.
const pin = async (page, org, name, code) => {
  if (org !== null && (await page.locator('#login-org').count())) await page.locator('#login-org').fill(org);
  await page.locator('#login-name').fill(name);
  for (const digit of code) await page.getByRole('button', { name: digit, exact: true }).click();
};

const device = await phone();
await device.goto(APP);
await signInScreen(device).waitFor({ timeout: 15000 });
await giveLegacyToken(device);
await pin(device, ORG_CODE, 'Μαρία', '1111');
check('6. Παλιά συνεδρία: γυρίζει στη σύνδεση με «Συνδέσου ξανά»', await notice(device).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(device).innerText()).includes(AGAIN));
check('…δεν μπαίνει στην εφαρμογή', (await nav(device).count()) === 0 && (await signInScreen(device).count()) === 1);
check('…και ο κωδικός άδειασε, ώστε να δέχεται ξανά ψηφία', (await device.locator('[data-pin-length]').getAttribute('data-pin-length')) === '0');
await device.waitForTimeout(300);
await device.screenshot({ path: path.join(OUT, '950-session-notice.png') });
await device.unroute('**/loginWithCode');
await device.reload();
await signInScreen(device).waitFor({ timeout: 15000 });
check('Η αποσύνδεση κράτησε, το μήνυμα δεν ξαναβγαίνει', (await nav(device).count()) === 0 && (await notice(device).count()) === 0);
await pin(device, ORG_CODE, 'Μαρία', '1111');
check('Με κανονική σύνδεση μπαίνει ξανά', await nav(device).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(device).count()) === 0);
await device.waitForTimeout(800);
await device.reload();
check('Μετά από άνοιγμα ξανά μένει συνδεδεμένη', await nav(device).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(device).count()) === 0);

// Χωρίς δίκτυο η ανανέωση αποτυγχάνει: η συσκευή δεν αποσυνδέεται.
await clearClaims(uid);
const offline = await phone();
await offline.goto(APP);
await signInScreen(offline).waitFor({ timeout: 15000 });
await giveLegacyToken(offline);
await offline.route('**/securetoken.googleapis.com/**', (route) => route.abort());
await pin(offline, ORG_CODE, 'Μαρία', '1111');
check('Χωρίς ανανέωση token: μένει μέσα, χωρίς να κολλάει', await nav(offline).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await notice(offline).count()) === 0);
await offline.unroute('**/securetoken.googleapis.com/**');
await offline.unroute('**/loginWithCode');
await offline.reload();
check('Όταν επανέλθει το δίκτυο: «Συνδέσου ξανά»', await notice(offline).waitFor({ timeout: 15000 }).then(() => true, () => false));

// ── 7. Η συσκευή θυμάται τον οργανισμό ──
const remembered = await phone();
await remembered.goto(APP);
await signInScreen(remembered).waitFor({ timeout: 15000 });
await remembered.waitForTimeout(400);
await remembered.screenshot({ path: path.join(OUT, '951-login-org.png') });
const tallEnough = async (page) => page.evaluate(() => [...document.querySelectorAll('button, input')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44; }).map((b) => (b.textContent || b.id).trim().slice(0, 24)));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('7. Χωρίς οριζόντια κύλιση', (await overflow(remembered)) <= 0);
check('Χειριστήρια ≥ 44px', (await tallEnough(remembered)).length === 0, (await tallEnough(remembered)).join(', '));
await pin(remembered, ` ${ORG_CODE.toUpperCase()} `, 'Νίκος', '2222');
await nav(remembered).waitFor({ timeout: 15000 });
await remembered.waitForTimeout(800);
await remembered.locator('header button', { hasText: 'Νίκος' }).first().click();
await remembered.locator('header .animate-fade button', { hasText: 'Αποσύνδεση' }).click();
await signInScreen(remembered).waitFor({ timeout: 10000 });
check('Μετά την αποσύνδεση θυμάται τον οργανισμό', (await remembered.locator('#login-org').count()) === 0 && (await remembered.locator('[data-org-remembered]').innerText()).includes(ORG_CODE.toUpperCase()));
check('…και το όνομα', (await remembered.locator('#login-name').inputValue()) === 'Νίκος');
await remembered.waitForTimeout(250);
await remembered.screenshot({ path: path.join(OUT, '952-login-remembered.png') });
check('Χειριστήρια ≥ 44px με αποθηκευμένο οργανισμό', (await tallEnough(remembered)).length === 0, (await tallEnough(remembered)).join(', '));
await pin(remembered, null, 'Νίκος', '2222');
check('Συνδέεται χωρίς να ξαναγράψει οργανισμό', await nav(remembered).waitFor({ timeout: 15000 }).then(() => true, () => false));
await remembered.locator('header button', { hasText: 'Νίκος' }).first().click();
await remembered.locator('header .animate-fade button', { hasText: 'Αποσύνδεση' }).click();
await signInScreen(remembered).waitFor({ timeout: 10000 });
await remembered.getByRole('button', { name: 'Άλλαξε οργανισμό' }).click();
check('«Άλλαξε οργανισμό» ανοίγει το πεδίο', (await remembered.locator('#login-org').inputValue()) === ORG_CODE.toUpperCase().trim() || (await remembered.locator('#login-org').inputValue()) === '');
await pin(remembered, 'δεν-υπαρχει-123', 'Νίκος', '2222');
check('Άγνωστος οργανισμός στην οθόνη: το ίδιο μήνυμα', await remembered.getByText(WRONG, { exact: true }).waitFor({ timeout: 8000 }).then(() => true, () => false));

await browser.close();
const unexpected = pageErrors.filter((m) => !/Failed to fetch|network|ERR_FAILED|offline/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
