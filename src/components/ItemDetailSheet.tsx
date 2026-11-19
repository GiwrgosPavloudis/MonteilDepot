import React, { useEffect, useState } from 'react';
import { X, Edit3, Trash2, MapPin, Truck, Clock, User, ArrowRight, Wrench, Undo2 } from 'lucide-react';

import type { StockItem } from '../types';
import { useStock } from '../context/StockContext';
import { useAuth } from '../context/AuthContext';
import {
  describeReport,
  describeStep,
  formatReportTime,
  hasOpenFault,
  isLowStock,
  isOrdered,
  isOutOfStock,
  isShortage,
  KIND_LABEL,
  REPORT_LABEL,
  STEP_TONE_CLASS,
} from '../lib/stockStatus';

interface ItemDetailSheetProps {
  isOpen: boolean;
  onClose: () => void;
  item: StockItem | null;
  onEdit: (item: StockItem) => void;
}

export const ItemDetailSheet: React.FC<ItemDetailSheetProps> = ({
  isOpen,
  onClose,
  item,
  onEdit,
}) => {
  const { deleteItem, getMovementsForItem, cancelReport } = useStock();
  const { isAdmin } = useAuth();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setConfirmCancel(false);
  }, [isOpen, item?.id]);

  if (!isOpen || !item) return null;

  const itemMovements = getMovementsForItem(item.id);

  const handleDelete = async () => {
    await deleteItem(item.id);
    setConfirmDelete(false);
    onClose();
  };

  const formatDate = (ts: string | number) => {
    try {
      const d = new Date(ts);
      return (
        d.toLocaleDateString('el-GR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        }) +
        ' ' +
        d.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      );
    } catch {
      return '';
    }
  };

  const isOut = isOutOfStock(item);
  const isLow = isLowStock(item);

  const details: Array<{ label: string; value: string; icon?: React.ElementType }> = [
    {
      label: 'Τρέχον απόθεμα',
      value: `${item.quantity} ${item.unit}`,
    },
    {
      label: 'Ελάχιστο όριο',
      value: `${item.minQuantity} ${item.unit}`,
    },
    { label: 'Τύπος', value: KIND_LABEL[item.kind] },
    { label: 'Τοποθεσία', value: item.location, icon: MapPin },
    { label: 'Προμηθευτής', value: item.supplier || '—', icon: Truck },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-line bg-surface animate-sheet sm:rounded-[14px]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-fg-3">
              {item.category}
            </span>
            <h2 className="mt-0.5 truncate text-[15px] font-semibold leading-5 text-fg">
              {item.name}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
            aria-label="Κλείσιμο"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 space-y-4 overflow-y-auto p-4">
          {item.description ? (
            <p className="text-[12.5px] leading-relaxed text-fg-2">{item.description}</p>
          ) : (
            <p className="text-[12px] italic text-fg-3">Δεν υπάρχει περιγραφή.</p>
          )}

          {/* Τρέχουσα αναφορά + «Ακύρωση αναφοράς» (μόνο Διαχειριστής — το ελέγχει και ο server). */}
          {isAdmin && isShortage(item) && (
            <div className="flex items-center justify-between gap-3 rounded-[10px] border border-line px-3 py-2">
              <div className="min-w-0">
                <div className={`text-[11.5px] font-medium ${isOut ? 'text-danger' : 'text-warn'}`}>
                  {isOut ? REPORT_LABEL.out : REPORT_LABEL.low}
                  {isOrdered(item) ? ' · Παραγγέλθηκε' : ''}
                </div>
                {describeReport(item) && (
                  <div className="mt-0.5 truncate text-[11px] text-fg-3">{describeReport(item)}</div>
                )}
              </div>
              {confirmCancel ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button onClick={() => setConfirmCancel(false)} className="btn btn-ghost h-11">
                    Άκυρο
                  </button>
                  <button
                    onClick={() => {
                      cancelReport(item.id);
                      setConfirmCancel(false);
                      onClose();
                    }}
                    className="btn btn-danger h-11"
                  >
                    Επιβεβαίωση
                  </button>
                </div>
              ) : (
                <button onClick={() => setConfirmCancel(true)} className="btn btn-outline h-11 shrink-0">
                  <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Ακύρωση αναφοράς</span>
                </button>
              )}
            </div>
          )}

          {/* Ανοιχτή βλάβη μηχανήματος — ολόκληρη η περιγραφή (στη λίστα κόβεται στις 2 γραμμές). */}
          {hasOpenFault(item) && (
            <div className="rounded-[10px] border border-line px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-danger">
                <Wrench className="h-3 w-3" strokeWidth={1.75} />
                Ανοιχτή βλάβη
              </div>
              <p className="mt-1 break-words text-[12.5px] leading-5 text-fg">{item.faultDescription || '—'}</p>
              <p className="mt-0.5 text-[11px] text-fg-3">
                {item.faultBy ? `Το δήλωσε: ${item.faultBy}` : 'Δηλώθηκε'}
                {item.faultAt ? `, ${formatReportTime(item.faultAt)}` : ''}
              </p>
            </div>
          )}

          {/* Details */}
          <div className="overflow-hidden rounded-[10px] border border-line">
            {details.map(({ label, value, icon: Icon }, index) => (
              <div
                key={label}
                className={`flex items-center justify-between gap-4 px-3 py-2 ${
                  index !== details.length - 1 ? 'border-b border-line' : ''
                }`}
              >
                <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-fg-3">
                  {Icon && <Icon className="h-3 w-3" strokeWidth={1.75} />}
                  {label}
                </span>
                <span
                  className={`num truncate text-[12px] font-medium ${
                    label === 'Τρέχον απόθεμα'
                      ? isOut
                        ? 'text-danger'
                        : isLow
                          ? 'text-warn'
                          : 'text-fg'
                      : 'text-fg-2'
                  }`}
                >
                  {value}
                </span>
              </div>
            ))}
          </div>

          {/* Last update */}
          <div className="flex items-center justify-between gap-3 text-[11px] text-fg-3">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3 w-3" strokeWidth={1.75} />
              {formatDate(item.updatedAt)}
            </span>
            <span className="flex items-center gap-1.5">
              <User className="h-3 w-3" strokeWidth={1.75} />
              {item.updatedBy || 'Προσωπικό'}
            </span>
          </div>

          {/* History — μόνο Διαχειριστής (τα rules δεν δίνουν το Ιστορικό σε Εργάτη) */}
          {isAdmin && (
          <div>
            <h4 className="mb-1.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-fg-3">
              Ιστορικό κινήσεων
            </h4>

            {itemMovements.length === 0 ? (
              <p className="py-3 text-[12px] text-fg-3">Καμία κίνηση ακόμη.</p>
            ) : (
              <div className="max-h-52 overflow-y-auto rounded-[10px] border border-line">
                {itemMovements.slice(0, 10).map((m) => {
                  const isAdd = m.type === 'προσθήκη';
                  const isUse = m.type === 'χρήση';
                  // Βήματα της πορείας έλλειψης: αναφορά → παραγγελία → παραλαβή.
                  const step = describeStep(m);
                  if (step) {
                    return (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 last:border-0"
                      >
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-1.5">
                            <span
                              className={`shrink-0 text-[12px] font-semibold ${
                                m.undone ? 'text-fg-3 line-through' : STEP_TONE_CLASS[step.tone]
                              }`}
                            >
                              {step.label}
                            </span>
                            <span className="truncate text-[11px] text-fg-3">
                              {m.userDisplayName}
                              {m.note ? ` · ${m.note}` : ''}
                              {m.undone ? ' · αναιρέθηκε' : ''}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10.5px] text-fg-3">{formatDate(m.timestamp)}</div>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 last:border-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1.5">
                          <span
                            className={`num text-[12.5px] font-semibold ${
                              isAdd ? 'text-ok' : isUse ? 'text-warn' : 'text-accent-2'
                            }`}
                          >
                            {isAdd
                              ? `+${m.amount}`
                              : isUse
                                ? `−${m.amount}`
                                : `=${m.quantityAfter}`}
                          </span>
                          <span className="text-[11px] text-fg-3">
                            {m.type} · {m.userDisplayName}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-fg-3">
                          {formatDate(m.timestamp)}
                        </div>
                      </div>
                      <span className="num flex shrink-0 items-center gap-1 text-[11px] text-fg-3">
                        {m.quantityBefore}
                        <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
                        {m.quantityAfter}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </div>

        {/* Footer — επεξεργασία/διαγραφή μόνο για Διαχειριστή */}
        {isAdmin && (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-4 py-3">
            <button
              onClick={() => {
                onClose();
                onEdit(item);
              }}
              className="btn btn-outline"
            >
              <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Επεξεργασία</span>
            </button>

            {confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setConfirmDelete(false)}
                  className="btn btn-ghost"
                >
                  Άκυρο
                </button>
                <button onClick={handleDelete} className="btn btn-danger">
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Επιβεβαίωση</span>
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmDelete(true)} className="btn btn-danger">
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Διαγραφή</span>
              </button>
            )}
        </div>
        )}
      </div>
    </div>
  );
};
