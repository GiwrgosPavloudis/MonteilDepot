import React, { useState, useMemo } from 'react';
import { Copy, Download, Check, Truck } from 'lucide-react';
import { useStock } from '../context/StockContext';
import type { StockItem } from '../types';

export const OrderListView: React.FC = () => {
  const { items, showToast } = useStock();

  // Find all items needing order (quantity <= minQuantity)
  const lowStockItems = useMemo(() => {
    return items
      .filter((item) => item.quantity <= item.minQuantity)
      .sort((a, b) => {
        // Out of stock first
        if (a.quantity === 0 && b.quantity > 0) return -1;
        if (b.quantity === 0 && a.quantity > 0) return 1;
        return b.minQuantity - b.quantity - (a.minQuantity - a.quantity);
      });
  }, [items]);

  const [orderQuantities, setOrderQuantities] = useState<Record<string, number>>({});
  const [selectedSupplier, setSelectedSupplier] = useState<string>('all');
  const [copied, setCopied] = useState<boolean>(false);

  const getSuggestedQty = (item: StockItem) => {
    if (orderQuantities[item.id] !== undefined) {
      return orderQuantities[item.id];
    }
    return Math.max(1, 2 * item.minQuantity - item.quantity);
  };

  const handleQuantityChange = (itemId: string, val: number) => {
    setOrderQuantities((prev) => ({
      ...prev,
      [itemId]: Math.max(1, val),
    }));
  };

  const suppliers = useMemo(() => {
    const set = new Set<string>();
    lowStockItems.forEach((i) => {
      if (i.supplier) set.add(i.supplier);
    });
    return Array.from(set);
  }, [lowStockItems]);

  const displayedItems = useMemo(() => {
    if (selectedSupplier === 'all') return lowStockItems;
    return lowStockItems.filter((i) => i.supplier === selectedSupplier);
  }, [lowStockItems, selectedSupplier]);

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

    displayedItems.forEach((item, index) => {
      const qty = getSuggestedQty(item);
      const isOut = item.quantity === 0 ? ' [ΕΞΑΝΤΛΗΘΗΚΕ]' : '';
      text += `${index + 1}. ${item.name}: ${qty} ${item.unit} (τρέχον: ${item.quantity} ${item.unit})${isOut}\n`;
    });

    text += '------------------------------------\n';
    text += `Σύνολο ειδών: ${displayedItems.length}\n`;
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
    const headers = [
      'Είδος',
      'Κατηγορία',
      'Τρέχον Απόθεμα',
      'Όριο',
      'Προτεινόμενη Ποσότητα',
      'Μονάδα',
      'Προμηθευτής',
      'Τοποθεσία',
    ];

    const rows = displayedItems.map((item) => [
      `"${item.name.replace(/"/g, '""')}"`,
      `"${item.category}"`,
      item.quantity,
      item.minQuantity,
      getSuggestedQty(item),
      `"${item.unit}"`,
      `"${(item.supplier || '-').replace(/"/g, '""')}"`,
      `"${item.location.replace(/"/g, '""')}"`,
    ]);

    const csvContent =
      '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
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

  return (
    <div className="space-y-3 safe-bottom">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[14px] font-semibold text-fg">Λίστα παραγγελίας</h2>
          <p className="mt-0.5 text-[11.5px] text-fg-3">
            {displayedItems.length}{' '}
            {displayedItems.length === 1 ? 'είδος προς παραγγελία' : 'είδη προς παραγγελία'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleCopy}
            disabled={displayedItems.length === 0}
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
            disabled={displayedItems.length === 0}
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
            className="input h-8 w-auto max-w-[240px] pr-7 text-[12px]"
          >
            <option value="all">Όλοι οι προμηθευτές ({lowStockItems.length})</option>
            {suppliers.map((s) => (
              <option key={s} value={s}>
                {s} ({lowStockItems.filter((i) => i.supplier === s).length})
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Table */}
      <section className="panel overflow-hidden">
        <div className="hidden h-9 items-center gap-3 border-b border-line px-3 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3 sm:flex">
          <span className="flex-1">Είδος</span>
          <span className="w-16 text-right">Τρέχον</span>
          <span className="w-16 text-right">Όριο</span>
          <span className="w-28 text-right">Ποσότητα</span>
        </div>

        {displayedItems.length === 0 ? (
          <div className="px-4 py-14 text-center text-[12px] text-fg-3">
            Δεν υπάρχουν είδη σε έλλειψη.
          </div>
        ) : (
          <div className="divide-y divide-line">
            {displayedItems.map((item) => {
              const isOut = item.quantity === 0;
              const currentSuggested = getSuggestedQty(item);

              return (
                <div key={item.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          isOut ? 'bg-danger' : 'bg-warn'
                        }`}
                      />
                      <span className="truncate text-[13px] font-medium text-fg">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate pl-3.5 text-[11px] text-fg-3">
                      {item.category}
                      {item.supplier ? ` · ${item.supplier}` : ''}
                    </div>
                  </div>

                  <span className="num hidden w-16 text-right text-[12px] text-fg-2 sm:block">
                    {item.quantity}
                  </span>
                  <span className="num hidden w-16 text-right text-[12px] text-fg-3 sm:block">
                    {item.minQuantity}
                  </span>

                  <div className="flex w-28 shrink-0 items-center justify-end gap-1.5">
                    <input
                      type="number"
                      min="1"
                      value={currentSuggested}
                      onChange={(e) =>
                        handleQuantityChange(item.id, parseInt(e.target.value, 10) || 1)
                      }
                      className="input num h-8 w-12 px-1 text-center text-[12.5px] font-medium"
                    />
                    <span className="shrink-0 whitespace-nowrap text-[10.5px] text-fg-3">
                      {item.unit}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
