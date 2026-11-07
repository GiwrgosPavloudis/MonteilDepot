import React, { useMemo, useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import clsx from 'clsx';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import { consumedAmount, formatAmount, summarizeBottles, workerSizeSuggestions } from '../lib/consumption';
import { formatReportTime } from '../lib/stockStatus';
import type { Job, JobConsumable } from '../types';
import { AnomalyCard, JobTotals } from './JobParts';
import { JobPhoto } from './JobPhoto';

type Section = 'jobs' | 'locations' | 'usage';

const SECTION_TITLE: Record<Section, string> = {
  jobs: 'Εργασίες',
  locations: 'Έργα',
  usage: 'Κατανάλωση',
};

const STATUS_LABEL: Record<Job['status'], string> = {
  assigned: 'Προς εκτέλεση',
  in_progress: 'Σε εξέλιξη',
  submitted: 'Ολοκληρώθηκε',
};

const AnomalyBadge: React.FC = () => (
  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-warn">
    <AlertTriangle className="h-3 w-3" strokeWidth={2} />
    Πάνω από το συνηθισμένο
  </span>
);

/** Λεπτομέρειες εργασίας: σύνολα, ανωμαλίες, φωτογραφία, σχόλιο. */
const JobDetails: React.FC<{ job: Job; bottles: JobConsumable[]; onClose: () => void }> = ({ job, bottles, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4">
    <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-line bg-surface animate-sheet sm:rounded-lg">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-semibold text-fg">{job.locationName}</h2>
          <p className="mt-0.5 truncate text-[11.5px] text-fg-3">
            {job.workerName} · {STATUS_LABEL[job.status]}
            {job.checkoutAt ? ` · ${formatReportTime(job.checkoutAt)}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Κλείσιμο"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-md text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto p-4">
        {job.anomalies?.map((anomaly) => (
          <AnomalyCard key={anomaly.productId} productName={anomaly.productName} consumed={anomaly.consumed} average={anomaly.average} />
        ))}
        {bottles.length > 0 ? (
          <JobTotals bottles={bottles} />
        ) : (
          <p className="text-[12px] text-fg-3">Δεν έχει γίνει ακόμη check-in.</p>
        )}
        {(job.incompleteBottles ?? 0) > 0 && (
          <p className="text-[12px] text-warn">Υποβλήθηκε με {job.incompleteBottles} μπουκάλια χωρίς τιμή.</p>
        )}
        {job.workerNote && (
          <div>
            <p className="label">Σχόλιο</p>
            <p className="break-words text-[13px] leading-5 text-fg-2">{job.workerNote}</p>
          </div>
        )}
        {job.photoPending && <p className="text-[12px] text-fg-3">Η φωτογραφία δεν έχει ανέβει ακόμη από τη συσκευή του εργάτη.</p>}
        {job.status === 'submitted' && !job.checkoutPhotoUrl && !job.photoPending && (
          <p data-no-photo className="text-[12px] text-fg-3">Χωρίς φωτογραφία</p>
        )}
        {!job.photoPending && job.checkoutPhotoUrl && <JobPhoto job={job} className="w-full rounded-md border border-line" />}
      </div>
    </div>
  </div>
);

const JobsSection: React.FC<{ onDetails: (job: Job) => void }> = ({ onDetails }) => {
  const { codes } = useAuth();
  const { jobs, locations, addJob, deleteJob } = useJobs();
  const activeLocations = locations.filter((location) => location.active);
  const [locationId, setLocationId] = useState('');
  const [workerId, setWorkerId] = useState('');

  const assign = (event: React.FormEvent) => {
    event.preventDefault();
    const location = locations.find((l) => l.id === locationId);
    const worker = codes.find((c) => c.id === workerId);
    if (!location || !worker) return;
    addJob(location, worker);
    setLocationId('');
    setWorkerId('');
  };

  return (
    <>
      {activeLocations.length === 0 ? (
        <section className="panel px-4 py-6 text-center text-[12px] text-fg-3">
          Πρόσθεσε πρώτα ένα έργο, για να αναθέσεις εργασίες.
        </section>
      ) : (
        <form onSubmit={assign} className="panel space-y-3 p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="job-location">Έργο</label>
              <select id="job-location" required value={locationId} onChange={(e) => setLocationId(e.target.value)} className="input h-11">
                <option value="">Επιλογή…</option>
                {activeLocations.map((location) => (
                  <option key={location.id} value={location.id}>{location.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="job-worker">Εργάτης</label>
              <select id="job-worker" required value={workerId} onChange={(e) => setWorkerId(e.target.value)} className="input h-11">
                <option value="">Επιλογή…</option>
                {codes.map((code) => (
                  <option key={code.id} value={code.id}>{code.label}</option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" disabled={!locationId || !workerId} className="btn btn-primary h-11 w-full sm:w-auto">
            Ανάθεση εργασίας
          </button>
        </form>
      )}

      {jobs.length === 0 ? (
        <section className="panel px-4 py-14 text-center text-[12px] text-fg-3">Δεν υπάρχουν εργασίες.</section>
      ) : (
        <section className="panel divide-y divide-line overflow-hidden">
          {jobs.map((job) => (
            <div key={job.id} data-admin-job={job.locationName} className="flex items-center gap-1 pr-1">
              <button type="button" onClick={() => onDetails(job)} className="min-h-11 min-w-0 flex-1 px-3 py-2.5 text-left">
                <div className="truncate text-[13px] font-medium text-fg">{job.locationName}</div>
                <div className="mt-0.5 truncate text-[11.5px] text-fg-3">
                  {job.workerName} · {STATUS_LABEL[job.status]}
                  {job.checkoutAt ? ` · ${formatReportTime(job.checkoutAt)}` : ''}
                </div>
                {job.anomaly && (
                  <div className="mt-0.5">
                    <AnomalyBadge />
                  </div>
                )}
              </button>
              {job.status === 'assigned' && (
                <button
                  type="button"
                  onClick={() => deleteJob(job.id)}
                  aria-label={`Διαγραφή εργασίας: ${job.locationName}`}
                  className="btn btn-ghost h-11 w-11 shrink-0 p-0 text-fg-3"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
};

const LocationsSection: React.FC = () => {
  const { locations, addLocation, setLocationActive } = useJobs();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    addLocation(name.trim(), address.trim());
    setName('');
    setAddress('');
  };

  return (
    <>
      <form onSubmit={add} className="panel space-y-3 p-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="location-name">Όνομα *</label>
            <input id="location-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="π.χ. Γραφεία Αθηνάς" className="input h-11" />
          </div>
          <div>
            <label className="label" htmlFor="location-address">Διεύθυνση</label>
            <input id="location-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="π.χ. Αθηνάς 12, Αθήνα" className="input h-11" />
          </div>
        </div>
        <button type="submit" disabled={!name.trim()} className="btn btn-primary h-11 w-full sm:w-auto">
          Προσθήκη έργου
        </button>
      </form>

      {locations.length > 0 && (
        <section className="panel divide-y divide-line overflow-hidden">
          {locations.map((location) => (
            <div key={location.id} className="flex items-center gap-3 px-3 py-2">
              <div className={clsx('min-w-0 flex-1', !location.active && 'opacity-50')}>
                <div className="truncate text-[13px] font-medium text-fg">{location.name}</div>
                <div className="mt-0.5 truncate text-[11.5px] text-fg-3">{location.address || '—'}</div>
              </div>
              <button
                type="button"
                onClick={() => setLocationActive(location.id, !location.active)}
                className="btn btn-ghost h-11 shrink-0 px-2.5 text-[12px]"
              >
                {location.active ? 'Απενεργοποίηση' : 'Ενεργοποίηση'}
              </button>
            </div>
          ))}
        </section>
      )}
    </>
  );
};

/** Αναφορά: κατανάλωση ανά προϊόν, έργο, εργάτη, και οι εργασίες με ένδειξη. */
const UsageSection: React.FC<{ onDetails: (job: Job) => void }> = ({ onDetails }) => {
  const { jobs, consumables, locations } = useJobs();
  const { items, updateItem } = useStock();
  const [locationId, setLocationId] = useState('all');
  const [workerId, setWorkerId] = useState('all');
  const [productId, setProductId] = useState('all');

  const submitted = useMemo(() => new Map(jobs.filter((j) => j.status === 'submitted').map((j) => [j.id, j])), [jobs]);
  const allBottles = useMemo(() => consumables.filter((b) => submitted.has(b.jobId)), [consumables, submitted]);

  const workers = useMemo(
    () => Array.from(new Map(Array.from(submitted.values()).map((j) => [j.workerId, j.workerName])).entries()),
    [submitted]
  );
  const products = useMemo(() => summarizeBottles(allBottles), [allBottles]);

  const bottles = allBottles.filter(
    (b) =>
      (locationId === 'all' || b.locationId === locationId) &&
      (workerId === 'all' || b.workerId === workerId) &&
      (productId === 'all' || b.productId === productId)
  );
  const shownJobIds = new Set(bottles.map((b) => b.jobId));
  const flagged = Array.from(submitted.values()).filter((job) => job.anomaly && shownJobIds.has(job.id));

  const consumedOf = (b: JobConsumable) => b.consumedAmount ?? consumedAmount(b.packageSizeSnapshot, b.remainingFraction ?? 1);
  const groupBy = (keyOf: (b: JobConsumable) => string) => {
    const totals = new Map<string, number>();
    bottles.forEach((b) => totals.set(keyOf(b), (totals.get(keyOf(b)) ?? 0) + consumedOf(b)));
    return Array.from(totals.entries()).sort((a, b) => b[1] - a[1]);
  };

  const workerSizes = workerSizeSuggestions(allBottles, items);

  const groups = [
    { title: 'Ανά προϊόν', rows: groupBy((b) => b.productName) },
    { title: 'Ανά έργο', rows: groupBy((b) => submitted.get(b.jobId)?.locationName ?? '—') },
    { title: 'Ανά εργάτη', rows: groupBy((b) => submitted.get(b.jobId)?.workerName ?? '—') },
  ];

  return (
    <>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select aria-label="Φίλτρο έργου" value={locationId} onChange={(e) => setLocationId(e.target.value)} className="input h-11">
          <option value="all">Όλα τα έργα</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
        <select aria-label="Φίλτρο εργάτη" value={workerId} onChange={(e) => setWorkerId(e.target.value)} className="input h-11">
          <option value="all">Όλοι οι εργάτες</option>
          {workers.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
        <select aria-label="Φίλτρο προϊόντος" value={productId} onChange={(e) => setProductId(e.target.value)} className="input h-11">
          <option value="all">Όλα τα προϊόντα</option>
          {products.map((p) => (
            <option key={p.productId} value={p.productId}>{p.productName}</option>
          ))}
        </select>
      </div>

      {workerSizes.length > 0 && (
        <section data-worker-sizes className="panel overflow-hidden">
          <div className="flex h-9 items-center border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
            Μεγέθη από εργάτες
          </div>
          <div className="divide-y divide-line">
            {workerSizes.map(({ productId, productName, sizes }) => (
              <div key={productId} data-worker-size={productName} className="space-y-2 px-3 py-2.5">
                <div className="truncate text-[13px] font-medium text-fg">{productName}</div>
                <div className="flex flex-wrap gap-2">
                  {sizes.map(({ size, bottles: count }) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => void updateItem(productId, { packageSizeMl: size, usageActive: true })}
                      className="btn btn-outline h-11 px-3"
                    >
                      Ορισμός {formatAmount(size)} · <span className="num">{count}</span> {count === 1 ? 'μπουκάλι' : 'μπουκάλια'}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {bottles.length === 0 ? (
        <section className="panel px-4 py-14 text-center text-[12px] text-fg-3">Δεν υπάρχει κατανάλωση ακόμη.</section>
      ) : (
        <>
          {groups.map(({ title, rows }) => (
            <section key={title} data-usage={title} className="panel overflow-hidden">
              <div className="flex h-9 items-center border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                {title}
              </div>
              <div className="divide-y divide-line">
                {rows.map(([name, total]) => (
                  <div key={name} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 truncate text-[13px] text-fg-2">{name}</span>
                    <span className="num shrink-0 text-[13px] font-medium text-fg">{formatAmount(total)}</span>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {flagged.length > 0 && (
            <section className="panel overflow-hidden">
              <div className="flex h-9 items-center border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                Πάνω από το συνηθισμένο
              </div>
              <div className="divide-y divide-line">
                {flagged.map((job) => (
                  <button key={job.id} type="button" onClick={() => onDetails(job)} className="block min-h-11 w-full px-3 py-2.5 text-left">
                    <div className="truncate text-[13px] font-medium text-fg">{job.locationName}</div>
                    <div className="mt-0.5 truncate text-[11.5px] text-fg-3">
                      {job.workerName}
                      {job.checkoutAt ? ` · ${formatReportTime(job.checkoutAt)}` : ''}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
};

/**
 * Διαχείριση εργασιών: κάθε ενότητα είναι δική της οθόνη και ανοίγει από το μενού χρήστη
 * (μόνο Διαχειριστής — το επιβάλλουν τα firestore.rules).
 */
export const JobsAdminView: React.FC<{ section: Section }> = ({ section }) => {
  const { consumables, jobs } = useJobs();
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const details = jobs.find((job) => job.id === detailsId);

  return (
    <div className="space-y-3 safe-bottom">
      <h2 className="text-[14px] font-semibold text-fg">{SECTION_TITLE[section]}</h2>

      {section === 'jobs' && <JobsSection onDetails={(job) => setDetailsId(job.id)} />}
      {section === 'locations' && <LocationsSection />}
      {section === 'usage' && <UsageSection onDetails={(job) => setDetailsId(job.id)} />}

      {details && (
        <JobDetails job={details} bottles={consumables.filter((b) => b.jobId === details.id)} onClose={() => setDetailsId(null)} />
      )}
    </div>
  );
};
