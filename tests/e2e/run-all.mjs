// Τρέχει όλα τα σενάρια του browser στο ξεχωριστό σετ emulators. Οδηγίες στο README, «Δοκιμές στον browser».
// Χρήση: npm run test:e2e              (όλα)
//        npm run test:e2e -- job-costs (όσα περιέχουν το κείμενο στο όνομά τους)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { DB, ROOT, ROOT_COLLECTIONS } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '.output');
mkdirSync(OUT, { recursive: true });

const CLEAR_URL = ROOT;
const READY_FUNCTION = 'http://127.0.0.1:5101/demo-stocktracer/europe-west1/createAccessCode';
const APPS = ['http://localhost:5273/'];
const READY_TIMEOUT_MS = 120_000;

// clear: άδεια βάση πριν το σενάριο. seed: δοκιμαστικά είδη. users: Διαχειριστής, Μαρία, Νίκος.
// rootFixtures: συλλογές του root που γράφει το ίδιο το σενάριο ως owner (για να ελέγξει ότι κανείς δεν τις διαβάζει).
const SUITES = [
  { name: 'create-org' },
  { name: 'org-login', rootFixtures: ['signupRequests', 'signupAttempts'] },
  { name: 'migrate-emails' },
  { name: 'job-costs' },
  { name: 'measure-modes' },
  { name: 'jobs-steps', clear: true },
  { name: 'jobs-sizes' },
  { name: 'job-details' },
  { name: 'job-assigned', clear: true },
  { name: 'photo-optional' },
  { name: 'product-picker' },
  { name: 'pdf-preview' },
  { name: 'csp', clear: true, rootFixtures: ['signupRequests', 'signupAttempts'] },
  { name: 'order-flow', clear: true, seed: true, users: true },
  { name: 'hide-location', clear: true, seed: true },
  { name: 'roles-api', clear: true },
  { name: 'report-cancel', clear: true },
  { name: 'notify-devices', clear: true },
  { name: 'notify-worker', clear: true },
  { name: 'org-isolation', clear: true, rootFixtures: ['accessCodes', 'itemPrices', 'items', 'jobConsumables', 'jobCosts', 'jobs', 'locationStats', 'locations', 'movements', 'notificationSettings', 'userPrefs'] },
  { name: 'org-functions', clear: true },
  { name: 'remember-me', clear: true },
  { name: 'landing' },
  { name: 'auth-history', clear: true },
  { name: 'signup-screen', clear: true, rootFixtures: ['signupRequests', 'signupAttempts'] },
  { name: 'signup', clear: true, rootFixtures: ['signupRequests', 'signupAttempts'] },
  { name: 'signup-approve', clear: true, rootFixtures: ['signupRequests', 'signupAttempts'] },
  { name: 'block-signup', clear: true, rootFixtures: ['signupRequests', 'signupAttempts'] },
  { name: 'app-check' },
  { name: 'delete-org', clear: true, rootFixtures: ['orgCodes', 'loginAttempts'] },
  { name: 'cleanup-legacy', clear: true, rootFixtures: ['orgCodes', 'loginAttempts'] },
];

const filters = process.argv.slice(2);
const chosen = filters.length ? SUITES.filter((suite) => filters.some((text) => suite.name.includes(text))) : SUITES;

const runScript = (file) => spawnSync(process.execPath, [file], { cwd: HERE, encoding: 'utf8' });
// Και η Firestore και ο Auth: οι χρήστες των σεναρίων έχουν email, που δεν μπορεί να υπάρχει δύο φορές.
const clear = async () => {
  await fetch(CLEAR_URL, { method: 'DELETE' });
  await fetch('http://127.0.0.1:9199/emulator/v1/projects/demo-stocktracer/accounts', { method: 'DELETE' });
};

// Όλα τα δεδομένα ζουν μέσα στους οργανισμούς: στο root επιτρέπονται μόνο οι global συλλογές.
const rootCollections = async () => {
  const response = await fetch(`${DB}:listCollectionIds`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: '{}' });
  return (await response.json()).collectionIds ?? [];
};

const answers = (url) => async () => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
};

