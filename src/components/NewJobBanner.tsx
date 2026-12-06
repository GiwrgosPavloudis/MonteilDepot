import React from 'react';

import { assignedProductsText } from '../lib/consumption';
import type { Job } from '../types';

/**
 * Στην αρχική του Εργάτη: έργα που του ανατέθηκαν και δεν τα έχει ανοίξει ακόμη. Το «Άνοιγμα» πηγαίνει
 * στις Εργασίες, στο έργο (ένα νέο) ή στη λίστα έργων (περισσότερα).
 */
export const NewJobBanner: React.FC<{ jobs: Job[]; onOpen: () => void }> = ({ jobs, onOpen }) => {
  if (jobs.length === 0) return null;
  const single = jobs.length === 1;
  const names = [...new Set(jobs.map((job) => job.locationName))].join(' · ');
  const productCount = jobs.reduce((sum, job) => sum + (job.assignedProducts?.length ?? 0), 0);
  const products = productCount > 0 ? ` · ${assignedProductsText(productCount)}` : '';

  return (
    <section data-new-job-banner className="panel p-4" aria-label="Νέο έργο">
      <div className="flex items-start gap-3">
        <span className="diamond diamond-filled dot-glow mt-[5px] text-accent" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-fg">
            {single ? `Νέο έργο: ${jobs[0].locationName}` : `${jobs.length} νέα έργα`}
          </p>
          <p className="mt-0.5 truncate text-[12px] text-fg-2">
            {single ? 'Ανατέθηκε σε εσάς' : names}{products}
          </p>
        </div>
      </div>
      <button type="button" onClick={onOpen} className="btn btn-outline mt-3 h-12 w-full">
        Άνοιγμα
      </button>
    </section>
  );
};
