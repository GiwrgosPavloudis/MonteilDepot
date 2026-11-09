// Combobox προϊόντων στο βήμα 1 (δοκιμαστικοί emulators).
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
const APP = 'http://localhost:5273/';
const ROOT = 'http://127.0.0.1:8180/emulator/v1/projects/demo-stocktracer/databases/(default)/documents';
const FS = 'http://127.0.0.1:8180/v1/projects/demo-stocktracer/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'product-picker.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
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
const S = (v) => ({ stringValue: v });
const putItem = (id, name, { size, active = false, kind = 'consumable', category = 'Υγρά' } = {}) => fetch(`${FS}/items/${id}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S(name), category: S(category), kind: S(kind), unit: S('τεμ.'), quantity: { integerValue: '0' }, minQuantity: { integerValue: '0' }, location: S('Κεντρική αποθήκη'), status: S('none'), usageActive: { booleanValue: active }, ...(size ? { packageSizeMl: { integerValue: String(size) } } : {}) } }) });
await putItem('used', 'Τζάμια έργου', { size: 750 });
await putItem('active', 'Χλωρίνη', { size: 1000, active: true });
await putItem('sized', 'Κερί', { size: 500 });
await putItem('machine', 'Μηχανή δαπέδου', { kind: 'machine', category: 'Μηχανήματα' });
for (let i = 1; i <= 24; i += 1) await putItem(`bulk${i}`, `Ωμέγα ${String(i).padStart(2, '0')}`);
await fetch(`${FS}/locations/${encodeURIComponent('project-γραφεια')}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Γραφεία'), address: S(''), active: { booleanValue: true } } }) });
await fetch(`${FS}/locationStats/${encodeURIComponent('project-γραφεια')}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { jobIds: { arrayValue: { values: [] } }, products: { mapValue: { fields: { used: { arrayValue: { values: [{ integerValue: '100' }] } } } } } } }) });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const open = async (viewport = { width: 360, height: 740 }, mobile = true) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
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
const toProject = async (page) => {
  await page.locator('nav button', { hasText: 'Εργασίες' }).click();
  await page.waitForTimeout(300);
  await page.locator('#job-project').fill('Γραφεία');
  await page.getByRole('option', { name: /^Γραφεία/ }).click();
  await page.getByRole('combobox', { name: 'Αναζήτηση προϊόντος' }).waitFor();
};
const input = (page) => page.getByRole('combobox', { name: 'Αναζήτηση προϊόντος' });
const panel = (page) => page.locator('[data-product-panel]');
const option = (page, name) => page.locator(`[data-option="${name}"]`);
const names = (page) => page.locator('[data-option]').evaluateAll((els) => els.map((e) => e.getAttribute('data-option')));
const isOpen = async (page) => (await panel(page).count()) === 1;
const closePanel = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(80); };

const page = await open();
await login(page, 'Μαρία', '1111');
await page.locator('nav button', { hasText: 'Εργασίες' }).click();
await page.waitForTimeout(300);
await page.locator('#job-project').fill('Γραφεία');
await page.getByRole('option', { name: /^Γραφεία/ }).click();
await input(page).waitFor();
await page.waitForTimeout(300);

// ── 1. Αρχική κατάσταση ──
check('1. Κλειστό στην αρχή', !(await isOpen(page)) && (await input(page).getAttribute('aria-expanded')) === 'false');
check('Μήνυμα χωρίς επιλογές', (await page.getByText('Πάτα στην αναζήτηση για να διαλέξεις προϊόντα').count()) === 1);
check('Καμία κάρτα κάτω από την αναζήτηση', (await page.locator('[data-product]').count()) === 0);
check('Χωρίς το παλιό «Γράψε για να βρεις»', (await page.getByText('Γράψε για να βρεις κι άλλα προϊόντα').count()) === 0);

// ── 2. Άνοιγμα, διαστάσεις, ομάδες ──
await input(page).click();
await panel(page).waitFor();
await page.waitForTimeout(250);
const inputBox = await input(page).boundingBox();
const panelBox = await panel(page).boundingBox();
check('2. Ανοίγει ακριβώς κάτω από το πεδίο, ίδιο πλάτος', Math.abs(panelBox.x - inputBox.x) < 1 && Math.abs(panelBox.width - inputBox.width) < 1 && panelBox.y >= inputBox.y + inputBox.height && panelBox.y - (inputBox.y + inputBox.height) <= 6, JSON.stringify({ inputBox, panelBox }));
check('Ύψος έως 320px και έως 50% της οθόνης', panelBox.height <= 320 && panelBox.height <= 740 * 0.5, String(panelBox.height));
check('Δικό του scroll', await panel(page).evaluate((e) => e.scrollHeight > e.clientHeight && getComputedStyle(e).overflowY === 'auto'));
const all = await names(page);
check('Όλα τα αναλώσιμα, χωρίς μηχάνημα', all.length === 27 && !all.includes('Μηχανή δαπέδου'), String(all.length));
check('Σειρά: του έργου, ενεργά, υπόλοιπα αλφαβητικά', all.slice(0, 4).join(',') === 'Τζάμια έργου,Χλωρίνη,Κερί,Ωμέγα 01', all.slice(0, 4).join(','));
const groups = await page.getByRole('group').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
check('Μικρές επικεφαλίδες ομάδων', groups.join('|') === 'Χρησιμοποιήθηκαν στο έργο|Ενεργά|Υπόλοιπα', groups.join('|'));
check('Γραμμή: όνομα + μέγεθος', /Τζάμια έργου\s+Μπουκάλι 750 ml/.test(await option(page, 'Τζάμια έργου').innerText()));
check('Γραμμή χωρίς μέγεθος: «Διαλέγεις μέγεθος»', /Διαλέγεις μέγεθος/.test(await option(page, 'Ωμέγα 01').innerText()));
check('Όλες οι γραμμές ≥ 44px', await page.locator('[data-option]').evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height >= 44)));
await page.screenshot({ path: path.join(OUT, '600-picker-open.png') });

// ── 3. ARIA ──
check('3. ARIA: combobox, expanded, controls, autocomplete', (await input(page).getAttribute('aria-expanded')) === 'true' && (await input(page).getAttribute('aria-autocomplete')) === 'list' && (await page.locator(`#${await input(page).getAttribute('aria-controls')}`).getAttribute('role')) === 'listbox');
check('ARIA: options μέσα σε listbox', (await page.getByRole('listbox', { name: 'Προϊόντα' }).getByRole('option').count()) === 27);

// ── 4. Φίλτρο ──
await input(page).fill('ΧΛΩΡΙΝΗ');
await page.waitForTimeout(100);
check('4. Φίλτρο ζωντανά, χωρίς τόνους/κεφαλαία', (await names(page)).join(',') === 'Χλωρίνη');
check('Ομάδες μόνο όσες έχουν αποτέλεσμα', (await page.getByRole('group').count()) === 1);
await input(page).fill('zzzz');
await page.waitForTimeout(100);
const empty = page.locator('[data-checkin-empty]');
check('Κενό αποτέλεσμα: το μήνυμα, χωρίς «Νέο είδος» για Εργάτη', /Δεν βρέθηκε\. Ζήτησε από τον Διαχειριστή να το προσθέσει στο Απόθεμα\./.test(await empty.innerText()) && (await empty.getByRole('button').count()) === 0);
await page.screenshot({ path: path.join(OUT, '601-picker-empty.png') });

// ── 5. Κλείσιμο ──
await page.getByRole('button', { name: 'Κλείσιμο αναζήτησης' }).click();
check('5. Το ×: κλείνει και καθαρίζει', !(await isOpen(page)) && (await input(page).inputValue()) === '');
await input(page).click();
await panel(page).waitFor();
await page.keyboard.press('Escape');
check('Esc: κλείνει', !(await isOpen(page)));
await input(page).click();
await panel(page).waitFor();
check('Πάτημα ξανά στο πεδίο μετά το Esc: ανοίγει', await isOpen(page));
await page.getByText('Τι παίρνεις μαζί σου;').click();
await page.waitForTimeout(100);
check('Πάτημα έξω: κλείνει', !(await isOpen(page)));
const xSize = await input(page).evaluate(() => true);
await input(page).click();
await panel(page).waitFor();
const xBox = await page.getByRole('button', { name: 'Κλείσιμο αναζήτησης' }).boundingBox();
check('Το × είναι ≥ 44px', xBox.width >= 44 && xBox.height >= 44 && xSize);
await panel(page).evaluate((e) => e.scrollTo(0, 400));
await page.waitForTimeout(100);
check('Κύλιση μέσα στο πλαίσιο: δεν το κλείνει', await isOpen(page));
await panel(page).evaluate((e) => e.scrollTo(0, 0));

// ── 6. Επιλογή ──
await option(page, 'Χλωρίνη').click();
await page.waitForTimeout(150);
check('6. Το πάτημα: 1 τεμάχιο, κλείνει, καθαρίζει', !(await isOpen(page)) && (await input(page).inputValue()) === '' && /1\s*τεμ/.test(await page.locator('.fixed.bottom-0 button').innerText()));
const card = page.locator('[data-product="Χλωρίνη"]');
check('Κάρτα με −/+ κάτω από την αναζήτηση', (await card.count()) === 1 && (await card.getByRole('button', { name: /Ένα περισσότερο/ }).count()) === 1 && (await card.getByRole('button', { name: /Ένα λιγότερο/ }).count()) === 1);
check('Το μήνυμα έφυγε', (await page.getByText('Πάτα στην αναζήτηση για να διαλέξεις προϊόντα').count()) === 0);
check('Η κάρτα έχει accent περίγραμμα', (await card.evaluate((e) => getComputedStyle(e).borderTopColor)) !== (await input(page).evaluate((e) => getComputedStyle(e).borderTopColor)));
await card.getByRole('button', { name: /Ένα περισσότερο/ }).click();
await input(page).click();
await panel(page).waitFor();
check('Ήδη επιλεγμένο: ένδειξη «×2»', (await option(page, 'Χλωρίνη').locator('[data-option-count]').innerText()) === '×2');
check('Τα υπόλοιπα χωρίς ένδειξη', (await option(page, 'Κερί').locator('[data-option-count]').count()) === 0);
await option(page, 'Χλωρίνη').click();
await page.waitForTimeout(100);
check('Πάτημα σε επιλεγμένο: +1 (τώρα 3), μία κάρτα', /3\s*τεμ/.test(await page.locator('.fixed.bottom-0 button').innerText()) && (await page.locator('[data-product="Χλωρίνη"]').count()) === 1);
await input(page).click();
await option(page, 'Ωμέγα 01').click();
await page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).waitFor();
check('Χωρίς μέγεθος: ανοίγει το φύλλο και κλείνει το πλαίσιο', !(await isOpen(page)));
await page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).getByRole('radio', { name: '500 ml', exact: true }).click();
await page.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).locator('button[type="submit"]').click();
check('…και μπαίνει η κάρτα με το μέγεθος', /Μπουκάλι 500 ml/.test(await page.locator('[data-product="Ωμέγα 01"]').innerText()));
await page.screenshot({ path: path.join(OUT, '602-picker-selected.png'), fullPage: true });
const selectedOrder = await page.locator('[data-product]').evaluateAll((els) => els.map((e) => e.getAttribute('data-product')));
check('Κάτω από την αναζήτηση μόνο τα επιλεγμένα', selectedOrder.join(',') === 'Χλωρίνη,Ωμέγα 01', selectedOrder.join(','));
await page.reload();
await page.locator('nav button', { hasText: 'Εργασίες' }).click();
await page.locator('[data-product="Χλωρίνη"]').waitFor({ timeout: 10000 });
check('Reload: οι κάρτες και τα τεμάχια κρατήθηκαν', /4\s*τεμ/.test(await page.locator('.fixed.bottom-0 button').innerText()));
await page.locator('[data-product="Ωμέγα 01"]').getByRole('button', { name: /Ένα λιγότερο/ }).click();
check('− στο τελευταίο: η κάρτα φεύγει', (await page.locator('[data-product="Ωμέγα 01"]').count()) === 0);

