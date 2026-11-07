import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, CloudOff, Minus, Plus, Search, X } from 'lucide-react';
import clsx from 'clsx';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import {
  anomalyAverage,
  bottleLabels,
  consumedAmount,
  formatAmount,
  JOB_CONFIG,
  packageLabel,
  REMAINING_OPTIONS,
  summarizeBottles,
} from '../lib/consumption';
import { matchesSearch, normalizeSearch } from '../lib/search';
import { formatReportTime } from '../lib/stockStatus';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import type { Job, JobConsumable, JobLocation, StockItem } from '../types';
import { JobPhoto } from './JobPhoto';

const MAX_SUGGESTIONS = 8;
const SUBMITTED_SHOWN = 10;

// Στη συσκευή: το σχόλιο που δεν έχει υποβληθεί και το έργο που ήταν ανοιχτό. Οι καταχωρήσεις
// αποθηκεύονται με κάθε πάτημα (Firestore της συσκευής ή localStorage).
const noteKey = (jobId: string) => `stocktracer_job_draft_v2_${jobId}`;
const projectKey = (userId: string) => `stocktracer_job_project_v1_${userId}`;

const readStored = (key: string): string => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

const writeStored = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // storage full or unavailable — μένει μόνο στη μνήμη
  }
};

export const JobTotals: React.FC<{ bottles: JobConsumable[] }> = ({ bottles }) => {
  const totals = summarizeBottles(bottles);
  const returning = totals.reduce((sum, total) => sum + total.returning, 0);
  return (
    <section className="panel overflow-hidden">
      <div className="divide-y divide-line">
        {totals.map((total) => (
          <div key={total.productId} data-total={total.productName} className="flex items-center justify-between gap-3 px-3 py-2.5">
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-fg">{total.productName}</div>
              <div className="num mt-0.5 text-[11.5px] text-fg-3">
                {total.bottles} {total.bottles === 1 ? 'μπουκάλι' : 'μπουκάλια'}
              </div>
            </div>
            <span className="num shrink-0 text-[14px] font-semibold text-fg">{formatAmount(total.consumed)}</span>
          </div>
        ))}
      </div>
      <p className="border-t border-line px-3 py-2.5 text-[12px] text-fg-2">
        Επιστρέφουν στην αποθήκη: <span className="num font-medium text-fg">{returning}</span>{' '}
        {returning === 1 ? 'μπουκάλι' : 'μπουκάλια'}
      </p>
    </section>
  );
};

export const AnomalyCard: React.FC<{ productName: string; consumed: number; average: number }> = ({
  productName,
  consumed,
  average,
}) => (
  <div role="status" data-anomaly={productName} className="rounded-lg border border-warn/50 bg-warn/10 px-3 py-2.5">
    <p className="flex items-center gap-1.5 text-[13px] font-medium text-warn">
      <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
      Πάνω από το συνηθισμένο
    </p>
    <p className="mt-1 text-[12px] leading-5 text-fg-2">
      {productName}: <span className="num">{formatAmount(consumed)}</span> · μέσος όρος έργου{' '}
      <span className="num">{formatAmount(average)}</span>
    </p>
  </div>
);

// ── Πεδίο «Έργο»: πληκτρολογείς, διαλέγεις υπάρχον ή φτιάχνεις νέο ──

