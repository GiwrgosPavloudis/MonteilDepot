import { useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Plus, Trash2 } from 'lucide-react';

import { CODE_LENGTH, useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';

export const AccessCodesView: React.FC = () => {
  const { codes, currentUser, addCode, removeCode } = useAuth();
  const { showToast } = useStock();

  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const result = await addCode(label, code);
    if (!result.success) {
      setError(result.message || 'Δεν ήταν δυνατή η προσθήκη.');
      return;
    }

    showToast('Ο κωδικός προστέθηκε');
    setLabel('');
    setCode('');
    setShowForm(false);
  };

  const handleRemove = async (id: string) => {
    await removeCode(id);
    setPendingDelete(null);
    showToast('Ο κωδικός διαγράφηκε');
  };

  const cancelForm = () => {
    setShowForm(false);
    setLabel('');
    setCode('');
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
            {codes.length} {codes.length === 1 ? 'κωδικός' : 'κωδικοί'} · ίδια πρόσβαση για όλους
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
                placeholder="π.χ. Νίκος ή Αποθήκη"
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

      {/* Codes */}
      <section className="panel overflow-hidden">
        <div className="hidden h-9 items-center gap-3 border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3 sm:flex">
          <span className="flex-1">Χρήστης</span>
          <span className="w-28">Κωδικός</span>
          <span className="w-44 text-right">Ενέργειες</span>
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
              const isRevealed = revealed === entry.id;

              return (
                <div key={entry.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-fg">
                        {entry.label}
                      </span>
                      {isCurrent && (
                        <span className="shrink-0 rounded border border-line-2 px-1 py-px text-[9.5px] font-medium uppercase tracking-wide text-fg-3">
                          Εσείς
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-fg-3">
                      {formatDate(entry.createdAt)
                        ? `Δημιουργήθηκε ${formatDate(entry.createdAt)}`
                        : 'Ενεργός κωδικός'}
                    </div>
                  </div>

                  <div className="flex w-24 shrink-0 items-center gap-1 sm:w-28">
                    <span className="num text-[12.5px] tracking-[0.25em] text-fg-2">
                      {isRevealed ? entry.code : '••••'}
                    </span>
                    <button
                      onClick={() => setRevealed(isRevealed ? null : entry.id)}
                      className="grid h-7 w-7 place-items-center rounded text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
                      title={isRevealed ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
                      aria-label={isRevealed ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'}
                    >
                      {isRevealed ? (
                        <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ) : (
                        <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>

                  <div className="flex shrink-0 items-center justify-end gap-1.5 sm:w-44">
                    {pendingDelete === entry.id ? (
                      <>
                        <button
                          onClick={() => setPendingDelete(null)}
                          className="btn btn-ghost h-7 px-2 text-[11px]"
                        >
                          Άκυρο
                        </button>
                        <button
                          onClick={() => handleRemove(entry.id)}
                          className="btn btn-danger h-7 px-2 text-[11px]"
                        >
                          Διαγραφή
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => setPendingDelete(entry.id)}
                        className="btn btn-ghost h-7 px-2 text-[11px]"
                        title="Διαγραφή κωδικού"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                        <span className="hidden sm:inline">Διαγραφή</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <p className="px-1 text-[11px] leading-5 text-fg-3">
        Κάθε άτομο χρησιμοποιεί τον δικό του κωδικό, ώστε στο ιστορικό να φαίνεται ποιος
        έκανε κάθε κίνηση. Όλοι οι κωδικοί έχουν τις ίδιες δυνατότητες.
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
