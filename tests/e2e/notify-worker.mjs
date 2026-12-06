// Ρυθμίσεις ειδοποιήσεων του Εργάτη: ανοίγουν από το μενού χρήστη, δείχνουν μόνο τη «Νέα εργασία»
// (όχι «Τελείωσε»/σύνοψη/email/δοκιμές), η ρύθμιση αποθηκεύεται, και η άδεια του browser δεν ζητείται ποτέ μόνη της.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { provision, fillLogin } from './helpers/auth.mjs';
import { FS } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const APP = 'http://localhost:5273/';
const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'notify-worker.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await provision('Διαχειριστής', '9999');
const maria = await provision('Μαρία', '1111');

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
// Μετρά κλήσεις στην άδεια ειδοποιήσεων: πριν το πάτημα κουμπιού πρέπει να είναι 0.
await page.addInitScript(() => {
  window.__permissionRequests = 0;
  if ('Notification' in window) {
    const original = Notification.requestPermission.bind(Notification);
    Notification.requestPermission = (...args) => { window.__permissionRequests += 1; return original(...args); };
  }
});
await page.goto(APP);
await fillLogin(page, 'Μαρία', '1111');
await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
await page.waitForTimeout(1500);
check('Άνοιγμα εφαρμογής: δεν ζητήθηκε άδεια ειδοποιήσεων', (await page.evaluate(() => window.__permissionRequests)) === 0);

await page.getByRole('button', { name: /Μενού χρήστη/ }).click();
await page.getByRole('menuitem', { name: 'Ειδοποιήσεις' }).click();
await page.getByText('Νέα εργασία', { exact: true }).waitFor({ timeout: 10000 });
check('Ο Εργάτης βλέπει τη ρύθμιση «Νέα εργασία»', true);
check('…όχι «Άμεση ειδοποίηση», σύνοψη, email ή δοκιμές', (await page.getByText(/Άμεση ειδοποίηση|Ημερήσια σύνοψη|Email για ειδοποιήσεις|Δοκιμαστική ειδοποίηση/).count()) === 0);
check('…όχι κουμπί που ζητά άδεια όπου δεν υποστηρίζεται (emulator: χωρίς VAPID)', (await page.getByRole('button', { name: /Ενεργοποίηση ειδοποιήσεων/ }).count()) === 0);
check('Η εμφάνιση της οθόνης δεν ζήτησε άδεια', (await page.evaluate(() => window.__permissionRequests)) === 0);

const toggle = page.getByRole('switch').first();
check('Η «Νέα εργασία» είναι ενεργή από προεπιλογή', (await toggle.getAttribute('aria-checked')) === 'true');
await toggle.click();
const stored = async () => (await (await fetch(`${FS}/notificationSettings/${maria.uid}`, { headers: { Authorization: 'Bearer owner' } })).json()).fields?.newJob?.booleanValue;
let off = false;
for (let i = 0; i < 40 && !off; i++) { off = (await stored()) === false; if (!off) await new Promise((r) => setTimeout(r, 250)); }
check('Η επιλογή αποθηκεύεται (newJob = false)', off);
check('Χωρίς οριζόντια κύλιση στα 360px', (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
await page.screenshot({ path: path.join(HERE, 'notify-worker.png'), fullPage: true });

await browser.close();
await save();
process.exit(failures ? 1 : 0);
