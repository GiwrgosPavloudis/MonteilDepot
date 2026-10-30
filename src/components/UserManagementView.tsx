import { useState } from 'react';
import { Plus, Shield, Check } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import type { UserRole } from '../types';

export const UserManagementView: React.FC = () => {
  const { users, addUser, toggleUserActive, updateUserRole } = useAuth();
  const { showToast } = useStock();

  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [error, setError] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Εισάγετε όνομα χρήστη');
      return;
    }
    if (pin.length < 4) {
      setError('Το PIN πρέπει να έχει τουλάχιστον 4 ψηφία');
      return;
    }

    await addUser(name.trim(), pin.trim(), role);
    showToast('Ο χρήστης προστέθηκε');
    setName('');
    setPin('');
    setRole('staff');
    setShowAddForm(false);
    setError('');
  };

  const initials = (value: string) =>
    value
      .replace(/\(.*?\)/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase();

  return (
    <div className="space-y-3 safe-bottom">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[14px] font-semibold text-fg">Χρήστες</h2>
          <p className="mt-0.5 text-[11.5px] text-fg-3">
            {users.length} {users.length === 1 ? 'λογαριασμός' : 'λογαριασμοί'} · πρόσβαση
            προσωπικού
          </p>
        </div>

        <button
          onClick={() => setShowAddForm(!showAddForm)}
          className="btn btn-outline"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          <span>{showAddForm ? 'Άκυρο' : 'Νέος χρήστης'}</span>
        </button>
      </div>

      {/* Add form */}
      {showAddForm && (
        <form onSubmit={handleCreate} className="panel space-y-3 p-4 animate-fade">
          {error && (
            <p className="rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] font-medium text-danger">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Όνομα χρήστη *</label>
              <input
                type="text"
                required
                placeholder="π.χ. Κώστας"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input"
              />
            </div>

            <div>
              <label className="label">PIN σύνδεσης (4–6 ψηφία) *</label>
              <input
                type="text"
                required
                inputMode="numeric"
                maxLength={6}
                placeholder="••••"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                className="input num tracking-[0.3em]"
              />
            </div>
          </div>

          <div>
            <label className="label">Ρόλος</label>
            <div className="inline-flex gap-1 rounded-md border border-line bg-canvas p-0.5">
              <button
                type="button"
                onClick={() => setRole('staff')}
                className={`h-7 rounded px-2.5 text-[11.5px] font-medium transition-colors ${
                  role === 'staff'
                    ? 'bg-surface-3 text-fg'
                    : 'text-fg-3 hover:text-fg-2'
                }`}
              >
                Προσωπικό
              </button>
              <button
                type="button"
                onClick={() => setRole('admin')}
                className={`h-7 rounded px-2.5 text-[11.5px] font-medium transition-colors ${
                  role === 'admin'
                    ? 'bg-surface-3 text-fg'
                    : 'text-fg-3 hover:text-fg-2'
                }`}
              >
                Διαχειριστής
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="btn btn-ghost"
            >
              Ακύρωση
            </button>
            <button type="submit" className="btn btn-primary">
              <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
              <span>Αποθήκευση</span>
            </button>
          </div>
        </form>
      )}

      {/* Users */}
      <section className="panel overflow-hidden">
        <div className="hidden h-9 items-center gap-3 border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3 sm:flex">
          <span className="flex-1">Χρήστης</span>
          <span className="w-44 text-right">Ενέργειες</span>
        </div>

        <div className="divide-y divide-line">
          {users.map((u) => (
            <div key={u.uid} className="flex items-center gap-3 px-3 py-2.5">
              <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface-3 text-[9.5px] font-semibold tracking-wide text-fg-2">
                {initials(u.displayName)}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-medium text-fg">
                    {u.displayName}
                  </span>
                  <span
                    className={`shrink-0 rounded border px-1 py-px text-[9.5px] font-medium uppercase tracking-wide ${
                      u.role === 'admin'
                        ? 'border-accent/40 text-accent-2'
                        : 'border-line text-fg-3'
                    }`}
                  >
                    {u.role === 'admin' ? 'Admin' : 'Staff'}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-fg-3">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${u.active ? 'bg-ok' : 'bg-fg-3'}`}
                  />
                  {u.active ? 'Ενεργός' : 'Ανενεργός'}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => updateUserRole(u.uid, u.role === 'admin' ? 'staff' : 'admin')}
                  className="btn btn-ghost h-7 px-2 text-[11px]"
                  title="Αλλαγή ρόλου"
                >
                  <Shield className="h-3 w-3" strokeWidth={1.75} />
                  <span>{u.role === 'admin' ? 'Σε Staff' : 'Σε Admin'}</span>
                </button>

                <button
                  onClick={() => toggleUserActive(u.uid)}
                  className={`btn h-7 px-2 text-[11px] ${
                    u.active ? 'btn-ghost' : 'btn-outline'
                  }`}
                >
                  {u.active ? 'Απενεργοποίηση' : 'Ενεργοποίηση'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
