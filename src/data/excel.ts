/** Reads an Excel file (or a web page saved as .xls, as many Indian banks do) into plain text tables. Runs inside a worker, see files.ts. */
import * as X from 'xlsx';
const ROWS = 20000, COLS = 60;
const p2 = (n: number) => String(n).padStart(2, '0');
export function readGrids(buf: ArrayBuffer): string[][][] {
  let wb: X.WorkBook;
  // raw keeps text as it is written. Without it 05/12/2026 in a web page style file would be read as the 12th of May.
  try { wb = X.read(new Uint8Array(buf), { type: 'array', cellDates: false, cellNF: true, raw: true, sheetRows: ROWS }); }
  catch (e) { throw new Error(/password|encrypt/i.test(String(e)) ? 'This Excel file is locked with a password. Open it once, save it without the password, or use the PDF or CSV.' : 'This Excel file could not be opened.'); }
  const date1904 = !!wb.Workbook?.WBProps?.date1904;
  return wb.SheetNames.map((n) => {
    const ws = wb.Sheets[n]; if (!ws?.['!ref']) return []; const r = X.utils.decode_range(ws['!ref']); const out: string[][] = [];
    for (let y = r.s.r; y <= Math.min(r.e.r, r.s.r + ROWS); y++) { const row: string[] = []; for (let x = r.s.c; x <= Math.min(r.e.c, r.s.c + COLS); x++) row.push(text(ws[X.utils.encode_cell({ r: y, c: x })], date1904)); out.push(row); }
    return out;
  });
}
/** Numbers keep their paise even when the sheet shows them rounded, and real date cells never depend on the American date format. */
function text(c: X.CellObject | undefined, date1904: boolean): string {
  if (!c || c.v == null) return '';
  if (c.t === 'n' && typeof c.v === 'number') {
    if (c.v >= 1 && c.z && X.SSF.is_date(String(c.z))) { const d = X.SSF.parse_date_code(c.v, { date1904 }); if (d) return `${d.y}-${p2(d.m)}-${p2(d.d)}`; }
    if (c.v < 1 && c.v > 0 && c.z && X.SSF.is_date(String(c.z))) return c.w ?? '';
    return String(Number.isInteger(c.v) ? c.v : Math.round(c.v * 100) / 100);
  }
  return String(c.t === 's' ? c.v : c.w ?? c.v);
}
