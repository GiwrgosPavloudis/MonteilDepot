import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  waitForPendingWrites,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { DocumentData, DocumentSnapshot } from 'firebase/firestore';
import { dataCollection, dataDoc, jobPhotoPath, jobPhotoRef } from '../lib/firestorePaths';
import { getMetadata, uploadBytes } from 'firebase/storage';
import { FirebaseError } from 'firebase/app';
import { httpsCallable } from 'firebase/functions';

import { db, functions, storage } from '../lib/firebase';
import { consumedFor, parseAssignedProducts, rejectedBottlesMessage } from '../lib/consumption';
import { parseMeasureMode } from '../lib/measure';
import { compressPhoto, deleteLocalPhoto, loadLocalPhoto, savePhotoLocally } from '../lib/jobPhotos';
import { normalizeSearch } from '../lib/search';
import { pruneSeen, readSeen, unseenAssignedJobs, writeSeen } from '../lib/jobSeen';
import type { AccessCode, AssignedProduct, Job, JobAnomaly, JobConsumable, JobCost, JobLocation, StockItem } from '../types';
import { useAuth } from './AuthContext';
import { useStock } from './StockContext';

interface JobsContextType {
  locations: JobLocation[];
  /** Για Εργάτη μόνο οι δικές του· για Διαχειριστή όλες. */
  jobs: Job[];
  consumables: JobConsumable[];
  /** Κόστος υποβληθεισών εργασίας ανά id. Μόνο για Διαχειριστή: για Εργάτη είναι πάντα κενό. */
  jobCosts: Readonly<Record<string, JobCost>>;
  loading: boolean;
  /** Μόνο για Εργάτη: ανατεθειμένες εργασίες που δεν έχει ανοίξει ακόμη σε αυτή τη συσκευή (πάντα κενό για Διαχειριστή). */
  newJobs: Job[];
  /** Σημαίνει ως «είδα» (τοπικά στη συσκευή) τις εργασίες με αυτά τα ids. */
  markJobsSeen: (ids: string[]) => void;
  /** Καταναλώσεις του προϊόντος στην τοποθεσία (παλαιότερες → νεότερες), από το `locationStats`. */
  locationHistory: (locationId: string, productId: string) => number[];
  addLocation: (name: string, address: string) => void;
  setLocationActive: (id: string, active: boolean) => void;
  /** Οριστική διαγραφή (callable, μόνο Διαχειριστής). Απορρίπτεται με το μήνυμα του server, π.χ. όταν το έργο έχει εργασίες. */
  deleteLocation: (id: string) => Promise<void>;
  addJob: (location: JobLocation, worker: Pick<AccessCode, 'id' | 'label'>, products?: AssignedProduct[]) => void;
  deleteJob: (id: string) => void;
  /** Νέο έργο με όνομα (όλοι οι ρόλοι). Το id βγαίνει από το όνομα, ώστε να μη γίνεται διπλό. */
  createProject: (name: string) => JobLocation;
  /**
   * «Έναρξη εργασίας»: γράφει όλα τα μπουκάλια του check-in και ορίζει το `checkinAt`. Χωρίς
   * εργασία φτιάχνει νέα· σε ανατεθειμένη την ξεκινά.
   */
  startJob: (project: JobLocation, job: Job | undefined, picks: Array<{ item: StockItem; count: number; size?: number }>) => void;
  /** Διόρθωση σε εργασία που έχει ξεκινήσει: ένα μπουκάλι παραπάνω (`size` για είδος χωρίς συσκευασία). */
  addBottle: (job: Job, item: StockItem, size: number) => void;
  /** Διόρθωση σε εργασία που έχει ξεκινήσει: βγάζει ένα μπουκάλι. */
  removeBottle: (bottle: JobConsumable) => void;
  setRemaining: (bottle: JobConsumable, remainingFraction: number) => void;
  /** Αποθηκεύει τη φωτογραφία στη συσκευή και την ανεβάζει (τώρα ή όταν επανέλθει η σύνδεση). */
  saveCheckoutPhoto: (job: Job, file: Blob) => Promise<void>;
  submitJob: (job: Job, note: string) => void;
}

