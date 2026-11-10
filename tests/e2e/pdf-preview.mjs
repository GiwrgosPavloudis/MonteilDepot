// Προεπισκόπηση εισαγωγής με το δοκιμαστικό PDF, στα 360px (δοκιμαστικοί emulators).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { FS, ROOT, fillOrg } from './paths.mjs';
import { provision } from './provision.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const PDF = fileURLToPath(new URL('../fixtures/katalogos-dokimi.pdf', import.meta.url));
const APP = 'http://localhost:5273/';
const OWNER = { Authorization: 'Bearer owner' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFileSync(path.join(HERE, 'pdf-preview.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await fetch(ROOT, { method: 'DELETE' });
await provision('Διαχειριστής', '9999');
const list = async (name) => (await (await fetch(`${FS}/${name}?pageSize=300`, { headers: OWNER })).json()).documents || [];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(APP);
await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
await fillOrg(page);
await page.locator('#login-name').fill('Διαχειριστής');
for (const digit of '9999') await page.getByRole('button', { name: digit, exact: true }).click();
await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(1200);
await page.getByRole('button', { name: /Εισαγωγή/ }).first().click();
await page.locator('input[type="file"]').setInputFiles(PDF);
await page.getByText('14 είδη έτοιμα').waitFor({ timeout: 20000 });
await page.waitForTimeout(400);

const sheet = page.locator('.animate-sheet');
await page.screenshot({ path: path.join(HERE, 'pdf-preview-top.png') });
await sheet.locator('.overflow-y-auto').first().evaluate((e) => e.scrollTo(0, 560));
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(HERE, 'pdf-preview-lists.png') });

const text = (await sheet.innerText()).replace(/\s+/g, ' ');
const value = (name) => page.locator(`[data-import-row="${name}"] input`).inputValue();
check('14 είδη από 16 γραμμές, 2 αγνοήθηκαν', /14 είδη έτοιμα από 16 γραμμές 2 αγνοήθηκαν/.test(text), text.slice(0, 120));
check('Πλήθος ανά ενότητα', /Υγρά και απορρυπαντικά: 10 Χαρτικά και εξοπλισμός: 4/.test(text));
check('ΣΥΝΟΛΟ και ΦΠΑ στα αγνοημένα', /ΣΥΝΟΛΟ 1\.793,50 · γραμμή συνόλων/.test(text) && /ΦΠΑ 24% 430,44 · γραμμή συνόλων/.test(text));
check('Το ασαφές όνομα στα ύποπτα', /Σετ καθαρισμού 500ml \+ 1L · μοιάζει με δύο ενωμένα είδη/.test(text));
check('Τιμές', /Χλωρίνη παχύρρευστη 750ml 1,20 €/.test(text) && /Απορρυπαντικό βιομηχανικό 4x5L 1\.234,50 €/.test(text));
check('Μεγέθη', (await value('Χλωρίνη παχύρρευστη 750ml')) === '750' && (await value('Απορρυπαντικό βιομηχανικό 4x5L')) === '20000' && (await value('Σετ καθαρισμού 500ml + 1L')) === '');
check('Ένδειξη «από kg»', (await page.locator('[data-import-row="Σκόνη πλυντηρίου 5kg"] [data-import-from-kg]').count()) === 1);
check('Χωρίς οριζόντια κύλιση', (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);

await page.getByRole('button', { name: /^Εισαγωγή \d+/ }).click();
const toast = page.locator('[role="status"], [role="alert"]', { hasText: 'πήραν τιμή' }).first();
await toast.waitFor({ timeout: 8000 });
check('Το τελικό μήνυμα', /Εισήχθησαν 14 είδη\. 12 είδη πήραν τιμή, 8 μέγεθος, 3 χωρίς κόστος/.test(await toast.innerText()), await toast.innerText());
await page.waitForTimeout(800);
const items = await list('items');
const prices = await list('itemPrices');
check('14 είδη αποθηκεύτηκαν, 12 τιμές', items.length === 14 && prices.length === 12, `${items.length}/${prices.length}`);
check('Κάθε είδος πήρε τρόπο μέτρησης', items.every((d) => ['liquid', 'piece', 'equipment'].includes(d.fields.measureMode?.stringValue)), items.map((d) => d.fields.measureMode?.stringValue).join());
check('Η τιμή δεν γράφτηκε στο είδος', items.every((d) => d.fields.price === undefined && d.fields.sizeFromKg === undefined));

await browser.close();
check('Κανένα σφάλμα JavaScript', errors.length === 0, errors.slice(0, 2).join(' | '));
save();
