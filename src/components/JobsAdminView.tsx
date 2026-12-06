import React, { useMemo, useState } from 'react';
import { PageHeader } from './PageHeader';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';
import clsx from 'clsx';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import { AssignedProductsEditor } from './AssignedProductsEditor';
import { isRowComplete, rowsToAssigned } from '../lib/assignedRows';
import type { AssignedRow } from '../lib/assignedRows';
import { formatAmount, formatCost, JOB_STATUS_LABEL, periodBounds, summarizeBottles, usageOf, workerSizeSuggestions } from '../lib/consumption';
import { formatReportTime } from '../lib/stockStatus';
import type { Job, JobConsumable, JobLocation } from '../types';
import { JobDetailsSheet } from './JobDetailsSheet';

type Section = 'jobs' | 'locations' | 'usage';

const SECTION_TITLE: Record<Section, string> = {
  jobs: 'Εργασίες',
  locations: 'Έργα',
  usage: 'Κατανάλωση',
};

const AnomalyBadge: React.FC = () => (
  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-warn">
    <AlertTriangle className="h-3 w-3" strokeWidth={1.4} />
    Πάνω από το συνηθισμένο
  </span>
);

const JobsSection: React.FC<{ onDetails: (job: Job) => void }> = ({ onDetails }) => {
  const { codes } = useAuth();
  const { jobs, locations, addJob, deleteJob } = useJobs();
  const activeLocations = locations.filter((location) => location.active);
  const [locationId, setLocationId] = useState('');
  const [workerId, setWorkerId] = useState('');
  const { items } = useStock();
  const [rows, setRows] = useState<AssignedRow[]>([]);
  const rowsReady = rows.every((row) => isRowComplete(row, items));

  const assign = (event: React.FormEvent) => {
    event.preventDefault();
    const location = locations.find((l) => l.id === locationId);
    const worker = codes.find((c) => c.id === workerId);
    if (!location || !worker || !rowsReady) return;
    addJob(location, worker, rowsToAssigned(rows, items));
    setLocationId('');
    setWorkerId('');
    setRows([]);
  };

  return (
    <>
      {activeLocations.length === 0 ? (
        <section className="panel px-4 py-6 text-center text-[12px] text-fg-3">
          Προσθέστε πρώτα ένα έργο, για να αναθέσετε εργασίες.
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
          <AssignedProductsEditor rows={rows} onChange={setRows} />
          <button type="submit" disabled={!locationId || !workerId || !rowsReady} className="btn btn-primary h-11 w-full sm:w-auto">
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
                  {job.workerName} · {JOB_STATUS_LABEL[job.status]}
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
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.4} />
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
  const { isAdmin } = useAuth();
  const { showToast } = useStock();
  const { locations, addLocation, setLocationActive, deleteLocation } = useJobs();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [pendingDelete, setPendingDelete] = useState<JobLocation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteLocation(pendingDelete.id);
      // Το έργο φεύγει από τη λίστα μόνο του, από τον listener της Firestore.
      showToast(`Το έργο «${pendingDelete.name}» διαγράφηκε`);
      setPendingDelete(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Η διαγραφή απέτυχε.');
    } finally {
      setDeleting(false);
    }
  };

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
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError('');
                    setPendingDelete(location);
                  }}
                  className="btn btn-danger h-11 shrink-0 px-2.5 text-[12px]"
                >
                  Διαγραφή
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {isAdmin && pendingDelete && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim animate-fade sm:items-center sm:p-4">
          <div
            role="alertdialog"
            aria-label="Διαγραφή έργου"
            className="w-full max-w-sm space-y-4 rounded-t-[2px] border border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] animate-sheet sm:rounded-xl"
          >
            <p className="text-[14px] leading-6 text-fg">
              Διαγραφή έργου «{pendingDelete.name}»; Η ενέργεια δεν αναιρείται.
            </p>
            {deleteError && (
              <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] leading-5 text-danger">
                {deleteError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={deleting} onClick={() => setPendingDelete(null)} className="btn btn-ghost h-11">
                Ακύρωση
              </button>
              <button type="button" disabled={deleting} onClick={() => void confirmDelete()} className="btn btn-danger h-11">
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.4} />}
                <span>Διαγραφή</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

/** Αναφορά: κατανάλωση ανά προϊόν, έργο, εργάτη, και οι εργασίες με ένδειξη. */
const UsageSection: React.FC<{ onDetails: (job: Job) => void }> = ({ onDetails }) => {
  const { jobs, consumables, locations, jobCosts } = useJobs();
  const { items, updateItem, itemPrices } = useStock();
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [locationId, setLocationId] = useState('all');
  const [workerId, setWorkerId] = useState('all');
  const [productId, setProductId] = useState('all');

  const { start, end } = periodBounds(dateFrom, dateTo);
  const inPeriod = (ms: number | undefined) => ms !== undefined && ms >= start && ms < end;
  const allSubmitted = useMemo(() => new Map(jobs.filter((j) => j.status === 'submitted').map((j) => [j.id, j])), [jobs]);
  const submitted = new Map(Array.from(allSubmitted).filter(([, job]) => inPeriod(job.checkoutAt)));
  const everyBottle = useMemo(() => consumables.filter((b) => allSubmitted.has(b.jobId)), [consumables, allSubmitted]);
  const allBottles = everyBottle.filter((b) => submitted.has(b.jobId));

  const workers = Array.from(new Map(Array.from(submitted.values()).map((j) => [j.workerId, j.workerName])).entries());
  const products = summarizeBottles(allBottles);

  const bottles = allBottles.filter(
    (b) =>
      (locationId === 'all' || b.locationId === locationId) &&
      (workerId === 'all' || b.workerId === workerId) &&
      (productId === 'all' || b.productId === productId)
  );
  const shownJobIds = new Set(bottles.map((b) => b.jobId));
  const flagged = Array.from(submitted.values()).filter((job) => job.anomaly && shownJobIds.has(job.id));

  // Κόστος από τα snapshots της υποβολής, με τα ίδια φίλτρα. Φιλτραρισμένο προϊόν: μόνο το δικό του.
  const costRows = Object.values(jobCosts).flatMap((cost) => {
    const inFilters =
      inPeriod(cost.checkoutAt) &&
      (locationId === 'all' || cost.locationId === locationId) &&
      (workerId === 'all' || cost.workerId === workerId);
    if (!inFilters) return [];
    const products = productId === 'all' ? cost.products : cost.products.filter((product) => product.productId === productId);
    if (products.length === 0) return [];
    const uncosted = products.filter((product) => product.cost === null).length;
    return [{ cost, amount: products.reduce((sum, product) => sum + (product.cost ?? 0), 0), uncosted, priced: uncosted < products.length }];
  });
  const groupCosts = (nameOf: (cost: (typeof costRows)[number]['cost']) => string) => {
    const totals = new Map<string, { amount: number | null; uncosted: number }>();
    costRows.forEach(({ cost, amount, uncosted, priced }) => {
      const entry = totals.get(nameOf(cost)) ?? { amount: null, uncosted: 0 };
      totals.set(nameOf(cost), { amount: priced ? (entry.amount ?? 0) + amount : entry.amount, uncosted: entry.uncosted + uncosted });
    });
    return Array.from(totals.entries()).sort((a, b) => (b[1].amount ?? 0) - (a[1].amount ?? 0));
  };
  const costGroups = [
    { title: 'Κόστος ανά έργο', rows: groupCosts((cost) => cost.locationName) },
    { title: 'Κόστος ανά εργάτη', rows: groupCosts((cost) => cost.workerName) },
  ];
  const costTotal = costRows.some((row) => row.priced) ? costRows.reduce((sum, row) => sum + row.amount, 0) : null;
  const costUncosted = costRows.reduce((sum, row) => sum + row.uncosted, 0);

  const groupBy = (keyOf: (b: JobConsumable) => string) => {
    const totals = new Map<string, JobConsumable[]>();
    bottles.forEach((b) => totals.set(keyOf(b), [...(totals.get(keyOf(b)) ?? []), b]));
    return Array.from(totals.entries())
      .map(([name, rows]) => [name, usageOf(rows)] as const)
      .sort((a, b) => b[1].rank - a[1].rank);
  };

  const workerSizes = workerSizeSuggestions(everyBottle, items);

  const groups = [
    { title: 'Ανά προϊόν', rows: groupBy((b) => b.productName) },
    { title: 'Ανά έργο', rows: groupBy((b) => submitted.get(b.jobId)?.locationName ?? '—') },
    { title: 'Ανά εργάτη', rows: groupBy((b) => submitted.get(b.jobId)?.workerName ?? '—') },
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label" htmlFor="usage-from">Από</label>
          <input id="usage-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="input num h-11" />
        </div>
        <div>
          <label className="label" htmlFor="usage-to">Έως</label>
          <input id="usage-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="input num h-11" />
        </div>
      </div>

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
                {itemPrices[productId] !== undefined && (
                  <p data-worker-size-warning className="text-[11.5px] leading-5 text-warn">
                    Η τιμή του καταλόγου πρέπει να αντιστοιχεί σε αυτό το μέγεθος
                  </p>
                )}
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
          <section data-usage-cost-total className="panel flex items-baseline justify-between gap-3 px-3 py-2.5">
            <span className="text-[12px] text-fg-2">Κόστος υλικών χωρίς ΦΠΑ</span>
            <span className="num shrink-0 text-right text-[14px] font-semibold text-fg">
              {formatCost(costTotal)}
              {costTotal !== null && costUncosted > 0 && (
                <span className="text-[11.5px] font-normal text-warn"> · χωρίς {costUncosted}</span>
              )}
            </span>
          </section>

          {costGroups.map(({ title, rows }) => (
            <section key={title} data-usage-cost={title} className="panel overflow-hidden">
              <div className="flex h-9 items-center border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                {title}
              </div>
              <div className="divide-y divide-line">
                {rows.map(([name, total]) => (
                  <div key={name} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 truncate text-[13px] text-fg-2">{name}</span>
                    <span className="num shrink-0 text-[13px] font-medium text-fg">{formatCost(total.amount)}</span>
                  </div>
                ))}
                {rows.length === 0 && <p className="px-3 py-2 text-[12px] text-fg-3">—</p>}
              </div>
            </section>
          ))}

          {groups.map(({ title, rows }) => (
            <section key={title} data-usage={title} className="panel overflow-hidden">
              <div className="flex h-9 items-center border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                {title}
              </div>
              <div className="divide-y divide-line">
                {rows.map(([name, total]) => (
                  <div key={name} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 truncate text-[13px] text-fg-2">{name}</span>
                    <span className="num shrink-0 text-right text-[13px] font-medium text-fg">{total.text}</span>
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
  const { jobs } = useJobs();
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const details = jobs.find((job) => job.id === detailsId);

  return (
    <div className="space-y-4 safe-bottom">
      <div className="pt-2 sm:pt-4">
        <PageHeader eyebrow="Διαχείριση" title={SECTION_TITLE[section]} />
      </div>

      {section === 'jobs' && <JobsSection onDetails={(job) => setDetailsId(job.id)} />}
      {section === 'locations' && <LocationsSection />}
      {section === 'usage' && <UsageSection onDetails={(job) => setDetailsId(job.id)} />}

      {details && <JobDetailsSheet job={details} onClose={() => setDetailsId(null)} />}
    </div>
  );
};
