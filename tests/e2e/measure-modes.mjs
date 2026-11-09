// Τρόπος μέτρησης: υγρό, τεμάχιο, εξοπλισμός. Ροή εργάτη, κόστος, rules, αναφορά (δοκιμαστικοί emulators, 360px).
import { mkdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
const save = () => writeFile(path.join(HERE, 'measure-modes.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await fetch(ROOT, { method: 'DELETE' });
const S = (v) => ({ stringValue: v });
const I = (v) => ({ integerValue: String(v) });
const T = (ms) => ({ timestampValue: new Date(ms).toISOString() });
const NULL = { nullValue: null };
const signIn = async (t) => (await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, returnSecureToken: true }) })).json()).idToken;
const tokenFor = async (label, code) => {
  const r = await provision(label, code);
  const token = await signIn(r.result.token);
  return { token, uid: JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).user_id };
};
const put = (p, fields) => fetch(`${FS}/${p}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) });
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=300`, { headers: OWNER })).json()).documents || [];
const getDoc = async (p) => (await (await fetch(`${FS}/${p}`, { headers: OWNER })).json()).fields;
const num = (v) => Number(v?.doubleValue ?? v?.integerValue);
const putItem = (id, name, extra = {}) => put(`items/${id}`, { name: S(name), category: S('Άλλο'), kind: S('consumable'), unit: S('τεμ.'), quantity: I(0), minQuantity: I(0), location: S('Κεντρική αποθήκη'), status: S('none'), ...extra });

await tokenFor('Διαχειριστής', '9999');
const maria = await tokenFor('Μαρία', '1111');
await putItem('liquid', 'Χλωρίνη', { packageSizeMl: I(1000) });
await putItem('gloves', 'Γάντια', { measureMode: S('piece') });
await putItem('wire', 'Σύρμα', { measureMode: S('piece') });
await putItem('cart', 'Καρότσι', { measureMode: S('equipment') });
await putItem('old', 'Παλαιό', { measureMode: S('piece') });
await put('itemPrices/liquid', { price: I(2) });
await put('itemPrices/gloves', { price: I(5) });

// Εργασία που υποβλήθηκε πριν το είδος γίνει τεμάχιο: πρέπει να μείνει όπως ήταν.
const now = Date.now();
await put('jobs/oldJob', { locationId: S('project-old'), locationName: S('Παλιό'), locationAddress: S(''), workerId: S(maria.uid), workerName: S('Μαρία'), status: S('submitted'), createdAt: T(now - 86400000), checkinAt: T(now - 86400000), checkoutAt: T(now - 86000000), updatedAt: T(now - 86000000) });
await put('jobConsumables/oldBottle', { jobId: S('oldJob'), workerId: S(maria.uid), locationId: S('project-old'), productId: S('old'), productName: S('Παλαιό'), packageSizeSnapshot: I(750), remainingFraction: { doubleValue: 0.5 }, consumedAmount: I(375), createdAt: T(now - 86400000) });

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
const waitFor = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
const action = (page, re) => page.locator('.fixed.bottom-0 button', { hasText: re });
const search = (page) => page.getByPlaceholder('Αναζήτηση προϊόντος');
const add = async (page, name) => {
  const card = page.locator(`[data-product="${name}"]`);
  if (await card.count()) return card.getByRole('button', { name: /Ένα περισσότερο/ }).click();
  await search(page).click();
  await page.locator(`[data-option="${name}"]`).click();
};
const audit = async (page, name, scope) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const small = await page.evaluate((s) => [...document.querySelectorAll(`${s} button`)].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44; }).map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 20)), scope);
  check(`${name}: χωρίς οριζόντια κύλιση`, over <= 0, over > 0 ? `+${over}px` : '');
  check(`${name}: κουμπιά ≥ 44px`, small.length === 0, small.join(', '));
};

