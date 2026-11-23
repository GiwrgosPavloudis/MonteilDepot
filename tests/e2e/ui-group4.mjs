// Ομάδα 4 (μόνο εμφάνιση): σύνδεση, αίτηση, αναμονή, επαναφορά κωδικού, modal και toast σε 390 και 1440px.
// Έλεγχοι: καμία οριζόντια κύλιση, μεγέθη (logo 44, inputs 48, primary 52, panel ≤ 360), Esc και focus στο modal, το toast δεν
// καλύπτει σταθερή κάτω μπάρα. Screenshots στο .output/ui/.
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { FS, ROOT } from './paths.mjs';
import { ADMIN, emailFor, fillLogin, provision } from './helpers/auth.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '.output');
const UI = path.join(OUT, 'ui');
mkdirSync(UI, { recursive: true });
const APP = 'http://localhost:5273/';
const AUTH = 'http://127.0.0.1:9199';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

const results = [];
let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; results.push(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const save = () => writeFile(path.join(OUT, 'ui-group4.txt'), `${results.join('\n')}\n\n${results.length - failures} επιτυχίες, ${failures} αποτυχίες`, 'utf8');
const die = async (e) => { results.push(`✗ ΔΙΑΚΟΠΗ: ${String(e?.stack || e).split('\n').slice(0, 4).join(' ')}`); failures++; await save(); process.exit(1); };
process.on('uncaughtException', die);
process.on('unhandledRejection', die);

await fetch(ROOT, { method: 'DELETE' });
await fetch(`${AUTH}/emulator/v1/projects/demo-stocktracer/accounts`, { method: 'DELETE' });
await provision(ADMIN.label, ADMIN.code);
const S = (v) => ({ stringValue: v });
const seedItem = () => fetch(`${FS}/items/bleach`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { name: S('Χλωρίνη'), category: S('Υγρά'), kind: S('consumable'), unit: S('τεμ.'), quantity: { integerValue: '4' }, minQuantity: { integerValue: '1' }, location: S('Κεντρική αποθήκη'), status: S('none') } }) });
await seedItem();

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const seen = (page, selector, ms = 15000) => page.locator(selector).first().waitFor({ timeout: ms }).then(() => true, () => false);
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const box = (page, selector) => page.locator(selector).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
const addButton = (page) => page.locator('button[aria-label="Προσθήκη νέου είδους"]:visible, button:visible:has-text("Νέο είδος")').first();
const shot = (page, name) => page.screenshot({ path: path.join(UI, `${name}.png`) });

