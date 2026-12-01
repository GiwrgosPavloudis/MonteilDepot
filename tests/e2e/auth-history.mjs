// Ιστορικό browser στις οθόνες εκτός σύνδεσης: landing → σύνδεση → αίτηση με «πίσω»/«μπροστά», μάζεμα των εγγραφών μετά τη
// σύνδεση (ένα «πίσω» βγάζει από το site), καθαρή σύνδεση μετά την αποσύνδεση, «← Αρχική», κινητό με το μενού.
// Το «εξωτερικό site» είναι η about:blank: «βγήκε από το site» σημαίνει ότι το URL έγινε about:blank.
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { fillLogin, provision } from './helpers/auth.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const APP = 'http://localhost:5273/';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'auth-history.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`); failures++; await save(); console.log(results.join('\n')); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await provision('Μαρία', '1111');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });

// Καταγράφει κάθε οθόνη που φάνηκε (landing / login / signup / app) με τη σειρά, για να φανεί κάθε τρεμόπαιγμα.
const WATCH = () => {
  const nameOf = () =>
    document.querySelector('nav[aria-label="Κύρια πλοήγηση"]') ? 'app'
    : document.querySelector('#login-email') ? 'login'
    : document.querySelector('#signup-org') ? 'signup'
    : (document.querySelector('h1')?.textContent || '').includes('πάντα υπό') ? 'landing' : 'other';
  window.__screens = [];
  window.__screenNow = nameOf;
  const note = () => { const n = nameOf(); const a = window.__screens; if (a[a.length - 1] !== n) a.push(n); };
  new MutationObserver(note).observe(document, { childList: true, subtree: true });
};

const open = async (viewport = { width: 1280, height: 900 }, mobile = false) => {
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  await ctx.addInitScript(WATCH);
  const page = await ctx.newPage();
  await page.goto('about:blank');
  return { ctx, page };
};
const settle = (page) => page.waitForTimeout(500);
const now = async (page) => {
  const url = page.url();
  if (url === 'about:blank') return 'about:blank';
  const screen = await page.evaluate(() => window.__screenNow?.());
  return `${screen} (${new URL(url).pathname}${new URL(url).search})`;
};
const back = async (page) => { await page.goBack().catch(() => {}); await settle(page); };
const forward = async (page) => { await page.goForward().catch(() => {}); await settle(page); };
const waitFor = (page, sel) => page.locator(sel).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
const toLogin = async (page) => { await page.getByRole('button', { name: 'Σύνδεση', exact: true }).first().click(); await waitFor(page, '#login-email'); await settle(page); };
const toApp = async (page) => { await fillLogin(page, 'Μαρία', '1111'); return waitFor(page, 'nav[aria-label="Κύρια πλοήγηση"]'); };
const seq = (page) => page.evaluate(() => window.__screens.join(' → '));
const landing = (page) => waitFor(page, 'h1:has-text("πάντα υπό")');

// a) εξωτερική σελίδα → landing → «Σύνδεση» → πίσω
{
  const { ctx, page } = await open();
  await page.goto(`${APP}?screen=landing`); await landing(page);
  await toLogin(page);
  const onLogin = await now(page);
  await back(page);
  const afterBack = await now(page);
  check('a) landing → «Σύνδεση» → πίσω', onLogin.startsWith('login') && afterBack.startsWith('landing'), `είδα: ${onLogin} → πίσω → ${afterBack}`);
  await back(page);
  check('a) δεύτερο πίσω βγάζει από το site', (await now(page)) === 'about:blank', `είδα: ${await now(page)}`);
  await ctx.close();
}

// b) απευθείας άνοιγμα σύνδεσης (referrer κενός) → πίσω
{
  const { ctx, page } = await open();
  await page.goto(`${APP}?screen=login`); await waitFor(page, '#login-email'); await settle(page);
  const opened = await now(page);
  await back(page);
  const afterBack = await now(page);
  check('b) απευθείας σύνδεση → πίσω → landing', opened.startsWith('login') && afterBack.startsWith('landing'), `είδα: ${opened} → πίσω → ${afterBack}`);
  await back(page);
  check('b) και δεύτερο πίσω βγάζει από το site', (await now(page)) === 'about:blank', `είδα: ${await now(page)}`);
  await ctx.close();
}

// c) επιτυχής σύνδεση → ΕΝΑ πίσω βγάζει από το site, χωρίς φόρμα
{
  const { ctx, page } = await open();
  await page.goto(`${APP}?screen=landing`); await landing(page);
  await toLogin(page);
  const ok = await toApp(page); await settle(page);
  const state = await page.evaluate(() => JSON.stringify(history.state));
  const screens = await seq(page);
  check('c) μετά τη σύνδεση φαίνεται η εφαρμογή', ok, `είδα: ${await now(page)}, history.state=${state}`);
  check('c) καμία landing/σύνδεση να τρεμοπαίζει μετά την εφαρμογή', !/app.*(landing|login|signup)/.test(screens), `είδα σειρά οθονών: ${screens}`);
  await back(page);
  const after = await now(page);
  check('c) ένα πίσω βγάζει από το site', after === 'about:blank', `είδα: ${after}`);
  await forward(page);
  const fwd = await now(page);
  check('c) μπροστά δεν δείχνει φόρμα σύνδεσης', !fwd.startsWith('login') && !fwd.startsWith('signup'), `είδα: ${fwd}`);
  await ctx.close();
}