// ── 1. Βήμα 1 ──
const worker = await phone();
await login(worker, 'Μαρία', '1111');
await worker.locator('nav button', { hasText: 'Εργασίες' }).click();
await worker.waitForTimeout(400);
await worker.locator('#job-project').fill('Γραφεία');
await worker.getByRole('option', { name: /Νέο έργο «Γραφεία»/ }).click();
await search(worker).click();
await worker.locator('[data-option="Γάντια"]').waitFor();
check('1. Ο εξοπλισμός δεν εμφανίζεται', (await worker.locator('[data-option="Καρότσι"]').count()) === 0);
check('Το τεμάχιο εμφανίζεται με «τεμ.», χωρίς μέγεθος', /τεμ\./.test(await text(worker.locator('[data-option="Γάντια"]'))) && !/ml|Διαλέγεις/.test(await text(worker.locator('[data-option="Γάντια"]'))), await text(worker.locator('[data-option="Γάντια"]')));
await worker.locator('[data-option="Γάντια"]').click();
await worker.waitForTimeout(250);
check('Καμία ερώτηση για ml', (await worker.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).count()) === 0);
await add(worker, 'Γάντια');
await add(worker, 'Σύρμα');
await add(worker, 'Χλωρίνη');
check('Η κάρτα γράφει «τεμ.»', /Γάντια τεμ\./.test(await text(worker.locator('[data-product="Γάντια"]'))) && !/Μπουκάλι|ml/.test(await text(worker.locator('[data-product="Γάντια"]'))));
await audit(worker, '900-checkin', 'main');
await action(worker, /Έναρξη/).click();
await worker.locator('[data-bottle]').first().waitFor();

// ── 2. Βήμα 2 ──
const piece = (name, i = 0) => worker.locator(`[data-bottle="${name}"]`).nth(i);
check('2. Το τεμάχιο έχει μόνο Ναι/Όχι', (await piece('Γάντια').getByRole('radio').count()) === 2 && /Τελείωσε; Ναι Όχι/.test(await text(piece('Γάντια'))), await text(piece('Γάντια')));
check('Χωρίς μπουκάλι ή ml', !/μπουκάλι|ml/i.test(await text(piece('Γάντια'))) && /Τεμάχιο 1\/2/.test(await text(piece('Γάντια'))), await text(piece('Γάντια')));
check('Το υγρό κρατά τα 5 κουμπιά', (await piece('Χλωρίνη').getByRole('radio').count()) === 5);
check('Ο υπότιτλος αναφέρει και τα δύο', /μπουκάλι και τεμάχιο/.test(await text(worker.locator('main'))));
await audit(worker, '901-checkout', 'main');
await piece('Γάντια', 0).getByRole('radio', { name: 'Ναι', exact: true }).click();
await piece('Γάντια', 1).getByRole('radio', { name: 'Όχι', exact: true }).click();
await piece('Σύρμα').getByRole('radio', { name: 'Ναι', exact: true }).click();
await piece('Χλωρίνη').getByRole('radio', { name: '½', exact: true }).click();
check('Η απάντηση αποθηκεύεται', await waitFor(async () => {
  const rows = (await list('jobConsumables')).filter((d) => d.fields.productId.stringValue === 'gloves');
  return rows.map((d) => `${num(d.fields.remainingFraction)}/${num(d.fields.consumedAmount)}/${d.fields.measureMode?.stringValue}/${num(d.fields.packageSizeSnapshot)}`).sort().join() === '0/1/piece/0,1/0/piece/0';
}));
await waitFor(async () => !(await action(worker, /Ολοκλήρωση/).isDisabled()));
await worker.waitForTimeout(300);
await action(worker, /Ολοκλήρωση/).click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();

// ── 3. Σύνοψη ──
const total = (page, name) => page.locator(`[data-total="${name}"]`);
check('3. Σύνοψη: τεμ. και τελείωσε/επέστρεψε', /Γάντια 1 τεμ\. τελείωσε · 1 τεμ\. επέστρεψε/.test(await text(total(worker, 'Γάντια'))), await text(total(worker, 'Γάντια')));
check('Σύνοψη: κανένα μπουκάλι ή ml στο τεμάχιο', !/μπουκάλι|ml/.test(await text(total(worker, 'Γάντια'))) && !/μπουκάλι|ml/.test(await text(total(worker, 'Σύρμα'))));
check('Σύνοψη: το υγρό όπως πριν', /Χλωρίνη 1 μπουκάλι 500 ml/.test(await text(total(worker, 'Χλωρίνη'))));
check('Σύνοψη: επιστροφές χωριστά', /Επιστρέφουν στην αποθήκη: 1 μπουκάλι · 1 τεμ\./.test(await text(worker.locator('main'))));
await audit(worker, '902-summary', 'main');
await action(worker, /Υποβολή/).click();
await search(worker).waitFor();

