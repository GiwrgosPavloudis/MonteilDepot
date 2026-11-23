// Νέος οργανισμός με το script create-organization (email + κωδικός), σύνδεση στα 360px, Εργάτης από τη σελίδα «Χρήστες»,
// ίδια αποτυχία για κάθε λάθος στοιχείο, και κανένα registerCode. Ο κωδικός δεν τυπώνεται ούτε αποθηκεύεται πουθενά.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { DB, ROOT, orgFs } from './paths.mjs';
import { FN, call, clearAuth, decodeToken, passwordFor, signInWithPassword } from './helpers/auth.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../functions/scripts/create-organization.mjs');
const APP = 'http://localhost:5273/';
const AUTH = 'http://127.0.0.1:9199';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const WRONG = 'Λάθος email ή κωδικός.';
const HINT = 'Δεν έχετε λογαριασμό; Ζητήστε από τον Διαχειριστή να σας προσθέσει.';
// Το δοκιμαστικό σετ, ρητά: ποτέ το κανονικό (8080/9099) ή η παραγωγή.
const TEST_ENV = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199', GCLOUD_PROJECT: 'demo-stocktracer' };
const ADMIN_EMAIL = 'maria.admin@e2e.test';
const ADMIN_PASSWORD = 'E2e-admin-pass-1!';
const NIKOS_EMAIL = 'nikos@e2e.test';
const NIKOS_PASSWORD = 'E2e-nikos-pass-1!';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'create-org.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const authAdmin = async (action, body) => (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-stocktracer/accounts:${action}`, { method: 'POST', headers: OWNER, body: JSON.stringify(body) })).json();
const authUserCount = async () => Number((await authAdmin('query', { returnUserInfo: false })).recordsCount ?? 0);
const list = async (url) => (await (await fetch(`${url}?pageSize=300`, { headers: OWNER })).json()).documents || [];
const rootCollections = async () => (await (await fetch(`${DB}:listCollectionIds`, { method: 'POST', headers: OWNER, body: '{}' })).json()).collectionIds ?? [];
/** Όλα τα έγγραφα του root και των οργανισμών (ονόματα και ώρα αλλαγής): για «δεν γράφτηκε τίποτα». */
const snapshotDb = async () => {
  const parts = [];
  for (const coll of await rootCollections()) {
    for (const d of await list(`${DB}/${coll}`)) {
      parts.push(`${d.name} ${d.updateTime}`);
      if (coll === 'organizations') {
        const subs = (await (await fetch(`http://127.0.0.1:8180/v1/${d.name}:listCollectionIds`, { method: 'POST', headers: OWNER, body: '{}' })).json()).collectionIds ?? [];
        for (const sub of subs) for (const s of await list(`http://127.0.0.1:8180/v1/${d.name}/${sub}`)) parts.push(`${s.name} ${s.updateTime}`);
      }
    }
  }
  return parts.sort().join('\n');
};

/** Τρέχει το ίδιο το script. Ο κωδικός κρατιέται μόνο στη μνήμη του σεναρίου. */
const runScript = (args, env = {}) => {
  const run = spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...TEST_ENV, ...env }, encoding: 'utf8', input: '' });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, orgId: run.stdout.match(/\(([A-Za-z0-9]{20})\)/)?.[1] };
};
const createArgs = (org, name, email, password) => ['--org', org, '--name', name, '--email', email, ...(password ? ['--password', password] : [])];

await fetch(ROOT, { method: 'DELETE' });
await clearAuth();

