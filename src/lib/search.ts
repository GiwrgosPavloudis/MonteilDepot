import type { StockItem } from '../types';

/** Ειδική τιμή του `filters.category` για το φίλτρο «Συχνά» (αστέρι του χρήστη). */
export const FAVORITES_CATEGORY = '__favorites__';

/** «Απολυμαντικό», «ΑΠΟΛΥΜΑΝΤΙΚΟ» και «απολυμαντικο» γίνονται το ίδιο. */
export const normalizeSearch = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('el')
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();

/** Αναζήτηση μόνο στο όνομα του είδους (όχι στην τοποθεσία), χωρίς τόνους και πεζά/κεφαλαία. */
export const matchesSearch = (item: Pick<StockItem, 'name'>, query: string): boolean => {
  const q = normalizeSearch(query);
  if (!q) return true;
  return normalizeSearch(item.name).includes(q);
};

/** Φίλτρο κατηγορίας: «Όλα», «Συχνά» (τα αστέρια του χρήστη) ή μία κατηγορία. */
export const matchesCategory = (
  item: Pick<StockItem, 'id' | 'category'>,
  category: string,
  favorites: ReadonlySet<string>
): boolean => {
  if (category === 'all') return true;
  if (category === FAVORITES_CATEGORY) return favorites.has(item.id);
  return item.category === category;
};
