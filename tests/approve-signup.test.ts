// Έγκριση / απόρριψη / καθαρισμός αιτήσεων εγγραφής: η λογική χωρίς Firebase, με ψεύτικες εξαρτήσεις.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { approveSignup, ApproveError, createEmailSender, formatRequestTable, planCleanup, rejectSignup, runCleanup, selectRequests } from '../functions/src/approve-signup.ts';
import type { ApproveDeps, AuthUserInfo, CleanupDeps, SignupRequest } from '../functions/src/approve-signup.ts';
import { isValidOrgId } from '../functions/src/org-logic.ts';

const NOW = Date.UTC(2026, 10, 16, 10, 0);
const DAY = 24 * 60 * 60_000;
const ORG_ID = 'AbCdEfGhIjKlMnOpQrSt';

const request = (over: Partial<SignupRequest> = {}): SignupRequest => ({
  uid: 'u1',
  orgName: 'Καθαρότητα ΑΕ',
  name: 'Μαρία',
  email: 'maria@example.com',
  status: 'pending',
  createdAt: NOW - 2 * DAY,
  ...over,
});

/** Ψεύτικο περιβάλλον: καταγράφει κάθε βήμα με τη σειρά, και αποτυγχάνει στο βήμα που ζητήθηκε. */
const makeApprove = (opts: { request?: SignupRequest | null; user?: AuthUserInfo | null; failOn?: string; failRollback?: string } = {}) => {
  const calls: string[] = [];
  const store = { claims: { ...(opts.user === undefined ? {} : (opts.user?.claims ?? {})) } as Record<string, unknown>, docs: new Map<string, Record<string, unknown>>() };
  const requestState = opts.request === undefined ? request() : opts.request;
  const step = (name: string) => {
    calls.push(name);
    if (opts.failOn === name) throw new Error(`σφάλμα στο ${name}`);
  };
  const deps: ApproveDeps = {
    getRequest: async () => requestState,
    getUser: async () => (opts.user === undefined ? { uid: 'u1', email: 'maria@example.com', claims: {}, createdAt: NOW - DAY } : opts.user),
    createDoc: async (path, data) => {
      step(path.startsWith('organizations/') && path.includes('/accessCodes/') ? 'createAccessCode' : 'createOrg');
      store.docs.set(path, data);
    },
    deleteDoc: async (path) => {
      calls.push('deleteAccessCode');
      if (opts.failRollback === 'deleteAccessCode') throw new Error('rollback αποτυχία');
      store.docs.delete(path);
    },
    setClaims: async (_uid, claims) => {
      const rollingBack = calls.includes('setClaims');
      calls.push(rollingBack ? 'restoreClaims' : 'setClaims');
      if (opts.failOn === 'setClaims' && !rollingBack) throw new Error('σφάλμα στο setClaims');
      store.claims = claims;
    },
    markApproved: async (_uid, orgId) => {
      step('markApproved');
      calls.push(`approved:${orgId}`);
    },
    deleteOrganization: async () => {
      calls.push('deleteOrganization');
    },
    sendEmail: async (to, subject, text) => {
      calls.push(`email:${to}:${text}`);
      return { status: 'sent', detail: to };
    },
    now: () => NOW,
    newOrgId: () => ORG_ID,
  };
  return { deps, calls, store };
};

