import React, { useState, useEffect } from 'react';
import { X, Delete, Check } from 'lucide-react';
import type { StockItem } from '../types';

interface NumpadModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: StockItem | null;
  onSave: (itemId: string, newQty: number) => void;
}

export const NumpadModal: React.FC<NumpadModalProps> = ({
  isOpen,
  onClose,
  item,
  onSave,
}) => {
  const [val, setVal] = useState<string>('');

  useEffect(() => {
    if (item) {
      setVal(item.quantity.toString());
    }
  }, [item, isOpen]);

  if (!isOpen || !item) return null;

  const handleDigit = (digit: string) => {
    if (val === '0') {
      setVal(digit);
    } else {
      if (val.length < 5) setVal((prev) => prev + digit);
    }
  };

  const handleBackspace = () => {
    setVal((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
  };

  const handleClear = () => {
    setVal('0');
  };

  const handleConfirm = () => {
    const num = parseInt(val, 10);
    if (!isNaN(num) && num >= 0) {
      onSave(item.id, num);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4">
      <div className="w-full max-w-sm rounded-t-xl border border-line bg-surface p-4 safe-bottom animate-sheet sm:rounded-[14px]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-medium text-fg">{item.name}</h3>
            <p className="mt-0.5 text-[11px] text-fg-3">Ορισμός ακριβούς ποσότητας</p>
          </div>
          <button
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
            aria-label="Κλείσιμο"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Display */}
        <div className="mb-3 rounded-[10px] border border-line bg-canvas py-4 text-center">
          <div className="flex items-baseline justify-center gap-1.5">
            <span className="num text-[32px] font-semibold leading-none tracking-tight text-fg">
              {val}
            </span>
            <span className="text-[11px] font-medium text-fg-3">{item.unit}</span>
          </div>
        </div>

        {/* Keys */}
        <div className="grid grid-cols-3 gap-1.5">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className="h-12 rounded-[10px] bg-surface-2 text-[16px] font-medium text-fg transition-colors hover:bg-surface-3 active:bg-surface-3"
            >
              {digit}
            </button>
          ))}

          <button
            type="button"
            onClick={handleClear}
            className="h-12 rounded-[10px] text-[12px] font-medium text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg active:bg-surface-2"
          >
            C
          </button>

          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="h-12 rounded-[10px] bg-surface-2 text-[16px] font-medium text-fg transition-colors hover:bg-surface-3 active:bg-surface-3"
          >
            0
          </button>

          <button
            type="button"
            onClick={handleBackspace}
            className="grid h-12 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg active:bg-surface-2"
            aria-label="Διαγραφή"
          >
            <Delete className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleConfirm}
          className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-primary-line bg-primary text-[13.5px] font-semibold text-fg transition-colors hover:bg-white active:bg-fg/90"
        >
          <Check className="h-4 w-4" strokeWidth={2.25} />
          <span>Αποθήκευση</span>
        </button>
      </div>
    </div>
  );
};
