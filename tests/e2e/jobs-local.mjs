// Ενιαία σελίδα καταχώρησης σε local mode (χωρίς Firebase).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const PHOTO = process.argv[2] ?? fileURLToPath(new URL('../../public/pwa-512.png', import.meta.url));
const APP = 'http://localhost:5374/';
const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'jobs-local.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(APP);
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('stocktracer_items_v4', JSON.stringify([
    { id: 'p1', name: 'Χλωρίνη', category: 'Υγρά', kind: 'consumable', unit: 'τεμ.', quantity: 0, minQuantity: 0, location: 'Κεντρική αποθήκη', status: 'none', usageActive: true, packageSizeMl: 1000, updatedAt: 1, updatedBy: 'x' },
    { id: 'p2', name: 'Γυαλιστικό', category: 'Υγρά', kind: 'consumable', unit: 'τεμ.', quantity: 0, minQuantity: 0, location: 'Κεντρική αποθήκη', status: 'none', updatedAt: 1, updatedBy: 'x' },
  ]));
});
await page.evaluate(() => localStorage.setItem('stocktracer_item_prices_v1', JSON.stringify({ p1: 2.4 })));
await page.reload();
await page.getByRole('button', { name: /Δημιουργία/ }).first().click();
await page.getByPlaceholder('π.χ. Νίκος').fill('Τοπικός');
await page.getByPlaceholder('••••').nth(0).fill('1234');
await page.getByPlaceholder('••••').nth(1).fill('1234');
await page.getByRole('button', { name: 'Δημιουργία και είσοδος' }).click();
const open = async () => {
  await page.locator('nav button', { hasText: 'Εργασίες' }).click();
  await page.locator('#job-project').waitFor();
};
await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 10000 });
await open();
await page.locator('#job-project').fill('Σχολείο');
await page.getByRole('option', { name: /Νέο έργο «Σχολείο»/ }).click();
await page.getByPlaceholder('Αναζήτηση προϊόντος').click();
await page.locator('[data-option="Χλωρίνη"]').click();
await page.locator('[data-product="Χλωρίνη"]').getByRole('button', { name: /Ένα περισσότερο/ }).click();
await page.reload();
await open();
await page.locator('[data-product="Χλωρίνη"]').waitFor();
const startBtn = page.locator('.fixed.bottom-0 button', { hasText: 'Έναρξη εργασίας' });
check('Local: το πρόχειρο επιζεί στο reload', /2\s*τεμ/.test(await startBtn.innerText()));
check('Local: καμία εργασία πριν την Έναρξη', await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('stocktracer_jobs_v1') || '{}'); return (d.jobs || []).length === 0; }));
await startBtn.click();
await page.locator('[data-bottle="Χλωρίνη"]').first().waitFor();
check('Local: Έναρξη → βήμα 2 με 2 μπουκάλια', (await page.locator('[data-bottle]').count()) === 2 && (await page.locator('[data-step-indicator]').innerText()) === 'Βήμα 2 από 2 · Check-out');
await page.getByRole('button', { name: 'Πίσω', exact: true }).click();
await page.locator('[data-product="Χλωρίνη"]').getByRole('button', { name: /Ένα λιγότερο/ }).click();
await page.locator('.fixed.bottom-0 button', { hasText: 'Συνέχεια' }).click();
await page.locator('[data-bottle="Χλωρίνη"]').first().waitFor();
check('Local: διόρθωση από το βήμα 1 (ένα μπουκάλι)', (await page.locator('[data-bottle]').count()) === 1);
await page.getByRole('radio', { name: 'Άδειο' }).click();
check('Local: «Κατανάλωση: 1 L»', (await page.getByText('Κατανάλωση: 1 L').count()) === 1);

