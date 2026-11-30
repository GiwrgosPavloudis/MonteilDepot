import React, { useEffect, useState } from 'react';
import { ArrowRight, BellRing, CalendarCheck, ClipboardList, FileBarChart, History, LogIn, Menu, PackageSearch, Plus, Upload, Wrench, X } from 'lucide-react';
import { LogoMark, Wordmark } from './LogoMark';
import { StatusPill } from './StatusPill';

/** Σύνδεσμος κρατήσεων της παρουσίασης (cal.com). Χωρίς fallback σε mailto. */
export const BOOKING_URL = 'https://cal.com/monteildepot/parousiasi';

interface LandingScreenProps {
  onLogin: () => void;
}

const BookingLink: React.FC<{ className: string; children: React.ReactNode }> = ({ className, children }) => (
  <a href={BOOKING_URL} target="_blank" rel="noopener noreferrer" className={className}>
    {children}
  </a>
);

/** Σύνδεσμοι του navbar (και του πάνελ στο κινητό). */
const NAV_LINKS: [string, string][] = [
  ['#how', 'Πώς λειτουργεί'],
  ['#start', 'Πώς ξεκινάτε'],
  ['#faq', 'Συχνές ερωτήσεις'],
];

const FAQ: [string, string][] = [
  ['Χρειάζεται να καταχωρίσω ξανά τα είδη μου;', 'Όχι. Εισάγετε τον υπάρχοντα κατάλογό σας από αρχείο CSV, JSON, PDF ή Word.'],
  ['Σε ποιες επιχειρήσεις απευθύνεται;', 'Σε κάθε επιχείρηση με φυσικό απόθεμα, όπως αναλώσιμα, υλικά ή ανταλλακτικά, που θέλει να ξέρει έγκαιρα τι λείπει και ποιος το χρησιμοποίησε.'],
  ['Πόσο εύκολα το μαθαίνει το προσωπικό;', 'Κάθε εργαζόμενος έχει δικό του λογαριασμό και αναφέρει με ένα πάτημα ότι κάτι «Λίγο έμεινε» ή «Τελείωσε». Δεν χρειάζεται εγκατάσταση: η εφαρμογή ανοίγει από τον browser, σε κινητό ή υπολογιστή.'],
  ['Γιατί χρειάζεται συνάντηση πριν από την πρόσβαση;', 'Θέλουμε να γνωρίζουμε τις ανάγκες σας ώστε ο λογαριασμός να στηθεί σωστά από την αρχή. Αν η εφαρμογή δεν σας καλύπτει, θα σας το πούμε ευθέως.'],
  ['Ποιο είναι το κόστος;', 'Την τιμή τη συζητάμε στη συνάντηση, αφού δείτε την εφαρμογή. Η συνάντηση δεν σας δεσμεύει σε τίποτα.'],
];

const BOOKING_NOTE = 'Συνάντηση 30 λεπτών, online μέσω Zoom. Την τιμή την συζητάμε στη συνάντηση.';

const STARS = Array.from({ length: 28 }, (_, i) => ({
  left: `${(i * 37 + 11) % 100}%`,
  top: `${(i * 53 + 7) % 100}%`,
  delay: `${(i % 9) * -3}s`,
  size: i % 5 === 0 ? 2 : 1,
}));

const SAMPLE_ROWS: { name: string; qty: string; kind: 'out' | 'low' | 'pending' | 'ok'; label: string }[] = [
  { name: 'Απορρυπαντικό δαπέδου', qty: '0', kind: 'out', label: 'Τελείωσε' },
  { name: 'Χαρτί κουζίνας', qty: '2', kind: 'low', label: 'Λίγο έμεινε' },
  { name: 'Σακούλες απορριμμάτων', qty: '6', kind: 'pending', label: 'Σε παραγγελία' },
  { name: 'Γάντια νιτριλίου', qty: '24', kind: 'ok', label: 'Επαρκεί' },
];

const Reveal: React.FC<{ step?: number; className?: string; children: React.ReactNode }> = ({ step = 0, className, children }) => (
  <div className={`ld-reveal ${className ?? ''}`} style={{ animationDelay: `${step * 0.1}s` }}>
    {children}
  </div>
);

