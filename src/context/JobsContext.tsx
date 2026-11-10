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
  where,
  writeBatch,
} from 'firebase/firestore';
import type { DocumentData, DocumentSnapshot } from 'firebase/firestore';
import { dataCollection, dataDoc } from '../lib/firestorePaths';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';

import { db, isFirebaseConfigured, storage } from '../lib/firebase';
import { anomalyAverage, consumedFor, costOfProducts, historyFromJobs, liquidTotals, rejectedBottlesMessage, summarizeBottles } from '../lib/consumption';
import { parseMeasureMode } from '../lib/measure';
import { compressPhoto, deleteLocalPhoto, loadLocalPhoto, savePhotoLocally } from '../lib/jobPhotos';
import { normalizeSearch } from '../lib/search';
import type { AccessCode, Job, JobAnomaly, JobConsumable, JobCost, JobLocation, StockItem } from '../types';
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
  /** Καταναλώσεις του προϊόντος στην τοποθεσία (παλαιότερες → νεότερες), χωρίς την `excludeJobId`. */
  locationHistory: (locationId: string, productId: string, excludeJobId?: string) => number[];
  addLocation: (name: string, address: string) => void;
  setLocationActive: (id: string, active: boolean) => void;
  addJob: (location: JobLocation, worker: Pick<AccessCode, 'id' | 'label'>) => void;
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

const LOCAL_KEY = 'stocktracer_jobs_v1';
const CHANNEL = 'stocktracer_jobs_sync_v1';
// Οι παλαιότερες εργασίες μένουν στη βάση· ο Διαχειριστής φορτώνει τις πιο πρόσφατες.
const ADMIN_JOB_LIMIT = 500;
const ADMIN_BOTTLE_LIMIT = 3000;
// Διαφορετικά προϊόντα ανά batch της «Έναρξης» (τα rules επιτρέπουν 20 αναγνώσεις ανά batch).
const START_BATCH_PRODUCTS = 10;
const REJECTED_TOAST_MS = 8000;

const remoteDb = isFirebaseConfigured ? db : null;
const NO_COSTS: Readonly<Record<string, JobCost>> = {};

interface LocalData {
  locations: JobLocation[];
  jobs: Job[];
  consumables: JobConsumable[];
  jobCosts?: Record<string, JobCost>;
}

const EMPTY: LocalData = { locations: [], jobs: [], consumables: [] };

const readLocal = (): LocalData => {
  if (remoteDb) return EMPTY;
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}') };
  } catch {
    return EMPTY;
  }
};

