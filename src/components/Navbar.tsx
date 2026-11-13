import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  LogOut,
  KeyRound,
  ChevronDown,
  ShoppingCart,
  History,
  Boxes,
  Package,
  WifiOff,
  Bell,
  ClipboardList,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABEL } from '../lib/roles';
import { useOnlineStatus } from '../lib/useOnlineStatus';

// Η διαχείριση εργασιών, οι Κωδικοί και οι Ειδοποιήσεις ανοίγουν από το μενού χρήστη — δεν είναι καρτέλες.
type Tab = 'stock' | 'jobs' | 'orders' | 'faults' | 'movements' | 'jobsAdmin' | 'projects' | 'usage' | 'codes' | 'settings';

interface NavbarProps {
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  lowStockCount: number;
  faultCount: number;
}

// `adminOnly`: ο Εργάτης βλέπει μόνο Απόθεμα και Εργασίες (τα δεδομένα προστατεύονται και από τα rules).
const TABS: Array<{ id: Tab; label: string; icon: React.ElementType; adminOnly: boolean }> = [
  { id: 'stock', label: 'Απόθεμα', icon: Boxes, adminOnly: false },
  { id: 'jobs', label: 'Εργασίες', icon: ClipboardList, adminOnly: false },
  { id: 'orders', label: 'Παραγγελία', icon: ShoppingCart, adminOnly: true },
  { id: 'faults', label: 'Βλάβες', icon: Wrench, adminOnly: true },
  { id: 'movements', label: 'Ιστορικό', icon: History, adminOnly: true },
];

// Μόνο Διαχειριστής (οι ενέργειές τους προστατεύονται στον server).
const ADMIN_MENU: Array<{ id: Tab; label: string; icon: React.ElementType }> = [
  { id: 'jobsAdmin', label: 'Εργασίες', icon: ClipboardList },
  { id: 'projects', label: 'Έργα', icon: Building2 },
  { id: 'usage', label: 'Κατανάλωση', icon: BarChart3 },
  { id: 'codes', label: 'Διαχείριση κωδικών', icon: KeyRound },
  { id: 'settings', label: 'Ειδοποιήσεις', icon: Bell },
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  lowStockCount,
  faultCount,
}) => {
  const { currentUser, isAdmin, logout } = useAuth();
  const visibleTabs = TABS.filter((tab) => isAdmin || !tab.adminOnly);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const online = useOnlineStatus();

  // Το ύψος του header (αλλάζει με το μήνυμα «Χωρίς σύνδεση») γίνεται CSS μεταβλητή, ώστε
  // η αναζήτηση στο Απόθεμα να «κολλάει» ακριβώς από κάτω του (`top-(--app-header-h)`).
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const update = () =>
      document.documentElement.style.setProperty('--app-header-h', `${header.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  // Χωρίς scrollIntoView, που θα κυλούσε και τη σελίδα.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[data-active="true"]');
    if (!nav || !active) return;
    const offset = active.offsetLeft - nav.offsetLeft;
    if (offset < nav.scrollLeft) nav.scrollTo({ left: offset, behavior: 'smooth' });
    else if (offset + active.offsetWidth > nav.scrollLeft + nav.clientWidth) {
      nav.scrollTo({ left: offset + active.offsetWidth - nav.clientWidth, behavior: 'smooth' });
    }
  }, [activeTab]);

  const initials = (currentUser?.label || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-line bg-canvas/95 pt-[env(safe-area-inset-top)] backdrop-blur-xl"
    >
      <div className="mx-auto max-w-5xl px-4">
        <div className="flex h-14 items-center justify-between">
          {/* Wordmark */}
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-6 w-6 shrink-0 place-items-center rounded-[5px] bg-fg text-canvas">
              <Package className="h-3.5 w-3.5" strokeWidth={2.25} />
            </div>
            <span className="truncate whitespace-nowrap text-[13px] font-semibold tracking-[-0.01em] text-fg">
              Monteil Depot
            </span>
          </div>

          {/* Account menu */}
          <div className="relative">
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="flex h-8 items-center gap-2 rounded-md border border-line bg-surface px-2 text-[12px] font-medium text-fg-2 transition-colors hover:border-line-2 hover:text-fg"
            >
              <span className="grid h-5 w-5 place-items-center rounded-full bg-surface-3 text-[9px] font-semibold tracking-wide text-fg-2">
                {initials}
              </span>
              <span className="max-w-[120px] truncate">{currentUser?.label}</span>
              <ChevronDown className="h-3.5 w-3.5 text-fg-3" />
            </button>

            {dropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setDropdownOpen(false)}
                />
                <div className="absolute right-0 z-50 mt-1.5 w-56 rounded-lg border border-line bg-surface-2 p-1 shadow-xl shadow-black/50 animate-fade">
                  <div className="px-2 pb-2 pt-1.5">
                    <p className="truncate text-[12px] font-medium text-fg">
                      {currentUser?.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-fg-3">
                      {currentUser ? ROLE_LABEL[currentUser.role] : ''}
                    </p>
                  </div>

                  <div className="my-1 h-px bg-line" />

                  {isAdmin &&
                    ADMIN_MENU.map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        onClick={() => {
                          setActiveTab(id);
                          setDropdownOpen(false);
                        }}
                        className="flex h-10 w-full items-center gap-2 rounded-md px-2 text-[12.5px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg"
                      >
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>{label}</span>
                      </button>
                    ))}

                  <button
                    onClick={() => {
                      setDropdownOpen(false);
                      logout();
                    }}
                    className="flex h-10 w-full items-center gap-2 rounded-md px-2 text-[12.5px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-danger"
                  >
                    <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Αποσύνδεση</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Navigation — underline tabs */}
        {/* Στα 360px χωρίς εικονίδια· οι 5 καρτέλες του Διαχειριστή κυλούν οριζόντια, και η ενεργή
            φαίνεται πάντα ολόκληρη. */}
        <nav ref={navRef} className="no-scrollbar -mb-px flex items-stretch gap-3 overflow-x-auto sm:gap-5">
          {visibleTabs.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                data-active={active}
                onClick={() => setActiveTab(id)}
                className={`relative flex h-11 shrink-0 items-center gap-1.5 text-[13px] font-medium transition-colors sm:h-9 sm:text-[12.5px] ${
                  active ? 'text-fg' : 'text-fg-3 hover:text-fg-2'
                }`}
              >
                <Icon className="hidden h-3.5 w-3.5 sm:block" strokeWidth={1.75} />
                <span>{label}</span>
                {id === 'orders' && lowStockCount > 0 && (
                  <span className="num rounded bg-surface-3 px-1 text-[10px] font-medium text-fg-2">
                    {lowStockCount}
                  </span>
                )}
                {id === 'faults' && faultCount > 0 && (
                  <span className="num rounded bg-surface-3 px-1 text-[10px] font-medium text-danger">
                    {faultCount}
                  </span>
                )}
                {active && (
                  <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-fg" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {!online && (
        <div
          role="status"
          className="flex items-center gap-2 border-t border-line bg-surface-2 px-4 py-2 text-[12px] text-fg"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-warn" strokeWidth={2} />
          <span className="min-w-0">
            <span className="font-medium">Χωρίς σύνδεση.</span>{' '}
            <span className="text-fg-2">Οι αναφορές θα αποθηκευτούν όταν επανέλθει το internet.</span>
          </span>
        </div>
      )}
    </header>
  );
};
