import { useState } from 'react';
import { Check, KeyRound, Plus, Trash2 } from 'lucide-react';

import clsx from 'clsx';

import { CODE_LENGTH, useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import { ROLE_LABEL } from '../lib/roles';
import type { Role } from '../types';

const ROLE_HINT: Record<Role, string> = {
  worker: 'Βλέπει το Απόθεμα και κάνει αναφορές.',
  admin: 'Πλήρης πρόσβαση, μαζί με παραγγελίες, ιστορικό και κωδικούς.',
};

export const AccessCodesView: React.FC = () => {
  const { codes, currentUser, addCode, removeCode, changeRole, resetCode } = useAuth();
  const [changingRole, setChangingRole] = useState<string | null>(null);
  // «Νέος κωδικός»: για ποιον είναι ανοιχτή η φόρμα.
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetValue, setResetValue] = useState('');
  const [resetError, setResetError] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  const openReset = (id: string) => {
    setResetFor(id);
    setResetValue('');
    setResetError('');
    setPendingDelete(null);
  };
  const closeReset = () => {
    setResetFor(null);
    setResetValue('');
    setResetError('');
  };
  const handleReset = async (id: string, name: string) => {
    if (resetValue.length !== CODE_LENGTH) {
      setResetError(`Ο κωδικός πρέπει να έχει ${CODE_LENGTH} ψηφία.`);
      return;
    }
    setSavingReset(true);
    const result = await resetCode(id, resetValue);
    setSavingReset(false);
    if (!result.success) {
      setResetError(result.message || 'Η αλλαγή κωδικού απέτυχε.');
      return;
    }
    closeReset();
    showToast(`Ο κωδικός του χρήστη ${name} άλλαξε`);
  };
  const { showToast } = useStock();

  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState('');
  const [code, setCode] = useState('');
  const [role, setRole] = useState<Role>('worker');
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const adminCount = codes.filter((entry) => entry.role === 'admin').length;
  const isLastAdmin = (id: string) =>
    adminCount <= 1 && codes.find((entry) => entry.id === id)?.role === 'admin';

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const result = await addCode(label, code, role);
    if (!result.success) {
      setError(result.message || 'Δεν ήταν δυνατή η προσθήκη.');
      return;
    }

    showToast(`Ο κωδικός προστέθηκε (${ROLE_LABEL[role]})`);
    setLabel('');
    setCode('');
    setRole('worker');
    setShowForm(false);
  };

  const handleRoleChange = async (id: string, next: Role) => {
    const entry = codes.find((c) => c.id === id);
    if (!entry || entry.role === next) return;
    setChangingRole(id);
    const result = await changeRole(id, next);
    setChangingRole(null);
    showToast(
      result.success
        ? `${entry.label}: ${ROLE_LABEL[next]}`
        : result.message || 'Η αλλαγή ρόλου απέτυχε.',
      { tone: result.success ? 'ok' : 'error' }
    );
  };

  const handleRemove = async (id: string) => {
    const result = await removeCode(id);
    setPendingDelete(null);
    showToast(result.success ? 'Ο κωδικός διαγράφηκε' : result.message || 'Η διαγραφή απέτυχε.');
  };

  const cancelForm = () => {
    setShowForm(false);
    setLabel('');
    setCode('');
    setRole('worker');
    setError('');
  };

  const formatDate = (ts: number) => {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleDateString('el-GR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="space-y-3 safe-bottom">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[14px] font-semibold text-fg">Κωδικοί πρόσβασης</h2>
          <p className="mt-0.5 text-[11.5px] text-fg-3">
            {codes.length} {codes.length === 1 ? 'κωδικός' : 'κωδικοί'} · {adminCount}{' '}
            {adminCount === 1 ? 'Διαχειριστής' : 'Διαχειριστές'}
          </p>
        </div>

        <button
          onClick={() => (showForm ? cancelForm() : setShowForm(true))}
          className="btn btn-outline"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          <span>{showForm ? 'Άκυρο' : 'Νέος κωδικός'}</span>
        </button>
      </div>

      {/* Add form */}
      {showForm && (
        <form onSubmit={handleCreate} className="panel space-y-3 p-4 animate-fade">
          {error && (
            <p className="rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] font-medium text-danger">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Σε ποιον ανήκει *</label>
              <input
                type="text"
                required
                placeholder="π.χ. Νίκος"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="input"
                autoFocus
              />
            </div>

            <div>
              <label className="label">Κωδικός ({CODE_LENGTH} ψηφία) *</label>
              <input
                type="text"
                required
                inputMode="numeric"
                autoComplete="off"
                maxLength={CODE_LENGTH}
                placeholder="••••"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className="input num tracking-[0.35em]"
              />
            </div>
          </div>

          <div>
            <span className="label">Ρόλος</span>
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Ρόλος">
              {(['worker', 'admin'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={role === option}
                  onClick={() => setRole(option)}
                  className={clsx(
                    'h-11 rounded-md border px-2 text-[12.5px] font-medium transition-colors',
                    role === option
                      ? 'border-fg-3 bg-surface-3 text-fg'
                      : 'border-line bg-surface-2 text-fg-3 hover:text-fg-2'
                  )}
                >
                  {ROLE_LABEL[option]}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-fg-3">{ROLE_HINT[role]}</p>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={cancelForm} className="btn btn-ghost">
              Ακύρωση
            </button>
            <button type="submit" className="btn btn-primary">
              <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
              <span>Προσθήκη</span>
            </button>
          </div>
        </form>
      )}

      {/* Codes — ο κωδικός δεν εμφανίζεται ποτέ (αποθηκεύεται μόνο ως hash)· αν ξεχαστεί,
          ο Διαχειριστής ορίζει «Νέο κωδικό». */}
      <section className="panel overflow-hidden">
        <div className="hidden h-9 items-center gap-3 border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3 sm:flex">
          <span className="flex-1">Χρήστης</span>
          <span className="text-right">Ενέργειες</span>
        </div>

        {codes.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-14 text-center">
            <KeyRound className="mb-2 h-5 w-5 text-fg-3" strokeWidth={1.75} />
            <p className="text-[12.5px] font-medium text-fg">Δεν υπάρχει κωδικός</p>
            <p className="mt-1 text-[11.5px] text-fg-3">
              Προσθέστε έναν κωδικό για να συνδεθείτε ξανά.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {codes.map((entry) => {
              const isCurrent = currentUser?.id === entry.id;

              return (
                <div key={entry.id} className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      {/* Το όνομα έχει όλη την πρώτη γραμμή· οι ετικέτες πάνε στη δεύτερη,
                          ώστε στα 360px να μη κόβεται σε «Δ…». */}
                      <div className="truncate text-[13px] font-medium text-fg">{entry.label}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-fg-3">
                        {/* Αλλαγή ρόλου: ισχύει αμέσως (ο server ελέγχει Διαχειριστή και ότι μένει
                            τουλάχιστον ένας Διαχειριστής). */}
                        <select
                          value={entry.role}
                          onChange={(e) => handleRoleChange(entry.id, e.target.value as Role)}
                          disabled={changingRole === entry.id || isLastAdmin(entry.id)}
                          aria-label={`Ρόλος του χρήστη ${entry.label}`}
                          title={isLastAdmin(entry.id) ? 'Πρέπει να μείνει τουλάχιστον ένας Διαχειριστής' : 'Αλλαγή ρόλου'}
                          className={clsx(
                            'input h-8 w-auto py-0 pl-2 pr-7 text-[11.5px] font-medium disabled:opacity-60',
                            entry.role === 'admin' ? 'text-fg' : 'text-fg-2'
                          )}
                        >
                          <option value="worker">{ROLE_LABEL.worker}</option>
                          <option value="admin">{ROLE_LABEL.admin}</option>
                        </select>
                        {isCurrent && (
                          <span className="shrink-0 rounded border border-line-2 px-1 py-px text-[9.5px] font-medium uppercase tracking-wide text-fg-3">
                            Εσείς
                          </span>
                        )}
                        <span className="truncate">
                          {formatDate(entry.createdAt) || 'Ενεργός κωδικός'}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-1">
                      {pendingDelete === entry.id ? (
                        <>
                          <button
                            onClick={() => setPendingDelete(null)}
                            className="btn btn-ghost h-11 px-2.5 text-[12px]"
                          >
                            Άκυρο
                          </button>
                          <button
                            onClick={() => handleRemove(entry.id)}
                            className="btn btn-danger h-11 px-2.5 text-[12px]"
                          >
                            Διαγραφή
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => (resetFor === entry.id ? closeReset() : openReset(entry.id))}
                            aria-expanded={resetFor === entry.id}
                            className="btn btn-ghost h-11 min-w-11 px-2.5 text-[12px]"
                            title="Ορισμός νέου κωδικού (ο παλιός δεν μπορεί να εμφανιστεί)"
                            aria-label={`Νέος κωδικός για ${entry.label}`}
                          >
                            <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span className="hidden sm:inline">Νέος κωδικός</span>
                          </button>
                          <button
                            onClick={() => setPendingDelete(entry.id)}
                            disabled={isLastAdmin(entry.id)}
                            className="btn btn-ghost h-11 min-w-11 px-2.5 text-[12px] disabled:opacity-30"
                            title={
                              isLastAdmin(entry.id)
                                ? 'Ο τελευταίος Διαχειριστής δεν διαγράφεται'
                                : 'Διαγραφή κωδικού'
                            }
                            aria-label={`Διαγραφή του χρήστη ${entry.label}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span className="hidden sm:inline">Διαγραφή</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {resetFor === entry.id && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleReset(entry.id, entry.label);
                      }}
                      className="mt-2 space-y-2 rounded-lg border border-line bg-surface-2/60 p-2.5 animate-fade"
                    >
                      <label htmlFor={`reset-${entry.id}`} className="label">
                        Νέος κωδικός για {entry.label} ({CODE_LENGTH} ψηφία)
                      </label>
                      <input
                        id={`reset-${entry.id}`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        autoFocus
                        maxLength={CODE_LENGTH}
                        placeholder="••••"
                        value={resetValue}
                        onChange={(e) => {
                          setResetValue(e.target.value.replace(/\D/g, ''));
                          setResetError('');
                        }}
                        className="input num h-11 tracking-[0.35em]"
                      />
                      {resetError && <p className="text-[11.5px] font-medium text-danger">{resetError}</p>}
                      <p className="text-[11px] leading-5 text-fg-3">
                        Ο παλιός κωδικός σταματά να ισχύει. Δώστε τον νέο στον χρήστη — δεν θα
                        εμφανιστεί ξανά πουθενά.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={closeReset} className="btn btn-ghost h-11">
                          Άκυρο
                        </button>
                        <button type="submit" disabled={savingReset} className="btn btn-outline h-11">
                          Αποθήκευση
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <p className="px-1 text-[11px] leading-5 text-fg-3">
        Κάθε άτομο χρησιμοποιεί τον δικό του κωδικό, ώστε στο ιστορικό να φαίνεται ποιος
        έκανε κάθε κίνηση. Ο <strong className="font-medium text-fg-2">Εργάτης</strong> βλέπει
        το Απόθεμα και κάνει αναφορές· ο{' '}
        <strong className="font-medium text-fg-2">Διαχειριστής</strong> έχει πλήρη πρόσβαση και
        διαχειρίζεται τους κωδικούς. Πρέπει να υπάρχει πάντα τουλάχιστον ένας Διαχειριστής.
        Οι κωδικοί αποθηκεύονται κρυπτογραφημένοι και δεν εμφανίζονται ξανά· αν κάποιος ξεχάσει
        τον δικό του, ορίστε του «Νέο κωδικό».
        {pendingDelete && pendingDelete === currentUser?.id && (
          <span className="text-warn">
            {' '}
            Αν διαγράψετε τον δικό σας κωδικό, θα αποσυνδεθείτε αμέσως.
          </span>
        )}
      </p>
    </div>
  );
};
