// Ροή τριών βημάτων στις «Εργασίες» (360px), δοκιμαστικοί emulators.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { provision, fillLogin } from './helpers/auth.mjs';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { FS, ORG_PHOTO, photoExists } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const PHOTO = process.argv[2] ?? fileURLToPath(new URL('../../public/pwa-512.png', import.meta.url));
const APP = 'http://localhost:5273/';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'jobs-steps.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const user = async (label, code) => {
  const s = await provision(label, code);
  return { token: s.token, uid: s.uid, label };
};
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=800`, { headers: OWNER })).json()).documents || [];
const getDoc = async (p) => (await (await fetch(`${FS}/${p}`, { headers: OWNER })).json()).fields || {};
const idOf = (d) => d.name.split('/').pop();

await user('Διαχειριστής', '9999');
const maria = await user('Μαρία', '1111');
const nikos = await user('Νίκος', '2222');

// Προϊόντα: 4 κανονικά + 13 για το όριο αναγνώσεων των rules.
const existingItems = await list('items');
for (const d of existingItems) await fetch(`${FS}/items/${idOf(d)}`, { method: 'DELETE', headers: OWNER });
const putItem = (id, name, size) => fetch(`${FS}/items/${id}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: {
  name: { stringValue: name }, category: { stringValue: 'Υγρά' }, kind: { stringValue: 'consumable' }, unit: { stringValue: 'τεμ.' }, quantity: { integerValue: '0' }, minQuantity: { integerValue: '0' }, location: { stringValue: 'Κεντρική αποθήκη' }, status: { stringValue: 'none' }, usageActive: { booleanValue: true }, packageSizeMl: { integerValue: String(size) },
} }) });
await putItem('bleach', 'Χλωρίνη', 1000);
await putItem('glass', 'Υγρό τζαμιών', 750);
await putItem('floor', 'Υγρό πατώματος', 1000);
await putItem('wc', 'Υγρό τουαλέτας', 750);
for (let i = 1; i <= 13; i += 1) await putItem(`bulk${i}`, `Ωμέγα ${String(i).padStart(2, '0')}`, 500);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const login = async (page, name, code) => {
  await page.goto(APP);
  await fillLogin(page, name, code);
  await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
};
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const toast = (page, text) => page.locator('[role="status"]', { hasText: text }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const audit = async (page, name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44; }).map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 20))
  );
  check(`${name}: χωρίς οριζόντια κύλιση`, over <= 0, over > 0 ? `+${over}px` : '');
  check(`${name}: κουμπιά ≥ 44px`, small.length === 0, small.join(', '));
};
const product = (page, name) => page.locator(`[data-product="${name}"]`);
const bottle = (page, name, i = 0) => page.locator(`[data-bottle="${name}"]`).nth(i);
const add = async (page, name) => {
  const card = page.locator(`[data-product="${name}"]`);
  if (await card.count()) return card.getByRole('button', { name: /Ένα περισσότερο/ }).click();
  await page.getByPlaceholder('Αναζήτηση προϊόντος').click();
  await page.locator(`[data-option="${name}"]`).click();
};
const jobsOf = async (u, status) => (await list('jobs')).filter((d) => d.fields.workerId?.stringValue === u.uid && (!status || d.fields.status?.stringValue === status));
const bottlesOf = async (jobId) => (await list('jobConsumables')).filter((d) => d.fields.jobId?.stringValue === jobId);
const openTab = (page) => page.locator('nav button', { hasText: 'Εργασίες' }).click();
const field = (page) => page.locator('#job-project');
const indicator = (page) => page.locator('[data-step-indicator]').textContent();
const mainText = async (page) => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
const action = (page, re) => page.locator('.fixed.bottom-0 button', { hasText: re });
const back = (page) => page.getByRole('button', { name: 'Πίσω', exact: true }).click();
const menuItems = async (page, who) => {
  await page.locator('header button', { hasText: who }).first().click();
  const items = (await page.locator('header .animate-fade button').allInnerTexts()).map((t) => t.trim());
  return items;
};
const closeMenu = (page) => page.evaluate(() => document.querySelector('header .fixed.inset-0')?.click());
const openMenuItem = async (page, who, label) => {
  await page.locator('header button', { hasText: who }).first().click();
  await page.locator('header .animate-fade button', { hasText: label }).click();
  await page.waitForTimeout(300);
};

