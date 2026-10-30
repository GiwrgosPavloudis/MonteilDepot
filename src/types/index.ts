/**
 * Κατηγορίες και μονάδες είναι ελεύθερο κείμενο: προκύπτουν από τα ίδια τα είδη
 * (π.χ. από εισαγωγή αρχείου) και δεν υπάρχει κλειστή λίστα.
 */
export type ItemCategory = string;

export type ItemUnit = string;

export interface StockItem {
  id: string;
  name: string; // short name, e.g. "Χλωρίνη Ultra 4L"
  description?: string; // longer description
  category: ItemCategory;
  unit: ItemUnit;
  quantity: number;
  minQuantity: number;
  location: string;
  supplier?: string;
  updatedAt: string | number;
  updatedBy: string; // label of the access code used
}

export type MovementType = 'προσθήκη' | 'χρήση' | 'διόρθωση';

/** Πεδία που δίνει ο χρήστης· το id/updatedAt/updatedBy τα βάζει το context. */
export type NewStockItem = Omit<StockItem, 'id' | 'updatedAt' | 'updatedBy'>;

export interface StockMovement {
  id: string;
  itemId: string;
  itemName: string;
  type: MovementType;
  amount: number;
  quantityBefore: number;
  quantityAfter: number;
  note?: string;
  userId: string;
  userDisplayName: string;
  timestamp: number;
}

/**
 * Ένας κωδικός πρόσβασης. Δεν υπάρχουν ρόλοι: όποιος συνδεθεί με κωδικό
 * έχει πλήρη πρόσβαση στις λειτουργίες της εφαρμογής.
 */
export interface AccessCode {
  id: string;
  label: string; // ποιος χρησιμοποιεί τον κωδικό, π.χ. "Νίκος" ή "Αποθήκη"
  code: string; // 4 ψηφία
  createdAt: number;
}

/** Η ενεργή συνεδρία — μόνο ό,τι χρειάζεται το UI. */
export interface SessionUser {
  id: string;
  label: string;
}

export interface FilterState {
  search: string;
  category: string;
  status: 'all' | 'low' | 'out';
}