/** Landing Red Noir: εμφανίζεται πριν τη σύνδεση. Η «Κλείστε παρουσίαση» ανοίγει τον σύνδεσμο κρατήσεων, η «Σύνδεση» την είσοδο. */
export const LandingScreen: React.FC<LandingScreenProps> = ({ onLogin }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);
  const closeMenu = () => setMenuOpen(false);
  return (
  <div className="relative min-h-dvh overflow-x-hidden bg-canvas text-fg">
    {/* Φόντο: warm gradient, αστέρια, πλέγμα 40px, κόκκινη λάμψη */}
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[900px] bg-[linear-gradient(#1a0505,#000)] opacity-90" aria-hidden="true" />
    <div className="ld-grid pointer-events-none absolute inset-x-0 top-0 h-[900px]" aria-hidden="true" />
    <div
      className="pointer-events-none absolute left-1/2 top-[120px] h-[420px] w-[720px] max-w-full -translate-x-1/2 rounded-full bg-accent/20 blur-[120px]"
      aria-hidden="true"
    />
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {STARS.map((s, i) => (
        <span key={i} className="ld-star" style={{ left: s.left, top: s.top, width: s.size, height: s.size, animationDelay: s.delay }} />
      ))}
    </div>

    {/* Navbar */}
    <header className="sticky top-3 z-30 px-3">
      <nav className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-full border border-line-2 bg-black/70 py-2.5 pl-4 pr-2.5 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <LogoMark width={26} />
          <Wordmark size={17} className="max-[400px]:hidden" />
        </div>
        <div className="hidden items-center gap-6 text-[13px] text-fg-2 min-[761px]:flex">
          {NAV_LINKS.map(([href, label]) => (
            <a key={href} href={href} className="hover:text-fg">{label}</a>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onLogin} className="btn btn-ghost h-11 rounded-full px-2.5 text-[13px] max-[760px]:hidden">
            Σύνδεση
          </button>
          <BookingLink className="btn btn-outline h-11 rounded-full px-4 text-[11px] font-bold uppercase tracking-[0.12em] max-[600px]:hidden">
            Κλείστε παρουσίαση
            <ArrowRight size={14} aria-hidden="true" />
          </BookingLink>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Μενού"
            aria-expanded={menuOpen}
            aria-controls="ld-menu"
            className="btn btn-ghost h-11 w-11 rounded-full p-0 min-[761px]:hidden"
          >
            {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
      </nav>
      {menuOpen && (
        <div id="ld-menu" className="mx-auto mt-2 flex max-w-5xl flex-col gap-1 rounded-2xl border border-line-2 bg-surface-2 p-3 min-[761px]:hidden">
          {NAV_LINKS.map(([href, label]) => (
            <a key={href} href={href} onClick={closeMenu} className="flex min-h-12 items-center rounded-xl px-3 text-[15px] hover:bg-surface-3">{label}</a>
          ))}
          <button type="button" onClick={() => { closeMenu(); onLogin(); }} className="flex min-h-12 items-center rounded-xl px-3 text-left text-[15px] hover:bg-surface-3">
            Σύνδεση
          </button>
          <a href={BOOKING_URL} target="_blank" rel="noopener noreferrer" onClick={closeMenu} className="btn btn-primary mt-1 h-12 w-full">
            Κλείστε παρουσίαση
          </a>
        </div>
      )}
    </header>

    <main className="relative z-10">
      {/* Hero */}
      <section className="mx-auto max-w-4xl px-5 pb-20 pt-16 text-center sm:pt-24">
        <Reveal>
          <span className="inline-flex max-w-full items-center gap-2.5 rounded-2xl border border-line-2 bg-surface/80 py-1.5 pl-3 pr-3.5 text-left text-[12px] text-fg-2 sm:rounded-full">
            <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
              <span className="ld-ping absolute inset-0 rounded-full bg-accent" />
              <span className="relative h-2 w-2 rounded-full bg-accent" />
            </span>
            Ειδοποιήσεις για ό,τι τελειώνει, πριν τελειώσει
          </span>
        </Reveal>
        <Reveal step={1}>
          <h1 className="font-serif mt-7 text-[clamp(2.4rem,8vw,4.75rem)] font-extrabold leading-[1.04] tracking-[-0.045em]">
            <span className="bg-linear-to-b from-white to-white/55 bg-clip-text text-transparent">Το απόθεμά σας,</span>
            <br />
            <span className="bg-linear-to-b from-white to-white/55 bg-clip-text text-transparent">πάντα υπό </span>
            <span className="relative inline-block text-accent-text">
              έλεγχο
              <svg className="absolute -bottom-2 left-0 w-full" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
                <path d="M2 8 C 50 2, 110 2, 198 7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
            </span>
          </h1>
        </Reveal>
        <Reveal step={2}>
          <p className="mx-auto mt-8 max-w-2xl text-[16px] font-light leading-7 text-fg-2 sm:text-[18px] sm:leading-8">
            Ανεβάστε τον κατάλογο των προϊόντων σας (CSV, JSON, PDF ή Word). Το MonteilDepot σας δείχνει τι τελείωσε και τι λιγοστεύει, βγάζει αναφορές και μοιράζει τις εργασίες στο προσωπικό της αποθήκης.
          </p>
        </Reveal>
        <Reveal step={3} className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <span className="ld-conic rounded-full p-px">
            <BookingLink className="btn h-[52px] rounded-full bg-black px-7 text-[14px] text-fg">
              Κλείστε παρουσίαση <CalendarCheck size={16} aria-hidden="true" />
            </BookingLink>
          </span>
          <button type="button" onClick={onLogin} className="btn btn-outline h-[52px] rounded-full bg-surface-2 px-7 text-[14px]">
            <LogIn size={16} aria-hidden="true" /> Σύνδεση
          </button>
        </Reveal>
        <Reveal step={4}>
          <p className="mt-4 text-[12px] text-fg-3">{BOOKING_NOTE}</p>
        </Reveal>
      </section>

      {/* Πώς δουλεύει */}
      <section id="how" className="mx-auto max-w-5xl px-5">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 rounded-xl border border-line bg-surface/80 px-6 py-5 md:grid-cols-[auto_1fr_1fr_1fr] md:items-center md:gap-8">
          <p className="eyebrow">Πώς δουλεύει</p>
          {[
            ['01', 'Ανεβάζετε τον κατάλογο'],
            ['02', 'Βλέπετε τι λείπει'],
            ['03', 'Αναθέτετε εργασίες'],
          ].map(([n, t]) => (
            <p key={n} className="flex items-baseline gap-3 text-[15px] font-medium">
              <span className="num text-[12px] font-bold text-accent-text">{n}</span>
              {t}
            </p>
          ))}
        </div>
      </section>

      {/* Bento */}
      <section id="features" className="mx-auto mt-24 max-w-5xl px-5">
        <p className="eyebrow">Λειτουργίες</p>
        <h2 className="font-serif mt-3 max-w-xl text-[clamp(1.75rem,4.5vw,2.75rem)] font-bold leading-[1.1] tracking-[-0.04em]">
          Ό,τι χρειάζεται η αποθήκη, σε μία οθόνη
        </h2>
        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-6">
          <article className="rounded-xl border border-line bg-surface p-6 md:col-span-4">
            <BellRing size={18} className="text-fg-2" aria-hidden="true" />
            <h3 className="font-serif mt-4 text-[20px] font-bold tracking-[-0.03em]">Ειδοποιήσεις αποθέματος</h3>
            <p className="mt-2 text-[14px] text-fg-2">Τα είδη που τελείωσαν ή λιγοστεύουν έρχονται πρώτα, με σχήμα και ετικέτα που διαβάζονται με μια ματιά.</p>
            <ul className="mt-5 divide-y rounded-xl border border-line bg-black/60">
              {SAMPLE_ROWS.map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="min-w-0 truncate text-[13.5px]">{r.name}</span>
                  <span className="flex shrink-0 items-center gap-4">
                    <StatusPill kind={r.kind}>{r.label}</StatusPill>
                    <span className="num-serif w-8 text-right text-[18px]">{r.qty}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] text-fg-3">Ενδεικτικά δεδομένα.</p>
          </article>
          <article className="rounded-xl border border-line bg-surface p-6 md:col-span-2">
            <FileBarChart size={18} className="text-fg-2" aria-hidden="true" />
            <h3 className="font-serif mt-4 text-[20px] font-bold tracking-[-0.03em]">Αναφορές</h3>
            <p className="mt-2 text-[14px] text-fg-2">Λίστα παραγγελίας έτοιμη για αντιγραφή ή CSV, και κατανάλωση ανά έργο και προϊόν.</p>
          </article>
          <article className="rounded-xl border border-line bg-surface p-6 md:col-span-3">
            <ClipboardList size={18} className="text-fg-2" aria-hidden="true" />
            <h3 className="font-serif mt-4 text-[20px] font-bold tracking-[-0.03em]">Εργασίες</h3>
            <p className="mt-2 text-[14px] text-fg-2">Ο Διαχειριστής αναθέτει εργασίες στο προσωπικό· ο εργάτης δηλώνει τι πήρε και πόσο έμεινε, με ένα χέρι, από το κινητό.</p>
          </article>
          <article className="rounded-xl border border-line bg-surface p-6 md:col-span-3">
            <History size={18} className="text-fg-2" aria-hidden="true" />
            <h3 className="font-serif mt-4 text-[20px] font-bold tracking-[-0.03em]">Ιστορικό κινήσεων</h3>
            <p className="mt-2 text-[14px] text-fg-2">Κάθε αναφορά, παραγγελία και παραλαβή καταγράφεται με το όνομα και την ώρα, χωρίς να χάνεται τίποτα.</p>
          </article>
        </div>
      </section>

      {/* Κόκκινη μπάντα */}
      <section className="mt-24 bg-primary px-5 py-14 text-center">
        <p className="font-serif mx-auto max-w-3xl text-[clamp(1.5rem,4vw,2.5rem)] font-extrabold leading-[1.15] tracking-[-0.04em] text-white">
          Να ξέρετε τι λείπει πριν το ζητήσει η δουλειά.
        </p>
      </section>

      {/* Πώς ξεκινάτε */}
      <section id="start" className="mx-auto mt-24 max-w-5xl px-5">
        <p className="eyebrow">Πώς ξεκινάτε</p>
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
          {[
            { icon: CalendarCheck, t: 'Κλείνετε μια συνάντηση', d: 'Συνάντηση 30 λεπτών, online μέσω Zoom: σας δείχνουμε την εφαρμογή και συζητάμε την τιμή.' },
            { icon: Wrench, t: 'Στήνουμε τον οργανισμό σας', d: 'Δημιουργούμε τον οργανισμό και τον λογαριασμό του Διαχειριστή.' },
            { icon: Upload, t: 'Συνδέεστε και ανεβάζετε τον κατάλογο', d: 'Εισάγετε το αρχείο σας (CSV, JSON, PDF, Word) και ξεκινάτε.' },
          ].map(({ icon: Icon, t, d }, i) => (
            <article key={t} className="rounded-xl border border-line bg-surface p-6">
              <div className="flex items-center justify-between">
                <Icon size={18} className="text-fg-2" aria-hidden="true" />
                <span className="num text-[12px] font-bold text-accent-text">0{i + 1}</span>
              </div>
              <h3 className="font-serif mt-4 text-[18px] font-bold tracking-[-0.03em]">{t}</h3>
              <p className="mt-2 text-[14px] text-fg-2">{d}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Συχνές ερωτήσεις: το ίδιο name στα <details> κρατά ανοιχτό ένα τη φορά */}
      <section id="faq" className="mx-auto mt-24 max-w-3xl scroll-mt-24 px-5">
        <p className="eyebrow">Συχνές ερωτήσεις</p>
        <div className="mt-6 divide-y divide-line rounded-xl border border-line bg-surface">
          {FAQ.map(([q, a]) => (
            <details key={q} name="faq" className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 text-[15px] font-medium marker:hidden [&::-webkit-details-marker]:hidden">
                {q}
                <Plus size={16} className="shrink-0 text-fg-2 transition-transform group-open:rotate-45" aria-hidden="true" />
              </summary>
              <p className="px-5 pb-5 text-[14px] leading-6 text-fg-2">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Τελικό CTA */}
      <section className="mx-auto mt-24 max-w-3xl px-5 text-center">
        <PackageSearch size={22} className="mx-auto text-accent" aria-hidden="true" />
        <h2 className="font-serif mt-4 text-[clamp(1.75rem,5vw,3rem)] font-extrabold leading-[1.1] tracking-[-0.045em]">Έτοιμοι να δείτε το απόθεμά σας;</h2>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <BookingLink className="btn btn-primary h-[52px] px-7 text-[14px]">
            Κλείστε παρουσίαση <ArrowRight size={16} aria-hidden="true" />
          </BookingLink>
          <button type="button" onClick={onLogin} className="btn btn-outline h-[52px] rounded-full px-7 text-[14px]">
            Σύνδεση
          </button>
        </div>
        <p className="mt-4 text-[12px] text-fg-3">{BOOKING_NOTE}</p>
      </section>
    </main>

    <footer className="relative z-10 mt-24 overflow-hidden border-t border-line px-5 pb-10 pt-12 text-center">
      <p className="ld-outline font-serif select-none text-[clamp(2.2rem,12.5vw,9.5rem)] font-extrabold leading-none tracking-[-0.05em]" aria-hidden="true">
        MONTEILDEPOT
      </p>
      <p className="mt-6 text-[12px] text-fg-3">© MonteilDepot</p>
    </footer>
  </div>
);
};
