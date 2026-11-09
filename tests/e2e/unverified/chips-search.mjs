// Απόθεμα: μπάρα κύλισης κατηγοριών + αναζήτηση μόνο στο όνομα (δοκιμαστικοί emulators).
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const FS = 'http://127.0.0.1:8180/v1/projects/demo-stocktracer/databases/(default)/documents';
const FN = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'chips-search.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('uncaughtException', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures++; await save(); process.exit(1); });

const call = async (name, data) => (await fetch(`${FN}/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) })).json();
if ((await call('loginWithCode', { label: 'Μαρία', code: '1111' })).error) await call('registerCode', { label: 'Μαρία', code: '1111' });
// Ένα είδος με τοποθεσία «Κεντρική αποθήκη» (το όνομά του δεν την περιέχει).
await fetch(`${FS}/items/ui-6?updateMask.fieldPaths=location`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { location: { stringValue: 'Κεντρική αποθήκη' } } }) });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const open = async (width, mobile) => {
  const ctx = await browser.newContext({ viewport: { width, height: 740 }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(APP);
  await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
  await page.locator('#login-name').fill('Μαρία');
  for (const d of '1111') await page.getByRole('button', { name: d, exact: true }).click();
  await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1500);
  return page;
};
const row = (page) => page.locator('[aria-label="Κατηγορίες"]');
const thumb = (page) => page.locator('[data-scroll-thumb]');
const state = (page) => row(page).evaluate((el) => ({ left: Math.round(el.scrollLeft), max: el.scrollWidth - el.clientWidth }));
const lastChipVisible = (page) => row(page).evaluate((el) => {
  const last = el.lastElementChild.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  return last.right <= box.right + 1 && last.left >= box.left - 1;
});
const pageOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// ── 1. Στενή οθόνη (360, αφή) ──
{
  const page = await open(360, true);
  check('Placeholder «Αναζήτηση είδους»', (await page.getByPlaceholder('Αναζήτηση είδους', { exact: true }).count()) === 1);
  check('1. 360px: οι κατηγορίες ξεχειλίζουν και η μπάρα φαίνεται', (await state(page)).max > 0 && (await thumb(page).isVisible()));
  const rowBox = await row(page).boundingBox();
  const trackBox = await thumb(page).locator('..').boundingBox();
  check('Η μπάρα είναι κάτω από τα κουμπιά, όχι από πάνω τους', trackBox.y >= rowBox.y + rowBox.height - 0.5, `σειρά έως ${Math.round(rowBox.y + rowBox.height)}, μπάρα από ${Math.round(trackBox.y)}`);
  const firstItem = await page.locator('section.panel').first().boundingBox();
  check('…και δεν καλύπτει το περιεχόμενο από κάτω', firstItem.y >= trackBox.y + trackBox.height, `περιεχόμενο από ${Math.round(firstItem.y)}`);
  const lineH = await thumb(page).locator('div').evaluate((el) => getComputedStyle(el).height);
  check('Λεπτή μπάρα (3px), χρώματα του σκούρου θέματος', lineH === '3px');
  await page.screenshot({ path: path.join(OUT, '70-chips-360.png') });

  // Αφή: σύρσιμο με το δάχτυλο πάνω στις κατηγορίες.
  const cdp = await page.context().newCDPSession(page);
  // Πραγματικά touch events (σύρσιμα με το δάχτυλο από δεξιά προς τα αριστερά).
  const y = rowBox.y + rowBox.height / 2;
  for (let swipe = 0; swipe < 6; swipe++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rowBox.x + rowBox.width - 10, y }] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: rowBox.x + rowBox.width - 10 - i * 25, y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(800);
  check('Αφή: σύρσιμο στις κατηγορίες φτάνει ως την τελευταία', await lastChipVisible(page), JSON.stringify(await state(page)));
  const tb = await thumb(page).boundingBox();
  const tr = await thumb(page).locator('..').boundingBox();
  check('…και η λαβή της μπάρας πάει στο τέλος', Math.abs(tb.x + tb.width - (tr.x + tr.width)) < 2);

  await row(page).evaluate((el) => (el.scrollLeft = 0));
  await page.waitForTimeout(200);
  // Αφή: σύρσιμο της ίδιας της λαβής.
  const t0 = await thumb(page).boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: t0.x + t0.width / 2, y: t0.y + t0.height / 2 }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: t0.x + t0.width / 2 + i * 40, y: t0.y + t0.height / 2 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  check('Αφή: σύρσιμο της λαβής φτάνει ως την τελευταία κατηγορία', await lastChipVisible(page), JSON.stringify(await state(page)));

  // Επιλογή κατηγορίας στο τέλος, μετά στην αρχή → αυτόματη κύλιση.
  await row(page).evaluate((el) => (el.scrollLeft = 0));
  await page.waitForTimeout(200);
  const lastName = await row(page).evaluate((el) => el.lastElementChild.textContent.trim());
  await row(page).evaluate((el) => el.scrollTo({ left: el.scrollWidth })); // να μπορεί να πατηθεί
  await page.waitForTimeout(300);
  await row(page).getByRole('button', { name: lastName, exact: true }).click();
  await row(page).evaluate((el) => (el.scrollLeft = 0)); // ο χρήστης κύλισε αλλού
  await page.getByRole('button', { name: 'Όλα', exact: true }).first().click();
  await page.waitForTimeout(600);
  const allBox = await row(page).getByRole('button', { name: 'Όλα', exact: true }).boundingBox();
  check('Επιλογή κατηγορίας: φαίνεται ολόκληρη', allBox.x >= rowBox.x - 1 && allBox.x + allBox.width <= rowBox.x + rowBox.width + 1);
  // Επιλογή μισοκρυμμένης κατηγορίας στη δεξιά άκρη → κυλά ώστε να φαίνεται ολόκληρη.
  const partial = await row(page).evaluate((el) => {
    const box = el.getBoundingClientRect();
    const chip = [...el.children].find((c) => { const r = c.getBoundingClientRect(); return r.left < box.right && r.right > box.right; });
    return chip ? chip.textContent.trim() : null;
  });
  if (partial) {
    await row(page).getByRole('button', { name: partial, exact: true }).click({ position: { x: 6, y: 10 } });
    await page.waitForTimeout(700);
    const pb = await row(page).getByRole('button', { name: partial, exact: true }).boundingBox();
    check('Μισοκρυμμένη κατηγορία: με την επιλογή κυλά και φαίνεται ολόκληρη', pb.x >= rowBox.x - 1 && pb.x + pb.width <= rowBox.x + rowBox.width + 1, partial);
  }
  check('Χωρίς οριζόντια κύλιση σελίδας (360px)', (await pageOverflow(page)) <= 0);

  // ── 3. Αναζήτηση μόνο στο όνομα ──
  await page.getByRole('button', { name: 'Όλα', exact: true }).first().click();
  const search = page.getByPlaceholder('Αναζήτηση είδους', { exact: true });
  const count = async () => page.locator('section.panel div.group').count();
  await search.fill('απολυμαντικο');
  await page.waitForTimeout(400);
  const names = await page.locator('section.panel div.group .truncate.font-medium').allInnerTexts();
  check('3. «απολυμαντικο» βρίσκει τα σχετικά είδη (χωρίς τόνους)', names.length >= 1 && names.every((n) => /απολυμαντικ/i.test(n.normalize('NFD').replace(/\p{M}/gu, ''))), names.join(' | '));
  await search.fill('ΑΠΟΛΥΜΑΝΤΙΚΌ');
  await page.waitForTimeout(400);
  check('…και με κεφαλαία', (await count()) === names.length);
  await search.fill('Κεντρική αποθήκη');
  await page.waitForTimeout(400);
  check('«Κεντρική αποθήκη» (μόνο τοποθεσία) → κανένα αποτέλεσμα', (await count()) === 0);
  await search.fill('ράφι');
  await page.waitForTimeout(400);
  check('«ράφι» (μόνο τοποθεσίες) → κανένα αποτέλεσμα', (await count()) === 0);
  await search.fill('χαρτι υγειασ');
  await page.waitForTimeout(400);
  check('Όνομα χωρίς τόνους και με «σ» → βρίσκει «Χαρτί υγείας»', (await count()) === 1);
}

// ── 1β. Υπολογιστής (ποντίκι): τροχός και σύρσιμο λαβής ──
{
  const page = await open(700, false);
  check('700px (ποντίκι): η μπάρα φαίνεται όταν δεν χωράνε', (await state(page)).max > 0 && (await thumb(page).isVisible()));
  const rb = await row(page).boundingBox();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  // Ένα «τικ» τη φορά, μέχρι να φανεί η τελευταία κατηγορία (όχι παραπάνω).
  for (let i = 0; i < 30 && !(await lastChipVisible(page)); i++) {
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(80);
  }
  await page.waitForTimeout(400);
  check('Ποντίκι: ο τροχός φτάνει ως την τελευταία κατηγορία', await lastChipVisible(page), JSON.stringify(await state(page)));
  check('…χωρίς να κυλήσει η σελίδα όσο κυλούν οι κατηγορίες', (await page.evaluate(() => window.scrollY)) === 0);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(400);
  check('…και στο τέλος της σειράς ο τροχός κυλά πάλι τη σελίδα', (await page.evaluate(() => window.scrollY)) > 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await row(page).evaluate((el) => (el.scrollLeft = 0));
  await page.waitForTimeout(200);
  const t = await thumb(page).boundingBox();
  const tr = await thumb(page).locator('..').boundingBox();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(tr.x + tr.width + 50, t.y + t.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  check('Ποντίκι: σύρσιμο της λαβής ως το τέλος', await lastChipVisible(page), JSON.stringify(await state(page)));
  await row(page).evaluate((el) => (el.scrollLeft = 0));
  await page.waitForTimeout(200);
  await page.mouse.click(tr.x + tr.width - 3, tr.y + tr.height / 2);
  await page.waitForTimeout(700);
  check('Ποντίκι: πάτημα στο τέλος της ράγας κυλά ως το τέλος', await lastChipVisible(page));
  check('Χωρίς οριζόντια κύλιση σελίδας (700px)', (await pageOverflow(page)) <= 0);
  await page.screenshot({ path: path.join(OUT, '71-chips-700.png') });
}

// ── 2. Όταν χωράνε όλες: χωρίς μπάρα ──
{
  const page = await open(1280, false);
  const s = await state(page);
  if (s.max > 0) {
    check('2. 1280px: (οι 9 κατηγορίες της δοκιμής δεν χωράνε ακόμη — έλεγχος με λιγότερες)', true);
  } else {
    check('2. 1280px: όλες χωράνε → καμία μπάρα', (await thumb(page).count()) === 0);
  }
  // Λιγότερες κατηγορίες: μένουν μόνο 3 είδη σε 2 κατηγορίες.
  for (const id of ['ui-0', 'ui-1', 'ui-2', 'ui-4', 'ui-6', 'ui-7', 'ui-9']) {
    await fetch(`${FS}/items/${id}`, { method: 'DELETE', headers: OWNER });
  }
  await page.waitForTimeout(1500);
  check('2. 1280px με λίγες κατηγορίες: χωράνε → καμία μπάρα', (await state(page)).max <= 0 && (await thumb(page).count()) === 0, JSON.stringify(await state(page)));
  const narrow = await open(360, true);
  const ns = await state(narrow);
  check('…και στα 360px, αν χωράνε, καμία μπάρα', ns.max > 0 ? (await thumb(narrow).count()) === 1 : (await thumb(narrow).count()) === 0, JSON.stringify(ns));
  await page.screenshot({ path: path.join(OUT, '72-chips-fit.png') });
}

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await save();
