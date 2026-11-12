// Ειδοποιήσεις στον οργανισμό: η σελίδα «Ειδοποιήσεις» γράφει στο organizations/{orgId}/notificationSettings, και
// τα κουμπιά «Δοκιμαστική ειδοποίηση» και «Αποστολή σύνοψης τώρα» βρίσκουν τις συσκευές εκεί (360px).
import { mkdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { provision } from './provision.mjs';
import { COMMIT, DB, DOCS, FS, ROOT, fillOrg } from './paths.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const OUT = path.join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const APP = 'http://localhost:5273/';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const AUTH = 'http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo-api-key';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(HERE, 'notify-devices.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n').slice(0, 3).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const S = (v) => ({ stringValue: v });
const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
const ownerGet = async (url) => { const r = await fetch(url, { headers: OWNER }); return r.status === 200 ? (await r.json()).fields : null; };
const ownerList = async (url) => (await (await fetch(`${url}?pageSize=300`, { headers: OWNER })).json()).documents || [];

await fetch(ROOT, { method: 'DELETE' });
const adminLogin = await provision('Διαχειριστής', '9999');
await provision('Μαρία', '1111');
const idToken = (await (await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: adminLogin.result.token, returnSecureToken: true }) })).json()).idToken;
const adminUid = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).user_id;
// Ένα είδος σε έλλειψη, ώστε η σύνοψη να μην είναι κενή.
await fetch(`${FS}/items/bleach`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Χλωρίνη'), category: S('Υγρά'), kind: S('consumable'), unit: S('τεμ.'), status: S('out') } }) });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
const page = await ctx.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

await page.goto(APP);
await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
await fillOrg(page);
await page.locator('#login-name').fill('Διαχειριστής');
for (const d of '9999') await page.getByRole('button', { name: d, exact: true }).click();
await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
await page.goto(`${APP}?tab=settings`);
await page.getByRole('heading', { name: 'Ειδοποιήσεις' }).waitFor({ timeout: 15000 });
const testButton = page.getByRole('button', { name: 'Δοκιμαστική ειδοποίηση' });
const summaryButton = page.getByRole('button', { name: 'Αποστολή σύνοψης τώρα' });
await testButton.and(page.locator(':enabled')).waitFor({ timeout: 10000 });

// ── 1. Η σελίδα γράφει στον οργανισμό ──
await page.locator('#notify-email').fill('manager@example.gr');
await page.locator('#notify-email').press('Enter');
const settingsUrl = `${FS}/notificationSettings/${adminUid}`;
check('Η ρύθμιση γράφτηκε στον οργανισμό', await waitFor(async () => (await ownerGet(settingsUrl))?.email?.stringValue === 'manager@example.gr'));
check('…και τίποτα στο root', (await ownerList(`${DB}/notificationSettings`)).length === 0);

// ── 2. Χωρίς συσκευή ──
const runAndRead = async (button) => {
  await button.click();
  // Το αποτέλεσμα κάτω από τα κουμπιά (όχι τα toasts, που έχουν κι αυτά role="status").
  const status = page.locator('main p[role="status"]');
  await status.waitFor({ timeout: 15000 });
  await waitFor(async () => !(await status.innerText()).includes('Αποστολή…'), 15000);
  return status.innerText();
};
const noDevice = await runAndRead(testButton);
check('Δοκιμαστική χωρίς συσκευή: «καμία συσκευή»', noDevice.includes('Push: καμία συσκευή με ενεργές ειδοποιήσεις'), noDevice);

// ── 3. Μία συσκευή, γραμμένη όπως την γράφει το enablePush (merge + arrayUnion), με τα rules του Διαχειριστή ──
const TOKEN = `e2e-device-${Date.now()}`;
const added = await fetch(COMMIT, {
  method: 'POST',
  headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ writes: [{
    update: { name: `${DOCS}/notificationSettings/${adminUid}`, fields: {} },
    updateMask: { fieldPaths: [] },
    updateTransforms: [{ fieldPath: 'tokens', appendMissingElements: { values: [S(TOKEN)] } }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
  }] }),
});
check('(Ο Διαχειριστής γράφει συσκευή στον οργανισμό)', added.status === 200, String(added.status));
check('Η σελίδα δείχνει 1 συσκευή', await waitFor(async () => /Συσκευές με ενεργές ειδοποιήσεις:\s*1/.test(await page.locator('main').innerText())));

const withDevice = await runAndRead(testButton);
check('«Δοκιμαστική ειδοποίηση» βρίσκει τη συσκευή', withDevice.includes('Push: δοκιμαστικό περιβάλλον — δεν παραδίδεται (1 συσκευές)'), withDevice);
const summary = await runAndRead(summaryButton);
check('«Αποστολή σύνοψης τώρα» βρίσκει τη συσκευή', summary.includes('Push: δοκιμαστικό περιβάλλον — δεν παραδίδεται (1 συσκευές)'), summary);
await page.screenshot({ path: path.join(OUT, '600-notify-devices-360.png'), fullPage: true });

const log = await ownerList(`${FS}/notificationLog`);
const pushLog = log.filter((d) => d.fields.channel.stringValue === 'push' && d.fields.status.stringValue === 'skipped-emulator');
check('Καταγραφή στο notificationLog του οργανισμού (δοκιμαστική + σύνοψη)', ['test', 'daily-summary'].every((kind) => pushLog.some((d) => d.fields.kind.stringValue === kind)), `${log.length} εγγραφές`);
check('Το root δεν έχει notificationLog', (await ownerList(`${DB}/notificationLog`)).length === 0);
check('Καμία οριζόντια κύλιση στα 360px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
check('Χωρίς σφάλματα σελίδας', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
await save();
process.exit(failures === 0 ? 0 : 1);
