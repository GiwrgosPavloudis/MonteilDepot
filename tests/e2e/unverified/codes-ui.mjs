// Κωδικοί χωρίς «μάτι»: «Νέος κωδικός» από το UI (Firebase, 360px) + local mode (hash στη συσκευή).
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
const LOCAL_APP = 'http://localhost:5174/';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'codes-ui.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return { ctx, page };
};
const login = async (page, name, code, app = APP) => {
  await page.goto(app);
  await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
  await page.locator('#login-name').fill(name);
  for (const d of code) await page.getByRole('button', { name: d, exact: true }).click();
  return page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 }).then(() => true, () => false);
};
const toast = (page, text) => page.locator('[role="status"]', { hasText: text }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const noOverflow = async (page, name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${name}: χωρίς οριζόντια κύλιση στα 360px`, over <= 0, over > 0 ? `+${over}px` : '');
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.panel button, .panel input, .panel select')]
      .filter((el) => { const r = el.getBoundingClientRect(); const p = el.closest('.panel').getBoundingClientRect(); return r.width > 0 && (r.right > p.right + 0.5 || r.left < p.left - 0.5); })
      .map((el) => (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 25))
  );
  check(`${name}: κανένα κουμπί δεν κόβεται`, clipped.length === 0, clipped.join(', '));
};
const openCodes = async (page, adminName) => {
  await page.locator('header button', { hasText: adminName }).first().click();
  await page.getByRole('button', { name: 'Διαχείριση κωδικών' }).click();
  await page.getByText('Κωδικοί πρόσβασης').waitFor();
};

// ── Firebase ──
{
  const { page: admin } = await phone();
  await login(admin, 'Διαχειριστής', '9999');
  await openCodes(admin, 'Διαχειριστής');
  await admin.getByRole('button', { name: 'Νέος κωδικός για Μαρία' }).waitFor();
  check('1. Κανένα «μάτι» / εμφάνιση κωδικού', (await admin.locator('[aria-label*="Εμφάνιση κωδικού"], [title*="Εμφάνιση κωδικού"]').count()) === 0 && !/••••/.test(await admin.locator('section').innerText()));
  check('Κουμπί «Νέος κωδικός» σε κάθε χρήστη', (await admin.getByRole('button', { name: /^Νέος κωδικός για/ }).count()) >= 2);
  const sizes = await admin.getByRole('button', { name: /^Νέος κωδικός για|^Διαγραφή του χρήστη/ }).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  check('Κουμπιά ενεργειών ≥ 44px', sizes.every((h) => h >= 44), sizes.join(','));
  await noOverflow(admin, '50-codes-list');

  await admin.getByRole('button', { name: 'Νέος κωδικός για Μαρία' }).click();
  await admin.getByRole('button', { name: 'Αποθήκευση' }).click();
  check('2. Λιγότερα από 4 ψηφία → μήνυμα', (await admin.getByText('Ο κωδικός πρέπει να έχει 4 ψηφία.').count()) === 1);
  await admin.getByLabel('Νέος κωδικός για Μαρία (4 ψηφία)').fill('5353');
  await noOverflow(admin, '51-codes-reset');
  await admin.getByRole('button', { name: 'Αποθήκευση' }).click();
  check('«Νέος κωδικός» → toast', await toast(admin, 'Ο κωδικός του χρήστη Μαρία άλλαξε'));
  check('…και η φόρμα κλείνει, χωρίς να εμφανίζεται ο κωδικός', (await admin.getByText('5353').count()) === 0 && (await admin.getByRole('button', { name: 'Αποθήκευση' }).count()) === 0);

  const { page: m1 } = await phone();
  const oldOk = await login(m1, 'Μαρία', '1111');
  check('3. Η Μαρία ΔΕΝ μπαίνει με τον παλιό κωδικό', !oldOk && (await m1.getByText(/Λάθος όνομα ή κωδικός/).count()) >= 1);
  const { page: m2 } = await phone();
  check('…μπαίνει με τον νέο', await login(m2, 'Μαρία', '5353'));

  // Επαναφορά για τις υπόλοιπες δοκιμές.
  await admin.getByRole('button', { name: 'Νέος κωδικός για Μαρία' }).click();
  await admin.getByLabel('Νέος κωδικός για Μαρία (4 ψηφία)').fill('1111');
  await admin.getByRole('button', { name: 'Αποθήκευση' }).click();
  await toast(admin, 'Ο κωδικός του χρήστη Μαρία άλλαξε');
}

// ── Local mode (χωρίς Firebase): παλιοί κωδικοί v2 σε καθαρό κείμενο → hash ──
{
  const { page } = await phone();
  await page.goto(LOCAL_APP);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('stocktracer_access_codes_v2', JSON.stringify([
      { id: 'c1', label: 'Τοπικός Διαχειριστής', code: '2468', role: 'admin', createdAt: 1 },
      { id: 'c2', label: 'Τοπικός Εργάτης', code: '1357', role: 'worker', createdAt: 2 },
    ]));
  });
  await page.reload();
  await page.waitForTimeout(1500);
  const stored = await page.evaluate(() => ({ v3: localStorage.getItem('stocktracer_access_codes_v3'), v2: localStorage.getItem('stocktracer_access_codes_v2') }));
  const v3 = JSON.parse(stored.v3 || '[]');
  check('4. Local: οι παλιοί κωδικοί έγιναν hash (v3)', v3.length === 2 && v3.every((c) => c.salt && c.hash && !('code' in c)), stored.v3?.slice(0, 120));
  check('Local: πουθενά ο κωδικός σε καθαρό κείμενο', !stored.v2 && !/2468|1357/.test(stored.v3 || ''));
  check('Local: σύνδεση με τον κωδικό μετά το hash', await login(page, 'Τοπικός Διαχειριστής', '2468', LOCAL_APP));
  await openCodes(page, 'Τοπικός Διαχειριστής');
  await page.getByRole('button', { name: 'Νέος κωδικός για Τοπικός Εργάτης' }).click();
  await page.getByLabel('Νέος κωδικός για Τοπικός Εργάτης (4 ψηφία)').fill('9753');
  await page.getByRole('button', { name: 'Αποθήκευση' }).click();
  check('Local: «Νέος κωδικός»', await toast(page, 'Ο κωδικός του χρήστη Τοπικός Εργάτης άλλαξε'));
  const after = await page.evaluate(() => localStorage.getItem('stocktracer_access_codes_v3'));
  check('Local: ο νέος κωδικός αποθηκεύτηκε μόνο ως hash', !/9753|1357/.test(after || ''));
  const { page: w } = await phone();
  await w.goto(LOCAL_APP);
  await w.evaluate((data) => localStorage.setItem('stocktracer_access_codes_v3', data), after);
  check('Local: ο Εργάτης μπαίνει με τον νέο κωδικό', await login(w, 'Τοπικός Εργάτης', '9753', LOCAL_APP));
}

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
