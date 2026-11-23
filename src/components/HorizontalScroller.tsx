import React, { useCallback, useEffect, useRef, useState } from 'react';

interface HorizontalScrollerProps {
  children: React.ReactNode;
  /** Κλάσεις της σειράς που κυλά (π.χ. `flex gap-1`). */
  className?: string;
  /** Όταν αλλάζει, το στοιχείο με `data-active="true"` κυλά ώστε να φαίνεται ολόκληρο. */
  activeKey?: string;
  /** Αλλάζει όταν αλλάζει το περιεχόμενο (π.χ. πλήθος κατηγοριών), για να ξαναμετρηθεί η μπάρα. */
  contentKey?: string | number;
  ariaLabel?: string;
}

const MIN_THUMB_PERCENT = 12;
// Περιθώριο ώστε το ενεργό στοιχείο να μη «κολλάει» στην άκρη μετά την αυτόματη κύλιση.
const EDGE_GAP = 8;

/**
 * Οριζόντια σειρά με δική μας λεπτή μπάρα κύλισης από κάτω. Η μπάρα του browser δεν φαίνεται
 * στο κινητό (iOS/Android την κρύβουν και αγνοούν τα χρώματα), οπότε κρύβεται και σχεδιάζεται
 * εδώ: εμφανίζεται μόνο όταν το περιεχόμενο δεν χωράει, σέρνεται με ποντίκι ή δάχτυλο, και
 * πατώντας στη ράγα κυλά ως εκεί. Ο τροχός του ποντικιού (κάθετος) κυλά οριζόντια· touchpad και
 * δάχτυλο δουλεύουν φυσικά. Η μπάρα είναι στη ροή της σελίδας (όχι από πάνω), άρα δεν καλύπτει
 * τίποτα.
 */
export const HorizontalScroller: React.FC<HorizontalScrollerProps> = ({
  children,
  className = '',
  activeKey,
  contentKey,
  ariaLabel,
}) => {
  const rowRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; startScroll: number } | null>(null);
  const [bar, setBar] = useState({ visible: false, left: 0, width: 100 });

  const measure = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const maxScroll = row.scrollWidth - row.clientWidth;
    const visible = maxScroll > 1;
    const width = visible ? Math.max(MIN_THUMB_PERCENT, (row.clientWidth / row.scrollWidth) * 100) : 100;
    const left = visible ? (row.scrollLeft / maxScroll) * (100 - width) : 0;
    setBar((prev) =>
      prev.visible === visible && Math.abs(prev.left - left) < 0.05 && Math.abs(prev.width - width) < 0.05
        ? prev
        : { visible, left, width }
    );
  }, []);

  // Αλλαγές πλάτους (περιστροφή οθόνης, παράθυρο) και περιεχομένου.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    Array.from(row.children).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, [measure, contentKey]);

  // Κάθετος τροχός → οριζόντια κύλιση, μόνο όσο η σειρά μπορεί να κυλήσει προς τα εκεί·
  // στις άκρες η σελίδα κυλά κανονικά.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return; // touchpad οριζόντια: φυσικά
      const maxScroll = row.scrollWidth - row.clientWidth;
      if (maxScroll <= 1) return;
      const canScroll = event.deltaY > 0 ? row.scrollLeft < maxScroll - 1 : row.scrollLeft > 0;
      if (!canScroll) return;
      event.preventDefault();
      row.scrollLeft += event.deltaY;
    };
    row.addEventListener('wheel', onWheel, { passive: false });
    return () => row.removeEventListener('wheel', onWheel);
  }, []);

  // Το επιλεγμένο στοιχείο να φαίνεται ολόκληρο (χωρίς scrollIntoView, που θα κυλούσε και τη σελίδα).
  useEffect(() => {
    const row = rowRef.current;
    const active = row?.querySelector<HTMLElement>('[data-active="true"]');
    if (!row || !active) return;
    const start = active.offsetLeft;
    const end = start + active.offsetWidth;
    if (start < row.scrollLeft + EDGE_GAP) {
      row.scrollTo({ left: Math.max(0, start - EDGE_GAP), behavior: 'smooth' });
    } else if (end > row.scrollLeft + row.clientWidth - EDGE_GAP) {
      row.scrollTo({ left: end - row.clientWidth + EDGE_GAP, behavior: 'smooth' });
    }
  }, [activeKey]);

  const scrollPerTrackPixel = () => {
    const row = rowRef.current;
    const track = trackRef.current;
    if (!row || !track) return 0;
    const thumbPx = (bar.width / 100) * track.clientWidth;
    const free = track.clientWidth - thumbPx;
    return free > 0 ? (row.scrollWidth - row.clientWidth) / free : 0;
  };

  const onThumbPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const row = rowRef.current;
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startScroll: row.scrollLeft };
  };

  const onThumbPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const row = rowRef.current;
    if (!row || drag.current?.pointerId !== event.pointerId) return;
    row.scrollLeft = drag.current.startScroll + (event.clientX - drag.current.startX) * scrollPerTrackPixel();
  };

  const endDrag = () => {
    drag.current = null;
  };

  // Πάτημα στη ράγα (εκτός λαβής): η λαβή πάει με το κέντρο της στο σημείο.
  const onTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const row = rowRef.current;
    const track = trackRef.current;
    if (!row || !track) return;
    const rect = track.getBoundingClientRect();
    const thumbPx = (bar.width / 100) * rect.width;
    const target = event.clientX - rect.left - thumbPx / 2;
    row.scrollTo({ left: Math.max(0, target) * scrollPerTrackPixel(), behavior: 'smooth' });
  };

  return (
    <div>
      <div
        ref={rowRef}
        onScroll={measure}
        aria-label={ariaLabel}
        className={`no-scrollbar relative overflow-x-auto ${className}`}
      >
        {children}
      </div>

      {bar.visible && (
        // Ψηλή ζώνη αφής (12px) με λεπτή ράγα (3px) στη μέση· στη ροή της σελίδας, όχι από πάνω.
        <div
          ref={trackRef}
          onPointerDown={onTrackPointerDown}
          className="group relative mt-1 h-3 cursor-pointer touch-none select-none"
          aria-hidden
        >
          <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-[2px] bg-surface-2" />
          <div
            onPointerDown={onThumbPointerDown}
            onPointerMove={onThumbPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            data-scroll-thumb
            className="absolute inset-y-0 cursor-grab active:cursor-grabbing"
            style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
          >
            <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-[2px] bg-line-2 transition-colors group-hover:bg-fg-3" />
          </div>
        </div>
      )}
    </div>
  );
};
