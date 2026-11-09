// Διαχωρισμός ρόλων στο UI (360px): αναφορά/αναίρεση με τα νέα rules, «Ακύρωση αναφοράς»,
// αλλαγή ρόλου, μπάρα ελλείψεων Εργάτη, αποσύνδεση διαγραμμένου χρήστη.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5173/';
const FN = 'http://127.0.0.1:5001/demo-stocktracer/europe-west1';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () => writeFile(path.join(HERE, 'roles2-ui.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });

const call = async (name, data, token) =>
  (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }) })).json();
const signIn = async (t) => (await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, returnSecureToken: true }) })).json()).idToken;

// Ο «Πέτρος» θα διαγραφεί από τον Διαχειριστή όσο είναι συνδεδεμένος.
const adminToken = await signIn((await call('loginWithCode', { label: 'Διαχειριστής', code: '9999' })).result.token);
await call('createAccessCode', { label: 'Πέτρος', code: '3333', role: 'worker' }, adminToken);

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
const toast = (page, text) => page.locator('[role="status"]', { hasText: text }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const toasts = async (page) => (await page.locator('[role="status"]').allInnerTexts()).join(' | ').replace(/\s+/g, ' ');
const noOverflow = async (page, name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${name}: χωρίς οριζόντια κύλιση στα 360px`, over <= 0, over > 0 ? `+${over}px` : '');
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.panel button, .panel input, .panel select, .animate-sheet button')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const p = (el.closest('.panel') || el.closest('.animate-sheet')).getBoundingClientRect();
        return r.width > 0 && (r.right > p.right + 0.5 || r.left < p.left - 0.5);
      })
      .map((el) => (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 25))
  );
  check(`${name}: κανένα κουμπί δεν κόβεται`, clipped.length === 0, clipped.join(', '));
};

const worker = await phone();
const admin = await phone();
const petros = await phone();
await login(worker, 'Μαρία', '1111');
await login(admin, 'Διαχειριστής', '9999');
await login(petros, 'Πέτρος', '3333');
await worker.getByRole('button', { name: 'Όλα', exact: true }).first().click();
await admin.getByRole('button', { name: 'Όλα', exact: true }).first().click();

// 1. Αναφορά + αναίρεση από το UI (ο client γράφει ό,τι ελέγχουν τα νέα rules)
const ITEM = 'Υγρό τζαμιών';
await row(worker, ITEM).getByRole('button', { name: 'Τελείωσε', exact: true }).click();
check('1. Εργάτης: «Τελείωσε» αποθηκεύεται (toast με ✓)', await toast(worker, `${ITEM}: Τελείωσε`), await toasts(worker));
await worker.locator('[role="status"]', { hasText: `${ITEM}: Τελείωσε` }).getByRole('button', { name: 'Αναίρεση' }).click();
check('…«Αναίρεση» μέσα σε 5" γίνεται δεκτή από τον server', await toast(worker, 'Η αναφορά αναιρέθηκε'), await toasts(worker));
await worker.waitForTimeout(1500);
check('…χωρίς σφάλμα αποθήκευσης', !/απέτυχε/.test(await toasts(worker)), await toasts(worker));
check('…και το είδος είναι ξανά χωρίς ένδειξη', !/Εξαντλήθηκε|Το δήλωσε/.test(await row(worker, ITEM).innerText()));
await worker.waitForTimeout(5500);
await row(worker, ITEM).getByRole('button', { name: 'Τελείωσε', exact: true }).click();
check('Νέα αναφορά «Τελείωσε» μετά την αναίρεση', await toast(worker, `${ITEM}: Τελείωσε`), await toasts(worker));
await worker.waitForTimeout(1500);

// 2. Μπάρα ελλείψεων: ο Εργάτης βλέπει το πλήθος, όχι τον σύνδεσμο
const strip = worker.getByText(/είδος σε έλλειψη|είδη σε έλλειψη/).first();
check('2. Εργάτης: βλέπει «x είδος σε έλλειψη»', (await strip.count()) === 1);
check('…χωρίς «Λίστα παραγγελίας» και χωρίς να είναι κουμπί', (await worker.getByText('Λίστα παραγγελίας').count()) === 0 && (await worker.locator('button', { hasText: /σε έλλειψη/ }).count()) === 0);
check('Διαχειριστής: η μπάρα οδηγεί στη Λίστα παραγγελίας', (await admin.locator('button', { hasText: /σε έλλειψη/ }).count()) === 1);
await noOverflow(worker, '40-worker-strip');

// 3. «Ακύρωση αναφοράς» από τον Διαχειριστή
await admin.waitForTimeout(1000);
await row(admin, ITEM).locator('button.text-left').click();
await admin.getByRole('button', { name: 'Ακύρωση αναφοράς' }).waitFor();
await noOverflow(admin, '41-sheet-cancel');
await admin.getByRole('button', { name: 'Ακύρωση αναφοράς' }).click();
await noOverflow(admin, '42-sheet-cancel-confirm');
await admin.getByRole('button', { name: 'Επιβεβαίωση' }).click();
check('3. Διαχειριστής: «Ακύρωση αναφοράς» → toast', await toast(admin, `Ακυρώθηκε η αναφορά: ${ITEM}`), await toasts(admin));
await worker.waitForTimeout(1500);
check('…ο Εργάτης βλέπει το είδος χωρίς ένδειξη (ζωντανά)', !/Εξαντλήθηκε|Το δήλωσε/.test(await row(worker, ITEM).innerText()));
await worker.locator('div.group', { has: worker.getByText(ITEM, { exact: true }) }).locator('button.text-left').click();
check('Ο Εργάτης δεν έχει «Ακύρωση αναφοράς» στην καρτέλα είδους', (await worker.getByRole('button', { name: 'Ακύρωση αναφοράς' }).count()) === 0);
await worker.locator('.animate-sheet button[aria-label="Κλείσιμο"]').first().click();
await admin.locator('nav button', { hasText: 'Ιστορικό' }).click();
await admin.getByPlaceholder('Αναζήτηση σε κινήσεις ή χρήστες').fill(ITEM);
await admin.waitForTimeout(500);
const first = (await admin.locator('section .divide-y > div').first().innerText()).replace(/\s+/g, ' ');
check('…και γράφεται στο Ιστορικό («Ακυρώθηκε», Διαχειριστής, ποιανού η αναφορά)', /^Ακυρώθηκε/.test(first) && /Διαχειριστής/.test(first) && /Αναφορά από Μαρία/.test(first), first);
await admin.getByRole('button', { name: 'Αναφορές' }).click();
await admin.waitForTimeout(300);
check('…και φαίνεται στο φίλτρο «Αναφορές»', /Ακυρώθηκε/.test(await admin.locator('section .divide-y').innerText()));

// 4. Αλλαγή ρόλου από τους Κωδικούς
await admin.locator('header button', { hasText: 'Διαχειριστής' }).first().click();
await admin.getByRole('button', { name: 'Διαχείριση κωδικών' }).click();
await admin.getByLabel('Ρόλος του χρήστη Μαρία').waitFor();
await noOverflow(admin, '43-codes-roles');
check('4. Ο μόνος Διαχειριστής δεν μπορεί να γίνει Εργάτης (ανενεργό)', await admin.getByLabel('Ρόλος του χρήστη Διαχειριστής').isDisabled());
await admin.getByLabel('Ρόλος του χρήστη Μαρία').selectOption('admin');
check('Μαρία → Διαχειριστής: toast', await toast(admin, 'Μαρία: Διαχειριστής'), await toasts(admin));
await worker.waitForTimeout(2000);
check('…η Μαρία βλέπει αμέσως τις καρτέλες Διαχειριστή', (await worker.locator('nav button', { hasText: 'Παραγγελία' }).count()) === 1);
await admin.getByLabel('Ρόλος του χρήστη Μαρία').selectOption('worker');
check('Μαρία → Εργάτης: toast', await toast(admin, 'Μαρία: Εργάτης'), await toasts(admin));
await worker.waitForTimeout(2000);
check('…και τις χάνει αμέσως', (await worker.locator('nav button', { hasText: 'Παραγγελία' }).count()) === 0);

// 5. Διαγραφή συνδεδεμένου χρήστη → αποσύνδεση
const pRow = admin.locator('section .divide-y > div', { hasText: 'Πέτρος' });
await pRow.getByRole('button', { name: /Διαγραφή/ }).click();
await pRow.getByRole('button', { name: 'Διαγραφή', exact: true }).click();
check('5. Ο Διαχειριστής διαγράφει τον Πέτρο', await toast(admin, 'Ο κωδικός διαγράφηκε'), await toasts(admin));
const loggedOut = await petros.getByText('Εισάγετε τον κωδικό σας').waitFor({ timeout: 10000 }).then(() => true, () => false);
check('…και ο Πέτρος βλέπει αμέσως την οθόνη σύνδεσης', loggedOut);
await petros.screenshot({ path: path.join(OUT, '44-deleted-user.png') });
await petros.reload();
await petros.waitForTimeout(3000);
check('…και μένει αποσυνδεδεμένος μετά από ανανέωση', (await petros.getByText('Εισάγετε τον κωδικό σας').count()) === 1);

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
