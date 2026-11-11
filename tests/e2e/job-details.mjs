// Λεπτομέρειες εργασίας: «Τελευταία υποβολή», «Ολοκληρωμένες», Διαχειριστής, δικαιώματα, offline (360px).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { provision } from './provision.mjs';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { FS, ORG_PHOTO, ROOT, fillOrg } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const PHOTO = process.argv[2] ?? fileURLToPath(new URL('../../public/pwa-512.png', import.meta.url));
const APP = 'http://localhost:5273/';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'job-details.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await fetch(ROOT, { method: 'DELETE' });
const signIn = async (t) => (await (await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, returnSecureToken: true }) })).json()).idToken;
const user = async (label, code) => {
  const r = await provision(label, code);
  if (r.error) throw new Error(`register ${label}: ${r.error.message}`);
  const token = await signIn(r.result.token);
  return { token, uid: JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).user_id };
};
await user('Διαχειριστής', '9999');
const maria = await user('Μαρία', '1111');
await user('Νίκος', '2222');
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=300`, { headers: OWNER })).json()).documents || [];
const S = (v) => ({ stringValue: v });
const putItem = (id, name, size) => fetch(`${FS}/items/${id}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S(name), category: S('Υγρά'), kind: S('consumable'), unit: S('τεμ.'), quantity: { integerValue: '0' }, minQuantity: { integerValue: '0' }, location: S('Κεντρική αποθήκη'), status: S('none'), usageActive: { booleanValue: true }, packageSizeMl: { integerValue: String(size) } } }) });
await putItem('bleach', 'Χλωρίνη', 1000);
await putItem('glass', 'Υγρό τζαμιών', 750);
await fetch(`${FS}/locations/${encodeURIComponent('project-γραφεια')}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Γραφεία'), address: S('Αθηνάς 12'), active: { booleanValue: true } } }) });
await fetch(`${FS}/locationStats/${encodeURIComponent('project-γραφεια')}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { jobIds: { arrayValue: { values: [] } }, products: { mapValue: { fields: { bleach: { arrayValue: { values: [{ integerValue: '400' }, { integerValue: '400' }, { integerValue: '400' }] } } } } } } }) });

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
const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const action = (page, re) => page.locator('.fixed.bottom-0 button', { hasText: re });
const sheet = (page) => page.locator('[data-job-details]');
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
const audit = async (page, name, scope) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const small = await page.evaluate((s) => [...document.querySelectorAll(`${s} button`)].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 44; }).map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 20)), scope);
  check(`${name}: χωρίς οριζόντια κύλιση`, over <= 0, over > 0 ? `+${over}px` : '');
  check(`${name}: κουμπιά ≥ 44px`, small.length === 0, small.join(', '));
};
const closeSheet = async (page) => {
  await sheet(page).getByRole('button', { name: 'Κλείσιμο', exact: true }).click();
  await sheet(page).waitFor({ state: 'detached' });
};
const runJob = async (page, project, { isNew = true, picks, values, photo, note }) => {
  await page.locator('#job-project').fill(project);
  await page.getByRole('option', { name: isNew ? new RegExp(`Νέο έργο «${project}»`) : new RegExp(`^${project}`) }).click();
  await page.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
  for (const name of picks) {
    const card = page.locator(`[data-product="${name}"]`);
    if (await card.count()) await card.getByRole('button', { name: /Ένα περισσότερο/ }).click();
    else { await page.getByPlaceholder('Αναζήτηση προϊόντος').click(); await page.locator(`[data-option="${name}"]`).click(); }
  }
  await action(page, /Έναρξη/).click();
  await page.locator('[data-bottle]').first().waitFor();
  for (const [name, i, value] of values) await page.locator(`[data-bottle="${name}"]`).nth(i).getByRole('radio', { name: value, exact: true }).click();
  if (photo) {
    await page.locator('input[type="file"]').setInputFiles(PHOTO);
    await page.locator('[data-photo] img').waitFor({ timeout: 15000 });
    await waitFor(async () => (await list('jobs')).some((d) => d.fields.locationName?.stringValue === project && ORG_PHOTO.test(d.fields.checkoutPhotoPath?.stringValue || '')));
    await page.waitForTimeout(500);
  }
  await action(page, /Ολοκλήρωση/).click();
  await page.getByText('Σύνοψη κατανάλωσης').waitFor();
  if (note) await page.locator('#job-note').fill(note);
  await action(page, /Υποβολή/).click();
  await page.getByPlaceholder('Αναζήτηση προϊόντος').waitFor();
  await waitFor(async () => (await list('jobs')).some((d) => d.fields.locationName?.stringValue === project && d.fields.status?.stringValue === 'submitted' && d.fields.totals !== undefined));
  await page.waitForTimeout(400);
};
const clearProject = (page) => page.getByRole('button', { name: 'Αλλαγή έργου' }).click();

