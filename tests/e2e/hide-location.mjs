// Απόθεμα χωρίς τοποθεσία (360px) — δοκιμαστικοί emulators (8180/9199/5101/5273).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { provision } from './provision.mjs';
import path from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const FS = 'http://127.0.0.1:8180/v1/projects/demo-stocktracer/databases/(default)/documents';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'hide-location.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });

const call = async (name, data) => (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) })).json();
for (const [label, code] of [['Διαχειριστής', '9999'], ['Μαρία', '1111']]) {
  if ((await call('loginWithCode', { label, code })).error) await provision(label, code);
}
const listItems = async () => (await (await fetch(`${FS}/items?pageSize=300`, { headers: OWNER })).json()).documents || [];
const setLocation = (id, location) => fetch(`${FS}/items/${id}?updateMask.fieldPaths=location`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { location: { stringValue: location } } }) });
// Όλα τα είδη στην ίδια τοποθεσία (όπως τα δεδομένα του πελάτη).
for (const d of await listItems()) await setLocation(d.name.split('/').pop(), 'Κεντρική αποθήκη');

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const login = async (page, name, code) => {
  await page.goto(APP);
  await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
  await page.locator('#login-name').fill(name);
  for (const d of code) await page.getByRole('button', { name: d, exact: true }).click();
  await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
};
const row = (page, name) => page.locator('div.group', { has: page.getByText(name, { exact: true }) });
const identity = (page, name) => row(page, name).locator('button.text-left');
const toast = (page, text) => page.locator('[role="status"]', { hasText: text }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const download = async (page, trigger) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  return (await readFile(await dl.path(), 'utf8')).replace(/^\uFEFF/, '');
};

const worker = await phone();
const admin = await phone();
await login(worker, 'Μαρία', '1111');
await login(admin, 'Διαχειριστής', '9999');
await worker.getByRole('button', { name: 'Όλα', exact: true }).first().click();
await admin.getByRole('button', { name: 'Όλα', exact: true }).first().click();

// 1. Καμία τοποθεσία στη λίστα
check('1. Κανένα είδος δεν γράφει «Κεντρική αποθήκη»', !/Κεντρική αποθήκη/.test(await worker.locator('main').innerText()));
const plain = (await identity(worker, 'Κουβάς με στίφτη').innerText()).trim();
check('Είδος χωρίς αναφορά: μόνο το όνομα, χωρίς κενή γραμμή', plain === 'Κουβάς με στίφτη' && (await identity(worker, 'Κουβάς με στίφτη').locator(':scope > *').count()) === 1, JSON.stringify(plain));
const nameH = await identity(worker, 'Κουβάς με στίφτη').boundingBox();
check('…ύψος μίας γραμμής', nameH.height <= 26, `${Math.round(nameH.height)}px`);

