// «Νέο έργο» για τον Εργάτη: ποιες ανατεθειμένες εργασίες δεν έχει ανοίξει ακόμη σε αυτή τη συσκευή.
// Το «το είδα» κρατιέται μόνο τοπικά (localStorage, ανά χρήστη)· δεν γράφεται τίποτα στη βάση.
import type { Job } from '../types';

export const seenKey = (userId: string) => `stocktracer_job_seen_v1_${userId}`;

/** Ανατεθειμένες εργασίες του χρήστη που δεν έχουν σημανθεί ως «είδα», οι νεότερες πρώτα. */
export const unseenAssignedJobs = (jobs: readonly Job[], userId: string, seen: ReadonlySet<string>): Job[] =>
  jobs
    .filter((job) => job.workerId === userId && job.status === 'assigned' && !seen.has(job.id))
    .sort((a, b) => b.createdAt - a.createdAt);

/**
 * Κρατά από τα «είδα» μόνο όσα ids είναι ακόμη ανατεθειμένες εργασίες. Όταν μια εργασία ξεκινά,
 * υποβάλλεται ή διαγράφεται, δεν μπορεί να ξαναγίνει «νέα», άρα το id δεν χρειάζεται πια.
 */
export const pruneSeen = (seen: ReadonlySet<string>, jobs: readonly Job[]): Set<string> => {
  const assigned = new Set(jobs.filter((job) => job.status === 'assigned').map((job) => job.id));
  return new Set([...seen].filter((id) => assigned.has(id)));
};

export const readSeen = (userId: string): Set<string> => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(seenKey(userId)) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    // Λείπει το localStorage, πετά σφάλμα ή το περιεχόμενο είναι χαλασμένο: όλα θεωρούνται «νέα».
    return new Set();
  }
};

export const writeSeen = (userId: string, seen: ReadonlySet<string>) => {
  try {
    if (seen.size > 0) localStorage.setItem(seenKey(userId), JSON.stringify([...seen]));
    else localStorage.removeItem(seenKey(userId));
  } catch {
    // γεμάτο ή μη διαθέσιμο storage — μένει μόνο στη μνήμη
  }
};