const worker = await phone();
await login(worker, 'Μαρία', '1111');
await worker.locator('nav button', { hasText: 'Εργασίες' }).click();
await worker.waitForTimeout(400);

// ── Εργασία με τα πάντα: 2 Χλωρίνες, 1 τζαμιών, φωτογραφία, σχόλιο, ανωμαλία ──
await runJob(worker, 'Γραφεία', { isNew: false, picks: ['Χλωρίνη', 'Χλωρίνη', 'Υγρό τζαμιών'], values: [['Χλωρίνη', 0, 'Άδειο'], ['Χλωρίνη', 1, '½'], ['Υγρό τζαμιών', 0, 'Γεμάτο']], photo: true, note: 'Έλειπε το καπάκι' });

// 1. Τελευταία υποβολή: μία κάρτα, κλειστή από προεπιλογή
const lastCard = worker.locator('[data-last-submission]');
const lastToggle = lastCard.locator('button[aria-expanded]');
const lastIsOpen = async () => (await lastToggle.getAttribute('aria-expanded')) === 'true' && (await lastToggle.locator('svg').evaluate((e) => e.classList.contains('rotate-180')));
const lastIsClosed = async () => (await lastToggle.getAttribute('aria-expanded')) === 'false' && !(await lastToggle.locator('svg').evaluate((e) => e.classList.contains('rotate-180'))) && (await lastCard.locator('[data-total]').count()) === 0;
check('1. «Τελευταία υποβολή»: μία κάρτα, κλειστή, χωρίς είδη', (await lastCard.count()) === 1 && await lastIsClosed());
const lastClosed = await text(lastCard);
check('Κλειστή: έργο, ώρα, πλήθος, επιστροφές', /Τελευταία υποβολή Γραφεία σήμερα \d{2}:\d{2} · 2 προϊόντα Επιστρέφουν στην αποθήκη: 2 μπουκάλια/.test(lastClosed), lastClosed);
await audit(worker, '500-last-submission', '[data-last-submission]');
await lastToggle.click();
check('Πρώτο πάτημα: ανοίγει, το βελάκι γυρίζει', await lastIsOpen() && (await lastCard.locator('[data-total]').count()) === 2);
const lastOpen = await text(lastCard);
check('Ανοιχτή: τα είδη όπως πριν, με «το 1 τελείωσε»', /Χλωρίνη 2 μπουκάλια · το 1 τελείωσε 1,5 L/.test(lastOpen) && /Υγρό τζαμιών 1 μπουκάλι 0 ml/.test(lastOpen), lastOpen);
await audit(worker, '500b-last-submission-open', '[data-last-submission]');
await lastToggle.click();
check('Δεύτερο πάτημα: κλείνει, το βελάκι επιστρέφει', await lastIsClosed());
await lastToggle.click();
await lastCard.getByRole('button', { name: /Λεπτομέρειες εργασίας/ }).click();
await sheet(worker).waitFor();
const head = await text(sheet(worker));
check('Κεφαλίδα: τίτλος, έργο · διεύθυνση', /Λεπτομέρειες εργασίας/.test(head) && /Γραφεία · Αθηνάς 12/.test(head), head.slice(0, 160));
check('Κεφαλίδα: ημερομηνία, έναρξη–υποβολή, διάρκεια', /\d{1,2} \S+ \d{4} · \d{2}:\d{2}–\d{2}:\d{2} · (Κάτω από 1 λεπτό|\d+ λεπτ)/.test(head), head.slice(0, 160));
check('Κεφαλίδα: όνομα εργάτη', /Μαρία · Ολοκληρώθηκε/.test(head));
check('Μία κάρτα ανά μπουκάλι', (await sheet(worker).locator('[data-bottle]').count()) === 3);
const b0 = sheet(worker).locator('[data-bottle="Χλωρίνη"]').nth(0);
const b1 = sheet(worker).locator('[data-bottle="Χλωρίνη"]').nth(1);
const glass = sheet(worker).locator('[data-bottle="Υγρό τζαμιών"]');
check('Προϊόν, μέγεθος, «Μπουκάλι 1/2»', /Χλωρίνη Μπουκάλι 1 L Μπουκάλι 1\/2/.test(await text(b0)), await text(b0));
check('Ένα μόνο μπουκάλι: χωρίς «i/n»', !/\d\/\d/.test(await text(glass)));
check('Υπόλοιπο τονισμένο και κατανάλωση', (await b0.getByRole('radio', { name: 'Άδειο', exact: true }).getAttribute('aria-checked')) === 'true' && /Κατανάλωση: 1 L/.test(await text(b0)) && /Κατανάλωση: 500 ml/.test(await text(b1)) && /Κατανάλωση: 0 ml/.test(await text(glass)));
const radios = sheet(worker).getByRole('radio');
check('Όλα τα κουμπιά υπολοίπου ανενεργά', await radios.evaluateAll((els) => els.length === 15 && els.every((e) => e.disabled)));
const selectedBg = await b0.getByRole('radio', { name: 'Άδειο', exact: true }).evaluate((e) => getComputedStyle(e).backgroundColor);
const idleBg = await b0.getByRole('radio', { name: '½', exact: true }).evaluate((e) => getComputedStyle(e).backgroundColor);
check('Το επιλεγμένο τονισμένο όπως στο βήμα 2', selectedBg !== idleBg && (await b0.getByRole('radio', { name: 'Άδειο', exact: true }).evaluate((e) => e.classList.contains('bg-accent'))), selectedBg);
await b0.getByRole('radio', { name: '¼', exact: true }).click({ force: true }).catch(() => undefined);
await worker.waitForTimeout(400);
const after = (await list('jobConsumables')).filter((d) => d.fields.productName?.stringValue === 'Χλωρίνη').map((d) => d.fields.remainingFraction).map((v) => Number(v.doubleValue ?? v.integerValue)).sort().join(',');
check('Το πάτημα δεν αλλάζει τίποτα', after === '0,0.5', after);
check('Σύνολα ανά προϊόν', /Χλωρίνη 2 μπουκάλια 1,5 L/.test(await text(sheet(worker))));
check('«Επιστρέφουν στην αποθήκη»', /Επιστρέφουν στην αποθήκη: 2 μπουκάλια/.test(await text(sheet(worker))));
check('Σχόλιο', /Σχόλιο Έλειπε το καπάκι/.test(await text(sheet(worker))));
const anomaly = sheet(worker).locator('[data-anomaly="Χλωρίνη"]');
check('Ανωμαλία του server', (await anomaly.count()) === 1 && /Πάνω από το συνηθισμένο/.test(await text(anomaly)) && /μέσος όρος έργου 400 ml/.test(await text(anomaly)));
check('Δεν γράφει «Χωρίς φωτογραφία»', (await sheet(worker).locator('[data-no-photo]').count()) === 0);
await audit(worker, '501-details-top', '[data-job-details]');
await sheet(worker).locator('.overflow-y-auto').evaluate((e) => e.scrollTo(0, e.scrollHeight));
await audit(worker, '502-details-bottom', '[data-job-details]');

