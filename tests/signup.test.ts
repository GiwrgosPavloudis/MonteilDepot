import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { attemptKey, clientIp, processSignup, recordSignupAttempt, SIGNUP_LIMIT, SignupError, validateSignup } from '../functions/src/signup-logic.ts';
import type { SignupDeps } from '../functions/src/signup-logic.ts';

const GOOD = { orgName: '  Monteil  ', name: ' Μαρία ', email: '  Maria@Example.COM ', password: 'Secret-pass!' };

const rejects = (data: unknown, pattern: RegExp) =>
  assert.throws(
    () => validateSignup(data),
    (err: unknown) => err instanceof SignupError && err.code === 'invalid-argument' && pattern.test(err.message)
  );

describe('requestSignup: έλεγχος εισόδου', () => {
  it('δέχεται έγκυρα στοιχεία και τα καθαρίζει', () => {
    assert.deepEqual(validateSignup(GOOD), { orgName: 'Monteil', name: 'Μαρία', email: 'maria@example.com', password: 'Secret-pass!' });
  });

  it('όρια εταιρείας 2–80 και ονόματος 2–60 (μετά το trim)', () => {
    rejects({ ...GOOD, orgName: ' a ' }, /εταιρείας/);
    rejects({ ...GOOD, orgName: 'a'.repeat(81) }, /εταιρείας/);
    assert.equal(validateSignup({ ...GOOD, orgName: 'ab' }).orgName, 'ab');
    assert.equal(validateSignup({ ...GOOD, orgName: 'a'.repeat(80) }).orgName.length, 80);
    rejects({ ...GOOD, name: ' x ' }, /όνομα πρέπει/);
    rejects({ ...GOOD, name: 'x'.repeat(61) }, /όνομα πρέπει/);
    assert.equal(validateSignup({ ...GOOD, name: 'x'.repeat(60) }).name.length, 60);
  });

  it('άκυρο email και σύντομος κωδικός', () => {
    for (const email of ['', 'abc', 'a@b', 'a b@c.gr', 42, null]) rejects({ ...GOOD, email }, /email/);
    rejects({ ...GOOD, password: 'Aa!4567' }, /8–128 χαρακτήρες/);
    rejects({ ...GOOD, password: undefined }, /8 χαρακτήρες/);
    assert.equal(validateSignup({ ...GOOD, password: 'Abcdefg!' }).password, 'Abcdefg!');
  });

  it('κωδικός έως 128 χαρακτήρες', () => {
    assert.equal(validateSignup({ ...GOOD, password: 'P!' + 'p'.repeat(126) }).password.length, 128);
    rejects({ ...GOOD, password: 'P!' + 'p'.repeat(127) }, /128 χαρακτήρες/);
  });

  it('χωρίς δεδομένα ή με λάθος τύπους δεν σκάει', () => {
    rejects(undefined, /εταιρείας/);
    rejects({ orgName: 5, name: 5, email: 5, password: 5 }, /εταιρείας/);
  });
});

describe('requestSignup: όριο ανά IP', () => {
  const t0 = Date.UTC(2026, 10, 16, 9, 0);

  it('5 αιτήσεις την ώρα, η έκτη απορρίπτεται και δεν μετρά', () => {
    let state = recordSignupAttempt(undefined, t0).state;
    for (let i = 2; i <= SIGNUP_LIMIT.maxAttempts; i++) {
      const result = recordSignupAttempt(state, t0 + i);
      assert.equal(result.allowed, true);
      state = result.state;
    }
    assert.equal(state.count, 5);
    const sixth = recordSignupAttempt(state, t0 + 10);
    assert.equal(sixth.allowed, false);
    assert.deepEqual(sixth.state, state);
  });

  it('νέο παράθυρο μετά την ώρα (και με ώρα πριν το παράθυρο)', () => {
    const full = { count: 5, windowStart: t0 };
    assert.equal(recordSignupAttempt(full, t0 + SIGNUP_LIMIT.windowMs - 1).allowed, false);
    assert.deepEqual(recordSignupAttempt(full, t0 + SIGNUP_LIMIT.windowMs), { allowed: true, state: { count: 1, windowStart: t0 + SIGNUP_LIMIT.windowMs } });
    assert.equal(recordSignupAttempt(full, t0 - 1).allowed, true);
  });
});