// ── 7. Πληκτρολόγιο (υπολογιστής) ──
const desk = await open({ width: 1280, height: 800 }, false);
await login(desk, 'Διαχειριστής', '9999');
await toProject(desk);
const scrollBefore = await desk.evaluate(() => window.scrollY);
await input(desk).focus();
await panel(desk).waitFor();
await desk.waitForTimeout(150);
check('7. Focus με Tab/πληκτρολόγιο: ανοίγει', await isOpen(desk));
check('Υπολογιστής: η σελίδα δεν πηδά στο άνοιγμα', (await desk.evaluate(() => window.scrollY)) === scrollBefore);
const activeName = () => desk.evaluate(() => {
  const input = document.querySelector('[role="combobox"][aria-label="Αναζήτηση προϊόντος"]');
  const id = input.getAttribute('aria-activedescendant');
  const el = id && document.getElementById(id);
  return el ? { name: el.getAttribute('data-option'), selected: el.getAttribute('aria-selected'), visible: (() => { const p = el.closest('[data-product-panel]').getBoundingClientRect(); const r = el.getBoundingClientRect(); return r.top >= p.top - 1 && r.bottom <= p.bottom + 1; })() } : null;
});
check('Κανένα ενεργό στην αρχή', (await activeName()) === null);
await desk.keyboard.press('ArrowDown');
check('↓: η πρώτη γραμμή, aria-activedescendant + aria-selected', (await activeName())?.name === 'Τζάμια έργου' && (await activeName())?.selected === 'true', JSON.stringify(await activeName()));
await desk.keyboard.press('ArrowDown');
check('↓: η επόμενη, ανάμεσα στις ομάδες', (await activeName())?.name === 'Χλωρίνη');
await desk.keyboard.press('ArrowUp');
await desk.keyboard.press('ArrowUp');
check('↑ από την πρώτη: πάει στην τελευταία, ορατή στο πλαίσιο', (await activeName())?.name === 'Ωμέγα 24' && (await activeName())?.visible === true, JSON.stringify(await activeName()));
await desk.keyboard.press('ArrowDown');
check('↓ από την τελευταία: πάει στην πρώτη', (await activeName())?.name === 'Τζάμια έργου');
for (let i = 0; i < 12; i += 1) await desk.keyboard.press('ArrowDown');
check('Η ενεργή γραμμή κυλά μέσα στο πλαίσιο', (await activeName())?.visible === true && (await panel(desk).evaluate((e) => e.scrollTop)) > 0);
check('Τα βελάκια δεν κυλούν τη σελίδα', (await desk.evaluate(() => window.scrollY)) === scrollBefore);
await desk.keyboard.press('Escape');
check('Esc: κλείνει, χωρίς ενεργή γραμμή', !(await isOpen(desk)) && (await input(desk).getAttribute('aria-activedescendant')) === null);
await input(desk).fill('κερι');
await desk.waitForTimeout(100);
check('Με γράψιμο: ξανανοίγει, η πρώτη ενεργή', (await activeName())?.name === 'Κερί');
await desk.keyboard.press('Enter');
await desk.waitForTimeout(100);
check('Enter: προσθέτει, κλείνει, καθαρίζει', (await desk.locator('[data-product="Κερί"]').count()) === 1 && !(await isOpen(desk)) && (await input(desk).inputValue()) === '');
await input(desk).focus();
await desk.keyboard.press('Escape');
await desk.keyboard.press('ArrowDown');
check('↓ σε κλειστό: ανοίγει', await isOpen(desk));
await desk.keyboard.press('Escape');
await input(desk).fill('ωμεγα 02');
await desk.keyboard.press('Enter');
await desk.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).waitFor();
check('Enter σε είδος χωρίς μέγεθος: ανοίγει το φύλλο', true);
await desk.getByRole('dialog', { name: 'Μέγεθος συσκευασίας' }).getByRole('button', { name: 'Κλείσιμο' }).click();
await desk.screenshot({ path: path.join(OUT, '603-picker-desktop.png') });
const deskInput = await input(desk).boundingBox();
await input(desk).click();
await panel(desk).waitFor();
await desk.waitForTimeout(150);
const deskPanel = await panel(desk).boundingBox();
check('Υπολογιστής: ίδιο πλάτος, έως 320px', Math.abs(deskPanel.width - deskInput.width) < 1 && deskPanel.height <= 320, String(deskPanel.height));
await closePanel(desk);

