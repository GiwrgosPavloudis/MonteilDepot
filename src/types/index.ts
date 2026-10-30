export type ItemCategory = 
  | 'Υγρά'
  | 'Γάντια'
  | 'Σκούπες & σφουγγαρίστρες'
  | 'Αναλώσιμα'
  | 'Εξοπλισμός'
  | 'Άλλο';

export type ItemUnit = 'τεμ.' | 'λίτρα' | 'πακέτο' | 'κιβώτιο';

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
  updatedBy: string; // user displayName or email
}

export type MovementType = 'προσθήκη' | 'χρήση' | 'διόρθωση';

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

export type UserRole = 'admin' | 'staff';

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  pin: string;
  active: boolean;
}

export interface FilterState {
  search: string;
  category: string;
  status: 'all' | 'low' | 'out';
}