// 2. Φωτογραφία σε πλήρη οθόνη
const thumb = sheet(worker).getByRole('button', { name: 'Άνοιγμα φωτογραφίας' });
const thumbImg = await thumb.locator('img').boundingBox();
check('2. Μικρογραφία', thumbImg.width < 120 && thumbImg.width >= 44);
await thumb.click();
const full = worker.locator('[data-photo-fullscreen]');
await full.locator('img').waitFor();
const box = await full.boundingBox();
check('Πλήρης οθόνη: καλύπτει όλη την οθόνη', box.x === 0 && box.y === 0 && box.width === 360 && box.height === 740, JSON.stringify(box));
check('Η εικόνα μεγαλύτερη από τη μικρογραφία', (await full.locator('img').boundingBox()).width > thumbImg.width);
await audit(worker, '503-photo-fullscreen', '[data-photo-fullscreen]');
await full.getByRole('button', { name: 'Κλείσιμο φωτογραφίας' }).click();
check('Κλείνει και μένει το φύλλο', (await full.count()) === 0 && (await sheet(worker).count()) === 1);
await closeSheet(worker);
check('Κλείσιμο φύλλου: η ροή δεν άλλαξε', (await worker.locator('[data-step-indicator]').innerText()) === 'Βήμα 1 από 2 · Check-in');

