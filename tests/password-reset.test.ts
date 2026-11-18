import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createEmailSender } from '../functions/src/email.ts';
import { buildResetEmail, buildResetUrl, processPasswordReset, recordAttempt, RESET_LIMITS } from '../functions/src/password-reset-logic.ts';
import type { PasswordResetDeps } from '../functions/src/password-reset-logic.ts';

const LINK = 'https://monteil-depot.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=AbC_123-xyz&apiKey=KEY&lang=en&continueUrl=https%3A%2F%2Fevil.example';
const BASE = 'https://monteildepot.com';

describe('buildResetUrl', () => {
  it('κρατά μόνο το oobCode και χρησιμοποιεί τη βάση της εφαρμογής', () => {
    const url = new URL(buildResetUrl(LINK, BASE) ?? '');
    assert.equal(url.origin, BASE);
    assert.equal(url.pathname, '/auth/action');
    assert.deepEqual([...url.searchParams.keys()].sort(), ['mode', 'oobCode']);
    assert.equal(url.searchParams.get('mode'), 'resetPassword');
    assert.equal(url.searchParams.get('oobCode'), 'AbC_123-xyz');
    assert.ok(!url.href.includes('KEY') && !url.href.includes('evil'));
  });
  it('η βάση κρατά μόνο το origin (αγνοεί path, query, τελικό /)', () => {
    assert.equal(new URL(buildResetUrl(LINK, ' https://monteildepot.com/app/?x=1 ') ?? '').origin, BASE);
  });
  it('null χωρίς oobCode, χωρίς βάση ή με άκυρη βάση', () => {
    assert.equal(buildResetUrl('https://x.example/a?mode=resetPassword', BASE), null);
    assert.equal(buildResetUrl('όχι url', BASE), null);
    assert.equal(buildResetUrl(LINK, ''), null);
    assert.equal(buildResetUrl(LINK, 'javascript:alert(1)'), null);
  });
});

describe('buildResetEmail', () => {
  it('θέμα, κουμπί, λήξη 1 ώρας και σημείωση', () => {
    const url = 'https://monteildepot.com/auth/action?mode=resetPassword&oobCode=A&B';
    const { subject, text, html } = buildResetEmail(url);
    assert.equal(subject, 'Επαναφορά κωδικού – Monteil Depot');
    assert.ok(text.includes(url) && text.includes('1 ώρα') && text.includes('αγνοήσεις'));
    assert.ok(html.includes('Ορισμός νέου κωδικού') && html.includes('1 ώρα') && html.includes('αγνοήσεις'));
    assert.ok(html.includes('oobCode=A&amp;B'), 'το & escaped στο href');
  });
});

