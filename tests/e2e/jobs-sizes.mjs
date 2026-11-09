// Check-in με όλα τα αναλώσιμα, μέγεθος από εργάτη, απορρίψεις rules (360px, δοκιμαστικοί emulators).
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
const DOCS = 'projects/demo-stocktracer/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'jobs-sizes.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await fetch(ROOT, { method: 'DELETE' });
const signIn = async (t) => (await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, returnSecureToken: true }) })).json()).idToken;
const user = async (label, code) => {
  const r = await provision(label, code);
  if (r.error) throw new Error(`register ${label}: ${r.error.message}`);
  const token = await signIn(r.result.token);
  return { token, uid: JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).user_id, label };
};
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=800`, { headers: OWNER })).json()).documents || [];
const getDoc = async (p) => (await (await fetch(`${FS}/${p}`, { headers: OWNER })).json()).fields || {};
const idOf = (d) => d.name.split('/').pop();
const S = (v) => ({ stringValue: v });

await user('Διαχειριστής', '9999');
const maria = await user('Μαρία', '1111');

const putItem = (id, name, { size, active = false, kind = 'consumable', category = 'Υγρά' } = {}) => fetch(`${FS}/items/${id}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: {
  name: S(name), category: S(category), kind: S(kind), unit: S('τεμ.'), quantity: { integerValue: '0' }, minQuantity: { integerValue: '0' }, location: S('Κεντρική αποθήκη'), status: S('none'), usageActive: { booleanValue: active }, ...(size ? { packageSizeMl: { integerValue: String(size) } } : {}),
} }) });
await putItem('active', 'Χλωρίνη', { size: 1000, active: true });
await putItem('deter', 'Απορρυπαντικό');      // χωρίς συσκευασία
await putItem('polish', 'Γυαλιστικό');        // χωρίς συσκευασία
await putItem('waxx', 'Κερί', { size: 500 }); // με συσκευασία, όχι ενεργό
await putItem('reject', 'Ζελέ');              // για την απόρριψη
await putItem('restart', 'Ιώδιο');            // για την απόρριψη μετά από επανεκκίνηση
await putItem('machine', 'Μηχανή δαπέδου', { kind: 'machine', category: 'Μηχανήματα' });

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
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const toast = (page, text) => page.locator('[role="status"], [role="alert"]', { hasText: text }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const audit = async (page, name) => {
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button, [role="dialog"] button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44; }).map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 20))
  );
  check(`${name}: χωρίς οριζόντια κύλιση`, over <= 0, over > 0 ? `+${over}px` : '');
  check(`${name}: κουμπιά ≥ 44px`, small.length === 0, small.join(', '));
};
const product = (page, name) => page.locator(`[data-product="${name}"]`);
const productNames = (page) => page.locator('[data-option]').evaluateAll((els) => els.map((e) => e.getAttribute('data-option')));
const bottle = (page, name, i = 0) => page.locator(`[data-bottle="${name}"]`).nth(i);
const add = async (page, name) => {
  const card = page.locator(`[data-product="${name}"]`);
  if (await card.count()) return card.getByRole('button', { name: /Ένα περισσότερο/ }).click();
  await page.getByPlaceholder('Αναζήτηση προϊόντος').click();
  await page.locator(`[data-option="${name}"]`).click();
};
const search = (page) => page.getByPlaceholder('Αναζήτηση προϊόντος');
const field = (page) => page.locator('#job-project');
const openTab = (page) => page.locator('nav button', { hasText: 'Εργασίες' }).click();
const action = (page, re) => page.locator('.fixed.bottom-0 button', { hasText: re });
const sheet = (page) => page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' });
const pick = (page, name, chip) => sheet(page).getByRole('radio', { name: chip, exact: true }).click().then(() => sheet(page).locator('button[type="submit"]').click());
const newProject = async (page, name) => {
  await field(page).fill(name);
  await page.getByRole('option', { name: new RegExp(`Νέο έργο «${name}»`) }).click();
  await page.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
};
const changeProject = (page) => page.getByRole('button', { name: 'Αλλαγή έργου' }).click();
const bottlesOfJob = async (jobId) => (await list('jobConsumables')).filter((d) => d.fields.jobId?.stringValue === jobId);
const jobsAt = async (loc) => (await list('jobs')).filter((d) => d.fields.locationName?.stringValue === loc);
const finishJob = async (page, names) => {
  for (const [name, value] of names) await bottle(page, name).getByRole('radio', { name: value, exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(PHOTO);
  await page.locator('[data-photo] img').waitFor({ timeout: 15000 });
  await waitFor(async () => !(await action(page, /Ολοκλήρωση/).isDisabled()));
  await action(page, /Ολοκλήρωση/).click();
  await page.getByText('Σύνοψη κατανάλωσης').waitFor();
};
const submit = async (page) => {
  await action(page, /Υποβολή/).click();
  await page.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
};

const admin = await phone();
const worker = await phone();
await login(admin, 'Διαχειριστής', '9999');
await login(worker, 'Μαρία', '1111');
await openTab(worker);
await worker.waitForTimeout(400);
await newProject(worker, 'Γραφεία');
const projectId = 'project-γραφεια';

// ── 1. Λίστα ──
await search(worker).click();
check('1. Κενή αναζήτηση: όλα τα αναλώσιμα, πρώτα τα ενεργά', (await productNames(worker)).join(',') === 'Χλωρίνη,Απορρυπαντικό,Γυαλιστικό,Ζελέ,Ιώδιο,Κερί', (await productNames(worker)).join(','));
await search(worker).fill('μηχανη');
await worker.waitForTimeout(150);
check('Μηχάνημα: δεν εμφανίζεται ούτε με αναζήτηση', (await worker.locator('[data-option]').count()) === 0);
await search(worker).fill('κερι');
await add(worker, 'Κερί');
check('Είδος με συσκευασία, όχι ενεργό: ένα πάτημα, χωρίς φύλλο', (await sheet(worker).count()) === 0 && /1\s*τεμ/.test(await action(worker, /Έναρξη/).innerText()));
await product(worker, 'Κερί').getByRole('button', { name: /Ένα λιγότερο/ }).click();
await search(worker).fill('απορρυπαντικο');
check('Αναζήτηση χωρίς τόνους βρίσκει είδος χωρίς συσκευασία', (await productNames(worker)).join(',') === 'Απορρυπαντικό' && /Διαλέγεις μέγεθος/.test(await worker.locator('[data-option="Απορρυπαντικό"]').innerText()));

// ── 2. Φύλλο μεγέθους ──
await add(worker, 'Απορρυπαντικό');
await sheet(worker).waitFor();
const chips = (await sheet(worker).getByRole('radio').allInnerTexts()).map((t) => t.trim());
check('2. Chips', chips.join(',') === '500 ml,750 ml,1 L,4 L,Άλλο', chips.join(','));
const confirm = sheet(worker).locator('button[type="submit"]');
check('Χωρίς επιλογή: ανενεργό', await confirm.isDisabled());
await audit(worker, '300-size-sheet');
await sheet(worker).getByRole('radio', { name: 'Άλλο', exact: true }).click();
const custom = sheet(worker).locator('#job-size-custom');
for (const bad of ['49', '20001', 'abc', '']) { await custom.fill(bad); check(`«Άλλο» ${bad || '(κενό)'}: ανενεργό`, await confirm.isDisabled()); }
await custom.fill('750.5');
check('«Άλλο» 750.5: στρογγυλεύει σε 751 ml', /751 ml/.test(await confirm.innerText()), await confirm.innerText());
await audit(worker, '301-size-other');
await sheet(worker).getByRole('radio', { name: '750 ml', exact: true }).click();
await confirm.click();
check('Επιλογή: κλείνει και μπαίνει στο πρόχειρο', (await sheet(worker).count()) === 0 && /Μπουκάλι 750 ml/.test(await product(worker, 'Απορρυπαντικό').innerText()));
await add(worker, 'Απορρυπαντικό');
check('Το + κρατά το μέγεθος, χωρίς φύλλο', (await sheet(worker).count()) === 0 && /2\s*τεμ/.test(await action(worker, /Έναρξη/).innerText()));
await worker.waitForTimeout(150);
check('Το επιλεγμένο μένει ως κάρτα κάτω από την αναζήτηση', (await product(worker, 'Απορρυπαντικό').count()) === 1);
await worker.reload();
await openTab(worker);
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor({ timeout: 10000 });
await worker.locator('[data-product="Απορρυπαντικό"]').waitFor({ timeout: 10000 });
check('Reload: τεμάχια και μέγεθος κρατήθηκαν', /2\s*τεμ/.test(await action(worker, /Έναρξη/).innerText()) && /Μπουκάλι 750 ml/.test(await product(worker, 'Απορρυπαντικό').innerText()));
await product(worker, 'Απορρυπαντικό').getByRole('button', { name: /Ένα λιγότερο/ }).click();
await product(worker, 'Απορρυπαντικό').getByRole('button', { name: /Ένα λιγότερο/ }).click();
await search(worker).fill('απορρ');
await add(worker, 'Απορρυπαντικό');
await sheet(worker).waitFor();
check('Το τελευταίο μέγεθος προεπιλεγμένο', (await sheet(worker).getByRole('radio', { name: '750 ml', exact: true }).getAttribute('aria-checked')) === 'true');
await sheet(worker).locator('button[type="submit"]').click();
await add(worker, 'Απορρυπαντικό');
await search(worker).fill('');
await worker.keyboard.press('Escape');

// ── 3. Έναρξη και μέγεθος ──
await action(worker, /Έναρξη/).click();
await bottle(worker, 'Απορρυπαντικό').waitFor();
check('3. Βήμα 2: «Μπουκάλι 750 ml»', /Μπουκάλι 750 ml/.test(await bottle(worker, 'Απορρυπαντικό').innerText()));
let job1;
await waitFor(async () => { [job1] = await jobsAt('Γραφεία'); return job1 && (await bottlesOfJob(idOf(job1))).length === 2; });
const job1Bottles = await bottlesOfJob(idOf(job1));
check('Server: packageSizeSnapshot = 750 (δεκτό από τα rules)', job1Bottles.length === 2 && job1Bottles.every((b) => b.fields.packageSizeSnapshot.integerValue === '750'));
const deterAfter = await getDoc('items/deter');
check('Το είδος ΔΕΝ άλλαξε', deterAfter.packageSizeMl === undefined && deterAfter.usageActive?.booleanValue === false);
await worker.getByRole('button', { name: 'Πίσω', exact: true }).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
await add(worker, 'Απορρυπαντικό');
check('Διόρθωση: το + κρατά 750 ml', await waitFor(async () => { const b = await bottlesOfJob(idOf(job1)); return b.length === 3 && b.every((x) => x.fields.packageSizeSnapshot.integerValue === '750'); }));
check('…χωρίς φύλλο', (await sheet(worker).count()) === 0);
await product(worker, 'Απορρυπαντικό').getByRole('button', { name: /Ένα λιγότερο/ }).click();
await waitFor(async () => (await bottlesOfJob(idOf(job1))).length === 2);
await action(worker, /Συνέχεια/).click();
await bottle(worker, 'Απορρυπαντικό').waitFor();
await bottle(worker, 'Απορρυπαντικό', 0).getByRole('radio', { name: 'Άδειο', exact: true }).click();
await bottle(worker, 'Απορρυπαντικό', 1).getByRole('radio', { name: '½', exact: true }).click();
await worker.locator('input[type="file"]').setInputFiles(PHOTO);
await worker.locator('[data-photo] img').waitFor({ timeout: 15000 });
await waitFor(async () => !(await action(worker, /Ολοκλήρωση/).isDisabled()));
await action(worker, /Ολοκλήρωση/).click();
await worker.getByText('Σύνοψη κατανάλωσης').waitFor();
check('Σύνοψη: 750 + 375 = 1,13 L', /1,13 L/.test(await worker.locator('main').innerText()), (await worker.locator('main').innerText()).replace(/\s+/g, ' ').slice(60, 200));
await submit(worker);

// ── 4. Σειρά και ιστορικό ──
check('4. Server: ιστορικό έργου σε ml', await waitFor(async () => {
  const s = await getDoc(`locationStats/${encodeURIComponent(projectId)}`);
  return s.products?.mapValue?.fields?.deter?.arrayValue?.values?.length === 1;
}));
await worker.waitForTimeout(500);
await search(worker).click();
const order = await productNames(worker);
check('Πρώτα του έργου (έστω και χωρίς συσκευασία), μετά τα ενεργά', order.slice(0, 2).join(',') === 'Απορρυπαντικό,Χλωρίνη', order.join(','));
await worker.keyboard.press('Escape');
await search(worker).fill('ο');
await worker.waitForTimeout(150);
const searched = await productNames(worker);
check('Με αναζήτηση: ίδια σειρά, μετά τα υπόλοιπα', searched[0] === 'Απορρυπαντικό' && searched.includes('Ιώδιο'), searched.join(','));
await search(worker).fill('');
await worker.keyboard.press('Escape');
await audit(worker, '302-checkin-list');

// ── 5. Ανωμαλία με είδος χωρίς συσκευασία και μικτά μεγέθη ──
const statsNow = await getDoc(`locationStats/${encodeURIComponent(projectId)}`);
await fetch(`${FS}/locationStats/${encodeURIComponent(projectId)}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { jobIds: statsNow.jobIds, products: { mapValue: { fields: { deter: { arrayValue: { values: [{ integerValue: '400' }, { integerValue: '400' }, { integerValue: '400' }] } } } } } } }) });
await worker.waitForTimeout(800);
await add(worker, 'Απορρυπαντικό');
await sheet(worker).waitFor();
await pick(worker, 'Απορρυπαντικό', '1 L');
await action(worker, /Έναρξη/).click();
await bottle(worker, 'Απορρυπαντικό').waitFor();
await finishJob(worker, [['Απορρυπαντικό', 'Άδειο']]);
const warn = (await worker.locator('[data-anomaly="Απορρυπαντικό"]').innerText().catch(() => '')).replace(/\s+/g, ' ');
check('5. Κάρτα ανωμαλίας: 1 L πάνω από 400 ml', /Απορρυπαντικό: πάνω από το συνηθισμένο/.test(warn) && /400 ml/.test(warn), warn);
await worker.waitForTimeout(1500);
await submit(worker);
const flagged = await waitFor(async () => (await jobsAt('Γραφεία')).some((d) => d.fields.anomaly?.booleanValue === true), 8000);
check('Server: ένδειξη ανωμαλίας', flagged);
const stats = await getDoc(`locationStats/${encodeURIComponent(projectId)}`);
check('Ιστορικό: κατανάλωση σε ml, ανεξάρτητα από το μέγεθος (750 και 1000)', (stats.products?.mapValue?.fields?.deter?.arrayValue?.values || []).map((v) => Number(v.integerValue ?? v.doubleValue)).join(',') === '400,400,400,1000', JSON.stringify(stats.products?.mapValue?.fields?.deter));

// ── 6. Κενή κατάσταση ──
await search(worker).fill('ζζζζ');
await worker.waitForTimeout(150);
const empty = worker.locator('[data-checkin-empty]');
check('6. Εργάτης: κείμενο χωρίς κουμπί', /Δεν βρέθηκε\. Ζήτησε από τον Διαχειριστή να το προσθέσει στο Απόθεμα\./.test(await empty.innerText()) && (await empty.getByRole('button').count()) === 0);
await search(worker).fill('');
await worker.keyboard.press('Escape');
await openTab(admin);
await admin.waitForTimeout(400);
await newProject(admin, 'Διοίκηση');
await search(admin).fill('ζζζζ');
await admin.waitForTimeout(150);
const adminEmpty = admin.locator('[data-checkin-empty]');
check('Διαχειριστής: ίδιο κείμενο + «Νέο είδος»', /Δεν βρέθηκε\./.test(await adminEmpty.innerText()) && (await adminEmpty.getByRole('button', { name: 'Νέο είδος' }).count()) === 1);
await audit(admin, '303-admin-empty');
await adminEmpty.getByRole('button', { name: 'Νέο είδος' }).click();
await admin.waitForTimeout(400);
check('Ανοίγει το ItemModal', (await admin.locator('.animate-sheet').count()) === 1);
await admin.locator('.animate-sheet button[aria-label], .animate-sheet button', { hasText: /Ακύρωση/ }).first().click();
await admin.waitForTimeout(300);

// ── 7. Rules μέσω API ──
{
  const auth = (u) => ({ Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' });
  const commit = (u, writes) => fetch(`${FS}:commit`, { method: 'POST', headers: auth(u), body: JSON.stringify({ writes }) }).then((r) => r.status);
  const stamp = (...f) => f.map((fieldPath) => ({ fieldPath, setToServerValue: 'REQUEST_TIME' }));
  const t = Date.now();
  const newJob = (id, productId, productName, snapshot) => commit(maria, [
    { update: { name: `${DOCS}/jobs/${id}`, fields: { locationId: S(projectId), locationName: S('Γραφεία'), locationAddress: S(''), workerId: S(maria.uid), workerName: S('Μαρία'), status: S('in_progress') } }, currentDocument: { exists: false }, updateTransforms: stamp('createdAt', 'checkinAt', 'updatedAt') },
    { update: { name: `${DOCS}/jobConsumables/${id}-b`, fields: { jobId: S(id), workerId: S(maria.uid), locationId: S(projectId), productId: S(productId), productName: S(productName), packageSizeSnapshot: snapshot, remainingFraction: { nullValue: null }, consumedAmount: { nullValue: null } } }, currentDocument: { exists: false }, updateTransforms: stamp('createdAt') },
  ]);
  const int = (v) => ({ integerValue: String(v) });
  const dbl = (v) => ({ doubleValue: v });
  const cases = [
    ['χωρίς συσκευασία, 750', 'polish', 'Γυαλιστικό', int(750), 200],
    ['χωρίς συσκευασία, 50 (κάτω όριο)', 'polish', 'Γυαλιστικό', int(50), 200],
    ['χωρίς συσκευασία, 20000 (πάνω όριο)', 'polish', 'Γυαλιστικό', int(20000), 200],
    ['χωρίς συσκευασία, 750.5', 'polish', 'Γυαλιστικό', dbl(750.5), 403],
    ['χωρίς συσκευασία, 49', 'polish', 'Γυαλιστικό', int(49), 403],
    ['χωρίς συσκευασία, 20001', 'polish', 'Γυαλιστικό', int(20001), 403],
    ['χωρίς συσκευασία, 0', 'polish', 'Γυαλιστικό', int(0), 403],
    ['χωρίς συσκευασία, κείμενο', 'polish', 'Γυαλιστικό', S('750'), 403],
    ['με συσκευασία, σωστό μέγεθος', 'waxx', 'Κερί', int(500), 200],
    ['με συσκευασία, ψεύτικο μέγεθος', 'waxx', 'Κερί', int(750), 403],
    ['μηχάνημα', 'machine', 'Μηχανή δαπέδου', int(750), 403],
    ['ανύπαρκτο είδος', 'nothing', 'Τίποτα', int(750), 403],
  ];
  let i = 0;
  for (const [name, id, label, size, expected] of cases) {
    const status = await newJob(`api-${t}-${i++}`, id, label, size);
    check(`7. Rules: ${name} → ${expected}`, status === expected, String(status));
  }
  for (const d of await list('jobs')) if (idOf(d).startsWith('api-')) await fetch(`${FS}/jobs/${idOf(d)}`, { method: 'DELETE', headers: OWNER });
  for (const d of await list('jobConsumables')) if (idOf(d).startsWith('api-')) await fetch(`${FS}/jobConsumables/${idOf(d)}`, { method: 'DELETE', headers: OWNER });
}

// ── 8. Απόρριψη μετά από offline ──
await changeProject(worker);
await newProject(worker, 'Απόρριψη');
await worker.context().setOffline(true);
await worker.waitForTimeout(500);
await search(worker).fill('ζελε');
await add(worker, 'Ζελέ');
await sheet(worker).waitFor();
await pick(worker, 'Ζελέ', '1 L');
await search(worker).fill('');
await worker.keyboard.press('Escape');
await action(worker, /Έναρξη/).click();
await bottle(worker, 'Ζελέ').waitFor({ timeout: 5000 });
check('8. Offline: το μπουκάλι φαίνεται ως μη αποθηκευμένο', /Δεν έχει αποθηκευτεί ακόμη/.test(await bottle(worker, 'Ζελέ').innerText()));
await audit(worker, '304-bottle-pending');
// Στο μεταξύ ο Διαχειριστής ορίζει άλλο μέγεθος στο είδος.
await fetch(`${FS}/items/reject?updateMask.fieldPaths=packageSizeMl`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { packageSizeMl: { integerValue: '750' } } }) });
await worker.waitForTimeout(5500); // να φύγει το toast της αναμονής
await worker.context().setOffline(false);
check('Επανέρχεται η σύνδεση: toast λάθους με το όνομα', await toast(worker, 'Το «Ζελέ» δεν αποθηκεύτηκε. Πρόσθεσέ το ξανά.'));
await audit(worker, '305-bottle-rejected');
check('Το μπουκάλι δεν φαίνεται πια', await waitFor(async () => (await worker.locator('[data-bottle="Ζελέ"]').count()) === 0));
check('Η οθόνη γύρισε στο βήμα 1', await waitFor(async () => (await worker.locator('[data-step-indicator]').innerText()) === 'Βήμα 1 από 2 · Check-in'));
check('Στον server δεν υπάρχει εργασία', (await jobsAt('Απόρριψη')).length === 0);
check('Χωρίς γενικό μήνυμα «ελέγξτε τη σύνδεση»', (await worker.locator('[role="status"], [role="alert"]', { hasText: 'Ελέγξτε τη σύνδεση' }).count()) === 0);
await search(worker).fill('ζελε');
await add(worker, 'Ζελέ');
check('Ξαναπροσθήκη: χρησιμοποιεί το μέγεθος του είδους, χωρίς φύλλο', (await sheet(worker).count()) === 0 && /Μπουκάλι 750 ml/.test(await product(worker, 'Ζελέ').innerText()));
await product(worker, 'Ζελέ').getByRole('button', { name: /Ένα λιγότερο/ }).click();
await search(worker).fill('');
await worker.keyboard.press('Escape');

// ── 9. Απόρριψη μετά από επανεκκίνηση χωρίς σύνδεση (δεν υπάρχει πια promise) ──
const FIRESTORE = '**/*8180*/**';
await worker.route(FIRESTORE, (r) => r.abort());
await worker.waitForTimeout(1500);
await search(worker).fill('ιωδιο');
await add(worker, 'Ιώδιο');
await sheet(worker).waitFor();
await pick(worker, 'Ιώδιο', '500 ml');
await search(worker).fill('');
await worker.keyboard.press('Escape');
await action(worker, /Έναρξη/).click();
await bottle(worker, 'Ιώδιο').waitFor({ timeout: 5000 });
await fetch(`${FS}/items/restart?updateMask.fieldPaths=packageSizeMl`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { packageSizeMl: { integerValue: '750' } } }) });
await worker.reload();
await openTab(worker);
check('9. Επανεκκίνηση χωρίς server: το μπουκάλι είναι ακόμη στη συσκευή', await bottle(worker, 'Ιώδιο').waitFor({ timeout: 15000 }).then(() => true, () => false));
await worker.unroute(FIRESTORE);
check('Επανέρχεται ο server: toast λάθους και μετά την επανεκκίνηση', await toast(worker, 'Το «Ιώδιο» δεν αποθηκεύτηκε'));
check('Το μπουκάλι δεν φαίνεται πια', await waitFor(async () => (await worker.locator('[data-bottle="Ιώδιο"]').count()) === 0));

// Έλεγχος ψευδούς συναγερμού: η αφαίρεση από τον ίδιο τον χρήστη δεν βγάζει toast.
await changeProject(worker);
await newProject(worker, 'Αφαίρεση');
await add(worker, 'Χλωρίνη');
await add(worker, 'Χλωρίνη');
await worker.context().setOffline(true);
await action(worker, /Έναρξη/).click();
await bottle(worker, 'Χλωρίνη').first().waitFor();
await worker.getByRole('button', { name: 'Πίσω', exact: true }).click();
await product(worker, 'Χλωρίνη').getByRole('button', { name: /Ένα λιγότερο/ }).click();
await worker.waitForTimeout(300);
await worker.context().setOffline(false);
await worker.waitForTimeout(3000);
check('Αφαίρεση από τον χρήστη: χωρίς toast απόρριψης', (await worker.locator('[role="status"], [role="alert"]', { hasText: 'δεν αποθηκεύτηκε' }).count()) === 0);

// ── 10. Μεγέθη από εργάτες ──
const openMenu = async (page, who, label) => {
  await page.locator('header button', { hasText: who }).first().click();
  await page.locator('header .animate-fade button', { hasText: label }).click();
  await page.waitForTimeout(400);
};
await openMenu(admin, 'Διαχειριστής', 'Κατανάλωση');
const row = admin.locator('[data-worker-size="Απορρυπαντικό"]');
check('10. «Μεγέθη από εργάτες»: το είδος με τα μεγέθη του, πιο συχνό πρώτο', (await admin.getByText('Μεγέθη από εργάτες').count()) === 1 && /Ορισμός 750 ml · 2 μπουκάλια/.test((await row.getByRole('button').first().innerText()).replace(/\s+/g, ' ')) && (await row.getByRole('button').count()) === 2, (await row.innerText().catch(() => '')).replace(/\s+/g, ' '));
await audit(admin, '306-worker-sizes');
await row.getByRole('button').first().click();
const setOk = await waitFor(async () => { const d = await getDoc('items/deter'); return d.packageSizeMl?.integerValue === '750' && d.usageActive?.booleanValue === true; });
check('Το κουμπί γράφει packageSizeMl + usageActive', setOk);
check('Το είδος φεύγει από τη λίστα', await waitFor(async () => (await admin.locator('[data-worker-size="Απορρυπαντικό"]').count()) === 0));
await changeProject(worker).catch(() => undefined);
await worker.waitForTimeout(300);
await field(worker).fill('Γραφεία');
await worker.getByRole('option', { name: /^Γραφεία/ }).click();
await worker.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
await add(worker, 'Απορρυπαντικό');
check('Μετά τον ορισμό: ένα πάτημα, 750 ml', (await sheet(worker).count()) === 0 && /Μπουκάλι 750 ml/.test(await product(worker, 'Απορρυπαντικό').innerText()));

await browser.close();
const unexpected = pageErrors.filter((m) => !/permission|Missing or insufficient/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
