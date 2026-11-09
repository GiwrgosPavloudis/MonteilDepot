// Εγγραφή μόνο από τον Διαχειριστή (δοκιμαστικοί emulators, 360px), και το ίδιο σε local mode.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const LOCAL = 'http://localhost:5374/';
const ROOT = 'http://127.0.0.1:8180/emulator/v1/projects/demo-stocktracer/databases/(default)/documents';
const FS = 'http://127.0.0.1:8180/v1/projects/demo-stocktracer/databases/(default)/documents';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const CLOSED = 'Η εγγραφή γίνεται μόνο από τον Διαχειριστή';
const HINT = 'Δεν έχεις λογαριασμό; Ζήτησε από τον Διαχειριστή να σε προσθέσει.';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'registration.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const clear = () => fetch(ROOT, { method: 'DELETE' });
const call = async (name, data, token) => (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();
const signIn = async (t) => (await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, returnSecureToken: true }) })).json()).idToken;
const tokenOf = async (label, code) => signIn((await call('loginWithCode', { label, code })).result.token);
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=100`, { headers: OWNER })).json()).documents || [];
const getDoc = async (p) => (await (await fetch(`${FS}/${p}`, { headers: OWNER })).json()).fields;
const codes = async () => (await list('accessCodes')).map((d) => ({ label: d.fields.label.stringValue, role: d.fields.role.stringValue }));

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const regBtn = (page) => page.getByRole('button', { name: 'Δεν έχω κωδικό — Δημιουργία' });
const hint = (page) => page.getByText(HINT, { exact: true });
const register = async (page, name, code) => {
  await page.getByPlaceholder('π.χ. Νίκος').fill(name);
  await page.getByPlaceholder('••••').nth(0).fill(code);
  await page.getByPlaceholder('••••').nth(1).fill(code);
  await page.getByRole('button', { name: 'Δημιουργία και είσοδος' }).click();
};
const pinLogin = async (page, name, code) => {
  await page.locator('#login-name').fill(name);
  for (const d of code) await page.getByRole('button', { name: d, exact: true }).click();
};
const nav = (page) => page.locator('nav button', { hasText: 'Απόθεμα' });
const tabs = async (page) => (await page.locator('nav button').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '').trim()).join(',');
const logout = async (page, who) => {
  await page.locator('header button', { hasText: who }).first().click();
  await page.locator('header .animate-fade button', { hasText: 'Αποσύνδεση' }).click();
  await page.getByText('Εισάγετε τον κωδικό σας').waitFor({ timeout: 10000 });
};
const addWorker = async (page, who, name, code) => {
  await page.locator('header button', { hasText: who }).first().click();
  await page.locator('header .animate-fade button', { hasText: 'Διαχείριση κωδικών' }).click();
  await page.getByRole('button', { name: 'Νέος κωδικός' }).first().click();
  const worker = page.getByRole('radiogroup', { name: 'Ρόλος' }).getByRole('radio', { name: 'Εργάτης' });
  const isDefault = (await worker.getAttribute('aria-checked')) === 'true';
  await page.locator('form').getByPlaceholder('π.χ. Νίκος').fill(name);
  await page.locator('form').getByPlaceholder('••••').fill(code);
  await page.getByRole('button', { name: 'Προσθήκη', exact: true }).click();
  return isDefault;
};

await clear();

// ── 1. Άδεια βάση ──
const stale = await phone();
await stale.goto(APP);
check('1. Άδεια βάση: φαίνεται το «Δεν έχω κωδικό — Δημιουργία»', await regBtn(stale).waitFor({ timeout: 15000 }).then(() => true, () => false));
check('…χωρίς το μήνυμα προς τον Διαχειριστή', (await hint(stale).count()) === 0);
await regBtn(stale).click();
await stale.getByRole('button', { name: 'Δημιουργία και είσοδος' }).waitFor();
// Η συσκευή μένει με την παλιά εικόνα (χωρίς ενημέρωση από τη Firestore), όπως ένας παλιός client.
await stale.context().setOffline(true);
await stale.route('**/*8180*/**', (r) => r.abort());
await stale.waitForTimeout(800);
await stale.context().setOffline(false);
await stale.waitForTimeout(800);

const first = await phone();
await first.goto(APP);
await regBtn(first).waitFor({ timeout: 15000 });
await regBtn(first).click();
await first.waitForTimeout(150);
await first.screenshot({ path: path.join(OUT, '700-register.png') });
await register(first, 'Πρώτος Admin', '9999');
await nav(first).waitFor({ timeout: 15000 });
await first.waitForTimeout(800);
const afterFirst = await codes();
check('Η εγγραφή επιτρέπεται, ο χρήστης γίνεται admin', afterFirst.length === 1 && afterFirst[0].label === 'Πρώτος Admin' && afterFirst[0].role === 'admin', JSON.stringify(afterFirst));
check('Γράφτηκε το meta/setup', (await getDoc('meta/setup'))?.done?.booleanValue === true);
check('Το UI δείχνει Διαχειριστή (5 καρτέλες)', (await tabs(first)) === 'Απόθεμα,Εργασίες,Παραγγελία,Βλάβες,Ιστορικό', await tabs(first));

// ── 2. Δεύτερη εγγραφή από το UI ──
await register(stale, 'Εισβολέας', '1111');
const uiMsg = stale.getByText(CLOSED, { exact: true });
check('2. Δεύτερη εγγραφή από το UI (παλιός client): απορρίπτεται με το μήνυμα', await uiMsg.waitFor({ timeout: 10000 }).then(() => true, () => false));
await stale.waitForTimeout(300);
await stale.screenshot({ path: path.join(OUT, '701-register-rejected.png') });
check('…δεν μπήκε στην εφαρμογή', (await nav(stale).count()) === 0);
check('…δεν γράφτηκε χρήστης', (await codes()).length === 1);
await stale.unroute('**/*8180*/**');
await stale.reload();
check('Μετά το άνοιγμα ξανά: χωρίς σύνδεσμο εγγραφής', await hint(stale).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await regBtn(stale).count()) === 0);

const fresh = await phone();
await fresh.goto(APP);
await fresh.getByText('Εισάγετε τον κωδικό σας').waitFor();
await fresh.waitForTimeout(1500);
check('Νέα συσκευή: το μήνυμα, χωρίς σύνδεσμο', (await hint(fresh).count()) === 1 && (await regBtn(fresh).count()) === 0);
await fresh.screenshot({ path: path.join(OUT, '702-login-closed.png') });
check('Χωρίς οριζόντια κύλιση', (await fresh.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);

// ── 3. Απευθείας κλήση ──
const direct = await call('registerCode', { label: 'Χάκερ', code: '1234' });
check('3. Απευθείας registerCode: απορρίπτεται με το μήνυμα', direct.error?.status === 'FAILED_PRECONDITION' && direct.error?.message === CLOSED, JSON.stringify(direct));
check('…χωρίς token', direct.result === undefined);
const noData = await call('registerCode', {});
check('Χωρίς στοιχεία: ίδιο μήνυμα', noData.error?.message === CLOSED, JSON.stringify(noData));
const asAdminName = await call('registerCode', { label: 'Πρώτος Admin', code: '0000' });
check('Με το όνομα του Διαχειριστή: ίδιο μήνυμα', asAdminName.error?.message === CLOSED);
const many = await Promise.all(Array.from({ length: 12 }, (_, i) => call('registerCode', { label: `Μαζική ${i}`, code: '1234' })));
check('12 συνεχόμενες: όλες με το ίδιο μήνυμα', many.every((r) => r.error?.message === CLOSED));
check('Κανένας νέος χρήστης', (await codes()).length === 1);
check('Ο Διαχειριστής συνδέεται κανονικά με τον κωδικό του', Boolean((await call('loginWithCode', { label: 'Πρώτος Admin', code: '9999' })).result?.token));

// Χαμένο meta/setup: οι χρήστες αρκούν για να μείνει κλειστή η εγγραφή.
await fetch(`${FS}/meta/setup`, { method: 'DELETE', headers: OWNER });
const noSetup = await call('registerCode', { label: 'Χωρίς Setup', code: '1234' });
check('Χωρίς meta/setup, με υπάρχοντες χρήστες: απορρίπτεται', noSetup.error?.message === CLOSED, JSON.stringify(noSetup));
check('…και δεν γίνεται admin κανείς νέος', (await codes()).length === 1);
await fetch(`${FS}/meta/setup`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { done: { booleanValue: true } } }) });

// ── 4. Προσθήκη από τους Κωδικούς ──
check('4. Η φόρμα ανοίγει με προεπιλογή Εργάτη', await addWorker(first, 'Πρώτος Admin', 'Μαρία', '1111'));
const added = await waitFor(async () => (await codes()).some((c) => c.label === 'Μαρία'));
check('Ο Εργάτης προστέθηκε με ρόλο worker', added && (await codes()).find((c) => c.label === 'Μαρία')?.role === 'worker', JSON.stringify(await codes()));
const indexes = await list('nameIndex');
check('Ο κωδικός μόνο ως hash', indexes.length === 2 && indexes.every((d) => Object.keys(d.fields).sort().join(',') === 'codeId,hash,salt' && !JSON.stringify(d.fields).includes('1111')));
await first.waitForTimeout(250);
await first.screenshot({ path: path.join(OUT, '703-codes.png') });

await pinLogin(fresh, 'Μαρία', '0000');
check('Λάθος κωδικός: το μήνυμα χωρίς κωδικό HTTP', await fresh.getByText('Λάθος όνομα ή κωδικός. Δοκιμάστε ξανά.', { exact: true }).waitFor({ timeout: 8000 }).then(() => true, () => false));
await pinLogin(fresh, 'Μαρία', '1111');
check('Ο Εργάτης συνδέεται κανονικά', await nav(fresh).waitFor({ timeout: 15000 }).then(() => true, () => false));
await fresh.waitForTimeout(800);
check('…με καρτέλες Εργάτη', (await tabs(fresh)) === 'Απόθεμα,Εργασίες', await tabs(fresh));

const adminToken = await tokenOf('Πρώτος Admin', '9999');
const workerToken = await tokenOf('Μαρία', '1111');
const noRole = await call('createAccessCode', { label: 'Χωρίς Ρόλο', code: '2222' }, adminToken);
check('API: χωρίς ρόλο → Εργάτης', noRole.result?.role === 'worker', JSON.stringify(noRole));
const asAdmin = await call('createAccessCode', { label: 'Δεύτερος Admin', code: '3333', role: 'admin' }, adminToken);
check('API: ρητά admin → Διαχειριστής', asAdmin.result?.role === 'admin', JSON.stringify(asAdmin));
const dup = await call('createAccessCode', { label: 'μαρια', code: '4444' }, adminToken);
check('API: ίδιο όνομα → already-exists', dup.error?.status === 'ALREADY_EXISTS', JSON.stringify(dup));
const byWorker = await call('createAccessCode', { label: 'Από Εργάτη', code: '5555' }, workerToken);
check('API: Εργάτης δεν προσθέτει χρήστη', byWorker.error?.status === 'PERMISSION_DENIED', JSON.stringify(byWorker));
const anon = await call('createAccessCode', { label: 'Ανώνυμος', code: '6666' });
check('API: χωρίς σύνδεση δεν προσθέτει χρήστη', ['UNAUTHENTICATED', 'PERMISSION_DENIED'].includes(anon.error?.status), JSON.stringify(anon));
check('Το meta/setup διαβάζεται χωρίς σύνδεση', (await fetch(`${FS}/meta/setup`)).status === 200);
check('…αλλά δεν γράφεται', [401, 403].includes((await fetch(`${FS}/meta/setup`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"fields":{}}' })).status));

// ── 5. Δύο ταυτόχρονες πρώτες εγγραφές ──
await clear();
const race = await Promise.all([call('registerCode', { label: 'Α', code: '1111' }), call('registerCode', { label: 'Β', code: '2222' })]);
const winners = race.filter((r) => r.result?.token);
const raceCodes = await codes();
check('5. Δύο ταυτόχρονες πρώτες εγγραφές: περνά μία', winners.length === 1 && race.find((r) => r.error)?.error?.message === CLOSED && raceCodes.length === 1 && raceCodes[0].role === 'admin', JSON.stringify({ race: race.map((r) => r.error?.message ?? 'ok'), raceCodes }));

// ── 6. Local mode ──
const local = await phone();
await local.goto(LOCAL);
await local.evaluate(() => localStorage.clear());
await local.reload();
check('6. Local, άδειο: φαίνεται η εγγραφή', await regBtn(local).waitFor({ timeout: 15000 }).then(() => true, () => false) && (await hint(local).count()) === 0);
const tab2 = await local.context().newPage();
await tab2.goto(LOCAL);
await regBtn(tab2).click();
await tab2.getByRole('button', { name: 'Δημιουργία και είσοδος' }).waitFor();
await regBtn(local).click();
await register(local, 'Τοπικός', '1234');
await nav(local).waitFor({ timeout: 10000 });
await local.waitForTimeout(300);
check('Local: ο πρώτος γίνεται Διαχειριστής', (await tabs(local)) === 'Απόθεμα,Εργασίες,Παραγγελία,Βλάβες,Ιστορικό', await tabs(local));
await register(tab2, 'Δεύτερη Καρτέλα', '4321');
check('Local: δεύτερη εγγραφή από άλλη καρτέλα → απορρίπτεται', await tab2.getByText(CLOSED, { exact: true }).waitFor({ timeout: 5000 }).then(() => true, () => false));
await tab2.close();
check('Local: η φόρμα ανοίγει με προεπιλογή Εργάτη', await addWorker(local, 'Τοπικός', 'Τοπική Εργάτρια', '5678'));
await local.waitForTimeout(300);
await logout(local, 'Τοπικός');
await local.waitForTimeout(200);
check('Local: μετά την εγκατάσταση, το μήνυμα χωρίς σύνδεσμο', (await hint(local).count()) === 1 && (await regBtn(local).count()) === 0);
await pinLogin(local, 'Τοπική Εργάτρια', '5678');
await nav(local).waitFor({ timeout: 10000 });
await local.waitForTimeout(300);
check('Local: ο Εργάτης συνδέεται με καρτέλες Εργάτη', (await tabs(local)) === 'Απόθεμα,Εργασίες', await tabs(local));

await browser.close();
const unexpected = pageErrors.filter((m) => !/Failed to fetch|network|ERR_FAILED|offline/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
