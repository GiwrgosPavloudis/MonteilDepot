// Κόστος υλικών: εισαγωγή, δικαιώματα, snapshot, οθόνες (δοκιμαστικοί emulators, 360px).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { provision } from './provision.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const ROOT = 'http://127.0.0.1:8180/emulator/v1/projects/demo-stocktracer/databases/(default)/documents';
const FS = 'http://127.0.0.1:8180/v1/projects/demo-stocktracer/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'job-costs.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await fetch(ROOT, { method: 'DELETE' });
const signIn = async (t) => (await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, returnSecureToken: true }) })).json()).idToken;
const tokenFor = async (label, code) => {
  const r = await provision(label, code);
  const token = await signIn(r.result.token);
  return { token, uid: JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).user_id };
};
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=300`, { headers: OWNER })).json()).documents || [];
const getDoc = async (p) => (await (await fetch(`${FS}/${p}`, { headers: OWNER })).json()).fields;
const idOf = (d) => d.name.split('/').pop();
const num = (v) => Number(v?.doubleValue ?? v?.integerValue);
const S = (v) => ({ stringValue: v });
const itemId = async (name) => idOf((await list('items')).find((d) => d.fields.name?.stringValue === name));
const priceOf = async (name) => num((await getDoc(`itemPrices/${await itemId(name)}`))?.price);

const admin0 = await tokenFor('Διαχειριστής', '9999');
const maria = await tokenFor('Μαρία', '1111');
const putItem = (id, name, extra = {}) => fetch(`${FS}/items/${id}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S(name), category: S('Υγρά'), kind: S('consumable'), unit: S('τεμ.'), quantity: { integerValue: '0' }, minQuantity: { integerValue: '0' }, location: S('Κεντρική αποθήκη'), status: S('none'), ...extra } }) });
await putItem('dup1', 'Διπλό Υγρό');
await putItem('dup2', 'διπλο  υγρο');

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
const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const toast = (page, re) => page.locator('[role="status"], [role="alert"]', { hasText: re }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
const action = (page, re) => page.locator('.fixed.bottom-0 button', { hasText: re });
const search = (page) => page.getByPlaceholder('Αναζήτηση προϊόντος');
const add = async (page, name) => {
  const card = page.locator(`[data-product="${name}"]`);
  if (await card.count()) return card.getByRole('button', { name: /Ένα περισσότερο/ }).click();
  await search(page).click();
  await page.locator(`[data-option="${name}"]`).click();
};
const openImport = async (page) => {
  await page.getByRole('button', { name: /Εισαγωγή/ }).first().click();
  await page.locator('input[type="file"]').waitFor({ state: 'attached' });
};
const uploadCsv = async (page, name, body) => {
  const file = path.join(OUT, name);
  await writeFile(file, `\uFEFF${body}`, 'utf8');
  await page.locator('input[type="file"]').setInputFiles(file);
};
const row = (page, name) => page.locator(`[data-import-row="${name}"]`);
const doImport = (page) => page.locator('.animate-sheet').getByRole('button', { name: /^(Εισαγωγή \d|Ενημέρωση \d)/ }).click();
const runJob = async (page, project, picks) => {
  await page.locator('nav button', { hasText: 'Εργασίες' }).click();
  await page.waitForTimeout(400);
  if (await page.getByRole('button', { name: 'Αλλαγή έργου' }).count()) await page.getByRole('button', { name: 'Αλλαγή έργου' }).click();
  await page.locator('#job-project').fill(project);
  await page.getByRole('option', { name: new RegExp(`Νέο έργο «${project}»`) }).click();
  await search(page).waitFor();
  for (const [name, size] of picks) {
    await add(page, name);
    if (size) {
      await page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).getByRole('radio', { name: size, exact: true }).click();
      await page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).locator('button[type="submit"]').click();
    }
  }
  await action(page, /Έναρξη/).click();
  await page.locator('[data-bottle]').first().waitFor();
  for (const [name] of picks) await page.locator(`[data-bottle="${name}"]`).first().getByRole('radio', { name: 'Άδειο', exact: true }).click();
  await waitFor(async () => !(await action(page, /Ολοκλήρωση/).isDisabled()));
  await page.waitForTimeout(300);
  await action(page, /Ολοκλήρωση/).click();
  await page.getByText('Σύνοψη κατανάλωσης').waitFor();
};
const submit = async (page, project) => {
  await action(page, /Υποβολή/).click();
  await search(page).waitFor();
  await waitFor(async () => (await list('jobCosts')).some((d) => d.fields.locationName?.stringValue === project), 12000);
};
const openMenu = async (page, who, label) => {
  await page.locator('header button', { hasText: who }).first().click();
  await page.locator('header .animate-fade button', { hasText: label }).click();
  await page.waitForTimeout(400);
};

