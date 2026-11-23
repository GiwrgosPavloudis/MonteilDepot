// «Να παραμείνω συνδεδεμένος»: με το checkbox ΟΝ η συνεδρία μένει στη συσκευή (IndexedDB), με OFF μένει μόνο στο
// sessionStorage του tab (νέο tab = οθόνη σύνδεσης), το email δεν θυμάται, και η αποσύνδεση σβήνει τη cache της Firestore.
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ADMIN, emailFor, passwordFor, provision } from './helpers/auth.mjs';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
mkdirSync(HERE, { recursive: true });
const APP = 'http://localhost:5273/';

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const section = (title) => results.push(`— ${title} —`);
const save = () => writeFile(path.join(HERE, 'remember-me.txt'), `${results.join('\n')}\n\n${results.filter((r) => !r.startsWith('—')).length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

const waitFor = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };

await provision(ADMIN.label, ADMIN.code);
const EMAIL = emailFor(ADMIN.label);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const newContext = () => browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
const emailField = (page) => page.locator('#login-email');
const nav = (page) => page.locator('nav button', { hasText: 'Απόθεμα' });
const inApp = (page) => nav(page).waitFor({ timeout: 15000 }).then(() => true, () => false);
const onLogin = (page) => emailField(page).waitFor({ timeout: 15000 }).then(() => true, () => false);

// Τι κρατά η συσκευή: κλειδιά του localStorage, του sessionStorage, και συνεδρίες Auth στο IndexedDB.
const readStorage = (page) =>
  page.evaluate(async () => {
    const authKeysIn = async () => {
      const names = (await indexedDB.databases()).map((d) => d.name);
      if (!names.includes('firebaseLocalStorageDb')) return 0;
      return new Promise((resolve) => {
        const open = indexedDB.open('firebaseLocalStorageDb');
        open.onerror = () => resolve(-1);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('firebaseLocalStorage')) return resolve(0);
          const req = db.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAllKeys();
          req.onsuccess = () => resolve(req.result.filter((key) => String(key).includes('authUser')).length);
          req.onerror = () => resolve(-1);
        };
      });
    };
    return {
      rememberMe: localStorage.getItem('rememberMe'),
      lastEmail: localStorage.getItem('stocktracer_last_name'),
      localAuth: Object.keys(localStorage).filter((key) => key.startsWith('firebase:authUser')).length,
      sessionAuth: Object.keys(sessionStorage).filter((key) => key.startsWith('firebase:authUser')).length,
      idbAuth: await authKeysIn(),
      firestoreDbs: (await indexedDB.databases()).filter((d) => String(d.name).startsWith('firestore/')).length,
    };
  });

// Η αποσύνδεση με OFF ξαναφορτώνει τη σελίδα: μια ανάγνωση που πέφτει πάνω στην επαναφόρτωση ξαναδοκιμάζεται.
const storage = async (page) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return await readStorage(page);
    } catch (e) {
      if (attempt >= 8) throw e;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
};

const login = async (page, { remember }) => {
  await emailField(page).fill(EMAIL);
  await page.locator('#login-password').fill(passwordFor(ADMIN.code));
  const box = page.locator('#login-remember');
  if ((await box.isChecked()) !== remember) await box.setChecked(remember);
  await page.getByRole('button', { name: 'Σύνδεση', exact: true }).click();
};
const logout = async (page) => {
  await page.locator('header button', { hasText: ADMIN.label }).first().click();
  await page.locator('header .animate-fade button', { hasText: 'Αποσύνδεση' }).click();
};

// ── Χωρίς «Να παραμείνω συνδεδεμένος» ──
section('Checkbox OFF (κοινόχρηστη συσκευή)');
const ctxOff = await newContext();
const off = await ctxOff.newPage();
await off.goto(APP);
check('Η οθόνη σύνδεσης ανοίγει', await onLogin(off));
const box = off.locator('#login-remember');
check('Το checkbox υπάρχει, είναι ΟΝ από προεπιλογή και έχει βοηθητικό κείμενο', (await box.count()) === 1 && (await box.isChecked()) && (await off.getByText('Απενεργοποιήστε το σε κοινόχρηστη συσκευή').count()) === 1);
check('Το checkbox έχει περιοχή πατήματος ύψους ≥ 44px', (await off.locator('label:has(#login-remember)').boundingBox())?.height >= 44);
await login(off, { remember: false });
check('Η σύνδεση πετυχαίνει', await inApp(off));
let s = await storage(off);
check('rememberMe = false, και το email δεν αποθηκεύτηκε', s.rememberMe === 'false' && s.lastEmail === null, JSON.stringify(s));
check('Η συνεδρία είναι μόνο στο sessionStorage (όχι localStorage, όχι IndexedDB)', s.sessionAuth === 1 && s.localAuth === 0 && s.idbAuth === 0, JSON.stringify(s));
check('Η cache της Firestore υπάρχει όσο είναι μέσα (setup του ελέγχου)', await waitFor(async () => (await storage(off)).firestoreDbs > 0, 8000));
await off.reload();
check('Reload στο ίδιο tab: μένει συνδεδεμένος', await inApp(off));

const offTab2 = await ctxOff.newPage();
await offTab2.goto(APP);
check('Νέο tab (χωρίς sessionStorage): οθόνη σύνδεσης', await onLogin(offTab2) && (await nav(offTab2).count()) === 0);
check('…χωρίς προσυμπληρωμένο email, και το checkbox θυμάται το OFF', (await emailField(offTab2).inputValue()) === '' && !(await offTab2.locator('#login-remember').isChecked()));
await offTab2.close();

await logout(off);
check('Αποσύνδεση: γυρίζει στη σύνδεση', await onLogin(off));
check('…και η cache της Firestore (IndexedDB) σβήστηκε', await waitFor(async () => (await storage(off)).firestoreDbs === 0, 15000), JSON.stringify(await storage(off)));
s = await storage(off);
check('…το email δεν μένει', s.lastEmail === null && s.sessionAuth === 0, JSON.stringify(s));
await off.locator('#login-email').waitFor();
await login(off, { remember: false });
check('Νέα σύνδεση μετά το σβήσιμο της cache δουλεύει κανονικά', await inApp(off));
await ctxOff.close();

// ── Με «Να παραμείνω συνδεδεμένος» ──
section('Checkbox ON');
const ctxOn = await newContext();
const on = await ctxOn.newPage();
await on.goto(APP);
check('Η οθόνη σύνδεσης ανοίγει', await onLogin(on));
await login(on, { remember: true });
check('Η σύνδεση πετυχαίνει', await inApp(on));
s = await storage(on);
check('rememberMe = true και το email θυμάται', s.rememberMe === 'true' && s.lastEmail === EMAIL, JSON.stringify(s));
check('Η συνεδρία είναι στο IndexedDB (όπως οι παλιές), όχι στο sessionStorage', s.idbAuth === 1 && s.sessionAuth === 0 && s.localAuth === 0, JSON.stringify(s));
const onTab2 = await ctxOn.newPage();
await onTab2.goto(APP);
check('Νέο tab: μένει συνδεδεμένος', await inApp(onTab2));
await onTab2.close();
await on.waitForTimeout(800);
await logout(on);
check('Αποσύνδεση: οθόνη σύνδεσης με προσυμπληρωμένο email και checkbox ON', (await onLogin(on)) && (await emailField(on).inputValue()) === EMAIL && (await on.locator('#login-remember').isChecked()));
await on.waitForTimeout(1500);
s = await storage(on);
check('Η cache της Firestore ΔΕΝ σβήνεται (και δεν γίνεται επαναφόρτωση)', s.firestoreDbs > 0 && s.lastEmail === EMAIL, JSON.stringify(s));

await browser.close();
await save();
process.exit(failures === 0 ? 0 : 1);