const JobsContext = createContext<JobsContextType | undefined>(undefined);

// Οι παλαιότερες εργασίες μένουν στη βάση· ο Διαχειριστής φορτώνει τις πιο πρόσφατες.
const ADMIN_JOB_LIMIT = 500;
const ADMIN_BOTTLE_LIMIT = 3000;
// Διαφορετικά προϊόντα ανά batch της «Έναρξης» (τα rules επιτρέπουν 20 αναγνώσεις ανά batch).
const START_BATCH_PRODUCTS = 10;
const REJECTED_TOAST_MS = 8000;

const NO_COSTS: Readonly<Record<string, JobCost>> = {};

const millis = (value: unknown): number | undefined => {
  const candidate = value as { toMillis?: () => number } | number | null | undefined;
  if (typeof candidate === 'number') return candidate;
  return candidate?.toMillis ? candidate.toMillis() : undefined;
};

// «estimate»: εγγραφές που δεν έχουν φτάσει στον server έχουν ήδη εκτιμώμενη ώρα.
const dataOf = (snap: DocumentSnapshot<DocumentData>) => snap.data({ serverTimestamps: 'estimate' }) ?? {};

const toLocation = (snap: DocumentSnapshot<DocumentData>): JobLocation => {
  const d = dataOf(snap);
  return {
    id: snap.id,
    name: String(d.name ?? ''),
    address: String(d.address ?? ''),
    active: d.active !== false,
    createdAt: millis(d.createdAt) ?? 0,
  };
};

const toJob = (snap: DocumentSnapshot<DocumentData>): Job => {
  const d = dataOf(snap);
  return {
    id: snap.id,
    locationId: String(d.locationId ?? ''),
    locationName: String(d.locationName ?? ''),
    locationAddress: String(d.locationAddress ?? ''),
    workerId: String(d.workerId ?? ''),
    workerName: String(d.workerName ?? ''),
    status: d.status === 'submitted' || d.status === 'in_progress' ? d.status : 'assigned',
    assignedProducts: parseAssignedProducts(d.assignedProducts),
    createdAt: millis(d.createdAt) ?? 0,
    checkinAt: millis(d.checkinAt),
    checkoutAt: millis(d.checkoutAt),
    checkoutPhotoPath: typeof d.checkoutPhotoPath === 'string' ? d.checkoutPhotoPath : undefined,
    photoPending: d.photoPending === true,
    workerNote: typeof d.workerNote === 'string' ? d.workerNote : undefined,
    anomaly: d.anomaly === true,
    anomalies: Array.isArray(d.anomalies) ? (d.anomalies as JobAnomaly[]) : undefined,
    incompleteBottles: typeof d.incompleteBottles === 'number' ? d.incompleteBottles : undefined,
  };
};

const toBottle = (snap: DocumentSnapshot<DocumentData>): JobConsumable => {
  const d = dataOf(snap);
  return {
    id: snap.id,
    jobId: String(d.jobId ?? ''),
    workerId: String(d.workerId ?? ''),
    locationId: String(d.locationId ?? ''),
    productId: String(d.productId ?? ''),
    productName: String(d.productName ?? ''),
    packageSizeSnapshot: Number(d.packageSizeSnapshot ?? 0),
    remainingFraction: typeof d.remainingFraction === 'number' ? d.remainingFraction : null,
    consumedAmount: typeof d.consumedAmount === 'number' ? d.consumedAmount : null,
    measureMode: d.measureMode === 'piece' ? 'piece' : undefined,
    createdAt: millis(d.createdAt) ?? 0,
    pending: snap.metadata.hasPendingWrites,
  };
};

const toJobCost = (snap: DocumentSnapshot<DocumentData>): JobCost => {
  const d = dataOf(snap);
  return {
    jobId: snap.id,
    workerId: String(d.workerId ?? ''),
    workerName: String(d.workerName ?? ''),
    locationId: String(d.locationId ?? ''),
    locationName: String(d.locationName ?? ''),
    checkoutAt: millis(d.checkoutAt) ?? 0,
    costTotal: typeof d.costTotal === 'number' ? d.costTotal : null,
    uncosted: Number(d.uncosted ?? 0),
    products: Array.isArray(d.products) ? (d.products as JobCost['products']) : [],
  };
};