describe('approve: επιτυχία', () => {
  it('σειρά: οργανισμός → claims → accessCodes → αίτηση approved ΤΕΛΕΥΤΑΙΑ → email', async () => {
    const { deps, calls, store } = makeApprove();
    const result = await approveSignup(deps, { uid: 'u1' });
    assert.equal(result.outcome, 'approved');
    assert.deepEqual(calls.slice(0, 4), ['createOrg', 'setClaims', 'createAccessCode', 'markApproved']);
    assert.equal(calls.indexOf('markApproved'), calls.findIndex((c) => c.startsWith('approved:')) - 1);
    assert.equal(calls.at(-1), 'email:maria@example.com:Ο οργανισμός Καθαρότητα ΑΕ εγκρίθηκε. Μπορείς να συνδεθείς.');
    assert.ok(calls.indexOf('markApproved') < calls.findIndex((c) => c.startsWith('email:')));
    assert.ok(!calls.includes('deleteOrganization'));
    assert.deepEqual(store.claims, { orgId: ORG_ID });
  });

  it('ίδιο σχήμα με το create-org: organizations/{orgId} και accessCodes/{uid} με role admin', async () => {
    const { deps, store } = makeApprove();
    await approveSignup(deps, { uid: 'u1' });
    assert.deepEqual(store.docs.get(`organizations/${ORG_ID}`), { name: 'Καθαρότητα ΑΕ', active: true, createdAt: NOW });
    assert.deepEqual(store.docs.get(`organizations/${ORG_ID}/accessCodes/u1`), { label: 'Μαρία', email: 'maria@example.com', role: 'admin', createdAt: NOW, orgId: ORG_ID });
  });

  it('κρατά τα claims που υπάρχουν ήδη', async () => {
    const user: AuthUserInfo = { uid: 'u1', claims: { beta: true }, createdAt: NOW - DAY };
    const { deps, store } = makeApprove({ user });
    await approveSignup(deps, { uid: 'u1' });
    assert.deepEqual(store.claims, { beta: true, orgId: ORG_ID });
  });

  it('--org-name αντικαθιστά το όνομα της αίτησης· χωρίς newOrgId παράγεται έγκυρο id', async () => {
    const { deps, store } = makeApprove();
    const result = await approveSignup({ ...deps, newOrgId: undefined }, { uid: 'u1', orgName: '  Άλλο   όνομα ' });
    assert.equal(result.outcome, 'approved');
    if (result.outcome !== 'approved') return;
    assert.equal(result.orgName, 'Άλλο όνομα');
    assert.ok(isValidOrgId(result.orgId) && result.orgId.length === 20);
    assert.equal(store.docs.get(`organizations/${result.orgId}`)?.name, 'Άλλο όνομα');
  });

  it('η αποτυχία του email δεν ακυρώνει την έγκριση', async () => {
    const { deps, calls } = makeApprove();
    const result = await approveSignup({ ...deps, sendEmail: async () => Promise.reject(new Error('δίκτυο')) }, { uid: 'u1' });
    assert.equal(result.outcome, 'approved');
    assert.ok(result.outcome === 'approved' && result.email.status === 'error');
    assert.ok(!calls.includes('deleteOrganization'));
  });

  it('--dry-run: κανένα βήμα, μόνο το σχέδιο', async () => {
    const { deps, calls } = makeApprove();
    const result = await approveSignup(deps, { uid: 'u1', dryRun: true });
    assert.equal(result.outcome, 'dry-run');
    assert.deepEqual(calls, []);
  });
});

describe('approve: ελέγχοι πριν από κάθε αλλαγή', () => {
  const refuses = async (opts: Parameters<typeof makeApprove>[0], pattern: RegExp) => {
    const { deps, calls } = makeApprove(opts);
    await assert.rejects(approveSignup(deps, { uid: 'u1' }), (err: unknown) => err instanceof ApproveError && pattern.test(err.message));
    assert.deepEqual(calls, [], 'δεν πρέπει να άλλαξε τίποτα');
  };

  it('άγνωστη αίτηση', () => refuses({ request: null }, /Δεν υπάρχει αίτηση/));
  it('αίτηση rejected: σαφές μήνυμα, χωρίς αλλαγές', () => refuses({ request: request({ status: 'rejected' }) }, /rejected.*όχι pending/));
  it('αίτηση με άγνωστη κατάσταση', () => refuses({ request: request({ status: 'foo' }) }, /foo.*όχι pending/));
  it('χρήστης Auth που δεν υπάρχει', () => refuses({ user: null }, /δεν υπάρχει πια/));
  it('χρήστης που έχει ήδη claim orgId', () => refuses({ user: { uid: 'u1', claims: { orgId: 'KAPOIOS' }, createdAt: NOW } }, /ήδη claim orgId/));
  it('άκυρο όνομα οργανισμού από την αίτηση', () => refuses({ request: request({ orgName: '   ' }) }, /όνομα του οργανισμού/));

  it('idempotent: δεύτερο approve σε εγκεκριμένη αίτηση → «ήδη εγκριθεί», καμία αλλαγή', async () => {
    const { deps, calls } = makeApprove({ request: request({ status: 'approved', orgId: ORG_ID }) });
    const result = await approveSignup(deps, { uid: 'u1' });
    assert.deepEqual(result, { outcome: 'already-approved', orgId: ORG_ID });
    assert.deepEqual(calls, []);
  });
});

