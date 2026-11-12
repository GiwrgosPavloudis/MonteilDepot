// Νέος οργανισμός με το script create-organization, σύνδεση στα 360px, Εργάτης από τους Κωδικούς, ίδια αποτυχία για
// κάθε λάθος στοιχείο, και κανένα registerCode. Ο 4ψήφιος που τυπώνει το script δεν γράφεται στο αρχείο αποτελεσμάτων.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { DB, ROOT, orgFs } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../functions/scripts/create-organization.mjs');
const APP = 'http://localhost:5273/';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const AUTH = 'http://127.0.0.1:9199';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const WRONG = 'Λάθος στοιχεία. Δοκιμάστε ξανά.';
const HINT = 'Δεν έχεις λογαριασμό; Ζήτησε από τον Διαχειριστή να σε προσθέσει.';
// Το δοκιμαστικό σετ, ρητά: ποτέ το κανονικό (8080/9099) ή η παραγωγή.
const TEST_ENV = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9199', GCLOUD_PROJECT: 'demo-stocktracer' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'create-org.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const call = async (name, data, token) => (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();
const login = (orgCode, label, code) => call('loginWithCode', { orgCode, label, code });
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
const signIn = async (token) => (await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) })).json()).idToken;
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
const attemptsReset = async () => {
  for (const d of await list(`${DB}/loginAttempts`)) await fetch(`http://127.0.0.1:8180/v1/${d.name}`, { method: 'DELETE', headers: OWNER });
};
const attempts = async () => Object.fromEntries((await list(`${DB}/loginAttempts`)).map((d) => [d.name.split('/').pop().split('_')[0], Number(d.fields.failures?.integerValue ?? 0)]));

/** Τρέχει το ίδιο το script. Ο κωδικός και ο 4ψήφιος κρατιούνται μόνο στη μνήμη του σεναρίου. */
const runScript = (args) => {
  const run = spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...TEST_ENV }, encoding: 'utf8' });
  const field = (label) => run.stdout.match(new RegExp(`${label}:\\s+(.+)`))?.[1].trim();
  return {
    status: run.status,
    stdout: run.stdout,
    stderr: run.stderr,
    printedCode: field('Κωδικός οργανισμού'),
    pin: field('4ψήφιος κωδικός'),
    orgId: run.stdout.match(/\(([A-Za-z0-9]{20})\)/)?.[1],
  };
};

await fetch(ROOT, { method: 'DELETE' });

// ── 1. Το script ──
const usersBefore = await authUserCount();
const first = runScript(['Καθαρότητα ΑΕ', 'Μαρία']);
check('1. Το script τελείωσε κανονικά', first.status === 0, first.stderr.trim().slice(0, 200));
check('…και τύπωσε τον προορισμό πριν γράψει', first.stdout.startsWith('Προορισμός: emulator (Firestore 127.0.0.1:8180, Auth 127.0.0.1:9199), project demo-stocktracer'));
check('Κωδικός οργανισμού: δύο τετράδες από το αλφάβητο, χωρίς 0/o/1/l/i', /^[2-9a-hjkmnp-z]{4} [2-9a-hjkmnp-z]{4}$/.test(first.printedCode ?? ''), first.printedCode);
check('4ψήφιος: τέσσερα ψηφία', /^\d{4}$/.test(first.pin ?? ''));
check('Ο 4ψήφιος τυπώνεται μία φορά', (first.stdout.match(/4ψήφιος κωδικός:/g) ?? []).length === 1);
const orgCode = (first.printedCode ?? '').replace(' ', '');
const orgDoc = (await (await fetch(`${DB}/organizations/${first.orgId}`, { headers: OWNER })).json()).fields;
check('organizations/{orgId}: όνομα, κωδικός, ενεργός', orgDoc?.name?.stringValue === 'Καθαρότητα ΑΕ' && orgDoc?.code?.stringValue === orgCode && orgDoc?.active?.booleanValue === true);
check('orgCodes/{κωδικός} → orgId', (await (await fetch(`${DB}/orgCodes/${orgCode}`, { headers: OWNER })).json()).fields?.orgId?.stringValue === first.orgId);
const codes = await list(`${orgFs(first.orgId)}/accessCodes`);
const index = await list(`${orgFs(first.orgId)}/nameIndex`);
check('accessCodes: ένας Διαχειριστής με το orgId', codes.length === 1 && codes[0].fields.role.stringValue === 'admin' && codes[0].fields.label.stringValue === 'Μαρία' && codes[0].fields.orgId.stringValue === first.orgId);
check('nameIndex: μόνο hash, όχι ο 4ψήφιος', index.length === 1 && Object.keys(index[0].fields).sort().join(',') === 'codeId,hash,salt' && !JSON.stringify(index[0].fields).includes(`"${first.pin}"`));
const adminUid = codes[0]?.name.split('/').pop();
const authUser = (await authAdmin('lookup', { localId: [adminUid] })).users?.[0];
check('Χρήστης Auth με claim orgId', JSON.parse(authUser?.customAttributes ?? '{}').orgId === first.orgId, authUser?.customAttributes);
check('Ένας νέος χρήστης Auth', (await authUserCount()) === usersBefore + 1);

