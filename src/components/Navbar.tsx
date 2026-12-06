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
  Sun,
  Moon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABEL } from '../lib/roles';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import { useTheme } from '../lib/theme';
import { LogoMark, Wordmark } from './LogoMark';

// Η διαχείριση εργασιών, οι Χρήστες και οι Ειδοποιήσεις ανοίγουν από το μενού χρήστη — δεν είναι καρτέλες.
type Tab = 'stock' | 'jobs' | 'orders' | 'faults' | 'movements' | 'jobsAdmin' | 'projects' | 'usage' | 'codes' | 'settings';

interface NavbarProps {
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  lowStockCount: number;
  faultCount: number;
  /** Νέα έργα που ανατέθηκαν στον Εργάτη και δεν τα έχει ανοίξει ακόμη (πάντα 0 για Διαχειριστή). */
  newJobCount: number;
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
  { id: 'codes', label: 'Μέλη ομάδας', icon: KeyRound },
  { id: 'settings', label: 'Ειδοποιήσεις', icon: Bell },
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  lowStockCount,
  faultCount,
  newJobCount,
}) => {
  const { currentUser, isAdmin, logout } = useAuth();
  const { theme, toggle: toggleTheme } = useTheme();
  const visibleTabs = TABS.filter((tab) => isAdmin || !tab.adminOnly);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const online = useOnlineStatus();
  // Μονόγραμμα 32px στο desktop, 28px στο κινητό (breakpoint `sm` = 640px).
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
      className="sticky top-0 z-40 border-b border-line bg-canvas pt-[env(safe-area-inset-top)]"
    >
      <div className="mx-auto max-w-5xl px-4">
        <div className="flex h-16 items-center justify-between sm:h-20">
          {/* Wordmark: «Depot» στο ίδιο μέγεθος με το «Monteil» */}
          <div className="flex min-w-0 items-center gap-3">
            <LogoMark width={isNarrow ? 28 : 32} className="shrink-0" />
            <Wordmark size={21} className="truncate" />
          </div>

          {/* Account menu */}
          <div className="relative">
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              aria-haspopup="menu"
              aria-expanded={dropdownOpen}
              aria-label={currentUser?.label ? `Μενού χρήστη: ${currentUser.label}` : 'Μενού χρήστη'}
              className={`flex h-11 items-center gap-2.5 rounded-xl border bg-transparent py-1 pl-2 pr-3 text-fg transition-colors duration-[280ms] ease-out hover:bg-surface-3 ${
                dropdownOpen ? 'bg-surface-3' : ''
              } border-line-2`}
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-[0.5px] border-gold bg-transparent font-serif text-[15px] leading-none text-gold">
                {initials}
              </span>
              <span className="hidden max-w-[140px] truncate text-[13px] font-medium sm:inline">
                {currentUser?.label}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-fg-3" strokeWidth={1.4} aria-hidden="true" />
            </button>

            {dropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setDropdownOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 z-50 mt-2 w-[272px] max-w-[calc(100vw-2rem)] rounded-xl border border-line-2 bg-input p-2 shadow-[0_12px_32px_var(--color-shadow)] animate-fade"
                >
                  <div className="flex items-center gap-3 px-2 pb-3 pt-2">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-[0.5px] border-gold bg-transparent font-serif text-[18px] leading-none text-gold">
                      {initials}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-fg">
                        {currentUser?.label}
                      </p>
                      <p className={`mt-0.5 text-[11.5px] font-medium ${currentUser?.role === 'admin' ? 'text-gold' : 'text-fg-2'}`}>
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
                        className="flex h-[42px] w-full items-center gap-3 rounded-xl px-2 text-[13px] text-fg transition-colors hover:bg-surface-3"
                      >
                        <Icon className="h-4 w-4 text-fg-2" strokeWidth={1.4} aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    ))}

                  {!isAdmin && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setActiveTab('settings');
                        setDropdownOpen(false);
                      }}
                      className="flex h-[42px] w-full items-center gap-3 rounded-xl px-2 text-[13px] text-fg transition-colors hover:bg-surface-3"
                    >
                      <Bell className="h-4 w-4 text-fg-2" strokeWidth={1.4} aria-hidden="true" />
                      <span>Ειδοποιήσεις</span>
                    </button>
                  )}

                  <div className="my-1 h-px bg-line" />

                  <div role="group" aria-label="Θέμα" className="flex h-[42px] items-center justify-between gap-3 px-2">
                    <span className="text-[13px] text-fg-2">Θέμα</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={theme === 'dark'}
                      aria-label={theme === 'dark' ? 'Σκούρο θέμα· πατήστε για Ανοιχτό' : 'Ανοιχτό θέμα· πατήστε για Σκούρο'}
                      onClick={toggleTheme}
                      className="flex h-9 items-center gap-0.5 rounded-full border border-line-2 bg-surface-2 p-0.5"
                    >
                      <span className={`grid h-8 w-9 place-items-center rounded-full transition-colors ${theme === 'light' ? 'bg-primary text-on-primary' : 'text-fg-3'}`}>
                        <Sun className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                      </span>
                      <span className={`grid h-8 w-9 place-items-center rounded-full transition-colors ${theme === 'dark' ? 'bg-primary text-on-primary' : 'text-fg-3'}`}>
                        <Moon className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
                      </span>
                    </button>
                  </div>

                  <button
                    role="menuitem"
                    onClick={() => {
                      setDropdownOpen(false);
                      logout();
                    }}
                    className="flex h-[42px] w-full items-center gap-3 rounded-xl px-2 text-[13px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg"
                  >
                    <LogOut className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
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
                style={active ? { boxShadow: 'inset 0 -1px 0 var(--color-accent)' } : undefined}
                className={`relative flex h-[52px] shrink-0 items-center gap-2 text-[13.5px] font-medium transition-colors duration-[280ms] ease-out ${
                  active ? 'text-fg' : 'text-fg-2 hover:text-fg'
                }`}
              >
                <Icon
                  className={`hidden h-4 w-4 sm:block ${active ? 'text-accent-text' : 'text-fg-3'}`}
                  strokeWidth={1.4}
                  aria-hidden="true"
                />
                <span>{label}</span>
                {id === 'orders' && lowStockCount > 0 && (
                  <span className="num rounded-xl bg-surface-3 px-1.5 text-[11px] font-bold leading-5 text-fg-2">
                    {lowStockCount}
                  </span>
                )}
                {id === 'jobs' && newJobCount > 0 && (
                  <span
                    data-new-jobs-badge
                    className="num rounded-xl bg-surface-3 px-1.5 text-[11px] font-bold leading-5 text-fg"
                  >
                    {newJobCount}
                  </span>
                )}
                {id === 'faults' && faultCount > 0 && (
                  <span className="num rounded-xl bg-surface-3 px-1.5 text-[11px] font-bold leading-5 text-fg">
                    {faultCount}
                  </span>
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
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-warn" strokeWidth={1.4} aria-hidden="true" />
          <span className="min-w-0">
            <span className="font-medium">Χωρίς σύνδεση.</span>{' '}
            <span className="text-fg-2">Οι αναφορές θα αποθηκευτούν όταν επανέλθει το internet.</span>
          </span>
        </div>
      )}
    </header>
  );
};
