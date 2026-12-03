import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ApproveError } from '../functions/src/approve-signup.ts';
import type { ApproveResult, RejectResult, SignupRequest } from '../functions/src/approve-signup.ts';
import { handleDecision } from '../functions/src/signup-decision-logic.ts';
import type { DecisionDeps } from '../functions/src/signup-decision-logic.ts';
import { buildSignupNotice } from '../functions/src/signup-notify-logic.ts';
import { createDecisionToken, verifyDecisionToken } from '../functions/src/signup-token.ts';

const SECRET = 'test-secret-αρκετά-μεγάλο';
const NOW = Date.UTC(2026, 11, 3, 10, 0);
const DAY = 86_400_000;
const REQUEST: SignupRequest = { uid: 'u1', orgName: 'Καθαρισμοί <b>Α.Ε.', name: 'Μαρία', email: 'maria@example.com', status: 'pending', createdAt: NOW };

const harness = (overrides: Partial<DecisionDeps> & { request?: SignupRequest | null } = {}) => {
  const calls: string[] = [];
  const logs: string[] = [];
  const request = 'request' in overrides ? overrides.request : REQUEST;
  const deps: DecisionDeps = {
    secret: SECRET,
    now: () => NOW,
    getRequest: async () => request ?? null,
    approve: async (uid) => {
      calls.push(`approve ${uid}`);
      return { outcome: 'approved', orgId: 'o', orgName: 'Καθαρισμοί', email: { status: 'sent' } } as ApproveResult;
    },
    reject: async (uid, reason) => {
      calls.push(`reject ${uid} «${reason}»`);
      return { outcome: 'rejected', request: REQUEST, reason, email: { status: 'sent' } } as RejectResult;
    },
    logError: (m) => logs.push(m),
    ...overrides,
  };
  return { deps, calls, logs };
};
const token = (action: 'approve' | 'reject', at = NOW, ttl?: number) => createDecisionToken(SECRET, 'u1', action, at, ttl);

describe('token συνδέσμων', () => {
  it('γύρος: uid + ενέργεια', () => {
    assert.deepEqual(verifyDecisionToken(SECRET, token('approve'), NOW), { ok: true, uid: 'u1', action: 'approve' });
    assert.deepEqual(verifyDecisionToken(SECRET, token('reject'), NOW), { ok: true, uid: 'u1', action: 'reject' });
  });
  it('λήγει σε 7 μέρες', () => {
    assert.equal(verifyDecisionToken(SECRET, token('approve'), NOW + 6.9 * DAY).ok, true);
    assert.deepEqual(verifyDecisionToken(SECRET, token('approve'), NOW + 7.1 * DAY), { ok: false, reason: 'expired' });
  });
  it('άλλο secret, αλλαγμένο payload ή ενέργεια, σκουπίδια → απορρίπτονται', () => {
    const t = token('reject');
    assert.equal(verifyDecisionToken('άλλο', t, NOW).ok, false);
    const [v, payload, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ u: 'u1', a: 'approve', e: 9_999_999_999 })).toString('base64url');
    assert.equal(verifyDecisionToken(SECRET, `${v}.${forged}.${sig}`, NOW).ok, false);
    assert.equal(verifyDecisionToken(SECRET, `${v}.${payload}.${sig.slice(0, -2)}`, NOW).ok, false);
    for (const bad of ['', 'x', 'v1.a.b', undefined, 42, 'v2.a.b']) assert.equal(verifyDecisionToken(SECRET, bad, NOW).ok, false);
    assert.equal(verifyDecisionToken('', t, NOW).ok, false);
  });
  it('χωρίς secret δεν φτιάχνεται token', () => assert.throws(() => createDecisionToken('', 'u1', 'approve', NOW)));
});

