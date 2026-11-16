/**
 * Έγκριση, απόρριψη και καθαρισμός των αιτήσεων εγγραφής (`signupRequests`), για το script `signup-requests`. Η λογική
 * δεν εξαρτάται από το Firebase: οι εξαρτήσεις (Auth, βάση, email) μπαίνουν από έξω, όπως στο signup-logic.ts, ώστε να
 * ελέγχεται απευθείας (tests/approve-signup.test.ts).
 *
 * Έγκριση — ο οργανισμός και ο πρώτος Διαχειριστής έχουν ΑΚΡΙΒΩΣ το σχήμα του create-org.ts (`organizationWrites`,
 * `newOrgId`), και τα claims την ίδια μορφή (`orgId`), αλλά κρατούν όσα claims υπάρχουν ήδη. Σειρά, που μετρά για τον
 * client (ανανεώνει το token μόλις δει `approved`):
 *   1. `organizations/{orgId}`  2. claims του χρήστη  3. `accessCodes/{uid}`  4. η αίτηση γίνεται `approved` — ΤΕΛΕΥΤΑΙΟ.
 * Αν αποτύχει κάποιο βήμα, αναιρούνται όσα έγιναν (η αίτηση μένει `pending`). Ο κωδικός δεν περνά ποτέ από εδώ.
 */
import { normalizeEmail } from './org-logic.ts';
import { newOrgId, organizationWrites, planOrganization } from './create-org.ts';
import type { Write } from './create-org.ts';
import { orgDocPath } from './paths.ts';

export const SIGNUP_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

export const MAX_REJECT_REASON = 300;
export const DEFAULT_CLEANUP_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;
const ORPHAN_MIN_AGE_MS = 60 * 60_000;
const ATTEMPT_MAX_AGE_MS = 24 * 60 * 60_000;

/** Σφάλμα με μήνυμα για τον χρήστη του script. `details`: γραμμές για το τι έγινε (π.χ. το rollback). */
export class ApproveError extends Error {
  readonly details: string[];
  constructor(message: string, details: string[] = []) {
    super(message);
    this.details = details;
  }
}

export interface SignupRequest {
  uid: string;
  orgName: string;
  name: string;
  email: string;
  /** Όπως γράφτηκε: μπορεί να είναι και άγνωστη τιμή. */
  status: string;
  /** ms από το epoch, ή null αν λείπει. */
  createdAt: number | null;
  decidedAt?: number | null;
  orgId?: string;
  rejectReason?: string;
}

export interface AuthUserInfo {
  uid: string;
  email?: string;
  claims: Record<string, unknown>;
  createdAt: number | null;
}

export interface EmailOutcome {
  status: 'sent' | 'skipped-no-key' | 'skipped-emulator' | 'skipped-no-address' | 'error';
  detail?: string;
}
export type SendEmail = (to: string, subject: string, text: string) => Promise<EmailOutcome>;

// ── Email (Resend, ίδιο API με τις ειδοποιήσεις) ──

export interface EmailSenderOptions {
  env: Record<string, string | undefined>;
  fetchFn: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }>;
  /** Στον emulator δεν στέλνεται ποτέ τίποτα, ακόμη κι αν υπάρχει κλειδί. */
  emulator: boolean;
}

/** Ίδιος αποστολέας με το functions/src/notifications.ts. Χωρίς `RESEND_API_KEY` δεν στέλνει και το λέει. */
export const createEmailSender =
  ({ env, fetchFn, emulator }: EmailSenderOptions): SendEmail =>
  async (to, subject, text) => {
    if (emulator) return { status: 'skipped-emulator' };
    if (!normalizeEmail(to)) return { status: 'skipped-no-address' };
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!apiKey) return { status: 'skipped-no-key' };
    try {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM?.trim() || 'Monteil Depot <onboarding@resend.dev>', to: [to], subject, text }),
      });
      return res.ok ? { status: 'sent', detail: to } : { status: 'error', detail: `HTTP ${res.status}` };
    } catch (err) {
      // Μόνο το είδος του σφάλματος: ποτέ το κλειδί ή το αίτημα.
      return { status: 'error', detail: err instanceof Error ? err.name : 'άγνωστο' };
    }
  };