describe('approve: rollback', () => {
  const failing = async (failOn: string, extra: Parameters<typeof makeApprove>[0] = {}) => {
    const env = makeApprove({ failOn, ...extra });
    const error = await approveSignup(env.deps, { uid: 'u1' }).then(
      () => assert.fail('έπρεπε να αποτύχει'),
      (err: unknown) => err as ApproveError
    );
    assert.ok(error instanceof ApproveError);
    return { ...env, error };
  };

  it('αποτυχία στα claims: επαναφορά claims (μπορεί να εφαρμόστηκαν μερικώς) και σβήνεται ο οργανισμός', async () => {
    const { calls, error, store } = await failing('setClaims');
    assert.deepEqual(calls, ['createOrg', 'setClaims', 'restoreClaims', 'deleteOrganization']);
    assert.match(error.message, /claims/);
    assert.ok(error.details.some((line) => /έμεινε pending/.test(line)));
    assert.ok(!calls.includes('markApproved'));
    assert.equal(store.claims.orgId, undefined);
  });

  it('αποτυχία στο accessCodes: επαναφέρονται τα claims και σβήνονται όλα, με τον οργανισμό ΤΕΛΕΥΤΑΙΟ', async () => {
    const { calls, store } = await failing('createAccessCode', { user: { uid: 'u1', claims: { beta: true }, createdAt: NOW - DAY } });
    assert.deepEqual(calls, ['createOrg', 'setClaims', 'createAccessCode', 'deleteAccessCode', 'restoreClaims', 'deleteOrganization']);
    // Τα claims του χρήστη επανήλθαν ακριβώς όπως ήταν, χωρίς orgId.
    assert.deepEqual(store.claims, { beta: true });
    assert.ok(!calls.includes('markApproved'));
  });

  it('αποτυχία στην ενημέρωση της αίτησης: αναιρούνται όλα, χωρίς email', async () => {
    const { calls, store } = await failing('markApproved');
    assert.deepEqual(calls, ['createOrg', 'setClaims', 'createAccessCode', 'markApproved', 'deleteAccessCode', 'restoreClaims', 'deleteOrganization']);
    assert.ok(!calls.some((c) => c.startsWith('email:')));
    assert.equal(store.claims.orgId, undefined);
  });

  it('αποτυχία στον οργανισμό: δεν υπάρχει τίποτα να αναιρεθεί εκτός από το deleteOrganization', async () => {
    const { calls } = await failing('createOrg');
    assert.deepEqual(calls, ['createOrg', 'deleteOrganization']);
  });

  it('αποτυχία του ίδιου του rollback: συνεχίζει με τα υπόλοιπα και το λέει', async () => {
    const env = makeApprove({ failOn: 'markApproved', failRollback: 'deleteAccessCode' });
    const error = await approveSignup(env.deps, { uid: 'u1' }).then(() => assert.fail('έπρεπε να αποτύχει'), (err: unknown) => err as ApproveError);
    assert.ok(env.calls.includes('restoreClaims') && env.calls.includes('deleteOrganization'));
    assert.ok(error.details.some((line) => line.startsWith('✗ ΧΕΙΡΟΚΙΝΗΤΑ')));
  });
});

