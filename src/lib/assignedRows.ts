// Η φόρμα ανάθεσης προϊόντων: καθαρή λογική των γραμμών (χωρίς React).
import type { AssignedProduct, StockItem } from '../types/index.ts';
import { isValidPackageSize, MAX_BOTTLES_PER_PRODUCT } from './consumption.ts';
import { parseMeasureMode } from './measure.ts';

/** Γραμμή της φόρμας ανάθεσης. Το μέγεθος είναι κείμενο, ώστε να πληκτρολογείται ελεύθερα. */
export interface AssignedRow {
  key: number;
  productId: string;
  count: number;
  size: string;
}

export const newAssignedRow = (key: number): AssignedRow => ({ key, productId: '', count: 1, size: '' });

export const isAssignable = (item: StockItem) => item.kind === 'consumable' && parseMeasureMode(item.measureMode) !== 'equipment';
export const isPiece = (item: StockItem) => parseMeasureMode(item.measureMode) === 'piece';

/** Υγρό χωρίς δική του συσκευασία: το μέγεθος το ορίζει ο Διαχειριστής εδώ. */
export const needsSize = (item: StockItem | undefined) => Boolean(item) && !isPiece(item!) && !item!.packageSizeMl;

export const isRowComplete = (row: AssignedRow, items: readonly StockItem[]): boolean => {
  const item = items.find((i) => i.id === row.productId);
  if (!item || !isAssignable(item)) return false;
  if (!Number.isInteger(row.count) || row.count < 1 || row.count > MAX_BOTTLES_PER_PRODUCT) return false;
  return !needsSize(item) || isValidPackageSize(Number(row.size));
};

/** Οι γραμμές της φόρμας ως προϊόντα της εργασίας (μόνο ολοκληρωμένες). Το μέγεθος του είδους υπερισχύει. */
export const rowsToAssigned = (rows: readonly AssignedRow[], items: readonly StockItem[]): AssignedProduct[] =>
  rows.flatMap((row) => {
    const item = items.find((i) => i.id === row.productId);
    if (!item || !isRowComplete(row, items)) return [];
    const base = { productId: item.id, productName: item.name, count: row.count };
    if (isPiece(item)) return [base];
    return [{ ...base, sizeMl: item.packageSizeMl || Number(row.size) }];
  });

