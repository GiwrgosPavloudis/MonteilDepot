// Landing Red Noir (?screen=landing): φορτώνει, τα CTA πάνε σε αίτηση / σύνδεση, καμία οριζόντια κύλιση (360px και 1280px),
// και οι γραμματοσειρές είναι μόνο Manrope / Inter (καμία GFS Didot).
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const APP = 'http://localhost:5273/';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'landing.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const seen = (page, selector, ms = 15000) => page.locator(selector).first().waitFor({ timeout: ms }).then(() => true, () => false);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [label, viewport, mobile] of [['360px', { width: 360, height: 740 }, true], ['1280px', { width: 1280, height: 900 }, false]]) {
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();

  // Χωρίς ?screen, στους emulators ανοίγει η σύνδεση (τοπική χρήση και σενάρια).
  await page.goto(APP);
  check(`${label}: χωρίς ?screen στους emulators ανοίγει η σύνδεση`, await seen(page, '#login-email'));

  await page.goto(`${APP}?screen=landing`);
  check(`${label}: η landing φορτώνει (τίτλος hero)`, await seen(page, 'h1:has-text("πάντα υπό")'));
  check(`${label}: καμία οριζόντια κύλιση`, (await overflow(page)) <= 0, `${await overflow(page)}px`);
  await page.waitForTimeout(1200);
  check(`${label}: καμία οριζόντια κύλιση και μετά τα animations`, (await overflow(page)) <= 0);
  for (const id of ['#how', '#features', '#start']) check(`${label}: υπάρχει η ενότητα ${id}`, (await page.locator(id).count()) === 1);
  check(`${label}: οι 4 καταστάσεις με ελληνική ετικέτα`, (await Promise.all(['Τελείωσε', 'Λίγο έμεινε', 'Σε παραγγελία', 'Επαρκεί'].map((t) => page.locator('#features').getByText(t, { exact: true }).count()))).every((n) => n === 1));

  // Γραμματοσειρές
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const families = new Set();
    for (const el of document.querySelectorAll('body *')) families.add(getComputedStyle(el).fontFamily.split(',')[0].trim().replace(/"/g, ''));
    const h1 = getComputedStyle(document.querySelector('h1')).fontFamily;
    const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, ''));
    return { families: [...families], h1, loaded };
  });
  check(`${label}: μόνο Manrope / Inter / συστήματος στα στοιχεία`, fonts.families.every((f) => /^(Manrope|Inter|ui-sans-serif|ui-monospace|system-ui)$/.test(f)), fonts.families.join(', '));
  check(`${label}: ο τίτλος σε Manrope`, /Manrope/.test(fonts.h1));
  check(`${label}: καμία GFS Didot στα φορτωμένα fonts`, !fonts.loaded.some((f) => /didot/i.test(f)) && fonts.loaded.some((f) => f === 'Manrope'), fonts.loaded.join(', '));

  // «Κλείστε συνάντηση»: εξωτερικός σύνδεσμος κρατήσεων, χωρίς mailto και χωρίς αίτηση εγγραφής
  const BOOKING = 'https://cal.com/monteildepot/parousiasi';
  const links = await page.locator(`a[href="${BOOKING}"]`).count();
  check(`${label}: 3 σύνδεσμοι κρατήσεων (navbar, hero, τελικό CTA)`, links === 3, String(links));
  check(`${label}: κανένας σύνδεσμος mailto`, (await page.locator('a[href^="mailto:"]').count()) === 0);
  check(`${label}: οι σύνδεσμοι κρατήσεων ανοίγουν σε νέα καρτέλα με noopener`, (await page.locator(`a[href="${BOOKING}"][target="_blank"][rel~="noopener"]`).count()) === 3);

  // FAQ: ένα ανοίγει τη φορά, μετά το τελικό CTA δεν μπαίνει (η ενότητα είναι πριν από αυτό)
  const faq = page.locator('#faq details');
  await faq.nth(0).locator('summary').click();
  await faq.nth(2).locator('summary').click();
  const openFaq = await page.locator('#faq details[open]').count();
  check(`${label}: FAQ, ανοιχτό μόνο ένα τη φορά`, openFaq === 1 && (await faq.nth(2).evaluate((el) => el.open)), String(openFaq));
  check(`${label}: FAQ πριν από το τελικό CTA`, await page.evaluate(() => { const f = document.querySelector('#faq'); const last = document.querySelector('main section:last-of-type'); return !!f && !!last && f !== last && !!(f.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  check(`${label}: καμία οριζόντια κύλιση με ανοιχτό FAQ`, (await overflow(page)) <= 0);

  // Navbar: μενού desktop / ☰ κινητό
  const nav = page.locator('header nav');
  const navText = await nav.innerText();
  check(`${label}: κανένα «Λειτουργίες» στο navbar`, !/Λειτουργίες/.test(navText));
  check(`${label}: υπάρχει ενότητα #faq με 5 ερωτήσεις`, (await page.locator('#faq details').count()) === 5);
  const burger = page.getByRole('button', { name: 'Μενού' });
  const linksVisible = await Promise.all(['Πώς λειτουργεί', 'Πώς ξεκινάτε', 'Συχνές ερωτήσεις'].map((t) => nav.getByRole('link', { name: t }).isVisible()));
  const pill = nav.getByRole('link', { name: 'Κλείστε συνάντηση' });
  if (!mobile) {
    check(`${label}: σύνδεσμοι «Πώς λειτουργεί», «Πώς ξεκινάτε», «Συχνές ερωτήσεις» ορατοί`, linksVisible.every(Boolean));
    check(`${label}: δεν υπάρχει ☰`, !(await burger.isVisible()));
    check(`${label}: «Σύνδεση» και pill «Κλείστε συνάντηση» ορατά`, (await nav.getByRole('button', { name: 'Σύνδεση' }).isVisible()) && (await pill.isVisible()));
  } else {
    check(`${label}: σύνδεσμοι κρυμμένοι, ☰ ορατό`, !linksVisible.some(Boolean) && (await burger.isVisible()));
    check(`${label}: το pill κρύβεται στα 360px`, !(await pill.isVisible()));
    const badge = await page.locator('main span.rounded-2xl').first().boundingBox();
    check(`${label}: το badge του hero δεν ξεχειλίζει`, !!badge && badge.x >= 0 && badge.x + badge.width <= 360, JSON.stringify(badge));
    await burger.click();
    const menu = page.locator('#ld-menu');
    check(`${label}: το ☰ ανοίγει πάνελ`, await seen(page, '#ld-menu'));
    const bg = await menu.evaluate((el) => getComputedStyle(el).backgroundColor);
    check(`${label}: το πάνελ έχει συμπαγές φόντο`, /^rgb\(/.test(bg), bg);
    const items = await menu.locator('a, button').allInnerTexts();
    check(`${label}: περιεχόμενο πάνελ με σειρά`, items.map((t) => t.trim()).join('|') === 'Πώς λειτουργεί|Πώς ξεκινάτε|Συχνές ερωτήσεις|Σύνδεση|Κλείστε συνάντηση', items.join('|'));
    check(`${label}: το πάνελ έχει σύνδεσμο κρατήσεων`, (await menu.locator(`a[href="${BOOKING}"]`).count()) === 1);
    check(`${label}: καμία οριζόντια κύλιση με ανοιχτό μενού`, (await overflow(page)) <= 0);
    await menu.getByRole('link', { name: 'Πώς ξεκινάτε' }).click();
    check(`${label}: πάτημα συνδέσμου κλείνει το μενού`, (await page.locator('#ld-menu').count()) === 0);
    await burger.click();
    await page.locator('#ld-menu').getByRole('button', { name: 'Σύνδεση' }).click();
    check(`${label}: «Σύνδεση» από το μενού ανοίγει τη σύνδεση`, await seen(page, '#login-email'));
    await page.goto(`${APP}?screen=landing`);
    await seen(page, 'h1:has-text("πάντα υπό")');
  }
  check(`${label}: δεν προβάλλεται «Ζητήστε πρόσβαση»`, (await page.getByText('Ζητήστε πρόσβαση').count()) === 0);
  check(`${label}: καμία αναφορά στο «Zoom» στη σελίδα`, !/zoom/i.test(await page.locator('body').innerText()) && !/zoom/i.test(await page.content()));
  check(`${label}: βήμα 01 «30 λεπτά, online»`, (await page.locator('#start').getByText('30 λεπτά, online. Σας δείχνουμε την εφαρμογή και συζητάμε την τιμή.').count()) === 1);
  const band = page.locator('main section.bg-primary p');
  check(`${label}: κόκκινη μπάντα, δύο γραμμές`, (await band.innerText()).replace(/\s+/g, ' ').trim() === 'Ξέρετε τι τελειώνει. Πριν τελειώσει.' && (await band.locator('span').count()) === 2);
  const lines = await band.evaluate((el) => [...el.querySelectorAll('span')].map((sp) => Math.round(sp.getBoundingClientRect().height / parseFloat(getComputedStyle(sp).lineHeight))));
  check(`${label}: κάθε πρόταση σε μία γραμμή (καμία ορφανή λέξη)`, lines.every((n) => n === 1), lines.join(','));
  check(`${label}: καμία παρένθεση λίστας μορφών στο hero`, !(await page.locator('main section').first().innerText()).includes('('));
  // «Σύνδεση» (hero) → login
  // Νέο page ανά βήμα (καθαρό ιστορικό): goto στο ίδιο URL μετά από κλικ στη σύνδεση είναι επαναφόρτωση και κρατά την οθόνη σύνδεσης.
  // Το viewport ορίζεται στο context, άρα τα νέα pages το κληρονομούν· ελέγχεται παρακάτω.
  const heroPage = await ctx.newPage();
  await heroPage.goto(`${APP}?screen=landing`);
  await heroPage.locator('main').getByRole('button', { name: /Σύνδεση/ }).first().click();
  check(`${label}: «Σύνδεση» (hero) ανοίγει τη σύνδεση`, await seen(heroPage, '#login-email'));
  await heroPage.close();
  // Navbar
  const navPage = await ctx.newPage();
  await navPage.goto(`${APP}?screen=landing`);
  const navWidth = await navPage.evaluate(() => window.innerWidth);
  check(`${label}: το page του navbar έχει πλάτος ${viewport.width}px`, navWidth === viewport.width, `${navWidth}px`);
  if (!mobile) await navPage.locator('header').getByRole('button', { name: 'Σύνδεση' }).click();
  else { await navPage.getByRole('button', { name: 'Μενού' }).click(); await navPage.locator('#ld-menu').getByRole('button', { name: 'Σύνδεση' }).click(); }
  check(`${label}: «Σύνδεση» (navbar) ανοίγει τη σύνδεση`, await seen(navPage, '#login-email'));
  await navPage.close();
  await ctx.close();
}

await browser.close();
await save();
process.exit(failures === 0 ? 0 : 1);