describe('processPasswordReset', () => {
  const harness = (over: Partial<PasswordResetDeps> = {}) => {
    const sent: Array<{ to: string; subject: string; text: string }> = [];
    const warns: string[] = [];
    const recorded: string[] = [];
    const deps: PasswordResetDeps = {
      checkRateLimit: async () => true,
      generateLink: async () => LINK,
      appUrl: BASE,
      sendEmail: async (to, subject, text) => (sent.push({ to, subject, text }), { status: 'sent' }),
      record: async (_email, outcome) => void recorded.push(outcome.status),
      warn: (m) => warns.push(m),
      ...over,
    };
    return { deps, sent, warns, recorded };
  };

  it('στέλνει email με το σωστό link και το καταγράφει', async () => {
    const { deps, sent, recorded } = harness();
    const res = await processPasswordReset(deps, { email: '  Maria@Example.COM ' });
    assert.deepEqual(res, { ok: true, sent: true });
    assert.equal(sent[0].to, 'maria@example.com');
    assert.ok(sent[0].text.includes(`${BASE}/auth/action?mode=resetPassword&oobCode=AbC_123-xyz`));
    assert.deepEqual(recorded, ['sent']);
  });
  for (const code of ['auth/user-not-found', 'auth/email-not-found']) {
    it(`άγνωστος χρήστης (${code}): ok, χωρίς email και χωρίς προειδοποίηση`, async () => {
      const { deps, sent, warns } = harness({ generateLink: async () => Promise.reject(Object.assign(new Error('x'), { code })) });
      assert.deepEqual(await processPasswordReset(deps, { email: 'nobody@example.com' }), { ok: true, sent: false });
      assert.equal(sent.length + warns.length, 0);
    });
  }
  it('σφάλμα με code, message και errorInfo: στο log, χωρίς email, link ή oobCode', async () => {
    const email = 'victim@example.com';
    const err = Object.assign(new Error(`Internal error for ${email}: https://x.test/?oobCode=ABC123def&mode=resetPassword`), {
      code: 'auth/internal-error',
      errorInfo: { code: 'auth/internal-error', message: `{"error":{"message":"INTERNAL_ERROR","email":"${email}","link":"https://y.test/a?oobCode=ZZZ999"}}` },
    });
    const { deps, warns } = harness({ generateLink: async () => Promise.reject(err) });
    assert.deepEqual(await processPasswordReset(deps, { email }), { ok: true, sent: false });
    assert.equal(warns.length, 1);
    const line = warns[0];
    assert.ok(line.includes('auth/internal-error') && line.includes('INTERNAL_ERROR') && line.includes('message=') && line.includes('errorInfo='));
    for (const secret of [email, 'victim@', 'https://', 'oobCode=ABC', 'ABC123def', 'ZZZ999']) assert.ok(!line.includes(secret), `το log περιέχει ${secret}`);
  });
  it('άλλο σφάλμα: ok, μόνο ο κωδικός στο log', async () => {
    const { deps, warns } = harness({ generateLink: async () => Promise.reject(Object.assign(new Error('secret@example.com'), { code: 'auth/internal-error' })) });
    assert.deepEqual(await processPasswordReset(deps, { email: 'a@example.com' }), { ok: true, sent: false });
    assert.equal(warns.length, 1);
    assert.ok(warns[0].includes('auth/internal-error') && !warns[0].includes('secret@'));
  });
  it('όριο: ok, χωρίς link και χωρίς email', async () => {
    let generated = false;
    const { deps, sent } = harness({ checkRateLimit: async () => false, generateLink: async () => ((generated = true), LINK) });
    assert.deepEqual(await processPasswordReset(deps, { email: 'a@example.com' }), { ok: true, sent: false });
    assert.equal(generated || sent.length > 0, false);
  });
  it('χωρίς APP_URL: ok με προειδοποίηση, χωρίς email', async () => {
    const { deps, sent, warns } = harness({ appUrl: '' });
    assert.equal((await processPasswordReset(deps, { email: 'a@example.com' })).sent, false);
    assert.equal(sent.length, 0);
    assert.equal(warns.length, 1);
  });
  it('άκυρο email απορρίπτεται', async () => {
    await assert.rejects(processPasswordReset(harness().deps, { email: 'όχι' }));
    await assert.rejects(processPasswordReset(harness().deps, undefined));
  });
  it('αποτυχία καταγραφής ή αποστολής δεν αλλάζει την απάντηση', async () => {
    const failing = harness({ record: async () => Promise.reject(new Error('db')) });
    assert.equal((await processPasswordReset(failing.deps, { email: 'a@example.com' })).ok, true);
    const noKey = harness({ sendEmail: createEmailSender({ env: {}, emulator: false, fetchFn: async () => ({ ok: true, status: 200 }) }) });
    assert.deepEqual(await processPasswordReset(noKey.deps, { email: 'a@example.com' }), { ok: true, sent: false });
  });
});

describe('recordAttempt', () => {
  it('μετρά μέχρι το όριο και ξανανοίγει μετά το παράθυρο', () => {
    const { maxAttempts, windowMs } = RESET_LIMITS.email;
    let state = recordAttempt(undefined, 1000, RESET_LIMITS.email).state;
    for (let i = 1; i < maxAttempts; i++) state = recordAttempt(state, 1000 + i, RESET_LIMITS.email).state;
    assert.equal(recordAttempt(state, 2000, RESET_LIMITS.email).allowed, false);
    assert.equal(recordAttempt(state, 1000 + windowMs, RESET_LIMITS.email).allowed, true);
  });
});