const ProjectField: React.FC<{
  selected: JobLocation | null;
  statusOf: (projectId: string) => string | null;
  onPick: (project: JobLocation) => void;
  onClear: () => void;
}> = ({ selected, statusOf, onPick, onClear }) => {
  const { locations, createProject } = useJobs();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const typed = normalizeSearch(query);
  const exact = locations.find((location) => normalizeSearch(location.name) === typed);
  // Πρώτα όσα έχουν ανοιχτή εργασία, μετά αλφαβητικά (η λίστα έρχεται ταξινομημένη).
  const suggestions = locations
    .filter((location) => (location.active || location === exact) && normalizeSearch(location.name).includes(typed))
    .sort((a, b) => Number(Boolean(statusOf(b.id))) - Number(Boolean(statusOf(a.id))))
    .slice(0, MAX_SUGGESTIONS);

  const pick = (project: JobLocation) => {
    setQuery('');
    onPick(project);
  };
  const create = () => pick(createProject(query));

  if (selected) {
    return (
      <div>
        <label className="label" htmlFor="job-project">Έργο</label>
        <div className="relative">
          <input id="job-project" readOnly value={selected.name} className="input h-11 pr-11 font-medium" />
          <button
            type="button"
            onClick={() => {
              onClear();
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
            aria-label="Αλλαγή έργου"
            className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-fg-3 transition-colors hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {selected.address && <p className="mt-1 truncate text-[11.5px] text-fg-3">{selected.address}</p>}
      </div>
    );
  }

  return (
    <div>
      <label className="label" htmlFor="job-project">Έργο</label>
      <input
        ref={inputRef}
        id="job-project"
        role="combobox"
        aria-expanded
        aria-controls="job-project-list"
        aria-autocomplete="list"
        autoComplete="off"
        maxLength={80}
        placeholder="Γράψε ή διάλεξε έργο"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !typed) return;
          e.preventDefault();
          if (exact) pick(exact);
          else create();
        }}
        className="input h-11"
      />
      <div id="job-project-list" role="listbox" aria-label="Έργα" className="panel mt-2 divide-y divide-line overflow-hidden">
        {suggestions.map((location) => (
          <button
            key={location.id}
            type="button"
            role="option"
            aria-selected={false}
            onClick={() => pick(location)}
            className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-surface-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-fg">{location.name}</span>
              {location.address && <span className="block truncate text-[11.5px] text-fg-3">{location.address}</span>}
            </span>
            {statusOf(location.id) && <span className="shrink-0 text-[11px] font-medium text-accent-2">{statusOf(location.id)}</span>}
          </button>
        ))}
        {typed && !exact && (
          <button
            type="button"
            role="option"
            aria-selected={false}
            onClick={create}
            className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            <Plus className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span className="min-w-0 truncate">Νέο έργο «{query.trim()}»</span>
          </button>
        )}
        {!typed && suggestions.length === 0 && (
          <p className="px-3 py-4 text-center text-[12px] text-fg-3">Γράψε το όνομα του έργου για να το δημιουργήσεις.</p>
        )}
      </div>
    </div>
  );
};

// ── Υλικά: τι έχεις μαζί σου και πόσο έμεινε ──

