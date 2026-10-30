import React, { useState } from 'react';
import {
  LogOut,
  Users,
  ChevronDown,
  ShoppingCart,
  History,
  Boxes,
  Package,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

type Tab = 'stock' | 'orders' | 'movements' | 'users';

interface NavbarProps {
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  lowStockCount: number;
}

const TABS: Array<{ id: Tab; label: string; icon: React.ElementType }> = [
  { id: 'stock', label: 'Απόθεμα', icon: Boxes },
  { id: 'orders', label: 'Παραγγελία', icon: ShoppingCart },
  { id: 'movements', label: 'Ιστορικό', icon: History },
  { id: 'users', label: 'Χρήστες', icon: Users },
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  lowStockCount,
}) => {
  const { currentUser, isAdmin, logout } = useAuth();
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const initials = (currentUser?.displayName || '?')
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-xl">
      <div className="mx-auto max-w-5xl px-4">
        <div className="flex h-14 items-center justify-between">
          {/* Wordmark */}
          <div className="flex items-center gap-2.5">
            <div className="grid h-6 w-6 place-items-center rounded-[5px] bg-fg text-canvas">
              <Package className="h-3.5 w-3.5" strokeWidth={2.25} />
            </div>
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-fg">
              StockTracer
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
              <span className="max-w-[120px] truncate">{currentUser?.displayName}</span>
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
                      {currentUser?.displayName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-fg-3">
                      {isAdmin ? 'Διαχειριστής' : 'Προσωπικό'}
                    </p>
                  </div>

                  <div className="my-1 h-px bg-line" />

                  {isAdmin && (
                    <button
                      onClick={() => {
                        setActiveTab('users');
                        setDropdownOpen(false);
                      }}
                      className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg"
                    >
                      <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Διαχείριση χρηστών</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      setDropdownOpen(false);
                      logout();
                    }}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] text-fg-2 transition-colors hover:bg-surface-3 hover:text-danger"
                  >
                    <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Αποσύνδεση</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Admin navigation — underline tabs */}
        {isAdmin && (
          <nav className="no-scrollbar -mb-px flex items-stretch gap-5 overflow-x-auto">
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  className={`relative flex h-9 shrink-0 items-center gap-1.5 text-[12.5px] font-medium transition-colors ${
                    active ? 'text-fg' : 'text-fg-3 hover:text-fg-2'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{label}</span>
                  {id === 'orders' && lowStockCount > 0 && (
                    <span className="num rounded bg-surface-3 px-1 text-[10px] font-medium text-fg-2">
                      {lowStockCount}
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-fg" />
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </header>
  );
};