describe('reject', () => {
  const makeReject = (req: SignupRequest | null = request()) => {
    const calls: string[] = [];
    return {
      calls,
      deps: {
        getRequest: async () => req,
        markRejected: async (uid: string, reason: string) => void calls.push(`rejected:${uid}:${reason}`),
        sendEmail: async (to: string, _subject: string, text: string) => {
          calls.push(`email:${to}:${text}`);
          return { status: 'sent' as const, detail: to };
        },
      },
    };
  };

  it('pending → rejected με λόγο, και email', async () => {
    const { deps, calls } = makeReject();
    const result = await rejectSignup(deps, { uid: 'u1', reason: '  Ελλιπή   στοιχεία ' });
    assert.equal(result.outcome, 'rejected');
    assert.equal(calls[0], 'rejected:u1:Ελλιπή στοιχεία');
    assert.match(calls[1], /^email:maria@example.com:Η αίτηση για τον οργανισμό Καθαρότητα ΑΕ δεν εγκρίθηκε\. Λόγος: Ελλιπή στοιχεία$/);
  });

  it('χωρίς λόγο: κενός λόγος, χωρίς «Λόγος:» στο email', async () => {
    const { deps, calls } = makeReject();
    await rejectSignup(deps, { uid: 'u1' });
    assert.equal(calls[0], 'rejected:u1:');
    assert.ok(!calls[1].includes('Λόγος'));
  });

  it('δεν αγγίζει εγκεκριμένη, άγνωστη ή υπερβολικά μακρά περίπτωση', async () => {
    for (const [req, reason, pattern] of [
      [request({ status: 'approved' }), 'x', /approved.*όχι pending/],
      [null, 'x', /Δεν υπάρχει αίτηση/],
      [request(), 'x'.repeat(301), /300 χαρακτήρες/],
    ] as const) {
      const { deps, calls } = makeReject(req);
      await assert.rejects(rejectSignup(deps, { uid: 'u1', reason }), (err: unknown) => err instanceof ApproveError && pattern.test(err.message));
      assert.deepEqual(calls, []);
    }
  });

  it('idempotent και --dry-run δεν γράφουν τίποτα', async () => {
    const again = makeReject(request({ status: 'rejected' }));
    assert.deepEqual(await rejectSignup(again.deps, { uid: 'u1' }), { outcome: 'already-rejected' });
    const dry = makeReject();
    assert.equal((await rejectSignup(dry.deps, { uid: 'u1', dryRun: true })).outcome, 'dry-run');
    assert.deepEqual([...again.calls, ...dry.calls], []);
  });
});

describe('email', () => {
  const ok = async () => ({ ok: true, status: 200 });
  it('στον emulator δεν στέλνει ποτέ, ακόμη κι αν υπάρχει κλειδί', async () => {
    let called = false;
    const send = createEmailSender({ env: { RESEND_API_KEY: 'k' }, fetchFn: async () => ((called = true), { ok: true, status: 200 }), emulator: true });
    assert.equal((await send('a@b.gr', 's', 't')).status, 'skipped-emulator');
    assert.equal(called, false);
  });
  it('χωρίς κλειδί: προειδοποίηση· με κλειδί: στέλνει στο Resend, χωρίς το κλειδί στο αποτέλεσμα', async () => {
    assert.equal((await createEmailSender({ env: {}, fetchFn: ok, emulator: false })('a@b.gr', 's', 't')).status, 'skipped-no-key');
    const seen: string[] = [];
    const send = createEmailSender({ env: { RESEND_API_KEY: 'SECRET-KEY' }, fetchFn: async (url, init) => (seen.push(url, init.body), { ok: true, status: 200 }), emulator: false });
    const outcome = await send('a@b.gr', 'θέμα', 'κείμενο');
    assert.equal(outcome.status, 'sent');
    assert.equal(seen[0], 'https://api.resend.com/emails');
    assert.ok(!JSON.stringify(outcome).includes('SECRET-KEY'));
  });
  it('σφάλμα δικτύου ή HTTP → status error, χωρίς το κλειδί', async () => {
    const boom = createEmailSender({ env: { RESEND_API_KEY: 'SECRET-KEY' }, fetchFn: async () => Promise.reject(new TypeError('fetch failed SECRET-KEY')), emulator: false });
    const outcome = await boom('a@b.gr', 's', 't');
    assert.equal(outcome.status, 'error');
    assert.ok(!JSON.stringify(outcome).includes('SECRET-KEY'));
    const failing = (res: { ok: boolean; status: number; json?: () => Promise<unknown> }) =>
      createEmailSender({ env: { RESEND_API_KEY: 'k' }, fetchFn: async () => res, emulator: false })('a@b.gr', 's', 't');
    assert.equal((await failing({ ok: false, status: 403 })).detail, 'HTTP 403, from domain: resend.dev');
    // Μόνο το name του σφάλματος του Resend: ούτε message ούτε άλλο πεδίο.
    const body = { statusCode: 403, name: 'validation_error', message: 'You can only send testing emails to your own email address' };
    assert.equal((await failing({ ok: false, status: 403, json: async () => body })).detail, 'HTTP 403 validation_error, from domain: resend.dev');
    assert.equal((await failing({ ok: false, status: 500, json: async () => ({ message: 'x' }) })).detail, 'HTTP 500, from domain: resend.dev');
    assert.equal((await failing({ ok: false, status: 500, json: async () => Promise.reject(new SyntaxError('bad')) })).detail, 'HTTP 500, from domain: resend.dev');
    assert.equal((await failing({ ok: false, status: 400, json: async () => ({ name: 'a b\nSECRET' }) })).detail, 'HTTP 400, from domain: resend.dev');
    assert.equal((await createEmailSender({ env: { RESEND_API_KEY: 'k' }, fetchFn: ok, emulator: false })('oxi', 's', 't')).status, 'skipped-no-address');
  });
});