const newId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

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
    createdAt: millis(d.createdAt) ?? 0,
    checkinAt: millis(d.checkinAt),
    checkoutAt: millis(d.checkoutAt),
    checkoutPhotoUrl: typeof d.checkoutPhotoUrl === 'string' ? d.checkoutPhotoUrl : undefined,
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
  const { items, itemPrices, showToast, trackSave } = useStock();
  const uid = currentUser?.id ?? null;

  const [local, setLocal] = useState<LocalData>(readLocal);
  const localRef = useRef(local);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [locations, setLocations] = useState<JobLocation[]>([]);
  const [remoteJobs, setRemoteJobs] = useState<Job[]>([]);
  const [remoteBottles, setRemoteBottles] = useState<JobConsumable[]>([]);
  const [stats, setStats] = useState<Record<string, Record<string, number[]>>>({});
  const [remoteCosts, setRemoteCosts] = useState<Record<string, JobCost>>({});
  const [loading, setLoading] = useState(Boolean(remoteDb));
  // Μπουκάλια που έβγαλε ο ίδιος ο χρήστης: η εξαφάνισή τους δεν είναι απόρριψη από τον server.
  const removedBottles = useRef<Set<string>>(new Set());

  const commitLocal = useCallback((patch: Partial<LocalData>) => {
    const next = { ...localRef.current, ...patch };
    localRef.current = next;
    setLocal(next);
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
    } catch {
      // storage full or unavailable — keep in-memory state
    }
    channelRef.current?.postMessage(next);
  }, []);

  // Local mode: συγχρονισμός μεταξύ καρτελών.
  useEffect(() => {
    if (remoteDb || typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL);
    channelRef.current = channel;
    channel.onmessage = (event: MessageEvent<LocalData>) => {
      localRef.current = event.data;
      setLocal(event.data);
    };
    return () => channel.close();
  }, []);

  useEffect(() => {
    const firestore = remoteDb;
    if (!firestore) return;
    if (!uid) {
      setLocations([]);
      setRemoteJobs([]);
      setRemoteBottles([]);
      setStats({});
      setLoading(true);
      return;
    }
    const onError = (err: unknown) => console.warn('Jobs sync failed:', err);
    const unconfirmedBottles = new Map<string, string>();
    const jobsRef = dataCollection(firestore, 'jobs');
    const bottlesRef = dataCollection(firestore, 'jobConsumables');
    const unsubs = [
      onSnapshot(dataCollection(firestore, 'locations'), (snap) => setLocations(snap.docs.map(toLocation)), onError),
      onSnapshot(
        dataCollection(firestore, 'locationStats'),
        (snap) =>
          setStats(Object.fromEntries(snap.docs.map((d) => [d.id, (d.get('products') ?? {}) as Record<string, number[]>]))),
        onError
      ),
      // Ο Εργάτης ζητά μόνο τα δικά του (τα rules δεν δίνουν ξένες εργασίες).
      onSnapshot(
        isAdmin ? query(jobsRef, orderBy('createdAt', 'desc'), limit(ADMIN_JOB_LIMIT)) : query(jobsRef, where('workerId', '==', uid)),
        (snap) => {
          setRemoteJobs(snap.docs.map(toJob));
          setLoading(false);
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
          query(dataCollection(firestore, 'jobCosts'), orderBy('checkoutAt', 'desc'), limit(ADMIN_JOB_LIMIT)),
          (snap) => setRemoteCosts(Object.fromEntries(snap.docs.map((d) => [d.id, toJobCost(d)]))),
          onError
        )
      );
    }
    return () => unsubs.forEach((unsub) => unsub());
    // showToast: δεν χρειάζεται νέος listener όταν αλλάζει.
  }, [uid, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const jobs = useMemo(() => [...(remoteDb ? remoteJobs : local.jobs)].sort(byNewest), [remoteJobs, local.jobs]);
  const consumables = remoteDb ? remoteBottles : local.consumables;
  const allLocations = remoteDb ? locations : local.locations;
  const jobCosts = isAdmin ? (remoteDb ? remoteCosts : (local.jobCosts ?? NO_COSTS)) : NO_COSTS;
  const sortedLocations = useMemo(
    () => [...allLocations].sort((a, b) => a.name.localeCompare(b.name, 'el')),
    [allLocations]
  );

  const locationHistory = (locationId: string, productId: string, excludeJobId?: string) =>
    remoteDb
      ? (stats[locationId]?.[productId] ?? [])
      : historyFromJobs(localRef.current.jobs, localRef.current.consumables, locationId, productId, excludeJobId);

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
    if (!remoteDb) {
      const entry: JobLocation = { id: newId('loc'), name, address, active: true, createdAt: Date.now() };
      commitLocal({ locations: [...localRef.current.locations, entry] });
      showToast(label);
      return;
    }
    trackSave(setDoc(doc(dataCollection(remoteDb, 'locations')), { name, address, active: true, createdAt: serverTimestamp() }), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportError,
    });
  };

  const setLocationActive = (id: string, active: boolean) => {
    if (!remoteDb) {
      commitLocal({ locations: localRef.current.locations.map((l) => (l.id === id ? { ...l, active } : l)) });
      return;
    }
    updateDoc(dataDoc(remoteDb, 'locations', id), { active }).catch(reportError);
  };

  const addJob = (location: JobLocation, worker: Pick<AccessCode, 'id' | 'label'>) => {
    const base = {
      locationId: location.id,
      locationName: location.name,
      locationAddress: location.address,
      workerId: worker.id,
      workerName: worker.label,
      status: 'assigned' as const,
    };
    const label = `Η εργασία ανατέθηκε: ${worker.label}`;
    if (!remoteDb) {
      commitLocal({ jobs: [{ ...base, id: newId('job'), createdAt: Date.now() }, ...localRef.current.jobs] });
      showToast(label);
      return;
    }
    trackSave(setDoc(doc(dataCollection(remoteDb, 'jobs')), { ...base, createdAt: serverTimestamp() }), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportError,
    });
  };

  const deleteJob = (id: string) => {
    if (!remoteDb) {
      commitLocal({ jobs: localRef.current.jobs.filter((job) => job.id !== id) });
    } else {
      deleteDoc(dataDoc(remoteDb, 'jobs', id)).catch(reportError);
    }
    showToast('Η εργασία διαγράφηκε');
  };

  // ── Εργάτης ──

  const createProject: JobsContextType['createProject'] = (rawName) => {
    const name = rawName.replace(/\s+/g, ' ').trim().slice(0, 80);
    // Ίδιο όνομα → ίδιο id: δύο εργάτες, έστω χωρίς σύνδεση, δεν φτιάχνουν διπλό έργο.
    const id = `project-${normalizeSearch(name).replace(/\//g, '-')}`;
    const project: JobLocation = { id, name, address: '', active: true, createdAt: Date.now() };
    if (!remoteDb) {
      commitLocal({ locations: [...localRef.current.locations, project] });
      return project;
    }
    setDoc(dataDoc(remoteDb, 'locations', id), {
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

    if (!remoteDb) {
      const now = Date.now();
      const jobId = job?.id ?? newId('job');
      commitLocal({
        jobs: job
          ? localRef.current.jobs.map((j) => (j.id === job.id ? { ...j, status: 'in_progress' as const, checkinAt: now } : j))
          : [{ ...newJob, id: jobId, createdAt: now, checkinAt: now }, ...localRef.current.jobs],
        consumables: [
          ...localRef.current.consumables,
          ...valid.flatMap(({ item, count, size }) =>
            Array.from({ length: count }, () => ({
              ...bottleFields(project.id, item, bottleSize(item, size)),
              jobId,
              id: newId('bottle'),
              createdAt: now,
            }))
          ),
        ],
      });
      return;
    }

    const firestore = remoteDb;
    const jobRef = job ? dataDoc(firestore, 'jobs', job.id) : doc(dataCollection(firestore, 'jobs'));
    // Τα rules διαβάζουν κάθε προϊόν, με όριο αναγνώσεων ανά batch: η εργασία μπαίνει στο πρώτο.
    const commits: Array<Promise<void>> = [];
    for (let start = 0; start < valid.length; start += START_BATCH_PRODUCTS) {
      const batch = writeBatch(firestore);
      if (start === 0 && !job) {
        batch.set(jobRef, { ...newJob, createdAt: serverTimestamp(), checkinAt: serverTimestamp(), updatedAt: serverTimestamp() });
      } else if (start === 0) {
        batch.update(jobRef, { status: 'in_progress', checkinAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      valid.slice(start, start + START_BATCH_PRODUCTS).forEach(({ item, count, size }) => {
        for (let n = 0; n < count; n += 1) {
          batch.set(doc(dataCollection(firestore, 'jobConsumables')), {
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
    if (!remoteDb) {
      commitLocal({
        consumables: [
          ...localRef.current.consumables,
          { ...bottleFields(job.locationId, item, packageSize), jobId: job.id, id: newId('bottle'), createdAt: Date.now() },
        ],
      });
      return;
    }
    addDoc(dataCollection(remoteDb, 'jobConsumables'), {
      ...bottleFields(job.locationId, item, packageSize),
      jobId: job.id,
      createdAt: serverTimestamp(),
    }).catch(reportBottleError);
  };

  const removeBottle: JobsContextType['removeBottle'] = (bottle) => {
    if (!remoteDb) {
      commitLocal({ consumables: localRef.current.consumables.filter((b) => b.id !== bottle.id) });
      return;
    }
    removedBottles.current.add(bottle.id);
    deleteDoc(dataDoc(remoteDb, 'jobConsumables', bottle.id)).catch(reportError);
  };

  const setRemaining: JobsContextType['setRemaining'] = (bottle, remainingFraction) => {
    const consumed = consumedFor(bottle, remainingFraction);
    if (!remoteDb) {
      commitLocal({
        consumables: localRef.current.consumables.map((b) =>
          b.id === bottle.id ? { ...b, remainingFraction, consumedAmount: consumed } : b
        ),
      });
      return;
    }
    updateDoc(dataDoc(remoteDb, 'jobConsumables', bottle.id), {
      remainingFraction,
      consumedAmount: consumed,
      updatedAt: serverTimestamp(),
    }).catch(reportError);
  };

  // Ανέβασμα από τη συσκευή. Αν αποτύχει, η φωτογραφία μένει τοπικά και ξαναδοκιμάζει.
  const uploading = useRef<Set<string>>(new Set());
  const uploadPhoto = useCallback(async (jobId: string, ownerId: string) => {
    if (!remoteDb || !storage || uploading.current.has(jobId) || !navigator.onLine) return;
    uploading.current.add(jobId);
    try {
      const photo = await loadLocalPhoto(jobId);
      if (!photo) return;
      const target = storageRef(storage, `jobPhotos/${ownerId}/${jobId}/checkout.jpg`);
      await uploadBytes(target, photo, { contentType: photo.type || 'image/jpeg' });
      const url = await getDownloadURL(target);
      await updateDoc(dataDoc(remoteDb, 'jobs', jobId), { checkoutPhotoUrl: url, photoPending: false, updatedAt: serverTimestamp() });
      await deleteLocalPhoto(jobId);
    } catch (err) {
      console.warn('Photo upload failed, will retry:', err);
    } finally {
      uploading.current.delete(jobId);
    }
  }, []);

  const saveCheckoutPhoto: JobsContextType['saveCheckoutPhoto'] = async (job, file) => {
    await savePhotoLocally(job.id, await compressPhoto(file));
    if (!remoteDb) {
      // Local mode: η φωτογραφία μένει στη συσκευή («local» = δες στο IndexedDB).
      commitLocal({ jobs: localRef.current.jobs.map((j) => (j.id === job.id ? { ...j, checkoutPhotoUrl: 'local' } : j)) });
      return;
    }
    // Χωρίς await: εκτός σύνδεσης η υπόσχεση δεν ολοκληρώνεται, και η φωτογραφία είναι ήδη στη συσκευή.
    updateDoc(dataDoc(remoteDb, 'jobs', job.id), { photoPending: true, updatedAt: serverTimestamp() }).catch(reportError);
    void uploadPhoto(job.id, job.workerId);
  };

  // Όσες φωτογραφίες περιμένουν: με το άνοιγμα της εφαρμογής και όταν επανέλθει η σύνδεση.
  useEffect(() => {
    if (!remoteDb || !uid) return;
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
    if (!remoteDb) {
      // Χωρίς server, τα σύνολα και την ανωμαλία τα υπολογίζει η συσκευή.
      const anomalies = liquidTotals(summarizeBottles(localRef.current.consumables.filter((b) => b.jobId === job.id))).flatMap((total) => {
        const average = anomalyAverage(total.consumed, locationHistory(job.locationId, total.productId, job.id));
        return average === null
          ? []
          : [{ productId: total.productId, productName: total.productName, consumed: total.consumed, average }];
      });
      const now = Date.now();
      const totals = summarizeBottles(localRef.current.consumables.filter((b) => b.jobId === job.id));
      const sizes = Object.fromEntries(items.map((item) => [item.id, item.packageSizeMl]));
      commitLocal({
        jobs: localRef.current.jobs.map((j) =>
          j.id === job.id
            ? { ...j, status: 'submitted', checkoutAt: now, workerNote: workerNote || undefined, anomalies, anomaly: anomalies.length > 0 }
            : j
        ),
        jobCosts: {
          ...localRef.current.jobCosts,
          [job.id]: {
            jobId: job.id,
            workerId: job.workerId,
            workerName: job.workerName,
            locationId: job.locationId,
            locationName: job.locationName,
            checkoutAt: now,
            ...costOfProducts(totals, itemPrices, sizes),
          },
        },
      });
      showToast(label);
      return;
    }
    trackSave(
      updateDoc(dataDoc(remoteDb, 'jobs', job.id), {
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
        locationHistory,
        addLocation,
        setLocationActive,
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