const admin = await phone();
const worker = await phone();
await login(admin, 'Διαχειριστής', '9999');
await login(worker, 'Μαρία', '1111');

// ── 1. Μενού και καρτέλες ──
check('1. Διαχειριστής: οι 5 καρτέλες μένουν', (await admin.locator('nav button').allInnerTexts()).map((t) => t.replace(/\s*\d+$/, '').trim()).join(',') === 'Απόθεμα,Εργασίες,Παραγγελία,Βλάβες,Ιστορικό');
const adminMenu = await menuItems(admin, 'Διαχειριστής');
check('Μενού Διαχειριστή: Εργασίες, Έργα, Κατανάλωση + Μέλη ομάδας, ειδοποιήσεις, θέμα, αποσύνδεση', adminMenu.join(',') === 'Εργασίες,Έργα,Κατανάλωση,Μέλη ομάδας,Ειδοποιήσεις,,Αποσύνδεση', adminMenu.join(','));
await admin.screenshot({ path: path.join(OUT, '200-admin-menu.png') });
await closeMenu(admin);
const workerMenu = await menuItems(worker, 'Μαρία');
// Το κενό είναι ο διακόπτης θέματος (δεν έχει κείμενο)· οι «Ειδοποιήσεις» είναι οι ρυθμίσεις push του Εργάτη.
check('Μενού Εργάτη: Ειδοποιήσεις και αποσύνδεση', workerMenu.join(',') === 'Ειδοποιήσεις,,Αποσύνδεση', workerMenu.join(','));
await closeMenu(worker);
await openTab(admin);
await admin.waitForTimeout(400);
check('Διαχειριστής: χωρίς υπο-μενού στις Εργασίες, απευθείας το πεδίο «Έργο»', (await admin.getByRole('tab').count()) === 0 && (await field(admin).count()) === 1);

// ── 2. Χωρίς έργο: βήματα ανενεργά ──
await openTab(worker);
await worker.waitForTimeout(400);
check('Εργάτης: χωρίς υπο-μενού', (await worker.getByRole('tab').count()) === 0);
check('2. Χωρίς έργο: τα βήματα είναι ανενεργά', (await worker.locator('[data-steps-disabled]').count()) === 1 && (await worker.locator('[data-product]').count()) === 0 && (await worker.locator('.fixed.bottom-0 button').count()) === 0);
await audit(worker, '201-no-project');
await field(worker).fill('Γραφεία Αθηνάς');
await worker.getByRole('option', { name: /Νέο έργο «Γραφεία Αθηνάς»/ }).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();