// ── 1. Το script ──
const usersBefore = await authUserCount();
const first = runScript(createArgs('Καθαρότητα ΑΕ', 'Μαρία', ` ${ADMIN_EMAIL.toUpperCase()} `, ADMIN_PASSWORD));
check('1. Το script τελείωσε κανονικά', first.status === 0, first.stderr.trim().slice(0, 200));
check('…και τύπωσε τον προορισμό πριν γράψει', first.stdout.startsWith('Προορισμός: emulator (Firestore 127.0.0.1:8180, Auth 127.0.0.1:9199), project demo-stocktracer'));
check('…χωρίς να τυπώσει τον κωδικό', !first.stdout.includes(ADMIN_PASSWORD) && !first.stderr.includes(ADMIN_PASSWORD));
check('…με το email (πεζά) και το όνομα του Διαχειριστή', first.stdout.includes(`Email:         ${ADMIN_EMAIL}`) && first.stdout.includes('Διαχειριστής:  Μαρία'));
const orgDoc = (await (await fetch(`${DB}/organizations/${first.orgId}`, { headers: OWNER })).json()).fields;
check('organizations/{orgId}: όνομα και ενεργός, χωρίς κωδικό οργανισμού', orgDoc?.name?.stringValue === 'Καθαρότητα ΑΕ' && orgDoc?.active?.booleanValue === true && !orgDoc?.code, Object.keys(orgDoc ?? {}).join(','));
check('Κανένα orgCodes και κανένα nameIndex', (await list(`${DB}/orgCodes`)).length === 0 && (await list(`${orgFs(first.orgId)}/nameIndex`)).length === 0);
const codes = await list(`${orgFs(first.orgId)}/accessCodes`);
check('accessCodes: ένας Διαχειριστής με email και orgId, χωρίς hash/salt', codes.length === 1 && codes[0].fields.role.stringValue === 'admin' && codes[0].fields.label.stringValue === 'Μαρία' && codes[0].fields.email.stringValue === ADMIN_EMAIL && codes[0].fields.orgId.stringValue === first.orgId && !codes[0].fields.hash && !codes[0].fields.salt, Object.keys(codes[0]?.fields ?? {}).join(','));
const adminUid = codes[0]?.name.split('/').pop();
const authUser = (await authAdmin('lookup', { localId: [adminUid] })).users?.[0];
check('Χρήστης Auth με email, όνομα και claim orgId', JSON.parse(authUser?.customAttributes ?? '{}').orgId === first.orgId && authUser?.email === ADMIN_EMAIL && authUser?.displayName === 'Μαρία', authUser?.customAttributes);
check('Ένας νέος χρήστης Auth', (await authUserCount()) === usersBefore + 1);
const adminSession = await signInWithPassword(ADMIN_EMAIL, ADMIN_PASSWORD);
check('Ο Διαχειριστής συνδέεται με email και κωδικό, με orgId στο token', decodeToken(adminSession.idToken ?? 'e30.e30.x').orgId === first.orgId);

// ── 2. Σύνδεση στα 360px και Εργάτης από τη σελίδα «Χρήστες» ──
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const signInScreen = (page) => page.locator('#login-email');
const nav = (page) => page.locator('nav button', { hasText: 'Απόθεμα' });
const tabs = async (page) => (await page.locator('nav button').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '').trim()).join(',');
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const typedLogin = async (page, email, password) => {
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Σύνδεση', exact: true }).click();
};

