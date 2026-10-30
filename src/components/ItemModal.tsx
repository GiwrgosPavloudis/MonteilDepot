import React, { useMemo, useRef, useState, useEffect } from 'react';
import { X } from 'lucide-react';
import type { StockItem, ItemCategory, ItemUnit } from '../types';
import { useStock } from '../context/StockContext';
import { DEFAULT_CATEGORIES, DEFAULT_UNITS } from '../lib/categories';

interface ItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  itemToEdit: StockItem | null;
}

export const ItemModal: React.FC<ItemModalProps> = ({ isOpen, onClose, itemToEdit }) => {
  const { addItem, updateItem, categories } = useStock();

  const categoryOptions = useMemo(
    () => Array.from(new Set([...categories, ...DEFAULT_CATEGORIES])),
    [categories]
  );
  const unitOptions = useMemo(() => DEFAULT_UNITS, []);

  // Η προεπιλεγμένη κατηγορία διαβάζεται κατά το άνοιγμα του modal· δεν θέλουμε
  // να μηδενίζεται η φόρμα αν αλλάξουν οι κατηγορίες όσο είναι ανοιχτή.
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ItemCategory>('Υγρά');
  const [unit, setUnit] = useState<ItemUnit>('τεμ.');
  const [quantity, setQuantity] = useState<number>(10);
  const [minQuantity, setMinQuantity] = useState<number>(5);
  const [location, setLocation] = useState('Κεντρική αποθήκη');
  const [supplier, setSupplier] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (itemToEdit) {
      setName(itemToEdit.name);
      setDescription(itemToEdit.description || '');
      setCategory(itemToEdit.category);
      setUnit(itemToEdit.unit);
      setQuantity(itemToEdit.quantity);
      setMinQuantity(itemToEdit.minQuantity);
      setLocation(itemToEdit.location);
      setSupplier(itemToEdit.supplier || '');
    } else {
      setName('');
      setDescription('');
      setCategory(categoriesRef.current[0] || 'Άλλο');
      setUnit('τεμ.');
      setQuantity(10);
      setMinQuantity(5);
      setLocation('Κεντρική αποθήκη');
      setSupplier('');
    }
    setError('');
  }, [itemToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Εισάγετε όνομα είδους.');
      return;
    }

    const payload = {
      name: name.trim(),
      description: description.trim() || undefined,
      category: category.trim() || 'Άλλο',
      unit: unit.trim() || 'τεμ.',
      quantity: Math.max(0, quantity),
      minQuantity: Math.max(0, minQuantity),
      location: location.trim() || 'Κεντρική αποθήκη',
      supplier: supplier.trim() || undefined,
    };

    if (itemToEdit) {
      await updateItem(itemToEdit.id, payload);
    } else {
      await addItem(payload);
    }

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-line bg-surface animate-sheet sm:rounded-lg">
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
          <h2 className="text-[13px] font-medium text-fg">
            {itemToEdit ? 'Επεξεργασία είδους' : 'Νέο είδος'}
          </h2>
          <button
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-md text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
            aria-label="Κλείσιμο"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {error && (
              <p className="rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] font-medium text-danger">
                {error}
              </p>
            )}

            <div>
              <label className="label">Σύντομο όνομα *</label>
              <input
                type="text"
                required
                placeholder="π.χ. Χλωρίνη Ultra 4L"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input"
              />
            </div>

            <div>
              <label className="label">Περιγραφή</label>
              <textarea
                rows={2}
                placeholder="Λεπτομέρειες, χρήση, συσκευασία"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="input h-auto resize-none py-2 leading-5"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Κατηγορία</label>
                <input
                  type="text"
                  list="item-category-options"
                  placeholder="π.χ. Υγρά"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="input"
                />
                <datalist id="item-category-options">
                  {categoryOptions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="label">Μονάδα</label>
                <input
                  type="text"
                  list="item-unit-options"
                  placeholder="π.χ. τεμ."
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="input"
                />
                <datalist id="item-unit-options">
                  {unitOptions.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Ποσότητα</label>
                <input
                  type="number"
                  min="0"
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="input num"
                />
              </div>

              <div>
                <label className="label">Ελάχιστο όριο</label>
                <input
                  type="number"
                  min="0"
                  value={minQuantity}
                  onChange={(e) => setMinQuantity(Number(e.target.value))}
                  className="input num"
                />
              </div>
            </div>

            <div>
              <label className="label">Τοποθεσία</label>
              <input
                type="text"
                placeholder="π.χ. Κεντρική αποθήκη, Φορτηγάκι 1"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="input"
              />
            </div>

            <div>
              <label className="label">Προμηθευτής</label>
              <input
                type="text"
                placeholder="π.χ. CleanPro Ελλάς"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                className="input"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-surface px-4 py-3">
            <button type="button" onClick={onClose} className="btn btn-ghost">
              Ακύρωση
            </button>
            <button type="submit" className="btn btn-primary">
              {itemToEdit ? 'Αποθήκευση' : 'Προσθήκη'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