// Τρεις παλιές εργασίες με 400 ml στο ίδιο έργο.
await page.evaluate(() => {
  const data = JSON.parse(localStorage.getItem('stocktracer_jobs_v1'));
  const locationId = data.locations[0].id;
  const workerId = data.jobs[0].workerId;
  for (const i of [1, 2, 3]) {
    data.jobs.push({ id: `old${i}`, locationId, locationName: 'Σχολείο', locationAddress: '', workerId, workerName: 'Τοπικός', status: 'submitted', createdAt: i, checkoutAt: i });
    data.consumables.push({ id: `oldb${i}`, jobId: `old${i}`, workerId, locationId, productId: 'p1', productName: 'Χλωρίνη', packageSizeSnapshot: 1000, remainingFraction: 0.5, consumedAmount: 400, createdAt: i });
  }
  localStorage.setItem('stocktracer_jobs_v1', JSON.stringify(data));
});
await page.reload();
await open();
await page.locator('[data-bottle="Χλωρίνη"]').waitFor();
check('Local: επανεκκίνηση στο βήμα 2, με την πρόοδο', (await page.locator('#job-project').inputValue()) === 'Σχολείο' && (await page.getByText('Κατανάλωση: 1 L').count()) === 1);
await page.locator('input[type="file"]').setInputFiles(PHOTO);
await page.locator('[data-photo] img').waitFor({ timeout: 10000 });
check('Local: η φωτογραφία φαίνεται (IndexedDB)', true);
const firstSrc = await page.locator('[data-photo] img').getAttribute('src');
await page.locator('input[type="file"]').setInputFiles(PHOTO);
await page.waitForFunction((src) => { const i = document.querySelector('[data-photo] img'); return i && i.getAttribute('src') !== src; }, firstSrc, { timeout: 10000 });
check('Local: το «Αλλαγή» ξαναδιαβάζει τη νέα φωτογραφία', true);
await page.locator('.fixed.bottom-0 button', { hasText: 'Ολοκλήρωση' }).click();
await page.getByText('Σύνοψη κατανάλωσης').waitFor();
check('Local: προειδοποίηση από το τοπικό ιστορικό', /Ο μέσος όρος για αυτόν τον χώρο είναι 400 ml/.test(await page.locator('[data-anomaly]').innerText()));
check('Local: «Φωτογραφία απόδειξης αποθηκεύτηκε»', (await page.getByText('Φωτογραφία απόδειξης αποθηκεύτηκε').count()) === 1);
await page.locator('.fixed.bottom-0 button', { hasText: 'Υποβολή' }).click();
await page.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
check('Local: μετά την υποβολή, βήμα 1', (await page.locator('[data-step-indicator]').innerText()) === 'Βήμα 1 από 2 · Check-in');
await page.locator('[data-last-submission] button[aria-expanded]').click();
await page.locator('[data-last-submission]').getByRole('button', { name: /Λεπτομέρειες εργασίας/ }).click();
await page.locator('[data-job-details]').waitFor();
check('Local: Λεπτομέρειες από την «Τελευταία υποβολή», με φωτογραφία από το IndexedDB', (await page.locator('[data-job-details] [data-bottle="Χλωρίνη"]').count()) === 1 && await page.locator('[data-job-details] img').waitFor({ timeout: 5000 }).then(() => true, () => false));
check('Local: ανωμαλία και κουμπιά ανενεργά', (await page.locator('[data-job-details] [data-anomaly]').count()) === 1 && await page.locator('[data-job-details] [role="radio"]').first().isDisabled());
check('Local: κόστος χωρίς ΦΠΑ στις Λεπτομέρειες', /Κόστος υλικών χωρίς ΦΠΑ\s+2,40 €/.test(await page.locator('[data-job-cost]').innerText()), await page.locator('[data-job-cost]').innerText());
await page.locator('[data-job-details]').getByRole('button', { name: 'Κλείσιμο', exact: true }).click();
await page.getByPlaceholder('Αναζήτηση προϊόντος').fill('γυαλιστικο');
await page.locator('[data-option="Γυαλιστικό"]').click();
await page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).getByRole('radio', { name: '500 ml', exact: true }).click();
await page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).locator('button[type="submit"]').click();
check('Local: είδος χωρίς συσκευασία, με φύλλο μεγέθους', /Μπουκάλι 500 ml/.test(await page.locator('[data-product="Γυαλιστικό"]').innerText()));
await page.locator('.fixed.bottom-0 button', { hasText: 'Έναρξη εργασίας' }).click();
await page.locator('[data-bottle="Γυαλιστικό"]').waitFor();
const localState = await page.evaluate(() => ({
  bottle: JSON.parse(localStorage.getItem('stocktracer_jobs_v1')).consumables.find((b) => b.productId === 'p2'),
  item: JSON.parse(localStorage.getItem('stocktracer_items_v4')).find((i) => i.id === 'p2'),
}));
check('Local: το μέγεθος μόνο στο μπουκάλι, όχι στο είδος', localState.bottle?.packageSizeSnapshot === 500 && !localState.item?.packageSizeMl);
await page.locator('header button', { hasText: 'Τοπικός' }).first().click();
await page.locator('header .animate-fade button', { hasText: 'Κατανάλωση' }).click();
await page.waitForTimeout(300);
check('Local: αναφορά Διαχειριστή με ένδειξη', /Χλωρίνη 2,2 L/.test((await page.locator('main').innerText()).replace(/\s+/g, ' ')) && (await page.getByText('Πάνω από το συνηθισμένο').count()) >= 1);

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