const adminPhone = await phone();
await adminPhone.goto(APP);
await signInScreen(adminPhone).waitFor({ timeout: 15000 });
await adminPhone.waitForTimeout(600);
check('2. Νέα συσκευή: το μήνυμα προς τον Διαχειριστή, και μόνο ο σύνδεσμος αίτησης για νέο οργανισμό (κανένα πεδίο δημιουργίας)', (await adminPhone.getByText(HINT, { exact: true }).count()) === 1 && (await adminPhone.getByRole('button', { name: /Δημιουργία λογαριασμού/ }).count()) === 1 && (await adminPhone.locator('#signup-org').count()) === 0);
check('Η οθόνη έχει Email και Κωδικό, και κανένα πεδίο οργανισμού ή PIN', (await adminPhone.locator('#login-email').count()) === 1 && (await adminPhone.locator('#login-password').count()) === 1 && (await adminPhone.locator('#login-org, #login-name, [data-pin-length]').count()) === 0);
check('Χωρίς οριζόντια κύλιση', (await overflow(adminPhone)) <= 0);
await adminPhone.screenshot({ path: path.join(OUT, '700-login.png') });
await typedLogin(adminPhone, ADMIN_EMAIL.toUpperCase(), ADMIN_PASSWORD);
check('Ο Διαχειριστής του νέου οργανισμού συνδέεται (email σε κεφαλαία)', await nav(adminPhone).waitFor({ timeout: 15000 }).then(() => true, () => false));
await adminPhone.waitForTimeout(800);
check('…με τις καρτέλες Διαχειριστή', (await tabs(adminPhone)) === 'Απόθεμα,Εργασίες,Παραγγελία,Βλάβες,Ιστορικό', await tabs(adminPhone));
check('…χωρίς οριζόντια κύλιση', (await overflow(adminPhone)) <= 0);
await adminPhone.screenshot({ path: path.join(OUT, '702-admin.png') });

await adminPhone.locator('header button', { hasText: 'Μαρία' }).first().click();
await adminPhone.locator('header .animate-fade button', { hasText: 'Μέλη ομάδας' }).click();
check('Η σελίδα «Χρήστες» δείχνει την Μαρία «(εσύ)» με το email της', (await adminPhone.getByText('(εσύ)').count()) === 1 && (await adminPhone.getByText(ADMIN_EMAIL, { exact: true }).count()) === 1);
await adminPhone.getByRole('button', { name: 'Νέο μέλος' }).first().click();
const workerRadio = adminPhone.getByRole('radiogroup', { name: 'Ρόλος' }).getByRole('radio', { name: 'Εργάτης' });
check('Η φόρμα ανοίγει με προεπιλογή Εργάτη', (await workerRadio.getAttribute('aria-checked')) === 'true');
await adminPhone.locator('#new-user-name').fill('Νίκος');
await adminPhone.locator('#new-user-email').fill(NIKOS_EMAIL);
await adminPhone.locator('#new-user-password').fill('short');
await adminPhone.getByRole('button', { name: 'Προσθήκη', exact: true }).click();
check('Κωδικός < 8 χαρακτήρες: μήνυμα, δεν δημιουργείται', await adminPhone.getByText('Ο κωδικός θέλει 8–128 χαρακτήρες').first().waitFor({ timeout: 5000 }).then(() => true, () => false) && (await list(`${orgFs(first.orgId)}/accessCodes`)).length === 1);
await adminPhone.locator('#new-user-password').fill(NIKOS_PASSWORD);
await adminPhone.getByRole('button', { name: 'Προσθήκη', exact: true }).click();
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const added = await waitFor(async () => (await list(`${orgFs(first.orgId)}/accessCodes`)).some((d) => d.fields.label.stringValue === 'Νίκος'));
const nikos = (await list(`${orgFs(first.orgId)}/accessCodes`)).find((d) => d.fields.label.stringValue === 'Νίκος');
check('Ο Εργάτης προστέθηκε στον νέο οργανισμό, ως worker, με email', added && nikos?.fields.role.stringValue === 'worker' && nikos?.fields.orgId.stringValue === first.orgId && nikos?.fields.email.stringValue === NIKOS_EMAIL);
await adminPhone.waitForTimeout(300);
await adminPhone.screenshot({ path: path.join(OUT, '703-codes.png') });

const workerPhone = await phone();
await workerPhone.goto(APP);
await signInScreen(workerPhone).waitFor({ timeout: 15000 });
await typedLogin(workerPhone, NIKOS_EMAIL, NIKOS_PASSWORD);
check('Ο Εργάτης συνδέεται στον οργανισμό', await nav(workerPhone).waitFor({ timeout: 15000 }).then(() => true, () => false));
await workerPhone.waitForTimeout(800);
check('…με τις καρτέλες Εργάτη', (await tabs(workerPhone)) === 'Απόθεμα,Εργασίες', await tabs(workerPhone));

