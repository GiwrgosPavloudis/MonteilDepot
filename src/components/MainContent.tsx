import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { Navbar } from './Navbar';
import { InstallBanner } from './InstallBanner';
import { SearchAndCategoryChips } from './SearchAndCategoryChips';
import { CompactStatsStrip } from './CompactStatsStrip';
import { LowStockStrip } from './LowStockStrip';
import { StockCard } from './StockCard';
import { ItemDetailSheet } from './ItemDetailSheet';
import { NumpadModal } from './NumpadModal';
import { ItemModal } from './ItemModal';
import { ImportModal } from './ImportModal';
import { OrderListView } from './OrderListView';
import { MovementsLogView } from './MovementsLogView';
import { AccessCodesView } from './AccessCodesView';
import { ToastContainer } from './ToastContainer';
import { LoginScreen } from './LoginScreen';
import { SetupScreen } from './SetupScreen';
import { useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import type { StockItem } from '../types';
import { Boxes, Plus, FileUp } from 'lucide-react';

export const MainContent: React.FC = () => {
  const { currentUser, codes, loading: authLoading } = useAuth();
  const { items, filters, setExactQuantity } = useStock();

  const [activeTab, setActiveTab] = useState<'stock' | 'orders' | 'movements' | 'codes'>('stock');

  // Modals
  const [detailItem, setDetailItem] = useState<StockItem | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const [numpadItem, setNumpadItem] = useState<StockItem | null>(null);
  const [isNumpadOpen, setIsNumpadOpen] = useState(false);

  const [itemToEdit, setItemToEdit] = useState<StockItem | null>(null);
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);

  const [isImportOpen, setIsImportOpen] = useState(false);

  // Refresh trigger and state
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Frozen Item IDs: calculated only on load, filter changes, or explicit refresh
  const [frozenItemIds, setFrozenItemIds] = useState<string[]>([]);
  const isInitialSortDone = useRef<boolean>(false);
  const itemsRef = useRef<StockItem[]>(items);
  itemsRef.current = items;

  // 1. Calculate Warehouse-Wide Totals for Admin & Navbar (regardless of active category/search filter)
  const totalWarehouseLow = useMemo(() => {
    return items.filter((i) => i.quantity <= i.minQuantity).length;
  }, [items]);

  // 2. Calculate Scoped Items for Segmented Control counts (follows selected category & search)
  const scopedCategoryItems = useMemo(() => {
    return items.filter((item) => {
      if (filters.search) {
        const q = filters.search.toLowerCase();
        const matchName = item.name.toLowerCase().includes(q);
        const matchLoc = item.location.toLowerCase().includes(q);
        if (!matchName && !matchLoc) return false;
      }
      if (filters.category !== 'all' && item.category !== filters.category) {
        return false;
      }
      return true;
    });
  }, [items, filters.search, filters.category]);

  const segmentedTotalCount = scopedCategoryItems.length;
  // "Η «Έλλειψη» περιλαμβάνει και τα εξαντλημένα, ώστε ο αριθμός να συμφωνεί με το «16 είδη σε έλλειψη» παρακάτω (το «Εξαντλήθηκαν» είναι υποσύνολό της)."
  const segmentedLowCount = scopedCategoryItems.filter((i) => i.quantity <= i.minQuantity).length;
  const segmentedOutCount = scopedCategoryItems.filter((i) => i.quantity === 0).length;

  // 3. Compute and Freeze Sort Order (ONLY on filter changes, explicit refresh, or initial load)
  const recalculateSortOrder = useCallback(() => {
    const currentItems = itemsRef.current;
    if (currentItems.length === 0) return;

    // Filter by search, category, and status
    const filtered = currentItems.filter((item) => {
      if (filters.search) {
        const q = filters.search.toLowerCase();
        const matchName = item.name.toLowerCase().includes(q);
        const matchLoc = item.location.toLowerCase().includes(q);
        if (!matchName && !matchLoc) return false;
      }
      if (filters.category !== 'all' && item.category !== filters.category) {
        return false;
      }
      // Status filter
      if (filters.status === 'out') {
        return item.quantity === 0;
      }
      if (filters.status === 'low') {
        return item.quantity <= item.minQuantity; // includes 0
      }
      return true;
    });

    // Sort order:
    // 1st: Out of stock (quantity === 0)
    // 2nd: Low stock (0 < quantity <= minQuantity)
    // 3rd: Adequate (quantity > minQuantity)
    // Alphabetical inside each tier
    const sorted = [...filtered].sort((a, b) => {
      const aIsOut = a.quantity === 0 ? 1 : 0;
      const bIsOut = b.quantity === 0 ? 1 : 0;
      if (aIsOut !== bIsOut) return bIsOut - aIsOut;

      const aIsLow = a.quantity > 0 && a.quantity <= a.minQuantity ? 1 : 0;
      const bIsLow = b.quantity > 0 && b.quantity <= b.minQuantity ? 1 : 0;
      if (aIsLow !== bIsLow) return bIsLow - aIsLow;

      return a.name.localeCompare(b.name, 'el');
    });

    setFrozenItemIds(sorted.map((i) => i.id));
  }, [filters.search, filters.category, filters.status]);

  // Recalculate on filter changes or explicit refresh
  useEffect(() => {
    if (items.length > 0) {
      recalculateSortOrder();
    }
  }, [filters.search, filters.category, filters.status, refreshTrigger, recalculateSortOrder]);

  // Initial load sort
  useEffect(() => {
    if (!isInitialSortDone.current && items.length > 0) {
      isInitialSortDone.current = true;
      recalculateSortOrder();
    }
  }, [items.length, recalculateSortOrder]);

  // Brand new items added by other users are appended at the end of the list without reshuffling existing cards
  useEffect(() => {
    if (items.length === 0 || frozenItemIds.length === 0) return;

    setFrozenItemIds((prev) => {
      const currentSet = new Set(prev);
      const newIds: string[] = [];
      for (const item of items) {
        if (!currentSet.has(item.id)) {
          // Check if it matches active search and category
          let matches = true;
          if (filters.category !== 'all' && item.category !== filters.category) matches = false;
          if (filters.search) {
            const q = filters.search.toLowerCase();
            if (!item.name.toLowerCase().includes(q) && !item.location.toLowerCase().includes(q)) matches = false;
          }
          if (matches) newIds.push(item.id);
        }
      }
      if (newIds.length > 0) {
        return [...prev, ...newIds];
      }
      return prev;
    });
  }, [items, filters.category, filters.search]);

  // Αν η λίστα περιέχει ids ειδών που δεν υπάρχουν πια (διαγραφή ή αντικατάσταση
  // από εισαγωγή αρχείου), ξαναϋπολογίζουμε τη σειρά.
  useEffect(() => {
    if (frozenItemIds.length === 0) return;
    const existingIds = new Set(items.map((item) => item.id));
    if (frozenItemIds.some((id) => !existingIds.has(id))) {
      recalculateSortOrder();
    }
  }, [items, frozenItemIds, recalculateSortOrder]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    setRefreshTrigger((prev) => prev + 1);
    setTimeout(() => setIsRefreshing(false), 500);
  };

  // Κάθε νέα σύνδεση ξεκινά από το απόθεμα.
  useEffect(() => {
    setActiveTab('stock');
  }, [currentUser?.id]);

  // Πρώτη ρύθμιση ή σύνδεση με κωδικό
  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-fg text-canvas">
          <Boxes className="h-4 w-4" strokeWidth={2.25} />
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return codes.length === 0 ? <SetupScreen /> : <LoginScreen />;
  }

  // Create an O(1) lookup map of items
  const itemsMap = new Map<string, StockItem>();
  items.forEach((it) => itemsMap.set(it.id, it));

  // Resolved list of items in frozen order
  const displayedItems: StockItem[] = [];
  frozenItemIds.forEach((id) => {
    const it = itemsMap.get(id);
    if (it) displayedItems.push(it);
  });

  const handleOpenDetails = (item: StockItem) => {
    setDetailItem(item);
    setIsDetailOpen(true);
  };

  const handleOpenNumpad = (item: StockItem) => {
    setNumpadItem(item);
    setIsNumpadOpen(true);
  };

  const handleOpenAddItem = () => {
    setItemToEdit(null);
    setIsItemModalOpen(true);
  };

  const handleOpenEditItem = (item: StockItem) => {
    setItemToEdit(item);
    setIsItemModalOpen(true);
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg">
      <InstallBanner />

      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        lowStockCount={totalWarehouseLow}
      />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 safe-bottom">
        {activeTab === 'stock' && (
          <div className="space-y-3">
            <SearchAndCategoryChips
              onRefresh={handleManualRefresh}
              isRefreshing={isRefreshing}
            />

            <CompactStatsStrip
              totalCount={segmentedTotalCount}
              lowCount={segmentedLowCount}
              outCount={segmentedOutCount}
            />

            <LowStockStrip
              totalWarehouseLowCount={totalWarehouseLow}
              onGoToOrders={() => setActiveTab('orders')}
            />

            <section className="panel overflow-hidden">
              <div className="flex h-10 items-center justify-between border-b border-line pl-3 pr-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                    Είδη
                  </span>
                  <span className="num text-[11px] text-fg-3">{displayedItems.length}</span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setIsImportOpen(true)}
                    className="flex h-7 items-center gap-1 rounded px-2 text-[11.5px] font-medium text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
                    title="Εισαγωγή από αρχείο"
                  >
                    <FileUp className="h-3.5 w-3.5" strokeWidth={2} />
                    <span className="hidden sm:inline">Εισαγωγή</span>
                  </button>

                  <button
                    onClick={handleOpenAddItem}
                    className="hidden h-7 items-center gap-1 rounded px-2 text-[11.5px] font-medium text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg sm:flex"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>Νέο είδος</span>
                  </button>
                </div>
              </div>

              {items.length === 0 ? (
                <div className="flex flex-col items-center px-4 py-16 text-center">
                  <Boxes className="mb-2 h-5 w-5 text-fg-3" strokeWidth={1.75} />
                  <p className="text-[12.5px] font-medium text-fg">Η αποθήκη είναι άδεια</p>
                  <p className="mt-1 max-w-[260px] text-[11.5px] leading-5 text-fg-3">
                    Προσθέστε το πρώτο είδος χειροκίνητα ή ανεβάστε αρχείο CSV/JSON με όλα τα
                    είδη μαζί.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button onClick={handleOpenAddItem} className="btn btn-primary">
                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Προσθήκη είδους</span>
                    </button>
                    <button onClick={() => setIsImportOpen(true)} className="btn btn-outline">
                      <FileUp className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Εισαγωγή από αρχείο</span>
                    </button>
                  </div>
                </div>
              ) : displayedItems.length === 0 ? (
                <div className="px-4 py-14 text-center text-[12px] text-fg-3">
                  Δεν βρέθηκαν είδη με αυτά τα φίλτρα.
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {displayedItems.map((item: StockItem) => (
                    <StockCard
                      key={item.id}
                      item={item}
                      onOpenDetails={handleOpenDetails}
                      onOpenNumpad={handleOpenNumpad}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Mobile-only primary action */}
            <button
              onClick={handleOpenAddItem}
              className="fixed bottom-5 right-5 z-40 grid h-12 w-12 place-items-center rounded-full bg-fg text-canvas shadow-lg shadow-black/50 transition-colors hover:bg-white active:bg-fg/90 sm:hidden"
              title="Προσθήκη νέου είδους"
              aria-label="Προσθήκη νέου είδους"
            >
              <Plus className="h-5 w-5" strokeWidth={2.25} />
            </button>
          </div>
        )}

        {activeTab === 'orders' && <OrderListView />}

        {activeTab === 'movements' && <MovementsLogView />}

        {activeTab === 'codes' && <AccessCodesView />}
      </main>

      <ItemDetailSheet
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        item={detailItem}
        onEdit={handleOpenEditItem}
      />

      <NumpadModal
        isOpen={isNumpadOpen}
        onClose={() => setIsNumpadOpen(false)}
        item={numpadItem}
        onSave={(itemId, newQty) => setExactQuantity(itemId, newQty)}
      />

      <ItemModal
        isOpen={isItemModalOpen}
        onClose={() => setIsItemModalOpen(false)}
        itemToEdit={itemToEdit}
      />

      <ImportModal isOpen={isImportOpen} onClose={() => setIsImportOpen(false)} />

      <ToastContainer />
    </div>
  );
};