const byNewest = (a: Job, b: Job) => (b.checkoutAt ?? b.checkinAt ?? b.createdAt) - (a.checkoutAt ?? a.checkinAt ?? a.createdAt);

/**
 * Εργασίες και κατανάλωση αναλώσιμων. Ο έλεγχος δικαιωμάτων γίνεται στα firestore.rules και
 * storage.rules. Offline: οι εγγραφές μένουν στη Firestore της συσκευής, η φωτογραφία στο IndexedDB.
 */
export const JobsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isAdmin } = useAuth();
  const { showToast, trackSave } = useStock();
  // Χωρίς οργανισμό (παλιά συνεδρία χωρίς δίκτυο) δεν υπάρχουν δεδομένα για τη συνεδρία.
  const uid = currentUser?.orgId ? currentUser.id : null;
  // Όλα τα δεδομένα είναι στον οργανισμό της συνεδρίας (organizations/{orgId}/…).
  const orgId = currentUser?.orgId ?? '';

  const [locations, setLocations] = useState<JobLocation[]>([]);
  const [remoteJobs, setRemoteJobs] = useState<Job[]>([]);
  const [remoteBottles, setRemoteBottles] = useState<JobConsumable[]>([]);
  const [stats, setStats] = useState<Record<string, Record<string, number[]>>>({});
  const [remoteCosts, setRemoteCosts] = useState<Record<string, JobCost>>({});
  const [loading, setLoading] = useState(true);
  // Έχει φτάσει απάντηση από τον server (όχι μόνο από την cache): μόνο τότε καθαρίζουν τα «είδα».
  const [jobsSynced, setJobsSynced] = useState(false);
  // Μπουκάλια που έβγαλε ο ίδιος ο χρήστης: η εξαφάνισή τους δεν είναι απόρριψη από τον server.
  const removedBottles = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!uid) {
      setLocations([]);
      setRemoteJobs([]);
      setRemoteBottles([]);
      setStats({});
      setLoading(true);
      setJobsSynced(false);
      return;
    }
    setJobsSynced(false);
    const onError = (err: unknown) => console.warn('Jobs sync failed:', err);
    const unconfirmedBottles = new Map<string, string>();
    const jobsRef = dataCollection(db, orgId, 'jobs');
    const bottlesRef = dataCollection(db, orgId, 'jobConsumables');
    const unsubs = [
      onSnapshot(dataCollection(db, orgId, 'locations'), (snap) => setLocations(snap.docs.map(toLocation)), onError),
      onSnapshot(
        dataCollection(db, orgId, 'locationStats'),
        (snap) =>
          setStats(Object.fromEntries(snap.docs.map((d) => [d.id, (d.get('products') ?? {}) as Record<string, number[]>]))),
        onError
      ),
      // Ο Εργάτης ζητά μόνο τα δικά του (τα rules δεν δίνουν ξένες εργασίες).
      onSnapshot(
        isAdmin ? query(jobsRef, orderBy('createdAt', 'desc'), limit(ADMIN_JOB_LIMIT)) : query(jobsRef, where('workerId', '==', uid)),
        { includeMetadataChanges: true },
        (snap) => {
          setRemoteJobs(snap.docs.map(toJob));
          setLoading(false);
          if (!snap.metadata.fromCache) setJobsSynced(true);
        },
        (err) => {
          onError(err);
          setLoading(false);
        }
      ),
      onSnapshot(
        isAdmin ? query(bottlesRef, orderBy('createdAt', 'desc'), limit(ADMIN_BOTTLE_LIMIT)) : query(bottlesRef, where('workerId', '==', uid)),
        { includeMetadataChanges: true },
        (snap) => {
          // Μπουκάλι που δεν είχε επιβεβαιωθεί και χάθηκε χωρίς να το βγάλει ο χρήστης: το απέρριψε ο
          // server. Πιάνεται εδώ και όχι στο promise της εγγραφής, γιατί μετά από επανεκκίνηση
          // χωρίς σύνδεση το promise δεν υπάρχει πια.
          const rejected: string[] = [];
          snap.docChanges({ includeMetadataChanges: true }).forEach(({ type, doc: bottle }) => {
            if (type === 'removed') {
              const name = unconfirmedBottles.get(bottle.id);
              if (name !== undefined && !removedBottles.current.delete(bottle.id)) rejected.push(name);
              unconfirmedBottles.delete(bottle.id);
            } else if (bottle.metadata.hasPendingWrites) {
              unconfirmedBottles.set(bottle.id, String(bottle.get('productName') ?? ''));
            } else {
              unconfirmedBottles.delete(bottle.id);
            }
          });
          setRemoteBottles(snap.docs.map(toBottle));
          if (rejected.length > 0) showToast(rejectedBottlesMessage(rejected), { tone: 'error', durationMs: REJECTED_TOAST_MS });
        },
        onError
      ),
    ];
    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(dataCollection(db, orgId, 'jobCosts'), orderBy('checkoutAt', 'desc'), limit(ADMIN_JOB_LIMIT)),
          (snap) => setRemoteCosts(Object.fromEntries(snap.docs.map((d) => [d.id, toJobCost(d)]))),
          onError
        )
      );
    }
    return () => unsubs.forEach((unsub) => unsub());
    // showToast: δεν χρειάζεται νέος listener όταν αλλάζει.
  }, [uid, orgId, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const jobs = useMemo(() => [...remoteJobs].sort(byNewest), [remoteJobs]);
  const consumables = remoteBottles;

  // «Νέο έργο»: μόνο για Εργάτη, με «είδα» τοπικά στη συσκευή (lib/jobSeen.ts).
  const seenUid = uid && !isAdmin ? uid : null;
  const [seenState, setSeenState] = useState<{ uid: string | null; ids: Set<string> }>({ uid: null, ids: new Set() });
  // Άλλος χρήστης (ή αποσύνδεση): φορτώνει τα δικά του «είδα» κατά το render, χωρίς effect.
  if (seenState.uid !== seenUid) setSeenState({ uid: seenUid, ids: seenUid ? readSeen(seenUid) : new Set() });
  // Εργασία που ξεκίνησε, υποβλήθηκε ή διαγράφηκε δεν μπορεί να ξαναγίνει «νέα»: φεύγει από τα «είδα». Μόνο μετά
  // από απάντηση του server, ώστε μια ελλιπής cache να μη σβήσει ids που ισχύουν ακόμη.
  const seen = useMemo(
    () => (jobsSynced && seenState.uid === seenUid ? pruneSeen(seenState.ids, remoteJobs) : seenState.ids),
    [jobsSynced, seenState, seenUid, remoteJobs]
  );
  useEffect(() => {
    if (seenUid && seenState.uid === seenUid) writeSeen(seenUid, seen);
  }, [seenUid, seenState.uid, seen]);

  const newJobs = useMemo(
    () => (seenUid && seenState.uid === seenUid ? unseenAssignedJobs(remoteJobs, seenUid, seen) : []),
    [seenUid, seenState.uid, remoteJobs, seen]
  );

  const markJobsSeen = useCallback(
    (ids: string[]) =>
      setSeenState((prev) => (ids.every((id) => prev.ids.has(id)) ? prev : { uid: prev.uid, ids: new Set([...prev.ids, ...ids]) })),
    []
  );

  const jobCosts = isAdmin ? remoteCosts : NO_COSTS;
  const sortedLocations = useMemo(
    () => [...locations].sort((a, b) => a.name.localeCompare(b.name, 'el')),
    [locations]
  );

  const locationHistory = (locationId: string, productId: string) => stats[locationId]?.[productId] ?? [];

  const reportError = (err: unknown) => {
    console.warn('Jobs write failed:', err);
    showToast('Η αποθήκευση απέτυχε. Ελέγξτε τη σύνδεση.', { tone: 'error' });
  };

  // Απόρριψη νέου μπουκαλιού από τα rules: το μήνυμα το δείχνει ο listener, που ξέρει ποιο χάθηκε.
  const reportBottleError = (err: unknown) => {
    if ((err as { code?: string })?.code === 'permission-denied') console.warn('Bottle rejected:', err);
    else reportError(err);
  };

  // ── Διαχειριστής ──

  const addLocation = (name: string, address: string) => {
    const label = `Το έργο «${name}» προστέθηκε`;
    trackSave(setDoc(doc(dataCollection(db, orgId, 'locations')), { name, address, active: true, createdAt: serverTimestamp() }), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportError,
    });
  };

  const setLocationActive = (id: string, active: boolean) => {
    updateDoc(dataDoc(db, orgId, 'locations', id), { active }).catch(reportError);
  };

  const deleteLocation = async (id: string) => {
    try {
      await httpsCallable<{ id: string }, { ok: boolean }>(functions, 'deleteLocation')({ id });
    } catch (err) {
      const code = err instanceof FirebaseError ? err.code.replace(/^functions\//, '') : '';
      if (['failed-precondition', 'permission-denied', 'not-found', 'invalid-argument'].includes(code)) {
        // Το SDK κολλά τον κωδικό HTTP στο τέλος του μηνύματος («… [400]»).
        throw new Error((err as FirebaseError).message.replace(/\s*\[\d{3}\]$/, ''));
      }
      console.warn('deleteLocation failed:', err);
      throw new Error('Η διαγραφή απέτυχε. Ελέγξτε τη σύνδεση.');
    }
  };

  const addJob = (location: JobLocation, worker: Pick<AccessCode, 'id' | 'label'>, products: AssignedProduct[] = []) => {
    const base = {
      locationId: location.id,
      locationName: location.name,
      locationAddress: location.address,
      workerId: worker.id,
      workerName: worker.label,
      status: 'assigned' as const,
      ...(uid ? { assignedBy: uid } : {}),
      // Προαιρετικό: χωρίς προϊόντα το πεδίο δεν γράφεται καθόλου.
      ...(products.length > 0 ? { assignedProducts: products } : {}),
    };
    const label = `Η εργασία ανατέθηκε: ${worker.label}`;
    trackSave(setDoc(doc(dataCollection(db, orgId, 'jobs')), { ...base, createdAt: serverTimestamp() }), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportError,
    });
  };

  const deleteJob = (id: string) => {
    deleteDoc(dataDoc(db, orgId, 'jobs', id)).catch(reportError);
    showToast('Η εργασία διαγράφηκε');
  };

  // ── Εργάτης ──

  const createProject: JobsContextType['createProject'] = (rawName) => {
    const name = rawName.replace(/\s+/g, ' ').trim().slice(0, 80);
    // Ίδιο όνομα → ίδιο id: δύο εργάτες, έστω χωρίς σύνδεση, δεν φτιάχνουν διπλό έργο.
    const id = `project-${normalizeSearch(name).replace(/\//g, '-')}`;
    const project: JobLocation = { id, name, address: '', active: true, createdAt: Date.now() };
    setDoc(dataDoc(db, orgId, 'locations', id), {
      name,
      address: '',
      active: true,
      createdAt: serverTimestamp(),
      createdBy: uid,
    }).catch((err) => {
      // Το έφτιαξε κάποιος άλλος πρώτος (χωρίς σύνδεση δεν το ξέραμε): το έργο υπάρχει, άρα εντάξει.
      console.warn('Project create rejected:', err);
    });
    return project;
  };

  // Η συσκευασία του είδους υπερισχύει πάντα του μεγέθους που διάλεξε ο εργάτης (το ελέγχουν τα rules).
  const isPieceItem = (item: StockItem) => parseMeasureMode(item.measureMode) === 'piece';
  const bottleSize = (item: StockItem, chosen?: number) => (isPieceItem(item) ? 0 : item.packageSizeMl || chosen || 0);
  /** Το τεμάχιο δεν έχει μέγεθος· ο εξοπλισμός δεν μπαίνει ποτέ σε εργασία. */
  const canAdd = (item: StockItem, size: number) => isPieceItem(item) || (parseMeasureMode(item.measureMode) === 'liquid' && size > 0);

  const bottleFields = (locationId: string, item: StockItem, size: number) => ({
    workerId: uid ?? '',
    locationId,
    productId: item.id,
    productName: item.name,
    packageSizeSnapshot: size,
    remainingFraction: null,
    consumedAmount: null,
    ...(isPieceItem(item) ? { measureMode: 'piece' as const } : {}),
  });

  const startJob: JobsContextType['startJob'] = (project, job, picks) => {
    if (!uid || !currentUser) return;
    const valid = picks.filter((pick) => pick.count > 0 && canAdd(pick.item, bottleSize(pick.item, pick.size)));
    if (valid.length === 0) return;
    const newJob = {
      locationId: project.id,
      locationName: project.name,
      locationAddress: project.address,
      workerId: uid,
      workerName: currentUser.label,
      status: 'in_progress' as const,
    };

    const jobRef = job ? dataDoc(db, orgId, 'jobs', job.id) : doc(dataCollection(db, orgId, 'jobs'));
    // Τα rules διαβάζουν κάθε προϊόν, με όριο αναγνώσεων ανά batch: η εργασία μπαίνει στο πρώτο.
    const commits: Array<Promise<void>> = [];
    for (let start = 0; start < valid.length; start += START_BATCH_PRODUCTS) {
      const batch = writeBatch(db);
      if (start === 0 && !job) {
        batch.set(jobRef, { ...newJob, createdAt: serverTimestamp(), checkinAt: serverTimestamp(), updatedAt: serverTimestamp() });
      } else if (start === 0) {
        batch.update(jobRef, { status: 'in_progress', checkinAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      valid.slice(start, start + START_BATCH_PRODUCTS).forEach(({ item, count, size }) => {
        for (let n = 0; n < count; n += 1) {
          batch.set(doc(dataCollection(db, orgId, 'jobConsumables')), {
            ...bottleFields(project.id, item, bottleSize(item, size)),
            jobId: jobRef.id,
            createdAt: serverTimestamp(),
          });
        }
      });
      commits.push(batch.commit());
    }
    const label = 'Η έναρξη της εργασίας';
    trackSave(Promise.all(commits).then(() => undefined), label, {
      // Χωρίς toast όταν πέτυχε αμέσως: το βήμα 2 που ανοίγει είναι η επιβεβαίωση.
      onSaved: (wasDelayed) => {
        if (wasDelayed) showToast(`Αποθηκεύτηκε: ${label}`);
      },
      onError: reportBottleError,
    });
  };

  const addBottle: JobsContextType['addBottle'] = (job, item, size) => {
    const packageSize = bottleSize(item, size);
    if (!uid || !canAdd(item, packageSize)) return;
    addDoc(dataCollection(db, orgId, 'jobConsumables'), {
      ...bottleFields(job.locationId, item, packageSize),
      jobId: job.id,
      createdAt: serverTimestamp(),
    }).catch(reportBottleError);
  };

  const removeBottle: JobsContextType['removeBottle'] = (bottle) => {
    removedBottles.current.add(bottle.id);
    deleteDoc(dataDoc(db, orgId, 'jobConsumables', bottle.id)).catch(reportError);
  };

  const setRemaining: JobsContextType['setRemaining'] = (bottle, remainingFraction) => {
    const consumed = consumedFor(bottle, remainingFraction);
    updateDoc(dataDoc(db, orgId, 'jobConsumables', bottle.id), {
      remainingFraction,
      consumedAmount: consumed,
      updatedAt: serverTimestamp(),
    }).catch(reportError);
  };

  // Ανέβασμα από τη συσκευή. Αν αποτύχει, η φωτογραφία μένει τοπικά και ξαναδοκιμάζει.
  // Μετά την υποβολή τα Storage rules δέχονται μόνο ΜΙΑ πρώτη δημιουργία, και μόνο όσο το photoPending
  // είναι true. Σε storage/unauthorized δεν υπάρχει νόημα να ξαναδοκιμάσει.
  const uploading = useRef<Set<string>>(new Set());
  const uploadPhoto = useCallback(async (jobId: string, ownerId: string) => {
    if (uploading.current.has(jobId) || !navigator.onLine) return;
    uploading.current.add(jobId);
    try {
      const photo = await loadLocalPhoto(jobId);
      if (!photo) return;
      // Τα Storage rules διαβάζουν την εργασία από τον server (υπάρχει, δική του, photoPending, submitted):
      // πρώτα φεύγουν οι εγγραφές που περιμένουν στη συσκευή (έργο, εργασία, photoPending, υποβολή).
      await waitForPendingWrites(db);
      // Κρατιέται η διαδρομή, όχι download URL: η φωτογραφία διαβάζεται μόνο μέσω των Storage rules.
      const path = jobPhotoPath(orgId, ownerId, jobId);
      const photoRef = jobPhotoRef(storage, orgId, path);
      try {
        await uploadBytes(photoRef, photo, { contentType: 'image/jpeg' });
      } catch (err) {
        if ((err as { code?: string })?.code !== 'storage/unauthorized') throw err;
        // Το αρχείο μπορεί να ανέβηκε ήδη σε προηγούμενη προσπάθεια (έπεσε η σύνδεση πριν γραφτεί η
        // εργασία): τότε μόνο ολοκληρώνεται η εργασία, αλλιώς εγκαταλείπεται η φωτογραφία.
        const exists = await getMetadata(photoRef).then(() => true, () => false);
        console.warn('Photo upload rejected by Storage rules, giving up:', err);
        await deleteLocalPhoto(jobId);
        await updateDoc(dataDoc(db, orgId, 'jobs', jobId), {
          ...(exists ? { checkoutPhotoPath: path } : {}),
          photoPending: false,
          updatedAt: serverTimestamp(),
        });
        return;
      }
      await updateDoc(dataDoc(db, orgId, 'jobs', jobId), { checkoutPhotoPath: path, photoPending: false, updatedAt: serverTimestamp() });
      await deleteLocalPhoto(jobId);
    } catch (err) {
      console.warn('Photo upload failed, will retry:', err);
    } finally {
      uploading.current.delete(jobId);
    }
  }, [orgId]);

  const saveCheckoutPhoto: JobsContextType['saveCheckoutPhoto'] = async (job, file) => {
    await savePhotoLocally(job.id, await compressPhoto(file));
    // Χωρίς await: εκτός σύνδεσης η υπόσχεση δεν ολοκληρώνεται, και η φωτογραφία είναι ήδη στη συσκευή.
    updateDoc(dataDoc(db, orgId, 'jobs', job.id), { photoPending: true, updatedAt: serverTimestamp() }).catch(reportError);
    void uploadPhoto(job.id, job.workerId);
  };

  // Όσες φωτογραφίες περιμένουν: με το άνοιγμα της εφαρμογής και όταν επανέλθει η σύνδεση.
  useEffect(() => {
    if (!uid) return;
    const flush = () =>
      remoteJobs
        .filter((job) => job.workerId === uid && job.photoPending)
        .forEach((job) => void uploadPhoto(job.id, job.workerId));
    flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [uid, remoteJobs, uploadPhoto]);

  const submitJob: JobsContextType['submitJob'] = (job, note) => {
    const workerNote = note.trim().slice(0, 1000);
    const label = 'Η εργασία υποβλήθηκε';
    trackSave(
      updateDoc(dataDoc(db, orgId, 'jobs', job.id), {
        status: 'submitted',
        checkoutAt: serverTimestamp(),
        ...(workerNote ? { workerNote } : {}),
        updatedAt: serverTimestamp(),
      }),
      label,
      {
        onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
        onError: reportError,
      }
    );
  };

  return (
    <JobsContext.Provider
      value={{
        locations: sortedLocations,
        jobs,
        consumables,
        jobCosts,
        loading,
        newJobs,
        markJobsSeen,
        locationHistory,
        addLocation,
        setLocationActive,
        deleteLocation,
        addJob,
        deleteJob,
        createProject,
        startJob,
        addBottle,
        removeBottle,
        setRemaining,
        saveCheckoutPhoto,
        submitJob,
      }}
    >
      {children}
    </JobsContext.Provider>
  );
};

export const useJobs = () => {
  const context = useContext(JobsContext);
  if (!context) throw new Error('useJobs must be used within a JobsProvider');
  return context;
};