// ── 3. Λάθος email ή κωδικός: ίδια απάντηση και ίδια συμπεριφορά ──
const cases = [
  ['λάθος κωδικός', ADMIN_EMAIL, 'E2e-wrong-pass!'],
  ['άγνωστο email', 'kaneis@e2e.test', ADMIN_PASSWORD],
  ['κωδικός άλλου χρήστη', ADMIN_EMAIL, NIKOS_PASSWORD],
];
const apiOutcomes = [];
const uiOutcomes = [];
for (const [, email, password] of cases) {
  const r = await signInWithPassword(email, password);
  apiOutcomes.push(`${r.idToken === undefined}`);
  const page = await phone();
  await page.goto(APP);
  await signInScreen(page).waitFor({ timeout: 15000 });
  await typedLogin(page, email, password);
  const shown = await page.getByText(WRONG, { exact: true }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  await page.waitForTimeout(400);
  uiOutcomes.push(JSON.stringify({
    shown,
    password: await page.locator('#login-password').inputValue(),
    inside: await nav(page).count(),
    email: (await page.locator('#login-email').inputValue()) === email,
  }));
  if (email === ADMIN_EMAIL && password === 'E2e-wrong-pass!') await page.screenshot({ path: path.join(OUT, '704-login-wrong.png') });
  await page.context().close();
}
cases.forEach(([name], i) => check(`3. API, ${name}: καμένο, χωρίς token`, apiOutcomes[i] === 'true', apiOutcomes[i]));
check('Οθόνη: ίδια εικόνα και στις τρεις περιπτώσεις (μήνυμα, άδειος κωδικός, μένει στη σύνδεση)', new Set(uiOutcomes).size === 1 && JSON.parse(uiOutcomes[0]).shown && JSON.parse(uiOutcomes[0]).password === '' && JSON.parse(uiOutcomes[0]).inside === 0, uiOutcomes.join(' | '));

// ── 4. Καμία δημόσια εγγραφή ──
const direct = await fetch(`${FN}/registerCode`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { label: 'Χάκερ', email: 'hacker@e2e.test', password: 'E2e-hacker-pass!' } }) });
const directBody = await direct.text();
// Ο emulator απαντά σε άγνωστη function με σφάλμα (όχι πάντα 404)· στην παραγωγή απλώς δεν υπάρχει endpoint.
check('4. Απευθείας registerCode: σφάλμα, χωρίς token', direct.status >= 400 && !directBody.includes('"result"') && !directBody.includes('token'), `${direct.status} ${directBody.slice(0, 80)}`);
const anonymous = await call('createAccessCode', { label: 'Ανώνυμος', email: 'anon@e2e.test', password: 'E2e-anon-pass!', role: 'admin' });
check('createAccessCode χωρίς σύνδεση: UNAUTHENTICATED ή PERMISSION_DENIED', ['UNAUTHENTICATED', 'PERMISSION_DENIED'].includes(anonymous.error?.status), JSON.stringify(anonymous));
const built = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../functions/lib/index.js'), 'utf8');
check('…και δεν υπάρχει στις functions που ανεβαίνουν (functions/lib/index.js)', !built.includes('registerCode'));
// Οι functions που βλέπει το deploy: ό,τι εξάγει το functions/lib/index.js με τιμή, χωρίς FUNCTIONS_EMULATOR (όπως στην
// παραγωγή). Τα callables μόνο για τους emulators είναι εκεί `undefined`, άρα ο loader του Firebase δεν τα ανεβάζει.
const exportedFunctions = (emulator) => {
  const env = { ...process.env, GCLOUD_PROJECT: 'demo-stocktracer', FUNCTIONS_EMULATOR: emulator ? 'true' : '' };
  delete env.FIRESTORE_EMULATOR_HOST;
  delete env.FIREBASE_AUTH_EMULATOR_HOST;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./lib/index.js'); console.log(JSON.stringify(Object.entries(m).filter(([, v]) => v !== undefined).map(([k]) => k)));"], {
    cwd: path.join(path.dirname(fileURLToPath(import.meta.url)), '../../functions'),
    env,
    encoding: 'utf8',
  });
  return JSON.parse(run.stdout.trim().split('\n').pop() || '[]');
};
const production = exportedFunctions(false);
const emulatorOnly = ['e2eRunDailySummaries', 'e2eRunJobSubmitted'];
check('Build παραγωγής: με τις callables των χρηστών, χωρίς registerCode και χωρίς τα callables των emulators', ['createAccessCode', 'resetAccessCode', 'setAccessCodeEmail', 'setAccessCodeRole', 'deleteAccessCode', 'onJobSubmitted'].every((name) => production.includes(name)) && ![...emulatorOnly, 'registerCode'].some((name) => production.includes(name)), production.join(', '));
check('…που υπάρχουν μόνο με FUNCTIONS_EMULATOR=true (η προστασία δουλεύει)', emulatorOnly.every((name) => exportedFunctions(true).includes(name)));
check('…και δεν γράφτηκε χρήστης', (await list(`${orgFs(first.orgId)}/accessCodes`)).length === 2);

