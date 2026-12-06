import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { Navbar } from './Navbar';
import { InstallBanner } from './InstallBanner';
import { SearchAndCategoryChips } from './SearchAndCategoryChips';
import { CompactStatsStrip } from './CompactStatsStrip';
import { LowStockStrip } from './LowStockStrip';
import { StockCard, STOCK_ROW_COLUMNS } from './StockCard';
import { PageHeader } from './PageHeader';
import { LogoMark } from './LogoMark';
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
import { LandingScreen } from './LandingScreen';
import { useAuthScreen } from '../lib/authHistory';
import { useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import { useJobs } from '../context/JobsContext';
import { NewJobBanner } from './NewJobBanner';
import { projectKey, writeStored } from '../lib/jobDrafts';
import type { StockItem } from '../types';
import { hasOpenFault, isLowStock, isOutOfStock, isShortage, statusRank } from '../lib/stockStatus';
import { FAVORITES_CATEGORY, matchesCategory, matchesSearch } from '../lib/search';
import { Check, FileUp, ListChecks, Plus, Trash2 } from 'lucide-react';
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

/** Η landing ανοίγει στην παραγωγή· `?screen=login|signup|landing` την παρακάμπτει, και στους emulators (τοπική χρήση, σενάρια e2e) ανοίγει η σύνδεση. */
const initialAuthScreen = (): 'landing' | 'login' | 'signup' => {
  const wanted = new URLSearchParams(window.location.search).get('screen');
  if (wanted === 'landing' || wanted === 'login' || wanted === 'signup') return wanted;
  return import.meta.env.VITE_FIREBASE_EMULATORS === 'true' ? 'login' : 'landing';
};

// Δίχτυ ασφαλείας του ιστορικού: στην παραγωγή πάντα· στους emulators (η σύνδεση είναι η αρχική οθόνη) μόνο με ρητό ?screen=.
const DIRECT_LINK_NET = import.meta.env.VITE_FIREBASE_EMULATORS !== 'true' || new URLSearchParams(window.location.search).has('screen');

export const MainContent: React.FC = () => {
  const { currentUser, isAdmin, loading: authLoading, signupStatus } = useAuth();
  // Οθόνη εκτός σύνδεσης: σύνδεση ή αίτηση για νέο οργανισμό (χωρίς router).
  // Κάθε οθόνη είναι εγγραφή στο ιστορικό, ώστε το «πίσω» από τη σύνδεση να γυρνά στην landing (lib/authHistory.ts).
  // «Συνδεδεμένος» μετρά και ο χρήστης που περιμένει έγκριση (signupStatus, χωρίς currentUser): η αποσύνδεσή του γυρνά στη σύνδεση.
  const { screen: authScreen, go: goAuth, home: goHome } = useAuthScreen(initialAuthScreen, DIRECT_LINK_NET, !!currentUser || !!signupStatus);
  const { items, filters, deleteItems, favorites } = useStock();
  const { newJobs } = useJobs();

  const deepLinkTab = useRef(tabFromUrl(window.location.href));
  const [selectedTab, setActiveTab] = useState<Tab>('stock');
  // Ο Εργάτης βλέπει μόνο Απόθεμα και Εργασίες, ό,τι κι αν έχει μείνει επιλεγμένο (π.χ. αλλαγή ρόλου).
  const activeTab: Tab = isAdmin || selectedTab === 'jobs' || selectedTab === 'settings' ? selectedTab : 'stock';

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

  // Σύνολα για τον υπότιτλο και τις κάρτες (όλη η αποθήκη / τα αστέρια του χρήστη, μόνο υπαρκτά είδη).
  const isEmpty = items.length === 0;
  const warehouseLowCount = useMemo(() => items.filter(isLowStock).length, [items]);
  const warehouseOutCount = useMemo(() => items.filter(isOutOfStock).length, [items]);
  const favoriteCount = useMemo(() => items.filter((item) => favorites.has(item.id)).length, [items, favorites]);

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
        <LogoMark width={40} />
      </div>
    );
  }

  // Σειρά ελέγχων: συνδεδεμένος χωρίς οργανισμό (αίτηση σε αναμονή ή απορριμμένη) → οθόνη αναμονής· καθόλου σύνδεση →
  // σύνδεση ή αίτηση· αλλιώς η εφαρμογή.
  if (!currentUser) {
    if (signupStatus) return <PendingApprovalScreen />;
    if (authScreen === 'landing') return <LandingScreen onLogin={() => goAuth('login')} />;
    return authScreen === 'signup' ? <SignupScreen onLogin={() => goAuth('login')} /> : <LoginScreen onSignup={() => goAuth('signup')} onHome={goHome} />;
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

  // «Άνοιγμα» στο banner: ένα νέο έργο ανοίγει απευθείας, περισσότερα δείχνουν τη λίστα έργων.
  const openNewJobs = () => {
    writeStored(projectKey(currentUser.id), newJobs.length === 1 ? newJobs[0].locationId : '');
    changeTab('jobs');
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
        newJobCount={newJobs.length}
      />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 safe-bottom">
        {activeTab === 'stock' && (
          <div className="space-y-4">
            {/* Τίτλος σελίδας: μόνο από `sm` (στο κινητό το header + η αναζήτηση αρκούν). */}
            <div className="hidden pb-1 pt-4 sm:block">
              <PageHeader
                eyebrow="Αποθήκη"
                title="Απόθεμα"
                subtitle={isEmpty ? 'Δεν υπάρχουν ακόμα είδη' : `${items.length} ${items.length === 1 ? 'είδος' : 'είδη'} · ${warehouseLowCount} με λίγο απόθεμα · ${warehouseOutCount} ${warehouseOutCount === 1 ? 'τελείωσε' : 'τελείωσαν'}`}
                actions={
                  isAdmin ? (
                    <>
                      <button type="button" onClick={() => setIsImportOpen(true)} className="btn btn-outline">
                        <FileUp className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                        <span>Εισαγωγή</span>
                      </button>
                      <button type="button" onClick={handleOpenAddItem} className={isEmpty ? 'btn btn-outline' : 'btn btn-primary'}>
                        <Plus className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                        <span>Νέο είδος</span>
                      </button>
                    </>
                  ) : undefined
                }
              />
            </div>

            {/* Αναζήτηση + κατηγορίες μένουν σταθερές κάτω από το header κατά την κύλιση.
                Το -mt-4 «τρώει» το padding του main ώστε να ακουμπά στο header. */}
            <div className="sticky top-(--app-header-h) z-30 -mx-4 -mt-4 border-b border-line bg-canvas px-4 pb-3 pt-3 sm:mt-0 sm:border-transparent">
              <SearchAndCategoryChips
                onRefresh={handleManualRefresh}
                isRefreshing={isRefreshing}
              />
            </div>

            {/* Μόνο για Εργάτη (το `newJobs` είναι κενό για Διαχειριστή). */}
            <NewJobBanner jobs={newJobs} onOpen={openNewJobs} />

            {/* Χωρίς είδη δεν υπάρχει τίποτα να φιλτράρει: μένουν μόνο η κεφαλίδα, η αναζήτηση και η κάρτα «άδεια». */}
            {!isEmpty && (
              <CompactStatsStrip
                totalCount={segmentedTotalCount}
                lowCount={segmentedLowCount}
                outCount={segmentedOutCount}
                favoriteCount={favoriteCount}
              />
            )}

            {/* Ο Εργάτης βλέπει μόνο το πλήθος· τον σύνδεσμο «Λίστα παραγγελίας» μόνο ο Διαχειριστής. */}
            <LowStockStrip
              totalWarehouseLowCount={totalWarehouseLow}
              onGoToOrders={isAdmin ? () => changeTab('orders') : undefined}
            />

            <section className="panel overflow-hidden">
              {isEmpty ? null : selecting ? (
                <div className="flex h-12 items-center justify-between border-b border-line pl-4 pr-1.5">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    disabled={displayedItems.length === 0}
                    className="flex h-11 items-center gap-2 rounded-xl pr-2 text-[12px] font-medium text-fg-2 transition-colors hover:text-fg disabled:opacity-40"
                  >
                    <span
                      className={clsx(
                        'grid h-5 w-5 place-items-center rounded-xl border transition-colors',
                        allVisibleSelected ? 'border-fg-2 bg-surface-3 text-fg' : 'border-line-2 bg-transparent'
                      )}
                    >
                      {allVisibleSelected && <Check className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden="true" />}
                    </span>
                    <span>
                      Επιλογή όλων <span className="num text-fg-3">({displayedItems.length})</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={exitSelection}
                    className="flex h-11 items-center rounded-xl px-3 text-[12px] font-semibold text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
                  >
                    Τέλος
                  </button>
                </div>
              ) : (
              <div className="flex h-12 items-center justify-between border-b border-line pl-4 pr-1.5">
                <div className="flex items-center gap-2">
                  <span className="th">Είδη</span>
                  <span className="num text-[12px] font-bold text-fg-2">{displayedItems.length}</span>
                </div>

                {/* Ενέργειες Διαχειριστή — ο server τις απορρίπτει και για Εργάτη. Το «Εισαγωγή» και το «Νέο είδος»
                    του desktop είναι στην κεφαλίδα της σελίδας· εδώ μόνο η «Επιλογή» και, στο κινητό, η εισαγωγή. */}
                {isAdmin && (
                <div className="flex items-center gap-1">
                  {items.length > 0 && (
                    <button
                      onClick={() => setSelecting(true)}
                      className="flex h-11 items-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
                      title="Επιλογή ειδών για διαγραφή"
                    >
                      <ListChecks className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                      <span>Επιλογή</span>
                    </button>
                  )}

                  <button
                    onClick={() => setIsImportOpen(true)}
                    className="grid h-11 w-11 place-items-center rounded-xl text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg sm:hidden"
                    title="Εισαγωγή από αρχείο"
                    aria-label="Εισαγωγή από αρχείο"
                  >
                    <FileUp className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                  </button>
                </div>
                )}
              </div>
              )}

              {/* Επικεφαλίδες στηλών (desktop) — ίδιες στήλες με τη γραμμή του StockCard. */}
              {!selecting && displayedItems.length > 0 && (
                <div
                  className={clsx('hidden items-center gap-x-5 border-b border-line px-4 py-2.5 sm:grid', STOCK_ROW_COLUMNS)}
                  aria-hidden="true"
                >
                  <span className="th pl-8">Είδος</span>
                  <span className="th text-right">Υπάρχουν</span>
                  <span className="th text-right">Ελάχιστο</span>
                  <span className="th">Αναφορά</span>
                </div>
              )}

              {items.length === 0 ? (
                <div className="toile flex flex-col items-center px-4 py-16 text-center sm:py-20">
                  <LogoMark width={52} />
                  <h2 className="font-title mt-6 text-[30px] leading-tight text-fg">Η αποθήκη είναι άδεια</h2>
                  <p className="mt-3 max-w-[420px] text-[15px] leading-6 text-fg-2">
                    {isAdmin
                      ? 'Προσθέστε το πρώτο είδος χειροκίνητα ή ανεβάστε αρχείο CSV, PDF ή Word με όλα τα είδη μαζί.'
                      : 'Ο Διαχειριστής δεν έχει προσθέσει ακόμη είδη.'}
                  </p>
                  {isAdmin && (
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button onClick={handleOpenAddItem} className="btn btn-primary">
                      <Plus className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
                      <span>Προσθήκη είδους</span>
                    </button>
                    <button onClick={() => setIsImportOpen(true)} className="btn btn-outline">
                      <FileUp className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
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
                  <div className="panel mx-auto flex max-w-5xl items-center gap-2 p-2 pl-3">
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
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.4} />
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
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.4} />
                          <span>Διαγραφή</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </>
            ) : isAdmin && items.length > 0 && (
              <>
                {/* Χώρος στο τέλος της λίστας ώστε το σταθερό κουμπί να μην καλύπτει τα κουμπιά
                    αναφοράς του τελευταίου είδους (μόνο στο κινητό). */}
                <div className="h-20 sm:hidden" aria-hidden />
                {/* Mobile-only primary action: σταθερό κάτω, όλο το πλάτος, 52px */}
                <div data-add-bar className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:hidden">
                  <button
                    onClick={handleOpenAddItem}
                    className="btn btn-primary h-[52px] w-full"
                    aria-label="Προσθήκη νέου είδους"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    <span>Νέο είδος</span>
                  </button>
                </div>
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

        {isAdmin && activeTab === 'faults' && <FaultsView onOpenDetails={handleOpenDetails} />}

        {isAdmin && activeTab === 'movements' && <MovementsLogView />}

        {isAdmin && activeTab === 'codes' && <AccessCodesView />}

        {activeTab === 'settings' && <NotificationSettingsView />}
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