// ── 3. Βήμα 1: πρόχειρο ──
check('3. Ένδειξη «Βήμα 1 από 2 · Check-in»', (await indicator(worker)) === 'Βήμα 1 από 2 · Check-in');
const step1 = await mainText(worker);
check('Τίτλος, όνομα έργου, υπόδειξη', /Τι παίρνετε μαζί σας;/.test(step1) && /Διαλέξτε τι παίρνετε μαζί σας. Αν ένα προϊόν δεν έχει μέγεθος, θα σας ρωτήσουμε μία φορά\./.test(step1));
await worker.getByPlaceholder('Αναζήτηση προϊόντος').click();
check('Γραμμή προϊόντος: «Μπουκάλι 750 ml» και «Μπουκάλι 1 L»', /Μπουκάλι 750 ml/.test(await worker.locator('[data-option="Υγρό τζαμιών"]').innerText()) && /Μπουκάλι 1 L/.test(await worker.locator('[data-option="Χλωρίνη"]').innerText()));
await worker.keyboard.press('Escape');
check('Έναρξη ανενεργή με 0 τεμ.', (await action(worker, /Έναρξη εργασίας/).isDisabled()) && /0\s*τεμ/.test(await action(worker, /Έναρξη εργασίας/).innerText()));
await worker.getByPlaceholder('Αναζήτηση προϊόντος').fill('χλωρινη');
check('Αναζήτηση χωρίς τόνους', (await worker.locator('[data-option]').count()) === 1);
await worker.getByPlaceholder('Αναζήτηση προϊόντος').fill('');
await worker.keyboard.press('Escape');
await add(worker, 'Χλωρίνη');
await add(worker, 'Χλωρίνη');
await add(worker, 'Χλωρίνη');
await add(worker, 'Υγρό τζαμιών');
await product(worker, 'Χλωρίνη').getByRole('button', { name: /Ένα λιγότερο/ }).click();
check('Stepper: Έναρξη · 3 τεμ.', /3\s*τεμ/.test(await action(worker, /Έναρξη εργασίας/).innerText()));
const cardBorder = await product(worker, 'Χλωρίνη').evaluate((e) => getComputedStyle(e).borderTopColor);
const plainBorder = await worker.getByPlaceholder('Αναζήτηση προϊόντος').evaluate((e) => getComputedStyle(e).borderTopColor);
check('Επιλεγμένη κάρτα με διαφορετικό (accent) περίγραμμα', cardBorder !== plainBorder, `${cardBorder} / ${plainBorder}`);
await audit(worker, '202-checkin');
await worker.waitForTimeout(500);
check('Καμία εγγραφή πριν την «Έναρξη»', (await jobsOf(maria)).length === 0);
await worker.reload();
await openTab(worker);
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor({ timeout: 10000 });
await worker.locator('[data-product="Χλωρίνη"]').waitFor({ timeout: 10000 });
check('Reload: το πρόχειρο κρατήθηκε', /3\s*τεμ/.test(await action(worker, /Έναρξη εργασίας/).innerText()) && /2/.test(await product(worker, 'Χλωρίνη').innerText()));
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await field(worker).fill('Άλλο έργο');
await worker.getByRole('option', { name: /Νέο έργο/ }).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
check('Το πρόχειρο είναι ανά έργο', /0\s*τεμ/.test(await action(worker, /Έναρξη εργασίας/).innerText()));
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await field(worker).fill('Γραφεία Αθηνάς');
await worker.getByRole('radio', { name: /Γραφεία Αθηνάς/ }).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
check('Επιστροφή στο έργο: το πρόχειρο εκεί', /3\s*τεμ/.test(await action(worker, /Έναρξη εργασίας/).innerText()));

// Γραμμή πάνω από το κουμπί: «Έργο: <όνομα> · N υλικά» (N = διαφορετικά προϊόντα· το κείμενο του κουμπιού μένει ίδιο).
const summaryLine = (await worker.locator('[data-sticky-summary]').textContent())?.replace(/\s+/g, ' ').trim() ?? '';
const productRows = await worker.locator('[data-product]').count();
check('Γραμμή «Έργο: … · N υλικά» στο βήμα 1', summaryLine === `Έργο: Γραφεία Αθηνάς · ${productRows} ${productRows === 1 ? 'υλικό' : 'υλικά'}` && productRows > 0, summaryLine);
// ── 4. Έναρξη ──
const beforeStart = Date.now();
await action(worker, /Έναρξη εργασίας/).click();
await bottle(worker, 'Χλωρίνη').waitFor({ timeout: 5000 });
check('4. Έναρξη: ανοίγει το βήμα 2', (await indicator(worker)) === 'Βήμα 2 από 2 · Check-out');
const summaryLine2 = (await worker.locator('[data-sticky-summary]').textContent())?.replace(/\s+/g, ' ').trim() ?? '';
check('Γραμμή «Έργο: … · N υλικά» και στο βήμα 2', /^Έργο: Γραφεία Αθηνάς · \d+ υλικ(ά|ό)$/.test(summaryLine2), summaryLine2);
await waitFor(async () => (await jobsOf(maria)).length === 1 && (await bottlesOf(idOf((await jobsOf(maria))[0]))).length === 3);
const [job1] = await jobsOf(maria);
const job1Id = idOf(job1);
check('Στον server: εργασία in_progress και 3 μπουκάλια', job1.fields.status.stringValue === 'in_progress' && (await bottlesOf(job1Id)).length === 3);
check('checkinAt τη στιγμή της Έναρξης', new Date(job1.fields.checkinAt.timestampValue).getTime() >= beforeStart - 2000);
check('Το πρόχειρο σβήστηκε', await worker.evaluate(() => Object.keys(localStorage).every((k) => !k.startsWith('stocktracer_job_checkin_v2_'))));