describe('list', () => {
  it('φίλτρο κατάστασης και ταξινόμηση από την παλαιότερη', () => {
    const rows = [request({ uid: 'b', createdAt: NOW - DAY }), request({ uid: 'a', createdAt: NOW - 5 * DAY }), request({ uid: 'c', status: 'rejected' })];
    assert.deepEqual(selectRequests(rows, 'pending').map((r) => r.uid), ['a', 'b']);
    assert.deepEqual(selectRequests(rows, 'rejected').map((r) => r.uid), ['c']);
    assert.equal(selectRequests(rows, 'all').length, 3);
  });
  it('πίνακας: uid, εταιρεία, email, κατάσταση, ώρα Ελλάδας και ηλικία σε μέρες', () => {
    const text = formatRequestTable([request({ createdAt: Date.UTC(2026, 10, 14, 8, 30) })], NOW);
    assert.match(text.split('\n')[0], /^uid\s+εταιρεία\s+όνομα\s+email\s+κατάσταση\s+δημιουργήθηκε\s+ηλικία/);
    assert.match(text, /u1\s+Καθαρότητα ΑΕ\s+Μαρία\s+maria@example\.com\s+pending\s+14\/11\/2026.*10:30\s+2$/m);
  });
});

describe('cleanup', () => {
  const user = (uid: string, over: Partial<AuthUserInfo> = {}): AuthUserInfo => ({ uid, claims: {}, createdAt: NOW - 3 * DAY, ...over });

  it('σβήνει απορριφθείσες > days (με τον χρήστη τους), προβάλλει τις pending χωρίς να τις σβήνει', () => {
    const plan = planCleanup(
      {
        requests: [
          request({ uid: 'old-rej', status: 'rejected', createdAt: NOW - 90 * DAY, decidedAt: NOW - 40 * DAY }),
          request({ uid: 'new-rej', status: 'rejected', createdAt: NOW - 90 * DAY, decidedAt: NOW - 2 * DAY }),
          request({ uid: 'old-pend', createdAt: NOW - 45 * DAY }),
          request({ uid: 'new-pend', createdAt: NOW - 5 * DAY }),
        ],
        users: [user('old-rej'), user('new-rej'), user('old-pend'), user('new-pend')],
        members: new Set(),
        attempts: [],
      },
      NOW,
      30
    );
    assert.deepEqual(plan.rejected.map((r) => r.uid), ['old-rej']);
    assert.deepEqual(plan.stalePending.map((r) => r.uid), ['old-pend']);
    assert.deepEqual(plan.orphans, []);
  });

  it('ορφανοί: χωρίς orgId και χωρίς αίτηση, > 1 ώρα — ποτέ μέλος ή χρήστης με claim orgId', () => {
    const plan = planCleanup(
      {
        requests: [request({ uid: 'has-request' })],
        users: [
          user('orphan'),
          user('young', { createdAt: NOW - 10 * 60_000 }),
          user('unknown-age', { createdAt: null }),
          user('has-request'),
          user('claim-member', { claims: { orgId: 'ORG1' } }),
          user('accesscode-member'),
        ],
        members: new Set(['accesscode-member']),
        attempts: [],
      },
      NOW,
      30
    );
    assert.deepEqual(plan.orphans.map((u) => u.uid), ['orphan']);
  });

  it('απορριφθείσα αίτηση χρήστη που ανήκει σε οργανισμό: δεν αγγίζεται (ούτε η αίτηση ούτε ο χρήστης)', () => {
    const plan = planCleanup(
      {
        requests: [request({ uid: 'm1', status: 'rejected', decidedAt: NOW - 90 * DAY }), request({ uid: 'm2', status: 'rejected', decidedAt: NOW - 90 * DAY })],
        users: [user('m1', { claims: { orgId: 'ORG1' } }), user('m2')],
        members: new Set(['m2']),
        attempts: [],
      },
      NOW,
      30
    );
    assert.deepEqual(plan.rejected, []);
    assert.deepEqual(plan.protectedRequests.map((r) => r.uid), ['m1', 'm2']);
  });

  it('signupAttempts > 24 ώρες', () => {
    const plan = planCleanup(
      { requests: [], users: [], members: new Set(), attempts: [{ id: 'old', lastAt: NOW - 25 * 60 * 60_000 }, { id: 'new', lastAt: NOW - 60_000 }, { id: 'nodate', lastAt: null }] },
      NOW,
      30
    );
    assert.deepEqual(plan.attempts, ['old']);
  });

  const makeCleanup = () => {
    const deleted: string[] = [];
    const deps: CleanupDeps = {
      listRequests: async () => [request({ uid: 'rej', status: 'rejected', decidedAt: NOW - 90 * DAY }), request({ uid: 'pend', createdAt: NOW - 90 * DAY }), request({ uid: 'member-rej', status: 'rejected', decidedAt: NOW - 90 * DAY })],
      listUsers: async () => [user('rej'), user('pend'), user('orphan'), user('member-rej', { claims: { orgId: 'ORG1' } }), user('admin', { claims: { orgId: 'ORG1' } })],
      listMemberUids: async () => new Set(['admin', 'member-rej']),
      listAttempts: async () => [{ id: 'att', lastAt: NOW - 3 * DAY }],
      deleteRequest: async (uid) => void deleted.push(`request:${uid}`),
      deleteUser: async (uid) => void deleted.push(`user:${uid}`),
      deleteAttempt: async (id) => void deleted.push(`attempt:${id}`),
    };
    return { deps, deleted };
  };

  it('εκτέλεση: σβήνει μόνο όσα πρέπει και ποτέ χρήστη οργανισμού ή pending', async () => {
    const { deps, deleted } = makeCleanup();
    const result = await runCleanup(deps, { days: 30, now: NOW, dryRun: false });
    assert.deepEqual(deleted.sort(), ['attempt:att', 'request:rej', 'user:orphan', 'user:rej']);
    assert.deepEqual(result.deleted, { requests: 1, users: 2, attempts: 1 });
    for (const protectedUid of ['pend', 'member-rej', 'admin']) assert.ok(!deleted.some((d) => d.endsWith(`:${protectedUid}`)), protectedUid);
  });

  it('--dry-run: το ίδιο σχέδιο, καμία διαγραφή', async () => {
    const { deps, deleted } = makeCleanup();
    const result = await runCleanup(deps, { days: 30, now: NOW, dryRun: true });
    assert.deepEqual(deleted, []);
    assert.equal(result.plan.rejected.length, 1);
  });

  it('αποτυχία μίας διαγραφής δεν σταματά τις υπόλοιπες και αναφέρεται', async () => {
    const { deps, deleted } = makeCleanup();
    const result = await runCleanup({ ...deps, deleteUser: async (uid) => (uid === 'rej' ? Promise.reject(new Error('boom')) : void deleted.push(`user:${uid}`)) }, { days: 30, now: NOW, dryRun: false });
    assert.equal(result.errors.length, 1);
    assert.ok(deleted.includes('user:orphan') && deleted.includes('attempt:att'));
  });
});