describe('requestSignup: IP από το X-Forwarded-For', () => {
  it('παίρνει την ΤΕΛΕΥΤΑΙΑ τιμή, όχι την πρώτη του client', () => {
    assert.equal(clientIp('6.6.6.6, 203.0.113.7', '10.0.0.1'), '203.0.113.7');
    assert.equal(clientIp('6.6.6.6,1.1.1.1 ,  203.0.113.7 ', undefined), '203.0.113.7');
    assert.equal(clientIp(['6.6.6.6', '203.0.113.7'], undefined), '203.0.113.7');
    assert.equal(clientIp('203.0.113.7', '10.0.0.1'), '203.0.113.7');
  });

  it('χωρίς header πέφτει στην IP της σύνδεσης, αλλιώς unknown', () => {
    assert.equal(clientIp(undefined, '10.0.0.1'), '10.0.0.1');
    assert.equal(clientIp('', '10.0.0.1'), '10.0.0.1');
    assert.equal(clientIp(' , ', undefined), 'unknown');
  });

  it('ψεύτικο X-Forwarded-For δεν ξεπερνά το όριο: ίδιο κλειδί για την ίδια πραγματική IP', () => {
    const real = '203.0.113.7';
    const t0 = Date.UTC(2026, 10, 16, 9, 0);
    const store = new Map<string, { count: number; windowStart: number }>();
    const attempt = (xff: string, now: number) => {
      const key = attemptKey(clientIp(xff, undefined));
      const result = recordSignupAttempt(store.get(key), now);
      if (result.allowed) store.set(key, result.state);
      return result.allowed;
    };
    // Ο επιτιθέμενος αλλάζει την πρώτη τιμή σε κάθε αίτηση· η υποδομή προσθέτει πάντα την πραγματική IP στο τέλος.
    const results = Array.from({ length: 8 }, (_, i) => attempt(`9.9.9.${i}, ${real}`, t0 + i));
    assert.deepEqual(results, [true, true, true, true, true, false, false, false]);
    assert.equal(store.size, 1);
    // Άλλη πραγματική IP έχει δικό της όριο.
    assert.equal(attempt('9.9.9.0, 198.51.100.4', t0 + 9), true);
    assert.equal(store.size, 2);
  });

  it('το κλειδί δεν περιέχει την IP', () => {
    assert.match(attemptKey('203.0.113.7'), /^ip_[0-9a-f]{32}$/);
  });
});

const makeDeps =(overrides: Partial<SignupDeps> = {}) => {
  const calls = { created: [] as unknown[], written: [] as unknown[], deleted: [] as string[], limit: 0 };
  const deps: SignupDeps = {
    checkRateLimit: async () => void calls.limit++,
    createUser: async (input) => {
      calls.created.push(input);
      return 'uid-1';
    },
    deleteUser: async (uid) => void calls.deleted.push(uid),
    writeRequest: async (uid, request) => void calls.written.push({ uid, ...request }),
    ...overrides,
  };
  return { deps, calls };
};

describe('requestSignup: ροή', () => {
  it('φτιάχνει λογαριασμό και αίτηση, επιστρέφει { ok: true }', async () => {
    const { deps, calls } = makeDeps();
    assert.deepEqual(await processSignup(deps, GOOD), { ok: true });
    assert.deepEqual(calls.created, [{ email: 'maria@example.com', password: 'Secret-pass!', displayName: 'Μαρία' }]);
    assert.deepEqual(calls.written, [{ uid: 'uid-1', orgName: 'Monteil', name: 'Μαρία', email: 'maria@example.com' }]);
    assert.equal(JSON.stringify(calls.written).includes('Secret-pass!'), false, 'ο κωδικός δεν γράφεται στην αίτηση');
    assert.deepEqual(calls.deleted, []);
  });

  it('άκυρα στοιχεία: ούτε όριο, ούτε λογαριασμός', async () => {
    const { deps, calls } = makeDeps();
    await assert.rejects(processSignup(deps, { ...GOOD, email: 'x' }), SignupError);
    assert.equal(calls.limit, 0);
    assert.equal(calls.created.length, 0);
  });

  it('ξεπερασμένο όριο: κανένας λογαριασμός', async () => {
    const { deps, calls } = makeDeps({
      checkRateLimit: async () => {
        throw new SignupError('resource-exhausted', 'Πολλές αιτήσεις.');
      },
    });
    await assert.rejects(processSignup(deps, GOOD), (err: unknown) => err instanceof SignupError && err.code === 'resource-exhausted');
    assert.equal(calls.created.length, 0);
  });

  it('διπλό email → already-exists, χωρίς αίτηση ούτε διαγραφή', async () => {
    const { deps, calls } = makeDeps({
      createUser: async () => {
        throw Object.assign(new Error('exists'), { code: 'auth/email-already-exists' });
      },
    });
    await assert.rejects(
      processSignup(deps, GOOD),
      (err: unknown) => err instanceof SignupError && err.code === 'already-exists' && err.message === 'Το email χρησιμοποιείται ήδη'
    );
    assert.equal(calls.written.length, 0);
    assert.deepEqual(calls.deleted, []);
  });

  it('άλλο σφάλμα του Auth περνά όπως είναι', async () => {
    const boom = Object.assign(new Error('down'), { code: 'auth/internal-error' });
    const { deps } = makeDeps({ createUser: async () => Promise.reject(boom) });
    await assert.rejects(processSignup(deps, GOOD), (err: unknown) => err === boom);
  });

  it('αποτυχία εγγραφής → rollback με deleteUser και το αρχικό σφάλμα', async () => {
    const boom = new Error('write failed');
    const { deps, calls } = makeDeps({ writeRequest: async () => Promise.reject(boom) });
    await assert.rejects(processSignup(deps, GOOD), (err: unknown) => err === boom);
    assert.deepEqual(calls.deleted, ['uid-1']);
  });

  it('αν αποτύχει και το rollback, το σφάλμα είναι πάλι της εγγραφής', async () => {
    const boom = new Error('write failed');
    const { deps } = makeDeps({
      writeRequest: async () => Promise.reject(boom),
      deleteUser: async () => Promise.reject(new Error('delete failed')),
    });
    await assert.rejects(processSignup(deps, GOOD), (err: unknown) => err === boom);
  });
});