/** Μήνυμα προς τον χρήστη για ένα αποτέλεσμα email: null αν στάλθηκε, αλλιώς προειδοποίηση. */
export const emailWarning = (outcome: EmailOutcome): string | null => {
  switch (outcome.status) {
    case 'sent':
      return null;
    case 'skipped-emulator':
      return 'Δεν στάλθηκε email (emulator).';
    case 'skipped-no-key':
      return 'ΠΡΟΣΟΧΗ: δεν στάλθηκε email, λείπει το RESEND_API_KEY. Ενημέρωσε τον χρήστη με άλλο τρόπο.';
    case 'skipped-no-address':
      return 'ΠΡΟΣΟΧΗ: δεν στάλθηκε email, η αίτηση δεν έχει έγκυρο email.';
    default:
      return `ΠΡΟΣΟΧΗ: το email δεν στάλθηκε (${outcome.detail ?? 'άγνωστο σφάλμα'}). Η ενέργεια ολοκληρώθηκε κανονικά.`;
  }
};

// ── Λίστα ──

export const isSignupStatus = (value: unknown): value is SignupStatus => (SIGNUP_STATUSES as readonly unknown[]).includes(value);

/** Οι αιτήσεις με την κατάσταση που ζητήθηκε («all»: όλες), από την παλαιότερη. */
export const selectRequests = (requests: SignupRequest[], status: SignupStatus | 'all'): SignupRequest[] =>
  requests
    .filter((request) => status === 'all' || request.status === status)
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.uid.localeCompare(b.uid));

export const ageInDays = (createdAt: number | null, now: number): number | null =>
  createdAt === null ? null : Math.max(0, Math.floor((now - createdAt) / DAY_MS));

