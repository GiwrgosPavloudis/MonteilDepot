import React, { useEffect, useState } from 'react';
import { BellRing, Mail, Send, Smartphone } from 'lucide-react';
import clsx from 'clsx';
import { onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { dataDoc } from '../lib/firestorePaths';
import { httpsCallable } from 'firebase/functions';

import { useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import { db, functions } from '../lib/firebase';
import {
  disablePush,
  enablePush,
  getDeviceToken,
  getPermission,
  getPushSupport,
} from '../lib/pushNotifications';
import type { PushSupport } from '../lib/pushNotifications';

interface Channels {
  push: boolean;
  email: boolean;
}

interface Settings {
  email: string;
  instantOut: Channels;
  dailySummary: Channels & { time: string };
  tokens: string[];
  newJob: boolean;
}

// Ίδιες προεπιλογές με τον server (functions/src/notify-logic.ts → DEFAULT_SETTINGS).
const DEFAULTS: Settings = {
  email: '',
  instantOut: { push: true, email: false },
  dailySummary: { push: true, email: false, time: '08:00' },
  tokens: [],
  newJob: true,
};

const resolve = (raw: Record<string, unknown> | undefined): Settings => {
  const instant = (raw?.instantOut ?? {}) as Partial<Channels>;
  const summary = (raw?.dailySummary ?? {}) as Partial<Settings['dailySummary']>;
  return {
    email: typeof raw?.email === 'string' ? raw.email : '',
    instantOut: { ...DEFAULTS.instantOut, ...instant },
    dailySummary: { ...DEFAULTS.dailySummary, ...summary },
    tokens: Array.isArray(raw?.tokens) ? (raw.tokens as string[]) : [],
    newJob: typeof raw?.newJob === 'boolean' ? raw.newJob : DEFAULTS.newJob,
  };
};

// Ώρες σύνοψης ανά 15 λεπτά (ο server ελέγχει κάθε 15 λεπτά, ώρα Ελλάδας).
const TIMES = Array.from({ length: 96 }, (_, i) =>
  `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`
);

const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

interface Delivery {
  channel: 'push' | 'email';
  status: string;
  detail?: string | null;
}

const DELIVERY_TEXT: Record<string, string> = {
  sent: 'στάλθηκε',
  error: 'απέτυχε',
  'skipped-disabled': 'απενεργοποιημένο',
  'skipped-no-device': 'καμία συσκευή με ενεργές ειδοποιήσεις',
  'skipped-no-address': 'δεν έχει οριστεί email',
  'skipped-no-key': 'η αποστολή email δεν έχει ρυθμιστεί στον server',
  'skipped-emulator': 'δοκιμαστικό περιβάλλον — δεν παραδίδεται',
};

const describeDeliveries = (deliveries: Delivery[]) =>
  deliveries
    .map((d) => `${d.channel === 'push' ? 'Push' : 'Email'}: ${DELIVERY_TEXT[d.status] ?? d.status}${d.detail ? ` (${d.detail})` : ''}`)
    .join(' · ');

const callables = {
  test: () => httpsCallable<void, { deliveries: Delivery[] }>(functions, 'sendTestNotification')(),
  summary: () => httpsCallable<void, { empty: boolean; deliveries: Delivery[] }>(functions, 'sendSummaryNow')(),
};

const ChannelToggle: React.FC<{
  label: string;
  icon: React.ElementType;
  on: boolean;
  onChange: (on: boolean) => void;
}> = ({ label, icon: Icon, on, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    onClick={() => onChange(!on)}
    className={clsx(
      'flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border text-[13px] font-medium transition-colors',
      on ? 'border-fg-3 bg-surface-3 text-fg' : 'border-line bg-surface-2 text-fg-3 hover:text-fg-2'
    )}
  >
    <Icon className="h-4 w-4" strokeWidth={1.4} />
    <span>{label}</span>
    <span className={clsx('text-[11px]', on ? 'text-ok' : 'text-fg-3')}>{on ? 'Ενεργό' : 'Ανενεργό'}</span>
  </button>
);

/**
 * Ρυθμίσεις ειδοποιήσεων (μόνο Διαχειριστής, για τον εαυτό του): άμεσο «Τελείωσε» και
 * ημερήσια σύνοψη, με Push και/ή email, ώρα σύνοψης, και ενεργοποίηση push σε αυτή τη συσκευή.
 */
export const NotificationSettingsView: React.FC = () => {
  const { currentUser, isAdmin } = useAuth();
  const { showToast } = useStock();
  const uid = currentUser?.orgId ? currentUser.id : undefined;
  const orgId = currentUser?.orgId ?? '';

  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [emailDraft, setEmailDraft] = useState('');
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [permission, setPermission] = useState(getPermission);
  const [deviceToken, setDeviceToken] = useState(getDeviceToken);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState('');

  useEffect(() => {
    void getPushSupport().then(setSupport);
  }, []);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      dataDoc(db, orgId, 'notificationSettings', uid),
      (snap) => {
        const next = resolve(snap.data());
        setSettings(next);
        setEmailDraft((draft) => (loaded ? draft : next.email));
        setLoaded(true);
      },
      () => setLoaded(true)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- το loaded διαβάζεται μόνο για την πρώτη τιμή
  }, [uid, orgId]);

  if (!uid) return null;

  const save = async (patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    try {
      await setDoc(dataDoc(db, orgId, 'notificationSettings', uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
    } catch {
      showToast('Δεν αποθηκεύτηκε η ρύθμιση. Ελέγξτε τη σύνδεση.', { tone: 'error' });
    }
  };

  const saveEmail = () => {
    const value = emailDraft.trim();
    if (value === settings.email) return;
    if (value && !isValidEmail(value)) {
      showToast('Η διεύθυνση email δεν είναι έγκυρη.', { tone: 'error' });
      return;
    }
    void save({ email: value });
    showToast(value ? 'Το email αποθηκεύτηκε' : 'Το email αφαιρέθηκε');
  };

  const emailMissing = (settings.instantOut.email || settings.dailySummary.email) && !settings.email;
  const thisDeviceOn = Boolean(deviceToken && settings.tokens.includes(deviceToken) && permission === 'granted');

  const handleEnablePush = async () => {
    setBusy('enable');
    try {
      const token = await enablePush(orgId, uid);
      setDeviceToken(token);
      showToast('Οι ειδοποιήσεις ενεργοποιήθηκαν σε αυτή τη συσκευή');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Δεν ήταν δυνατή η ενεργοποίηση.', { tone: 'error' });
    } finally {
      setPermission(getPermission());
      setBusy(null);
    }
  };

  const handleDisablePush = async () => {
    setBusy('disable');
    try {
      await disablePush(orgId, uid);
      setDeviceToken(null);
      showToast('Οι ειδοποιήσεις σταμάτησαν σε αυτή τη συσκευή');
    } finally {
      setBusy(null);
    }
  };

  const runCallable = async (name: 'test' | 'summary') => {
    setBusy(name);
    setResult('');
    try {
      if (name === 'test') {
        const { data } = await callables.test();
        setResult(describeDeliveries(data.deliveries));
      } else {
        const { data } = await callables.summary();
        setResult(
          data.empty
            ? 'Δεν υπάρχουν ανοιχτές ελλείψεις — δεν στάλθηκε τίποτα.'
            : describeDeliveries(data.deliveries)
        );
      }
    } catch (err) {
      setResult(err instanceof Error ? `Απέτυχε: ${err.message}` : 'Απέτυχε.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3 safe-bottom">
      <div>
        <h2 className="text-[14px] font-semibold text-fg">Ειδοποιήσεις</h2>
        <p className="mt-0.5 text-[11.5px] text-fg-3">
          {isAdmin ? 'Οι ρυθμίσεις είναι δικές σας· οι άλλοι Διαχειριστές έχουν τις δικές τους.' : 'Οι ρυθμίσεις ισχύουν μόνο για εσάς.'}
        </p>
      </div>

      {/* Αυτή η συσκευή (Web Push) */}
      <section className="panel space-y-3 p-4">
        <div className="flex items-start gap-2.5">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-fg-3" strokeWidth={1.4} />
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-fg">Ειδοποιήσεις σε αυτή τη συσκευή</p>
            <p className="mt-0.5 text-[11.5px] leading-5 text-fg-3">
              {support === null && 'Έλεγχος…'}
              {support === 'not-configured' &&
                'Οι ειδοποιήσεις push δεν έχουν ρυθμιστεί ακόμη στην εφαρμογή (λείπει το κλειδί Web Push).'}
              {support === 'unsupported' && 'Αυτός ο browser δεν υποστηρίζει ειδοποιήσεις push.'}
              {support === 'ios-install' &&
                'Για ειδοποιήσεις, πρόσθεσε την εφαρμογή στην οθόνη Αφετηρίας (Κοινοποίηση → Προσθήκη στην οθόνη Αφετηρίας). Άνοιξέ την από εκεί και ενεργοποίησέ τες ξανά εδώ (χρειάζεται iOS 16.4 ή νεότερο).'}
              {support === 'ready' && permission === 'denied' &&
                'Οι ειδοποιήσεις είναι μπλοκαρισμένες για την εφαρμογή. Επιτρέψτε τες από τις ρυθμίσεις της συσκευής ή του browser.'}
              {support === 'ready' && permission !== 'denied' &&
                (thisDeviceOn ? 'Ενεργές σε αυτή τη συσκευή.' : 'Ανενεργές σε αυτή τη συσκευή.')}
            </p>
          </div>
        </div>

        {support === 'ready' && permission !== 'denied' && (
          thisDeviceOn ? (
            <button type="button" onClick={handleDisablePush} disabled={busy !== null} className="btn btn-ghost h-11 w-full">
              Απενεργοποίηση σε αυτή τη συσκευή
            </button>
          ) : (
            <button type="button" onClick={handleEnablePush} disabled={busy !== null} className="btn btn-primary h-11 w-full">
              <BellRing className="h-4 w-4" strokeWidth={1.4} />
              <span>{busy === 'enable' ? 'Ενεργοποίηση…' : 'Ενεργοποίηση ειδοποιήσεων'}</span>
            </button>
          )
        )}
        <p className="text-[11px] text-fg-3">
          Συσκευές με ενεργές ειδοποιήσεις: <span className="num">{settings.tokens.length}</span>
        </p>
      </section>

      {/* Νέα ανάθεση εργασίας (όλοι οι ρόλοι) */}
      <section className="panel space-y-3 p-4">
        <div>
          <p className="text-[13px] font-medium text-fg">Νέα εργασία</p>
          <p className="mt-0.5 text-[11.5px] leading-5 text-fg-3">
            Ειδοποίηση όταν σας ανατίθεται εργασία, με το έργο και τον αριθμό προϊόντων.
          </p>
        </div>
        <div className="flex gap-2">
          <ChannelToggle label="Push" icon={BellRing} on={settings.newJob} onChange={(newJob) => void save({ newJob })} />
        </div>
      </section>

      {isAdmin && (
        <>
      {/* Άμεσο «Τελείωσε» */}
      <section className="panel space-y-3 p-4">
        <div>
          <p className="text-[13px] font-medium text-fg">Άμεση ειδοποίηση «Τελείωσε»</p>
          <p className="mt-0.5 text-[11.5px] leading-5 text-fg-3">
            Μόλις ένα είδος δηλωθεί «Τελείωσε», με το είδος και ποιος το δήλωσε. Τα «Λίγο έμεινε»
            εμφανίζονται μόνο στη σύνοψη.
          </p>
        </div>
        <div className="flex gap-2">
          <ChannelToggle label="Push" icon={BellRing} on={settings.instantOut.push}
            onChange={(push) => void save({ instantOut: { ...settings.instantOut, push } })} />
          <ChannelToggle label="Email" icon={Mail} on={settings.instantOut.email}
            onChange={(email) => void save({ instantOut: { ...settings.instantOut, email } })} />
        </div>
      </section>

      {/* Ημερήσια σύνοψη */}
      <section className="panel space-y-3 p-4">
        <div>
          <p className="text-[13px] font-medium text-fg">Ημερήσια σύνοψη</p>
          <p className="mt-0.5 text-[11.5px] leading-5 text-fg-3">
            Μία φορά την ημέρα: όσα είναι προς παραγγελία («Τελείωσε», «Λίγο έμεινε») και όσα
            αναμένουν παραλαβή. Αν δεν υπάρχουν ελλείψεις, δεν στέλνεται τίποτα.
          </p>
        </div>
        <div className="flex gap-2">
          <ChannelToggle label="Push" icon={BellRing} on={settings.dailySummary.push}
            onChange={(push) => void save({ dailySummary: { ...settings.dailySummary, push } })} />
          <ChannelToggle label="Email" icon={Mail} on={settings.dailySummary.email}
            onChange={(email) => void save({ dailySummary: { ...settings.dailySummary, email } })} />
        </div>
        <label className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-fg-2">Ώρα αποστολής (ώρα Ελλάδας)</span>
          <select
            value={settings.dailySummary.time}
            onChange={(e) => void save({ dailySummary: { ...settings.dailySummary, time: e.target.value } })}
            className="input num h-11 w-28 text-center"
          >
            {TIMES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
      </section>

      {/* Email */}
      <section className="panel space-y-2 p-4">
        <label className="label" htmlFor="notify-email">
          Email για ειδοποιήσεις
        </label>
        <input
          id="notify-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="π.χ. manager@example.gr"
          value={emailDraft}
          onChange={(e) => setEmailDraft(e.target.value)}
          onBlur={saveEmail}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
          className="input h-11"
        />
        {emailMissing && (
          <p className="text-[11.5px] text-warn">Έχετε ενεργό email αλλά δεν έχει οριστεί διεύθυνση.</p>
        )}
      </section>

        </>
      )}

      {isAdmin && (
      <>
      {/* Δοκιμές */}
      <section className="panel space-y-2 p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          {/* flex-1 μόνο οριζόντια (sm): σε στήλη θα μηδένιζε το ύψος των κουμπιών. */}
          <button type="button" onClick={() => void runCallable('test')} disabled={busy !== null || !loaded} className="btn btn-outline h-11 w-full sm:flex-1">
            <Send className="h-4 w-4" strokeWidth={1.4} />
            <span>{busy === 'test' ? 'Αποστολή…' : 'Δοκιμαστική ειδοποίηση'}</span>
          </button>
          <button type="button" onClick={() => void runCallable('summary')} disabled={busy !== null || !loaded} className="btn btn-outline h-11 w-full sm:flex-1">
            <Mail className="h-4 w-4" strokeWidth={1.4} />
            <span>{busy === 'summary' ? 'Αποστολή…' : 'Αποστολή σύνοψης τώρα'}</span>
          </button>
        </div>
        {result && (
          <p role="status" className="text-[12px] leading-5 text-fg-2">
            {result}
          </p>
        )}
      </section>
      </>
      )}
    </div>
  );
};