// ── 5. Βήμα 2 ──
const step2 = await mainText(worker);
check('5. «Πόσο έμεινε;» και υπότιτλος', /Πόσο έμεινε;/.test(step2) && /Πατήστε ένα κουμπί για κάθε μπουκάλι/.test(step2));
check('Μία κάρτα ανά μπουκάλι, «Μπουκάλι 1/2» μόνο όπου είναι πολλά', (await worker.locator('[data-bottle]').count()) === 3 && /Μπουκάλι 1\/2/.test(step2) && /Μπουκάλι 2\/2/.test(step2) && !/Μπουκάλι \d\/\d/.test(await bottle(worker, 'Υγρό τζαμιών').innerText()));
check('Χωρίς τιμή: διακεκομμένο περίγραμμα και μήνυμα', (await bottle(worker, 'Χλωρίνη').evaluate((e) => getComputedStyle(e).borderTopStyle)) === 'dashed' && (await worker.getByText('Δεν έχει επιλεγεί ακόμα').count()) === 3);
check('Κουμπί φωτογραφίας', (await worker.getByRole('button', { name: /Φωτογραφία όλων μαζί \(προαιρετική\)/ }).count()) === 1);
const complete = () => action(worker, /Ολοκλήρωση/);
check('Ολοκλήρωση ανενεργή: 0 από 3', (await complete().isDisabled()) && /0\s*από\s*3/.test(await complete().innerText()));
await bottle(worker, 'Χλωρίνη', 0).getByRole('radio', { name: '½' }).click();
check('½ → «Κατανάλωση: 500 ml»', await bottle(worker, 'Χλωρίνη', 0).getByText('Κατανάλωση: 500 ml').waitFor({ timeout: 2000 }).then(() => true, () => false));
const active = bottle(worker, 'Χλωρίνη', 0).getByRole('radio', { name: '½' });
await worker.waitForTimeout(500); // μετάβαση χρώματος 280ms
const activeBg = await active.evaluate((e) => getComputedStyle(e).backgroundColor);
const idleBg = await bottle(worker, 'Χλωρίνη', 0).getByRole('radio', { name: '¼' }).evaluate((e) => getComputedStyle(e).backgroundColor);
check('Επιλεγμένο τμήμα πιο φωτεινό από τα ανενεργά', activeBg !== idleBg, activeBg);
check('Κατανάλωση σε χρώμα επιτυχίας', (await bottle(worker, 'Χλωρίνη', 0).getByText('Κατανάλωση:').evaluate((e) => e.classList.contains('text-ok'))));
await bottle(worker, 'Χλωρίνη', 1).getByRole('radio', { name: 'Άδειο' }).click();
await bottle(worker, 'Υγρό τζαμιών').getByRole('radio', { name: '¾' }).click();
await worker.waitForTimeout(500);
check('Όλες οι τιμές χωρίς φωτογραφία: ενεργό', !(await complete().isDisabled()));
await audit(worker, '203-checkout');

// Reload στο βήμα 2.
await worker.reload();
await openTab(worker);
await bottle(worker, 'Χλωρίνη').first().waitFor({ timeout: 10000 });
check('Reload στο βήμα 2: μένει στο βήμα 2 με τις τιμές', (await indicator(worker)) === 'Βήμα 2 από 2 · Check-out' && (await worker.getByText('Κατανάλωση: 500 ml').count()) === 1);