// 2. Αναφορές: ένδειξη + χρώμα + «Το δήλωσε»
await row(worker, 'Υγρό τζαμιών').getByRole('button', { name: 'Τελείωσε', exact: true }).click();
await toast(worker, 'Υγρό τζαμιών: Τελείωσε');
await row(worker, 'Χαρτί υγείας').getByRole('button', { name: 'Λίγο έμεινε', exact: true }).click();
await toast(worker, 'Χαρτί υγείας: Λίγο έμεινε');
await worker.waitForTimeout(1500);
const lines = async (name) => (await identity(worker, name).innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
const outLines = await lines('Υγρό τζαμιών');
const lowLines = await lines('Χαρτί υγείας');
check('2. «Τελείωσε»: όνομα / «Εξαντλήθηκε» / «Το δήλωσε: Μαρία, …»', outLines[0] === 'Υγρό τζαμιών' && outLines[1] === 'Εξαντλήθηκε' && /^Το δήλωσε: Μαρία, σήμερα \d\d:\d\d$/.test(outLines[2] || ''), outLines.join(' | '));
check('«Λίγο έμεινε»: όνομα / «Έλλειψη» / «Το δήλωσε: Μαρία, …»', lowLines[0] === 'Χαρτί υγείας' && lowLines[1] === 'Έλλειψη' && /^Το δήλωσε: Μαρία/.test(lowLines[2] || ''), lowLines.join(' | '));
check('Χωρίς την τελεία «·»', !/·/.test(outLines.join(' ')) && !/·/.test(lowLines.join(' ')));
check('Χρώματα ενδείξεων: κόκκινο / πορτοκαλί', (await identity(worker, 'Υγρό τζαμιών').getByText('Εξαντλήθηκε').getAttribute('class')).includes('text-danger') && (await identity(worker, 'Χαρτί υγείας').getByText('Έλλειψη').getAttribute('class')).includes('text-warn'));
check('Χρωματιστό ενεργό κουμπί', (await row(worker, 'Υγρό τζαμιών').getByRole('button', { name: 'Τελείωσε', exact: true }).getAttribute('class')).includes('text-danger') && (await row(worker, 'Χαρτί υγείας').getByRole('button', { name: 'Λίγο έμεινε', exact: true }).getAttribute('class')).includes('text-warn'));
// Επικαλύψεις στα 360px: πληροφορίες πάνω από τα κουμπιά, χωρίς οριζόντια κύλιση.
const overlaps = await worker.evaluate(() => [...document.querySelectorAll('div.group')].filter((g) => g.querySelector('button.text-left')).filter((g) => {
  const info = g.querySelector('button.text-left').getBoundingClientRect();
  const buttons = [...g.querySelectorAll('button')].filter((b) => /Λίγο έμεινε|Τελείωσε|Αναφορά βλάβης|Βλάβη/.test(b.textContent));
  return buttons.some((b) => { const r = b.getBoundingClientRect(); return r.top < info.bottom - 0.5; });
}).length);
check('Στο κινητό: πληροφορίες και κουμπιά χωρίς επικάλυψη', overlaps === 0, `${overlaps}`);
check('Χωρίς οριζόντια κύλιση σελίδας', (await worker.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
await worker.screenshot({ path: path.join(OUT, '80-stock-no-location.png') });

// 3. Φίλτρα και λίστα παραγγελίας
await worker.getByRole('button', { name: /Λίγο έμεινε\s*1/ }).click();
await worker.waitForTimeout(400);
check('3. Φίλτρο «Λίγο έμεινε»: μόνο το «Χαρτί υγείας»', (await worker.locator('section.panel div.group').count()) === 1 && (await row(worker, 'Χαρτί υγείας').count()) === 1);
await worker.getByRole('button', { name: /Τελείωσε\s*1/ }).click();
await worker.waitForTimeout(400);
check('Φίλτρο «Τελείωσε»: μόνο το «Υγρό τζαμιών»', (await worker.locator('section.panel div.group').count()) === 1 && (await row(worker, 'Υγρό τζαμιών').count()) === 1);
await admin.locator('nav button', { hasText: 'Παραγγελία' }).click();
const toOrder = admin.locator('section', { hasText: 'Προς παραγγελία' });
await toOrder.waitFor();
check('Λίστα παραγγελίας: τα 2 δηλωμένα, χωρίς τοποθεσία', (await toOrder.locator('.divide-y > div').count()) === 2 && !/Κεντρική αποθήκη/.test(await toOrder.innerText()));
const csv1 = await download(admin, () => admin.getByRole('button', { name: 'CSV' }).click());
check('CSV παραγγελίας χωρίς στήλη «Τοποθεσία»', !/Τοποθεσία|Κεντρική αποθήκη/.test(csv1) && /Υγρό τζαμιών/.test(csv1), csv1.split('\r\n')[0]);

// 4. Νέο είδος και εισαγωγή χωρίς τοποθεσία
await admin.locator('nav button', { hasText: 'Απόθεμα' }).click();
await admin.locator('button[aria-label="Προσθήκη νέου είδους"]').click();
await admin.locator('#item-kind').waitFor();
check('4. Φόρμα νέου είδους: χωρίς πεδίο «Τοποθεσία»', (await admin.locator('.animate-sheet').getByText('Τοποθεσία', { exact: true }).count()) === 0);
await admin.getByPlaceholder('π.χ. Χλωρίνη Ultra 4L').fill('Δοκιμή χωρίς τοποθεσία');
await admin.getByRole('button', { name: 'Προσθήκη', exact: true }).click();
check('…το είδος προστίθεται', await toast(admin, 'Το είδος προστέθηκε'));
await admin.waitForTimeout(1000);
const created = (await listItems()).find((d) => d.fields.name?.stringValue === 'Δοκιμή χωρίς τοποθεσία');
check('…με την προεπιλεγμένη τοποθεσία στη βάση', created?.fields.location?.stringValue === 'Κεντρική αποθήκη');

await admin.getByRole('button', { name: /Εισαγωγή/ }).first().click();
const template = await download(admin, () => admin.getByRole('button', { name: 'Λήψη προτύπου CSV' }).click());
check('Πρότυπο εισαγωγής χωρίς «Τοποθεσία»', !/Τοποθεσία/.test(template) && /Όνομα;Κατηγορία/.test(template), template.trim());
const csvPath = path.join(HERE, 'import-no-location.csv');
await writeFile(csvPath, '\uFEFFΌνομα;Κατηγορία;Ποσότητα\r\nΕισαγωγή Α;Υγρά;3\r\nΕισαγωγή Β;Υγρά;0\r\n', 'utf8');
await admin.locator('input[type="file"]').setInputFiles(csvPath);
await admin.waitForTimeout(800);
await admin.getByRole('button', { name: 'Εισαγωγή 2 ειδών' }).click();
check('Εισαγωγή CSV χωρίς στήλη τοποθεσίας', await toast(admin, 'Εισήχθησαν 2 είδη'));
await admin.waitForTimeout(1000);
const imported = (await listItems()).filter((d) => /^Εισαγωγή [ΑΒ]$/.test(d.fields.name?.stringValue));
check('…με την προεπιλεγμένη τοποθεσία', imported.length === 2 && imported.every((d) => d.fields.location?.stringValue === 'Κεντρική αποθήκη'));

// Δεύτερη τοποθεσία → εμφανίζεται στις φόρμες/CSV, όχι στη λίστα
await setLocation('ui-0', 'Φορτηγάκι 1');
await admin.waitForTimeout(1500);
await admin.keyboard.press('Escape').catch(() => undefined);
await admin.goto(APP);
await admin.locator('nav button', { hasText: 'Απόθεμα' }).waitFor();
await admin.waitForTimeout(1500);
await admin.locator('button[aria-label="Προσθήκη νέου είδους"]').click();
await admin.locator('#item-kind').waitFor();
check('Με 2 τοποθεσίες: η φόρμα ξαναδείχνει «Τοποθεσία»', (await admin.locator('.animate-sheet').getByText('Τοποθεσία', { exact: true }).count()) === 1);
await admin.locator('.animate-sheet button[aria-label="Κλείσιμο"]').first().click();
check('…η λίστα όμως συνεχίζει χωρίς τοποθεσίες', !/Κεντρική αποθήκη|Φορτηγάκι 1/.test(await admin.locator('main').innerText()));
await admin.locator('nav button', { hasText: 'Παραγγελία' }).click();
await admin.locator('section', { hasText: 'Προς παραγγελία' }).waitFor();
const csv2 = await download(admin, () => admin.getByRole('button', { name: 'CSV' }).click());
check('…και το CSV ξαναέχει «Τοποθεσία»', /Τοποθεσία/.test(csv2.split('\r\n')[0]));
await setLocation('ui-0', 'Κεντρική αποθήκη');

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