// ── 2. Σύνδεση στα 360px και Εργάτης από τους Κωδικούς ──
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const signInScreen = (page) => page.getByText('Εισάγετε τον κωδικό σας');
const nav = (page) => page.locator('nav button', { hasText: 'Απόθεμα' });
const tabs = async (page) => (await page.locator('nav button').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '').trim()).join(',');
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pinLogin = async (page, org, name, code) => {
  if (org !== null && (await page.locator('#login-org').count())) await page.locator('#login-org').fill(org);
  await page.locator('#login-name').fill(name);
  for (const digit of code) await page.getByRole('button', { name: digit, exact: true }).click();
};

const adminPhone = await phone();
await adminPhone.goto(APP);
await signInScreen(adminPhone).waitFor({ timeout: 15000 });
await adminPhone.waitForTimeout(600);
check('2. Νέα συσκευή: μόνο το μήνυμα προς τον Διαχειριστή', (await adminPhone.getByText(HINT, { exact: true }).count()) === 1 && (await adminPhone.getByText(/Δημιουργία/).count()) === 0);
check('Χωρίς οριζόντια κύλιση', (await overflow(adminPhone)) <= 0);
await adminPhone.screenshot({ path: path.join(OUT, '700-login.png') });
// Ο κωδικός όπως τον τύπωσε το script (με κενό) και με κεφαλαία.
await adminPhone.locator('#login-org').fill(first.printedCode.toUpperCase());
await adminPhone.locator('#login-name').fill('Μαρία');
await adminPhone.waitForTimeout(150);
await adminPhone.screenshot({ path: path.join(OUT, '701-login-filled.png') });
await pinLogin(adminPhone, null, 'Μαρία', first.pin);
check('Ο Διαχειριστής του νέου οργανισμού συνδέεται', await nav(adminPhone).waitFor({ timeout: 15000 }).then(() => true, () => false));
await adminPhone.waitForTimeout(800);
check('…με τις καρτέλες Διαχειριστή', (await tabs(adminPhone)) === 'Απόθεμα,Εργασίες,Παραγγελία,Βλάβες,Ιστορικό', await tabs(adminPhone));
check('…χωρίς οριζόντια κύλιση', (await overflow(adminPhone)) <= 0);
await adminPhone.screenshot({ path: path.join(OUT, '702-admin.png') });

await adminPhone.locator('header button', { hasText: 'Μαρία' }).first().click();
await adminPhone.locator('header .animate-fade button', { hasText: 'Διαχείριση κωδικών' }).click();
await adminPhone.getByRole('button', { name: 'Νέος κωδικός' }).first().click();
const workerRadio = adminPhone.getByRole('radiogroup', { name: 'Ρόλος' }).getByRole('radio', { name: 'Εργάτης' });
check('Η φόρμα ανοίγει με προεπιλογή Εργάτη', (await workerRadio.getAttribute('aria-checked')) === 'true');
await adminPhone.locator('form').getByPlaceholder('π.χ. Νίκος').fill('Νίκος');
await adminPhone.locator('form').getByPlaceholder('••••').fill('2468');
await adminPhone.getByRole('button', { name: 'Προσθήκη', exact: true }).click();
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const added = await waitFor(async () => (await list(`${orgFs(first.orgId)}/accessCodes`)).some((d) => d.fields.label.stringValue === 'Νίκος'));
const nikos = (await list(`${orgFs(first.orgId)}/accessCodes`)).find((d) => d.fields.label.stringValue === 'Νίκος');
check('Ο Εργάτης προστέθηκε στον νέο οργανισμό, ως worker', added && nikos?.fields.role.stringValue === 'worker' && nikos?.fields.orgId.stringValue === first.orgId);
await adminPhone.waitForTimeout(300);
await adminPhone.screenshot({ path: path.join(OUT, '703-codes.png') });

