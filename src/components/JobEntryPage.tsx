import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, MapPin, Plus, X } from 'lucide-react';
import clsx from 'clsx';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { isCheckoutReady, jobStep, returningText, sortBottles, summarizeBottles } from '../lib/consumption';
import type { JobStepOverride } from '../lib/consumption';
import { projectKey, readStored, writeStored } from '../lib/jobDrafts';
import { normalizeSearch } from '../lib/search';
import { formatReportTime } from '../lib/stockStatus';
import type { Job, JobConsumable, JobLocation } from '../types';
import { JobCheckinStep } from './JobCheckinStep';
import { JobCheckoutStep } from './JobCheckoutStep';
import { JobDetailsSheet } from './JobDetailsSheet';
import { ProductTotals } from './JobParts';
import { JobSummaryStep } from './JobSummaryStep';

const MAX_SUGGESTIONS = 8;
const SUBMITTED_SHOWN = 10;

// ── Πεδίο «Έργο»: πληκτρολογείς, διαλέγεις υπάρχον ή φτιάχνεις νέο ──

const ProjectField: React.FC<{
  selected: JobLocation | null;
  statusOf: (projectId: string) => string | null;
  /** Ανατεθειμένο έργο που ο Εργάτης δεν έχει ανοίξει ακόμη. */
  isNew: (projectId: string) => boolean;
  onPick: (project: JobLocation) => void;
  onClear: () => void;
}> = ({ selected, statusOf, isNew, onPick, onClear }) => {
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
          <input
            id="job-project"
            readOnly
            value={selected.name}
            className="input h-12 rounded-xl border-accent bg-accent/[0.06] pl-11 pr-12 text-[15px] font-semibold"
          />
          <span className="pointer-events-none absolute left-3 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-xl bg-accent text-canvas">
            <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
          </span>
          <button
            type="button"
            onClick={() => {
              onClear();
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
            aria-label="Αλλαγή έργου"
            className="absolute right-0 top-0 grid h-12 w-12 place-items-center text-fg-3 transition-colors hover:text-fg"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {selected.address && <p className="mt-1.5 truncate text-[12px] text-fg-2">{selected.address}</p>}
      </div>
    );
  }

  return (
    <div>
      <label className="label" htmlFor="job-project">Έργο</label>
      <input
        ref={inputRef}
        id="job-project"
        aria-controls="job-project-list"
        autoComplete="off"
        maxLength={80}
        placeholder="Γράψτε ή διαλέξτε έργο"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !typed) return;
          e.preventDefault();
          if (exact) pick(exact);
          else create();
        }}
        className="input h-12 rounded-xl"
      />
      <div id="job-project-list" role="radiogroup" aria-label="Έργα" className="mt-3 space-y-2">
        {suggestions.map((location) => (
          <label
            key={location.id}
            className="relative flex min-h-[68px] cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left transition-colors hover:bg-surface-2 has-[:checked]:border-accent has-[:checked]:bg-accent/[0.06] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-2"
          >
            <input
              type="radio"
              name="job-project"
              value={location.id}
              checked={false}
              onChange={() => pick(location)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line-2 bg-surface-2 text-fg-2">
              <MapPin className="h-5 w-5" strokeWidth={1.4} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-fg">{location.name}</span>
              {location.address && <span className="block truncate text-[12.5px] text-fg-2">{location.address}</span>}
              {statusOf(location.id) && isNew(location.id) && (
                <span data-new-job className="mt-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold text-fg">
                  <span className="diamond diamond-filled dot-glow text-accent" aria-hidden="true" />
                  Νέο · {statusOf(location.id)}
                </span>
              )}
            </span>
            {statusOf(location.id) && !isNew(location.id) && (
              <span className="shrink-0 text-[11.5px] font-semibold text-fg-2">{statusOf(location.id)}</span>
            )}
          </label>
        ))}
        {typed && !exact && (
          <button
            type="button"
            role="option"
            aria-selected={false}
            onClick={create}
            className="flex min-h-12 w-full items-center gap-2 rounded-xl border border-dashed border-line-2 px-4 py-2 text-left text-[14px] font-semibold text-fg transition-colors hover:bg-surface-2"
          >
            <Plus className="h-4 w-4 shrink-0 text-fg-2" strokeWidth={1.4} aria-hidden="true" />
            <span className="min-w-0 truncate">Νέο έργο «{query.trim()}»</span>
          </button>
        )}
        {!typed && suggestions.length === 0 && (
          <p className="px-3 py-4 text-center text-[13px] text-fg-3">Γράψτε το όνομα του έργου για να το δημιουργήσετε.</p>
        )}
      </div>
    </div>
  );
};

