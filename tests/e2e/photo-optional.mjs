// Προαιρετική φωτογραφία check-out και πλάτος κολλημένου κουμπιού (δοκιμαστικοί emulators).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { provision } from './provision.mjs';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const PHOTO = process.argv[2] ?? fileURLToPath(new URL('../../public/pwa-512.png', import.meta.url));
const APP = 'http://localhost:5273/';
const ROOT = 'http://127.0.0.1:8180/emulator/v1/projects/demo-stocktracer/databases/(default)/documents';
const FS = 'http://127.0.0.1:8180/v1/projects/demo-stocktracer/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'photo-optional.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await fetch(ROOT, { method: 'DELETE' });
const register = async (label, code) => {
  const r = await provision(label, code);
  if (r.error) throw new Error(`register ${label}: ${r.error.message}`);
};
await register('Διαχειριστής', '9999');
await register('Μαρία', '1111');
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=300`, { headers: OWNER })).json()).documents || [];
const S = (v) => ({ stringValue: v });
await fetch(`${FS}/items/bleach`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Χλωρίνη'), category: S('Υγρά'), kind: S('consumable'), unit: S('τεμ.'), quantity: { integerValue: '0' }, minQuantity: { integerValue: '0' }, location: S('Κεντρική αποθήκη'), status: S('none'), usageActive: { booleanValue: true }, packageSizeMl: { integerValue: '1000' } } }) });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const open = async (width) => {
  const ctx = await browser.newContext({ viewport: { width, height: 740 } });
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
const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const action = (page, re) => page.locator('.fixed.bottom-0 button', { hasText: re });
const bottle = (page) => page.locator('[data-bottle="Χλωρίνη"]').first();
const startProject = async (page, name) => {
  await page.locator('#job-project').fill(name);
  await page.getByRole('option', { name: new RegExp(`Νέο έργο «${name}»`) }).click();
  await page.getByPlaceholder('Αναζήτηση προϊόντος').click();
  await page.locator('[data-option="Χλωρίνη"]').click();
};
const widths = async (page, label) => {
  const button = await page.locator('.fixed.bottom-0 button').boundingBox();
  const content = await page.locator('main > div').first().boundingBox();
  check(`${label}: ίδιο πλάτος κουμπιού και περιεχομένου`, Math.abs(button.x - content.x) < 1 && Math.abs(button.width - content.width) < 1, `κουμπί ${button.x}+${button.width}, περιεχόμενο ${content.x}+${content.width}`);
};

const worker = await open(360);
await login(worker, 'Μαρία', '1111');
await worker.locator('nav button', { hasText: 'Εργασίες' }).click();
await worker.waitForTimeout(400);

// ── Χωρίς φωτογραφία ──
await startProject(worker, 'Χωρίς');
check('Το νέο κείμενο του βήματος 1', (await worker.getByText('Διάλεξε τι παίρνεις μαζί σου. Αν ένα προϊόν δεν έχει μέγεθος, θα σε ρωτήσουμε μία φορά.').count()) === 1);
await widths(worker, '360px, βήμα 1');
await action(worker, /Έναρξη/).click();
await bottle(worker).waitFor();
check('Κουμπί «Φωτογραφία όλων μαζί (προαιρετική)»', (await worker.getByRole('button', { name: 'Φωτογραφία όλων μαζί (προαιρετική)', exact: true }).count()) === 1);
check('Χωρίς τιμή: Ολοκλήρωση ανενεργή', await action(worker, /Ολοκλήρωση/).isDisabled());
await bottle(worker).getByRole('radio', { name: '½', exact: true }).click();
check('Με όλες τις τιμές, χωρίς φωτογραφία: Ολοκλήρωση ενεργή', await waitFor(async () => !(await action(worker, /Ολοκλήρωση/).isDisabled()), 3000));
await worker.waitForTimeout(250);
await worker.screenshot({ path: path.join(OUT, '400-checkout-no-photo.png') });
await action(worker, /Ολοκλήρωση/).click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
check('Σύνοψη: χωρίς γραμμή φωτογραφίας', (await worker.locator('[data-photo-status]').count()) === 0 && (await worker.getByText('Φωτογραφία απόδειξης αποθηκεύτηκε').count()) === 0);
await worker.screenshot({ path: path.join(OUT, '401-summary-no-photo.png') });
await action(worker, /Υποβολή/).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
const noPhotoJob = () => list('jobs').then((docs) => docs.find((d) => d.fields.locationName?.stringValue === 'Χωρίς'));
check('Server: υποβλήθηκε και τρέχει το trigger', await waitFor(async () => (await noPhotoJob())?.fields.totals !== undefined));
const job = await noPhotoJob();
check('Server: δεν τη σημειώνει ως πρόβλημα (missingPhoto όχι true)', job.fields.status.stringValue === 'submitted' && job.fields.missingPhoto?.booleanValue !== true, JSON.stringify(job.fields.missingPhoto));

// ── Με φωτογραφία: δουλεύει όπως πριν ──
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await startProject(worker, 'Με');
await action(worker, /Έναρξη/).click();
await bottle(worker).waitFor();
await bottle(worker).getByRole('radio', { name: 'Άδειο', exact: true }).click();
await worker.locator('input[type="file"]').setInputFiles(PHOTO);
await worker.locator('[data-photo] img').waitFor({ timeout: 15000 });
check('Με φωτογραφία: μικρογραφία και «Αλλαγή»', (await worker.getByRole('button', { name: 'Αλλαγή', exact: true }).count()) === 1);
const withPhoto = () => list('jobs').then((docs) => docs.find((d) => d.fields.locationName?.stringValue === 'Με'));
await waitFor(async () => /^http/.test((await withPhoto())?.fields.checkoutPhotoUrl?.stringValue || ''));
await worker.waitForTimeout(400);
await action(worker, /Ολοκλήρωση/).click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
check('Σύνοψη: η γραμμή φαίνεται όταν υπάρχει φωτογραφία', (await worker.getByText('Φωτογραφία απόδειξης αποθηκεύτηκε').count()) === 1);
await action(worker, /Υποβολή/).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
await waitFor(async () => (await withPhoto())?.fields.totals !== undefined);

// ── Παλιά εργασία σημειωμένη από πριν ──
const old = await noPhotoJob();
await fetch(`${FS}/jobs/${old.name.split('/').pop()}?updateMask.fieldPaths=missingPhoto`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { missingPhoto: { booleanValue: true } } }) });

// ── Διαχειριστής ──
const admin = await open(360);
await login(admin, 'Διαχειριστής', '9999');
await admin.goto(`${APP}?tab=jobsAdmin`);
await admin.locator('#job-worker').waitFor({ timeout: 10000 });
await admin.locator('[data-admin-job="Χωρίς"] button').first().click();
await admin.locator('.animate-sheet').waitFor();
const details = (await admin.locator('.animate-sheet').innerText()).replace(/\s+/g, ' ');
const noPhoto = admin.locator('[data-no-photo]');
check('Λεπτομέρειες: «Χωρίς φωτογραφία»', (await noPhoto.count()) === 1 && (await noPhoto.innerText()) === 'Χωρίς φωτογραφία', details);
check('…ουδέτερο χρώμα, όχι προειδοποίηση (και σε παλιά σημειωμένη εργασία)', (await noPhoto.evaluate((e) => e.classList.contains('text-fg-3') && !e.classList.contains('text-warn'))) && !/Υποβλήθηκε χωρίς/.test(details));
await admin.waitForTimeout(250);
await admin.screenshot({ path: path.join(OUT, '402-admin-no-photo.png') });
await admin.locator('.animate-sheet').getByRole('button', { name: 'Κλείσιμο' }).click();
await admin.locator('[data-admin-job="Με"] button').first().click();
await admin.locator('.animate-sheet img').waitFor({ timeout: 8000 });
check('Εργασία με φωτογραφία: τη δείχνει, χωρίς το κείμενο', (await admin.locator('[data-no-photo]').count()) === 0);

// ── Πλάτος σε μεγάλες οθόνες ──
for (const width of [768, 1280, 1920]) {
  const wide = await open(width);
  await login(wide, 'Μαρία', '1111');
  await wide.locator('nav button', { hasText: 'Εργασίες' }).click();
  await wide.locator('#job-project').fill('Με');
  await wide.getByRole('option', { name: /^Με/ }).click();
  await wide.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
  await widths(wide, `${width}px`);
  if (width === 1280) await wide.screenshot({ path: path.join(OUT, '403-sticky-1280.png') });
  await wide.context().close();
}

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
