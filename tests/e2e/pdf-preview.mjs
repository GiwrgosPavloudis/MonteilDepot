// Προεπισκόπηση εισαγωγής με το δοκιμαστικό PDF, στα 360px (local mode, θύρα 5374).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const PDF = fileURLToPath(new URL('../fixtures/katalogos-dokimi.pdf', import.meta.url));
const APP = 'http://localhost:5374/';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFileSync(path.join(HERE, 'pdf-preview.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(APP);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.getByRole('button', { name: 'Δεν έχω κωδικό — Δημιουργία' }).click();
await page.getByPlaceholder('π.χ. Νίκος').fill('Δοκιμή');
await page.getByPlaceholder('••••').nth(0).fill('1234');
await page.getByPlaceholder('••••').nth(1).fill('1234');
await page.getByRole('button', { name: 'Δημιουργία και είσοδος' }).click();
await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(500);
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
const stored = await page.evaluate(() => ({
  items: JSON.parse(localStorage.getItem('stocktracer_items_v4') || '[]'),
  prices: JSON.parse(localStorage.getItem('stocktracer_item_prices_v1') || '{}'),
}));
check('14 είδη αποθηκεύτηκαν, 12 τιμές', stored.items.length === 14 && Object.keys(stored.prices).length === 12);
check('Κάθε είδος πήρε τρόπο μέτρησης', stored.items.every((item) => ['liquid', 'piece', 'equipment'].includes(item.measureMode)), stored.items.map((item) => item.measureMode).join());
check('Η τιμή δεν γράφτηκε στο είδος', stored.items.every((item) => item.price === undefined && item.sizeFromKg === undefined));

await browser.close();
check('Κανένα σφάλμα JavaScript', errors.length === 0, errors.slice(0, 2).join(' | '));
save();