// 3. Χωρίς φωτογραφία, μέσα από τις «Ολοκληρωμένες»
await clearProject(worker);
await runJob(worker, 'Σχολείο', { picks: ['Υγρό τζαμιών'], values: [['Υγρό τζαμιών', 0, '¼']], photo: false });
await clearProject(worker);
await worker.waitForTimeout(300);
const rows = worker.locator('[data-job]');
check('3. «Ολοκληρωμένες»: κουμπιά ≥ 44px', (await rows.count()) === 2 && await rows.evaluateAll((els) => els.every((e) => e.tagName === 'BUTTON' && e.getBoundingClientRect().height >= 44)));
await worker.waitForTimeout(250);
await worker.screenshot({ path: path.join(OUT, '504-completed-list.png') });
await worker.locator('[data-job="Σχολείο"]').click();
await sheet(worker).waitFor();
const school = await text(sheet(worker));
check('«Χωρίς φωτογραφία», χωρίς σχόλιο και ανωμαλία', (await sheet(worker).locator('[data-no-photo]').innerText()) === 'Χωρίς φωτογραφία' && !/Σχόλιο/.test(school) && (await sheet(worker).locator('[data-anomaly]').count()) === 0 && (await sheet(worker).getByRole('button', { name: 'Άνοιγμα φωτογραφίας' }).count()) === 0, school);
await closeSheet(worker);

// Είδος που τελείωσε εντελώς: εξηγεί γιατί επιστρέφουν λιγότερα μπουκάλια από τα προϊόντα
await runJob(worker, 'Αποθήκη Β', { picks: ['Χλωρίνη', 'Υγρό τζαμιών'], values: [['Χλωρίνη', 0, 'Άδειο'], ['Υγρό τζαμιών', 0, '¼']], photo: false });
const finishedCard = await text(lastCard);
check('Νέα υποβολή: η κάρτα ξεκινά κλειστή, 2 προϊόντα, 1 μπουκάλι', await lastIsClosed() && /· 2 προϊόντα Επιστρέφουν στην αποθήκη: 1 μπουκάλι$/.test(finishedCard), finishedCard);
await lastToggle.click();
check('«τελείωσε» μόνο στο άδειο', /Χλωρίνη 1 μπουκάλι · τελείωσε/.test(await text(lastCard.locator('[data-total="Χλωρίνη"]'))) && (await lastCard.locator('[data-total="Υγρό τζαμιών"] [data-finished]').count()) === 0);
await audit(worker, '500c-last-submission-finished', '[data-last-submission]');
await clearProject(worker);

// 4. Δικαιώματα
const nik = await phone();
await login(nik, 'Νίκος', '2222');
await nik.locator('nav button', { hasText: 'Εργασίες' }).click();
await nik.waitForTimeout(500);
check('4. Άλλος εργάτης: δεν βλέπει ξένες «Ολοκληρωμένες»', (await nik.locator('[data-job]').count()) === 0);
await runJob(nik, 'Νίκου', { picks: ['Χλωρίνη'], values: [['Χλωρίνη', 0, 'Γεμάτο']], photo: false });
const nikosJob = (await list('jobs')).find((d) => d.fields.locationName?.stringValue === 'Νίκου');
const nikosJobId = nikosJob.name.split('/').pop();
const nikosBottle = (await list('jobConsumables')).find((d) => d.fields.jobId?.stringValue === nikosJobId).name.split('/').pop();
const asMaria = { Authorization: `Bearer ${maria.token}`, 'Content-Type': 'application/json' };
check('API: η Μαρία δεν διαβάζει ξένη εργασία → 403', (await fetch(`${FS}/jobs/${nikosJobId}`, { headers: asMaria })).status === 403);
check('API: η Μαρία δεν διαβάζει ξένο μπουκάλι → 403', (await fetch(`${FS}/jobConsumables/${nikosBottle}`, { headers: asMaria })).status === 403);
check('API: η Μαρία δεν βλέπει όλες τις εργασίες → 403', (await fetch(`${FS}/jobs`, { headers: asMaria })).status === 403);
const query = (collectionId, fieldPath, value) => fetch(`${FS}:runQuery`, { method: 'POST', headers: asMaria, body: JSON.stringify({ structuredQuery: { from: [{ collectionId }], where: { fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: S(value) } } } }) }).then((r) => r.status);
check('API: ερώτημα σε μπουκάλια ξένης εργασίας → 403', (await query('jobConsumables', 'jobId', nikosJobId)) === 403);
check('API: η Μαρία διαβάζει τα δικά της → 200', (await query('jobs', 'workerId', maria.uid)) === 200);

