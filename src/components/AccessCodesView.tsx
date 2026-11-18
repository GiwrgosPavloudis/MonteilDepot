import { useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Mail, Plus, Trash2 } from 'lucide-react';

import clsx from 'clsx';

import { useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import { ROLE_LABEL } from '../lib/roles';
import type { Role } from '../types';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const ROLE_HINT: Record<Role, string> = {
  worker: 'Βλέπει το Απόθεμα και κάνει αναφορές.',
  admin: 'Πλήρης πρόσβαση, μαζί με παραγγελίες, ιστορικό και χρήστες.',
};

type Panel = { id: string; kind: 'password' | 'email' };

export const AccessCodesView: React.FC = () => {
  const { codes, currentUser, addCode, removeCode, changeRole, resetCode, setEmail, resetPassword } = useAuth();
  const { showToast } = useStock();

  const [changingRole, setChangingRole] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState<string | null>(null);

  // Ανοιχτή φόρμα ανά χρήστη: «Ορισμός νέου κωδικού» ή «Ορισμός email».
  const [panel, setPanel] = useState<Panel | null>(null);
  const [panelValue, setPanelValue] = useState('');
  const [panelError, setPanelError] = useState('');
  const [panelSaving, setPanelSaving] = useState(false);
  const [panelShowPassword, setPanelShowPassword] = useState(false);

  // Φόρμα προσθήκης.
  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState('');
  const [email, setEmailValue] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<Role>('worker');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);

  const adminCount = codes.filter((entry) => entry.role === 'admin').length;
  const isLastAdmin = (id: string) =>
    adminCount <= 1 && codes.find((entry) => entry.id === id)?.role === 'admin';

  const openPanel = (id: string, kind: Panel['kind'], initial = '') => {
    setPanel({ id, kind });
    setPanelValue(initial);
    setPanelError('');
    setPanelShowPassword(false);
    setPendingDelete(null);
  };
  const closePanel = () => {
    setPanel(null);
    setPanelValue('');
    setPanelError('');
  };

  const handlePanelSubmit = async (id: string, name: string, kind: Panel['kind']) => {
    if (kind === 'password' && (panelValue.length < MIN_PASSWORD_LENGTH || panelValue.length > MAX_PASSWORD_LENGTH)) {
      setPanelError(`Ο κωδικός πρέπει να έχει από ${MIN_PASSWORD_LENGTH} έως ${MAX_PASSWORD_LENGTH} χαρακτήρες.`);
      return;
    }
    setPanelSaving(true);
    const result = kind === 'password' ? await resetCode(id, panelValue) : await setEmail(id, panelValue);
    setPanelSaving(false);
    if (!result.success) {
      setPanelError(result.message || 'Η αλλαγή απέτυχε.');
      return;
    }
    closePanel();
    showToast(kind === 'password' ? `Ο κωδικός του χρήστη ${name} άλλαξε` : `Το email του χρήστη ${name} ορίστηκε`);
  };

  // Ίδια callable με την οθόνη σύνδεσης (`requestPasswordReset`): ο server απαντά πάντα ok, άρα δεν φαίνεται αν το email
  // παραδόθηκε. Σφάλμα εμφανίζεται μόνο για άκυρο email ή αποτυχία της κλήσης.
  const handleSendReset = async (id: string, name: string, address: string) => {
    setSendingReset(id);
    const result = await resetPassword(address);
    setSendingReset(null);
    showToast(result.success ? `Στάλθηκε email επαναφοράς στον χρήστη ${name}` : (result.message ?? 'Η αποστολή του email απέτυχε.'), {
      tone: result.success ? 'ok' : 'error',
    });
  };

  const resetForm = () => {
    setLabel('');
    setEmailValue('');
    setPassword('');
    setShowPassword(false);
    setRole('worker');
    setError('');
  };

  const cancelForm = () => {
    setShowForm(false);
    resetForm();
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating) return;
    setError('');

    setCreating(true);
    const result = await addCode(label, email, password, role);
    setCreating(false);
    if (!result.success) {
      setError(result.message || 'Δεν ήταν δυνατή η προσθήκη.');
      return;
    }

    showToast(`Ο χρήστης προστέθηκε (${ROLE_LABEL[role]})`);
    setShowForm(false);
    resetForm();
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
    showToast(result.success ? 'Ο χρήστης διαγράφηκε' : result.message || 'Η διαγραφή απέτυχε.', {
      tone: result.success ? 'ok' : 'error',
    });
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
          <h2 className="text-[14px] font-semibold text-fg">Χρήστες</h2>
          <p className="mt-0.5 text-[11.5px] text-fg-3">
            {codes.length} {codes.length === 1 ? 'χρήστης' : 'χρήστες'} · {adminCount}{' '}
            {adminCount === 1 ? 'Διαχειριστής' : 'Διαχειριστές'}
          </p>
        </div>

        <button
          onClick={() => (showForm ? cancelForm() : setShowForm(true))}
          className="btn btn-outline"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          <span>{showForm ? 'Άκυρο' : 'Νέος χρήστης'}</span>
        </button>
      </div>

      {/* Add form */}
      {showForm && (
        <form onSubmit={handleCreate} className="panel space-y-3 p-4 animate-fade" noValidate>
          {error && (
            <p className="rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] font-medium text-danger">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="new-user-name">
                Όνομα *
              </label>
              <input
                id="new-user-name"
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
              <label className="label" htmlFor="new-user-email">
                Email *
              </label>
              <input
                id="new-user-email"
                type="email"
                required
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="π.χ. nikos@example.com"
                value={email}
                onChange={(e) => setEmailValue(e.target.value)}
                className="input"
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="new-user-password">
              Αρχικός κωδικός (τουλάχιστον {MIN_PASSWORD_LENGTH} χαρακτήρες) *
            </label>
            <div className="relative">
              <input
                id="new-user-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD_LENGTH}
                maxLength={MAX_PASSWORD_LENGTH}
                autoComplete="new-password"
                autoCapitalize="none"
                spellCheck={false}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((shown) => !shown)}
                className="absolute right-0 top-0 grid h-full w-11 place-items-center text-fg-3 transition-colors hover:text-fg"
                title={showPassword ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
                aria-label={showPassword ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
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
            <button type="submit" disabled={creating} className="btn btn-primary">
              <Check className="h-3.5 w-3.5" strokeWidth={2.25} />
              <span>Προσθήκη</span>
            </button>
          </div>
        </form>
      )}

      {/* Users — ο κωδικός δεν εμφανίζεται ποτέ· αν ξεχαστεί, ο Διαχειριστής ορίζει νέο ή στέλνει email επαναφοράς. */}
      <section className="panel overflow-hidden">
        <div className="hidden h-9 items-center gap-3 border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3 sm:flex">
          <span className="flex-1">Χρήστης</span>
          <span className="text-right">Ενέργειες</span>
        </div>

        {codes.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-14 text-center">
            <KeyRound className="mb-2 h-5 w-5 text-fg-3" strokeWidth={1.75} />
            <p className="text-[12.5px] font-medium text-fg">Δεν υπάρχει χρήστης</p>
            <p className="mt-1 text-[11.5px] text-fg-3">Προσθέστε έναν χρήστη για να μπορεί να συνδεθεί.</p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {codes.map((entry) => {
              const isCurrent = currentUser?.id === entry.id;
              const lastAdmin = isLastAdmin(entry.id);
              const roleLocked = isCurrent || lastAdmin;
              const deleteLocked = isCurrent || lastAdmin;
              const open = panel?.id === entry.id ? panel.kind : null;

              return (
                <div key={entry.id} className="px-3 py-2.5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      {/* Το όνομα και το email έχουν όλο το πλάτος· ρόλος και ετικέτες πάνε από κάτω,
                          ώστε στα 360px να μη κόβονται. */}
                      <div className="truncate text-[13px] font-medium text-fg">
                        {entry.label}
                        {isCurrent && <span className="font-normal text-fg-3"> (εσύ)</span>}
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-fg-2">
                        {entry.email ?? <span className="text-fg-3">Χωρίς email</span>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-fg-3">
                        {/* Αλλαγή ρόλου: ισχύει αμέσως (ο server ελέγχει Διαχειριστή, τον εαυτό σου και ότι
                            μένει τουλάχιστον ένας Διαχειριστής). */}
                        <select
                          value={entry.role}
                          onChange={(e) => handleRoleChange(entry.id, e.target.value as Role)}
                          disabled={changingRole === entry.id || roleLocked}
                          aria-label={`Ρόλος του χρήστη ${entry.label}`}
                          title={
                            isCurrent
                              ? 'Δεν μπορείτε να αλλάξετε τον δικό σας ρόλο'
                              : lastAdmin
                                ? 'Πρέπει να μείνει τουλάχιστον ένας Διαχειριστής'
                                : 'Αλλαγή ρόλου'
                          }
                          className={clsx(
                            'input h-8 w-auto py-0 pl-2 pr-7 text-[11.5px] font-medium disabled:opacity-60',
                            entry.role === 'admin' ? 'text-fg' : 'text-fg-2'
                          )}
                        >
                          <option value="worker">{ROLE_LABEL.worker}</option>
                          <option value="admin">{ROLE_LABEL.admin}</option>
                        </select>
                        {!entry.email && (
                          <button
                            onClick={() => (open === 'email' ? closePanel() : openPanel(entry.id, 'email'))}
                            aria-expanded={open === 'email'}
                            className="btn btn-outline h-8 px-2 text-[11.5px]"
                          >
                            Ορισμός email
                          </button>
                        )}
                        {formatDate(entry.createdAt) && <span className="truncate">{formatDate(entry.createdAt)}</span>}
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
                            Διαγραφή χρήστη
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => (open === 'password' ? closePanel() : openPanel(entry.id, 'password'))}
                            aria-expanded={open === 'password'}
                            className="btn btn-ghost h-11 min-w-11 px-2.5 text-[12px]"
                            title="Ορισμός νέου κωδικού (ο παλιός δεν μπορεί να εμφανιστεί)"
                            aria-label={`Ορισμός νέου κωδικού για ${entry.label}`}
                          >
                            <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span className="hidden sm:inline">Νέος κωδικός</span>
                          </button>
                          {entry.email && (
                            <button
                              onClick={() => void handleSendReset(entry.id, entry.label, entry.email as string)}
                              disabled={sendingReset === entry.id}
                              className="btn btn-ghost h-11 min-w-11 px-2.5 text-[12px] disabled:opacity-60"
                              title={`Αποστολή email επαναφοράς στο ${entry.email}`}
                              aria-label={`Αποστολή email επαναφοράς στον χρήστη ${entry.label}`}
                            >
                              <Mail className="h-3.5 w-3.5" strokeWidth={1.75} />
                              <span className="hidden sm:inline">Email επαναφοράς</span>
                            </button>
                          )}
                          <button
                            onClick={() => {
                              closePanel();
                              setPendingDelete(entry.id);
                            }}
                            disabled={deleteLocked}
                            className="btn btn-ghost h-11 min-w-11 px-2.5 text-[12px] disabled:opacity-30"
                            title={
                              isCurrent
                                ? 'Δεν μπορείτε να διαγράψετε τον εαυτό σας'
                                : lastAdmin
                                  ? 'Ο τελευταίος Διαχειριστής δεν διαγράφεται'
                                  : 'Διαγραφή χρήστη'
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

                  {open && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handlePanelSubmit(entry.id, entry.label, open);
                      }}
                      className="mt-2 space-y-2 rounded-lg border border-line bg-surface-2/60 p-2.5 animate-fade"
                      noValidate
                    >
                      <label htmlFor={`panel-${entry.id}`} className="label">
                        {open === 'password'
                          ? `Νέος κωδικός για ${entry.label} (τουλάχιστον ${MIN_PASSWORD_LENGTH} χαρακτήρες)`
                          : `Email για ${entry.label}`}
                      </label>
                      <div className="relative">
                        <input
                          id={`panel-${entry.id}`}
                          type={open === 'password' ? (panelShowPassword ? 'text' : 'password') : 'email'}
                          inputMode={open === 'email' ? 'email' : undefined}
                          autoComplete={open === 'password' ? 'new-password' : 'off'}
                          autoCapitalize="none"
                          maxLength={open === 'password' ? MAX_PASSWORD_LENGTH : 254}
                          spellCheck={false}
                          autoFocus
                          value={panelValue}
                          onChange={(e) => {
                            setPanelValue(e.target.value);
                            setPanelError('');
                          }}
                          className={clsx('input h-11', open === 'password' && 'pr-11')}
                        />
                        {open === 'password' && (
                          <button
                            type="button"
                            onClick={() => setPanelShowPassword((shown) => !shown)}
                            className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-fg-3 transition-colors hover:text-fg"
                            title={panelShowPassword ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
                            aria-label={panelShowPassword ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
                            aria-pressed={panelShowPassword}
                          >
                            {panelShowPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        )}
                      </div>
                      {panelError && <p className="text-[11.5px] font-medium text-danger">{panelError}</p>}
                      <p className="text-[11px] leading-5 text-fg-3">
                        {open === 'password'
                          ? 'Ο παλιός κωδικός σταματά να ισχύει και ο χρήστης αποσυνδέεται από τις συσκευές του. Δώστε του τον νέο — δεν θα εμφανιστεί ξανά πουθενά.'
                          : 'Με αυτό το email θα συνδέεται ο χρήστης και θα παίρνει σύνδεσμο επαναφοράς κωδικού.'}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={closePanel} className="btn btn-ghost h-11">
                          Άκυρο
                        </button>
                        <button type="submit" disabled={panelSaving} className="btn btn-outline h-11">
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
        Κάθε άτομο συνδέεται με το δικό του email και κωδικό, ώστε στο ιστορικό να φαίνεται ποιος
        έκανε κάθε κίνηση. Ο <strong className="font-medium text-fg-2">Εργάτης</strong> βλέπει
        το Απόθεμα και κάνει αναφορές· ο{' '}
        <strong className="font-medium text-fg-2">Διαχειριστής</strong> έχει πλήρη πρόσβαση και
        διαχειρίζεται τους χρήστες. Πρέπει να υπάρχει πάντα τουλάχιστον ένας Διαχειριστής.
        Οι κωδικοί δεν εμφανίζονται ποτέ· αν κάποιος ξεχάσει τον δικό του, ορίστε του νέο ή στείλτε του
        email επαναφοράς.
        {pendingDelete && (
          <span className="text-warn">
            {' '}
            Ο χρήστης θα αποσυνδεθεί αμέσως από κάθε συσκευή.
          </span>
        )}
      </p>
    </div>
  );
};