const admin = await phone();
await login(admin, 'Διαχειριστής', '9999');

// ── 1. Εισαγωγή CSV ──
await openImport(admin);
await uploadCsv(admin, 'prices.csv', 'Όνομα;Κατηγορία;Τιμή μονάδας;Αξία\nΧλωρίνη 1L;Υγρά;2,40;24,00\nΣκόνη 5kg;Υγρά;18,50 €;185,00\nΥγρό χωρίς τιμή 750ml;Υγρά;;\nΚερί;Υγρά;1.234,50;\nΣετ 500ml + 1L;Υγρά;6,00;\n');
await row(admin, 'Χλωρίνη 1L').waitFor({ timeout: 8000 });
check('1. Προεπισκόπηση: τιμή', /2,40 €/.test(await text(row(admin, 'Χλωρίνη 1L'))) && /1\.234,50 €/.test(await text(row(admin, 'Κερί'))), await text(row(admin, 'Κερί')));
check('Μέγεθος στην προεπισκόπηση', (await row(admin, 'Χλωρίνη 1L').locator('input').inputValue()) === '1000');
check('Ένδειξη «από kg» μόνο στα κιλά', (await row(admin, 'Σκόνη 5kg').locator('[data-import-from-kg]').count()) === 1 && (await row(admin, 'Χλωρίνη 1L').locator('[data-import-from-kg]').count()) === 0);
check('Ασαφές μέγεθος: κενό', (await row(admin, 'Σετ 500ml + 1L').locator('input').inputValue()) === '');
const importBtn = admin.locator('.animate-sheet').getByRole('button', { name: /^Εισαγωγή \d/ });
await row(admin, 'Κερί').locator('input').fill('abc');
check('Μη έγκυρο μέγεθος: δεν εισάγεται', await importBtn.isDisabled());
await row(admin, 'Κερί').locator('input').fill('500');
check('Διόρθωση πριν την αποθήκευση', !(await importBtn.isDisabled()));
await admin.waitForTimeout(200);
await admin.screenshot({ path: path.join(OUT, '800-import-prices.png') });
check('Χωρίς οριζόντια κύλιση', (await admin.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
await doImport(admin);
check('Μήνυμα «X τιμή, Y μέγεθος, Z χωρίς κόστος»', await toast(admin, /Εισήχθησαν 5 είδη\. 4 είδη πήραν τιμή, 4 μέγεθος, 2 χωρίς κόστος/));
await waitFor(async () => (await list('itemPrices')).length === 4);
check('Τιμές στο itemPrices', (await priceOf('Χλωρίνη 1L')) === 2.4 && (await priceOf('Κερί')) === 1234.5);
const items = await list('items');
check('Κανένα έγγραφο είδους δεν έχει τιμή', items.every((d) => d.fields.price === undefined && d.fields.sizeFromKg === undefined));
const krs = items.find((d) => d.fields.name?.stringValue === 'Κερί');
check('Το διορθωμένο μέγεθος αποθηκεύτηκε', num(krs.fields.packageSizeMl) === 500);
check('Το usageActive δεν άλλαξε', items.filter((d) => d.fields.usageActive?.booleanValue === true).length === 0);

// ── 2. Προσθήκη σε υπάρχοντα ──
await admin.waitForTimeout(1500);
await openImport(admin);
await uploadCsv(admin, 'update.csv', 'Όνομα;Τιμή\nΧΛΩΡΙΝΗ   1L;3,00\nΔιπλό Υγρό;9,99\n');
check('2. Κανονικοποίηση: ενημέρωση, όχι νέο είδος', await row(admin, 'ΧΛΩΡΙΝΗ   1L').waitFor({ timeout: 8000 }).then(() => true, () => false) && /υπάρχει ήδη/.test(await text(row(admin, 'ΧΛΩΡΙΝΗ   1L'))));
const dupText = await text(admin.locator('[data-import-suspect]'));
check('Όνομα με πολλά είδη: στα ύποπτα', /Διπλό Υγρό/.test(dupText) && /ταιριάζει με πολλά/.test(dupText), dupText);
await doImport(admin);
check('Ενημέρωση τιμής υπάρχοντος', await waitFor(async () => (await priceOf('Χλωρίνη 1L')) === 3));
check('Κανένα από τα διπλά δεν πήρε τιμή', (await list('itemPrices')).every((d) => !['dup1', 'dup2'].includes(idOf(d))));
check('Χωρίς νέο είδος', (await list('items')).length === 7);
await admin.waitForTimeout(800);

// ── 3. Rules ──
{
  const auth = (u) => ({ Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' });
  const anId = await itemId('Χλωρίνη 1L');
  const put = (u, id, fields) => fetch(`${FS}/itemPrices/${id}`, { method: 'PATCH', headers: auth(u), body: JSON.stringify({ fields }) }).then((r) => r.status);
  const nf = (v) => ({ doubleValue: v });
  check('3. Εργάτης: διάβασμα τιμής → 403', (await fetch(`${FS}/itemPrices/${anId}`, { headers: auth(maria) })).status === 403);
  check('Εργάτης: λίστα τιμών → 403', (await fetch(`${FS}/itemPrices`, { headers: auth(maria) })).status === 403);
  check('Εργάτης: γράψιμο τιμής → 403', (await put(maria, anId, { price: nf(0.01) })) === 403);
  check('Εργάτης: λίστα jobCosts → 403', (await fetch(`${FS}/jobCosts`, { headers: auth(maria) })).status === 403);
  check('Διαχειριστής: διάβασμα τιμής → 200', (await fetch(`${FS}/itemPrices/${anId}`, { headers: auth(admin0) })).status === 200);
  check('Διαχειριστής: μηδενική τιμή → 403', (await put(admin0, anId, { price: nf(0) })) === 403);
  check('Διαχειριστής: τιμή-κείμενο → 403', (await put(admin0, anId, { price: S('2') })) === 403);
  check('Διαχειριστής: άλλο πεδίο → 403', (await put(admin0, anId, { price: nf(1), extra: S('x') })) === 403);
  check('Διαχειριστής: γράψιμο jobCosts → 403', (await fetch(`${FS}/jobCosts/x`, { method: 'PATCH', headers: auth(admin0), body: '{"fields":{}}' })).status === 403);
}

// ── 4. Εργάτης: εργασία, χωρίς τιμές πουθενά ──
const worker = await phone();
const moneyLeak = async (page, where) => check(`Εργάτης, ${where}: κανένα €`, !/€|Κόστος/.test(await page.locator('body').innerText()), '');
await login(worker, 'Μαρία', '1111');
await moneyLeak(worker, 'Απόθεμα');
await runJob(worker, 'Γραφεία', [['Χλωρίνη 1L'], ['Υγρό χωρίς τιμή 750ml']]);
await moneyLeak(worker, 'Σύνοψη');
await worker.screenshot({ path: path.join(OUT, '801-worker-summary.png') });
await submit(worker, 'Γραφεία');
await worker.waitForTimeout(500);
await moneyLeak(worker, 'μετά την υποβολή');
await worker.locator('[data-last-submission] button[aria-expanded]').click();
await worker.locator('[data-last-submission]').getByRole('button', { name: /Λεπτομέρειες/ }).click();
await worker.locator('[data-job-details]').waitFor();
await moneyLeak(worker, 'Λεπτομέρειες');
check('Εργάτης: ούτε γραμμή κόστους', (await worker.locator('[data-job-cost], [data-product-cost]').count()) === 0);
const costDoc = (await list('jobCosts')).find((d) => d.fields.locationName?.stringValue === 'Γραφεία');
const jobId = idOf(costDoc);
const jobFields = await getDoc(`jobs/${jobId}`);
check('4. Το έγγραφο της εργασίας δεν έχει κόστος ή τιμή', !Object.keys(jobFields).some((k) => /cost|price/i.test(k)), Object.keys(jobFields).join(','));
check('Το totals δεν έχει τιμές', !/price|cost/i.test(JSON.stringify(jobFields.totals)));
check('Snapshot: costTotal με τη σημερινή τιμή', num(costDoc.fields.costTotal) === 3, JSON.stringify(costDoc.fields.costTotal));
check('Snapshot: ένα προϊόν χωρίς κόστος', num(costDoc.fields.uncosted) === 1);
check('Εργάτης: το δικό του κόστος → 403', (await fetch(`${FS}/jobCosts/${jobId}`, { headers: { Authorization: `Bearer ${maria.token}` } })).status === 403);
await worker.locator('[data-job-details]').getByRole('button', { name: 'Κλείσιμο', exact: true }).click();

// ── 5. Αλλαγή τιμής: το snapshot μένει ──
await admin.goto(APP);
await admin.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
await admin.waitForTimeout(1200);
await admin.getByText('Χλωρίνη 1L', { exact: true }).first().click();
await admin.getByRole('button', { name: /Επεξεργασία/ }).click();
await admin.locator('#item-price').waitFor();
check('5. ItemModal: η τρέχουσα τιμή', (await admin.locator('#item-price').inputValue()) === '3');
await admin.locator('#item-price').fill('abc');
await admin.getByRole('button', { name: /^(Αποθήκευση|Ενημέρωση)/ }).click();
check('Μη έγκυρη τιμή: μήνυμα', await admin.getByText('Η τιμή δεν είναι έγκυρη').waitFor({ timeout: 3000 }).then(() => true, () => false));
await admin.locator('#item-price').fill('5,50');
await admin.waitForTimeout(100);
await admin.screenshot({ path: path.join(OUT, '802-item-price.png') });
await admin.getByRole('button', { name: /^(Αποθήκευση|Ενημέρωση)/ }).click();
check('Νέα τιμή', await waitFor(async () => (await priceOf('Χλωρίνη 1L')) === 5.5));
await admin.waitForTimeout(800);
check('Το snapshot δεν άλλαξε', num((await getDoc(`jobCosts/${jobId}`)).costTotal) === 3);

// ── 6. Διαχειριστής: Σύνοψη, Λεπτομέρειες, Κατανάλωση ──
await runJob(admin, 'Διοίκηση', [['Χλωρίνη 1L'], ['Κερί']]);
const adminCost = admin.locator('[data-job-cost]');
check('6. Σύνοψη: κόστος χωρίς ΦΠΑ', /Κόστος υλικών χωρίς ΦΠΑ 1\.240,00 €/.test(await text(adminCost)), await text(adminCost));
await admin.screenshot({ path: path.join(OUT, '803-admin-summary.png') });
await submit(admin, 'Διοίκηση');
await admin.waitForTimeout(600);
await admin.locator('[data-last-submission] button[aria-expanded]').click();
await admin.locator('[data-last-submission]').getByRole('button', { name: /Λεπτομέρειες/ }).click();
await admin.locator('[data-job-details]').waitFor();
await admin.waitForTimeout(400);
const details = await text(admin.locator('[data-job-details]'));
check('Λεπτομέρειες: ανά προϊόν και σύνολο', /5,50 €/.test(details) && /1\.234,50 €/.test(details) && /1\.240,00 €/.test(details), details.slice(-200));
await admin.locator('[data-job-details]').locator('.overflow-y-auto').evaluate((e) => e.scrollTo(0, 400));
await admin.waitForTimeout(150);
await admin.screenshot({ path: path.join(OUT, '804-admin-details.png') });
await admin.locator('[data-job-details]').getByRole('button', { name: 'Κλείσιμο', exact: true }).click();
await openMenu(admin, 'Διαχειριστής', 'Εργασίες');
await admin.locator('[data-admin-job="Γραφεία"] button').first().click();
await admin.locator('[data-job-details]').waitFor();
await admin.waitForTimeout(300);
const partial = await text(admin.locator('[data-job-cost]'));
check('Μερικό κόστος: «· χωρίς 1 προϊόν»', /3,00 € · χωρίς 1 προϊόν/.test(partial), partial);
check('Παλιά τιμή στο snapshot, όχι η νέα', !/5,50 €/.test(await text(admin.locator('[data-job-details]'))));
await admin.locator('[data-job-details]').getByRole('button', { name: 'Κλείσιμο', exact: true }).click();

// Μέγεθος από εργάτη σε είδος με τιμή.
await putItem('noSize', 'Χωρίς Μέγεθος');
await fetch(`${FS}/itemPrices/noSize`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { price: { doubleValue: 4 } } }) });
await worker.waitForTimeout(800);
await runJob(worker, 'Τρίτο Έργο', [['Χωρίς Μέγεθος', '750 ml']]);
await submit(worker, 'Τρίτο Έργο');

await openMenu(admin, 'Διαχειριστής', 'Κατανάλωση');
await admin.waitForTimeout(500);
const total = async () => text(admin.locator('[data-usage-cost-total]'));
check('Κατανάλωση: σύνολο χωρίς ΦΠΑ', /Κόστος υλικών χωρίς ΦΠΑ 1\.243,00 € · χωρίς 2/.test(await total()), await total());
const byProject = await text(admin.locator('[data-usage-cost="Κόστος ανά έργο"]'));
const byWorker = await text(admin.locator('[data-usage-cost="Κόστος ανά εργάτη"]'));
check('Ανά έργο', /Διοίκηση 1\.240,00 €/.test(byProject) && /Γραφεία 3,00 €/.test(byProject) && /Τρίτο Έργο —/.test(byProject), byProject);
check('Ανά εργάτη', /Διαχειριστής 1\.240,00 €/.test(byWorker) && /Μαρία 3,00 €/.test(byWorker), byWorker);
const warn = admin.locator('[data-worker-size="Χωρίς Μέγεθος"] [data-worker-size-warning]');
check('Μεγέθη από εργάτες: η προειδοποίηση', (await warn.innerText()) === 'Η τιμή του καταλόγου πρέπει να αντιστοιχεί σε αυτό το μέγεθος');
check('Χωρίς τιμή, χωρίς προειδοποίηση', (await admin.locator('[data-worker-size="Υγρό χωρίς τιμή 750ml"] [data-worker-size-warning]').count()) === 0);
await admin.locator('[data-usage-cost-total]').scrollIntoViewIfNeeded();
await admin.waitForTimeout(150);
await admin.screenshot({ path: path.join(OUT, '805-usage-costs.png') });
const today = await admin.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
await admin.locator('#usage-from').fill(today);
await admin.locator('#usage-to').fill(today);
await admin.waitForTimeout(250);
check('Περίοδος σήμερα: ίδιο σύνολο', /1\.243,00 €/.test(await total()), await total());
await admin.locator('#usage-from').fill('2020-01-01');
await admin.locator('#usage-to').fill('2020-01-31');
await admin.waitForTimeout(250);
check('Παλιά περίοδος: καμία κατανάλωση', (await admin.locator('[data-usage-cost-total]').count()) === 0 && /Δεν υπάρχει κατανάλωση/.test(await text(admin.locator('main'))));
await admin.locator('#usage-from').fill('');
await admin.locator('#usage-to').fill('');
await admin.waitForTimeout(200);
await admin.getByLabel('Φίλτρο εργάτη').selectOption({ label: 'Μαρία' });
await admin.waitForTimeout(200);
check('Φίλτρο εργάτη: το σύνολό του', /3,00 €/.test(await total()) && !/1\.243/.test(await total()), await total());
await admin.getByLabel('Φίλτρο εργάτη').selectOption({ label: 'Όλοι οι εργάτες' });

// ── 7. Διαγραφή και Αντικατάσταση ──
await admin.locator('nav button', { hasText: 'Απόθεμα' }).click();
await admin.waitForTimeout(500);
await admin.getByPlaceholder('Αναζήτηση είδους').fill('Σκόνη');
await admin.waitForTimeout(300);
const skoniId = await itemId('Σκόνη 5kg');
await admin.getByText('Σκόνη 5kg', { exact: true }).first().click();
await admin.getByRole('button', { name: /Διαγραφή/ }).first().click();
await admin.waitForTimeout(250);
const confirm = admin.locator('.animate-sheet').getByRole('button', { name: 'Επιβεβαίωση', exact: true }).last();
await confirm.click();
check('7. Διαγραφή είδους: φεύγει και η τιμή', await waitFor(async () => (await getDoc(`itemPrices/${skoniId}`)) === undefined));
check('…αλλά τα snapshots μένουν', (await list('jobCosts')).length === 3);
await admin.getByPlaceholder('Αναζήτηση είδους').fill('');
await admin.waitForTimeout(300);
await openImport(admin);
await uploadCsv(admin, 'replace.csv', 'Όνομα;Τιμή\nΝέο είδος 1L;1,00\n');
await row(admin, 'Νέο είδος 1L').waitFor({ timeout: 8000 });
await admin.locator('.animate-sheet').getByRole('button', { name: 'Αντικατάσταση', exact: true }).click();
await admin.waitForTimeout(150);
await doImport(admin);
check('Αντικατάσταση: μένει μόνο η νέα τιμή', await waitFor(async () => (await list('itemPrices')).length === 1 && (await list('items')).length === 1));
check('…με το νέο είδος', (await priceOf('Νέο είδος 1L')) === 1);

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