const workerPhone = await phone();
await workerPhone.goto(APP);
await signInScreen(workerPhone).waitFor({ timeout: 15000 });
await pinLogin(workerPhone, orgCode, 'Νίκος', '2468');
check('Ο Εργάτης συνδέεται στον οργανισμό', await nav(workerPhone).waitFor({ timeout: 15000 }).then(() => true, () => false));
await workerPhone.waitForTimeout(800);
check('…με τις καρτέλες Εργάτη', (await tabs(workerPhone)) === 'Απόθεμα,Εργασίες', await tabs(workerPhone));

// ── 3. Λάθος οργανισμός, όνομα ή 4ψήφιο: ίδια απάντηση και ίδια συμπεριφορά ──
const wrongPin = first.pin === '0000' ? '1111' : '0000';
const cases = [
  ['λάθος κωδικός οργανισμού', 'zzzz zzzz', 'Μαρία', first.pin],
  ['λάθος όνομα', first.printedCode, 'Κανένας', first.pin],
  ['λάθος 4ψήφιο', first.printedCode, 'Μαρία', wrongPin],
];
const apiOutcomes = [];
const uiOutcomes = [];
for (const [name, org, label, code] of cases) {
  await attemptsReset();
  const r = await login(org, label, code);
  const counted = await attempts();
  apiOutcomes.push(`${r.error?.status}|${r.error?.message}|${r.result === undefined}|ip:${counted.ip}|org:${counted.org}`);
  await attemptsReset();
  const page = await phone();
  await page.goto(APP);
  await signInScreen(page).waitFor({ timeout: 15000 });
  await pinLogin(page, org, label, code);
  const shown = await page.getByText(WRONG, { exact: true }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  await page.waitForTimeout(400);
  uiOutcomes.push(JSON.stringify({
    shown,
    pin: await page.locator('[data-pin-length]').getAttribute('data-pin-length'),
    inside: await nav(page).count(),
    orgField: await page.locator('#login-org').count(),
    name: await page.locator('#login-name').inputValue() === label,
  }));
  if (name === 'λάθος κωδικός οργανισμού') await page.screenshot({ path: path.join(OUT, '704-login-wrong.png') });
  await page.context().close();
}
const expectedApi = `PERMISSION_DENIED|${WRONG}|true|ip:1|org:1`;
cases.forEach(([name], i) => check(`3. API, ${name}: ίδιο μήνυμα, χωρίς token, μία προσπάθεια στο όριο`, apiOutcomes[i] === expectedApi, apiOutcomes[i]));
check('Οθόνη: ίδια εικόνα και στις τρεις περιπτώσεις (μήνυμα, άδειος κωδικός, μένει στη σύνδεση)', new Set(uiOutcomes).size === 1 && JSON.parse(uiOutcomes[0]).shown && JSON.parse(uiOutcomes[0]).pin === '0' && JSON.parse(uiOutcomes[0]).inside === 0, uiOutcomes.join(' | '));
await attemptsReset();

// ── 4. Καμία δημόσια εγγραφή ──
const direct = await fetch(`${FN}/registerCode`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { orgCode, label: 'Χάκερ', code: '1234' } }) });
const directBody = await direct.text();
// Ο emulator απαντά σε άγνωστη function με σφάλμα (όχι πάντα 404)· στην παραγωγή απλώς δεν υπάρχει endpoint.
check('4. Απευθείας registerCode: σφάλμα, χωρίς token', direct.status >= 400 && !directBody.includes('"result"') && !directBody.includes('token'), `${direct.status} ${directBody.slice(0, 80)}`);
const built = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../functions/lib/index.js'), 'utf8');
check('…και δεν υπάρχει στις functions που ανεβαίνουν (functions/lib/index.js)', built.includes('export const loginWithCode') && !built.includes('registerCode'));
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
check('Build παραγωγής: χωρίς registerCode και χωρίς τα callables των emulators', production.includes('loginWithCode') && production.includes('onJobSubmitted') && ![...emulatorOnly, 'registerCode'].some((name) => production.includes(name)), production.join(', '));
check('…που υπάρχουν μόνο με FUNCTIONS_EMULATOR=true (η προστασία δουλεύει)', emulatorOnly.every((name) => exportedFunctions(true).includes(name)));
check('…και δεν γράφτηκε χρήστης', (await list(`${orgFs(first.orgId)}/accessCodes`)).length === 2);

