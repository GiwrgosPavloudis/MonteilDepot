import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { Navbar } from './Navbar';
import { InstallBanner } from './InstallBanner';
import { SearchAndCategoryChips } from './SearchAndCategoryChips';
import { CompactStatsStrip } from './CompactStatsStrip';
import { LowStockStrip } from './LowStockStrip';
import { StockCard } from './StockCard';
import { ItemDetailSheet } from './ItemDetailSheet';
import { ItemModal } from './ItemModal';
import { ImportModal } from './ImportModal';
import { OrderListView } from './OrderListView';
import { FaultsView } from './FaultsView';
import { JobsAdminView } from './JobsAdminView';
import { JobsView } from './JobsView';
import { MovementsLogView } from './MovementsLogView';
import { AccessCodesView } from './AccessCodesView';
import { NotificationSettingsView } from './NotificationSettingsView';
import { ToastContainer } from './ToastContainer';
import { LoginScreen } from './LoginScreen';
import { PendingApprovalScreen } from './PendingApprovalScreen';
import { SignupScreen } from './SignupScreen';
import { useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import type { StockItem } from '../types';
import { hasOpenFault, isLowStock, isOutOfStock, isShortage, statusRank } from '../lib/stockStatus';
import { FAVORITES_CATEGORY, matchesCategory, matchesSearch } from '../lib/search';
import { Boxes, Check, FileUp, ListChecks, Plus, Trash2 } from 'lucide-react';
import clsx from 'clsx';

type Tab = 'stock' | 'jobs' | 'orders' | 'faults' | 'movements' | 'jobsAdmin' | 'projects' | 'usage' | 'codes' | 'settings';

const TABS: readonly Tab[] = ['stock', 'jobs', 'orders', 'faults', 'movements', 'jobsAdmin', 'projects', 'usage', 'codes', 'settings'];

/** `/?tab=orders` (π.χ. από το πάτημα μιας ειδοποίησης) → καρτέλα. */
const tabFromUrl = (url: string): Tab | null => {
  let parsed: URL;
  try {
    parsed = new URL(url, window.location.origin);
  } catch {
    return null;
  }
  if (parsed.origin !== window.location.origin) return null;
  const tab = parsed.searchParams.get('tab');
  return TABS.includes(tab as Tab) ? (tab as Tab) : null;
};

export const MainContent: React.FC = () => {
  const { currentUser, isAdmin, loading: authLoading, signupStatus } = useAuth();
  // Οθόνη εκτός σύνδεσης: σύνδεση ή αίτηση για νέο οργανισμό (χωρίς router).
  const [authScreen, setAuthScreen] = useState<'login' | 'signup'>('login');
  const { items, filters, deleteItems, favorites } = useStock();

  const deepLinkTab = useRef(tabFromUrl(window.location.href));
  const [selectedTab, setActiveTab] = useState<Tab>('stock');
  // Ο Εργάτης βλέπει μόνο Απόθεμα και Εργασίες, ό,τι κι αν έχει μείνει επιλεγμένο (π.χ. αλλαγή ρόλου).
  const activeTab: Tab = isAdmin || selectedTab === 'jobs' ? selectedTab : 'stock';

  // Μαζική επιλογή/διαγραφή ειδών.
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  // Modals
  const [detailItem, setDetailItem] = useState<StockItem | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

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
  // Η σειρά της λίστας δεν ξαναϋπολογίζεται όταν ο χρήστης βάζει/βγάζει αστέρι (κανόνας 3):
  // ένα είδος που βγαίνει από τα «Συχνά» φεύγει με την ανανέωση, όχι κάτω από το δάχτυλο.
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;

  // Αναζήτηση (χωρίς τόνους/πεζά-κεφαλαία) + κατηγορία ή «Συχνά».
  const matchesScope = (item: StockItem, favoriteIds: ReadonlySet<string>) =>
    matchesSearch(item, filters.search) && matchesCategory(item, filters.category, favoriteIds);

  // 1. Calculate Warehouse-Wide Totals for Admin & Navbar (regardless of active category/search filter)
  const totalWarehouseLow = useMemo(() => {
    return items.filter(isShortage).length;
  }, [items]);

  // Ανοιχτές βλάβες μηχανημάτων (αριθμός στην καρτέλα «Βλάβες»· δεν μετράνε στην έλλειψη).
  const openFaultCount = useMemo(() => items.filter(hasOpenFault).length, [items]);

  // 2. Calculate Scoped Items for Segmented Control counts (follows selected category & search)
  const scopedCategoryItems = items.filter((item) => matchesScope(item, favorites));

  const segmentedTotalCount = scopedCategoryItems.length;
  // Τα φίλτρα «Λίγο έμεινε» και «Τελείωσε» δεν επικαλύπτονται: κάθε είδος μετράει σε ένα.
  // Η μπάρα «x είδη σε έλλειψη» και η Παραγγελία μετρούν και τα δύο (totalWarehouseLow).
  const segmentedLowCount = scopedCategoryItems.filter(isLowStock).length;
  const segmentedOutCount = scopedCategoryItems.filter(isOutOfStock).length;

  // 3. Compute and Freeze Sort Order (ONLY on filter changes, explicit refresh, or initial load)
  const recalculateSortOrder = useCallback(() => {
    const currentItems = itemsRef.current;
    if (currentItems.length === 0) return;

    // Filter by search, category («Συχνά» μετρά τα αστέρια τη στιγμή της ανανέωσης), and status
    const filtered = currentItems.filter((item) => {
      if (
        !matchesSearch(item, filters.search) ||
        !matchesCategory(item, filters.category, favoritesRef.current)
      ) {
        return false;
      }
      // Status filter
      // Η κατάσταση είναι πεδίο του είδους, όχι αποτέλεσμα της ποσότητας.
      if (filters.status === 'out') {
        return isOutOfStock(item);
      }
      if (filters.status === 'low') {
        return isLowStock(item);
      }
      return true;
    });

    // Sort order: εξαντλημένα → σε έλλειψη → υπόλοιπα, αλφαβητικά μέσα σε κάθε ομάδα.
    const sorted = [...filtered].sort(
      (a, b) => statusRank(a) - statusRank(b) || a.name.localeCompare(b.name, 'el')
    );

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
        // Check if it matches active search and category
        if (!currentSet.has(item.id) && matchesScope(item, favoritesRef.current)) {
          newIds.push(item.id);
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

  // Κάθε νέα σύνδεση ξεκινά από το απόθεμα, εκτός αν η εφαρμογή άνοιξε με `/?tab=`. Η συνεδρία
  // επανέρχεται μετά το πρώτο render, οπότε ο σύνδεσμος κρατιέται μέχρι να υπάρξει χρήστης.
  useEffect(() => {
    setActiveTab(deepLinkTab.current ?? 'stock');
    if (currentUser) deepLinkTab.current = null;
    setSelecting(false);
    setSelectedIds(new Set());
    setConfirmBulkDelete(false);
  }, [currentUser?.id]);

  const exitSelection = () => {
    setSelecting(false);
    setSelectedIds(new Set());
    setConfirmBulkDelete(false);
  };

  const changeTab = (tab: Tab) => {
    setActiveTab(tab);
    exitSelection();
  };

  // Πάτημα ειδοποίησης: η εφαρμογή ανοίγει στο `/?tab=orders`, ή —αν είναι ήδη ανοιχτή— ο
  // service worker στέλνει μήνυμα `open-url`. Ο Εργάτης μένει πάντα στο Απόθεμα (activeTab).
  useEffect(() => {
    if (deepLinkTab.current) window.history.replaceState(null, '', window.location.pathname);
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      // Μόνο μηνύματα service worker του δικού μας origin. Το `controller` δεν κάνει: είναι null στην πρώτη φόρτωση και
      // αλλάζει μετά από ενημέρωση του SW, ενώ το μήνυμα μπορεί να έρχεται από τον νέο worker.
      if (!(event.source instanceof ServiceWorker) || new URL(event.source.scriptURL).origin !== window.location.origin) return;
      if (event.data?.type !== 'open-url') return;
      const tab = tabFromUrl(String(event.data.url));
      if (tab) setActiveTab(tab);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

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

  // Σειρά ελέγχων: συνδεδεμένος χωρίς οργανισμό (αίτηση σε αναμονή ή απορριμμένη) → οθόνη αναμονής· καθόλου σύνδεση →
  // σύνδεση ή αίτηση· αλλιώς η εφαρμογή.
  if (!currentUser) {
    if (signupStatus) return <PendingApprovalScreen />;
    return authScreen === 'signup' ? <SignupScreen onLogin={() => setAuthScreen('login')} /> : <LoginScreen onSignup={() => setAuthScreen('signup')} />;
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

  // Μετράνε μόνο τα επιλεγμένα που φαίνονται με τα τρέχοντα φίλτρα, ώστε να μη
  // διαγραφεί κάτι που ο χρήστης δεν βλέπει.
  const selectedVisible = displayedItems.filter((item) => selectedIds.has(item.id));
  const allVisibleSelected =
    displayedItems.length > 0 && selectedVisible.length === displayedItems.length;

  const toggleSelect = (item: StockItem) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setConfirmBulkDelete(false);
    setSelectedIds(allVisibleSelected ? new Set() : new Set(displayedItems.map((item) => item.id)));
  };

  const handleBulkDelete = async () => {
    setIsBulkDeleting(true);
    const ok = await deleteItems(selectedVisible.map((item) => item.id));
    setIsBulkDeleting(false);
    if (ok) exitSelection();
    else setConfirmBulkDelete(false);
  };

  const handleOpenDetails = (item: StockItem) => {
    setDetailItem(item);
    setIsDetailOpen(true);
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
        setActiveTab={changeTab}
        lowStockCount={totalWarehouseLow}
        faultCount={openFaultCount}
      />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 safe-bottom">
        {activeTab === 'stock' && (
          <div className="space-y-3">
            {/* Αναζήτηση + κατηγορίες μένουν σταθερές κάτω από το header κατά την κύλιση.
                Το -mt-4 «τρώει» το padding του main ώστε να ακουμπά στο header. */}
            <div className="sticky top-(--app-header-h) z-30 -mx-4 -mt-4 border-b border-line bg-canvas/95 px-4 pb-2.5 pt-3 backdrop-blur-xl">
              <SearchAndCategoryChips
                onRefresh={handleManualRefresh}
                isRefreshing={isRefreshing}
              />
            </div>

            <CompactStatsStrip
              totalCount={segmentedTotalCount}
              lowCount={segmentedLowCount}
              outCount={segmentedOutCount}
            />

            {/* Ο Εργάτης βλέπει μόνο το πλήθος· τον σύνδεσμο «Λίστα παραγγελίας» μόνο ο Διαχειριστής. */}
            <LowStockStrip
              totalWarehouseLowCount={totalWarehouseLow}
              onGoToOrders={isAdmin ? () => changeTab('orders') : undefined}
            />

            <section className="panel overflow-hidden">
              {selecting ? (
                <div className="flex h-10 items-center justify-between border-b border-line pl-3 pr-1.5">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    disabled={displayedItems.length === 0}
                    className="flex h-8 items-center gap-2 rounded pr-2 text-[11.5px] font-medium text-fg-2 transition-colors hover:text-fg disabled:opacity-40"
                  >
                    <span
                      className={clsx(
                        'grid h-5 w-5 place-items-center rounded border transition-colors',
                        allVisibleSelected ? 'border-fg bg-fg text-canvas' : 'border-line-2 bg-surface-2'
                      )}
                    >
                      {allVisibleSelected && <Check className="h-3.5 w-3.5" strokeWidth={2.75} />}
                    </span>
                    <span>
                      Επιλογή όλων <span className="num text-fg-3">({displayedItems.length})</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={exitSelection}
                    className="flex h-7 items-center rounded px-2 text-[11.5px] font-medium text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
                  >
                    Τέλος
                  </button>
                </div>
              ) : (
              <div className="flex h-10 items-center justify-between border-b border-line pl-3 pr-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                    Είδη
                  </span>
                  <span className="num text-[11px] text-fg-3">{displayedItems.length}</span>
                </div>

                {/* Ενέργειες Διαχειριστή — ο server τις απορρίπτει και για Εργάτη. */}
                {isAdmin && (
                <div className="flex items-center gap-1">
                  {items.length > 0 && (
                    <button
                      onClick={() => setSelecting(true)}
                      className="flex h-7 items-center gap-1 rounded px-2 text-[11.5px] font-medium text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
                      title="Επιλογή ειδών για διαγραφή"
                    >
                      <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                      <span className="hidden sm:inline">Επιλογή</span>
                    </button>
                  )}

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
                )}
              </div>
              )}

              {items.length === 0 ? (
                <div className="flex flex-col items-center px-4 py-16 text-center">
                  <Boxes className="mb-2 h-5 w-5 text-fg-3" strokeWidth={1.75} />
                  <p className="text-[12.5px] font-medium text-fg">Η αποθήκη είναι άδεια</p>
                  <p className="mt-1 max-w-[260px] text-[11.5px] leading-5 text-fg-3">
                    {isAdmin
                      ? 'Προσθέστε το πρώτο είδος χειροκίνητα ή ανεβάστε αρχείο CSV, PDF ή Word με όλα τα είδη μαζί.'
                      : 'Ο Διαχειριστής δεν έχει προσθέσει ακόμη είδη.'}
                  </p>
                  {isAdmin && (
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
                  )}
                </div>
              ) : displayedItems.length === 0 ? (
                <div className="px-4 py-14 text-center text-[12px] text-fg-3">
                  {filters.category === FAVORITES_CATEGORY && !filters.search
                    ? 'Δεν έχετε ακόμη συχνά είδη. Πατήστε το αστέρι δίπλα σε ένα είδος για να το βρίσκετε εδώ.'
                    : 'Δεν βρέθηκαν είδη με αυτά τα φίλτρα.'}
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {displayedItems.map((item: StockItem) => (
                    <StockCard
                      key={item.id}
                      item={item}
                      onOpenDetails={handleOpenDetails}
                      selecting={selecting}
                      selected={selectedIds.has(item.id)}
                      onToggleSelect={toggleSelect}
                    />
                  ))}
                </div>
              )}
            </section>

            {selecting ? (
              <>
                {/* Χώρος ώστε η μπάρα να μην κρύβει την τελευταία γραμμή */}
                <div className="h-20" aria-hidden />

                <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 safe-bottom animate-sheet">
                  <div className="panel mx-auto flex max-w-5xl items-center gap-2 p-2 pl-3 shadow-lg shadow-black/40">
                    {confirmBulkDelete ? (
                      <>
                        <p className="min-w-0 flex-1 text-[12px] leading-4 text-fg">
                          Διαγραφή{' '}
                          <span className="num font-medium">{selectedVisible.length}</span>{' '}
                          {selectedVisible.length === 1 ? 'είδους' : 'ειδών'};
                          <span className="block text-[11px] text-fg-3">
                            Το ιστορικό κινήσεων κρατιέται.
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDelete(false)}
                          disabled={isBulkDeleting}
                          className="btn btn-ghost h-11"
                        >
                          Άκυρο
                        </button>
                        <button
                          type="button"
                          onClick={handleBulkDelete}
                          disabled={isBulkDeleting}
                          className="btn btn-danger h-11"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>{isBulkDeleting ? 'Διαγραφή…' : 'Διαγραφή'}</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="min-w-0 flex-1 text-[12px] text-fg-2">
                          {selectedVisible.length === 0 ? (
                            'Επιλέξτε είδη'
                          ) : (
                            <>
                              <span className="num font-medium text-fg">{selectedVisible.length}</span>{' '}
                              {selectedVisible.length === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}
                            </>
                          )}
                        </p>
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDelete(true)}
                          disabled={selectedVisible.length === 0}
                          className="btn btn-danger h-11 disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>Διαγραφή</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </>
            ) : isAdmin && (
              <>
                {/* Χώρος στο τέλος της λίστας ώστε το «+» να μην καλύπτει τα κουμπιά
                    αναφοράς του τελευταίου είδους (μόνο στο κινητό, όπου υπάρχει το «+»). */}
                <div className="h-16 sm:hidden" aria-hidden />
                {/* Mobile-only primary action */}
                <button
                  onClick={handleOpenAddItem}
                  className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-40 grid h-12 w-12 place-items-center rounded-full bg-fg text-canvas shadow-lg shadow-black/50 transition-colors hover:bg-white active:bg-fg/90 sm:hidden"
                  title="Προσθήκη νέου είδους"
                  aria-label="Προσθήκη νέου είδους"
                >
                  <Plus className="h-5 w-5" strokeWidth={2.25} />
                </button>
              </>
            )}
          </div>
        )}

        {activeTab === 'jobs' && <JobsView onNewItem={isAdmin ? handleOpenAddItem : undefined} />}

        {/* Για Εργάτη το activeTab είναι μόνο 'stock' ή 'jobs'· ο διπλός έλεγχος είναι για ασφάλεια. */}
        {isAdmin && activeTab === 'jobsAdmin' && <JobsAdminView key="jobs" section="jobs" />}
        {isAdmin && activeTab === 'projects' && <JobsAdminView key="locations" section="locations" />}
        {isAdmin && activeTab === 'usage' && <JobsAdminView key="usage" section="usage" />}

        {isAdmin && activeTab === 'orders' && <OrderListView />}

        {isAdmin && activeTab === 'faults' && <FaultsView />}

        {isAdmin && activeTab === 'movements' && <MovementsLogView />}

        {isAdmin && activeTab === 'codes' && <AccessCodesView />}

        {isAdmin && activeTab === 'settings' && <NotificationSettingsView />}
      </main>

      <ItemDetailSheet
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        item={detailItem}
        onEdit={handleOpenEditItem}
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
