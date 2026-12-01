// Οθόνες εγγραφής: σύνδεσμος από τη σύνδεση, έλεγχοι φόρμας, οθόνη αναμονής και απόρριψης (360px, χωρίς router).
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { DB } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const APP = 'http://localhost:5273/';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'signup-screen.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const EMAIL = `apply-${Date.now()}@e2e.test`;
const PASSWORD = 'E2e-apply-pass!';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const seen = (selector, ms = 15000) => page.locator(selector).first().waitFor({ timeout: ms }).then(() => true, () => false);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

await page.goto(APP);
check('Σύνδεση: ο σύνδεσμος «Νέος οργανισμός; Δημιουργία λογαριασμού»', await seen('#login-email') && (await page.getByRole('button', { name: 'Νέος οργανισμός; Δημιουργία λογαριασμού' }).count()) === 1);
await page.getByRole('button', { name: /Δημιουργία λογαριασμού/ }).click();
check('Ανοίγει η φόρμα αίτησης (χωρίς όρους, χωρίς οριζόντια κύλιση)', await seen('#signup-org') && (await overflow()) <= 0 && (await page.getByText(/όρους/i).count()) === 0);
check('Το checkbox «Να παραμείνω συνδεδεμένος» είναι ΟΝ', await page.locator('#signup-remember').isChecked());

const fill = async (orgName, name, email, password, confirm) => {
  await page.locator('#signup-org').fill(orgName);
  await page.locator('#signup-name').fill(name);
  await page.locator('#signup-email').fill(email);
  await page.locator('#signup-password').fill(password);
  await page.locator('#signup-confirm').fill(confirm);
};
const submit = () => page.getByRole('button', { name: 'Υποβολή αίτησης' }).click();
const alertText = async () => (await page.locator('[role=alert]').first().innerText().catch(() => ''));

await fill('Α', 'Νίκος Τεστ', EMAIL, PASSWORD, PASSWORD);
await submit();
check('Σύντομο όνομα εταιρείας → μήνυμα', (await alertText()).includes('εταιρείας'));
await fill('Εταιρεία Δοκιμής', 'Νίκος Τεστ', 'oxi-email', PASSWORD, PASSWORD);
await submit();
check('Άκυρο email → μήνυμα', (await alertText()).includes('email'));
await fill('Εταιρεία Δοκιμής', 'Νίκος Τεστ', EMAIL, 'short', 'short');
await submit();
check('Σύντομος κωδικός → μήνυμα', (await alertText()).includes('8 χαρακτήρες'));
await fill('Εταιρεία Δοκιμής', 'Νίκος Τεστ', EMAIL, PASSWORD, `${PASSWORD}x`);
await submit();
check('Κωδικοί που δεν ταιριάζουν → μήνυμα', (await alertText()).includes('δεν ταιριάζουν'));
await page.getByRole('button', { name: 'Εμφάνιση κωδικού' }).click();
check('Το toggle δείχνει και τα δύο πεδία κωδικού', (await page.locator('#signup-password').getAttribute('type')) === 'text' && (await page.locator('#signup-confirm').getAttribute('type')) === 'text');

await page.getByRole('button', { name: 'Έχω ήδη λογαριασμό' }).click();
check('«Έχω ήδη λογαριασμό» γυρίζει στη σύνδεση', await seen('#login-email'));
await page.getByRole('button', { name: /Δημιουργία λογαριασμού/ }).click();
await seen('#signup-org');

await fill('Εταιρεία Δοκιμής', 'Νίκος Τεστ', EMAIL, PASSWORD, PASSWORD);
await submit();
check('Υποβολή → οθόνη αναμονής με το όνομα του οργανισμού', await seen('[data-signup-status=pending]') && (await page.getByText('Η αίτηση για τον οργανισμό').count()) === 1 && (await page.getByText('Εταιρεία Δοκιμής').count()) === 1);
check('…με «Θα λάβεις email όταν εγκριθεί» και κουμπί «Αποσύνδεση»', (await page.getByText('Θα λάβεις email όταν').count()) === 1 && (await page.getByRole('button', { name: 'Αποσύνδεση' }).count()) === 1);
check('…χωρίς οριζόντια κύλιση', (await overflow()) <= 0);
await page.reload();
check('Μετά από reload μένει στην οθόνη αναμονής (η συνεδρία κράτησε)', await seen('[data-signup-status=pending]'));

// Σε αναμονή: ΜΟΝΟ η οθόνη αναμονής, ποτέ οθόνη της εφαρμογής ή οθόνη εκτός σύνδεσης, ούτε μέσω URL.
const onlyPending = async () => (await seen('[data-signup-status=pending]'))
  && (await page.locator('nav[aria-label="Κύρια πλοήγηση"]').count()) === 0
  && (await page.locator('#login-email, #signup-org').count()) === 0
  && (await page.getByText(/Αναζήτηση είδους|Λίγο έμεινε|Τελείωσε|Νέα εργασία|Λίστα παραγγελίας/).count()) === 0;
check('Σε αναμονή: μόνο η οθόνη αναμονής, καμία οθόνη εφαρμογής', await onlyPending());
for (const query of ['?screen=login', '?screen=signup', '?screen=landing', '?tab=stock', '?tab=orders', '?tab=jobs', '?tab=movements', '?tab=codes', '?screen=login&tab=stock']) {
  await page.goto(`${APP}${query}`);
  await page.waitForTimeout(800);
  check(`Σε αναμονή, URL ${query}: μόνο η οθόνη αναμονής`, await onlyPending());
}

// Απόρριψη από τον server (εδώ: owner στον emulator).
const requests = (await (await fetch(`${DB}/signupRequests?pageSize=10`, { headers: OWNER })).json()).documents ?? [];
const mine = requests.find((d) => d.fields?.email?.stringValue === EMAIL.toLowerCase());
check('Setup: υπάρχει η αίτηση στον server', Boolean(mine));
await fetch(`${DB}/${mine.name.split('/documents/')[1]}?updateMask.fieldPaths=status&updateMask.fieldPaths=rejectReason`, {
  method: 'PATCH',
  headers: OWNER,
  body: JSON.stringify({ fields: { status: { stringValue: 'rejected' }, rejectReason: { stringValue: 'Ελλιπή στοιχεία εταιρείας' } } }),
});
check('Απόρριψη: «Η αίτηση δεν εγκρίθηκε» και ο λόγος, ζωντανά', await seen('[data-signup-status=rejected]') && (await page.getByText('Η αίτηση δεν εγκρίθηκε').count()) === 1 && (await page.getByText('Ελλιπή στοιχεία εταιρείας').count()) === 1);
check('Απορριμμένη αίτηση: ούτε εδώ οθόνη εφαρμογής', (await page.locator('nav[aria-label="Κύρια πλοήγηση"]').count()) === 0 && (await page.locator('#login-email, #signup-org').count()) === 0);
await page.goto(`${APP}?tab=stock`);
await page.waitForTimeout(800);
check('Απορριμμένη αίτηση, URL ?tab=stock: μόνο η οθόνη «δεν εγκρίθηκε»', (await seen('[data-signup-status=rejected]')) && (await page.locator('nav[aria-label="Κύρια πλοήγηση"]').count()) === 0);

await page.getByRole('button', { name: 'Αποσύνδεση' }).click();
check('«Αποσύνδεση» γυρίζει στη σύνδεση', await seen('#login-email'));

await browser.close();
await save();
process.exit(failures === 0 ? 0 : 1);