describe('σελίδα έγκρισης/απόρριψης', () => {
  it('GET: μόνο σελίδα επιβεβαίωσης, ΚΑΜΙΑ ενέργεια, με escape των πεδίων', async () => {
    const { deps, calls } = harness();
    for (const action of ['approve', 'reject'] as const) {
      const res = await handleDecision(deps, { method: 'GET', query: { t: token(action) }, body: undefined });
      assert.equal(res.status, 200);
      assert.ok(res.html.includes('method="post"') && res.html.includes('name="t"'));
      assert.ok(!res.html.includes('<b>Α.Ε.'));
    }
    assert.ok((await handleDecision(deps, { method: 'GET', query: { t: token('approve') }, body: undefined })).html.includes('Εγκρίνεις τον'));
    assert.ok((await handleDecision(deps, { method: 'HEAD', query: { t: token('approve') }, body: undefined })).status === 200);
    assert.deepEqual(calls, []);
  });
  it('POST approve: εγκρίνει μία φορά, ο λόγος αγνοείται', async () => {
    const { deps, calls } = harness();
    const res = await handleDecision(deps, { method: 'POST', query: {}, body: { t: token('approve'), reason: 'x' } });
    assert.equal(res.status, 200);
    assert.ok(res.html.includes('Εγκρίθηκε'));
    assert.deepEqual(calls, ['approve u1']);
  });
  it('POST reject: περνά τον λόγο (καθαρισμένο, έως 300 χαρακτήρες)', async () => {
    const { deps, calls } = harness();
    await handleDecision(deps, { method: 'POST', query: {}, body: { t: token('reject'), reason: 'Ελλιπή\n στοιχεία' } });
    assert.equal(calls[0], 'reject u1 «Ελλιπή στοιχεία»');
    await handleDecision(deps, { method: 'POST', query: {}, body: { t: token('reject'), reason: 'α'.repeat(500) } });
    assert.equal(calls[1].length, 'reject u1 «»'.length + 300);
  });
  it('POST: το token διαβάζεται μόνο από το σώμα, όχι από το query', async () => {
    const { deps, calls } = harness();
    const res = await handleDecision(deps, { method: 'POST', query: { t: token('approve') }, body: {} });
    assert.equal(res.status, 400);
    assert.deepEqual(calls, []);
  });
  it('αίτηση που δεν είναι pending → «ήδη…», καμία ενέργεια (και GET και POST)', async () => {
    for (const [status, word] of [['approved', 'εγκριθεί'], ['rejected', 'απορριφθεί']] as const) {
      const { deps, calls } = harness({ request: { ...REQUEST, status } });
      for (const method of ['GET', 'POST']) {
        const res = await handleDecision(deps, { method, query: { t: token('approve') }, body: { t: token('approve') } });
        assert.equal(res.status, 200);
        assert.ok(res.html.includes(`ήδη ${word}`), res.html);
      }
      assert.deepEqual(calls, []);
    }
  });
  it('άκυρος / ληγμένος σύνδεσμος, άγνωστη αίτηση, χωρίς secret, λάθος μέθοδος', async () => {
    const { deps, calls } = harness();
    assert.equal((await handleDecision(deps, { method: 'POST', query: {}, body: { t: 'σκουπίδια' } })).status, 400);
    assert.equal((await handleDecision(deps, { method: 'POST', query: {}, body: { t: token('approve', NOW - 8 * DAY) } })).status, 410);
    assert.equal((await handleDecision(harness({ request: null }).deps, { method: 'GET', query: { t: token('approve') }, body: undefined })).status, 404);
    assert.equal((await handleDecision({ ...deps, secret: '' }, { method: 'GET', query: { t: token('approve') }, body: undefined })).status, 503);
    const put = await handleDecision(deps, { method: 'PUT', query: { t: token('approve') }, body: {} });
    assert.equal(put.status, 405);
    assert.equal(put.allow, 'GET, HEAD, POST');
    assert.deepEqual(calls, []);
  });
  it('ApproveError → μήνυμα (409)· άλλο σφάλμα → γενικό μήνυμα και log χωρίς δεδομένα', async () => {
    const failing = harness({ approve: async () => { throw new ApproveError('Ο λογαριασμός έχει ήδη claim.', ['✓ βήμα']); } });
    const res = await handleDecision(failing.deps, { method: 'POST', query: {}, body: { t: token('approve') } });
    assert.equal(res.status, 409);
    assert.ok(res.html.includes('έχει ήδη claim') && res.html.includes('βήμα'));
    const broken = harness({ reject: async () => { throw new Error('μυστικό maria@example.com'); } });
    const res2 = await handleDecision(broken.deps, { method: 'POST', query: {}, body: { t: token('reject') } });
    assert.equal(res2.status, 500);
    assert.ok(!res2.html.includes('μυστικό') && !broken.logs.join().includes('maria@example.com'));
  });
});

describe('email με κουμπιά', () => {
  const links = { approve: 'https://x.test/f?t=A', reject: 'https://x.test/f?t=R' };
  it('κουμπιά στο html, σύνδεσμοι και εντολές στο κείμενο', () => {
    const { html, text } = buildSignupNotice('u1', { orgName: 'Α', name: 'Β', email: 'c@d.gr' }, NOW, links);
    assert.ok(html.includes('href="https://x.test/f?t=A"') && html.includes('>Έγκριση<') && html.includes('>Απόρριψη<'));
    assert.ok(text.includes(links.approve) && text.includes(links.reject) && text.includes('signup-requests --prefix functions -- approve u1'));
  });
  it('χωρίς links: όπως πριν (μόνο εντολές)', () => {
    const { html } = buildSignupNotice('u1', { orgName: 'Α' }, NOW, null);
    assert.ok(!html.includes('href='));
  });
});