const athensTime = new Intl.DateTimeFormat('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
/** Τοπική ώρα Ελλάδας, π.χ. «16/11/2026, 10:30». */
export const formatAthens = (ms: number | null): string => (ms === null ? '—' : athensTime.format(new Date(ms)));

const pad = (value: string, width: number) => value + ' '.repeat(Math.max(0, width - [...value].length));

/** Πίνακας κειμένου με στοιχισμένες στήλες. Ποτέ κωδικός: οι αιτήσεις δεν έχουν. */
export const formatRequestTable = (requests: SignupRequest[], now: number): string => {
  const header = ['uid', 'εταιρεία', 'όνομα', 'email', 'κατάσταση', 'δημιουργήθηκε', 'ηλικία (μέρες)'];
  const rows = requests.map((r) => [r.uid, r.orgName, r.name, r.email, r.status, formatAthens(r.createdAt), String(ageInDays(r.createdAt, now) ?? '—')]);
  const widths = header.map((title, i) => Math.max([...title].length, ...rows.map((row) => [...row[i]].length)));
  return [header, ...rows].map((row) => row.map((cell, i) => pad(cell, widths[i])).join('  ').trimEnd()).join('\n');
};

// ── Έγκριση ──

export interface ApproveDeps {
  getRequest: (uid: string) => Promise<SignupRequest | null>;
  getUser: (uid: string) => Promise<AuthUserInfo | null>;
  /** `create` (αποτυγχάνει αν υπάρχει). */
  createDoc: (path: string, data: Record<string, unknown>) => Promise<void>;
  /** Idempotent: δεν αποτυγχάνει αν δεν υπάρχει. */
  deleteDoc: (path: string) => Promise<void>;
  /** Αντικαθιστά ΟΛΑ τα custom claims του χρήστη. */
  setClaims: (uid: string, claims: Record<string, unknown>) => Promise<void>;
  /** pending → approved με `orgId`, `decidedAt` (ώρα server), `decidedBy: 'script'`. Αποτυγχάνει αν δεν είναι πια pending. */
  markApproved: (uid: string, orgId: string) => Promise<void>;
  /** Διαγραφή οργανισμού με τη λογική του delete-org.ts (μόνο για το rollback). */
  deleteOrganization: (orgId: string) => Promise<void>;
  sendEmail: SendEmail;
  now: () => number;
  newOrgId?: () => string;
}

export type ApproveResult =
  | { outcome: 'approved'; orgId: string; orgName: string; email: EmailOutcome }
  | { outcome: 'already-approved'; orgId: string }
  | { outcome: 'dry-run'; orgId: string; orgName: string; claims: Record<string, unknown>; writes: Write[] };

export const approvalEmail = (orgName: string) => ({
  subject: 'Monteil Depot — η αίτησή σου εγκρίθηκε',
  text: `Ο οργανισμός ${orgName} εγκρίθηκε. Μπορείς να συνδεθείς.`,
});

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const approveSignup = async (
  deps: ApproveDeps,
  input: { uid: string; orgName?: string; dryRun?: boolean }
): Promise<ApproveResult> => {
  const { uid } = input;
  const request = await deps.getRequest(uid);
  if (!request) throw new ApproveError(`Δεν υπάρχει αίτηση με uid «${uid}».`);
  if (request.status === 'approved') return { outcome: 'already-approved', orgId: request.orgId ?? '—' };
  if (request.status !== 'pending') {
    throw new ApproveError(`Η αίτηση «${uid}» είναι «${request.status}», όχι pending: δεν εγκρίνεται. Δεν άλλαξε τίποτα.`);
  }
  const user = await deps.getUser(uid);
  if (!user) throw new ApproveError(`Ο λογαριασμός Auth «${uid}» δεν υπάρχει πια. Δεν άλλαξε τίποτα.`);
  if (user.claims.orgId !== undefined && user.claims.orgId !== null && user.claims.orgId !== '') {
    throw new ApproveError(`Ο λογαριασμός «${uid}» έχει ήδη claim orgId («${String(user.claims.orgId)}»). Δεν άλλαξε τίποτα.`);
  }

  // Ίδιος έλεγχος και ίδιο σχέδιο με το create-organization (όνομα, email, μορφή orgId).
  let plan;
  try {
    plan = planOrganization(
      { name: input.orgName ?? request.orgName, adminLabel: request.name, adminEmail: request.email },
      { orgId: (deps.newOrgId ?? newOrgId)() }
    );
  } catch (err) {
    throw new ApproveError(`${messageOf(err)} Δεν άλλαξε τίποτα.`);
  }
  const claims = { ...user.claims, orgId: plan.orgId };
  const writes = organizationWrites(plan, uid, deps.now());
  if (input.dryRun) return { outcome: 'dry-run', orgId: plan.orgId, orgName: plan.name, claims, writes };

  const [orgWrite, accessCodeWrite] = writes;
  let step = 0;
  try {
    await deps.createDoc(orgWrite.path, orgWrite.data);
    step = 1;
    await deps.setClaims(uid, claims);
    step = 2;
    await deps.createDoc(accessCodeWrite.path, accessCodeWrite.data);
    step = 3;
    // Τελευταίο: ο client ανανεώνει το token μόλις δει `approved`.
    await deps.markApproved(uid, plan.orgId);
  } catch (err) {
    const what = ['τον οργανισμό', 'τα claims', 'τον Διαχειριστή (accessCodes)', 'την ενημέρωση της αίτησης'][step];
    const log: string[] = [];
    const attempt = async (label: string, action: () => Promise<void>) => {
      try {
        await action();
        log.push(`✓ ${label}`);
      } catch (rollbackErr) {
        log.push(`✗ ΧΕΙΡΟΚΙΝΗΤΑ: ${label} απέτυχε (${messageOf(rollbackErr)})`);
      }
    };
    // Πρώτα ο Διαχειριστής και τα claims, μετά ο οργανισμός: το delete-org σβήνει τους χρήστες Auth που ανήκουν στον
    // οργανισμό (έγγραφο accessCodes ή claim), και ο αιτών δεν πρέπει να χαθεί.
    if (step >= 2) await attempt(`σβήστηκε ο Διαχειριστής ${orgDocPath(plan.orgId, 'accessCodes', uid)}`, () => deps.deleteDoc(accessCodeWrite.path));
    if (step >= 1) await attempt('επανήλθαν τα claims του χρήστη (χωρίς orgId)', () => deps.setClaims(uid, user.claims));
    await attempt(`σβήστηκε ο οργανισμός ${plan.orgId}`, () => deps.deleteOrganization(plan.orgId));
    log.push('Η αίτηση έμεινε pending.');
    throw new ApproveError(`Η έγκριση απέτυχε στο βήμα «${what}»: ${messageOf(err)}`, log);
  }

  const { subject, text } = approvalEmail(plan.name);
  const email = await deps.sendEmail(request.email, subject, text).catch((err: unknown): EmailOutcome => ({ status: 'error', detail: messageOf(err) }));
  return { outcome: 'approved', orgId: plan.orgId, orgName: plan.name, email };
};

// ── Απόρριψη ──

export interface RejectDeps {
  getRequest: ApproveDeps['getRequest'];
  /** pending → rejected με `rejectReason`, `decidedAt` (ώρα server), `decidedBy: 'script'`. Αποτυγχάνει αν δεν είναι pending. */
  markRejected: (uid: string, reason: string) => Promise<void>;
  sendEmail: SendEmail;
}

export type RejectResult = { outcome: 'rejected'; request: SignupRequest; reason: string; email: EmailOutcome } | { outcome: 'already-rejected' } | { outcome: 'dry-run'; request: SignupRequest; reason: string };

export const rejectionEmail = (orgName: string, reason: string) => ({
  subject: 'Monteil Depot — η αίτησή σου δεν εγκρίθηκε',
  text: `Η αίτηση για τον οργανισμό ${orgName} δεν εγκρίθηκε.${reason ? ` Λόγος: ${reason}` : ''}`,
});

export const rejectSignup = async (deps: RejectDeps, input: { uid: string; reason?: string; dryRun?: boolean }): Promise<RejectResult> => {
  const reason = (input.reason ?? '').replace(/\s+/g, ' ').trim();
  if (reason.length > MAX_REJECT_REASON) throw new ApproveError(`Ο λόγος απόρριψης θέλει έως ${MAX_REJECT_REASON} χαρακτήρες.`);
  const request = await deps.getRequest(input.uid);
  if (!request) throw new ApproveError(`Δεν υπάρχει αίτηση με uid «${input.uid}».`);
  if (request.status === 'rejected') return { outcome: 'already-rejected' };
  if (request.status !== 'pending') {
    throw new ApproveError(`Η αίτηση «${input.uid}» είναι «${request.status}», όχι pending: δεν απορρίπτεται. Δεν άλλαξε τίποτα.`);
  }
  if (input.dryRun) return { outcome: 'dry-run', request, reason };
  await deps.markRejected(input.uid, reason);
  const { subject, text } = rejectionEmail(request.orgName, reason);
  const email = await deps.sendEmail(request.email, subject, text).catch((err: unknown): EmailOutcome => ({ status: 'error', detail: messageOf(err) }));
  return { outcome: 'rejected', request, reason, email };
};

// ── Καθαρισμός ──

export interface CleanupDeps {
  listRequests: () => Promise<SignupRequest[]>;
  listUsers: () => Promise<AuthUserInfo[]>;
  /** Τα uid που έχουν έγγραφο accessCodes σε ΟΠΟΙΟΝΔΗΠΟΤΕ οργανισμό. */
  listMemberUids: () => Promise<Set<string>>;
  listAttempts: () => Promise<Array<{ id: string; lastAt: number | null }>>;
  deleteRequest: (uid: string) => Promise<void>;
  deleteUser: (uid: string) => Promise<void>;
  deleteAttempt: (id: string) => Promise<void>;
}

export interface CleanupPlan {
  days: number;
  /** Απορριφθείσες παλαιότερες από `days` (από την απόφαση): σβήνονται μαζί με τον χρήστη Auth. */
  rejected: SignupRequest[];
  /** Όσες θα σβήνονταν, αλλά ο χρήστης ανήκει σε οργανισμό: δεν αγγίζονται. */
  protectedRequests: SignupRequest[];
  /** Pending παλαιότερες από `days`: μόνο τυπώνονται. */
  stalePending: SignupRequest[];
  /** Χρήστες Auth χωρίς orgId, χωρίς αίτηση, παλαιότεροι από 1 ώρα. */
  orphans: AuthUserInfo[];
  attempts: string[];
}

const hasOrg = (user: AuthUserInfo | undefined) => user !== undefined && user.claims.orgId !== undefined && user.claims.orgId !== null && user.claims.orgId !== '';

/** Τι θα καθαριστεί, χωρίς να γράψει τίποτα. Ένας χρήστης με claim orgId ή accessCodes δεν μπαίνει ποτέ σε διαγραφή. */
export const planCleanup = (
  input: { requests: SignupRequest[]; users: AuthUserInfo[]; members: Set<string>; attempts: Array<{ id: string; lastAt: number | null }> },
  now: number,
  days: number
): CleanupPlan => {
  const usersByUid = new Map(input.users.map((user) => [user.uid, user]));
  const requestUids = new Set(input.requests.map((request) => request.uid));
  const isMember = (uid: string) => input.members.has(uid) || hasOrg(usersByUid.get(uid));
  const olderThanDays = (at: number | null) => at !== null && now - at > days * DAY_MS;

  const rejected: SignupRequest[] = [];
  const protectedRequests: SignupRequest[] = [];
  for (const request of input.requests.filter((r) => r.status === 'rejected' && olderThanDays(r.decidedAt ?? r.createdAt))) {
    (isMember(request.uid) ? protectedRequests : rejected).push(request);
  }
  return {
    days,
    rejected,
    protectedRequests,
    stalePending: input.requests.filter((r) => r.status === 'pending' && olderThanDays(r.createdAt)),
    orphans: input.users.filter((user) => !isMember(user.uid) && !requestUids.has(user.uid) && user.createdAt !== null && now - user.createdAt > ORPHAN_MIN_AGE_MS),
    attempts: input.attempts.filter((a) => a.lastAt !== null && now - a.lastAt > ATTEMPT_MAX_AGE_MS).map((a) => a.id),
  };
};

export interface CleanupResult {
  plan: CleanupPlan;
  deleted: { requests: number; users: number; attempts: number };
  errors: string[];
}

export const runCleanup = async (deps: CleanupDeps, options: { days: number; now: number; dryRun: boolean }): Promise<CleanupResult> => {
  const [requests, users, members, attempts] = await Promise.all([deps.listRequests(), deps.listUsers(), deps.listMemberUids(), deps.listAttempts()]);
  const plan = planCleanup({ requests, users, members, attempts }, options.now, options.days);
  const result: CleanupResult = { plan, deleted: { requests: 0, users: 0, attempts: 0 }, errors: [] };
  if (options.dryRun) return result;

  const run = async (label: string, counter: keyof CleanupResult['deleted'], action: () => Promise<void>) => {
    try {
      await action();
      result.deleted[counter] += 1;
    } catch (err) {
      result.errors.push(`${label}: ${messageOf(err)}`);
    }
  };
  for (const request of plan.rejected) {
    await run(`αίτηση ${request.uid}`, 'requests', () => deps.deleteRequest(request.uid));
    // Το `deleteUser` του script αγνοεί χρήστη που δεν υπάρχει πια.
    await run(`χρήστης ${request.uid}`, 'users', () => deps.deleteUser(request.uid));
  }
  for (const user of plan.orphans) await run(`ορφανός χρήστης ${user.uid}`, 'users', () => deps.deleteUser(user.uid));
  for (const id of plan.attempts) await run(`signupAttempts ${id}`, 'attempts', () => deps.deleteAttempt(id));
  return result;
};
