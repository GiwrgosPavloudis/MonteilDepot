import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createEmailSender } from '../functions/src/email.ts';
import { buildSignupNotice, notifyNewSignup } from '../functions/src/signup-notify-logic.ts';
import type { NotifyDeps } from '../functions/src/signup-notify-logic.ts';

const DATA = { orgName: 'Καθαρισμοί Α.Ε.', name: 'Μαρία Ν.', email: 'maria@example.com', status: 'pending' };
const AT = Date.UTC(2026, 10, 16, 8, 30); // 10:30 ώρα Ελλάδας

const harness = (overrides: { env?: Record<string, string>; emulator?: boolean; owner?: string; fetchFn?: (url: string, init: { body: string; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number }> } = {}) => {
  const calls: Array<{ url: string; body: Record<string, unknown>; auth: string }> = [];
  const logs: string[] = [];
  const sendEmail = createEmailSender({
    env: overrides.env ?? { RESEND_API_KEY: 'SECRET-KEY' },
    emulator: overrides.emulator ?? false,
    fetchFn:
      overrides.fetchFn ??
      (async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
        return { ok: true, status: 200 };
      }),
  });
  const deps: NotifyDeps = { sendEmail, owner: overrides.owner ?? 'owner@example.com', warn: (m) => logs.push(`W ${m}`), info: (m) => logs.push(`I ${m}`) };
  return { deps, calls, logs };
};

