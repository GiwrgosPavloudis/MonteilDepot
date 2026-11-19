import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, PackageCheck, Trash2, Truck } from 'lucide-react';
import clsx from 'clsx';
import { useStock } from '../context/StockContext';
import type { StockItem } from '../types';
import { PageHeader } from './PageHeader';
import { StatusPill } from './StatusPill';
import { describeOrder, isOrdered, isOutOfStock, orderListItems, REPORT_LABEL } from '../lib/stockStatus';

/** Η λίστα περιέχει μόνο `low`/`out`, οπότε πάντα υπάρχει ετικέτα. */
const statusLabel = (item: StockItem) => (isOutOfStock(item) ? REPORT_LABEL.out : REPORT_LABEL.low);

const SelectBox: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    className={clsx(
      'grid h-5 w-5 shrink-0 place-items-center rounded border transition-colors',
      checked ? 'border-gold bg-gold text-canvas' : 'border-line-2 bg-surface-2'
    )}
  >
    {checked && <Check className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden="true" />}
  </span>
);

/**
 * Λίστα παραγγελίας (μόνο Διαχειριστής). Πορεία κάθε έλλειψης:
 * Δηλώθηκε (από το Απόθεμα) → «Παραγγέλθηκε» (εδώ, ανά είδος ή μαζικά) → «Παρελήφθη» (εδώ,
 * με προαιρετικό αριθμό κλειστών συσκευασιών). Με την παραλαβή το είδος φεύγει από τη λίστα.
 */
