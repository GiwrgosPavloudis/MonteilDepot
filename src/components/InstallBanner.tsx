import React, { useState, useEffect } from 'react';
import { Smartphone, X, Share, MoreVertical } from 'lucide-react';

export const InstallBanner: React.FC = () => {
  const [visible, setVisible] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<boolean>(false);

  useEffect(() => {
    let dismissed: string | null = null;
    try {
      dismissed = localStorage.getItem('stocktracer_pwa_banner_seen');
    } catch {
      // Χωρίς localStorage (ιδιωτικό παράθυρο κ.λπ.) το banner απλώς ξαναεμφανίζεται.
    }
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone;

    if (!dismissed && !isStandalone) {
      setVisible(true);
    }
  }, []);

  const handleDismiss = () => {
    try {
      localStorage.setItem('stocktracer_pwa_banner_seen', 'true');
    } catch {
      // Δεν θυμόμαστε ότι το έκλεισε.
    }
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-1.5">
        <Smartphone className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
        <p className="min-w-0 flex-1 truncate text-[11.5px] text-fg-2">
          Εγκατάσταση στην αρχική οθόνη για γρήγορη πρόσβαση
        </p>
        <button
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 rounded px-1.5 py-0.5 text-[11.5px] font-medium text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
        >
          {expanded ? 'Απόκρυψη' : 'Οδηγίες'}
        </button>
        <button
          onClick={handleDismiss}
          className="grid h-6 w-6 shrink-0 place-items-center rounded text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
          aria-label="Κλείσιμο"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {expanded && (
        <div className="border-t border-line">
          <div className="mx-auto max-w-5xl space-y-1.5 px-4 py-2.5 text-[11.5px] leading-5 text-fg-3">
            <p className="flex items-start gap-1.5">
              <Share className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                <span className="text-fg-2">iPhone:</span> Κοινοποίηση → «Προσθήκη στην
                οθόνη αφετηρίας».
              </span>
            </p>
            <p className="flex items-start gap-1.5">
              <MoreVertical className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                <span className="text-fg-2">Android:</span> Μενού → «Εγκατάσταση
                εφαρμογής».
              </span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
