import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalShellProps {
  onClose: () => void;
  /** Esc: από προεπιλογή το `onClose`· ένα φύλλο με δεύτερο επίπεδο (π.χ. φωτογραφία) το αλλάζει. */
  onEscape?: () => void;
  eyebrow: string;
  title: React.ReactNode;
  /** Γραμμές κάτω από τον τίτλο (ώρα, όνομα κ.λπ.). */
  meta?: React.ReactNode;
  /** Όνομα του διαλόγου όταν ο τίτλος δεν είναι απλό κείμενο ή πρέπει να μείνει σταθερός. */
  label?: string;
  /** Επιπλέον ιδιότητες στο panel (π.χ. `data-job-details`). */
  panelProps?: Record<string, string>;
  className?: string;
  children: React.ReactNode;
}

const FIELD = 'input:not([type="hidden"]):not([disabled]):not([type="file"]), select:not([disabled]), textarea:not([disabled])';

/**
 * Κοινό κέλυφος των modals: .panel 2px, φύλλο (.animate-sheet) στο κινητό και ήσυχο fade στο desktop (`.modal-panel`),
 * κεφαλίδα με eyebrow + τίτλο GFS Didot, κλείσιμο με Esc και με το κουμπί, focus στο πρώτο πεδίο. Μόνο εμφάνιση και
 * πληκτρολόγιο: το περιεχόμενο και η λογική μένουν στο κάθε modal.
 */
export const ModalShell: React.FC<ModalShellProps> = ({ onClose, onEscape, eyebrow, title, meta, label, panelProps, className, children }) => {
  const panel = useRef<HTMLDivElement>(null);
  const escape = useRef(onEscape ?? onClose);
  useEffect(() => {
    escape.current = onEscape ?? onClose;
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) escape.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const node = panel.current;
    if (!node || node.contains(document.activeElement)) return;
    (node.querySelector<HTMLElement>(FIELD) ?? node).focus({ preventScroll: true });
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 animate-fade sm:items-center sm:p-4">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof title === 'string' ? title : undefined)}
        tabIndex={-1}
        {...panelProps}
        className={`panel modal-panel animate-sheet flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden outline-none max-sm:rounded-b-none ${className ?? ''}`}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="eyebrow">{eyebrow}</p>
            <h2 className="font-title mt-1.5 break-words text-[22px] leading-[1.15] text-fg">{title}</h2>
            {meta && <div className="mt-1.5 space-y-0.5 text-[11.5px] text-fg-3">{meta}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Κλείσιμο"
            className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-[2px] text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
