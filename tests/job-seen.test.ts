// «Νέο έργο» του Εργάτη: ποιες ανατεθειμένες εργασίες δεν έχει ανοίξει. Τρέχει με `npm test`.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { pruneSeen, readSeen, seenKey, unseenAssignedJobs, writeSeen } from '../src/lib/jobSeen.ts';
import type { Job } from '../src/types/index.ts';

const job = (id: string, over: Partial<Job> = {}): Job => ({
  id,
  locationId: `loc-${id}`,
  locationName: `Έργο ${id}`,
  locationAddress: '',
  workerId: 'maria',
  workerName: 'Μαρία',
  status: 'assigned',
  createdAt: 1000,
  photoPending: false,
  anomaly: false,
  ...over,
});

const ids = (jobs: Job[]) => jobs.map((j) => j.id);

describe('unseenAssignedJobs', () => {
  it('κενή λίστα → τίποτα', () => {
    assert.deepEqual(unseenAssignedJobs([], 'maria', new Set()), []);
  });

  it('ανατεθειμένη εργασία που δεν έχει δει → νέα', () => {
    assert.deepEqual(ids(unseenAssignedJobs([job('a')], 'maria', new Set())), ['a']);
  });

  it('ήδη δει → δεν μετρά', () => {
    assert.deepEqual(unseenAssignedJobs([job('a')], 'maria', new Set(['a'])), []);
  });

  it('μετρά μόνο όσες δεν έχει δει από πολλές', () => {
    assert.deepEqual(ids(unseenAssignedJobs([job('a'), job('b'), job('c')], 'maria', new Set(['b']))).sort(), ['a', 'c']);
  });

  it('εργασία άλλου εργάτη δεν μετρά', () => {
    assert.deepEqual(unseenAssignedJobs([job('a', { workerId: 'nikos' })], 'maria', new Set()), []);
  });

  it('εργασία που ξεκίνησε ή υποβλήθηκε δεν είναι νέα', () => {
    const jobs = [job('a', { status: 'in_progress' }), job('b', { status: 'submitted' })];
    assert.deepEqual(unseenAssignedJobs(jobs, 'maria', new Set()), []);
  });

  it('επανανάθεση (νέα εργασία, νέο id) είναι νέα ακόμη κι αν το έργο έχει ξαναδεθεί', () => {
    assert.deepEqual(ids(unseenAssignedJobs([job('b', { locationId: 'loc-a' })], 'maria', new Set(['a']))), ['b']);
  });

  it('οι νεότερες πρώτα, και δεν αλλάζει τη λίστα εισόδου', () => {
    const input = [job('old', { createdAt: 1 }), job('new', { createdAt: 9 })];
    assert.deepEqual(ids(unseenAssignedJobs(input, 'maria', new Set())), ['new', 'old']);
    assert.deepEqual(ids(input), ['old', 'new']);
  });
});

describe('pruneSeen', () => {
  it('κρατά όσα ids είναι ακόμη ανατεθειμένες εργασίες', () => {
    assert.deepEqual([...pruneSeen(new Set(['a']), [job('a')])], ['a']);
  });

  it('σβήνει όσα ξεκίνησαν, υποβλήθηκαν ή δεν υπάρχουν πια', () => {
    const jobs = [job('a'), job('b', { status: 'in_progress' }), job('c', { status: 'submitted' })];
    assert.deepEqual([...pruneSeen(new Set(['a', 'b', 'c', 'διαγραμμένη']), jobs)], ['a']);
  });

  it('δεν αλλάζει το σύνολο εισόδου', () => {
    const seen = new Set(['x']);
    pruneSeen(seen, []);
    assert.deepEqual([...seen], ['x']);
  });
});

// Ελάχιστο localStorage, ή κανένα, ή τέτοιο που πετά σφάλμα.
const install = (storage: unknown) => Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
const memory = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
};

describe('readSeen / writeSeen', () => {
  afterEach(() => Reflect.deleteProperty(globalThis, 'localStorage'));

  it('γράφει και διαβάζει ανά χρήστη', () => {
    const store = memory();
    install(store);
    writeSeen('maria', new Set(['a', 'b']));
    assert.deepEqual([...readSeen('maria')].sort(), ['a', 'b']);
    assert.deepEqual([...readSeen('nikos')], []);
    assert.ok(store.map.has(seenKey('maria')));
  });

  it('κλειδί ρητά ανά χρήστη', () => {
    assert.equal(seenKey('u1'), 'stocktracer_job_seen_v1_u1');
  });

  it('κενό σύνολο σβήνει το κλειδί (δεν μεγαλώνει για πάντα)', () => {
    const store = memory();
    install(store);
    writeSeen('maria', new Set(['a']));
    writeSeen('maria', new Set());
    assert.equal(store.map.size, 0);
  });

  it('χωρίς localStorage: διαβάζει κενό, δεν πετά', () => {
    assert.deepEqual([...readSeen('maria')], []);
    assert.doesNotThrow(() => writeSeen('maria', new Set(['a'])));
  });

  it('localStorage που πετά σφάλμα: διαβάζει κενό, δεν πετά', () => {
    const boom = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    install({ getItem: boom, setItem: boom, removeItem: boom });
    assert.deepEqual([...readSeen('maria')], []);
    assert.doesNotThrow(() => writeSeen('maria', new Set(['a'])));
    assert.doesNotThrow(() => writeSeen('maria', new Set()));
  });

  it('χαλασμένο περιεχόμενο: διαβάζει κενό', () => {
    const store = memory();
    install(store);
    store.map.set(seenKey('maria'), '{όχι json');
    assert.deepEqual([...readSeen('maria')], []);
    store.map.set(seenKey('maria'), JSON.stringify({ a: 1 }));
    assert.deepEqual([...readSeen('maria')], []);
    store.map.set(seenKey('maria'), JSON.stringify(['a', 3, null, 'b']));
    assert.deepEqual([...readSeen('maria')].sort(), ['a', 'b']);
  });
});