// 5. Διαχειριστής: ίδιο component, όλες οι εργασίες
const admin = await phone();
await login(admin, 'Διαχειριστής', '9999');
await admin.locator('nav button', { hasText: 'Εργασίες' }).click();
await admin.waitForTimeout(400);
check('5. Διαχειριστής στην καταχώρηση: μόνο δικές του', (await admin.locator('[data-job]').count()) === 0);
await admin.goto(`${APP}?tab=jobsAdmin`);
await admin.locator('#job-worker').waitFor({ timeout: 10000 });
await admin.locator('[data-admin-job="Νίκου"] button').first().click();
await sheet(admin).waitFor();
check('Βλέπει ξένη εργασία στο ίδιο φύλλο, ανά μπουκάλι', /Νίκος · Ολοκληρώθηκε/.test(await text(sheet(admin))) && (await sheet(admin).locator('[data-bottle="Χλωρίνη"] [role="radio"]').count()) === 5);
await closeSheet(admin);
await admin.locator('[data-admin-job="Γραφεία"] button').first().click();
await sheet(admin).waitFor();
// Η φωτογραφία κατεβαίνει μέσω του Storage SDK (getBlob, με τα Storage rules): λίγο μετά το φύλλο.
const adminPhoto = await sheet(admin).getByRole('button', { name: 'Άνοιγμα φωτογραφίας' }).locator('img').waitFor({ timeout: 10000 }).then(() => true, () => false);
check('Βλέπει και τη φωτογραφία, το σχόλιο, την ανωμαλία', adminPhoto && /Έλειπε το καπάκι/.test(await text(sheet(admin))) && (await sheet(admin).locator('[data-anomaly="Χλωρίνη"]').count()) === 1);
await audit(admin, '505-admin-details', '[data-job-details]');
await sheet(admin).getByRole('button', { name: 'Άνοιγμα φωτογραφίας' }).scrollIntoViewIfNeeded();
await audit(admin, '505b-admin-photo', '[data-job-details]');
await closeSheet(admin);

// 6. Χωρίς σύνδεση, από την cache
await worker.route('**/*8180*/**', (r) => r.abort());
await worker.route('**/*9290*/**', (r) => r.abort());
await worker.reload();
await worker.locator('nav button', { hasText: 'Εργασίες' }).click();
const cached = await worker.locator('[data-job="Γραφεία"]').waitFor({ timeout: 15000 }).then(() => true, () => false);
check('6. Χωρίς server: η λίστα έρχεται από την cache', cached);
await worker.locator('[data-job="Γραφεία"]').click();
await sheet(worker).waitFor();
check('Κάρτες, σύνολα, σχόλιο, ανωμαλία από την cache', (await sheet(worker).locator('[data-bottle]').count()) === 3 && /1,5 L/.test(await text(sheet(worker))) && /Έλειπε το καπάκι/.test(await text(sheet(worker))) && (await sheet(worker).locator('[data-anomaly="Χλωρίνη"]').count()) === 1);
check('Η φωτογραφία που δεν είναι στην cache: μήνυμα, όχι σπασμένη εικόνα', await sheet(worker).locator('[data-photo-unavailable]').waitFor({ timeout: 8000 }).then(() => true, () => false));
check('…χωρίς σπασμένο <img>', (await sheet(worker).locator('img').count()) === 0);
await audit(worker, '506-details-offline', '[data-job-details]');
await closeSheet(worker);

await browser.close();
const unexpected = pageErrors.filter((m) => !/Failed to fetch|network|ERR_FAILED/i.test(m));
check('Κανένα σφάλμα JavaScript', unexpected.length === 0, unexpected.slice(0, 2).join(' | '));
await save();
