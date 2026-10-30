import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { 
  collection, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc, 
  addDoc, 
  query, 
  orderBy, 
  limit, 
  serverTimestamp 
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../lib/firebase';
import type { StockItem, StockMovement, MovementType, FilterState } from '../types';
import { INITIAL_SEED_ITEMS } from '../data/seedData';
import { useAuth } from './AuthContext';

export interface ToastAlert {
  id: string;
  message: string;
}

interface StockContextType {
  items: StockItem[];
  movements: StockMovement[];
  loading: boolean;
  filters: FilterState;
  setFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  toasts: ToastAlert[];
  dismissToast: (id: string) => void;
  showToast: (message: string) => void;
  addItem: (item: Omit<StockItem, 'id' | 'updatedAt' | 'updatedBy'>) => Promise<string>;
  updateItem: (id: string, updates: Partial<StockItem>) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  adjustQuantity: (id: string, delta: number) => void;
  setExactQuantity: (id: string, exact: number, note?: string) => Promise<void>;
  getMovementsForItem: (itemId: string) => StockMovement[];
}

const defaultFilters: FilterState = {
  search: '',
  category: 'all',
  status: 'all',
};

const StockContext = createContext<StockContextType | undefined>(undefined);

const LOCAL_STORAGE_ITEMS_KEY = 'stocktracer_items_v2';
const LOCAL_STORAGE_MOVEMENTS_KEY = 'stocktracer_movements_v2';

export const StockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, isAdmin } = useAuth();
  const [items, setItems] = useState<StockItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [toasts, setToasts] = useState<ToastAlert[]>([]);

  // Track pending 600ms Firestore debounced writes per item to ensure 0ms optimistic UI and prevent stale snapshot flicker
  const pendingItemWrites = useRef<Map<string, {
    timeout: any;
    targetQty: number;
    initialQtyBefore: number;
    itemName: string;
  }>>(new Map());

  // Track 10-second movement debounce: key = `${userId}_${itemId}`
  const pendingDebounces = useRef<Map<string, {
    timeout: any;
    movementId: string;
    itemId: string;
    itemName: string;
    initialQtyBefore: number;
    currentQtyAfter: number;
    userId: string;
    userDisplayName: string;
    startedAt: number;
  }>>(new Map());

  // BroadcastChannel for cross-tab sync in local/demo mode
  const channelRef = useRef<BroadcastChannel | null>(null);

  const showToast = useCallback((message: string) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Multi-tab BroadcastChannel listener
  useEffect(() => {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      const channel = new BroadcastChannel('stocktracer_sync_v2');
      channelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data?.type === 'SYNC') {
          if (event.data.items) {
            setItems(() => {
              // Merge incoming items, preserving any locally pending optimistic quantities
              return event.data.items.map((incoming: StockItem) => {
                const pending = pendingItemWrites.current.get(incoming.id);
                if (pending) {
                  return { ...incoming, quantity: pending.targetQty };
                }
                return incoming;
              });
            });
          }
          if (event.data.movements) setMovements(event.data.movements);
        }
      };

      return () => {
        channel.close();
      };
    }
  }, []);

  // Load initial data & Realtime Firestore Listeners
  useEffect(() => {
    if (isFirebaseConfigured && db) {
      const unsubItems = onSnapshot(collection(db, 'items'), (snap) => {
        const loaded: StockItem[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const id = docSnap.id;
          // Protect locally pending optimistic quantity from being overwritten by stale snapshot
          const pending = pendingItemWrites.current.get(id);
          const quantity = pending ? pending.targetQty : Number(d.quantity || 0);

          loaded.push({
            id,
            name: d.name,
            description: d.description || '',
            category: d.category,
            unit: d.unit,
            quantity,
            minQuantity: Number(d.minQuantity || 0),
            location: d.location,
            supplier: d.supplier || '',
            updatedAt: d.updatedAt?.toMillis ? d.updatedAt.toMillis() : (d.updatedAt || Date.now()),
            updatedBy: d.updatedBy || '',
          });
        });
        setItems(loaded);
        setLoading(false);
      }, () => {
        loadLocalData();
      });

      const q = query(collection(db, 'movements'), orderBy('timestamp', 'desc'), limit(150));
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
          });
        });
        setMovements(loaded);
      });

      return () => {
        unsubItems();
        unsubMovs();
      };
    } else {
      loadLocalData();
    }
  }, []);

  const loadLocalData = () => {
    try {
      const savedItems = localStorage.getItem(LOCAL_STORAGE_ITEMS_KEY);
      const savedMovs = localStorage.getItem(LOCAL_STORAGE_MOVEMENTS_KEY);

      if (savedItems) {
        setItems(JSON.parse(savedItems));
      } else {
        const seeded: StockItem[] = INITIAL_SEED_ITEMS.map((item, idx) => ({
          ...item,
          id: `item-${idx + 1}`,
        }));
        setItems(seeded);
        localStorage.setItem(LOCAL_STORAGE_ITEMS_KEY, JSON.stringify(seeded));
      }

      if (savedMovs) {
        setMovements(JSON.parse(savedMovs));
      } else {
        setMovements([]);
      }
    } catch {
      // fallback
    } finally {
      setLoading(false);
    }
  };

  const syncLocal = (newItems: StockItem[], newMovs: StockMovement[]) => {
    localStorage.setItem(LOCAL_STORAGE_ITEMS_KEY, JSON.stringify(newItems));
    localStorage.setItem(LOCAL_STORAGE_MOVEMENTS_KEY, JSON.stringify(newMovs));
    channelRef.current?.postMessage({
      type: 'SYNC',
      items: newItems,
      movements: newMovs,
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
    const userId = currentUser?.uid || 'user-default';
    const userDisplayName = currentUser?.displayName || 'Προσωπικό';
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

      setMovements((prev) => {
        const next = [newMov, ...prev];
        if (!isFirebaseConfigured) syncLocal(items, next);
        return next;
      });

      if (isFirebaseConfigured && db) {
        addDoc(collection(db, 'movements'), {
          ...newMov,
          timestamp: serverTimestamp(),
        });
      }
      return;
    }

    const existing = pendingDebounces.current.get(key);

    if (existing) {
      clearTimeout(existing.timeout);
      existing.currentQtyAfter = quantityAfter;

      setMovements((prev) => {
        const netDiff = existing.currentQtyAfter - existing.initialQtyBefore;
        if (netDiff === 0) {
          return prev.filter((m) => m.id !== existing.movementId);
        }
        const movType: MovementType = netDiff > 0 ? 'προσθήκη' : 'χρήση';
        const updated = prev.map((m) =>
          m.id === existing.movementId
            ? {
                ...m,
                amount: Math.abs(netDiff),
                type: movType,
                quantityAfter: existing.currentQtyAfter,
                timestamp: Date.now(),
              }
            : m
        );
        if (!isFirebaseConfigured) syncLocal(items, updated);
        return updated;
      });

      existing.timeout = setTimeout(() => {
        finalizeDebounce(key);
      }, 10000);
    } else {
      const movementId = `mov-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
      const netDiff = quantityAfter - quantityBefore;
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

      setMovements((prev) => {
        const next = [newMov, ...prev];
        if (!isFirebaseConfigured) syncLocal(items, next);
        return next;
      });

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

    if (isFirebaseConfigured && db) {
      const movType: MovementType = netDiff > 0 ? 'προσθήκη' : 'χρήση';
      await addDoc(collection(db, 'movements'), {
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
    }
  };

  // Instant optimistic update with 600ms debounce to Firestore
  const adjustQuantity = (id: string, delta: number) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;

    const currentQty = item.quantity;
    const newQuantity = Math.max(0, currentQty + delta);
    if (newQuantity === currentQty) return;

    const updatedBy = currentUser?.displayName || 'Προσωπικό';
    const now = Date.now();

    // 1. INSTANT OPTIMISTIC LOCAL STATE UPDATE (0ms)
    const updatedItems = items.map((it) =>
      it.id === id ? { ...it, quantity: newQuantity, updatedAt: now, updatedBy } : it
    );
    setItems(updatedItems);

    // Sync immediately across tabs for instant multi-tab live sync
    if (!isFirebaseConfigured) {
      syncLocal(updatedItems, movements);
    }

    // 2. 600ms DEBOUNCE FOR FIRESTORE WRITE
    let pending = pendingItemWrites.current.get(id);

    if (pending) {
      clearTimeout(pending.timeout);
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

      if (isFirebaseConfigured && db) {
        await updateDoc(doc(db, 'items', id), {
          quantity: finalQuantity,
          updatedAt: serverTimestamp(),
          updatedBy,
        });
      } else {
        syncLocal(updatedItems, movements);
      }

      commitMovementDebounced(id, entry.itemName, originalBefore, finalQuantity, false);
    }, 600);
  };

  // Set exact quantity directly (e.g. from Numpad)
  const setExactQuantity = async (id: string, exact: number, note?: string) => {
    const item = items.find((i) => i.id === id);
    if (!item) return;

    const sanitized = Math.max(0, Math.round(exact));
    const previousQuantity = item.quantity;
    if (sanitized === previousQuantity) return;

    const updatedBy = currentUser?.displayName || 'Προσωπικό';
    const now = Date.now();

    const updatedItems = items.map((it) =>
      it.id === id ? { ...it, quantity: sanitized, updatedAt: now, updatedBy } : it
    );
    setItems(updatedItems);

    if (isFirebaseConfigured && db) {
      await updateDoc(doc(db, 'items', id), {
        quantity: sanitized,
        updatedAt: serverTimestamp(),
        updatedBy,
      });
    } else {
      syncLocal(updatedItems, movements);
    }

    commitMovementDebounced(id, item.name, previousQuantity, sanitized, true, note);
    showToast('Η ποσότητα ενημερώθηκε');
  };

  const addItem = async (itemData: Omit<StockItem, 'id' | 'updatedAt' | 'updatedBy'>): Promise<string> => {
    const updatedBy = currentUser?.displayName || 'Προσωπικό';
    const now = Date.now();

    if (isFirebaseConfigured && db) {
      const docRef = await addDoc(collection(db, 'items'), {
        ...itemData,
        updatedAt: serverTimestamp(),
        updatedBy,
      });

      if (itemData.quantity > 0) {
        await addDoc(collection(db, 'movements'), {
          itemId: docRef.id,
          itemName: itemData.name,
          type: 'προσθήκη' as MovementType,
          amount: itemData.quantity,
          quantityBefore: 0,
          quantityAfter: itemData.quantity,
          note: 'Αρχική καταχώρηση',
          userId: currentUser?.uid || '',
          userDisplayName: updatedBy,
          timestamp: serverTimestamp(),
        });
      }

      showToast('Το είδος προστέθηκε');
      return docRef.id;
    } else {
      const newId = `item-${Date.now()}`;
      const newItem: StockItem = {
        ...itemData,
        id: newId,
        updatedAt: now,
        updatedBy,
      };

      const nextItems = [newItem, ...items];
      let nextMovs = movements;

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
          userId: currentUser?.uid || '',
          userDisplayName: updatedBy,
          timestamp: now,
        };
        nextMovs = [newMov, ...movements];
      }

      setItems(nextItems);
      setMovements(nextMovs);
      syncLocal(nextItems, nextMovs);

      showToast('Το είδος προστέθηκε');
      return newId;
    }
  };

  const updateItem = async (id: string, updates: Partial<StockItem>) => {
    const updatedBy = currentUser?.displayName || 'Προσωπικό';
    const now = Date.now();

    const updatedItems = items.map((it) =>
      it.id === id ? { ...it, ...updates, updatedAt: now, updatedBy } : it
    );
    setItems(updatedItems);

    if (isFirebaseConfigured && db) {
      await updateDoc(doc(db, 'items', id), {
        ...updates,
        updatedAt: serverTimestamp(),
        updatedBy,
      });
    } else {
      syncLocal(updatedItems, movements);
    }

    showToast('Αποθηκεύτηκε');
  };

  const deleteItem = async (id: string) => {
    if (!isAdmin) return;

    const nextItems = items.filter((it) => it.id !== id);
    setItems(nextItems);

    if (isFirebaseConfigured && db) {
      await deleteDoc(doc(db, 'items', id));
    } else {
      syncLocal(nextItems, movements);
    }

    showToast('Το είδος διαγράφηκε');
  };

  const getMovementsForItem = (itemId: string) => {
    return movements.filter((m) => m.itemId === itemId);
  };

  return (
    <StockContext.Provider
      value={{
        items,
        movements,
        loading,
        filters,
        setFilters,
        toasts,
        dismissToast,
        showToast,
        addItem,
        updateItem,
        deleteItem,
        adjustQuantity,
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