// Πίσω στο 1: διόρθωση.
await back(worker);
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
check('Πίσω: βήμα 1 με «Συνέχεια», όχι «Έναρξη»', (await indicator(worker)) === 'Βήμα 1 από 2 · Check-in' && /Συνέχεια/.test(await action(worker, /Συνέχεια/).innerText()) && /3\s*τεμ/.test(await action(worker, /Συνέχεια/).innerText()));
check('…χωρίς βέλος πίσω στο βήμα 1', (await worker.getByRole('button', { name: 'Πίσω', exact: true }).count()) === 0);
await add(worker, 'Χλωρίνη');
check('+ γράφει αμέσως: 4 στον server', await waitFor(async () => (await bottlesOf(job1Id)).length === 4));
await product(worker, 'Χλωρίνη').getByRole('button', { name: /Ένα λιγότερο/ }).click();
check('− βγάζει το μπουκάλι χωρίς τιμή', await waitFor(async () => { const all = await bottlesOf(job1Id); return all.length === 3 && all.every((b) => b.fields.remainingFraction.nullValue === undefined); }));
await action(worker, /Συνέχεια/).click();
await bottle(worker, 'Χλωρίνη').first().waitFor();
check('Συνέχεια: πάλι στο βήμα 2, ίδια εργασία', (await indicator(worker)) === 'Βήμα 2 από 2 · Check-out' && (await jobsOf(maria)).length === 1);

// Φωτογραφία.
await worker.locator('input[type="file"]').setInputFiles(PHOTO);
await worker.locator('[data-photo] img').waitFor({ timeout: 15000 });
check('Φωτογραφία: μικρογραφία και «Αλλαγή»', (await worker.getByRole('button', { name: 'Αλλαγή', exact: true }).count()) === 1 && (await worker.getByRole('button', { name: /Φωτογραφία όλων μαζί/ }).count()) === 0);
await waitFor(async () => ORG_PHOTO.test((await getDoc(`jobs/${job1Id}`)).checkoutPhotoPath?.stringValue || ''), 10000);
const job1Photo = (await getDoc(`jobs/${job1Id}`)).checkoutPhotoPath?.stringValue || '';
check('Φωτογραφία: ανέβηκε στον φάκελο του οργανισμού', ORG_PHOTO.test(job1Photo) && job1Photo.includes(`/${job1Id}/`), job1Photo);
check('…το αρχείο υπάρχει στο Storage', await photoExists(job1Photo));
check('…και η εργασία δεν κρατά download URL', !(await getDoc(`jobs/${job1Id}`)).checkoutPhotoUrl);
await worker.waitForTimeout(500);
check('«Ολοκλήρωση · 3 από 3 έτοιμα» ενεργό', !(await complete().isDisabled()) && /3\s*από\s*3/.test(await complete().innerText()));
await audit(worker, '204-checkout-ready');
await complete().click();

// ── 6. Βήμα 3 ──
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
check('6. Η «Ολοκλήρωση» δεν υποβάλλει', (await getDoc(`jobs/${job1Id}`)).status?.stringValue === 'in_progress');
check('Ένδειξη «Check-out · Σύνοψη»', (await indicator(worker)) === 'Check-out · Σύνοψη');
const step3 = await mainText(worker);
check('Έργο · διάρκεια', /Γραφεία Αθηνάς · (Μόλις τώρα|\d+ λεπτ)/.test(step3), step3.slice(0, 160));
check('Σύνολα και επιστροφές', /Χλωρίνη 2 μπουκάλια 1,5 L/.test(step3) && /Υγρό τζαμιών 1 μπουκάλι 188 ml/.test(step3) && /Επιστρέφουν στην αποθήκη: 2 μπουκάλια/.test(step3), step3);
check('Φωτογραφία αποθηκεύτηκε', /Φωτογραφία απόδειξης αποθηκεύτηκε/.test(step3));
check('Χωρίς ιστορικό: καμία κάρτα ανωμαλίας', (await worker.locator('[data-anomaly]').count()) === 0);
check('Placeholder σχολίου', (await worker.locator('#job-note').getAttribute('placeholder')) === 'π.χ. πολλά τζάμια στον 2ο όροφο');
await worker.locator('#job-note').fill('Έλειπε το καπάκι');
await audit(worker, '205-summary');
await back(worker);
await bottle(worker, 'Χλωρίνη').first().waitFor();
check('Πίσω από τη σύνοψη: βήμα 2', (await indicator(worker)) === 'Βήμα 2 από 2 · Check-out');
await complete().click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
check('Το σχόλιο κρατήθηκε', (await worker.locator('#job-note').inputValue()) === 'Έλειπε το καπάκι');
await worker.reload();
await openTab(worker);
await bottle(worker, 'Χλωρίνη').first().waitFor({ timeout: 10000 });
check('Reload στη σύνοψη: επιστροφή στο βήμα 2', (await indicator(worker)) === 'Βήμα 2 από 2 · Check-out');
await complete().click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
check('…και το σχόλιο επιζεί στο reload', (await worker.locator('#job-note').inputValue()) === 'Έλειπε το καπάκι');
await action(worker, /Υποβολή/).click();
check('Υποβολή: toast', await toast(worker, 'Η εργασία υποβλήθηκε'));
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
check('Μετά την υποβολή: πίσω στο βήμα 1, κενό', (await indicator(worker)) === 'Βήμα 1 από 2 · Check-in' && /0\s*τεμ/.test(await action(worker, /Έναρξη εργασίας/).innerText()));
await waitFor(async () => (await getDoc(`jobs/${job1Id}`)).anomaly !== undefined, 8000);
const done = await getDoc(`jobs/${job1Id}`);
check('Server: submitted, σχόλιο, σύνολα', done.status?.stringValue === 'submitted' && done.workerNote?.stringValue === 'Έλειπε το καπάκι' && done.anomaly?.booleanValue === false);
check('«Τελευταία υποβολή» μένει', (await worker.locator('[data-last-submission]').count()) === 1);
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await worker.waitForTimeout(200);
check('«Ολοκληρωμένες» μένει όταν δεν υπάρχει έργο', (await worker.locator('[data-job]').count()) === 1);
await worker.getByRole('radio', { name: /Γραφεία Αθηνάς/ }).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();