// Οι θύρες των functions ανοίγουν πριν φορτώσουν: μετρά μόνο απάντηση από την ίδια τη function. Μια κλήση χωρίς
// σύνδεση αρκεί (απαντά UNAUTHENTICATED) και ξυπνά και τη function για το πρώτο σενάριο.
const functionsLoaded = async () => {
  try {
    const response = await fetch(READY_FUNCTION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: {} }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json();
    return Boolean(body.error?.status || body.result);
  } catch {
    return false;
  }
};

const failReady = (missing) => {
  console.error(`Δεν ετοιμάστηκαν σε ${READY_TIMEOUT_MS / 1000}":\n  ${missing.join('\n  ')}\nΔες στο README την ενότητα «Δοκιμές στον browser».`);
  process.exit(2);
};

const deadline = Date.now() + READY_TIMEOUT_MS;
const pending = new Map([
  ['Firestore (8180)', answers('http://127.0.0.1:8180/')],
  ['Auth (9199)', answers('http://127.0.0.1:9199/')],
  ['Functions (5101)', functionsLoaded],
  ...APPS.map((url) => [`Εφαρμογή (${url})`, answers(url)]),
]);
console.log('Αναμονή για emulators και εφαρμογές…');
while (pending.size > 0 && Date.now() < deadline) {
  for (const [label, ready] of pending) if (await ready()) pending.delete(label);
  if (pending.size > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
}
if (pending.size > 0) failReady([...pending.keys()]);

// Η πρώτη φόρτωση της Vite μεταγλωττίζει όλη την εφαρμογή: γίνεται εδώ, όχι μέσα σε σενάριο.
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const notLoaded = [];
for (const url of APPS) {
  const page = await browser.newPage();
  try {
    await page.goto(url, { timeout: Math.max(1000, deadline - Date.now()) });
    await page.locator('button').first().waitFor({ timeout: Math.max(1000, deadline - Date.now()) });
  } catch {
    notLoaded.push(`Εφαρμογή (${url})`);
  }
  await page.close();
}
await browser.close();
if (notLoaded.length > 0) failReady(notLoaded);

// Άδεια βάση και άδειος Auth πριν το πρώτο σενάριο.
await clear();
console.log('Έτοιμα.\n');

let failed = 0;
for (const suite of chosen) {
  if (suite.clear) await clear();
  if (suite.seed) runScript('seed-items.mjs');
  if (suite.users) runScript('prep-users.mjs');

  const report = path.join(OUT, `${suite.name}.txt`);
  rmSync(report, { force: true });
  const rootBefore = new Set(await rootCollections());
  const { status, stderr } = runScript(`${suite.name}.mjs`);
  const text = existsSync(report) ? readFileSync(report, 'utf8') : '';
  const summary = text.match(/(\d+) επιτυχίες, (\d+) αποτυχίες/);
  const allowed = [...ROOT_COLLECTIONS, ...(suite.rootFixtures ?? [])];
  const rootLeaks = (await rootCollections()).filter((name) => !rootBefore.has(name) && !allowed.includes(name));
  const ok = status === 0 && summary !== null && summary[2] === '0' && rootLeaks.length === 0;
  if (!ok) failed += 1;

  console.log(`${ok ? '✓' : '✗'} ${suite.name.padEnd(16)} ${summary ? `${summary[1]} επιτυχίες, ${summary[2]} αποτυχίες` : 'χωρίς αποτέλεσμα'}`);
  if (rootLeaks.length > 0) console.log(`    ✗ Νέες συλλογές στο root: ${rootLeaks.join(', ')}`);
  if (!ok) {
    text.split('\n').filter((line) => line.startsWith('✗')).slice(0, 12).forEach((line) => console.log(`    ${line}`));
    if (!summary && stderr) console.log(stderr.split('\n').slice(0, 8).map((line) => `    ${line}`).join('\n'));
  }
}

console.log(failed === 0 ? `\nΌλα εντάξει (${chosen.length} σενάρια).` : `\n${failed} από ${chosen.length} σενάρια απέτυχαν. Αναλυτικά: tests/e2e/.output/`);
process.exit(failed === 0 ? 0 : 1);