const ProductRow: React.FC<{
  name: string;
  packageSizeMl: number;
  bottles: JobConsumable[];
  labels: Map<string, string | null>;
  onAdd?: () => void;
  onRemove: (bottle: JobConsumable) => void;
  onRemaining: (bottle: JobConsumable, value: number) => void;
}> = ({ name, packageSizeMl, bottles, labels, onAdd, onRemove, onRemaining }) => {
  const count = bottles.length;
  // Διόρθωση: φεύγει πρώτα μπουκάλι χωρίς τιμή, αλλιώς το τελευταίο.
  const toRemove = [...bottles].reverse().find((b) => b.remainingFraction === null) ?? bottles[count - 1];

  return (
    <div data-product={name} className={clsx('px-3 py-2.5 transition-colors', count > 0 && 'bg-surface-2/60 ring-1 ring-inset ring-fg-3')}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-fg">{name}</div>
          <div className="mt-0.5 text-[11.5px] text-fg-3">{packageLabel(packageSizeMl)}</div>
        </div>
        {count === 0 ? (
          <button type="button" onClick={onAdd} disabled={!onAdd} className="btn btn-outline h-11 shrink-0 px-3">
            Προσθήκη
          </button>
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => onRemove(toRemove)} aria-label={`Ένα λιγότερο: ${name}`} className="btn btn-outline h-11 w-11 p-0">
              <Minus className="h-4 w-4" strokeWidth={2} />
            </button>
            <span className="num w-7 text-center text-[14px] font-semibold text-fg">{count}</span>
            <button type="button" onClick={onAdd} disabled={!onAdd} aria-label={`Ένα περισσότερο: ${name}`} className="btn btn-outline h-11 w-11 p-0">
              <Plus className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        )}
      </div>

      {bottles.map((bottle) => (
        <div key={bottle.id} data-bottle={name} className="mt-2.5 space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
            <span className={bottle.remainingFraction === null ? 'text-fg-3' : 'text-fg-2'}>
              {bottle.remainingFraction === null
                ? 'Δεν έχει επιλεγεί ακόμα'
                : `Κατανάλωση: ${formatAmount(consumedAmount(bottle.packageSizeSnapshot, bottle.remainingFraction))}`}
            </span>
            {labels.get(bottle.id) && <span className="num shrink-0 text-fg-3">{labels.get(bottle.id)}</span>}
          </div>
          <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label={`Πόσο έμεινε: ${name}`}>
            {REMAINING_OPTIONS.map((option) => {
              const active = bottle.remainingFraction === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onRemaining(bottle, option.value)}
                  className={clsx(
                    'h-12 min-w-0 rounded-md border text-[12px] font-medium transition-colors',
                    active ? 'border-fg bg-fg text-canvas' : 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg'
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

// ── Κλείσιμο: φωτογραφία, σύνολα, προειδοποίηση, σχόλιο, υποβολή ──

const JobCloseout: React.FC<{ job: Job; bottles: JobConsumable[] }> = ({ job, bottles }) => {
  const { saveCheckoutPhoto, submitJob, locationHistory } = useJobs();
  const { showToast } = useStock();
  const online = useOnlineStatus();
  const fileInput = useRef<HTMLInputElement>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [note, setNote] = useState(() => readStored(noteKey(job.id)));

  const ready = bottles.filter((bottle) => bottle.remainingFraction !== null).length;
  const hasPhoto = Boolean(job.checkoutPhotoUrl || job.photoPending);
  const canSubmit = ready === bottles.length && bottles.length > 0 && (hasPhoto || !JOB_CONFIG.requireCheckoutPhoto);

  const warnings = summarizeBottles(bottles).flatMap((total) => {
    const average = anomalyAverage(total.consumed, locationHistory(job.locationId, total.productId, job.id));
    return average === null ? [] : [{ ...total, average }];
  });

  const handlePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setSavingPhoto(true);
    try {
      await saveCheckoutPhoto(job, file);
    } catch (err) {
      console.warn('Photo save failed:', err);
      showToast('Η φωτογραφία δεν αποθηκεύτηκε. Δοκίμασε ξανά.', { tone: 'error' });
    } finally {
      setSavingPhoto(false);
    }
  };

  return (
    <>
      <section className="panel space-y-2 p-3">
        {hasPhoto && <JobPhoto job={job} className="max-h-48 w-full rounded-md border border-line object-cover" />}
        <input ref={fileInput} type="file" accept="image/*" capture="environment" onChange={handlePhoto} className="hidden" />
        <button type="button" disabled={savingPhoto} onClick={() => fileInput.current?.click()} className="btn btn-outline h-12 w-full">
          <Camera className="h-4 w-4" strokeWidth={1.75} />
          <span>{hasPhoto ? 'Νέα φωτογραφία' : 'Φωτογραφία όλων μαζί (απόδειξη)'}</span>
        </button>
        {job.photoPending && (
          <p className="flex items-center gap-1.5 text-[11.5px] text-warn">
            <CloudOff className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            {online ? 'Η φωτογραφία ανεβαίνει…' : 'Η φωτογραφία θα ανέβει όταν επανέλθει η σύνδεση.'}
          </p>
        )}
      </section>

      <JobTotals bottles={bottles} />
      {warnings.map((warning) => (
        <AnomalyCard key={warning.productId} productName={warning.productName} consumed={warning.consumed} average={warning.average} />
      ))}

      <div>
        <label className="label" htmlFor="job-note">Σχόλιο</label>
        <textarea
          id="job-note"
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            writeStored(noteKey(job.id), e.target.value);
          }}
          placeholder="Προαιρετικό"
          className="input h-auto resize-none py-2 leading-5"
        />
      </div>

      <p className="text-[11.5px] leading-5 text-fg-3">
        Όλα αποθηκεύονται αυτόματα: μπορείς να φύγεις και να συνεχίσεις αργότερα από το ίδιο έργο. Με την
        υποβολή η εργασία κλείνει και δεν αλλάζει.
      </p>

      <div className="h-20" aria-hidden />
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl">
        <div className="mx-auto max-w-5xl">
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              submitJob(job, note);
              writeStored(noteKey(job.id), '');
            }}
            className="btn btn-primary h-12 w-full"
          >
            Υποβολή · <span className="num">{ready}</span> από <span className="num">{bottles.length}</span> έτοιμα
          </button>
        </div>
      </div>
    </>
  );
};

/**
 * Καταχώρηση εργασίας σε μία σελίδα: διαλέγεις έργο και αμέσως από κάτω συμπληρώνεις τα υλικά.
 * Κάθε πάτημα αποθηκεύεται, οπότε ένα έργο με ανοιχτή εργασία συνεχίζει από εκεί που έμεινε. Μετά
 * την υποβολή το ίδιο έργο ξεκινά νέα εργασία.
 */
export const JobEntryPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { items } = useStock();
  const { locations, jobs, consumables, loading, addBottle, removeBottle, setRemaining } = useJobs();
  const uid = currentUser?.id ?? '';
  const [projectId, setProjectIdState] = useState(() => readStored(projectKey(uid)));
  const [search, setSearch] = useState('');

  const setProjectId = (id: string) => {
    setProjectIdState(id);
    writeStored(projectKey(uid), id);
    setSearch('');
  };

  const mine = useMemo(() => jobs.filter((job) => job.workerId === uid), [jobs, uid]);
  const openJobOf = (id: string) =>
    mine.find((job) => job.locationId === id && job.status === 'in_progress') ??
    mine.find((job) => job.locationId === id && job.status === 'assigned');

  // Χωρίς αποθηκευμένο έργο: ανοίγει η εργασία σε εξέλιξη, μία φορά.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || loading) return;
    autoOpened.current = true;
    const running = mine.find((job) => job.status === 'in_progress');
    if (!readStored(projectKey(uid)) && running) setProjectIdState(running.locationId);
  }, [loading, mine, uid]);

  const job = projectId ? openJobOf(projectId) : undefined;
  // Το έργο από τη λίστα· αν δεν έχει φτάσει ακόμη (ή απενεργοποιήθηκε), από το αντίγραφο της εργασίας.
  const project: JobLocation | null = projectId
    ? (locations.find((location) => location.id === projectId) ??
      (job
        ? { id: job.locationId, name: job.locationName, address: job.locationAddress, active: true, createdAt: job.createdAt }
        : null))
    : null;

  const bottles = useMemo(
    () =>
      job
        ? consumables
            .filter((bottle) => bottle.jobId === job.id)
            .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        : [],
    [consumables, job]
  );
  const labels = bottleLabels(bottles);

  const products = useMemo(
    () => items.filter((item) => item.kind === 'consumable' && item.usageActive && item.packageSizeMl),
    [items]
  );

  // Ενεργά προϊόντα + όσα έχουν ήδη μπουκάλια (ακόμη κι αν απενεργοποιήθηκαν στο μεταξύ).
  const rows = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; packageSizeMl: number; item?: StockItem }>();
    products.forEach((item) => byId.set(item.id, { id: item.id, name: item.name, packageSizeMl: item.packageSizeMl ?? 0, item }));
    bottles.forEach((bottle) => {
      if (!byId.has(bottle.productId)) {
        byId.set(bottle.productId, { id: bottle.productId, name: bottle.productName, packageSizeMl: bottle.packageSizeSnapshot });
      }
    });
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, 'el'));
  }, [products, bottles]);
  const visibleRows = rows.filter((row) => matchesSearch(row, search));

  const submitted = mine.filter((j) => j.status === 'submitted');
  const lastSubmitted = project ? submitted.find((j) => j.locationId === project.id) : undefined;
  const lastBottles = lastSubmitted ? consumables.filter((bottle) => bottle.jobId === lastSubmitted.id) : [];

  const statusOf = (id: string) => {
    const open = openJobOf(id);
    if (!open) return null;
    return open.status === 'in_progress' ? 'Σε εξέλιξη' : 'Ανατέθηκε';
  };

  return (
    <div className="space-y-3 safe-bottom">
      <ProjectField selected={project} statusOf={statusOf} onPick={(picked) => setProjectId(picked.id)} onClear={() => setProjectId('')} />

      {project ? (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3" strokeWidth={1.75} />
            <input
              type="text"
              placeholder="Αναζήτηση προϊόντος"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input h-11 pl-8"
            />
          </div>

          {visibleRows.length === 0 ? (
            <section className="panel px-4 py-10 text-center text-[12px] text-fg-3">
              {rows.length === 0 ? 'Δεν υπάρχουν ενεργά προϊόντα. Ζήτησε από τον Διαχειριστή να τα προσθέσει.' : 'Δεν βρέθηκε προϊόν.'}
            </section>
          ) : (
            <section className="panel divide-y divide-line overflow-hidden">
              {visibleRows.map((row) => (
                <ProductRow
                  key={row.id}
                  name={row.name}
                  packageSizeMl={row.packageSizeMl}
                  bottles={bottles.filter((bottle) => bottle.productId === row.id)}
                  labels={labels}
                  onAdd={row.item ? () => addBottle(project, job, row.item as StockItem) : undefined}
                  onRemove={removeBottle}
                  onRemaining={setRemaining}
                />
              ))}
            </section>
          )}

          {job && bottles.length > 0 && <JobCloseout key={job.id} job={job} bottles={bottles} />}

          {bottles.length === 0 && lastSubmitted && (
            <div className="space-y-2" data-last-submission>
              <p className="text-[11.5px] font-medium text-fg-3">
                Τελευταία υποβολή{lastSubmitted.checkoutAt ? ` · ${formatReportTime(lastSubmitted.checkoutAt)}` : ''}
              </p>
              {lastBottles.length > 0 && <JobTotals bottles={lastBottles} />}
            </div>
          )}
        </>
      ) : (
        submitted.length > 0 && (
          <section className="panel overflow-hidden">
            <div className="flex h-9 items-center gap-2 border-b border-line px-3">
              <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">Ολοκληρωμένες</span>
              <span className="num text-[11px] text-fg-3">{submitted.length}</span>
            </div>
            <div className="divide-y divide-line">
              {submitted.slice(0, SUBMITTED_SHOWN).map((j) => (
                <div key={j.id} data-job={j.locationName} className="px-3 py-2.5">
                  <div className="truncate text-[13px] font-medium text-fg">{j.locationName}</div>
                  <div className="mt-0.5 truncate text-[11.5px] text-fg-3">
                    Υποβλήθηκε{j.checkoutAt ? ` ${formatReportTime(j.checkoutAt)}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )
      )}
    </div>
  );
};