describe('ειδοποίηση νέας αίτησης εγγραφής', () => {
  it('θέμα, κείμενο και εντολές έγκρισης/απόρριψης', () => {
    const { subject, text } = buildSignupNotice('uid123', DATA, AT);
    assert.equal(subject, 'Νέα αίτηση εγγραφής: Καθαρισμοί Α.Ε.');
    for (const part of ['Καθαρισμοί Α.Ε.', 'Μαρία Ν.', 'maria@example.com', '16/11/2026, 10:30', 'npm run signup-requests --prefix functions -- approve uid123', 'npm run signup-requests --prefix functions -- reject uid123 --reason "…"']) {
      assert.ok(text.includes(part), part);
    }
  });

  it('το κείμενο έχει αλλαγές γραμμής ανά πεδίο και κενή γραμμή πριν τις εντολές', () => {
    const { text, html } = buildSignupNotice('uid123', DATA, AT);
    const lines = text.split('\n');
    assert.ok(lines.includes('Εταιρεία: Καθαρισμοί Α.Ε.'));
    assert.ok(lines.includes('Όνομα: Μαρία Ν.'));
    assert.ok(lines.includes('Email: maria@example.com'));
    assert.ok(lines.some((l) => l.startsWith('Ώρα: ')));
    assert.ok(text.includes('\n\nΈγκριση:\nnpm run'));
    assert.ok(text.includes('\n\nΑπόρριψη:\nnpm run'));
    assert.ok(html.includes('Εταιρεία: Καθαρισμοί Α.Ε.<br>Όνομα: Μαρία Ν.<br>Email:'));
    assert.ok(html.includes('<p>Έγκριση:'));
  });

  it('το html escapάρει τα πεδία του αιτούντος', () => {
    assert.ok(!buildSignupNotice('u', { ...DATA, orgName: '<b>x</b>' }, AT).html.includes('<b>'));
  });

  it('το θέμα μένει σε μία γραμμή', () => {
    assert.equal(buildSignupNotice('u', { ...DATA, orgName: 'A\r\nBcc: x' }, AT).subject, 'Νέα αίτηση εγγραφής: A Bcc: x');
  });

  it('στέλνει στον ιδιοκτήτη μέσω Resend με το κλειδί, χωρίς να το γράφει σε log', async () => {
    const { deps, calls, logs } = harness();
    assert.equal((await notifyNewSignup(deps, 'uid123', DATA, AT)).status, 'sent');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.equal(calls[0].auth, 'Bearer SECRET-KEY');
    assert.deepEqual(calls[0].body.to, ['owner@example.com']);
    assert.equal(calls[0].body.from, 'Monteil Depot <onboarding@resend.dev>');
    assert.equal(calls[0].body.subject, 'Νέα αίτηση εγγραφής: Καθαρισμοί Α.Ε.');
    assert.ok(!logs.join('\n').includes('SECRET-KEY'));
  });

  it('χρησιμοποιεί το EMAIL_FROM όταν υπάρχει', async () => {
    const { deps, calls } = harness({ env: { RESEND_API_KEY: 'k', EMAIL_FROM: 'Monteil <noreply@monteil.gr>' } });
    await notifyNewSignup(deps, 'u', DATA, AT);
    assert.equal(calls[0].body.from, 'Monteil <noreply@monteil.gr>');
  });

  it('κενό EMAIL_FROM → fallback', async () => {
    const { deps, calls } = harness({ env: { RESEND_API_KEY: 'k', EMAIL_FROM: '  ' } });
    await notifyNewSignup(deps, 'u', DATA, AT);
    assert.equal(calls[0].body.from, 'Monteil Depot <onboarding@resend.dev>');
  });

  it('σε αποτυχία το log έχει το domain του αποστολέα, όχι παραλήπτη', async () => {
    const { deps, logs } = harness({
      env: { RESEND_API_KEY: 'k' },
      fetchFn: async () => ({ ok: false, status: 403 }),
    });
    assert.equal((await notifyNewSignup(deps, 'u', DATA, AT)).status, 'error');
    const log = logs.join('\n');
    assert.ok(log.includes('from domain: resend.dev'));
    assert.ok(!log.includes('owner@example.com'));
  });

  it('χωρίς RESEND_API_KEY: προειδοποίηση, καμία αποστολή, κανένα σφάλμα', async () => {
    const { deps, calls, logs } = harness({ env: {} });
    assert.equal((await notifyNewSignup(deps, 'u', DATA, AT)).status, 'skipped-no-key');
    assert.equal(calls.length, 0);
    assert.ok(logs.some((l) => l.startsWith('W ') && l.includes('RESEND_API_KEY')));
  });

  it('χωρίς OWNER_NOTIFY_EMAIL: προειδοποίηση, καμία αποστολή', async () => {
    for (const owner of ['', '   ', 'oxi']) {
      const { deps, calls, logs } = harness({ owner });
      assert.equal((await notifyNewSignup(deps, 'u', DATA, AT)).status, 'skipped-no-address');
      assert.equal(calls.length, 0);
      assert.ok(logs.some((l) => l.startsWith('W ') && l.includes('OWNER_NOTIFY_EMAIL')));
    }
  });

  it('στον emulator: μόνο log, ούτε fetch', async () => {
    const { deps, calls, logs } = harness({ emulator: true });
    assert.equal((await notifyNewSignup(deps, 'u', DATA, AT)).status, 'skipped-emulator');
    assert.equal(calls.length, 0);
    assert.ok(logs.some((l) => l.startsWith('I ') && l.includes('Νέα αίτηση εγγραφής: Καθαρισμοί Α.Ε.')));
  });

  it('αποτυχία του Resend (HTTP ή δίκτυο): προειδοποίηση, δεν πετά σφάλμα, δεν διαρρέει το κλειδί', async () => {
    for (const fetchFn of [async () => ({ ok: false, status: 403 }), async () => Promise.reject(new TypeError('fetch failed SECRET-KEY'))]) {
      const { deps, logs } = harness({ fetchFn });
      assert.equal((await notifyNewSignup(deps, 'u', DATA, AT)).status, 'error');
      assert.ok(logs.some((l) => l.startsWith('W ')));
      assert.ok(!logs.join('\n').includes('SECRET-KEY'));
    }
  });

  it('ο αποστολέας που πετά σφάλμα δεν ρίχνει την ειδοποίηση', async () => {
    const { deps } = harness();
    const boom = { ...deps, sendEmail: async () => Promise.reject(new Error('x')) };
    assert.equal((await notifyNewSignup(boom, 'u', DATA, AT)).status, 'error');
  });
});
