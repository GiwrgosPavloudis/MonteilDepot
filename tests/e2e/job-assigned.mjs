// «Νέο έργο» για τον Εργάτη: badge στην καρτέλα Εργασίες, banner στο Απόθεμα, «Νέο · Ανατέθηκε» στην κάρτα έργου,
// «είδα» τοπικά (localStorage) όταν ανοίγει το συγκεκριμένο έργο, καθαρισμός, και τίποτα για τον Διαχειριστή (360px).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { provision, fillLogin } from './helpers/auth.mjs';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { FS } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'job-assigned.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const S = (v) => ({ stringValue: v });
const admin = await provision('Διαχειριστής', '9999');
const maria = await provision('Μαρία', '1111');
const nikos = await provision('Νίκος', '2222');

const put = (p, fields) => fetch(`${FS}/${p}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
// Αλλάζει μόνο τα πεδία που δίνονται (updateMask), όπως ο server στην ξεκίνηση/υποβολή.
const patch = (p, fields) =>
  fetch(`${FS}/${p}?${Object.keys(fields).map((f) => `updateMask.fieldPaths=${f}`).join('&')}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
const putLocation = (id, name) => put(`locations/${id}`, { name: S(name), address: S(''), active: { booleanValue: true }, createdAt: { timestampValue: new Date().toISOString() } });
const assign = (id, worker, locationId, locationName, status = 'assigned') =>
  put(`jobs/${id}`, {
    locationId: S(locationId), locationName: S(locationName), locationAddress: S(''),
    workerId: S(worker.uid), workerName: S(worker.label), status: S(status),
    createdAt: { timestampValue: new Date().toISOString() },
  });

await putLocation('loc-a', 'Γραφεία Αθηνάς');
await putLocation('loc-b', 'Αποθήκη Πειραιά');
await putLocation('loc-c', 'Κεντρικά Γραφεία');
// Η Μαρία έχει ένα νέο έργο. Ο Νίκος και ο Διαχειριστής έχουν δικά τους ανατεθειμένα: δεν πρέπει να μετρούν στη Μαρία,
// και ο Διαχειριστής δεν πρέπει να δει τίποτα.
await assign('job-a', { uid: maria.uid, label: 'Μαρία' }, 'loc-a', 'Γραφεία Αθηνάς');
await assign('job-nikos', { uid: nikos.uid, label: 'Νίκος' }, 'loc-c', 'Κεντρικά Γραφεία');
await assign('job-admin', { uid: admin.uid, label: 'Διαχειριστής' }, 'loc-b', 'Αποθήκη Πειραιά');

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const nav = (page, name) => page.locator('nav button', { hasText: name });
const login = async (page, name, code) => {
  await page.goto(APP);
  await fillLogin(page, name, code);
  await nav(page, 'Απόθεμα').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
};
const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const badge = (page) => page.locator('[data-new-jobs-badge]');
const banner = (page) => page.locator('[data-new-job-banner]');
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
const seenKey = (uid) => `stocktracer_job_seen_v1_${uid}`;
const stored = (page, uid) => page.evaluate((k) => localStorage.getItem(k), seenKey(uid));
const storedIds = async (page, uid) => JSON.parse((await stored(page, uid)) ?? '[]').sort();

const worker = await phone();
const boss = await phone();
await login(worker, 'Μαρία', '1111');
await login(boss, 'Διαχειριστής', '9999');

// ── 1. Ένα νέο έργο: badge + banner ──
check('1. Badge «1» στην καρτέλα Εργασίες', await waitFor(async () => (await badge(worker).count()) === 1 && (await badge(worker).innerText()).trim() === '1'));
check('Banner «Νέο έργο: Γραφεία Αθηνάς»', (await banner(worker).count()) === 1 && /Νέο έργο: Γραφεία Αθηνάς/.test(await banner(worker).innerText()));
check('Το έργο άλλου εργάτη δεν μετρά (ούτε φαίνεται)', !/Κεντρικά Γραφεία/.test(await banner(worker).innerText()));
check('Κουμπί «Άνοιγμα» ≥ 48px', (await banner(worker).getByRole('button', { name: 'Άνοιγμα' }).boundingBox()).height >= 48);
check('360px: χωρίς οριζόντια κύλιση (Απόθεμα με banner)', (await overflow(worker)) <= 0, `+${await overflow(worker)}px`);
await shot(worker, '300-worker-banner');
await worker.screenshot({ path: path.join(OUT, '301-worker-banner-viewport.png') });

// ── 2. Ο Διαχειριστής δεν βλέπει τίποτα ──
await boss.waitForTimeout(500);
check('2. Διαχειριστής: ούτε badge ούτε banner (έχει ο ίδιος ανατεθειμένο έργο)', (await badge(boss).count()) === 0 && (await banner(boss).count()) === 0);
await nav(boss, 'Εργασίες').click();
await boss.waitForTimeout(500);
check('Διαχειριστής: ούτε «Νέο · Ανατέθηκε» στη λίστα έργων', (await boss.locator('[data-new-job]').count()) === 0);
check('Διαχειριστής: τίποτα στο localStorage', (await stored(boss, admin.uid)) === null);

// ── 3. «Άνοιγμα» → στο σωστό έργο, και «είδα» ──
await banner(worker).getByRole('button', { name: 'Άνοιγμα' }).click();
await worker.locator('#job-project').waitFor({ timeout: 10000 });
check('3. «Άνοιγμα» ανοίγει τις Εργασίες στο σωστό έργο', (await worker.locator('#job-project').inputValue()) === 'Γραφεία Αθηνάς');
check('Το badge έφυγε (0)', await waitFor(async () => (await badge(worker).count()) === 0));
check('Σημειώθηκε «είδα» τοπικά', (await storedIds(worker, maria.uid)).join() === 'job-a');
await worker.screenshot({ path: path.join(OUT, '302-worker-opened.png') });
await nav(worker, 'Απόθεμα').click();
await worker.waitForTimeout(300);
check('Το banner έφυγε από το Απόθεμα', (await banner(worker).count()) === 0);

// ── 4. Reload: μένει 0 ──
await worker.reload();
await nav(worker, 'Απόθεμα').waitFor({ timeout: 15000 });
await worker.waitForTimeout(2000);
check('4. Μετά το reload: badge 0 και χωρίς banner', (await badge(worker).count()) === 0 && (await banner(worker).count()) === 0);

// ── 5. Καθαρισμός: ids που δεν είναι πια ανατεθειμένες φεύγουν ──
await worker.evaluate((k) => localStorage.setItem(k, JSON.stringify(['job-a', 'job-fantasma'])), seenKey(maria.uid));
await worker.reload();
await nav(worker, 'Απόθεμα').waitFor({ timeout: 15000 });
check('5. Id που δεν υπάρχει σβήνεται, το υπαρκτό μένει', await waitFor(async () => (await storedIds(worker, maria.uid)).join() === 'job-a'), (await stored(worker, maria.uid)) ?? 'κενό');

// ── 6. Δύο νέα έργα ζωντανά: «N νέα έργα», και το άνοιγμα της καρτέλας δεν τα σημαίνει ──
await assign('job-b', { uid: maria.uid, label: 'Μαρία' }, 'loc-b', 'Αποθήκη Πειραιά');
await assign('job-c', { uid: maria.uid, label: 'Μαρία' }, 'loc-c', 'Κεντρικά Γραφεία');
check('6. Banner «2 νέα έργα» και badge «2»', await waitFor(async () => (await banner(worker).count()) === 1 && /2 νέα έργα/.test(await banner(worker).innerText()) && (await badge(worker).innerText()) === '2'));
check('Το banner γράφει τα ονόματα', /Αποθήκη Πειραιά/.test(await banner(worker).innerText()) && /Κεντρικά Γραφεία/.test(await banner(worker).innerText()));
check('360px: χωρίς οριζόντια κύλιση (banner 2 έργων)', (await overflow(worker)) <= 0, `+${await overflow(worker)}px`);
await shot(worker, '303-worker-banner-two');
await banner(worker).getByRole('button', { name: 'Άνοιγμα' }).click();
await worker.waitForTimeout(600);
check('«Άνοιγμα» με 2: λίστα έργων χωρίς επιλεγμένο', (await worker.locator('#job-project').inputValue()) === '' && (await worker.locator('[data-new-job]').count()) === 2);
check('Το είδα της καρτέλας δεν σημαίνει τίποτα: badge ακόμη «2»', (await badge(worker).innerText()) === '2');
check('Η κάρτα γράφει «Νέο · Ανατέθηκε»', /Νέο · Ανατέθηκε/.test(await worker.locator('[data-new-job]').first().innerText()));
check('360px: χωρίς οριζόντια κύλιση (λίστα έργων)', (await overflow(worker)) <= 0, `+${await overflow(worker)}px`);
await shot(worker, '304-worker-project-list');

// ── 7. Άνοιγμα συγκεκριμένου έργου: σημαίνεται μόνο εκείνο ──
await worker.getByRole('radio', { name: /Αποθήκη Πειραιά/ }).click();
await worker.locator('#job-project').waitFor();
check('7. Badge «1» μετά το άνοιγμα του ενός', await waitFor(async () => (await badge(worker).innerText()) === '1'));
check('«Είδα» μόνο το έργο που άνοιξε (και το παλιό)', (await storedIds(worker, maria.uid)).join() === 'job-a,job-b');
await nav(worker, 'Απόθεμα').click();
check('Το banner δείχνει το άλλο: «Νέο έργο: Κεντρικά Γραφεία»', await waitFor(async () => /Νέο έργο: Κεντρικά Γραφεία/.test(await banner(worker).innerText().catch(() => ''))));
await banner(worker).getByRole('button', { name: 'Άνοιγμα' }).click();
await worker.locator('#job-project').waitFor();
check('«Άνοιγμα» στο σωστό (άλλο) έργο', (await worker.locator('#job-project').inputValue()) === 'Κεντρικά Γραφεία');
check('Badge 0 και όλα τα έργα «είδα»', await waitFor(async () => (await badge(worker).count()) === 0));

// ── 8. Η εργασία φεύγει από assigned: δεν μετρά, και καθαρίζεται ──
await assign('job-d', { uid: maria.uid, label: 'Μαρία' }, 'loc-a', 'Γραφεία Αθηνάς');
await assign('job-e', { uid: maria.uid, label: 'Μαρία' }, 'loc-b', 'Αποθήκη Πειραιά');
check('8. Δύο νέες εργασίες → badge «2»', await waitFor(async () => (await badge(worker).count()) === 1 && (await badge(worker).innerText()) === '2'));
await patch('jobs/job-d', { status: S('in_progress') });
check('Εργασία που ξεκίνησε δεν μετρά πια νέα (badge «1»)', await waitFor(async () => (await badge(worker).innerText().catch(() => '')) === '1'));
await fetch(`${FS}/jobs/job-e`, { method: 'DELETE', headers: OWNER });
check('Εργασία που διαγράφηκε δεν μετρά πια νέα (badge 0)', await waitFor(async () => (await badge(worker).count()) === 0));
await patch('jobs/job-b', { status: S('submitted') });
check('Καθαρίζονται τα ids όσων έφυγαν από assigned (το job-b υποβλήθηκε· μένουν τα ακόμη ανατεθειμένα job-a, job-c)', await waitFor(async () => (await storedIds(worker, maria.uid)).join() === 'job-a,job-c'), (await stored(worker, maria.uid)) ?? 'κενό');

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
process.exit(failures === 0 ? 0 : 1);
