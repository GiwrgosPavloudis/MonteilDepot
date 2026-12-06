import { summarizeBottles, type CostSummary } from './consumption';
import type { Job, JobConsumable } from '../types';

/** Ημερομηνία ώρας συσκευής → `ΕΕΕΕ-ΜΜ-ΗΗ`. */
export const isoDay = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const jobExcelFileName = (ms: number): string => `checkout_${isoDay(ms)}.xlsx`;

/**
 * Λήψη της σύνοψης check-out ως .xlsx, χωρίς server. Το ExcelJS φορτώνεται μόνο εδώ (dynamic import),
 * ώστε να μη μεγαλώνει το αρχικό bundle. Χωρίς `costs` (Εργάτης) το αρχείο δεν έχει καμία τιμή· το
 * `costs` το περνά μόνο ο Διαχειριστής (τιμές χωρίς ΦΠΑ, όπως στη σύνοψη).
 */
export const downloadJobExcel = async (job: Job, bottles: JobConsumable[], costs?: CostSummary, now = Date.now()): Promise<void> => {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Check-out');

  const columns: Array<{ header: string; key: string; width: number; numFmt?: string }> = [
    { header: 'Έργο', key: 'project', width: 28 },
    { header: 'Ημερομηνία', key: 'date', width: 14, numFmt: 'dd/mm/yyyy' },
    { header: 'Εργάτης', key: 'worker', width: 22 },
    { header: 'Προϊόν', key: 'product', width: 32 },
    { header: 'Ποσότητα που καταναλώθηκε', key: 'amount', width: 26, numFmt: '#,##0.##' },
    { header: 'Μονάδα', key: 'unit', width: 10 },
  ];
  if (costs) columns.push({ header: 'Κόστος χωρίς ΦΠΑ (€)', key: 'cost', width: 22, numFmt: '#,##0.00 "€"' });
  sheet.columns = columns.map(({ header, key, width }) => ({ header, key, width }));

  // Ημερομηνία χωρίς ώρα: το ExcelJS γράφει UTC, άρα στήνουμε το UTC μεσάνυχτα της τοπικής ημέρας.
  const local = new Date(now);
  const day = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));

  summarizeBottles(bottles).forEach((total) => {
    const piece = total.measure === 'piece';
    sheet.addRow({
      project: job.locationName,
      date: day,
      worker: job.workerName,
      product: total.productName,
      amount: total.consumed,
      unit: piece ? 'τεμ.' : 'ml',
      ...(costs ? { cost: costs.products.find((p) => p.productId === total.productId && (p.measure === 'piece') === piece)?.cost ?? null } : {}),
    });
  });

  if (costs) {
    const totalRow = sheet.addRow({ project: 'Γενικό σύνολο', cost: costs.costTotal });
    totalRow.font = { bold: true };
  }

  columns.forEach((column, index) => {
    if (column.numFmt) sheet.getColumn(index + 1).numFmt = column.numFmt;
  });
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = jobExcelFileName(now);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