// ── 4. Server ──
check('4. Ο server έγραψε το κόστος', await waitFor(async () => (await list('jobCosts')).some((d) => d.fields.locationName?.stringValue === 'Γραφεία')));
const costDoc = (await list('jobCosts')).find((d) => d.fields.locationName.stringValue === 'Γραφεία');
const product = (id) => costDoc.fields.products.arrayValue.values.map((v) => v.mapValue.fields).find((f) => f.productId.stringValue === id);
check('Τεμάχιο που τελείωσε: ολόκληρη η τιμή', num(product('gloves').cost) === 5 && num(product('gloves').consumed) === 1 && product('gloves').measure?.stringValue === 'piece');
check('Τελείωσε χωρίς τιμή: χωρίς κόστος', product('wire').cost.nullValue !== undefined);
check('Υγρό: ανάλογο της κατανάλωσης', num(product('liquid').cost) === 1);
check('Σύνολο και «χωρίς»', num(costDoc.fields.costTotal) === 6 && num(costDoc.fields.uncosted) === 1, JSON.stringify([costDoc.fields.costTotal, costDoc.fields.uncosted]));
const job = (await list('jobs')).find((d) => d.fields.locationName.stringValue === 'Γραφεία');
check('Το totals σημειώνει τα τεμάχια', job.fields.totals.arrayValue.values.filter((v) => v.mapValue.fields.measure?.stringValue === 'piece').length === 2);
const statProducts = Object.keys((await list('locationStats'))[0].fields.products.mapValue.fields);
check('Το ιστορικό έργου κρατά μόνο τα υγρά', statProducts.join() === 'liquid', statProducts.join());
check('Ο Εργάτης δεν βλέπει τιμές', !/€/.test(await text(worker.locator('main'))));

// ── 5. Κάρτα και Λεπτομέρειες ──
const card = worker.locator('[data-last-submission]');
await card.waitFor();
check('5. Κάρτα: 3 προϊόντα, επιστροφές χωριστά', /3 προϊόντα Επιστρέφουν στην αποθήκη: 1 μπουκάλι · 1 τεμ\./.test(await text(card)), await text(card));
await card.locator('button[aria-expanded]').click();
check('Ανοιχτή κάρτα: τεμ. και τελείωσε', /1 τεμ\. τελείωσε/.test(await text(card.locator('[data-total="Σύρμα"]'))) && !/μπουκάλι|ml/.test(await text(card.locator('[data-total="Σύρμα"]'))));
await audit(worker, '903-card', '[data-last-submission]');
await card.getByRole('button', { name: /Λεπτομέρειες εργασίας/ }).click();
const sheet = worker.locator('[data-job-details]');
await sheet.waitFor();
const sheetPiece = sheet.locator('[data-bottle="Γάντια"]').first();
check('Λεπτομέρειες: ανενεργό, με την απάντηση', (await sheetPiece.getByRole('radio', { name: 'Ναι', exact: true }).getAttribute('aria-checked')) === 'true' && await sheetPiece.getByRole('radio').evaluateAll((els) => els.every((e) => e.disabled)) && /Τελείωσε/.test(await text(sheetPiece)));
check('Λεπτομέρειες: το άλλο επέστρεψε', /Επέστρεψε στην αποθήκη/.test(await text(sheet.locator('[data-bottle="Γάντια"]').nth(1))));
check('Λεπτομέρειες: κανένα ml στο τεμάχιο', !/ml/.test(await text(sheetPiece)));
await audit(worker, '904-details', '[data-job-details]');
await sheet.getByRole('button', { name: 'Κλείσιμο', exact: true }).click();
await sheet.waitFor({ state: 'detached' });