// ── 5. Δεύτερος οργανισμός ──
const second = runScript(createArgs('Καθαρότητα ΑΕ', 'Μαρία', 'maria.admin2@e2e.test', 'E2e-admin-pass-2!'));
check('5. Δεύτερη εκτέλεση, ίδιο όνομα οργανισμού και Διαχειριστή, άλλο email: νέος οργανισμός', second.status === 0 && second.orgId && second.orgId !== first.orgId, second.stderr.trim().slice(0, 200));
const secondSession = await signInWithPassword('maria.admin2@e2e.test', 'E2e-admin-pass-2!');
check('Κάθε «Μαρία» μπαίνει στον δικό της οργανισμό', decodeToken(adminSession.idToken).orgId === first.orgId && decodeToken(secondSession.idToken).orgId === second.orgId && adminSession.localId !== secondSession.localId);
check('Ο πρώτος οργανισμός δεν άλλαξε (2 χρήστες), ο δεύτερος έχει μόνο τον Διαχειριστή του', (await list(`${orgFs(first.orgId)}/accessCodes`)).length === 2 && (await list(`${orgFs(second.orgId)}/accessCodes`)).length === 1);
check('Ο κωδικός του ενός δεν ανοίγει τον άλλον', !(await signInWithPassword('maria.admin2@e2e.test', ADMIN_PASSWORD)).idToken && !(await signInWithPassword(ADMIN_EMAIL, 'E2e-admin-pass-2!')).idToken);
check('Ο Διαχειριστής του δεύτερου δεν βλέπει τους χρήστες του πρώτου', (await fetch(`${orgFs(first.orgId)}/accessCodes`, { headers: { Authorization: `Bearer ${secondSession.idToken}` } })).status === 403);
check('Δύο οργανισμοί, κανένα orgCodes', (await list(`${DB}/organizations`)).length === 2 && (await list(`${DB}/orgCodes`)).length === 0);

// Ίδιο email: αποτυγχάνει και δεν αφήνει τίποτα πίσω.
const beforeDup = await snapshotDb();
const usersBeforeDup = await authUserCount();
const dup = runScript(createArgs('Άλλος', 'Άλλη', ADMIN_EMAIL, 'E2e-other-pass-1!'));
check('Ίδιο email με υπάρχοντα χρήστη: το script αποτυγχάνει', dup.status === 1 && dup.stderr.includes('δεν δημιουργήθηκε'), dup.stderr.trim().slice(0, 160));
check('…και δεν γράφτηκε τίποτα', (await snapshotDb()) === beforeDup && (await authUserCount()) === usersBeforeDup);

