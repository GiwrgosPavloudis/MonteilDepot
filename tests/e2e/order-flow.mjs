// Πορεία έλλειψης από άκρη σε άκρη, με δύο κινητά (Εργάτης + Διαχειριστής) σε 360px:
// Δηλώθηκε → Παραγγέλθηκε → Παρελήφθη, + μαζική παραγγελία, + έλεγχος server.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { FS, ORG_CODE, fillOrg } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () =>
  writeFile(path.join(HERE, 'order-flow.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures += 1; await save(); process.exit(1); });

// ── Καθαρή αφετηρία: όλα τα είδη χωρίς κατάσταση/παραγγελία ──
const { documents = [] } = await (await fetch(`${FS}/items?pageSize=300`, { headers: OWNER })).json();
for (const d of documents) {
  const mask = ['status', 'statusBy', 'statusAt', 'orderedBy', 'orderedAt'].map((f) => `updateMask.fieldPaths=${f}`).join('&');
  await fetch(`http://127.0.0.1:8180/v1/${d.name}?${mask}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { status: { stringValue: 'none' } } }) });
}
const itemId = documents.find((d) => d.fields.name?.stringValue === 'Υγρό τζαμιών').name.split('/').pop();
// Και καθαρό ιστορικό για τα είδη της δοκιμής (μόνο στον emulator, με δικαιώματα owner).
{
  const { documents: movs = [] } = await (await fetch(`${FS}/movements?pageSize=500`, { headers: OWNER })).json();
  const testItems = new Set(['Υγρό τζαμιών', 'Χαρτί υγείας', 'Κρεμοσάπουνο']);
  for (const m of movs.filter((m) => testItems.has(m.fields.itemName?.stringValue))) {
    await fetch(`http://127.0.0.1:8180/v1/${m.name}`, { method: 'DELETE', headers: OWNER });
  }
}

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
  await fillOrg(page);
  await page.locator('#login-name').fill(name);
  for (const d of code) await page.getByRole('button', { name: d, exact: true }).click();
  await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
};
const row = (page, name) => page.locator('div.group', { has: page.getByText(name, { exact: true }) });
const toast = (page, text) => page.locator('[role="status"]', { hasText: text }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const noOverflow = async (page, name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${name}: χωρίς οριζόντια κύλιση στα 360px`, over <= 0, over > 0 ? `+${over}px` : '');
  // Κουμπιά/πεδία που κόβονται μέσα σε panel (overflow-hidden κρύβει το ξεχείλισμα).
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.panel button, .panel input')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const p = el.closest('.panel').getBoundingClientRect();
        return r.width > 0 && (r.right > p.right + 0.5 || r.left < p.left - 0.5);
      })
      .map((el) => (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 25))
  );
  check(`${name}: κανένα κουμπί δεν κόβεται`, clipped.length === 0, clipped.join(', '));
};

const worker = await phone();
const admin = await phone();
await login(worker, 'Μαρία', '1111');
await login(admin, 'Διαχειριστής', '9999');
await worker.getByRole('button', { name: 'Όλα', exact: true }).first().click();

// 1. Δήλωση (Εργάτης)
await row(worker, 'Υγρό τζαμιών').getByRole('button', { name: 'Τελείωσε', exact: true }).click();
check('1. Δηλώθηκε: η Μαρία πατά «Τελείωσε»', await toast(worker, 'Υγρό τζαμιών: Τελείωσε'));
await row(worker, 'Χαρτί υγείας').getByRole('button', { name: 'Λίγο έμεινε', exact: true }).click();
await worker.waitForTimeout(600);
await row(worker, 'Κρεμοσάπουνο').getByRole('button', { name: 'Τελείωσε', exact: true }).click();
await worker.waitForTimeout(1500);

// 2. Παραγγελία ανά είδος (Διαχειριστής)
await admin.locator('nav button', { hasText: 'Παραγγελία' }).click();
await admin.getByText('Προς παραγγελία', { exact: true }).waitFor();
const orderRow = (name) => admin.locator('div.space-y-2', { has: admin.getByText(name, { exact: true }) }).first();
check('Η λίστα δείχνει τα 3 δηλωμένα «Προς παραγγελία»', (await admin.locator('section', { hasText: 'Προς παραγγελία' }).locator('div.divide-y > div').count()) === 3);
await noOverflow(admin, '20-orders-to-order');
await orderRow('Υγρό τζαμιών').getByRole('button', { name: 'Παραγγέλθηκε' }).click();
check('2. Παραγγέλθηκε: ο Διαχειριστής το σημειώνει', await toast(admin, 'Παραγγέλθηκε: Υγρό τζαμιών'));
const awaitingText = await admin.locator('section', { hasText: 'Αναμένεται παραλαβή' }).innerText().catch(() => '');
check('…και μετακινείται στο «Αναμένεται παραλαβή»', /Υγρό τζαμιών/.test(awaitingText) && /Παραγγέλθηκε: Διαχειριστής/.test(awaitingText));

// 3. Ο Εργάτης βλέπει «Παραγγέλθηκε» και ανενεργά κουμπιά (ζωντανά, χωρίς ανανέωση)
await worker.waitForTimeout(1500);
const wRow = row(worker, 'Υγρό τζαμιών');
check('3. Ο Εργάτης βλέπει «Παραγγέλθηκε — αναμένεται παραλαβή»', (await wRow.getByText('Παραγγέλθηκε — αναμένεται παραλαβή').count()) === 1);
check('…με ανενεργά κουμπιά αναφοράς',
  (await wRow.getByRole('button', { name: 'Λίγο έμεινε', exact: true }).isDisabled()) &&
  (await wRow.getByRole('button', { name: 'Τελείωσε', exact: true }).isDisabled()));
await worker.screenshot({ path: path.join(OUT, '21-worker-ordered.png') });

// 3β. Ο server απορρίπτει αναφορά Εργάτη όσο εκκρεμεί η παραγγελία (παρακάμπτοντας το UI).
{
  const { result } = await (await fetch(`${FN}/loginWithCode`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { orgCode: ORG_CODE, label: 'Μαρία', code: '1111' } }) })).json();
  const { idToken } = await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: result.token, returnSecureToken: true }) })).json();
  const res = await fetch(`${FS}/items/${itemId}?updateMask.fieldPaths=status&updateMask.fieldPaths=statusBy`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { status: { stringValue: 'low' }, statusBy: { stringValue: 'Μαρία' } } }),
  });
  check('Server: αναφορά Εργάτη σε είδος που έχει παραγγελθεί απορρίπτεται', res.status === 403, `HTTP ${res.status}`);
  const res2 = await fetch(`${FS}/items/${itemId}?updateMask.fieldPaths=orderedBy`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { orderedBy: { stringValue: 'Μαρία' } } }),
  });
  check('Server: ο Εργάτης δεν μπορεί να σημειώσει «Παραγγέλθηκε»', res2.status === 403, `HTTP ${res2.status}`);
}

// 4. Μαζική παραγγελία των άλλων δύο
await admin.locator('section', { hasText: 'Προς παραγγελία' }).locator('button[aria-pressed]').first().click(); // επιλογή όλων
check('Μπάρα μαζικής παραγγελίας «Παραγγέλθηκαν (2)»', (await admin.getByRole('button', { name: /Παραγγέλθηκαν \(2\)/ }).count()) === 1);
await noOverflow(admin, '22-orders-bulk');
await admin.getByRole('button', { name: /Παραγγέλθηκαν \(2\)/ }).click();
check('Μαζικά: «Παραγγέλθηκαν 2 είδη»', await toast(admin, 'Παραγγέλθηκαν 2 είδη'));
await admin.waitForTimeout(800);
check('Όλα τα 3 στο «Αναμένεται παραλαβή», κανένα προς παραγγελία',
  (await admin.locator('section', { hasText: 'Αναμένεται παραλαβή' }).locator('div.divide-y > div').count()) === 3 &&
  (await admin.getByText('Προς παραγγελία', { exact: true }).count()) === 0);

// 5. Παραλαβή με 3 κλειστές συσκευασίες
await orderRow('Υγρό τζαμιών').getByRole('button', { name: 'Παρελήφθη' }).click();
await admin.getByLabel('Κλειστές συσκευασίες στην αποθήκη (προαιρετικό)').fill('3');
await noOverflow(admin, '23-orders-receiving');
await admin.getByRole('button', { name: 'Επιβεβαίωση παραλαβής' }).click();
check('5. Παρελήφθη (3 κλειστές συσκευασίες)', await toast(admin, 'Παρελήφθη: Υγρό τζαμιών'));
await admin.waitForTimeout(800);
check('…και το είδος φεύγει από τη λίστα παραγγελίας', (await admin.locator('main').getByText('Υγρό τζαμιών', { exact: true }).count()) === 0);
const badge = await admin.locator('nav button', { hasText: 'Παραγγελία' }).innerText();
check('Ο αριθμός της καρτέλας Παραγγελία μειώνεται σε 2', /2/.test(badge), badge.replace(/\s+/g, ' '));

// 6. Ο Εργάτης βλέπει το είδος ξανά χωρίς ένδειξη
await worker.waitForTimeout(1500);
const wText = await wRow.innerText();
check('6. Στον Εργάτη το είδος είναι ξανά χωρίς ένδειξη',
  !/Εξαντλήθηκε|Έλλειψη|Παραγγέλθηκε|Το δήλωσε/.test(wText), wText.replace(/\s+/g, ' ').slice(0, 80));
check('…και τα κουμπιά αναφοράς ξαναενεργοποιούνται',
  !(await wRow.getByRole('button', { name: 'Τελείωσε', exact: true }).isDisabled()) &&
  (await wRow.getByRole('button', { name: 'Τελείωσε', exact: true }).getAttribute('aria-pressed')) === 'false');
await wRow.locator('button.text-left').click();
const sheet = await worker.locator('.animate-sheet').innerText();
check('Το τρέχον απόθεμα έγινε 3 (κλειστές συσκευασίες)', /Τρέχον απόθεμα\s*3 τεμ\./.test(sheet));
await worker.screenshot({ path: path.join(OUT, '24-worker-received.png') });

// 7. Ιστορικό: τα 3 βήματα
await admin.locator('nav button', { hasText: 'Ιστορικό' }).click();
await admin.getByPlaceholder('Αναζήτηση σε κινήσεις ή χρήστες').fill('Υγρό τζαμιών');
await admin.waitForTimeout(500);
const lines = (await admin.locator('section .divide-y > div').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
const steps = lines.map((t) => (t.match(/^(Τελείωσε|Λίγο έμεινε|Παραγγέλθηκε|Παρελήφθη)/) || ['?'])[0]).reverse();
check('7. Ιστορικό: Τελείωσε → Παραγγέλθηκε → Παρελήφθη', steps.join(' → ') === 'Τελείωσε → Παραγγέλθηκε → Παρελήφθη', steps.join(' → '));
check('…με τον χρήστη κάθε βήματος και τις συσκευασίες',
  /Μαρία/.test(lines[2] || '') && /Διαχειριστής/.test(lines[1] || '') && /Κλειστές συσκευασίες στην αποθήκη: 3/.test(lines[0] || ''));
await noOverflow(admin, '25-history-steps');

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