// ── 6. Παλιά εργασία ──
await worker.getByRole('button', { name: 'Αλλαγή έργου' }).click();
await worker.locator('[data-job="Παλιό"]').click();
await sheet.waitFor();
check('6. Παλιά εργασία: μένει μπουκάλι με ml', /Μπουκάλι 750 ml/.test(await text(sheet.locator('[data-bottle="Παλαιό"]'))) && (await sheet.locator('[data-bottle="Παλαιό"] [role="radio"]').count()) === 5 && /375 ml/.test(await text(sheet)), await text(sheet.locator('[data-bottle="Παλαιό"]')));
await sheet.getByRole('button', { name: 'Κλείσιμο', exact: true }).click();

// ── 7. Rules ──
await put('jobs/apiJob', { locationId: S('L'), locationName: S('Λ'), locationAddress: S(''), workerId: S(maria.uid), workerName: S('Μαρία'), status: S('in_progress'), createdAt: T(now), checkinAt: T(now), updatedAt: T(now) });
const asMaria = { Authorization: `Bearer ${maria.token}`, 'Content-Type': 'application/json' };
const newBottle = (productId, size, extra = {}) => fetch(`${FS}/jobConsumables`, { method: 'POST', headers: asMaria, body: JSON.stringify({ fields: { jobId: S('apiJob'), workerId: S(maria.uid), locationId: S('L'), productId: S(productId), productName: S(productId), packageSizeSnapshot: I(size), remainingFraction: NULL, consumedAmount: NULL, createdAt: T(now), ...extra } }) });
const PIECE = { measureMode: S('piece') };
check('7. Rules: ο εξοπλισμός απορρίπτεται', (await newBottle('cart', 750)).status === 403);
check('Rules: εξοπλισμός και ως τεμάχιο', (await newBottle('cart', 0, PIECE)).status === 403);
check('Rules: τεμάχιο με μέγεθος', (await newBottle('gloves', 750, PIECE)).status === 403);
check('Rules: τεμάχιο χωρίς το πεδίο', (await newBottle('gloves', 0)).status === 403);
check('Rules: υγρό δηλωμένο ως τεμάχιο', (await newBottle('liquid', 0, PIECE)).status === 403);
const pieceDoc = await newBottle('gloves', 0, PIECE);
check('Rules: σωστό τεμάχιο', pieceDoc.status === 200);
const pieceName = (await pieceDoc.json()).name.split('/').pop();
const answer = (id, remaining, consumed) => fetch(`${FS}/jobConsumables/${id}?updateMask.fieldPaths=remainingFraction&updateMask.fieldPaths=consumedAmount&updateMask.fieldPaths=updatedAt`, { method: 'PATCH', headers: asMaria, body: JSON.stringify({ fields: { remainingFraction: remaining, consumedAmount: consumed, updatedAt: T(now) } }) });
check('Rules: τεμάχιο με ½', (await answer(pieceName, { doubleValue: 0.5 }, { doubleValue: 0.5 })).status === 403);
check('Rules: τελείωσε με λάθος κατανάλωση', (await answer(pieceName, I(0), I(0))).status === 403);
check('Rules: τελείωσε, κατανάλωση 1', (await answer(pieceName, I(0), I(1))).status === 200);
check('Rules: επέστρεψε, κατανάλωση 0', (await answer(pieceName, I(1), I(0))).status === 200);
const liquidDoc = await newBottle('liquid', 1000);
check('Rules: το υγρό όπως πριν', liquidDoc.status === 200);
check('Rules: υγρό με ¾', (await answer((await liquidDoc.json()).name.split('/').pop(), { doubleValue: 0.75 }, I(250))).status === 200);
await fetch(`${FS}/jobs/apiJob`, { method: 'DELETE', headers: OWNER });
for (const d of (await list('jobConsumables')).filter((x) => x.fields.jobId.stringValue === 'apiJob')) await fetch(d.name.replace(/^.*documents/, FS), { method: 'DELETE', headers: OWNER });

