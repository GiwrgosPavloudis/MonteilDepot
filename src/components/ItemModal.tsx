import React, { useMemo, useRef, useState, useEffect } from 'react';
import { X } from 'lucide-react';
import type { StockItem, ItemCategory, ItemKind, ItemUnit, MeasureMode } from '../types';
import { useAuth } from '../context/AuthContext';
import { useStock } from '../context/StockContext';
import { DEFAULT_CATEGORIES, DEFAULT_UNITS } from '../lib/categories';
import { parsePrice } from '../lib/importFile';
import { inferMeasureMode, MEASURE_LABEL, parseMeasureMode } from '../lib/measure';
import { inferKind, KIND_LABEL } from '../lib/stockStatus';

interface ItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  itemToEdit: StockItem | null;
}

export const ItemModal: React.FC<ItemModalProps> = ({ isOpen, onClose, itemToEdit }) => {
  const { addItem, updateItem, categories, showLocations, itemPrices, setItemPrice } = useStock();
  const { isAdmin } = useAuth();
  // Ό,τι έγραψε ο χρήστης· μέχρι τότε φαίνεται η τρέχουσα τιμή, ακόμη κι αν φτάσει αφού ανοίξει η φόρμα.
  const [priceEdit, setPriceEdit] = useState<string | null>(null);
  const savedPrice = itemToEdit ? itemPrices[itemToEdit.id] : undefined;
  const priceText = priceEdit ?? (savedPrice === undefined ? '' : String(savedPrice).replace('.', ','));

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
  const [kind, setKind] = useState<ItemKind>('consumable');
  const [kindTouched, setKindTouched] = useState(false);
  // Χρήση σε εργασίες (check-in): μέγεθος συσκευασίας, που αποθηκεύεται πάντα σε ml.
  const [usageActive, setUsageActive] = useState(false);
  const [packageValue, setPackageValue] = useState('');
  const [packageUnit, setPackageUnit] = useState<'ml' | 'L'>('ml');
  // Ό,τι διάλεξε ο χρήστης. Σε νέο είδος, μέχρι να διαλέξει, προκύπτει από το όνομα και την κατηγορία.
  const [measureEdit, setMeasureEdit] = useState<MeasureMode | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setKindTouched(Boolean(itemToEdit));
    setMeasureEdit(itemToEdit ? parseMeasureMode(itemToEdit.measureMode) : null);
    const size = itemToEdit?.packageSizeMl;
    const inLiters = Boolean(size && size >= 1000);
    setUsageActive(itemToEdit?.usageActive === true);
    setPriceEdit(null);
    setPackageValue(size ? String(inLiters ? size / 1000 : size) : '');
    setPackageUnit(inLiters ? 'L' : 'ml');
    if (itemToEdit) {
      setName(itemToEdit.name);
      setDescription(itemToEdit.description || '');
      setCategory(itemToEdit.category);
      setKind(itemToEdit.kind);
      setUnit(itemToEdit.unit);
      setQuantity(itemToEdit.quantity);
      setMinQuantity(itemToEdit.minQuantity);
      setLocation(itemToEdit.location);
      setSupplier(itemToEdit.supplier || '');
    } else {
      setName('');
      setDescription('');
      const initialCategory = categoriesRef.current[0] || 'Άλλο';
      setCategory(initialCategory);
      setKind(inferKind(initialCategory));
      setUnit('τεμ.');
      setQuantity(10);
      setMinQuantity(5);
      setLocation('Κεντρική αποθήκη');
      setSupplier('');
    }
    setError('');
  }, [itemToEdit, isOpen]);

  if (!isOpen) return null;

  const parsedPackageSize = Math.round(Number(packageValue.replace(',', '.')) * (packageUnit === 'L' ? 1000 : 1));
  const measureMode = measureEdit ?? inferMeasureMode({ name, category, packageSizeMl: parsedPackageSize > 0 ? parsedPackageSize : undefined });
  const isLiquid = measureMode === 'liquid';

  // Η κατηγορία «Μηχανήματα» κάνει πάντα το είδος μηχάνημα· άλλες κατηγορίες αλλάζουν τον
  // τύπο μόνο αν ο χρήστης δεν τον έχει διαλέξει ρητά.
  const handleCategoryChange = (value: string) => {
    setCategory(value);
    const inferred = inferKind(value);
    if (inferred === 'machine' || !kindTouched) setKind(inferred);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Εισάγετε όνομα είδους.');
      return;
    }

    const usable = kind === 'consumable' && usageActive && measureMode !== 'equipment';
    const packageSizeMl = parsedPackageSize;
    if (usable && isLiquid && !(packageSizeMl > 0)) {
      setError('Εισάγετε το μέγεθος συσκευασίας για τη χρήση σε εργασίες.');
      return;
    }

    const price = parsePrice(priceText);
    if (price.invalid) {
      setError('Η τιμή δεν είναι έγκυρη. Γράψτε π.χ. 2,40.');
      return;
    }

    const payload = {
      name: name.trim(),
      description: description.trim() || undefined,
      category: category.trim() || 'Άλλο',
      kind,
      unit: unit.trim() || 'τεμ.',
      quantity: Math.max(0, quantity),
      minQuantity: Math.max(0, minQuantity),
      location: location.trim() || 'Κεντρική αποθήκη',
      supplier: supplier.trim() || undefined,
      usageActive: usable,
      measureMode,
      // Η συσκευασία μένει και όταν απενεργοποιηθεί το προϊόν, για να ξαναενεργοποιείται εύκολα.
      packageSizeMl: packageSizeMl > 0 ? packageSizeMl : undefined,
    };

    const savedId = itemToEdit ? itemToEdit.id : await addItem(payload);
    if (itemToEdit) await updateItem(itemToEdit.id, payload);
    if (savedId && isAdmin) await setItemPrice(savedId, price.value);

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-line bg-surface animate-sheet sm:rounded-[14px]">
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
          <h2 className="text-[13px] font-medium text-fg">
            {itemToEdit ? 'Επεξεργασία είδους' : 'Νέο είδος'}
          </h2>
          <button
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg"
            aria-label="Κλείσιμο"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {error && (
              <p className="rounded-[10px] border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11.5px] font-medium text-danger">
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
                  onChange={(e) => handleCategoryChange(e.target.value)}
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

            <div>
              <label className="label" htmlFor="item-kind">Τύπος</label>
              <select
                id="item-kind"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as ItemKind);
                  setKindTouched(true);
                }}
                className="input"
              >
                <option value="consumable">{KIND_LABEL.consumable}</option>
                <option value="machine">{KIND_LABEL.machine}</option>
              </select>
              <p className="mt-1 text-[11.5px] text-fg-3">
                {kind === 'machine'
                  ? 'Αναφορά βλάβης αντί για «Λίγο έμεινε» / «Τελείωσε». Δεν μπαίνει στην παραγγελία.'
                  : 'Αναφορές «Λίγο έμεινε» / «Τελείωσε» και παραγγελία.'}
              </p>
            </div>

            {kind === 'consumable' && (
              <div>
                <label className="label" htmlFor="item-measure">Τρόπος μέτρησης</label>
                <select
                  id="item-measure"
                  value={measureMode}
                  onChange={(e) => setMeasureEdit(e.target.value as MeasureMode)}
                  className="input"
                >
                  {(Object.keys(MEASURE_LABEL) as MeasureMode[]).map((mode) => (
                    <option key={mode} value={mode}>{MEASURE_LABEL[mode]}</option>
                  ))}
                </select>
                <p className="mt-1 text-[11.5px] text-fg-3">
                  {measureMode === 'liquid' && 'Μέγεθος σε ml και «Πόσο έμεινε» στην εργασία.'}
                  {measureMode === 'piece' && 'Στην εργασία μόνο «Τελείωσε;». Αν ναι, χρεώνεται ολόκληρη η τιμή.'}
                  {measureMode === 'equipment' && 'Δεν εμφανίζεται στην καταχώρηση εργασιών.'}
                </p>
              </div>
            )}

            {kind === 'consumable' && measureMode !== 'equipment' && (
              <div className="space-y-2 rounded-[14px] border border-line p-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px] text-fg">
                  <input
                    type="checkbox"
                    checked={usageActive}
                    onChange={(e) => setUsageActive(e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-gold"
                  />
                  <span>Χρήση σε εργασίες (check-in)</span>
                </label>
                {usageActive && isLiquid && (
                  <div>
                    <label className="label" htmlFor="item-package-size">
                      Μέγεθος συσκευασίας *
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="item-package-size"
                        type="text"
                        inputMode="decimal"
                        placeholder="π.χ. 750"
                        value={packageValue}
                        onChange={(e) => setPackageValue(e.target.value)}
                        className="input num min-w-0 flex-1"
                      />
                      <select
                        value={packageUnit}
                        onChange={(e) => setPackageUnit(e.target.value as 'ml' | 'L')}
                        aria-label="Μονάδα συσκευασίας"
                        className="input w-20 shrink-0"
                      >
                        <option value="ml">ml</option>
                        <option value="L">L</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isAdmin && (
              <div>
                <label className="label" htmlFor="item-price">Τιμή (€)</label>
                <input
                  id="item-price"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="π.χ. 2,40"
                  value={priceText}
                  onChange={(e) => setPriceEdit(e.target.value)}
                  className="input num"
                />
                <p className="mt-1 text-[11.5px] text-fg-3">Χωρίς ΦΠΑ, ανά συσκευασία. Τη βλέπει μόνο ο Διαχειριστής.</p>
              </div>
            )}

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

            {/* Με μία μόνο τοποθεσία το πεδίο κρύβεται: τα νέα είδη παίρνουν την προεπιλογή και
                τα υπάρχοντα κρατούν τη δική τους (δεν αλλάζει τίποτα στη βάση). */}
            {showLocations && (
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
            )}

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
