// Αφαίρεση από τη λίστα «Προς παραγγελία» (360px): ένα είδος, Αναίρεση, μαζικά, νέα αναφορά, server.
import { provision } from '../provision.mjs';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const FS = 'http://127.0.0.1:8180/v1/projects/demo-stocktracer/databases/(default)/documents';
const DOCS = 'projects/demo-stocktracer/databases/(default)/documents';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'remove-order.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });

const call = async (name, data, token) => (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();
const signIn = async (t) => (await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, returnSecureToken: true }) })).json()).idToken;
const ensureUser = async (label, code) => {
  let r = await call('loginWithCode', { label, code });
  if (r.error) r = await provision(label, code);
  return signIn(r.result.token);
};
const getDoc = async (p) => (await (await fetch(`${FS}/${p}`, { headers: OWNER })).json()).fields || {};

await ensureUser('Διαχειριστής', '9999');
const workerToken = await ensureUser('Μαρία', '1111');
const workerUid = JSON.parse(Buffer.from(workerToken.split('.')[1], 'base64url').toString()).user_id;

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
  await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
  await page.locator('#login-name').fill(name);
  for (const d of code) await page.getByRole('button', { name: d, exact: true }).click();
  await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
};
const row = (page, name) => page.locator('div.group', { has: page.getByText(name, { exact: true }) });
const toastLoc = (page, text) => page.locator('[role="status"]', { hasText: text }).first();
const toast = (page, text) => toastLoc(page, text).waitFor({ timeout: 10000 }).then(() => true, () => false);
const noOverflow = async (page, name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${name}: χωρίς οριζόντια κύλιση στα 360px`, over <= 0, over > 0 ? `+${over}px` : '');
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.panel button, .panel input')]
      .filter((el) => { const r = el.getBoundingClientRect(); const p = el.closest('.panel').getBoundingClientRect(); return r.width > 0 && (r.right > p.right + 0.5 || r.left < p.left - 0.5); })
      .map((el) => (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 25))
  );
  check(`${name}: κανένα κουμπί δεν κόβεται`, clipped.length === 0, clipped.join(', '));
};

const worker = await phone();
const admin = await phone();
await login(worker, 'Μαρία', '1111');
await login(admin, 'Διαχειριστής', '9999');
await worker.getByRole('button', { name: 'Όλα', exact: true }).first().click();

// Η Μαρία δηλώνει 4 είδη.
const REPORTS = [['Υγρό τζαμιών', 'Τελείωσε'], ['Χαρτί υγείας', 'Λίγο έμεινε'], ['Κρεμοσάπουνο', 'Τελείωσε'], ['Σακούλες ανακύκλωσης', 'Λίγο έμεινε']];
for (const [name, label] of REPORTS) {
  await row(worker, name).getByRole('button', { name: label, exact: true }).click();
  await toast(worker, `${name}: ${label}`);
}
await worker.waitForTimeout(1500);

const ordersTab = admin.locator('nav button', { hasText: 'Παραγγελία' });
const tabCount = async () => Number(((await ordersTab.innerText()).match(/\d+/) || ['0'])[0]);
const toOrder = admin.locator('section', { hasText: 'Προς παραγγελία' });
const orderRow = (name) => toOrder.locator('.divide-y > div', { has: admin.getByText(name, { exact: true }) });
await ordersTab.click();
await toOrder.waitFor();
check('Αφετηρία: 4 είδη προς παραγγελία, καρτέλα «4»', (await toOrder.locator('.divide-y > div').count()) === 4 && (await tabCount()) === 4);

const before = await getDoc('items/ui-5'); // Υγρό τζαμιών
await orderRow('Υγρό τζαμιών').locator('input[type="number"]').fill('7');
const removeBtn = orderRow('Υγρό τζαμιών').getByRole('button', { name: /^Αφαίρεση/ });
const orderBtn = orderRow('Υγρό τζαμιών').getByRole('button', { name: 'Παραγγέλθηκε' });
check('Κουμπί «Αφαίρεση» (κάδος) δίπλα στο «Παραγγέλθηκε», με κείμενο', (await removeBtn.innerText()).includes('Αφαίρεση') && (await removeBtn.locator('svg').count()) === 1);
const [rb, ob] = [await removeBtn.boundingBox(), await orderBtn.boundingBox()];
check('…στην ίδια γραμμή, αριστερά του, 44px', Math.abs(rb.y - ob.y) < 2 && rb.x < ob.x && rb.height >= 44, `${Math.round(rb.height)}px`);
check('…πιο διακριτικό (χωρίς περίγραμμα)', await removeBtn.evaluate((el) => getComputedStyle(el).borderTopWidth === '0px') && await orderBtn.evaluate((el) => getComputedStyle(el).borderTopWidth !== '0px'));
const unitBox = await orderRow('Υγρό τζαμιών').getByText('τεμ.', { exact: true }).boundingBox();
check('Η μονάδα («τεμ.») φαίνεται δίπλα στην ποσότητα', Boolean(unitBox && unitBox.width > 10), unitBox ? `${Math.round(unitBox.width)}px` : 'κρυφή');
await noOverflow(admin, '60-orders-remove-buttons');

// 1. Αφαίρεση ενός
await removeBtn.click();
check('1. Toast «Αφαιρέθηκε από την παραγγελία» με «Αναίρεση»', (await toast(admin, 'Αφαιρέθηκε από την παραγγελία')) && (await toastLoc(admin, 'Αφαιρέθηκε από την παραγγελία').getByRole('button', { name: 'Αναίρεση' }).count()) === 1);
check('…φεύγει αμέσως από τη λίστα', (await orderRow('Υγρό τζαμιών').count()) === 0);
check('…η καρτέλα μειώνεται κατά 1 (4 → 3)', (await tabCount()) === 3);
await admin.waitForTimeout(1200);
const after = await getDoc('items/ui-5');
check('…στον server: κατάσταση «καμία», χωρίς «Το δήλωσε»', after.status?.stringValue === 'none' && !after.statusBy && !after.statusReportId);
check('…το είδος ΔΕΝ διαγράφηκε: ίδια ποσότητα, κατηγορία, τοποθεσία, όριο', after.name?.stringValue === 'Υγρό τζαμιών' && after.quantity?.integerValue === before.quantity?.integerValue && after.category?.stringValue === before.category?.stringValue && after.location?.stringValue === before.location?.stringValue && after.minQuantity?.integerValue === before.minQuantity?.integerValue);
await worker.waitForTimeout(500);
check('…στο Απόθεμα (Εργάτη) χωρίς ένδειξη, ζωντανά', !/Εξαντλήθηκε|Το δήλωσε/.test(await row(worker, 'Υγρό τζαμιών').innerText()));
check('…και η μπάρα ελλείψεων δείχνει 3', /3 είδη σε έλλειψη/.test(await worker.locator('main').innerText()));

// 2. Αναίρεση
await toastLoc(admin, 'Αφαιρέθηκε από την παραγγελία').getByRole('button', { name: 'Αναίρεση' }).click();
check('2. «Η αφαίρεση αναιρέθηκε»', await toast(admin, 'Η αφαίρεση αναιρέθηκε'));
check('…επιστρέφει στη λίστα, καρτέλα ξανά 4', (await orderRow('Υγρό τζαμιών').count()) === 1 && (await tabCount()) === 4);
check('…με την ίδια ποσότητα παραγγελίας (7)', (await orderRow('Υγρό τζαμιών').locator('input[type="number"]').inputValue()) === '7');
check('…και την ίδια κατάσταση («Τελείωσε»)', /Τελείωσε/.test(await orderRow('Υγρό τζαμιών').innerText()));
await admin.waitForTimeout(1200);
const restored = await getDoc('items/ui-5');
check('…στον server: ίδια κατάσταση, «Το δήλωσε» και ώρα αναφοράς', restored.status?.stringValue === before.status?.stringValue && restored.statusBy?.stringValue === before.statusBy?.stringValue && restored.statusReportId?.stringValue === before.statusReportId?.stringValue && Math.abs(Date.parse(restored.statusAt?.timestampValue) - Date.parse(before.statusAt?.timestampValue)) < 1000, `${before.statusAt?.timestampValue} → ${restored.statusAt?.timestampValue}`);
await worker.waitForTimeout(500);
check('…ο Εργάτης βλέπει ξανά «Το δήλωσε: Μαρία»', /Το δήλωσε: Μαρία/.test(await row(worker, 'Υγρό τζαμιών').innerText()));

// 3. Μαζική αφαίρεση 3 επιλεγμένων + Αναίρεση
await admin.waitForTimeout(5500);
for (const name of ['Υγρό τζαμιών', 'Χαρτί υγείας', 'Κρεμοσάπουνο']) {
  await orderRow(name).getByRole('button', { name: new RegExp(`^Επιλογή`) }).click();
}
const bulkRemove = admin.getByRole('button', { name: 'Αφαίρεση επιλεγμένων' });
check('3. Με επιλογή: «Αφαίρεση επιλεγμένων» δίπλα στο «Παραγγέλθηκαν (3)»', (await bulkRemove.count()) === 1 && (await admin.getByRole('button', { name: /Παραγγέλθηκαν \(3\)/ }).count()) === 1);
const iconBox = await bulkRemove.locator('svg').boundingBox();
const textFits = await bulkRemove.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
check('…με τον κάδο και όλο το κείμενο ορατά', Boolean(iconBox && iconBox.width > 10) && textFits);
await noOverflow(admin, '61-orders-bulk-remove');
await bulkRemove.click();
check('…toast για 3 είδη', await toast(admin, 'Αφαιρέθηκαν από την παραγγελία (3)'));
check('…μένει 1 είδος, καρτέλα «1»', (await toOrder.locator('.divide-y > div').count()) === 1 && (await tabCount()) === 1);
await admin.waitForTimeout(800);
await toastLoc(admin, 'Αφαιρέθηκαν από την παραγγελία (3)').getByRole('button', { name: 'Αναίρεση' }).click();
check('…η Αναίρεση τα επαναφέρει όλα (4, καρτέλα «4»)', (await toast(admin, 'Η αφαίρεση αναιρέθηκε')) && (await toOrder.locator('.divide-y > div').count()) === 4 && (await tabCount()) === 4);
await admin.waitForTimeout(1500);
const statuses = await Promise.all(['ui-5', 'ui-3', 'ui-8'].map(async (id) => (await getDoc(`items/${id}`)).status?.stringValue));
check('…και στον server', statuses.join(',') === 'out,low,out', statuses.join(','));

// 4. Αφαιρεμένο είδος → νέα αναφορά από Εργάτη
await admin.waitForTimeout(5500);
await orderRow('Χαρτί υγείας').getByRole('button', { name: /^Αφαίρεση/ }).click();
await toast(admin, 'Αφαιρέθηκε από την παραγγελία');
await admin.waitForTimeout(800);
await row(worker, 'Χαρτί υγείας').getByRole('button', { name: 'Τελείωσε', exact: true }).click();
check('4. Ο Εργάτης δηλώνει ξανά το αφαιρεμένο είδος', await toast(worker, 'Χαρτί υγείας: Τελείωσε'));
await admin.waitForTimeout(1500);
check('…και επανέρχεται στη λίστα ως νέα αναφορά', (await orderRow('Χαρτί υγείας').count()) === 1 && /Τελείωσε/.test(await orderRow('Χαρτί υγείας').innerText()));
await toastLoc(admin, 'Αφαιρέθηκε από την παραγγελία').getByRole('button', { name: 'Αναίρεση' }).click().catch(() => undefined);
check('…η παλιά «Αναίρεση» δεν πατάει τη νέα αναφορά', /Τελείωσε/.test(await orderRow('Χαρτί υγείας').innerText()) && (await getDoc('items/ui-3')).status?.stringValue === 'out');

// 5. Εργάτης: αφαίρεση με απευθείας κλήση στο API
{
  const auth = { Authorization: `Bearer ${workerToken}`, 'Content-Type': 'application/json' };
  const r1 = await fetch(`${FS}/items/ui-8?updateMask.fieldPaths=status&updateMask.fieldPaths=statusBy&updateMask.fieldPaths=statusAt&updateMask.fieldPaths=statusReportId`, { method: 'PATCH', headers: auth, body: JSON.stringify({ fields: { status: { stringValue: 'none' } } }) });
  check('5. Εργάτης: κατάσταση → «καμία» (αφαίρεση) → 403', r1.status === 403, `HTTP ${r1.status}`);
  const movId = `test-remove-${Date.now()}`;
  const r2 = await fetch(`${FS}:commit`, { method: 'POST', headers: auth, body: JSON.stringify({ writes: [
    { update: { name: `${DOCS}/items/ui-8`, fields: { status: { stringValue: 'none' } } }, updateMask: { fieldPaths: ['status', 'statusBy', 'statusAt', 'statusReportId'] } },
    { update: { name: `${DOCS}/movements/${movId}`, fields: { itemId: { stringValue: 'ui-8' }, type: { stringValue: 'αφαίρεση' }, userId: { stringValue: workerUid } } } },
  ] }) });
  check('Εργάτης: αφαίρεση όπως ο client (είδος + κίνηση «αφαίρεση») → 403', r2.status === 403, `HTTP ${r2.status}`);
  check('…το είδος έμεινε δηλωμένο', (await getDoc('items/ui-8')).status?.stringValue === 'out');
}

// Είδη που αναμένουν παραλαβή: χωρίς «Αφαίρεση»
await orderRow('Σακούλες ανακύκλωσης').getByRole('button', { name: 'Παραγγέλθηκε' }).click();
await admin.waitForTimeout(1000);
const awaiting = admin.locator('section', { hasText: 'Αναμένεται παραλαβή' });
check('«Αναμένεται παραλαβή»: χωρίς «Αφαίρεση», μόνο «Παρελήφθη»', (await awaiting.getByRole('button', { name: /Αφαίρεση/ }).count()) === 0 && (await awaiting.getByRole('button', { name: 'Παρελήφθη' }).count()) === 1);

// Ιστορικό
await admin.locator('nav button', { hasText: 'Ιστορικό' }).click();
await admin.getByRole('button', { name: 'Παραγγελίες', exact: true }).click();
await admin.waitForTimeout(500);
const lines = (await admin.locator('section .divide-y > div').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
const removals = lines.filter((l) => /^Αφαιρέθηκε/.test(l));
check('Ιστορικό (φίλτρο «Παραγγελίες»): 5 αφαιρέσεις', removals.length === 5, `${removals.length}`);
check('…με χρήστη, ώρα και προηγούμενη κατάσταση', removals.every((l) => /Διαχειριστής/.test(l) && /Ήταν: (Τελείωσε|Λίγο έμεινε) — Μαρία/.test(l) && /\d\d\/\d\d \d\d:\d\d/.test(l)), removals[0]);
check('…όσες αναιρέθηκαν σημειώνονται «Αναιρέθηκε» (4)', removals.filter((l) => /Αναιρέθηκε/.test(l)).length === 4);
await noOverflow(admin, '62-history-removals');

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