// ── 6. --dry-run: τίποτα δεν γράφεται ──
const beforeDry = await snapshotDb();
const usersBeforeDry = await authUserCount();
const DRY_PASSWORD = 'E2e-dry-secret-1!';
const dry = runScript(createArgs('Ξηρή Δοκιμή', 'Ελένη', 'eleni@e2e.test', DRY_PASSWORD).concat('--dry-run'));
check('6. --dry-run: τελείωσε κανονικά και λέει ότι δεν γράφει', dry.status === 0 && dry.stdout.includes('--dry-run: δεν γράφεται τίποτα'), dry.stderr.trim().slice(0, 200));
check('…δείχνει τις 2 εγγραφές και τον χρήστη Auth', (dry.stdout.match(/^ {2}Firestore: /gm) ?? []).length === 2 && dry.stdout.includes('  Auth: χρήστης eleni@e2e.test'));
check('…χωρίς τον κωδικό, hash ή salt', !dry.stdout.includes(DRY_PASSWORD) && !dry.stderr.includes(DRY_PASSWORD) && !/hash|salt|nameIndex|orgCodes/.test(dry.stdout));
check('…και η βάση έμεινε ίδια, έγγραφο προς έγγραφο', (await snapshotDb()) === beforeDry);
check('…και κανένας νέος χρήστης Auth', (await authUserCount()) === usersBeforeDry);

// ── 7. Έλεγχος ορισμάτων και προορισμού ──
const refused = (args, text) => {
  const run = runScript(args);
  return run.status === 1 && run.stderr.includes(text);
};
check('7. Χωρίς --email: Χρήση', refused(['--org', 'Χ', '--name', 'Ψ', '--password', 'E2e-valid-pass!'], 'Χρήση'));
check('Άκυρο email: άρνηση', refused(createArgs('Χ', 'Ψ', 'xyz', 'E2e-valid-pass!').concat('--dry-run'), 'email'));
check('Κωδικός < 8 χαρακτήρες: άρνηση', refused(createArgs('Χ', 'Ψ', 'x@e2e.test', '1234567').concat('--dry-run'), 'θέλει 8–128'));
check('Άγνωστο όρισμα: Χρήση', refused([...createArgs('Χ', 'Ψ', 'x@e2e.test', 'E2e-valid-pass!'), '--pin', '1234'], 'Χρήση'));
const noPrompt = runScript(createArgs('Χ', 'Ψ', 'x2@e2e.test'));
check('Χωρίς --password και χωρίς τερματικό: άρνηση, τίποτα δεν γράφεται', noPrompt.status === 1 && noPrompt.stderr.includes('τερματικό') && !(await signInWithPassword('x2@e2e.test', 'E2e-valid-pass!')).idToken);
const unclear = spawnSync(process.execPath, [SCRIPT, ...createArgs('Χ', 'Ψ', 'x@e2e.test', 'E2e-valid-pass!')], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: '', FIREBASE_AUTH_EMULATOR_HOST: '', GCLOUD_PROJECT: '' }, encoding: 'utf8' });
check('Χωρίς emulator ή project: αρνείται', unclear.status === 1 && unclear.stderr.includes('Δεν είναι σαφές'), unclear.stderr.trim().slice(0, 120));
const half = spawnSync(process.execPath, [SCRIPT, ...createArgs('Χ', 'Ψ', 'x@e2e.test', 'E2e-valid-pass!')], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '', GCLOUD_PROJECT: '' }, encoding: 'utf8' });
check('Μόνο με FIRESTORE_EMULATOR_HOST: αρνείται', half.status === 1 && half.stderr.includes('και τα δύο'));
check('…και σε όλες τις περιπτώσεις δεν γράφτηκε τίποτα', (await snapshotDb()) === beforeDry && (await authUserCount()) === usersBeforeDry);

await browser.close();
const unexpected = pageErrors.filter((m) => !/Failed to fetch|network|ERR_FAILED|offline/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