const LAST_SUBMISSION_ITEMS = 'last-submission-items';

/** Η τελευταία υποβολή ως μία κάρτα: κλειστή από προεπιλογή, ανοίγει τα είδη με πάτημα. */
const LastSubmissionCard: React.FC<{
  job: Job;
  bottles: JobConsumable[];
  onDetails: () => void;
}> = ({ job, bottles, onDetails }) => {
  const [open, setOpen] = useState(false);
  const products = summarizeBottles(bottles).length;
  const meta = [
    job.checkoutAt ? formatReportTime(job.checkoutAt) : '',
    products > 0 ? `${products} ${products === 1 ? 'προϊόν' : 'προϊόντα'}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <section data-last-submission className="overflow-hidden rounded-xl border border-line bg-surface">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? LAST_SUBMISSION_ITEMS : undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-start gap-2 px-4 py-3 text-left transition-colors hover:bg-surface-2"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[11.5px] font-semibold text-fg-2">Τελευταία υποβολή</span>
          <span className="mt-1 block truncate text-[15px] font-semibold text-fg">{job.locationName}</span>
          {meta && <span className="num mt-0.5 block truncate text-[11.5px] text-fg-3">{meta}</span>}
          {products > 0 && (
            <span className="mt-1 block text-[12px] text-fg-2">
              Επιστρέφουν στην αποθήκη: <span className="num font-medium text-fg">{returningText(bottles)}</span>
            </span>
          )}
        </span>
        <ChevronDown className={clsx('mt-0.5 h-4 w-4 shrink-0 text-fg-3 transition-transform', open && 'rotate-180')} strokeWidth={1.4} aria-hidden="true" />
      </button>

      {open && (
        <div id={LAST_SUBMISSION_ITEMS} className="border-t border-line">
          <ProductTotals bottles={bottles} showFinished />
          <div className="border-t border-line p-1.5">
            <button
              type="button"
              onClick={onDetails}
              aria-label={`Λεπτομέρειες εργασίας: ${job.locationName}`}
              className="btn btn-ghost w-full"
            >
              Λεπτομέρειες
              <ChevronRight className="h-4 w-4" strokeWidth={1.4} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

/**
 * Καταχώρηση εργασίας σε τρία βήματα, κάτω από το πεδίο «Έργο». Το βήμα προκύπτει από την κατάσταση
 * της εργασίας (`jobStep`): χωρίς εργασία ή ανατεθειμένη → Check-in, σε εξέλιξη → Check-out. Το
 * `view` κρατά μόνο τη μετάβαση του χρήστη (πίσω για διόρθωση, μπροστά στη σύνοψη), και χάνεται σε
 * reload. Μετά την υποβολή η εργασία κλείνει και το ίδιο έργο ξαναρχίζει από το βήμα 1.
 */
export const JobEntryPage: React.FC<{ onNewItem?: () => void }> = ({ onNewItem }) => {
  const { currentUser } = useAuth();
  const { locations, jobs, consumables, loading, newJobs, markJobsSeen } = useJobs();
  const uid = currentUser?.id ?? '';
  const [projectId, setProjectIdState] = useState(() => readStored(projectKey(uid)));
  const [view, setView] = useState<{ jobId: string; target: Exclude<JobStepOverride, null> } | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);

  const setProjectId = (id: string) => {
    setProjectIdState(id);
    writeStored(projectKey(uid), id);
    setView(null);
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

  // «Είδα»: μόλις ανοίξει το συγκεκριμένο έργο (όχι απλώς η καρτέλα). Όλες οι νέες εργασίες του ίδιου έργου.
  const openedNewIds = projectId ? newJobs.filter((j) => j.locationId === projectId).map((j) => j.id) : [];
  const openedNewKey = openedNewIds.join(',');
  useEffect(() => {
    if (openedNewKey) markJobsSeen(openedNewKey.split(','));
  }, [openedNewKey, markJobsSeen]);
  // Το έργο από τη λίστα· αν δεν έχει φτάσει ακόμη (ή απενεργοποιήθηκε), από το αντίγραφο της εργασίας.
  const project: JobLocation | null = projectId
    ? (locations.find((location) => location.id === projectId) ??
      (job
        ? { id: job.locationId, name: job.locationName, address: job.locationAddress, active: true, createdAt: job.createdAt }
        : null))
    : null;

  const bottles = useMemo(
    () => (job ? sortBottles(consumables.filter((bottle) => bottle.jobId === job.id)) : []),
    [consumables, job]
  );

  const override = view && job && view.jobId === job.id ? view.target : null;
  const hasPhoto = Boolean(job?.checkoutPhotoPath || job?.photoPending);
  const step = jobStep(job?.status, override, isCheckoutReady(bottles, hasPhoto));

  // Κάθε βήμα ξεκινά από την κορυφή της οθόνης.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
  }, [step]);

  const submitted = mine.filter((j) => j.status === 'submitted');
  const lastSubmitted = project ? submitted.find((j) => j.locationId === project.id) : undefined;
  const lastBottles = lastSubmitted ? consumables.filter((bottle) => bottle.jobId === lastSubmitted.id) : [];
  // Μόνο από τις δικές του εργασίες, και για τον Διαχειριστή (τις υπόλοιπες τις βλέπει από το μενού).
  const details = submitted.find((j) => j.id === detailsId);

  const statusOf = (id: string) => {
    const open = openJobOf(id);
    if (!open) return null;
    return open.status === 'in_progress' ? 'Σε εξέλιξη' : 'Ανατέθηκε';
  };

  return (
    <div className="mx-auto max-w-[760px] space-y-4 pt-2 safe-bottom sm:pt-4">
      <ProjectField
        selected={project}
        statusOf={statusOf}
        isNew={(id) => newJobs.some((j) => j.locationId === id)}
        onPick={(picked) => setProjectId(picked.id)}
        onClear={() => setProjectId('')}
      />

      {project ? (
        <>
          {step === 1 && (
            <JobCheckinStep key={project.id} project={project} job={job} bottles={bottles} onContinue={() => setView(null)} onNewItem={onNewItem} />
          )}
          {step === 2 && job && (
            <JobCheckoutStep
              key={job.id}
              job={job}
              bottles={bottles}
              onBack={() => setView({ jobId: job.id, target: 'checkin' })}
              onComplete={() => setView({ jobId: job.id, target: 'summary' })}
            />
          )}
          {step === 3 && job && <JobSummaryStep key={job.id} job={job} bottles={bottles} onBack={() => setView(null)} />}

          {!job && lastSubmitted && (
            <LastSubmissionCard key={lastSubmitted.id} job={lastSubmitted} bottles={lastBottles} onDetails={() => setDetailsId(lastSubmitted.id)} />
          )}

          {/* Χώρος για το κολλημένο κουμπί του βήματος. */}
          <div className="h-20" aria-hidden />
        </>
      ) : (
        <>
          <section aria-disabled data-steps-disabled className="rounded-xl border border-line bg-surface px-4 py-3 opacity-60">
            <p className="eyebrow text-fg-3!">Βήμα 1 από 2 · Check-in</p>
            <p className="mt-1 text-[13px] text-fg-3">Διαλέξτε έργο για να ξεκινήσετε.</p>
          </section>

          {submitted.length > 0 && (
            <section className="panel overflow-hidden">
              <div className="flex h-12 items-center gap-2 border-b border-line px-4">
                <span className="th">Ολοκληρωμένες</span>
                <span className="num text-[12px] font-bold text-fg-2">{submitted.length}</span>
              </div>
              <div className="divide-y divide-line">
                {submitted.slice(0, SUBMITTED_SHOWN).map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    data-job={j.locationName}
                    onClick={() => setDetailsId(j.id)}
                    className="flex min-h-11 w-full items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-fg">{j.locationName}</span>
                      <span className="mt-0.5 block truncate text-[12px] text-fg-3">
                        Υποβλήθηκε{j.checkoutAt ? ` ${formatReportTime(j.checkoutAt)}` : ''}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.4} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {details && <JobDetailsSheet job={details} onClose={() => setDetailsId(null)} />}
    </div>
  );
};