export const OrderListView: React.FC = () => {
  const {
    items,
    showToast,
    markOrdered,
    markReceived,
    removeFromOrder,
    orderQuantities,
    setOrderQuantity,
    showLocations,
  } = useStock();

  const listItems = useMemo(() => orderListItems(items), [items]);

  const [selectedSupplier, setSelectedSupplier] = useState<string>('all');
  const [copied, setCopied] = useState<boolean>(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [receivingId, setReceivingId] = useState<string | null>(null);
  const [packages, setPackages] = useState('');

  const getSuggestedQty = (item: StockItem) => {
    if (orderQuantities[item.id] !== undefined) {
      return orderQuantities[item.id];
    }
    return Math.max(1, 2 * item.minQuantity - item.quantity);
  };

  // Στο context, ώστε να μένει μετά από αλλαγή καρτέλας και να επανέρχεται με την «Αναίρεση».
  const handleQuantityChange = (itemId: string, val: number) => setOrderQuantity(itemId, val);

  const suppliers = useMemo(() => {
    const set = new Set<string>();
    listItems.forEach((i) => {
      if (i.supplier) set.add(i.supplier);
    });
    return Array.from(set);
  }, [listItems]);

  const displayedItems = useMemo(() => {
    if (selectedSupplier === 'all') return listItems;
    return listItems.filter((i) => i.supplier === selectedSupplier);
  }, [listItems, selectedSupplier]);

  const toOrder = displayedItems.filter((item) => !isOrdered(item));
  const awaiting = displayedItems.filter(isOrdered);

  // «Σύνολο τεμαχίων»: άθροισμα των ποσοτήτων που φαίνονται στη λίστα (υπολογισμένο, όχι σταθερό).
  const totalQuantity = toOrder.reduce((sum, item) => sum + getSuggestedQty(item), 0);
  // Μετράνε μόνο τα επιλεγμένα που είναι ακόμη προς παραγγελία και φαίνονται.
  const selectedToOrder = toOrder.filter((item) => selected.has(item.id));
  const allSelected = toOrder.length > 0 && selectedToOrder.length === toOrder.length;

  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const clearSelection = (list: StockItem[]) =>
    setSelected((prev) => {
      const next = new Set(prev);
      list.forEach((item) => next.delete(item.id));
      return next;
    });

  const orderItems = (list: StockItem[]) => {
    markOrdered(list.map((item) => ({ id: item.id, quantity: getSuggestedQty(item) })));
    clearSelection(list);
  };

  // Χωρίς επιβεβαίωση: το toast δίνει «Αναίρεση» για 5".
  const removeItems = (list: StockItem[]) => {
    removeFromOrder(list.map((item) => ({ id: item.id, quantity: getSuggestedQty(item) })));
    clearSelection(list);
  };

  const startReceiving = (id: string) => {
    setReceivingId(id);
    setPackages('');
  };

  const confirmReceived = (item: StockItem) => {
    const raw = packages.trim();
    const count = raw === '' ? null : Number(raw);
    if (count !== null && (!Number.isInteger(count) || count < 0)) {
      showToast('Οι κλειστές συσκευασίες πρέπει να είναι ακέραιος αριθμός (0 ή περισσότερες).', { tone: 'error' });
      return;
    }
    markReceived(item.id, count);
    setReceivingId(null);
    setPackages('');
  };

  // Αντιγραφή / CSV: όσα είναι ακόμη προς παραγγελία (αυτά στέλνονται στον προμηθευτή).
  const generateOrderText = () => {
    const today = new Date().toLocaleDateString('el-GR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

    let text = `ΠΑΡΑΓΓΕΛΙΑ ΑΠΟΘΕΜΑΤΟΣ — ${today}\n`;
    if (selectedSupplier !== 'all') {
      text += `Προμηθευτής: ${selectedSupplier}\n`;
    }
    text += '------------------------------------\n';

    toOrder.forEach((item, index) => {
      const qty = getSuggestedQty(item);
      text += `${index + 1}. ${item.name}: ${qty} ${item.unit} (${statusLabel(item)})\n`;
    });

    text += '------------------------------------\n';
    text += `Σύνολο ειδών: ${toOrder.length}\n`;
    return text;
  };

  const handleCopy = () => {
    const text = generateOrderText();
    navigator.clipboard.writeText(text);
    setCopied(true);
    showToast('Το κείμενο αντιγράφηκε');
    setTimeout(() => setCopied(false), 2500);
  };

  const handleExportCSV = () => {
    const today = new Date().toISOString().split('T')[0];
    // Η στήλη «Τοποθεσία» μόνο όταν υπάρχουν πάνω από μία τοποθεσίες.
    const headers = [
      'Είδος',
      'Κατηγορία',
      'Κατάσταση',
      'Ποσότητα παραγγελίας',
      'Μονάδα',
      'Προμηθευτής',
      ...(showLocations ? ['Τοποθεσία'] : []),
    ];

    const rows = toOrder.map((item) => [
      `"${item.name.replace(/"/g, '""')}"`,
      `"${item.category.replace(/"/g, '""')}"`,
      `"${statusLabel(item)}"`,
      getSuggestedQty(item),
      `"${item.unit}"`,
      `"${(item.supplier || '-').replace(/"/g, '""')}"`,
      ...(showLocations ? [`"${item.location.replace(/"/g, '""')}"`] : []),
    ]);

    const csvContent =
      '﻿' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `paraggelia-${today}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Το CSV κατέβηκε');
  };

  const itemMeta = (item: StockItem) => (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-fg-3">
      <StatusPill kind={isOutOfStock(item) ? 'out' : 'low'}>{statusLabel(item)}</StatusPill>
      <span className="min-w-0 truncate">
        {item.category}
        {item.supplier ? ` · ${item.supplier}` : ''}
      </span>
    </div>
  );

  return (
    <div className="space-y-3 safe-bottom">
      {/* Header */}
      <PageHeader
        eyebrow="Προμήθειες"
        title="Λίστα παραγγελίας"
        subtitle={
          <>
            <span className="num">{toOrder.length}</span> προς παραγγελία ·{' '}
            <span className="num">{awaiting.length}</span> αναμένουν παραλαβή
          </>
        }
        actions={
          <>
            <button onClick={handleCopy} disabled={toOrder.length === 0} className="btn btn-outline">
              {copied ? (
                <Check className="h-4 w-4 text-ok" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>{copied ? 'Αντιγράφηκε' : 'Αντιγραφή'}</span>
            </button>
            <button onClick={handleExportCSV} disabled={toOrder.length === 0} className="btn btn-primary">
              <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Λήψη CSV</span>
            </button>
          </>
        }
      />

      {/* Supplier filter */}
      {suppliers.length > 0 && (
        <div className="flex items-center gap-2">
          <Truck className="h-4 w-4 shrink-0 text-gold" strokeWidth={1.75} aria-hidden="true" />
          <select
            aria-label="Προμηθευτής"
            value={selectedSupplier}
            onChange={(e) => setSelectedSupplier(e.target.value)}
            className="input w-auto max-w-[280px] pr-8 text-[13px]"
          >
            <option value="all">Όλοι οι προμηθευτές ({listItems.length})</option>
            {suppliers.map((s) => (
              <option key={s} value={s}>
                {s} ({listItems.filter((i) => i.supplier === s).length})
              </option>
            ))}
          </select>
        </div>
      )}

      {displayedItems.length === 0 ? (
        <section className="panel px-4 py-14 text-center text-[13px] text-fg-3">
          Δεν υπάρχουν είδη με «Λίγο έμεινε» ή «Τελείωσε».
        </section>
      ) : (
        <>
          {/* 1. Προς παραγγελία */}
          {toOrder.length > 0 && (
            <section className="panel overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  setSelected(allSelected ? new Set() : new Set(toOrder.map((item) => item.id)))
                }
                aria-pressed={allSelected}
                className="flex h-12 w-full items-center gap-2.5 border-b border-line px-4 text-left"
              >
                <SelectBox checked={allSelected} />
                <span className="th">Προς παραγγελία</span>
                <span className="num text-[12px] font-bold text-fg-2">{toOrder.length}</span>
                <span className="th ml-auto hidden w-[25rem] sm:block">Να παραγγελθούν</span>
              </button>

              <div className="divide-y divide-line">
                {toOrder.map((item) => (
                  <div key={item.id} data-order-row className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="flex min-w-0 flex-1 items-start gap-1">
                      <button
                        type="button"
                        onClick={() => toggleSelected(item.id)}
                        aria-pressed={selected.has(item.id)}
                        aria-label={`Επιλογή «${item.name}»`}
                        className="-my-1.5 -ml-3.5 grid h-11 w-11 shrink-0 place-items-center"
                      >
                        <SelectBox checked={selected.has(item.id)} />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-medium text-fg">{item.name}</div>
                        {itemMeta(item)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 sm:w-[25rem] sm:flex-nowrap sm:gap-2">
                      <label className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-fg-3">
                        {/* Η λέξη δεν χωράει δίπλα στα κουμπιά στο κινητό· μένει για αναγνώστες οθόνης. */}
                        <span className="sr-only">Ποσότητα</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          value={getSuggestedQty(item)}
                          onChange={(e) =>
                            handleQuantityChange(item.id, parseInt(e.target.value, 10) || 1)
                          }
                          className="input num-serif h-11 w-16 px-1 text-center text-[26px] font-bold text-gold"
                        />
                        {/* Μεγάλες μονάδες κόβονται, ώστε τα κουμπιά να χωράνε στα 360px. */}
                        <span className="max-w-[3.25rem] truncate" title={item.unit}>
                          {item.unit}
                        </span>
                      </label>
                      {/* Πιο διακριτικό από το «Παραγγέλθηκε»: ghost, χωρίς περίγραμμα. Στο κινητό μόνο το εικονίδιο. */}
                      <button
                        type="button"
                        onClick={() => removeItems([item])}
                        aria-label={`Αφαίρεση «${item.name}» από την παραγγελία`}
                        title="Αφαίρεση από την παραγγελία (το είδος μένει στο Απόθεμα)"
                        className="btn btn-ghost ml-auto shrink-0 px-3 text-fg-3 sm:ml-0 sm:px-3.5"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span className="sr-only sm:not-sr-only">Αφαίρεση</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => orderItems([item])}
                        className="btn btn-outline shrink-0 px-3 sm:px-4"
                      >
                        <Truck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>Παραγγέλθηκε</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Σύνολο: υπολογισμένο από τις ποσότητες της λίστας. */}
              <div className="flex items-center justify-between gap-4 border-t border-line-2 bg-surface-2 px-4 py-3">
                <span className="th">Σύνολο τεμαχίων</span>
                <span className="num-serif text-[26px] font-bold leading-none text-gold">{totalQuantity}</span>
              </div>
            </section>
          )}

          {/* 2. Αναμένεται παραλαβή */}
          {awaiting.length > 0 && (
            <section className="panel overflow-hidden">
              <div className="flex h-12 items-center gap-2 border-b border-line px-4">
                <span className="th">Αναμένεται παραλαβή</span>
                <span className="num text-[12px] font-bold text-fg-2">{awaiting.length}</span>
              </div>
              {/* Τα είδη που αναμένουν παραλαβή δεν αφαιρούνται από εδώ (μόνο «Παρελήφθη»). */}

              <div className="divide-y divide-line">
                {awaiting.map((item) => (
                  <div key={item.id} data-order-row className="space-y-2 px-4 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-medium text-fg">{item.name}</div>
                      {itemMeta(item)}
                      <div className="mt-1 flex items-center gap-1.5 truncate text-[11.5px] text-fg-2">
                        <Truck className="h-3.5 w-3.5 shrink-0 text-gold" strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate">{describeOrder(item)}</span>
                      </div>
                    </div>

                    {receivingId === item.id ? (
                      <div className="space-y-2 rounded-[12px] border border-line bg-surface-2 p-3">
                        <label className="label" htmlFor={`packages-${item.id}`}>
                          Κλειστές συσκευασίες στην αποθήκη (προαιρετικό)
                        </label>
                        <input
                          id={`packages-${item.id}`}
                          type="number"
                          inputMode="numeric"
                          min="0"
                          placeholder="π.χ. 12"
                          value={packages}
                          onChange={(e) => setPackages(e.target.value)}
                          className="input num"
                          autoFocus
                        />
                        <p className="text-[11px] leading-5 text-fg-3">
                          Αν το συμπληρώσετε, γίνεται το τρέχον απόθεμα του είδους. Η κατάσταση
                          επιστρέφει σε «καμία».
                        </p>
                        <div className="grid gap-2 min-[420px]:flex min-[420px]:justify-end">
                          <button
                            type="button"
                            onClick={() => setReceivingId(null)}
                            className="btn btn-ghost"
                          >
                            Άκυρο
                          </button>
                          <button
                            type="button"
                            onClick={() => confirmReceived(item)}
                            className="btn btn-primary"
                          >
                            <PackageCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                            <span>Επιβεβαίωση παραλαβής</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => startReceiving(item.id)}
                          className="btn btn-outline"
                        >
                          <PackageCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>Παρελήφθη</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* Μαζική παραγγελία */}
      {selectedToOrder.length > 0 && (
        <>
          <div className="h-44 min-[420px]:h-32 sm:h-20" aria-hidden />
          <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] animate-sheet">
            {/* Στο κινητό: πλήθος από πάνω, οι δύο ενέργειες από κάτω — η μία κάτω από την άλλη
                στα 360px (δεν χωράνε δίπλα-δίπλα), δίπλα-δίπλα από 420px. */}
            <div className="panel mx-auto flex max-w-5xl flex-col gap-2 p-2 shadow-lg shadow-black/40 sm:flex-row sm:items-center sm:pl-3">
              <p className="min-w-0 flex-1 px-1 text-[12.5px] text-fg-2 sm:px-0">
                <span className="num font-medium text-fg">{selectedToOrder.length}</span>{' '}
                {selectedToOrder.length === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}
              </p>
              <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:flex">
                <button
                  type="button"
                  onClick={() => removeItems(selectedToOrder)}
                  className="btn btn-ghost px-3 text-fg-2"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Αφαίρεση επιλεγμένων</span>
                </button>
                <button
                  type="button"
                  onClick={() => orderItems(selectedToOrder)}
                  className="btn btn-primary px-3"
                >
                  <Truck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    Παραγγέλθηκαν <span className="num">({selectedToOrder.length})</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
