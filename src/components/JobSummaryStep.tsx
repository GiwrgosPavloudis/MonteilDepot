import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, CloudOff, Download, Loader2 } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { useJobs } from '../context/JobsContext';
import { useStock } from '../context/StockContext';
import { anomalyAverage, costOfProducts, formatAmount, formatDuration, liquidTotals, summarizeBottles } from '../lib/consumption';
import { downloadJobExcel } from '../lib/exportJobExcel';
import { noteKey, readStored, writeStored } from '../lib/jobDrafts';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import type { Job, JobConsumable } from '../types';
import { JobStepHeader, JobTotals, StickyAction } from './JobParts';

const DURATION_TICK_MS = 30000;

/** Βήμα 3: σύνολα, προειδοποίηση, σχόλιο και υποβολή. Εδώ κλείνει η εργασία. */
export const JobSummaryStep: React.FC<{
  job: Job;
  bottles: JobConsumable[];
  onBack: () => void;
}> = ({ job, bottles, onBack }) => {
  const { submitJob, locationHistory } = useJobs();
  const { isAdmin } = useAuth();
  const { items, itemPrices, showToast } = useStock();
  const online = useOnlineStatus();
  const [note, setNote] = useState(() => readStored(noteKey(job.id)));
  const [now, setNow] = useState(() => Date.now());
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), DURATION_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Ο μέσος όρος έρχεται από το `locationStats`, που το διαβάζει κάθε ρόλος· χωρίς αρκετό ιστορικό
  // το `anomalyAverage` δίνει null και η κάρτα δεν εμφανίζεται.
  const warnings = liquidTotals(summarizeBottles(bottles)).flatMap((total) => {
    const average = anomalyAverage(total.consumed, locationHistory(job.locationId, total.productId));
    return average === null ? [] : [{ ...total, average }];
  });

  const hasPhoto = Boolean(job.checkoutPhotoPath || job.photoPending);
  // Μόνο Διαχειριστής, με τις τρέχουσες τιμές: το οριστικό κόστος το γράφει ο server με την υποβολή.
  const costs = isAdmin
    ? costOfProducts(summarizeBottles(bottles), itemPrices, Object.fromEntries(items.map((item) => [item.id, item.packageSizeMl])))
    : undefined;

  const exportExcel = async () => {
    setExporting(true);
    try {
      await downloadJobExcel(job, bottles, costs);
    } catch (err) {
      console.warn('Excel export failed:', err);
      showToast('Η λήψη του Excel απέτυχε. Δοκιμάστε ξανά.', { tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <JobStepHeader
        indicator="Check-out · Σύνοψη"
        title="Σύνοψη κατανάλωσης"
        subtitle={[job.locationName, job.checkinAt ? formatDuration(job.checkinAt, now) : ''].filter(Boolean).join(' · ')}
        onBack={onBack}
      />

      <JobTotals bottles={bottles} costs={costs} />

      {warnings.map((warning) => (
        <div key={warning.productId} role="status" data-anomaly={warning.productName} className="rounded-xl border border-warn/50 bg-warn/10 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-warn">
            <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.4} />
            <span className="min-w-0">{warning.productName}: πάνω από το συνηθισμένο</span>
          </p>
          <p className="mt-1 text-[12px] leading-5 text-fg-2">
            Ο μέσος όρος για αυτόν τον χώρο είναι <span className="num">{formatAmount(warning.average)}</span>. Προσθέστε σχόλιο αν υπήρχε λόγος.
          </p>
        </div>
      ))}

      <div>
        <label className="label" htmlFor="job-note">Σχόλιο (προαιρετικό)</label>
        <textarea
          id="job-note"
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            writeStored(noteKey(job.id), e.target.value);
          }}
          placeholder="π.χ. πολλά τζάμια στον 2ο όροφο"
          className="input h-auto resize-none py-2 leading-5"
        />
      </div>

      {hasPhoto &&
        (job.photoPending ? (
          <p data-photo-status className="flex items-center gap-1.5 text-[12px] text-warn">
            <CloudOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.4} />
            {online ? 'Η φωτογραφία ανεβαίνει…' : 'Η φωτογραφία θα ανέβει όταν επανέλθει η σύνδεση.'}
          </p>
        ) : (
          <p data-photo-status className="flex items-center gap-1.5 text-[12px] text-ok">
            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.4} />
            Φωτογραφία απόδειξης αποθηκεύτηκε
          </p>
        ))}

      <button type="button" disabled={exporting} onClick={exportExcel} className="btn btn-outline h-12 w-full">
        {exporting ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.4} /> : <Download className="h-4 w-4" strokeWidth={1.4} />}
        <span>Λήψη Excel</span>
      </button>

      <StickyAction
        projectName={job.locationName}
        materials={summarizeBottles(bottles).length}
        onClick={() => {
          submitJob(job, note);
          writeStored(noteKey(job.id), '');
        }}
      >
        Υποβολή
      </StickyAction>
    </>
  );
};
