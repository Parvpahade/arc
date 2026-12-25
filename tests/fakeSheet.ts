// A stand-in for Google Apps Script, strict about the limits that matter: sheet size, cell size, matching range sizes.
import vm from 'node:vm';
class Range { constructor(private s: Sheet, private r: number, private c: number, private h: number, private w: number) { if (r < 1 || c < 1 || h < 1 || w < 1) throw new Error('The number of rows in the range must be at least 1.'); if (r + h - 1 > s.maxRows || c + w - 1 > 26) throw new Error('The coordinates of the range are outside the dimensions of the sheet.'); }
  setNumberFormat(f: string) { for (let y = 0; y < this.h; y++) this.s.text.add(this.r + y); void f; return this; }
  getValues() { return Array.from({ length: this.h }, (_, y) => Array.from({ length: this.w }, (_, x) => this.s.cells[this.r + y - 1]?.[this.c + x - 1] ?? '')); }
  getValue() { return this.getValues()[0][0]; }
  setValues(v: unknown[][]) { if (v.length !== this.h || v.some((r) => r.length !== this.w)) throw new Error('The number of rows or columns in the data does not match the range.'); v.forEach((r, y) => r.forEach((x, i) => { const t = String(x); if (t.length > 50000) throw new Error('Your input contains more than the maximum of 50000 characters in a single cell.'); const row = (this.s.cells[this.r + y - 1] ??= []); row[this.c + i - 1] = this.s.text.has(this.r + y) ? t : /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t; })); return this; } }
class Sheet { cells: any[][] = []; maxRows = 1000; text = new Set<number>(); constructor(public name: string) {}
  getMaxRows() { return this.maxRows; } insertRowsAfter(_a: number, n: number) { this.maxRows += n; } getLastRow() { let n = this.cells.length; while (n && !(this.cells[n - 1] ?? []).some((x) => x !== '' && x != null)) n--; return n; }
  getRange(r: number, c: number, h = 1, w = 1) { return new Range(this, r, c, h, w); } appendRow(v: any[]) { this.cells[this.getLastRow()] = [...v]; } setFrozenRows() {} clearContents() { this.cells = []; } }
export interface Mail { id: string; subject: string; body: string; date: Date }
export class Google {
  sheets = new Map<string, Sheet>(); mails: Mail[] = []; mailDenied = false; locked = 0; lockBusy = false; calls: any[] = []; private api!: { doPost(e: any): { text: string }; doGet(): { text: string }; hourly?(): void };
  constructor(public url: string) {}
  deploy(script: string) {
    const ctx: any = { SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n: string) => this.sheets.get(n) ?? null, insertSheet: (n: string) => { const s = new Sheet(n); this.sheets.set(n, s); return s; } }) }, LockService: { getScriptLock: () => ({ waitLock: () => { if (this.lockBusy) throw new Error('Lock timeout'); this.locked++; }, releaseLock: () => { this.locked--; } }) }, ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text: string) => ({ text, setMimeType() { return this; } }) },
      GmailApp: { search: () => { if (this.mailDenied) throw new Error('No permission'); return this.mails.map((m) => ({ getMessages: () => [{ getId: () => m.id, getDate: () => m.date, getSubject: () => m.subject, getPlainBody: () => m.body }] })); } }, ScriptApp: {} };
    vm.createContext(ctx); vm.runInContext(script, ctx); this.api = ctx;
  }
  post(body: string) { const b = JSON.parse(body); this.calls.push(b); return this.api.doPost({ parameter: {}, postData: { contents: body } }).text; }
  /** What an iPhone Shortcut does. */
  sms(body: string, k: string) { return this.api.doPost({ parameter: { k }, postData: { contents: body } }).text; }
  get() { return this.api.doGet().text; }
  hourly() { this.api.hourly!(); }
  rows(n: string) { const s = this.sheets.get(n); return s ? s.cells.slice(1, s.getLastRow()) : []; }
}