// ── 5. Δύο εκτελέσεις με το ίδιο όνομα Διαχειριστή ──
const second = runScript(['Καθαρότητα ΑΕ', 'Μαρία']);
check('5. Δεύτερη εκτέλεση, ίδιο όνομα οργανισμού και Διαχειριστή: νέος οργανισμός', second.status === 0 && second.orgId && second.orgId !== first.orgId, second.stderr.trim().slice(0, 200));
check('…με άλλον κωδικό οργανισμού', second.printedCode && second.printedCode !== first.printedCode);
const secondCode = (second.printedCode ?? '').replace(' ', '');
const firstLogin = await login(first.printedCode, 'Μαρία', first.pin);
const secondLogin = await login(second.printedCode, 'Μαρία', second.pin);
const firstToken = firstLogin.result?.token;
const secondToken = secondLogin.result?.token;
check('Κάθε «Μαρία» μπαίνει στον δικό της οργανισμό', Boolean(firstToken && secondToken) && decode(firstToken).claims?.orgId === first.orgId && decode(secondToken).claims?.orgId === second.orgId && decode(firstToken).uid !== decode(secondToken).uid, JSON.stringify([firstLogin.error, secondLogin.error]));
check('Ο πρώτος οργανισμός δεν άλλαξε (2 κωδικοί), ο δεύτερος έχει μόνο τον Διαχειριστή του', (await list(`${orgFs(first.orgId)}/accessCodes`)).length === 2 && (await list(`${orgFs(second.orgId)}/accessCodes`)).length === 1);
if (second.pin !== first.pin) {
  await attemptsReset();
  check('Ο 4ψήφιος του ενός δεν ανοίγει τον άλλον', (await login(second.printedCode, 'Μαρία', first.pin)).error?.message === WRONG);
}
const secondAdmin = await signIn(secondToken);
check('Ο Διαχειριστής του δεύτερου δεν βλέπει τους κωδικούς του πρώτου', (await fetch(`${orgFs(first.orgId)}/accessCodes`, { headers: { Authorization: `Bearer ${secondAdmin}` } })).status === 403);
check('Δύο οργανισμοί, δύο κωδικοί στο orgCodes', (await list(`${DB}/organizations`)).length === 2 && (await list(`${DB}/orgCodes`)).map((d) => d.name.split('/').pop()).sort().join(',') === [orgCode, secondCode].sort().join(','));

// ── 6. --dry-run: τίποτα δεν γράφεται ──
await attemptsReset();
const beforeDry = await snapshotDb();
const usersBeforeDry = await authUserCount();
const dry = runScript(['Ξηρή Δοκιμή', 'Ελένη', '--dry-run']);
check('6. --dry-run: τελείωσε κανονικά και λέει ότι δεν γράφει', dry.status === 0 && dry.stdout.includes('--dry-run: δεν γράφεται τίποτα'), dry.stderr.trim().slice(0, 200));
check('…δείχνει τις 4 εγγραφές και τον χρήστη Auth', (dry.stdout.match(/^ {2}Firestore: /gm) ?? []).length === 4 && dry.stdout.includes('  Auth: χρήστης '));
check('…χωρίς 4ψήφιο, hash ή salt', !dry.stdout.includes('4ψήφιος κωδικός:') && !/[0-9a-f]{32}/.test(dry.stdout.replace(/nameIndex\/[0-9a-f]{64}/, '')));
check('…και η βάση έμεινε ίδια, έγγραφο προς έγγραφο', (await snapshotDb()) === beforeDry);
check('…και κανένας νέος χρήστης Auth', (await authUserCount()) === usersBeforeDry);

// ── 7. Πού γράφει: χωρίς σαφή προορισμό το script αρνείται ──
const unclear = spawnSync(process.execPath, [SCRIPT, 'Χ', 'Ψ'], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: '', FIREBASE_AUTH_EMULATOR_HOST: '', GCLOUD_PROJECT: '' }, encoding: 'utf8' });
check('7. Χωρίς emulator ή project: αρνείται', unclear.status === 1 && unclear.stderr.includes('Δεν είναι σαφές'), unclear.stderr.trim().slice(0, 120));
const half = spawnSync(process.execPath, [SCRIPT, 'Χ', 'Ψ'], { env: { ...process.env, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8180', FIREBASE_AUTH_EMULATOR_HOST: '', GCLOUD_PROJECT: '' }, encoding: 'utf8' });
check('Μόνο με FIRESTORE_EMULATOR_HOST: αρνείται', half.status === 1 && half.stderr.includes('και τα δύο'));
check('…και στις δύο περιπτώσεις δεν γράφτηκε τίποτα', (await snapshotDb()) === beforeDry && (await authUserCount()) === usersBeforeDry);

await browser.close();
const unexpected = pageErrors.filter((m) => !/Failed to fetch|network|ERR_FAILED|offline/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