// ── 8. Διαχειριστής: «Νέο είδος» ──
await input(desk).fill('zzzz');
await desk.waitForTimeout(100);
const adminEmpty = desk.locator('[data-checkin-empty]');
check('8. Διαχειριστής: μήνυμα + «Νέο είδος»', /Δεν βρέθηκε\./.test(await adminEmpty.innerText()) && (await adminEmpty.getByRole('button', { name: 'Νέο είδος' }).count()) === 1);
await adminEmpty.getByRole('button', { name: 'Νέο είδος' }).click();
await desk.waitForTimeout(300);
check('Ανοίγει το ItemModal και κλείνει το πλαίσιο', (await desk.locator('.animate-sheet').count()) === 1 && !(await isOpen(desk)));

// ── 9. Χαμηλή οθόνη (όπως με ανοιχτό πληκτρολόγιο) ──
const small = await open({ width: 360, height: 420 });
await login(small, 'Μαρία', '1111');
await small.locator('nav button', { hasText: 'Εργασίες' }).click();
await input(small).waitFor({ timeout: 10000 }).catch(() => undefined);
if (!(await input(small).count())) {
  await small.locator('#job-project').fill('Γραφεία');
  await small.getByRole('option', { name: /^Γραφεία/ }).click();
}
await small.waitForTimeout(200);
await input(small).click();
await panel(small).waitFor();
await small.waitForTimeout(300);
const smallInput = await input(small).boundingBox();
const smallPanel = await panel(small).boundingBox();
const headerBottom = await small.evaluate(() => document.querySelector('header').getBoundingClientRect().bottom);
check('9. Χαμηλή οθόνη: το πεδίο ορατό κάτω από το header', smallInput.y >= headerBottom - 1 && smallInput.y + smallInput.height <= 420, JSON.stringify({ y: smallInput.y, headerBottom }));
check('Το πλαίσιο χωρά στην οθόνη (ύψος ≤ 50%)', smallPanel.y + smallPanel.height <= 420 && smallPanel.height <= 210, JSON.stringify(smallPanel));
await small.screenshot({ path: path.join(OUT, '604-picker-short.png') });
const over = await small.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('Χωρίς οριζόντια κύλιση', over <= 0);

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
