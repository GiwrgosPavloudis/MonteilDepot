import React, { createContext, useContext, useEffect, useMemo, useState, useRef, useCallback } from 'react';
import {
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  deleteField,
  addDoc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch,
  Timestamp,
  setDoc,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import type { WriteBatch } from 'firebase/firestore';
import { dataCollection, dataDoc } from '../lib/firestorePaths';
import { FirebaseError } from 'firebase/app';
import { db, isFirebaseConfigured } from '../lib/firebase';
import type { StockItem, StockMovement, StockStatus, MovementType, FilterState, NewStockItem } from '../types';
import { sortCategories } from '../lib/categories';
import {
  FAULT_DESCRIPTION_MAX,
  FAULT_DESCRIPTION_MIN,
  hasOpenFault,
  inferKind,
  isOrdered,
  isShortage,
  parseKind,
  parseStockStatus,
  REPORT_LABEL,
} from '../lib/stockStatus';
import { FAVORITES_CATEGORY, normalizeSearch } from '../lib/search';
import { parseMeasureMode } from '../lib/measure';
import type { ImportDraft, ImportUpdate } from '../lib/importFile';
import { useAuth } from './AuthContext';

/**
 * `ok`: έγινε (πράσινο ✓). `pending`: δεν έχει αποθηκευτεί ακόμη (π.χ. χωρίς σύνδεση).
 * `info`: τίποτα δεν άλλαξε (π.χ. «Έχει ήδη δηλωθεί»). `error`: απέτυχε.
 * Μόνο το `ok` δείχνει επιτυχία.
 */
export type ToastTone = 'ok' | 'pending' | 'info' | 'error';

export interface ToastAlert {
  id: string;
  message: string;
  tone: ToastTone;
  /** Κουμπί μέσα στο toast, π.χ. «Αναίρεση». */
  action?: { label: string; onClick: () => void };
}

interface ToastOptions {
  action?: ToastAlert['action'];
  durationMs?: number;
  tone?: ToastTone;
}

const TOAST_DURATION_MS = 2500;
// Πόσο μένει διαθέσιμη η «Αναίρεση» μιας αναφοράς.
const UNDO_DURATION_MS = 5000;
// Αν ο server δεν επιβεβαιώσει μια εγγραφή σε τόσο χρόνο, λέμε ότι θα αποθηκευτεί αργότερα.
const SAVE_TIMEOUT_MS = 4000;

interface StockContextType {
  items: StockItem[];
  movements: StockMovement[];
  categories: string[];
  /** Υπάρχουν είδη σε πάνω από μία τοποθεσία — μόνο τότε δείχνουμε/ζητάμε τοποθεσία. */
  showLocations: boolean;
  loading: boolean;
  filters: FilterState;
  setFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  toasts: ToastAlert[];
  dismissToast: (id: string) => void;
  showToast: (message: string, options?: ToastOptions) => void;
  /** Επιτυχία μόνο όταν επιβεβαιώσει ο server· αλλιώς «θα αποθηκευτεί όταν επανέλθει η σύνδεση». */
  trackSave: (
    commit: Promise<void>,
    label: string,
    handlers: {
      action?: ToastAlert['action'];
      onSaved: (wasDelayed: boolean) => void;
      onError: (err: unknown) => void;
    }
  ) => void;
  addItem: (item: NewStockItem) => Promise<string | null>;
  importItems: (drafts: ImportDraft[], replace?: boolean, updates?: ImportUpdate[]) => Promise<number>;
  /** Τιμές χωρίς ΦΠΑ ανά είδος (€). Μόνο για Διαχειριστή: για Εργάτη είναι πάντα κενές. */
  itemPrices: Readonly<Record<string, number>>;
  /** Χωρίς τιμή (undefined) σβήνει την τιμή του είδους. */
  setItemPrice: (id: string, price: number | undefined) => Promise<void>;
  updateItem: (id: string, updates: Partial<StockItem>) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  /** Μαζική διαγραφή· το ιστορικό κινήσεων κρατιέται, όπως και στη διαγραφή ενός είδους. */
  deleteItems: (ids: string[]) => Promise<boolean>;
  adjustQuantity: (id: string, delta: number) => void;
  /**
   * Αναφορά κατάστασης από τη λίστα («Λίγο έμεινε» / «Τελείωσε»): αποθηκεύεται αμέσως,
   * γράφεται στο Ιστορικό και δείχνει toast με «Αναίρεση» για 5 δευτερόλεπτα.
   */
  reportStatus: (id: string, status: 'low' | 'out') => void;
  /** «Παραγγέλθηκε» για ένα ή πολλά είδη (μόνο Διαχειριστής). `quantity` = ποσότητα παραγγελίας. */
  markOrdered: (orders: Array<{ id: string; quantity: number }>) => void;
  /**
   * «Παρελήφθη»: η κατάσταση γυρίζει σε «καμία» και το είδος φεύγει από τη λίστα παραγγελίας.
   * `closedPackages` (προαιρετικό): πόσες κλειστές συσκευασίες υπάρχουν τώρα στην αποθήκη.
   */
  markReceived: (id: string, closedPackages: number | null) => void;
  /** «Αναφορά βλάβης» μηχανήματος (όλοι οι ρόλοι). Η περιγραφή είναι υποχρεωτική. */
  reportFault: (id: string, description: string) => void;
  /** «Επισκευάστηκε»: κλείνει την ανοιχτή βλάβη (μόνο Διαχειριστής). */
  markRepaired: (id: string) => void;
  /** «Ακύρωση αναφοράς» (μόνο Διαχειριστής): οποιαδήποτε αναφορά → «καμία», με κίνηση στο Ιστορικό. */
  cancelReport: (id: string) => void;
  /**
   * Αφαίρεση από τη λίστα «Προς παραγγελία» (μόνο Διαχειριστής): κατάσταση → «καμία», χωρίς
   * διαγραφή του είδους, με «Αναίρεση» 5" που επαναφέρει όλα μαζί. `quantity` = ποσότητα παραγγελίας.
   */
  removeFromOrder: (orders: Array<{ id: string; quantity: number }>) => void;
  /** Ποσότητες παραγγελίας που έγραψε ο Διαχειριστής (ανά είδος, για όλη τη συνεδρία). */
  orderQuantities: Readonly<Record<string, number>>;
  setOrderQuantity: (id: string, quantity: number) => void;
  /** Τα «Συχνά» του τρέχοντος χρήστη (ids ειδών) — αποθηκεύονται στον λογαριασμό του. */
  favorites: ReadonlySet<string>;
  toggleFavorite: (id: string) => void;
  setExactQuantity: (id: string, exact: number, note?: string) => Promise<void>;
  getMovementsForItem: (itemId: string) => StockMovement[];
}

type Timer = ReturnType<typeof setTimeout>;

/** Ό,τι χρειάζεται η «Αναίρεση» μιας αφαίρεσης από την παραγγελία. */
interface RemovedFromOrder {
  itemId: string;
  movementId: string;
  previous: { status: StockStatus; statusBy?: string; statusAt?: number; statusReportId?: string };
}

const defaultFilters: FilterState = {
  search: '',
  category: 'all',
  status: 'all',
};

const StockContext = createContext<StockContextType | undefined>(undefined);

// v4: πεδίο `status`. Τα είδη του v3 μεταφέρονται μία φορά με κατάσταση `none`.
const LOCAL_STORAGE_ITEMS_KEY = 'stocktracer_items_v4';
const LEGACY_ITEMS_KEY_V3 = 'stocktracer_items_v3';
const LOCAL_STORAGE_MOVEMENTS_KEY = 'stocktracer_movements_v3';
const LOCAL_STORAGE_PRICES_KEY = 'stocktracer_item_prices_v1';
const NO_PRICES: Readonly<Record<string, number>> = {};

const readLocalPrices = (): Record<string, number> => {
  if (remoteDb) return {};
  try {
    return JSON.parse(localStorage.getItem(LOCAL_STORAGE_PRICES_KEY) || '{}') as Record<string, number>;
  } catch {
    return {};
  }
};

/** Τα πεδία του εγγράφου: η τιμή γράφεται μόνο στο `itemPrices`. */
const toItemFields = (draft: ImportDraft): NewStockItem => {
  const fields: ImportDraft = { ...draft };
  delete fields.price;
  delete fields.sizeFromKg;
  return fields;
};
// + id χρήστη: τα «Συχνά» είναι ανά λογαριασμό, όχι ανά συσκευή.
const LOCAL_STORAGE_FAVORITES_PREFIX = 'stocktracer_favorites_v1_';

// Όριο εγγραφών ανά writeBatch της Firestore.
const BATCH_LIMIT = 500;

const remoteDb = isFirebaseConfigured ? db : null;

export const StockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isAdmin } = useAuth();
  const [items, setItems] = useState<StockItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [toasts, setToasts] = useState<ToastAlert[]>([]);

  // Πάντα η τελευταία τιμή του state. Τα timeouts του debounce τρέχουν αργότερα
  // από το render που τα δημιούργησε, οπότε δεν πρέπει να διαβάζουν από closure.
  const itemsRef = useRef<StockItem[]>([]);
  const movementsRef = useRef<StockMovement[]>([]);

  // Οι κατηγορίες προκύπτουν από τα είδη, ώστε να ενημερώνονται αυτόματα
  // μετά από προσθήκη είδους ή εισαγωγή αρχείου.
  const categories = useMemo(() => sortCategories(items.map((item) => item.category)), [items]);

  // Η τοποθεσία εμφανίζεται (φόρμες, CSV παραγγελίας, πρότυπο εισαγωγής) μόνο όταν τα είδη έχουν
  // πάνω από μία· αλλιώς κρύβεται και τα νέα είδη παίρνουν την προεπιλογή. Το πεδίο μένει στη βάση.
  const showLocations = useMemo(
    () => new Set(items.map((item) => normalizeSearch(item.location)).filter(Boolean)).size > 1,
    [items]
  );

  // Track pending 600ms Firestore debounced writes per item to ensure 0ms optimistic UI and prevent stale snapshot flicker
  const pendingItemWrites = useRef<Map<string, {
    timeout: Timer | null;
    targetQty: number;
    initialQtyBefore: number;
    itemName: string;
  }>>(new Map());

  // Track 10-second movement debounce: key = `${userId}_${itemId}`
  const pendingDebounces = useRef<Map<string, {
    timeout: Timer;
    movementId: string;
    itemId: string;
    itemName: string;
    initialQtyBefore: number;
    currentQtyAfter: number;
    userId: string;
    userDisplayName: string;
    startedAt: number;
  }>>(new Map());

  // BroadcastChannel for cross-tab sync in local mode
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Είδη της Firestore για τα οποία έχει σταλεί ήδη το migration της κατάστασης.
  const statusMigrated = useRef<Set<string>>(new Set());

  const commitItems = (next: StockItem[]) => {
    itemsRef.current = next;
    setItems(next);
  };

  const commitMovements = (next: StockMovement[]) => {
    movementsRef.current = next;
    setMovements(next);
  };

  const showToast = useCallback((message: string, options: ToastOptions = {}) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const { action, durationMs = TOAST_DURATION_MS, tone = 'ok' } = options;
    // Μόνο μία «Αναίρεση» τη φορά: αφορά πάντα την τελευταία ενέργεια.
    setToasts((prev) => [...(action ? prev.filter((t) => !t.action) : prev), { id, message, tone, action }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const reportWriteError = (err: unknown) => {
    console.warn('Firestore write failed:', err);
    showToast('Η αποθήκευση απέτυχε. Ελέγξτε τη σύνδεση.', { tone: 'error' });
  };

  // Multi-tab BroadcastChannel listener
  useEffect(() => {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      const channel = new BroadcastChannel('stocktracer_sync_v2');
      channelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'SYNC') {
          if (event.data.items) {
            // Merge incoming items, preserving any locally pending optimistic quantities
            commitItems(
              event.data.items.map((raw: StockItem) => {
                const incoming = {
                  ...raw,
                  status: parseStockStatus(raw.status),
                  kind: parseKind(raw.kind, raw.category),
                };
                const pending = pendingItemWrites.current.get(incoming.id);
                if (pending) {
                  return { ...incoming, quantity: pending.targetQty };
                }
                return incoming;
              })
            );
          }
          if (event.data.movements) commitMovements(event.data.movements);
        }
      };

      return () => {
        channel.close();
      };
    }
  }, []);

  // Load initial data & Realtime Firestore Listeners
  // Στη Firestore τα rules επιτρέπουν ανάγνωση μόνο σε συνδεδεμένους, οπότε οι
  // listeners ξεκινούν με τη σύνδεση και σταματούν με την αποσύνδεση.
  const sessionId = currentUser?.id ?? null;

  // ── «Συχνά» του χρήστη ──
  // Firestore: userPrefs/{uid} { favorites: string[] } (μόνο ο ίδιος, βλ. firestore.rules).
  // Local mode: localStorage ανά χρήστη.
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(() => new Set());
  const [favoritesLoaded, setFavoritesLoaded] = useState(false);
  // Για ποια σύνδεση έχει ήδη επιλεγεί το αρχικό φίλτρο («Συχνά» ή «Όλα»).
  const initialFilterSession = useRef<string | null>(null);
  const favoritesKey = (userId: string) => `${LOCAL_STORAGE_FAVORITES_PREFIX}${userId}`;

  useEffect(() => {
    setFavorites(new Set());
    setFavoritesLoaded(false);
    // Κάθε σύνδεση ξεκινά με καθαρά φίλτρα· το αρχικό φίλτρο το διαλέγει το επόμενο effect.
    setFilters(defaultFilters);
    initialFilterSession.current = null;
    if (!sessionId) return;

    if (remoteDb) {
      return onSnapshot(
        dataDoc(remoteDb, 'userPrefs', sessionId),
        (snap) => {
          const list: unknown = snap.get('favorites');
          setFavorites(
            new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [])
          );
          setFavoritesLoaded(true);
        },
        (err) => {
          console.warn('Favorites sync failed:', err);
          setFavoritesLoaded(true);
        }
      );
    }

    try {
      const saved: unknown = JSON.parse(localStorage.getItem(favoritesKey(sessionId)) || '[]');
      setFavorites(new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []));
    } catch {
      // κατεστραμμένα δεδομένα — ξεκινάμε χωρίς «Συχνά»
    }
    setFavoritesLoaded(true);
  }, [sessionId]);

  // Το Απόθεμα ανοίγει στα «Συχνά» αν ο χρήστης έχει (υπαρκτά) συχνά είδη, αλλιώς στα «Όλα».
  // Αποφασίζεται μία φορά ανά σύνδεση, όταν έχουν φορτώσει και τα είδη και τα «Συχνά».
  useEffect(() => {
    if (!sessionId || !favoritesLoaded || loading) return;
    if (initialFilterSession.current === sessionId) return;
    initialFilterSession.current = sessionId;
    const hasFavorites = itemsRef.current.some((item) => favorites.has(item.id));
    setFilters((prev) => ({ ...prev, category: hasFavorites ? FAVORITES_CATEGORY : 'all' }));
  }, [sessionId, favoritesLoaded, loading, favorites]);

  const toggleFavorite = (id: string) => {
    if (!sessionId) return;
    const adding = !favorites.has(id);
    const next = new Set(favorites);
    if (adding) next.add(id);
    else next.delete(id);
    setFavorites(next);

    if (remoteDb) {
      // arrayUnion/arrayRemove: δύο συσκευές του ίδιου χρήστη δεν σβήνουν η μία τις αλλαγές της άλλης.
      setDoc(
        dataDoc(remoteDb, 'userPrefs', sessionId),
        { favorites: adding ? arrayUnion(id) : arrayRemove(id) },
        { merge: true }
      ).catch(reportWriteError);
    } else {
      try {
        localStorage.setItem(favoritesKey(sessionId), JSON.stringify(Array.from(next)));
      } catch {
        // storage full or unavailable — μένει μόνο στη μνήμη
      }
    }
  };

  useEffect(() => {
    if (remoteDb) {
      if (!sessionId) {
        commitItems([]);
        commitMovements([]);
        setLoading(true);
        return;
      }

      const handleListenError = (err: unknown) => {
        console.warn('Firestore listen failed:', err);
        setLoading(false);
        showToast('Δεν ήταν δυνατή η φόρτωση δεδομένων. Δοκιμάστε ξανά.', { tone: 'error' });
      };

      // Migration: είδη από πριν υπάρξει το πεδίο `status` παίρνουν `none` — ανεξάρτητα
      // από την ποσότητά τους. Γράφεται μόνο το πεδίο, ώστε να μην αλλάξει η «τελευταία
      // αλλαγή» του είδους. Κάθε είδος στέλνεται μία φορά ανά συνεδρία.
      const firestore = remoteDb;
      const migrateStatus = (ids: string[]) => {
        const pending = ids.filter((id) => !statusMigrated.current.has(id));
        if (pending.length === 0) return;
        pending.forEach((id) => statusMigrated.current.add(id));
        void (async () => {
          try {
            for (let start = 0; start < pending.length; start += BATCH_LIMIT) {
              const batch = writeBatch(firestore);
              pending
                .slice(start, start + BATCH_LIMIT)
                .forEach((id) => batch.update(dataDoc(firestore, 'items', id), { status: 'none' }));
              await batch.commit();
            }
          } catch (err) {
            pending.forEach((id) => statusMigrated.current.delete(id));
            console.warn('Status migration failed:', err);
          }
        })();
      };

      // includeMetadataChanges: ειδοποίηση και όταν μια αλλαγή μας φτάσει στον server
      // (hasPendingWrites true → false), για την ένδειξη «Δεν έχει αποθηκευτεί ακόμη».
      const unsubItems = onSnapshot(dataCollection(remoteDb, 'items'), { includeMetadataChanges: true }, (snap) => {
        const loaded: StockItem[] = [];
        const needsStatus: string[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const id = docSnap.id;
          // Protect locally pending optimistic quantity from being overwritten by stale snapshot
          const pending = pendingItemWrites.current.get(id);
          const quantity = pending ? pending.targetQty : Number(d.quantity || 0);

          // Προεπιλογές για ελλιπή έγγραφα (παλιά δεδομένα ή χειροκίνητη αλλαγή στη βάση):
          // ένα κακό είδος δεν πρέπει να ρίχνει ολόκληρη την εφαρμογή.
          loaded.push({
            id,
            name: typeof d.name === 'string' && d.name.trim() ? d.name : 'Χωρίς όνομα',
            description: d.description || '',
            category: typeof d.category === 'string' && d.category.trim() ? d.category : 'Άλλο',
            unit: typeof d.unit === 'string' && d.unit.trim() ? d.unit : 'τεμ.',
            quantity,
            minQuantity: Number(d.minQuantity || 0),
            location: typeof d.location === 'string' ? d.location : '',
            supplier: d.supplier || '',
            updatedAt: d.updatedAt?.toMillis ? d.updatedAt.toMillis() : (d.updatedAt || Date.now()),
            updatedBy: d.updatedBy || '',
            status: parseStockStatus(d.status),
            statusBy: typeof d.statusBy === 'string' ? d.statusBy : undefined,
            statusAt: d.statusAt?.toMillis ? d.statusAt.toMillis() : (typeof d.statusAt === 'number' ? d.statusAt : undefined),
            statusReportId: typeof d.statusReportId === 'string' ? d.statusReportId : undefined,
            orderedBy: typeof d.orderedBy === 'string' ? d.orderedBy : undefined,
            orderedAt: d.orderedAt?.toMillis ? d.orderedAt.toMillis() : (typeof d.orderedAt === 'number' ? d.orderedAt : undefined),
            kind: parseKind(d.kind, d.category),
            packageSizeMl: typeof d.packageSizeMl === 'number' ? d.packageSizeMl : undefined,
            usageActive: d.usageActive === true,
            measureMode: parseMeasureMode(d.measureMode),
            faultDescription: typeof d.faultDescription === 'string' ? d.faultDescription : undefined,
            faultBy: typeof d.faultBy === 'string' ? d.faultBy : undefined,
            faultAt: d.faultAt?.toMillis ? d.faultAt.toMillis() : (typeof d.faultAt === 'number' ? d.faultAt : undefined),
            faultReportId: typeof d.faultReportId === 'string' ? d.faultReportId : undefined,
            pending: docSnap.metadata.hasPendingWrites,
          });
          if (d.status !== 'none' && d.status !== 'low' && d.status !== 'out') {
            needsStatus.push(id);
          }
        });
        commitItems(loaded);
        setLoading(false);
        // Μόνο ο Διαχειριστής: τα rules δεν επιτρέπουν σε Εργάτη αλλαγή κατάστασης χωρίς αναφορά.
        if (isAdmin) migrateStatus(needsStatus);
      }, handleListenError);

      // Το Ιστορικό το διαβάζει μόνο ο Διαχειριστής (firestore.rules)· ο Εργάτης δεν
      // κάνει καν το αίτημα, ώστε να μη βλέπει σφάλμα δικαιωμάτων.
      if (!isAdmin) {
        commitMovements([]);
        return () => unsubItems();
      }

      const q = query(dataCollection(remoteDb, 'movements'), orderBy('timestamp', 'desc'), limit(150));
      const unsubMovs = onSnapshot(q, (snap) => {
        const loaded: StockMovement[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          loaded.push({
            id: docSnap.id,
            itemId: d.itemId,
            itemName: d.itemName,
            type: d.type,
            amount: Number(d.amount || 0),
            quantityBefore: Number(d.quantityBefore || 0),
            quantityAfter: Number(d.quantityAfter || 0),
            note: d.note || '',
            userId: d.userId,
            userDisplayName: d.userDisplayName || 'Χρήστης',
            timestamp: d.timestamp?.toMillis ? d.timestamp.toMillis() : (d.timestamp || Date.now()),
            ...(d.type === 'αναφορά' || d.type === 'ακύρωση' || d.type === 'αφαίρεση'
              ? {
                  status: parseStockStatus(d.status),
                  previousStatus: parseStockStatus(d.previousStatus),
                  undone: d.undone === true,
                }
              : {}),
          });
        });
        commitMovements(loaded);
      }, handleListenError);

      return () => {
        unsubItems();
        unsubMovs();
      };
    } else {
      loadLocalData();
    }
  }, [sessionId, isAdmin]);

  const loadLocalData = () => {
    try {
      const savedItems = localStorage.getItem(LOCAL_STORAGE_ITEMS_KEY);
      const savedMovs = localStorage.getItem(LOCAL_STORAGE_MOVEMENTS_KEY);

      // Ξεκινάμε πάντα με άδεια αποθήκη — κανένα demo/seed δεδομένο.
      let loadedItems: StockItem[];
      if (savedItems) {
        loadedItems = (JSON.parse(savedItems) as StockItem[]).map((item) => ({
          ...item,
          status: parseStockStatus(item.status),
          kind: parseKind(item.kind, item.category),
        }));
      } else {
        // Migration v3 → v4: όλα τα υπάρχοντα είδη ξεκινούν χωρίς κατάσταση,
        // ακόμη κι αν έχουν ποσότητα 0.
        const legacy = localStorage.getItem(LEGACY_ITEMS_KEY_V3);
        loadedItems = legacy
          ? (JSON.parse(legacy) as Omit<StockItem, 'status' | 'kind'>[]).map((item) => ({
              ...item,
              status: 'none',
              kind: inferKind(item.category),
            }))
          : [];
        if (legacy) {
          localStorage.setItem(LOCAL_STORAGE_ITEMS_KEY, JSON.stringify(loadedItems));
          localStorage.removeItem(LEGACY_ITEMS_KEY_V3);
        }
      }

      commitItems(loadedItems);
      commitMovements(savedMovs ? JSON.parse(savedMovs) : []);
    } catch {
      commitItems([]);
      commitMovements([]);
    } finally {
      setLoading(false);
    }
  };

  // Local mode: γράφει την τρέχουσα κατάσταση στο localStorage και στις άλλες καρτέλες.
  // Τιμές: μόνο ο Διαχειριστής έχει listener, και τα rules απορρίπτουν κάθε άλλον.
  const [allPrices, setAllPrices] = useState<Record<string, number>>(readLocalPrices);
  const pricesRef = useRef(allPrices);
  const itemPrices = isAdmin ? allPrices : NO_PRICES;

  const commitPrices = (next: Record<string, number>) => {
    pricesRef.current = next;
    setAllPrices(next);
    if (remoteDb) return;
    try {
      localStorage.setItem(LOCAL_STORAGE_PRICES_KEY, JSON.stringify(next));
    } catch {
      // storage full or unavailable — keep in-memory state
    }
  };

  useEffect(() => {
    if (!remoteDb || !sessionId || !isAdmin) return;
    return onSnapshot(
      dataCollection(remoteDb, 'itemPrices'),
      (snap) => {
        const next = Object.fromEntries(
          snap.docs.flatMap((priceDoc) => {
            const price: unknown = priceDoc.get('price');
            return typeof price === 'number' ? [[priceDoc.id, price]] : [];
          })
        );
        pricesRef.current = next;
        setAllPrices(next);
      },
      (err) => console.warn('Item prices sync failed:', err)
    );
  }, [sessionId, isAdmin]);

  const setItemPrice: StockContextType['setItemPrice'] = async (id, price) => {
    if (price === pricesRef.current[id]) return;
    const others = Object.fromEntries(Object.entries(pricesRef.current).filter(([key]) => key !== id));
    commitPrices(price === undefined ? others : { ...others, [id]: price });
    if (!remoteDb) return;
    const priceRef = dataDoc(remoteDb, 'itemPrices', id);
    try {
      if (price === undefined) await deleteDoc(priceRef);
      else await setDoc(priceRef, { price, updatedAt: serverTimestamp(), updatedBy: currentUser?.label || 'Προσωπικό' });
    } catch (err) {
      reportWriteError(err);
    }
  };

  /** Μαζί με το είδος φεύγει και η τιμή του. */
  const clearPrices = (ids: string[]) => {
    const present = ids.filter((id) => id in pricesRef.current);
    if (present.length === 0) return;
    const removing = new Set(present);
    commitPrices(Object.fromEntries(Object.entries(pricesRef.current).filter(([id]) => !removing.has(id))));
    const firestore = remoteDb;
    if (!firestore) return;
    for (let start = 0; start < present.length; start += BATCH_LIMIT) {
      const batch = writeBatch(firestore);
      present.slice(start, start + BATCH_LIMIT).forEach((id) => batch.delete(dataDoc(firestore, 'itemPrices', id)));
      batch.commit().catch((err) => console.warn('Item price delete failed:', err));
    }
  };

  const persistLocal = () => {
    if (remoteDb) return;
    try {
      localStorage.setItem(LOCAL_STORAGE_ITEMS_KEY, JSON.stringify(itemsRef.current));
      localStorage.setItem(LOCAL_STORAGE_MOVEMENTS_KEY, JSON.stringify(movementsRef.current));
    } catch {
      // storage full or unavailable — keep in-memory state
    }
    channelRef.current?.postMessage({
      type: 'SYNC',
      items: itemsRef.current,
      movements: movementsRef.current,
    });
  };

  // Record or Merge Movement (10-second debounce for consecutive clicks)
  const commitMovementDebounced = (
    itemId: string,
    itemName: string,
    quantityBefore: number,
    quantityAfter: number,
    isManualExact: boolean = false,
    manualNote?: string
  ) => {
    const userId = currentUser?.id || 'user-default';
    const userDisplayName = currentUser?.label || 'Προσωπικό';
    const key = `${userId}_${itemId}`;

    if (isManualExact) {
      const diff = quantityAfter - quantityBefore;
      const type: MovementType = 'διόρθωση';
      const newMov: StockMovement = {
        id: `mov-${Date.now()}`,
        itemId,
        itemName,
        type,
        amount: Math.abs(diff),
        quantityBefore,
        quantityAfter,
        note: manualNote || undefined,
        userId,
        userDisplayName,
        timestamp: Date.now(),
      };

      commitMovements([newMov, ...movementsRef.current]);
      persistLocal();

      if (remoteDb) {
        addDoc(dataCollection(remoteDb, 'movements'), {
          ...newMov,
          timestamp: serverTimestamp(),
        }).catch(reportWriteError);
      }
      return;
    }

    const existing = pendingDebounces.current.get(key);

    if (existing) {
      clearTimeout(existing.timeout);
      existing.currentQtyAfter = quantityAfter;

      // Η συγχωνευμένη κίνηση ξαναγράφεται στην κορυφή. Αν το καθαρό αποτέλεσμα
      // είναι 0 αφαιρείται, αλλά επανέρχεται αν ακολουθήσουν κι άλλα πατήματα.
      const netDiff = existing.currentQtyAfter - existing.initialQtyBefore;
      const rest = movementsRef.current.filter((m) => m.id !== existing.movementId);
      if (netDiff === 0) {
        commitMovements(rest);
      } else {
        const merged: StockMovement = {
          id: existing.movementId,
          itemId,
          itemName,
          type: netDiff > 0 ? 'προσθήκη' : 'χρήση',
          amount: Math.abs(netDiff),
          quantityBefore: existing.initialQtyBefore,
          quantityAfter: existing.currentQtyAfter,
          userId: existing.userId,
          userDisplayName: existing.userDisplayName,
          timestamp: Date.now(),
        };
        commitMovements([merged, ...rest]);
      }
      persistLocal();

      existing.timeout = setTimeout(() => {
        finalizeDebounce(key);
      }, 10000);
    } else {
      const netDiff = quantityAfter - quantityBefore;
      if (netDiff === 0) return;

      const movementId = `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
      const movType: MovementType = netDiff > 0 ? 'προσθήκη' : 'χρήση';

      const newMov: StockMovement = {
        id: movementId,
        itemId,
        itemName,
        type: movType,
        amount: Math.abs(netDiff),
        quantityBefore,
        quantityAfter,
        userId,
        userDisplayName,
        timestamp: Date.now(),
      };

      commitMovements([newMov, ...movementsRef.current]);
      persistLocal();

      const entry = {
        timeout: setTimeout(() => finalizeDebounce(key), 10000),
        movementId,
        itemId,
        itemName,
        initialQtyBefore: quantityBefore,
        currentQtyAfter: quantityAfter,
        userId,
        userDisplayName,
        startedAt: Date.now(),
      };

      pendingDebounces.current.set(key, entry);
    }
  };

  const finalizeDebounce = async (key: string) => {
    const entry = pendingDebounces.current.get(key);
    if (!entry) return;
    pendingDebounces.current.delete(key);

    const netDiff = entry.currentQtyAfter - entry.initialQtyBefore;
    if (netDiff === 0) return;

    if (remoteDb) {
      const movType: MovementType = netDiff > 0 ? 'προσθήκη' : 'χρήση';
      try {
        await addDoc(dataCollection(remoteDb, 'movements'), {
          itemId: entry.itemId,
          itemName: entry.itemName,
          type: movType,
          amount: Math.abs(netDiff),
          quantityBefore: entry.initialQtyBefore,
          quantityAfter: entry.currentQtyAfter,
          userId: entry.userId,
          userDisplayName: entry.userDisplayName,
          timestamp: serverTimestamp(),
        });
      } catch (err) {
        reportWriteError(err);
      }
    }
  };

  // Ακυρώνει την εκκρεμή εγγραφή ποσότητας ενός είδους. Επιστρέφει την εγγραφή
  // ώστε ο καλών να αποφασίσει αν θα καταγράψει την κίνηση.
  const cancelPendingItemWrite = (id: string) => {
    const pending = pendingItemWrites.current.get(id);
    if (!pending) return null;
    if (pending.timeout) clearTimeout(pending.timeout);
    pendingItemWrites.current.delete(id);
    return pending;
  };

  // Instant optimistic update with 600ms debounce to Firestore
  const adjustQuantity = (id: string, delta: number) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item) return;

    const currentQty = item.quantity;
    const newQuantity = Math.max(0, currentQty + delta);
    if (newQuantity === currentQty) return;

    const updatedBy = currentUser?.label || 'Προσωπικό';
    const now = Date.now();

    // 1. INSTANT OPTIMISTIC LOCAL STATE UPDATE (0ms)
    commitItems(
      itemsRef.current.map((it) =>
        it.id === id ? { ...it, quantity: newQuantity, updatedAt: now, updatedBy } : it
      )
    );

    // Sync immediately across tabs for instant multi-tab live sync
    persistLocal();

    // 2. 600ms DEBOUNCE FOR FIRESTORE WRITE
    let pending = pendingItemWrites.current.get(id);

    if (pending) {
      if (pending.timeout) clearTimeout(pending.timeout);
      pending.targetQty = newQuantity;
    } else {
      pending = {
        timeout: null,
        targetQty: newQuantity,
        initialQtyBefore: currentQty,
        itemName: item.name,
      };
      pendingItemWrites.current.set(id, pending);
    }

    pending.timeout = setTimeout(async () => {
      const entry = pendingItemWrites.current.get(id);
      if (!entry) return;
      pendingItemWrites.current.delete(id);

      const finalQuantity = entry.targetQty;
      const originalBefore = entry.initialQtyBefore;

      if (remoteDb) {
        try {
          await updateDoc(dataDoc(remoteDb, 'items', id), {
            quantity: finalQuantity,
            updatedAt: serverTimestamp(),
            updatedBy,
          });
        } catch (err) {
          reportWriteError(err);
          return;
        }
      }

      commitMovementDebounced(id, entry.itemName, originalBefore, finalQuantity, false);
    }, 600);
  };

  // Set exact quantity directly (e.g. from Numpad)
  const setExactQuantity = async (id: string, exact: number, note?: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item) return;

    const sanitized = Math.max(0, Math.round(exact));
    const previousQuantity = item.quantity;
    if (sanitized === previousQuantity) return;

    // Πατήματα +/− που δεν έχουν γραφτεί ακόμα: καταγράφουμε την κίνησή τους και
    // ακυρώνουμε την εγγραφή, αλλιώς θα έγραφε την παλιά ποσότητα πάνω στη νέα.
    const pending = cancelPendingItemWrite(id);
    if (pending) {
      commitMovementDebounced(id, pending.itemName, pending.initialQtyBefore, pending.targetQty);
    }

    const updatedBy = currentUser?.label || 'Προσωπικό';
    const now = Date.now();

    commitItems(
      itemsRef.current.map((it) =>
        it.id === id ? { ...it, quantity: sanitized, updatedAt: now, updatedBy } : it
      )
    );

    if (remoteDb) {
      try {
        await updateDoc(dataDoc(remoteDb, 'items', id), {
          quantity: sanitized,
          updatedAt: serverTimestamp(),
          updatedBy,
        });
      } catch (err) {
        reportWriteError(err);
        return;
      }
    } else {
      persistLocal();
    }

    commitMovementDebounced(id, item.name, previousQuantity, sanitized, true, note);
    showToast('Η ποσότητα ενημερώθηκε');
  };

  const addItem = async (itemData: NewStockItem): Promise<string | null> => {
    const updatedBy = currentUser?.label || 'Προσωπικό';
    const now = Date.now();

    if (remoteDb) {
      // Είδος και αρχική κίνηση γράφονται μαζί ή καθόλου.
      const itemRef = doc(dataCollection(remoteDb, 'items'));
      const batch = writeBatch(remoteDb);
      batch.set(itemRef, {
        ...itemData,
        status: 'none',
        updatedAt: serverTimestamp(),
        updatedBy,
      });

      if (itemData.quantity > 0) {
        batch.set(doc(dataCollection(remoteDb, 'movements')), {
          itemId: itemRef.id,
          itemName: itemData.name,
          type: 'προσθήκη' as MovementType,
          amount: itemData.quantity,
          quantityBefore: 0,
          quantityAfter: itemData.quantity,
          note: 'Αρχική καταχώρηση',
          userId: currentUser?.id || '',
          userDisplayName: updatedBy,
          timestamp: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        reportWriteError(err);
        return null;
      }

      showToast('Το είδος προστέθηκε');
      return itemRef.id;
    } else {
      const newId = `item-${Date.now()}`;
      const newItem: StockItem = {
        ...itemData,
        status: 'none',
        id: newId,
        updatedAt: now,
        updatedBy,
      };

      commitItems([newItem, ...itemsRef.current]);

      if (itemData.quantity > 0) {
        const newMov: StockMovement = {
          id: `mov-${Date.now()}`,
          itemId: newId,
          itemName: itemData.name,
          type: 'προσθήκη',
          amount: itemData.quantity,
          quantityBefore: 0,
          quantityAfter: itemData.quantity,
          note: 'Αρχική καταχώρηση',
          userId: currentUser?.id || '',
          userDisplayName: updatedBy,
          timestamp: now,
        };
        commitMovements([newMov, ...movementsRef.current]);
      }

      persistLocal();

      showToast('Το είδος προστέθηκε');
      return newId;
    }
  };

  const importItems = async (drafts: ImportDraft[], replace = false, updates: ImportUpdate[] = []): Promise<number> => {
    if (drafts.length === 0 && updates.length === 0) return 0;

    const updatedBy = currentUser?.label || 'Προσωπικό';
    const userId = currentUser?.id || '';
    const now = Date.now();

    // Στη Firestore τα ids δημιουργούνται από πριν, ώστε η τοπική λίστα να
    // ταιριάζει με το snapshot που θα ακολουθήσει.
    const itemRefs = remoteDb ? drafts.map(() => doc(dataCollection(remoteDb, 'items'))) : [];

    const created: StockItem[] = drafts.map((draft, index) => ({
      ...toItemFields(draft),
      status: 'none',
      id: remoteDb ? itemRefs[index].id : `item-${now}-${index}`,
      updatedAt: now,
      updatedBy,
    }));

    const newMovements: StockMovement[] = created
      .filter((item) => item.quantity > 0)
      .map((item, index) => ({
        id: `mov-${now}-${index}`,
        itemId: item.id,
        itemName: item.name,
        type: 'προσθήκη' as MovementType,
        amount: item.quantity,
        quantityBefore: 0,
        quantityAfter: item.quantity,
        note: 'Εισαγωγή αρχείου',
        userId,
        userDisplayName: updatedBy,
        timestamp: now,
      }));

    const previousItems = itemsRef.current;
    const previousMovements = movementsRef.current;
    const previousPrices = pricesRef.current;

    // Υπάρχοντα είδη με το ίδιο όνομα: μόνο αν το όνομα δείχνει σε ένα είδος. Το μέγεθος μπαίνει
    // μόνο αν το είδος δεν έχει ήδη, για να μη χαλάσει όποιο έχει οριστεί στο χέρι.
    const sameName = new Map<string, StockItem[]>();
    previousItems.forEach((item) => {
      const key = normalizeSearch(item.name);
      sameName.set(key, [...(sameName.get(key) ?? []), item]);
    });
    const applied = updates.flatMap((update) => {
      const matches = sameName.get(update.key) ?? [];
      if (matches.length !== 1) return [];
      const [item] = matches;
      const size = !item.packageSizeMl && item.kind === 'consumable' ? update.packageSizeMl : undefined;
      return update.price !== undefined || size !== undefined ? [{ item, price: update.price, size }] : [];
    });
    const sizes = new Map(applied.flatMap(({ item, size }) => (size === undefined ? [] : [[item.id, size]])));

    const nextPrices: Record<string, number> = replace ? {} : { ...previousPrices };
    created.forEach((item, index) => {
      const { price } = drafts[index];
      if (price !== undefined) nextPrices[item.id] = price;
    });
    applied.forEach(({ item, price }) => {
      if (price !== undefined) nextPrices[item.id] = price;
    });

    const withSizes = previousItems.map((item) => {
      const size = sizes.get(item.id);
      return size === undefined ? item : { ...item, packageSizeMl: size, updatedAt: now, updatedBy };
    });
    commitItems(replace ? created : [...withSizes, ...created]);
    commitMovements([...newMovements, ...previousMovements]);
    commitPrices(nextPrices);

    if (remoteDb) {
      const firestore = remoteDb;
      // Πρώτα οι νέες εγγραφές, μετά οι διαγραφές: αν μια εισαγωγή πάνω από
      // BATCH_LIMIT εγγραφές αποτύχει στη μέση, δεν χάνονται υπάρχοντα είδη.
      const ops: Array<(batch: WriteBatch) => void> = [];

      created.forEach((item, index) => {
        const draft = drafts[index];
        ops.push((batch) =>
          batch.set(itemRefs[index], { ...toItemFields(draft), status: 'none', updatedAt: serverTimestamp(), updatedBy })
        );
        if (draft.price !== undefined) {
          const { price } = draft;
          ops.push((batch) =>
            batch.set(dataDoc(firestore, 'itemPrices', item.id), { price, updatedAt: serverTimestamp(), updatedBy })
          );
        }
        if (draft.quantity > 0) {
          ops.push((batch) =>
            batch.set(doc(dataCollection(firestore, 'movements')), {
              itemId: item.id,
              itemName: draft.name,
              type: 'προσθήκη' as MovementType,
              amount: draft.quantity,
              quantityBefore: 0,
              quantityAfter: draft.quantity,
              note: 'Εισαγωγή αρχείου',
              userId,
              userDisplayName: updatedBy,
              timestamp: serverTimestamp(),
            })
          );
        }
      });

      applied.forEach(({ item, price, size }) => {
        if (price !== undefined) {
          ops.push((batch) =>
            batch.set(dataDoc(firestore, 'itemPrices', item.id), { price, updatedAt: serverTimestamp(), updatedBy })
          );
        }
        if (size !== undefined) {
          ops.push((batch) =>
            batch.update(dataDoc(firestore, 'items', item.id), { packageSizeMl: size, updatedAt: serverTimestamp(), updatedBy })
          );
        }
      });

      if (replace) {
        previousItems.forEach((item) => {
          cancelPendingItemWrite(item.id);
          ops.push((batch) => batch.delete(dataDoc(firestore, 'items', item.id)));
          if (item.id in previousPrices) ops.push((batch) => batch.delete(dataDoc(firestore, 'itemPrices', item.id)));
        });
      }

      try {
        for (let start = 0; start < ops.length; start += BATCH_LIMIT) {
          const batch = writeBatch(firestore);
          ops.slice(start, start + BATCH_LIMIT).forEach((op) => op(batch));
          await batch.commit();
        }
      } catch (err) {
        commitItems(previousItems);
        commitMovements(previousMovements);
        commitPrices(previousPrices);
        reportWriteError(err);
        return 0;
      }
    } else {
      if (replace) previousItems.forEach((item) => cancelPendingItemWrite(item.id));
      persistLocal();
    }

    const priced = drafts.filter((draft) => draft.price !== undefined).length + applied.filter(({ price }) => price !== undefined).length;
    const sized = drafts.filter((draft) => draft.packageSizeMl !== undefined).length + sizes.size;
    const touched = [
      ...created,
      ...applied.map(({ item }) => ({ ...item, packageSizeMl: item.packageSizeMl ?? sizes.get(item.id) })),
    ];
    // Το τεμάχιο θέλει μόνο τιμή. Ο εξοπλισμός δεν μπαίνει σε εργασίες, άρα δεν του λείπει κόστος.
    const withoutCost = touched.filter((item) => {
      const mode = parseMeasureMode(item.measureMode);
      return item.kind === 'consumable' && mode !== 'equipment' && !(nextPrices[item.id] && (mode === 'piece' || item.packageSizeMl));
    }).length;
    const importedLabel = created.length === 0 ? '' : created.length === 1 ? 'Εισήχθη 1 είδος. ' : `Εισήχθησαν ${created.length} είδη. `;
    showToast(`${importedLabel}${priced} είδη πήραν τιμή, ${sized} μέγεθος, ${withoutCost} χωρίς κόστος`);

    return created.length + applied.length;
  };

  const updateItem = async (id: string, updates: Partial<StockItem>) => {
    const updatedBy = currentUser?.label || 'Προσωπικό';
    const now = Date.now();

    commitItems(
      itemsRef.current.map((it) =>
        it.id === id ? { ...it, ...updates, updatedAt: now, updatedBy } : it
      )
    );

    if (remoteDb) {
      // Ένα πεδίο που άδειασε (undefined) πρέπει να σβηστεί, όχι να αγνοηθεί.
      const firestoreUpdates = Object.fromEntries(
        Object.entries(updates).map(([key, value]) => [key, value === undefined ? deleteField() : value])
      );
      try {
        await updateDoc(dataDoc(remoteDb, 'items', id), {
          ...firestoreUpdates,
          updatedAt: serverTimestamp(),
          updatedBy,
        });
      } catch (err) {
        reportWriteError(err);
        return;
      }
    } else {
      persistLocal();
    }

    showToast('Αποθηκεύτηκε');
  };

  const deleteItem = async (id: string) => {
    cancelPendingItemWrite(id);
    commitItems(itemsRef.current.filter((it) => it.id !== id));

    if (remoteDb) {
      try {
        await deleteDoc(dataDoc(remoteDb, 'items', id));
      } catch (err) {
        reportWriteError(err);
        return;
      }
    } else {
      persistLocal();
    }

    clearPrices([id]);
    showToast('Το είδος διαγράφηκε');
  };

  /** Κατάσταση + «ποιος / πότε» + id της αναφοράς — ό,τι επαναφέρει μια αναίρεση. */
  interface StatusSnapshot {
    status: StockStatus;
    statusBy?: string;
    statusAt?: number;
    statusReportId?: string;
  }

  const setStatusLocally = (id: string, next: StatusSnapshot, updatedBy: string, now: number) => {
    commitItems(
      itemsRef.current.map((it) =>
        it.id === id
          ? {
              ...it,
              status: next.status,
              statusBy: next.statusBy,
              statusAt: next.statusAt,
              statusReportId: next.statusReportId,
              updatedAt: now,
              updatedBy,
            }
          : it
      )
    );
  };

  // Αναφορές που απέρριψε ο server (π.χ. κάποιος άλλος δήλωσε πρώτος) — δεν αναιρούνται.
  const rejectedReports = useRef<Set<string>>(new Set());

  const reportStatus = (id: string, status: 'low' | 'out') => {
    const item = itemsRef.current.find((i) => i.id === id);
    // Τα μηχανήματα δεν έχουν έλλειψη, μόνο βλάβες (reportFault).
    if (!item || item.kind === 'machine') return;
    // Ίδιο κουμπί σε είδος που έχει ήδη αυτή την κατάσταση (από οποιονδήποτε):
    // καμία νέα αναφορά, καμία εγγραφή στο Ιστορικό. Ο server το επιβάλλει κι αυτός.
    if (item.status === status) {
      showToast('Έχει ήδη δηλωθεί', { tone: 'info' });
      return;
    }
    // Όσο εκκρεμεί παραγγελία δεν αλλάζει η κατάσταση (ούτε «Λίγο έμεινε» → «Τελείωσε»).
    if (isOrdered(item)) {
      showToast('Έχει ήδη παραγγελθεί — αναμένεται παραλαβή.', { tone: 'info' });
      return;
    }

    const previous: StatusSnapshot = {
      status: item.status,
      statusBy: item.statusBy,
      statusAt: item.statusAt,
      statusReportId: item.statusReportId,
    };
    const previousStatus = item.status;
    const updatedBy = currentUser?.label || 'Προσωπικό';
    const now = Date.now();
    const movementId = remoteDb
      ? doc(dataCollection(remoteDb, 'movements')).id
      : `mov-${now}-${Math.random().toString(36).substring(2, 6)}`;

    const movement: StockMovement = {
      id: movementId,
      itemId: id,
      itemName: item.name,
      type: 'αναφορά',
      amount: 0,
      quantityBefore: item.quantity,
      quantityAfter: item.quantity,
      status,
      previousStatus,
      // Ό,τι θα επαναφέρει η αναίρεση — τα rules ελέγχουν ότι είναι τα πραγματικά.
      previousStatusBy: item.statusBy,
      previousReportId: item.statusReportId,
      userId: currentUser?.id || '',
      userDisplayName: updatedBy,
      timestamp: now,
    };

    // 1. Αμέσως στην οθόνη (και στις άλλες καρτέλες σε local mode).
    setStatusLocally(id, { status, statusBy: updatedBy, statusAt: now, statusReportId: movementId }, updatedBy, now);
    commitMovements([movement, ...movementsRef.current]);
    persistLocal();

    const label = `${item.name}: ${REPORT_LABEL[status]}`;
    const undo = { label: 'Αναίρεση', onClick: () => undoReport(id, movementId, status, previous) };

    // Local mode: αποθηκεύτηκε ήδη στη συσκευή.
    if (!remoteDb) {
      showToast(label, { durationMs: UNDO_DURATION_MS, action: undo });
      return;
    }

    // 2. Κατάσταση + εγγραφή ιστορικού μαζί ή καθόλου. Χωρίς σήμα η Firestore το κρατά
    //    στη συσκευή και το στέλνει όταν επανέλθει — αλλά δεν το δείχνουμε ως επιτυχία
    //    πριν απαντήσει ο server (trackSave).
    const { id: _movementId, ...movementData } = movement;
    const batch = writeBatch(remoteDb);
    batch.update(dataDoc(remoteDb, 'items', id), {
      status,
      statusBy: updatedBy,
      statusAt: serverTimestamp(),
      statusReportId: movementId,
      updatedAt: serverTimestamp(),
      updatedBy,
    });
    batch.set(dataDoc(remoteDb, 'movements', movementId), { ...movementData, timestamp: serverTimestamp() });

    trackSave(batch.commit(), label, {
      action: undo,
      onSaved: (wasDelayed) =>
        showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label, {
          durationMs: UNDO_DURATION_MS,
          action: undo,
        }),
      onError: (err) => {
        // Η Firestore επαναφέρει μόνη της το είδος στην κατάσταση του server (snapshot)·
        // εδώ καθαρίζουμε μόνο την τοπική κίνηση.
        rejectedReports.current.add(movementId);
        commitMovements(movementsRef.current.filter((m) => m.id !== movementId));
        // Τα rules απορρίπτουν αναφορά σε είδος που έχει ήδη αυτή την κατάσταση — δηλαδή
        // κάποιος άλλος πρόλαβε να δηλώσει το ίδιο πριν φτάσει η δική μας.
        if (err instanceof FirebaseError && err.code === 'permission-denied') {
          showToast('Έχει ήδη δηλωθεί', { tone: 'info' });
        } else {
          reportWriteError(err);
        }
      },
    });
  };

  /**
   * Μια εγγραφή φαίνεται επιτυχής μόνο όταν την επιβεβαιώσει ο server. Χωρίς σύνδεση —ή
   * αν ο server δεν απαντήσει σε SAVE_TIMEOUT_MS (π.χ. αδύναμο Wi-Fi)— δείχνουμε ότι θα
   * αποθηκευτεί αργότερα· η Firestore την κρατά στη συσκευή και τη στέλνει μόνη της.
   */
  const trackSave = (
    commit: Promise<void>,
    label: string,
    handlers: {
      action?: ToastAlert['action'];
      onSaved: (wasDelayed: boolean) => void;
      onError: (err: unknown) => void;
    }
  ) => {
    let delayed = false;
    const announceDelay = () => {
      delayed = true;
      // Σύντομο, για να μην καλύπτει τη λίστα στα 360px· το είδος δείχνει ήδη
      // «Δεν έχει αποθηκευτεί ακόμη».
      showToast(`${label} — θα αποθηκευτεί όταν επανέλθει η σύνδεση.`, {
        durationMs: UNDO_DURATION_MS,
        action: handlers.action,
        tone: 'pending',
      });
    };

    const timer = typeof navigator !== 'undefined' && !navigator.onLine
      ? (announceDelay(), null)
      : setTimeout(announceDelay, SAVE_TIMEOUT_MS);

    commit
      .then(() => handlers.onSaved(delayed))
      .catch(handlers.onError)
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  };

  const undoReport = (
    id: string,
    movementId: string,
    reportedStatus: StockStatus,
    previous: StatusSnapshot
  ) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item) return;
    // Η αναφορά δεν πέρασε ποτέ (άλλος δήλωσε πρώτος) — η τρέχουσα κατάσταση δεν είναι δική μας.
    if (rejectedReports.current.has(movementId)) {
      showToast('Η αναφορά δεν είχε καταχωριστεί — δεν χρειάζεται αναίρεση.', { tone: 'info' });
      return;
    }
    // Ο Διαχειριστής πρόλαβε να το παραγγείλει — η αναφορά έχει πια δική της πορεία.
    if (isOrdered(item)) {
      showToast('Έχει ήδη παραγγελθεί — δεν έγινε αναίρεση.', { tone: 'info' });
      return;
    }
    // Αν στο μεταξύ κάποιος άλλαξε ξανά την κατάσταση, δεν την πατάμε.
    if (item.status !== reportedStatus) {
      showToast('Η κατάσταση άλλαξε στο μεταξύ — δεν έγινε αναίρεση.', { tone: 'info' });
      return;
    }

    const updatedBy = currentUser?.label || 'Προσωπικό';
    setStatusLocally(id, previous, updatedBy, Date.now());
    // Η αναφορά μένει στο ιστορικό ως «Αναιρέθηκε» (οι κινήσεις δεν διαγράφονται).
    commitMovements(
      movementsRef.current.map((m) => (m.id === movementId ? { ...m, undone: true } : m))
    );
    persistLocal();

    if (remoteDb) {
      // Επιστρέφει ακριβώς την προηγούμενη αναφορά (π.χ. «Λίγο έμεινε» του Νίκου, με το id
      // της κίνησής της) — ή τη σβήνει, αν πριν δεν υπήρχε. Ο server ελέγχει ότι ταιριάζουν
      // με τα previous* της κίνησης που αναιρείται, και ότι δεν πέρασε το όριο χρόνου.
      const batch = writeBatch(remoteDb);
      batch.update(dataDoc(remoteDb, 'items', id), {
        status: previous.status,
        statusBy: previous.statusBy ?? deleteField(),
        statusAt: previous.statusAt ? Timestamp.fromMillis(previous.statusAt) : deleteField(),
        statusReportId: previous.statusReportId ?? deleteField(),
        updatedAt: serverTimestamp(),
        updatedBy,
      });
      batch.update(dataDoc(remoteDb, 'movements', movementId), { undone: true });
      trackSave(batch.commit(), `Αναίρεση: ${item.name}`, {
        onSaved: () => showToast('Η αναφορά αναιρέθηκε'),
        onError: reportWriteError,
      });
      return;
    }

    showToast('Η αναφορά αναιρέθηκε');
  };

  // ── Πορεία έλλειψης: Παραγγέλθηκε → Παρελήφθη (μόνο Διαχειριστής· το επιβάλλουν τα rules) ──

  const newMovementId = () =>
    remoteDb
      ? doc(dataCollection(remoteDb, 'movements')).id
      : `mov-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

  const markOrdered = (orders: Array<{ id: string; quantity: number }>) => {
    const by = currentUser?.label || 'Προσωπικό';
    const userId = currentUser?.id || '';
    const now = Date.now();
    const targets = orders
      .map((order) => ({ order, item: itemsRef.current.find((i) => i.id === order.id) }))
      .filter(
        (entry): entry is { order: { id: string; quantity: number }; item: StockItem } =>
          Boolean(entry.item) && isShortage(entry.item!) && !isOrdered(entry.item!)
      );
    if (targets.length === 0) return;

    const movements: StockMovement[] = targets.map(({ order, item }) => ({
      id: newMovementId(),
      itemId: item.id,
      itemName: item.name,
      type: 'παραγγελία',
      amount: Math.max(0, Math.round(order.quantity)),
      quantityBefore: item.quantity,
      quantityAfter: item.quantity,
      status: item.status,
      userId,
      userDisplayName: by,
      timestamp: now,
    }));

    const ordering = new Set(targets.map(({ item }) => item.id));
    commitItems(
      itemsRef.current.map((it) =>
        ordering.has(it.id) ? { ...it, orderedBy: by, orderedAt: now, updatedAt: now, updatedBy: by } : it
      )
    );
    commitMovements([...movements, ...movementsRef.current]);
    persistLocal();

    const label =
      targets.length === 1 ? `Παραγγέλθηκε: ${targets[0].item.name}` : `Παραγγέλθηκαν ${targets.length} είδη`;
    if (!remoteDb) {
      showToast(label);
      return;
    }

    // Είδος + κίνηση στο ίδιο batch (2 εγγραφές ανά είδος → έως 250 είδη ανά batch).
    const firestore = remoteDb;
    const commits: Promise<void>[] = [];
    for (let start = 0; start < targets.length; start += BATCH_LIMIT / 2) {
      const batch = writeBatch(firestore);
      targets.slice(start, start + BATCH_LIMIT / 2).forEach(({ item }, offset) => {
        const { id: movementId, ...data } = movements[start + offset];
        batch.update(dataDoc(firestore, 'items', item.id), {
          orderedBy: by,
          orderedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: by,
        });
        batch.set(dataDoc(firestore, 'movements', movementId), { ...data, timestamp: serverTimestamp() });
      });
      commits.push(batch.commit());
    }
    trackSave(Promise.all(commits).then(() => undefined), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportWriteError,
    });
  };

  const markReceived = (id: string, closedPackages: number | null) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item || !isShortage(item)) return;

    const by = currentUser?.label || 'Προσωπικό';
    const now = Date.now();
    const packages = closedPackages === null ? null : Math.max(0, Math.round(closedPackages));
    const movement: StockMovement = {
      id: newMovementId(),
      itemId: item.id,
      itemName: item.name,
      type: 'παραλαβή',
      amount: packages ?? 0,
      quantityBefore: item.quantity,
      quantityAfter: packages ?? item.quantity,
      note: packages === null ? undefined : `Κλειστές συσκευασίες στην αποθήκη: ${packages}`,
      status: 'none',
      previousStatus: item.status,
      userId: currentUser?.id || '',
      userDisplayName: by,
      timestamp: now,
    };

    // Πίσω σε «καμία»: φεύγει από τη λίστα παραγγελίας και από τις ενδείξεις του Αποθέματος.
    commitItems(
      itemsRef.current.map((it) =>
        it.id === id
          ? {
              ...it,
              status: 'none',
              statusBy: undefined,
              statusAt: undefined,
              statusReportId: undefined,
              orderedBy: undefined,
              orderedAt: undefined,
              ...(packages === null ? {} : { quantity: packages }),
              updatedAt: now,
              updatedBy: by,
            }
          : it
      )
    );
    commitMovements([movement, ...movementsRef.current]);
    persistLocal();

    const label = `Παρελήφθη: ${item.name}`;
    if (!remoteDb) {
      showToast(label);
      return;
    }

    const { id: movementId, ...data } = movement;
    const batch = writeBatch(remoteDb);
    batch.update(dataDoc(remoteDb, 'items', id), {
      status: 'none',
      statusBy: deleteField(),
      statusAt: deleteField(),
      statusReportId: deleteField(),
      orderedBy: deleteField(),
      orderedAt: deleteField(),
      ...(packages === null ? {} : { quantity: packages }),
      updatedAt: serverTimestamp(),
      updatedBy: by,
    });
    batch.set(dataDoc(remoteDb, 'movements', movementId), { ...data, timestamp: serverTimestamp() });
    trackSave(batch.commit(), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportWriteError,
    });
  };

  // ── Βλάβες μηχανημάτων: Αναφορά βλάβης → Επισκευάστηκε ──
  // Δεν μπαίνουν στη λίστα παραγγελίας· κάθε βήμα είναι κίνηση στο Ιστορικό (note = περιγραφή).

  const setFaultLocally = (
    id: string,
    fault: Pick<StockItem, 'faultDescription' | 'faultBy' | 'faultAt' | 'faultReportId'>,
    by: string,
    now: number
  ) => {
    commitItems(
      itemsRef.current.map((it) => (it.id === id ? { ...it, ...fault, updatedAt: now, updatedBy: by } : it))
    );
  };

  const reportFault = (id: string, rawDescription: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item || item.kind !== 'machine') return;
    const description = rawDescription.trim().replace(/\s+/g, ' ').slice(0, FAULT_DESCRIPTION_MAX);
    if (description.length < FAULT_DESCRIPTION_MIN) return;
    // Μία ανοιχτή βλάβη τη φορά — ο server το επιβάλλει κι αυτός.
    if (hasOpenFault(item)) {
      showToast('Έχει ήδη δηλωθεί βλάβη', { tone: 'info' });
      return;
    }

    const by = currentUser?.label || 'Προσωπικό';
    const now = Date.now();
    const movement: StockMovement = {
      id: newMovementId(),
      itemId: id,
      itemName: item.name,
      type: 'βλάβη',
      amount: 0,
      quantityBefore: item.quantity,
      quantityAfter: item.quantity,
      note: description,
      userId: currentUser?.id || '',
      userDisplayName: by,
      timestamp: now,
    };

    setFaultLocally(id, { faultDescription: description, faultBy: by, faultAt: now, faultReportId: movement.id }, by, now);
    commitMovements([movement, ...movementsRef.current]);
    persistLocal();

    const label = `Βλάβη: ${item.name}`;
    if (!remoteDb) {
      showToast(label);
      return;
    }

    const { id: movementId, ...data } = movement;
    const batch = writeBatch(remoteDb);
    batch.update(dataDoc(remoteDb, 'items', id), {
      faultDescription: description,
      faultBy: by,
      faultAt: serverTimestamp(),
      faultReportId: movementId,
      updatedAt: serverTimestamp(),
      updatedBy: by,
    });
    batch.set(dataDoc(remoteDb, 'movements', movementId), { ...data, timestamp: serverTimestamp() });
    trackSave(batch.commit(), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: (err) => {
        commitMovements(movementsRef.current.filter((m) => m.id !== movementId));
        // Τα rules απορρίπτουν δεύτερη βλάβη — κάποιος άλλος πρόλαβε να τη δηλώσει.
        if (err instanceof FirebaseError && err.code === 'permission-denied') {
          showToast('Έχει ήδη δηλωθεί βλάβη', { tone: 'info' });
        } else {
          reportWriteError(err);
        }
      },
    });
  };

  const markRepaired = (id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item || !hasOpenFault(item)) return;

    const by = currentUser?.label || 'Προσωπικό';
    const now = Date.now();
    const movement: StockMovement = {
      id: newMovementId(),
      itemId: id,
      itemName: item.name,
      type: 'επισκευή',
      amount: 0,
      quantityBefore: item.quantity,
      quantityAfter: item.quantity,
      note: item.faultDescription || undefined,
      userId: currentUser?.id || '',
      userDisplayName: by,
      timestamp: now,
    };

    setFaultLocally(
      id,
      { faultDescription: undefined, faultBy: undefined, faultAt: undefined, faultReportId: undefined },
      by,
      now
    );
    commitMovements([movement, ...movementsRef.current]);
    persistLocal();

    const label = `Επισκευάστηκε: ${item.name}`;
    if (!remoteDb) {
      showToast(label);
      return;
    }

    const { id: movementId, ...data } = movement;
    const batch = writeBatch(remoteDb);
    batch.update(dataDoc(remoteDb, 'items', id), {
      faultDescription: deleteField(),
      faultBy: deleteField(),
      faultAt: deleteField(),
      faultReportId: deleteField(),
      updatedAt: serverTimestamp(),
      updatedBy: by,
    });
    batch.set(dataDoc(remoteDb, 'movements', movementId), { ...data, timestamp: serverTimestamp() });
    trackSave(batch.commit(), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportWriteError,
    });
  };

  /**
   * «Ακύρωση αναφοράς» (μόνο Διαχειριστής — το επιβάλλουν τα rules): οποιαδήποτε αναφορά,
   * οποιουδήποτε χρήστη, χωρίς όριο χρόνου. Το είδος γυρίζει σε «καμία» (σβήνει και τυχόν
   * εκκρεμή παραγγελία) και γράφεται κίνηση `ακύρωση` στο Ιστορικό.
   */
  const cancelReport = (id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item || !isShortage(item)) return;

    const by = currentUser?.label || 'Προσωπικό';
    const now = Date.now();
    const movement: StockMovement = {
      id: newMovementId(),
      itemId: id,
      itemName: item.name,
      type: 'ακύρωση',
      amount: 0,
      quantityBefore: item.quantity,
      quantityAfter: item.quantity,
      note: item.statusBy ? `Αναφορά από ${item.statusBy}` : undefined,
      status: 'none',
      previousStatus: item.status,
      userId: currentUser?.id || '',
      userDisplayName: by,
      timestamp: now,
    };

    commitItems(
      itemsRef.current.map((it) =>
        it.id === id
          ? {
              ...it,
              status: 'none',
              statusBy: undefined,
              statusAt: undefined,
              statusReportId: undefined,
              orderedBy: undefined,
              orderedAt: undefined,
              updatedAt: now,
              updatedBy: by,
            }
          : it
      )
    );
    commitMovements([movement, ...movementsRef.current]);
    persistLocal();

    const label = `Ακυρώθηκε η αναφορά: ${item.name}`;
    if (!remoteDb) {
      showToast(label);
      return;
    }

    const { id: movementId, ...data } = movement;
    const batch = writeBatch(remoteDb);
    batch.update(dataDoc(remoteDb, 'items', id), {
      status: 'none',
      statusBy: deleteField(),
      statusAt: deleteField(),
      statusReportId: deleteField(),
      orderedBy: deleteField(),
      orderedAt: deleteField(),
      updatedAt: serverTimestamp(),
      updatedBy: by,
    });
    batch.set(dataDoc(remoteDb, 'movements', movementId), { ...data, timestamp: serverTimestamp() });
    trackSave(batch.commit(), label, {
      onSaved: (wasDelayed) => showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label),
      onError: reportWriteError,
    });
  };

  // ── Αφαίρεση από τη λίστα «Προς παραγγελία» (μόνο Διαχειριστής — το επιβάλλουν τα rules) ──

  /** Η ποσότητα παραγγελίας που έχει γράψει ο Διαχειριστής (κρατιέται για όλη τη συνεδρία). */
  const [orderQuantities, setOrderQuantities] = useState<Record<string, number>>({});
  const setOrderQuantity = (id: string, quantity: number) =>
    setOrderQuantities((prev) => ({ ...prev, [id]: Math.max(1, Math.round(quantity) || 1) }));

  /**
   * Το είδος γυρίζει σε «καμία» και φεύγει από τη λίστα — δεν διαγράφεται, κρατά ποσότητα και
   * ρυθμίσεις. Γράφεται κίνηση `αφαίρεση` ανά είδος (previous* = η αναφορά που αφαιρέθηκε,
   * amount = ποσότητα παραγγελίας). Όχι για είδη που αναμένουν παραλαβή. Toast με «Αναίρεση».
   */
  const removeFromOrder = (orders: Array<{ id: string; quantity: number }>) => {
    const by = currentUser?.label || 'Προσωπικό';
    const now = Date.now();
    const targets = orders
      .map((order) => ({ order, item: itemsRef.current.find((i) => i.id === order.id) }))
      .filter(
        (entry): entry is { order: { id: string; quantity: number }; item: StockItem } =>
          Boolean(entry.item) && isShortage(entry.item!) && !isOrdered(entry.item!)
      );
    if (targets.length === 0) return;

    const removed: RemovedFromOrder[] = targets.map(({ item }) => ({
      itemId: item.id,
      movementId: newMovementId(),
      previous: { status: item.status, statusBy: item.statusBy, statusAt: item.statusAt, statusReportId: item.statusReportId },
    }));
    const movements: StockMovement[] = targets.map(({ order, item }, index) => ({
      id: removed[index].movementId,
      itemId: item.id,
      itemName: item.name,
      type: 'αφαίρεση',
      amount: Math.max(0, Math.round(order.quantity)),
      quantityBefore: item.quantity,
      quantityAfter: item.quantity,
      note: `Ήταν: ${REPORT_LABEL[item.status === 'out' ? 'out' : 'low']}${item.statusBy ? ` — ${item.statusBy}` : ''}`,
      status: 'none',
      previousStatus: item.status,
      previousStatusBy: item.statusBy,
      previousReportId: item.statusReportId,
      userId: currentUser?.id || '',
      userDisplayName: by,
      timestamp: now,
    }));

    const removing = new Set(targets.map(({ item }) => item.id));
    commitItems(
      itemsRef.current.map((it) =>
        removing.has(it.id)
          ? { ...it, status: 'none', statusBy: undefined, statusAt: undefined, statusReportId: undefined, updatedAt: now, updatedBy: by }
          : it
      )
    );
    commitMovements([...movements, ...movementsRef.current]);
    persistLocal();

    const label =
      targets.length === 1
        ? 'Αφαιρέθηκε από την παραγγελία'
        : `Αφαιρέθηκαν από την παραγγελία (${targets.length})`;
    const undo = { label: 'Αναίρεση', onClick: () => undoRemoveFromOrder(removed) };
    if (!remoteDb) {
      showToast(label, { durationMs: UNDO_DURATION_MS, action: undo });
      return;
    }

    const firestore = remoteDb;
    const commits: Promise<void>[] = [];
    for (let start = 0; start < targets.length; start += BATCH_LIMIT / 2) {
      const batch = writeBatch(firestore);
      targets.slice(start, start + BATCH_LIMIT / 2).forEach(({ item }, offset) => {
        const { id: movementId, ...data } = movements[start + offset];
        batch.update(dataDoc(firestore, 'items', item.id), {
          status: 'none',
          statusBy: deleteField(),
          statusAt: deleteField(),
          statusReportId: deleteField(),
          updatedAt: serverTimestamp(),
          updatedBy: by,
        });
        batch.set(dataDoc(firestore, 'movements', movementId), { ...data, timestamp: serverTimestamp() });
      });
      commits.push(batch.commit());
    }
    trackSave(Promise.all(commits).then(() => undefined), label, {
      action: undo,
      onSaved: (wasDelayed) =>
        showToast(wasDelayed ? `Αποθηκεύτηκε: ${label}` : label, { durationMs: UNDO_DURATION_MS, action: undo }),
      onError: reportWriteError,
    });
  };

  /**
   * Επαναφέρει όλα τα είδη μιας αφαίρεσης μαζί: κατάσταση, «Το δήλωσε» (όνομα + ώρα) και id
   * αναφοράς· η ποσότητα παραγγελίας δεν χάθηκε ποτέ (orderQuantities). Η κίνηση `αφαίρεση`
   * μένει στο Ιστορικό ως «Αναιρέθηκε». Είδος που δηλώθηκε ξανά στο μεταξύ δεν πειράζεται.
   */
  const undoRemoveFromOrder = (removed: RemovedFromOrder[]) => {
    const restorable = removed.filter(({ itemId }) => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      return item && item.status === 'none' && !item.statusReportId && !isOrdered(item);
    });
    if (restorable.length === 0) {
      showToast('Τα είδη άλλαξαν στο μεταξύ — δεν έγινε αναίρεση.', { tone: 'info' });
      return;
    }

    const by = currentUser?.label || 'Προσωπικό';
    const now = Date.now();
    restorable.forEach(({ itemId, previous }) => setStatusLocally(itemId, previous, by, now));
    const undoneIds = new Set(restorable.map((r) => r.movementId));
    commitMovements(movementsRef.current.map((m) => (undoneIds.has(m.id) ? { ...m, undone: true } : m)));
    persistLocal();

    const label =
      restorable.length < removed.length
        ? `Επανήλθαν ${restorable.length} από ${removed.length} — τα υπόλοιπα δηλώθηκαν ξανά στο μεταξύ.`
        : 'Η αφαίρεση αναιρέθηκε';
    if (!remoteDb) {
      showToast(label);
      return;
    }

    const firestore = remoteDb;
    const commits: Promise<void>[] = [];
    for (let start = 0; start < restorable.length; start += BATCH_LIMIT / 2) {
      const batch = writeBatch(firestore);
      restorable.slice(start, start + BATCH_LIMIT / 2).forEach(({ itemId, movementId, previous }) => {
        batch.update(dataDoc(firestore, 'items', itemId), {
          status: previous.status,
          statusBy: previous.statusBy ?? deleteField(),
          statusAt: previous.statusAt ? Timestamp.fromMillis(previous.statusAt) : deleteField(),
          statusReportId: previous.statusReportId ?? deleteField(),
          updatedAt: serverTimestamp(),
          updatedBy: by,
        });
        batch.update(dataDoc(firestore, 'movements', movementId), { undone: true });
      });
      commits.push(batch.commit());
    }
    trackSave(Promise.all(commits).then(() => undefined), 'Αναίρεση αφαίρεσης', {
      onSaved: () => showToast(label, { tone: restorable.length < removed.length ? 'info' : 'ok' }),
      onError: reportWriteError,
    });
  };

  const deleteItems = async (ids: string[]): Promise<boolean> => {
    if (ids.length === 0) return true;

    const removing = new Set(ids);
    const previousItems = itemsRef.current;
    ids.forEach((id) => cancelPendingItemWrite(id));
    commitItems(previousItems.filter((it) => !removing.has(it.id)));

    if (remoteDb) {
      const firestore = remoteDb;
      try {
        for (let start = 0; start < ids.length; start += BATCH_LIMIT) {
          const batch = writeBatch(firestore);
          ids.slice(start, start + BATCH_LIMIT).forEach((id) => batch.delete(dataDoc(firestore, 'items', id)));
          await batch.commit();
        }
      } catch (err) {
        // Αν πέρασε μέρος των batches, το snapshot θα φέρει την πραγματική κατάσταση.
        commitItems(previousItems);
        reportWriteError(err);
        return false;
      }
    } else {
      persistLocal();
    }

    clearPrices(ids);
    showToast(ids.length === 1 ? 'Διαγράφηκε 1 είδος' : `Διαγράφηκαν ${ids.length} είδη`);
    return true;
  };

  const getMovementsForItem = (itemId: string) => {
    return movements.filter((m) => m.itemId === itemId);
  };

  return (
    <StockContext.Provider
      value={{
        items,
        movements,
        categories,
        showLocations,
        loading,
        filters,
        setFilters,
        toasts,
        dismissToast,
        showToast,
        trackSave,
        addItem,
        importItems,
        itemPrices,
        setItemPrice,
        updateItem,
        deleteItem,
        deleteItems,
        adjustQuantity,
        reportStatus,
        markOrdered,
        markReceived,
        reportFault,
        markRepaired,
        cancelReport,
        removeFromOrder,
        orderQuantities,
        setOrderQuantity,
        favorites,
        toggleFavorite,
        setExactQuantity,
        getMovementsForItem,
      }}
    >
      {children}
    </StockContext.Provider>
  );
};

export const useStock = () => {
  const context = useContext(StockContext);
  if (!context) {
    throw new Error('useStock must be used within a StockProvider');
  }
  return context;
};
