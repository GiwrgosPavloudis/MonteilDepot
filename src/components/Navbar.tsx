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
  WifiOff,
  Bell,
  ClipboardList,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABEL } from '../lib/roles';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import { LogoMark, Wordmark } from './LogoMark';

// Η διαχείριση εργασιών, οι Χρήστες και οι Ειδοποιήσεις ανοίγουν από το μενού χρήστη — δεν είναι καρτέλες.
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
  { id: 'codes', label: 'Χρήστες', icon: KeyRound },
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
  // Wordmark 28px στο desktop, 23px στο κινητό (breakpoint `sm` = 640px).
  const [isNarrow, setIsNarrow] = useState(() => window.matchMedia('(max-width: 639px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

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
        <div className="flex h-16 items-center justify-between sm:h-20">
          {/* Wordmark: «Depot» στο ίδιο μέγεθος με το «Monteil» */}
          <div className="flex min-w-0 items-center gap-3">
            <LogoMark width={26} className="shrink-0" />
            <Wordmark size={isNarrow ? 23 : 28} className="truncate" />
          </div>

          {/* Account menu */}
          <div className="relative">
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              aria-haspopup="menu"
              aria-expanded={dropdownOpen}
              aria-label={currentUser?.label ? `Μενού χρήστη: ${currentUser.label}` : 'Μενού χρήστη'}
              className={`flex h-11 items-center gap-2.5 rounded-full border bg-surface py-1 pl-1.5 pr-3 text-fg transition-colors hover:bg-surface-2 ${
                dropdownOpen ? 'border-gold' : 'border-line-2'
              }`}
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-gold bg-primary font-serif text-[16px] font-semibold leading-none text-fg">
                {initials}
              </span>
              <span className="hidden max-w-[140px] truncate text-[12px] font-bold tracking-[0.06em] sm:inline">
                {currentUser?.label}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-fg-3" aria-hidden="true" />
            </button>

            {dropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setDropdownOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 z-50 mt-2 w-[272px] max-w-[calc(100vw-2rem)] rounded-[14px] border border-line-2 bg-surface p-2 shadow-[0_24px_60px_rgba(0,0,0,0.55)] animate-fade"
                >
                  <div className="flex items-center gap-3 px-2 pb-3 pt-2">
                    <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-gold bg-primary font-serif text-[18px] font-semibold leading-none text-fg">
                      {initials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-fg">
                        {currentUser?.label}
                      </p>
                      <p className="mt-0.5 text-[11.5px] font-medium text-gold">
                        {currentUser ? ROLE_LABEL[currentUser.role] : ''}
                      </p>
                    </div>
                  </div>

                  <div className="my-1 h-px bg-line" />

                  {isAdmin &&
                    ADMIN_MENU.map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        role="menuitem"
                        onClick={() => {
                          setActiveTab(id);
                          setDropdownOpen(false);
                        }}
                        className="flex h-[42px] w-full items-center gap-3 rounded-[10px] px-2 text-[13px] text-fg transition-colors hover:bg-surface-2"
                      >
                        <Icon className="h-4 w-4 text-gold" strokeWidth={1.75} aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    ))}

                  {isAdmin && <div className="my-1 h-px bg-line" />}

                  <button
                    role="menuitem"
                    onClick={() => {
                      setDropdownOpen(false);
                      logout();
                    }}
                    className="flex h-[42px] w-full items-center gap-3 rounded-[10px] px-2 text-[13px] text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
                  >
                    <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Αποσύνδεση</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Navigation — underline tabs */}
        {/* Στο κινητό χωρίς εικονίδια· οι καρτέλες του Διαχειριστή κυλούν οριζόντια, και η ενεργή
            φαίνεται πάντα ολόκληρη. */}
        <nav ref={navRef} aria-label="Κύρια πλοήγηση" className="no-scrollbar -mb-px flex items-stretch gap-5 overflow-x-auto sm:gap-7">
          {visibleTabs.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                data-active={active}
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(id)}
                className={`relative flex h-[52px] shrink-0 items-center gap-2 text-[13.5px] transition-colors ${
                  active ? 'font-semibold text-fg' : 'font-medium text-fg-2 hover:text-fg'
                }`}
              >
                <Icon
                  className={`hidden h-4 w-4 sm:block ${active ? 'text-gold' : 'text-fg-3'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{label}</span>
                {id === 'orders' && lowStockCount > 0 && (
                  <span className="num rounded-full bg-surface-3 px-1.5 text-[11px] font-bold leading-5 text-fg-2">
                    {lowStockCount}
                  </span>
                )}
                {id === 'faults' && faultCount > 0 && (
                  <span className="num rounded-full bg-surface-3 px-1.5 text-[11px] font-bold leading-5 text-danger">
                    {faultCount}
                  </span>
                )}
                {active && (
                  <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-gold" />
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
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-warn" strokeWidth={2} aria-hidden="true" />
          <span className="min-w-0">
            <span className="font-medium">Χωρίς σύνδεση.</span>{' '}
            <span className="text-fg-2">Οι αναφορές θα αποθηκευτούν όταν επανέλθει το internet.</span>
          </span>
        </div>
      )}
    </header>
  );
};