// ── 7. Ανωμαλία ──
const projectId = 'project-γραφεια αθηνασ';
const stats = await getDoc(`locationStats/${encodeURIComponent(projectId)}`);
await fetch(`${FS}/locationStats/${encodeURIComponent(projectId)}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { jobIds: stats.jobIds, products: { mapValue: { fields: { bleach: { arrayValue: { values: [{ integerValue: '400' }, { integerValue: '400' }, { integerValue: '400' }] } } } } } } }) });
await worker.waitForTimeout(800);
await add(worker, 'Χλωρίνη');
await action(worker, /Έναρξη εργασίας/).click();
await bottle(worker, 'Χλωρίνη').waitFor();
await bottle(worker, 'Χλωρίνη').getByRole('radio', { name: 'Άδειο' }).click();
await worker.locator('input[type="file"]').setInputFiles(PHOTO);
await worker.locator('[data-photo] img').waitFor({ timeout: 15000 });
await waitFor(async () => !(await complete().isDisabled()));
await complete().click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
const warning = worker.locator('[data-anomaly="Χλωρίνη"]');
const warnText = (await warning.innerText().catch(() => '')).replace(/\s+/g, ' ');
check('7. Κάρτα ανωμαλίας για Εργάτη, από το locationStats', /Χλωρίνη: πάνω από το συνηθισμένο/.test(warnText) && /Ο μέσος όρος για αυτόν τον χώρο είναι 400 ml\. Προσθέστε σχόλιο αν υπήρχε λόγος\./.test(warnText), warnText);
await audit(worker, '206-summary-anomaly');
await worker.waitForTimeout(1500);
await action(worker, /Υποβολή/).click();
await toast(worker, 'Η εργασία υποβλήθηκε');
await waitFor(async () => (await jobsOf(maria, 'submitted')).some((d) => idOf(d) !== job1Id && d.fields.anomaly?.booleanValue === true), 8000);
check('Server: ένδειξη ανωμαλίας', (await jobsOf(maria, 'submitted')).some((d) => idOf(d) !== job1Id && d.fields.anomaly?.booleanValue === true));

// ── 8. Χωρίς σύνδεση ──
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await worker.waitForTimeout(300);
await worker.context().setOffline(true);
await worker.waitForTimeout(600);
await field(worker).fill('Σχολείο');
await worker.getByRole('option', { name: /Νέο έργο «Σχολείο»/ }).click();
await add(worker, 'Χλωρίνη');
await action(worker, /Έναρξη εργασίας/).click();
await bottle(worker, 'Χλωρίνη').waitFor({ timeout: 5000 });
check('8. Χωρίς σύνδεση: η Έναρξη ανοίγει το βήμα 2', (await indicator(worker)) === 'Βήμα 2 από 2 · Check-out');
await bottle(worker, 'Χλωρίνη').getByRole('radio', { name: 'Γεμάτο' }).click();
await worker.locator('input[type="file"]').setInputFiles(PHOTO);
await worker.locator('[data-photo] img').waitFor({ timeout: 15000 });
check('Χωρίς σύνδεση: η φωτογραφία φαίνεται, με μήνυμα αναμονής', (await worker.getByText('Η φωτογραφία θα ανέβει όταν επανέλθει η σύνδεση.').count()) === 1);
check('Χωρίς σύνδεση: το «Αλλαγή» μένει ενεργό', !(await worker.getByRole('button', { name: 'Αλλαγή', exact: true }).isDisabled()));
await worker.waitForTimeout(300);
await complete().click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
check('Σύνοψη χωρίς σύνδεση: «θα ανέβει όταν επανέλθει η σύνδεση»', (await worker.locator('[data-photo-status]').innerText()).includes('θα ανέβει όταν επανέλθει η σύνδεση'));
await audit(worker, '207-summary-offline');
await worker.waitForTimeout(5500); // να φύγει το toast της έναρξης
await action(worker, /Υποβολή/).click();
check('Υποβολή χωρίς σύνδεση: όχι ψεύτικη επιτυχία', await toast(worker, 'θα αποθηκευτεί όταν επανέλθει η σύνδεση'));
check('…ο server δεν έχει το έργο ακόμη', (await list('locations')).every((d) => d.fields.name?.stringValue !== 'Σχολείο'));
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
check('…η οθόνη γύρισε στο βήμα 1', (await indicator(worker)) === 'Βήμα 1 από 2 · Check-in');
await worker.context().setOffline(false);
const schoolDone = await waitFor(async () => {
  const school = (await jobsOf(maria)).find((d) => d.fields.locationName?.stringValue === 'Σχολείο');
  return school?.fields.status?.stringValue === 'submitted' && ORG_PHOTO.test(school?.fields.checkoutPhotoPath?.stringValue || '') && school?.fields.photoPending?.booleanValue === false;
}, 15000);
check('Μόλις επανέλθει: έργο, εργασία, φωτογραφία στον server', schoolDone);

// ── 9. Όριο rules: πολλά διαφορετικά προϊόντα σε μία Έναρξη ──
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await field(worker).fill('Μεγάλο έργο');
await worker.getByRole('option', { name: /Νέο έργο/ }).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').click();
const allNames = await worker.locator('[data-option]').evaluateAll((els) => els.map((e) => e.getAttribute('data-option')));
await worker.keyboard.press('Escape');
for (const name of allNames) await add(worker, name);
check('9. 17 διαφορετικά προϊόντα στο πρόχειρο', /17\s*τεμ/.test(await action(worker, /Έναρξη εργασίας/).innerText()));
await action(worker, /Έναρξη εργασίας/).click();
await bottle(worker, 'Χλωρίνη').waitFor();
const bigOk = await waitFor(async () => {
  const big = (await jobsOf(maria)).find((d) => d.fields.locationName?.stringValue === 'Μεγάλο έργο');
  return big && (await bottlesOf(idOf(big))).length === 17;
}, 10000);
check('Όλα έφτασαν στον server (τμηματικά batches, rules ΟΚ)', bigOk);
check('Κανένα μήνυμα σφάλματος', (await worker.locator('[role="status"]', { hasText: /δεν|Σφάλμα|απέτυχ/i }).count()) === 0);
// Κλείσιμο για να μη μένει ανοιχτή εργασία πριν τα επόμενα.
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await worker.waitForTimeout(200);

// ── 10. Ανάθεση + checkinAt στην Έναρξη ──
await openMenuItem(admin, 'Διαχειριστής', 'Εργασίες');
check('10. Μενού → Εργασίες: οθόνη ανάθεσης', (await admin.locator('#job-worker').count()) === 1 && (await admin.getByRole('heading', { name: 'Εργασίες' }).count()) === 1);
await admin.getByLabel('Έργο', { exact: true }).selectOption({ label: 'Γραφεία Αθηνάς' });
await admin.locator('#job-worker').selectOption({ label: 'Νίκος' });
await admin.getByRole('button', { name: 'Ανάθεση εργασίας' }).click();
await toast(admin, 'Η εργασία ανατέθηκε: Νίκος');
await audit(admin, '208-admin-jobs');
const nik = await phone();
await login(nik, 'Νίκος', '2222');
await openTab(nik);
await nik.waitForTimeout(500);
const assigned = nik.getByRole('radio', { name: /Γραφεία Αθηνάς/ });
check('Ο εργάτης βλέπει το έργο με «Ανατέθηκε»', /Ανατέθηκε/.test(await assigned.locator('xpath=ancestor::label').innerText()));
await assigned.click();
await nik.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
check('Ανατεθειμένη: βήμα 1 με «Έναρξη»', (await indicator(nik)) === 'Βήμα 1 από 2 · Check-in' && (await action(nik, /Έναρξη εργασίας/).count()) === 1);
await add(nik, 'Χλωρίνη');
await nik.waitForTimeout(600);
const preStart = await jobsOf(nikos);
check('Το πρόχειρο δεν ξεκινά την ανατεθειμένη', preStart.length === 1 && preStart[0].fields.status.stringValue === 'assigned' && !preStart[0].fields.checkinAt);
await action(nik, /Έναρξη εργασίας/).click();
await bottle(nik, 'Χλωρίνη').waitFor();
await waitFor(async () => (await jobsOf(nikos))[0].fields.status.stringValue === 'in_progress');
const started = await jobsOf(nikos);
check('Η Έναρξη ξεκινά την ανατεθειμένη (όχι νέα), με checkinAt', started.length === 1 && started[0].fields.status.stringValue === 'in_progress' && Boolean(started[0].fields.checkinAt));

// ── 11. Οθόνες Διαχειριστή ──
await openMenuItem(admin, 'Διαχειριστής', 'Κατανάλωση');
const usage = await mainText(admin);
check('11. Μενού → Κατανάλωση', /ΑΝΑ ΕΡΓΟ/i.test(usage) && /Όλα τα έργα/.test(usage), usage.slice(0, 100));
await audit(admin, '209-admin-usage');
await openMenuItem(admin, 'Διαχειριστής', 'Έργα');
check('Μενού → Έργα', /Γραφεία Αθηνάς/.test(await mainText(admin)) && (await admin.locator('#location-name').count()) === 1);
await audit(admin, '210-admin-projects');
await admin.goto(`${APP}?tab=usage`);
await admin.getByLabel('Φίλτρο έργου').waitFor({ timeout: 10000 });
check('/?tab=usage ανοίγει την Κατανάλωση', true);
await admin.goto(`${APP}?tab=projects`);
await admin.locator('#location-name').waitFor({ timeout: 10000 });
check('/?tab=projects ανοίγει τα Έργα', true);
await admin.goto(`${APP}?tab=jobsAdmin`);
await admin.locator('#job-worker').waitFor({ timeout: 10000 });
check('/?tab=jobsAdmin ανοίγει την ανάθεση', true);
await nik.goto(`${APP}?tab=usage`);
await nik.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 10000 });
await nik.waitForTimeout(1500);
check('Εργάτης με /?tab=usage: δεν ανοίγει', (await nik.getByLabel('Φίλτρο έργου').count()) === 0);
// Ο Διαχειριστής περνά την ίδια ροή.
await openTab(admin);
await field(admin).fill('Γραφείο διοίκησης');
await admin.getByRole('option', { name: /Νέο έργο/ }).click();
await add(admin, 'Χλωρίνη');
await action(admin, /Έναρξη εργασίας/).click();
await bottle(admin, 'Χλωρίνη').waitFor();
check('Ο Διαχειριστής έχει την ίδια ροή', (await indicator(admin)) === 'Βήμα 2 από 2 · Check-out');

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
