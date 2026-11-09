// Σελίδα «Ειδοποιήσεις» σε 360px: εμφάνιση, αποθήκευση ρυθμίσεων, «Αποστολή σύνοψης τώρα».
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.output');
mkdirSync(HERE, { recursive: true });
const FS = 'http://127.0.0.1:8080/v1/projects/demo-stocktracer/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner' };
const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1;
  results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const save = () => writeFile(path.join(HERE, 'settings-ui.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
process.on('unhandledRejection', async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.message || e).split('\n')[0]}`); failures += 1; await save(); process.exit(1); });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const pageErrors = [];
const phone = async () => {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  return page;
};
const login = async (page, name, code) => {
  await page.goto('http://localhost:5173/');
  await page.getByText('Εισάγετε τον κωδικό σας').waitFor();
  await page.locator('#login-name').fill(name);
  for (const d of code) await page.getByRole('button', { name: d, exact: true }).click();
  await page.locator('nav button', { hasText: 'Απόθεμα' }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
};
const layout = async (page, name) => {
  await page.screenshot({ path: path.join(HERE, 'shots', `${name}.png`), fullPage: true });
  const r = await page.evaluate(() => ({
    over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    clipped: [...document.querySelectorAll('.panel button, .panel input, .panel select')]
      .filter((el) => { const a = el.getBoundingClientRect(); const p = el.closest('.panel').getBoundingClientRect(); return a.width && (a.right > p.right + 0.5 || a.left < p.left - 0.5); })
      .map((el) => (el.textContent || el.tagName).trim().slice(0, 20)),
  }));
  check(`${name}: χωρίς οριζόντια κύλιση / κομμένα στοιχεία στα 360px`, r.over <= 0 && r.clipped.length === 0, `${r.over > 0 ? `+${r.over}px ` : ''}${r.clipped.join(', ')}`);
  // Κουμπιά της σελίδας με ύψος < 44px (π.χ. συμπιεσμένα από flex).
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main .panel button')]
      .filter((b) => { const h = b.getBoundingClientRect().height; return h > 0 && h < 43.5; })
      .map((b) => `${(b.textContent || '').trim().slice(0, 25)} ${Math.round(b.getBoundingClientRect().height)}px`)
  );
  check(`${name}: όλα τα κουμπιά ≥ 44px`, small.length === 0, small.join(', '));
};

// Εργάτης: καμία πρόσβαση στις ειδοποιήσεις.
{
  const page = await phone();
  await login(page, 'Μαρία', '1111');
  await page.locator('header button').first().click();
  check('Εργάτης: δεν βλέπει «Ειδοποιήσεις» στο μενού', (await page.getByRole('button', { name: 'Ειδοποιήσεις' }).count()) === 0);
}

// Διαχειριστής.
const page = await phone();
await login(page, 'Διαχειριστής', '9999');
const uid = await page.evaluate(() => {
  // το uid του Firebase Auth (IndexedDB) δεν είναι εύκολα προσβάσιμο — το βρίσκουμε από τον server παρακάτω
  return null;
});
void uid;
await page.locator('header button').first().click();
await page.getByRole('button', { name: 'Ειδοποιήσεις' }).click();
await page.getByText('Ημερήσια σύνοψη').waitFor();
await page.waitForTimeout(800);
check('Η σελίδα ανοίγει από το μενού χρήστη', true);
check('Push χωρίς κλειδί Web Push: καθαρό μήνυμα', (await page.getByText('δεν έχουν ρυθμιστεί ακόμη στην εφαρμογή').count()) === 1);
await layout(page, '31-settings');

// Αλλαγές ρυθμίσεων → αποθηκεύονται στη βάση.
await page.locator('section', { hasText: 'Άμεση ειδοποίηση' }).getByRole('switch', { name: /Email/ }).click();
await page.locator('section', { hasText: 'Ημερήσια σύνοψη' }).getByRole('switch', { name: /Email/ }).click();
check('Ενεργό email χωρίς διεύθυνση → προειδοποίηση', (await page.getByText('δεν έχει οριστεί διεύθυνση').count()) === 1);
await page.locator('select').selectOption('17:30');
await page.getByLabel('Email για ειδοποιήσεις').fill('admin@example.gr');
await page.getByLabel('Email για ειδοποιήσεις').press('Enter');
await page.waitForTimeout(1500);
check('…η προειδοποίηση φεύγει όταν δοθεί email', (await page.getByText('δεν έχει οριστεί διεύθυνση').count()) === 0);

const codes = (await (await fetch(`${FS}/accessCodes`, { headers: OWNER })).json()).documents;
const adminUid = codes.find((d) => d.fields.label.stringValue === 'Διαχειριστής').name.split('/').pop();
const raw = await (await fetch(`${FS}/notificationSettings/${adminUid}`, { headers: OWNER })).text();
const doc = JSON.parse(raw).fields;
const flag = (m, k) => doc[m]?.mapValue.fields[k]?.booleanValue;
check('Αποθηκεύτηκαν: άμεσο email + σύνοψη email + 17:30 + διεύθυνση',
  flag('instantOut', 'email') === true && flag('dailySummary', 'email') === true &&
  doc.dailySummary.mapValue.fields.time.stringValue === '17:30' && doc.email.stringValue === 'admin@example.gr',
  raw.length > 400 ? '' : raw);

// Αποστολή σύνοψης τώρα (υπάρχουν ελλείψεις από προηγούμενες δοκιμές; αν όχι → «δεν στάλθηκε τίποτα»).
await page.getByRole('button', { name: 'Αποστολή σύνοψης τώρα' }).click();
const res = page.locator('section [role="status"]');
await res.waitFor({ timeout: 15000 });
const text = await res.innerText();
check('«Αποστολή σύνοψης τώρα» δείχνει αποτέλεσμα', /Push: |Δεν υπάρχουν ανοιχτές ελλείψεις/.test(text), text);
await page.getByRole('button', { name: 'Δοκιμαστική ειδοποίηση' }).click();
await page.waitForTimeout(3000);
const testText = await res.innerText();
check('«Δοκιμαστική ειδοποίηση» δείχνει ανά κανάλι', /Push: .*Email: /.test(testText), testText);
await layout(page, '32-settings-filled');

await browser.close();
check('Κανένα σφάλμα JavaScript', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
// Επαναφορά: οι ρυθμίσεις του Διαχειριστή πίσω στις προεπιλογές.
await fetch(`${FS}/notificationSettings/${adminUid}`, { method: 'DELETE', headers: OWNER });
await save();