// ── 8. Διαχειριστής ──
const admin = await phone();
await login(admin, 'Διαχειριστής', '9999');
await admin.goto(`${APP}?tab=usage`);
await admin.locator('[data-usage="Ανά προϊόν"]').waitFor({ timeout: 15000 });
await admin.waitForTimeout(600);
const usage = await text(admin.locator('[data-usage="Ανά προϊόν"]'));
check('8. Κατανάλωση: τεμ. ανά προϊόν', /Γάντια 1 τεμ\. τελείωσε · 1 τεμ\. επέστρεψε/.test(usage) && /Σύρμα 1 τεμ\. τελείωσε/.test(usage) && /Χλωρίνη 500 ml/.test(usage), usage);
check('Κατανάλωση: ανά έργο ενώνει ml και τεμ.', /Γραφεία 500 ml · 2 τεμ\. τελείωσαν · 1 τεμ\. επέστρεψε/.test(await text(admin.locator('[data-usage="Ανά έργο"]'))), await text(admin.locator('[data-usage="Ανά έργο"]')));
check('Κατανάλωση: παλιό μπουκάλι σε ml', /Παλαιό 375 ml/.test(usage));
check('Κατανάλωση: το κόστος μετρά το τεμάχιο', /6,00 €/.test(await text(admin.locator('[data-usage-cost-total]'))) && /χωρίς 1/.test(await text(admin.locator('[data-usage-cost-total]'))), await text(admin.locator('[data-usage-cost-total]')));
check('«Μεγέθη από εργάτες»: κανένα μη υγρό', (await admin.locator('[data-worker-size="Παλαιό"]').count()) === 0 && (await admin.locator('[data-worker-size="Γάντια"]').count()) === 0);
await audit(admin, '905-usage', 'main');

// ── 9. Φόρμα είδους ──
await admin.goto(APP);
await admin.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
await admin.waitForTimeout(1200);
await admin.getByRole('button', { name: 'Προσθήκη νέου είδους' }).click();
const measure = admin.locator('#item-measure');
await measure.waitFor();
const nameInput = admin.getByPlaceholder('π.χ. Χλωρίνη Ultra 4L');
await admin.getByPlaceholder('π.χ. Υγρά').fill('Βοηθητικά');
await nameInput.fill('Κουβάς σφουγγαρίσματος');
check('9. Φόρμα: ο κουβάς προτείνεται Εξοπλισμός', (await measure.inputValue()) === 'equipment');
check('Εξοπλισμός: χωρίς «Χρήση σε εργασίες»', (await admin.getByText('Χρήση σε εργασίες (check-in)').count()) === 0);
await nameInput.fill('Σφουγγάρια κουζίνας');
check('Τα σφουγγάρια προτείνονται Τεμάχιο', (await measure.inputValue()) === 'piece');
await admin.getByText('Χρήση σε εργασίες (check-in)').click();
check('Τεμάχιο: χωρίς πεδίο μεγέθους', (await admin.locator('#item-package-size').count()) === 0);
await measure.selectOption('liquid');
check('Υγρό: με πεδίο μεγέθους', (await admin.locator('#item-package-size').count()) === 1);
await nameInput.fill('Κάδος');
check('Η επιλογή του χρήστη δεν αλλάζει με το όνομα', (await measure.inputValue()) === 'liquid');
await admin.getByRole('button', { name: 'Ακύρωση', exact: true }).click();
await admin.getByText('Γάντια', { exact: true }).first().click();
await admin.getByRole('button', { name: /Επεξεργασία/ }).click();
await measure.waitFor();
check('Υπάρχον είδος: η αποθηκευμένη τιμή', (await measure.inputValue()) === 'piece');
await measure.selectOption('equipment');
await admin.getByRole('button', { name: /^(Αποθήκευση|Ενημέρωση)/ }).click();
check('Η αλλαγή γράφεται στο είδος', await waitFor(async () => (await getDoc('items/gloves')).measureMode?.stringValue === 'equipment'));
await worker.locator('#job-project').waitFor();
await worker.locator('#job-project').fill('Νέο');
await worker.getByRole('option', { name: /Νέο έργο «Νέο»/ }).click();
await search(worker).click();
await worker.locator('[data-option="Σύρμα"]').waitFor();
check('Ο εργάτης δεν το βλέπει πια', await waitFor(async () => (await worker.locator('[data-option="Γάντια"]').count()) === 0));

await browser.close();
const unexpected = pageErrors.filter((m) => !/Failed to fetch|network|ERR_FAILED/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
