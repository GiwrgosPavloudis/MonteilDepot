/**
 * Εξαγωγή κειμένου από PDF μέσω pdf.js.
 *
 * Επιστρέφει τις γραμμές του εγγράφου ως κελιά (κείμενο + θέση x/y), ώστε ο
 * αντικατοστητής στηλών/κεφαλίδων να μπορεί να κάνει σωστή αντιστοίχιση.
 */

export interface PdfCell {
  text: string;
  x: number;
  width: number;
}

export interface PdfRowData {
  page: number;
  y: number;
  cells: PdfCell[];
}

const ROW_Y_TOLERANCE = 3;

interface PdfTextItem {
  text: string;
  x: number;
  width: number;
  y: number;
}

interface PdfContentItem {
  str: string;
  transform: ArrayLike<number>;
  width: number;
  height: number;
}

const loadPdfJs = async () => {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  return pdfjs;
};

const groupItemsIntoRows = (items: PdfTextItem[], page: number): PdfRowData[] => {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: PdfRowData[] = [];
  let current: PdfTextItem[] = [];
  let currentY = 0;

  const flush = () => {
    if (current.length === 0) return;
    const first = current[0];
    rows.push({
      page,
      y: first.y,
      cells: [...current].sort((a, b) => a.x - b.x).map((item) => ({ text: item.text, x: item.x, width: item.width })),
    });
    current = [];
  };

  for (const item of sorted) {
    if (current.length > 0 && Math.abs(item.y - currentY) > ROW_Y_TOLERANCE) {
      flush();
    }
    current.push(item);
    currentY = item.y;
  }
  flush();

  // Το μεγαλύτερο y στο PDF είναι το πάνω αριστερό κείμενο, οπότε η φυσική σειρά
  // ανάγνωσης των σελίδων είναι αύξηση του y.
  return rows.sort((a, b) => (a.page - b.page) || (b.y - a.y));
};

export const extractPdfRows = async (file: File): Promise<PdfRowData[]> => {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), useSystemFonts: true });
  const doc = await task.promise;

  const rows: PdfRowData[] = [];

  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    const items: PdfTextItem[] = (content.items as Array<PdfContentItem | { type: string }>)
      .filter((item): item is PdfContentItem => 'str' in item)
      .map((item) => ({
        text: item.str,
        x: item.transform[4] ?? 0,
        width: item.width ?? 0,
        y: item.transform[5] ?? 0,
      }))
      .filter((item) => item.text.trim() !== '');

    for (const row of groupItemsIntoRows(items, pageNumber)) {
      rows.push(row);
    }
  }

  return rows;
};