// c2) σύνδεση ύστερα από απευθείας άνοιγμα της σύνδεσης (δύο δικές μας εγγραφές + εξωτερική)
{
  const { ctx, page } = await open();
  await page.goto(`${APP}?screen=login`); await waitFor(page, '#login-email');
  await toApp(page); await settle(page);
  const screens = await seq(page);
  await back(page);
  check('c2) απευθείας σύνδεση → είσοδος → ένα πίσω βγάζει από το site', (await now(page)) === 'about:blank', `είδα: ${await now(page)}, οθόνες: ${screens}`);
  await ctx.close();
}

// d) «← Αρχική»
{
  const { ctx, page } = await open();
  await page.goto(`${APP}?screen=landing`); await landing(page);
  await toLogin(page);
  const linkVisible = await page.getByRole('link', { name: '← Αρχική' }).isVisible();
  await page.getByRole('link', { name: '← Αρχική' }).click(); await settle(page);
  const afterClick = await now(page);
  check('d) «← Αρχική» ορατό και πηγαίνει στην landing', linkVisible && afterClick.startsWith('landing'), `είδα: ορατό=${linkVisible}, μετά το κλικ ${afterClick}`);
  await back(page);
  check('d) ένα πίσω ακόμη βγάζει από το site (καμία νεκρή εγγραφή)', (await now(page)) === 'about:blank', `είδα: ${await now(page)}`);
  await ctx.close();
}

// e) landing → σύνδεση → αίτηση → πίσω → πίσω   και   f) μπροστά
{
  const { ctx, page } = await open();
  await page.goto(`${APP}?screen=landing`); await landing(page);
  await toLogin(page);
  await page.getByRole('button', { name: /Νέος οργανισμός/ }).click(); await waitFor(page, '#signup-org'); await settle(page);
  const s1 = await now(page);
  await back(page); const s2 = await now(page);
  await back(page); const s3 = await now(page);
  check('e) αίτηση → πίσω → σύνδεση → πίσω → landing', s1.startsWith('signup') && s2.startsWith('login') && s3.startsWith('landing'), `είδα: ${s1} → ${s2} → ${s3}`);
  await forward(page); const f1 = await now(page);
  await forward(page); const f2 = await now(page);
  await back(page); const f3 = await now(page);
  await forward(page); const f4 = await now(page);
  check('f) μπροστά/πίσω δεν σπάει τίποτα', f1.startsWith('login') && f2.startsWith('signup') && f3.startsWith('login') && f4.startsWith('signup'), `είδα: μπροστά ${f1}, μπροστά ${f2}, πίσω ${f3}, μπροστά ${f4}`);
  await page.getByRole('button', { name: 'Έχω ήδη λογαριασμό' }).click(); await settle(page);
  const g1 = await now(page);
  await back(page); const g2 = await now(page);
  check('f) «Έχω ήδη λογαριασμό» → πίσω → αίτηση', g1.startsWith('login') && g2.startsWith('signup'), `είδα: ${g1} → πίσω → ${g2}`);
  await ctx.close();
}

// g) αποσύνδεση → πίσω δεν ξαναμπαίνει στην εφαρμογή
{
  const { ctx, page } = await open();
  await page.goto(`${APP}?screen=landing`); await landing(page);
  await toLogin(page); await toApp(page); await settle(page);
  await page.getByRole('button', { name: /Μενού χρήστη/ }).click();
  await page.getByRole('menuitem', { name: 'Αποσύνδεση' }).click();
  await waitFor(page, '#login-email'); await settle(page);
  const afterLogout = await now(page);
  const state = await page.evaluate(() => JSON.stringify(history.state));
  check('g) μετά την αποσύνδεση καθαρή σύνδεση (όχι landing)', afterLogout.startsWith('login'), `είδα: ${afterLogout}, history.state=${state}`);
  await back(page);
  const afterBack = await now(page);
  check('g) πίσω δεν ξαναμπαίνει στην εφαρμογή', afterBack === 'about:blank', `είδα: ${afterBack}`);
  await forward(page);
  const afterFwd = await now(page);
  check('g) μπροστά δεν δείχνει την εφαρμογή', !afterFwd.startsWith('app'), `είδα: ${afterFwd}`);
  await ctx.close();
}

// h) κινητό 360px, «Σύνδεση» από το μενού
{
  const { ctx, page } = await open({ width: 360, height: 740 }, true);
  await page.goto(`${APP}?screen=landing`); await landing(page);
  await page.getByRole('button', { name: 'Μενού' }).click();
  await page.locator('#ld-menu').getByRole('button', { name: 'Σύνδεση' }).click();
  await waitFor(page, '#login-email'); await settle(page);
  const onLogin = await now(page);
  const link = await page.getByRole('link', { name: '← Αρχική' }).boundingBox();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await back(page);
  const afterBack = await now(page);
  check('h) κινητό: μενού → «Σύνδεση» → πίσω → landing', onLogin.startsWith('login') && afterBack.startsWith('landing'), `είδα: ${onLogin} → πίσω → ${afterBack}`);
  check('h) κινητό: «← Αρχική» μέσα στην οθόνη, ≥44px, χωρίς οριζόντια κύλιση', !!link && link.x >= 0 && link.y >= 0 && link.height >= 44 && overflow <= 0, `είδα: ${JSON.stringify(link)}, κύλιση ${overflow}px`);
  await ctx.close();
}

await browser.close();
await save();
console.log(results.join('\n'));
process.exit(failures ? 1 : 0);