for (const [label, width, height] of [['390', 390, 844], ['1440', 1440, 900]]) {
  await seedItem(); // κάθε μέγεθος ξεκινά με είδος χωρίς αναφορά (αλλιώς «Έχει ήδη δηλωθεί»)
  const mobile = width < 500;
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const tag = (text) => `${label}px · ${text}`;

  // Σύνδεση
  await page.goto(APP);
  check(tag('Σύνδεση: φορτώνει'), await seen(page, '#login-email'));
  const logo = await page.locator('svg[aria-hidden="true"]').first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
  const panel = await box(page, 'form.panel');
  const input = await box(page, '#login-email');
  const primary = await box(page, 'button[type="submit"]');
  check(tag('Σύνδεση: logo 44, panel ≤ 360, input 48, primary 52'), logo === 44 && panel.w <= 360 && input.h === 48 && primary.h === 52, JSON.stringify({ logo, panel, input, primary }));
  check(tag('Σύνδεση: χωρίς οριζόντια κύλιση'), (await overflow(page)) <= 0);
  check(tag('Σύνδεση: χωρίς .toile πίσω από τη φόρμα'), (await page.locator('.toile').count()) === 0);
  await shot(page, `login-${label}`);

  // Αίτηση
  await page.getByRole('button', { name: /Δημιουργία λογαριασμού/ }).click();
  check(tag('Αίτηση: φορτώνει'), await seen(page, '#signup-org'));
  const toggle = await box(page, 'button[aria-pressed]');
  check(tag('Αίτηση: το «μάτι» 48×48 όσο τα πεδία'), toggle.h === 48 && toggle.w === 48, JSON.stringify(toggle));
  check(tag('Αίτηση: χωρίς οριζόντια κύλιση'), (await overflow(page)) <= 0);
  await page.locator('#signup-password').fill('Abc');
  await shot(page, `signup-${label}`);
  const email = `ui-${label}-${Date.now()}@e2e.test`;
  await page.locator('#signup-org').fill('Εταιρεία UI');
  await page.locator('#signup-name').fill('Νίκος UI');
  await page.locator('#signup-email').fill(email);
  await page.locator('#signup-password').fill('E2e-ui-pass1!');
  await page.locator('#signup-confirm').fill('E2e-ui-pass1!');
  await page.getByRole('button', { name: 'Υποβολή αίτησης' }).click();

  // Αναμονή
  check(tag('Αναμονή: eyebrow, τίτλος και ένα κουμπί'), await seen(page, '[data-signup-status=pending]')
    && (await page.locator('[data-signup-status=pending] .eyebrow').count()) === 1
    && (await page.locator('[data-signup-status=pending] h2.font-title').count()) === 1
    && (await page.locator('[data-signup-status=pending] button').count()) === 1);
  check(tag('Αναμονή: χωρίς οριζόντια κύλιση'), (await overflow(page)) <= 0);
  await shot(page, `pending-${label}`);
  await page.getByRole('button', { name: 'Αποσύνδεση' }).click();
  await seen(page, '#login-email', 20000);

  // Επαναφορά κωδικού
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: emailFor(ADMIN.label) }) });
  const oob = (await (await fetch(`${AUTH}/emulator/v1/projects/demo-stocktracer/oobCodes`)).json()).oobCodes.filter((c) => c.email === emailFor(ADMIN.label)).pop();
  await page.goto(`${APP}auth/action?mode=resetPassword&oobCode=${oob.oobCode}&apiKey=demo-api-key&lang=el`);
  check(tag('Επαναφορά: φόρμα «Νέος κωδικός» με eyebrow'), await seen(page, '#new-password') && (await page.locator('form .eyebrow').count()) === 1);
  check(tag('Επαναφορά: χωρίς οριζόντια κύλιση'), (await overflow(page)) <= 0);
  await shot(page, `reset-${label}`);
  await page.goto(`${APP}auth/action?mode=resetPassword&oobCode=lathos&apiKey=demo-api-key&lang=el`);
  check(tag('Επαναφορά: άκυρος σύνδεσμος'), await seen(page, 'section.panel h2.font-title'));
  await shot(page, `reset-invalid-${label}`);

  // Modal και toast (Διαχειριστής)
  await page.goto(APP);
  await fillLogin(page, ADMIN.label, ADMIN.code);
  check(tag('Απόθεμα: φορτώνει'), await seen(page, 'nav button:has-text("Απόθεμα")'));
  await page.waitForTimeout(800);
  await addButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Νέο είδος' });
  check(tag('Modal: ανοίγει με eyebrow και τίτλο GFS Didot'), await dialog.waitFor({ timeout: 8000 }).then(() => true, () => false) && (await dialog.locator('.eyebrow').count()) === 1 && (await dialog.locator('h2.font-title').count()) === 1);
  check(tag('Modal: focus στο πρώτο πεδίο'), await page.evaluate(() => document.activeElement?.tagName === 'INPUT' && Boolean(document.activeElement.closest('[role=dialog]'))));
  check(tag('Modal: ένα primary'), (await dialog.locator('.btn-primary').count()) === 1);
  check(tag('Modal: χωρίς οριζόντια κύλιση'), (await overflow(page)) <= 0);
  await page.waitForTimeout(500); // μετά το animation
  await shot(page, `modal-${label}`);
  await page.keyboard.press('Escape');
  check(tag('Modal: κλείνει με Esc'), await dialog.waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false));
  await addButton(page).click();
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Κλείσιμο' }).click();
  check(tag('Modal: κλείνει με το κουμπί'), await dialog.waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false));

  await page.getByRole('button', { name: 'Τελείωσε', exact: true }).first().click();
  const toast = page.locator('[role=status]', { hasText: 'Χλωρίνη: Τελείωσε' }).first();
  check(tag('Toast: «Χλωρίνη: Τελείωσε» με ✓ (ok) και «Αναίρεση»'), await toast.waitFor({ timeout: 8000 }).then(() => true, () => false) && (await toast.getByRole('button', { name: 'Αναίρεση' }).count()) === 1 && (await toast.locator('svg.lucide-check').count()) === 1);
  check(tag('Toast: χωρίς οριζόντια κύλιση'), (await overflow(page)) <= 0);
  await page.waitForTimeout(500);
  await shot(page, `toast-${label}`);
  // Σταθερή κάτω μπάρα: το επόμενο toast πρέπει να μένει από πάνω της.
  await page.evaluate(() => { const bar = document.createElement('div'); bar.setAttribute('data-bottom-bar', ''); bar.id = 'fake-bar'; bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:84px;background:#111;z-index:40'; document.body.appendChild(bar); });
  await toast.getByRole('button', { name: 'Αναίρεση' }).click().catch(() => {});
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Τελείωσε', exact: true }).first().click({ force: true });
  const second = page.locator('[role=status]', { hasText: 'Χλωρίνη: Τελείωσε' }).last();
  await second.waitFor({ timeout: 8000 });
  const clear = await page.evaluate(() => {
    const t = [...document.querySelectorAll('[role=status]')].filter((e) => e.textContent.includes('Τελείωσε')).pop().getBoundingClientRect();
    return { toastBottom: Math.round(t.bottom), barTop: Math.round(document.getElementById('fake-bar').getBoundingClientRect().top) };
  });
  check(tag('Toast: δεν καλύπτει τη σταθερή κάτω μπάρα'), clear.toastBottom <= clear.barTop, JSON.stringify(clear));
  await shot(page, `toast-above-bar-${label}`);
  await ctx.close();
}

await browser.close();
await save();
process.exit(failures === 0 ? 0 : 1);
