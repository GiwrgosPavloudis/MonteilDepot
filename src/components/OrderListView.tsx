import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, PackageCheck, Trash2, Truck } from 'lucide-react';
import clsx from 'clsx';
import { useStock } from '../context/StockContext';
import type { StockItem } from '../types';
import { describeOrder, isOrdered, isOutOfStock, orderListItems, REPORT_LABEL } from '../lib/stockStatus';

/** Η λίστα περιέχει μόνο `low`/`out`, οπότε πάντα υπάρχει ετικέτα. */
const statusLabel = (item: StockItem) => (isOutOfStock(item) ? REPORT_LABEL.out : REPORT_LABEL.low);

const SelectBox: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    className={clsx(
      'grid h-5 w-5 shrink-0 place-items-center rounded border transition-colors',
      checked ? 'border-fg bg-fg text-canvas' : 'border-line-2 bg-surface-2'
    )}
  >
    {checked && <Check className="h-3.5 w-3.5" strokeWidth={2.75} />}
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
    <div className="mt-0.5 truncate text-[11px] text-fg-3">
      <span className={clsx('font-medium', isOutOfStock(item) ? 'text-danger' : 'text-warn')}>
        {statusLabel(item)}
      </span>
      {' · '}
      {item.category}
      {item.supplier ? ` · ${item.supplier}` : ''}
    </div>
  );

  return (
    <div className="space-y-3 safe-bottom">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[14px] font-semibold text-fg">Λίστα παραγγελίας</h2>
          <p className="mt-0.5 text-[11.5px] text-fg-3">
            <span className="num">{toOrder.length}</span> προς παραγγελία ·{' '}
            <span className="num">{awaiting.length}</span> αναμένουν παραλαβή
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleCopy}
            disabled={toOrder.length === 0}
            className="btn btn-outline flex-1 sm:flex-none"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-ok" strokeWidth={2} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>{copied ? 'Αντιγράφηκε' : 'Αντιγραφή'}</span>
          </button>

          <button
            onClick={handleExportCSV}
            disabled={toOrder.length === 0}
            className="btn btn-primary flex-1 sm:flex-none"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Supplier filter */}
      {suppliers.length > 0 && (
        <div className="flex items-center gap-2">
          <Truck className="h-3.5 w-3.5 shrink-0 text-fg-3" strokeWidth={1.75} />
          <select
            value={selectedSupplier}
            onChange={(e) => setSelectedSupplier(e.target.value)}
            className="input h-9 w-auto max-w-[240px] pr-7 text-[12px]"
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
        <section className="panel px-4 py-14 text-center text-[12px] text-fg-3">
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
                className="flex h-11 w-full items-center gap-2.5 border-b border-line px-3 text-left"
              >
                <SelectBox checked={allSelected} />
                <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                  Προς παραγγελία
                </span>
                <span className="num text-[11px] text-fg-3">{toOrder.length}</span>
              </button>

              <div className="divide-y divide-line">
                {toOrder.map((item) => (
                  <div key={item.id} className="space-y-2 px-3 py-2.5">
                    <div className="flex items-start gap-1">
                      <button
                        type="button"
                        onClick={() => toggleSelected(item.id)}
                        aria-pressed={selected.has(item.id)}
                        aria-label={`Επιλογή «${item.name}»`}
                        className="-my-1.5 -ml-3 grid h-11 w-11 shrink-0 place-items-center"
                      >
                        <SelectBox checked={selected.has(item.id)} />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-fg">{item.name}</div>
                        {itemMeta(item)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 sm:pl-8">
                      <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-fg-3">
                        {/* Στα 360px η λέξη δεν χωράει δίπλα στο κουμπί· μένει για αναγνώστες οθόνης. */}
                        <span className="sr-only sm:not-sr-only">Ποσότητα</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          value={getSuggestedQty(item)}
                          onChange={(e) =>
                            handleQuantityChange(item.id, parseInt(e.target.value, 10) || 1)
                          }
                          className="input num h-11 w-14 px-1 text-center text-[13px] font-medium sm:w-16"
                        />
                        {/* Μεγάλες μονάδες κόβονται, ώστε τα δύο κουμπιά να χωράνε στα 360px. */}
                        <span className="max-w-[3.25rem] truncate" title={item.unit}>
                          {item.unit}
                        </span>
                      </label>
                      {/* Πιο διακριτικό από το «Παραγγέλθηκε»: ghost, χωρίς περίγραμμα. */}
                      <button
                        type="button"
                        onClick={() => removeItems([item])}
                        aria-label={`Αφαίρεση «${item.name}» από την παραγγελία`}
                        title="Αφαίρεση από την παραγγελία (το είδος μένει στο Απόθεμα)"
                        className="btn btn-ghost ml-auto h-11 shrink-0 px-1.5 text-fg-3 sm:px-2"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Αφαίρεση</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => orderItems([item])}
                        className="btn btn-outline h-11 shrink-0 px-2 sm:px-2.5"
                      >
                        <Truck className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Παραγγέλθηκε</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 2. Αναμένεται παραλαβή */}
          {awaiting.length > 0 && (
            <section className="panel overflow-hidden">
              <div className="flex h-11 items-center gap-2 border-b border-line px-3">
                <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
                  Αναμένεται παραλαβή
                </span>
                <span className="num text-[11px] text-fg-3">{awaiting.length}</span>
              </div>
              {/* Τα είδη που αναμένουν παραλαβή δεν αφαιρούνται από εδώ (μόνο «Παρελήφθη»). */}

              <div className="divide-y divide-line">
                {awaiting.map((item) => (
                  <div key={item.id} className="space-y-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-fg">{item.name}</div>
                      {itemMeta(item)}
                      <div className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-accent-2">
                        <Truck className="h-3 w-3 shrink-0" strokeWidth={2} />
                        <span className="truncate">{describeOrder(item)}</span>
                      </div>
                    </div>

                    {receivingId === item.id ? (
                      <div className="space-y-2 rounded-md border border-line bg-canvas p-3">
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
                          className="input num h-11"
                          autoFocus
                        />
                        <p className="text-[11px] leading-5 text-fg-3">
                          Αν το συμπληρώσετε, γίνεται το τρέχον απόθεμα του είδους. Η κατάσταση
                          επιστρέφει σε «καμία».
                        </p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setReceivingId(null)}
                            className="btn btn-ghost h-11"
                          >
                            Άκυρο
                          </button>
                          <button
                            type="button"
                            onClick={() => confirmReceived(item)}
                            className="btn btn-outline h-11"
                          >
                            <PackageCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span>Επιβεβαίωση παραλαβής</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => startReceiving(item.id)}
                          className="btn btn-outline h-11"
                        >
                          <PackageCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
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
              <p className="min-w-0 flex-1 px-1 text-[12px] text-fg-2 sm:px-0">
                <span className="num font-medium text-fg">{selectedToOrder.length}</span>{' '}
                {selectedToOrder.length === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}
              </p>
              <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:flex">
                <button
                  type="button"
                  onClick={() => removeItems(selectedToOrder)}
                  className="btn btn-ghost h-11 px-2 text-fg-2"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Αφαίρεση επιλεγμένων</span>
                </button>
                <button
                  type="button"
                  onClick={() => orderItems(selectedToOrder)}
                  className="btn btn-outline h-11 bg-surface-3 px-2 text-fg"
                >
                  <Truck className="h-3.5 w-3.5" strokeWidth={1.75} />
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
