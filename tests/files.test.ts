// Real files of every kind an Indian bank gives out. All people, shops and numbers are invented.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as X from 'xlsx';
import { NeedsPassword, readStatement } from '../src/data/files';
beforeAll(async () => { (globalThis as any).pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs' as string); });
const F = (name: string, body: BlobPart) => new File([body], name);
const fix = (n: string) => F(n, new Uint8Array(readFileSync(new URL('./fixtures/' + n, import.meta.url))));
const book = (rows: unknown[][], type: 'xls' | 'xlsx', name = 'st.' + type, tweak?: (ws: X.WorkSheet, wb: X.WorkBook) => void) => { const ws = X.utils.aoa_to_sheet(rows); const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Statement'); tweak?.(ws, wb); return F(name, X.write(wb, { type: 'array', bookType: type === 'xls' ? 'biff8' : 'xlsx' })); };
const short = (s: Awaited<ReturnType<typeof readStatement>>) => s.rows.map((r) => [r.date, r.dir, r.amount]);
const WANT = [['2026-12-05', 'out', 2050], ['2026-12-06', 'in', 200000], ['2026-12-07', 'out', 49999]];

describe('CSV layouts', () => {
  it('HDFC', async () => { const s = await readStatement(F('a.csv', `Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\r\n05/12/26,UPI-DEMO TEA-tea@ybl-100200200001,0000100200200001,05/12/26,20.50,,979.50\r\n06/12/26,NEFT CR-TEST PERSON,N1234567890,06/12/26,,"2,000.00","2,979.50"\r\n07/12/26,POS 512345XXXXXX1234 DEMO MART,0,07/12/26,499.99,0.00,"2,479.51"\r\n`)); expect(short(s)).toEqual(WANT); expect(s).toMatchObject({ mismatches: 0, balanceChecked: true, opening: 100000 }); expect(s.rows[0].ref).toBe('0000100200200001'); });
  it('Kotak, with a Dr / Cr column', async () => { const s = await readStatement(F('a.csv', `"Account Statement"\n"Test Person","12 Sample Road, Demo City"\nSl. No.,Date,Description,Chq / Ref number,Amount,Dr / Cr,Balance,Dr / Cr\n1,05/12/2026,UPI/DEMO TEA/100200200001,UPI-100200200001,20.50,DR,979.50,CR\n2,06/12/2026,Recd:IMPS/TEST PERSON,IMPS-1,"2,000.00",CR,"2,979.50",CR\n3,07/12/2026,PCD/1234/DEMO MART,,499.99,DR,"2,479.51",CR\nOpening balance,1000,,,,,,\n`)); expect(short(s)).toEqual(WANT); expect(s.mismatches).toBe(0); });
  it('ICICI, with a preamble and INR headings', async () => { const s = await readStatement(F('a.csv', `DETAILED STATEMENT,,,,,,,,\n,,,,,,,,\nS No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )\n1,05/12/2026,05/12/2026,-,UPI/DEMO TEA/100200200001,20.50,0.0,979.50\n2,06/12/2026,06/12/2026,-,NEFT/TEST PERSON,0.0,2000.0,2979.5\n3,07/12/2026,07/12/2026,-,VIN/DEMO MART,499.99,0.0,2479.51\n`)); expect(short(s)).toEqual(WANT); expect(s.mismatches).toBe(0); });
  it('SBI, tab separated text saved as .xls', async () => { const s = await readStatement(F('a.xls', `Account Name\t:\tTEST PERSON\nAddress\t:\t12 SAMPLE ROAD\nTxn Date\tValue Date\tDescription\tRef No./Cheque No.\t        Debit\tCredit\tBalance\n5 Dec 2026\t5 Dec 2026\tTO TRANSFER-UPI/DR/100200200001/DEMO TEA--\t\t20.50\t \t979.50\n6 Dec 2026\t6 Dec 2026\tBY TRANSFER-NEFT*TEST PERSON--\t\t \t2,000.00\t2,979.50\n7 Dec 2026\t7 Dec 2026\tby debit card-DEMO MART--\t\t499.99\t \t2,479.51\n**This is a computer generated statement\n`)); expect(short(s)).toEqual(WANT); expect(s.mismatches).toBe(0); });
  it('text .xls with 05/12/2026 is 5 December, not 12 May', async () => { const s = await readStatement(F('a.xls', `Date\tDescription\tDebit\tCredit\tBalance\n05/12/2026\tTEA\t20.50\t\t979.50\n06/12/2026\tIN\t\t2000.00\t2979.50\n`)); expect(s.rows.map((r) => r.date)).toEqual(['2026-12-05', '2026-12-06']); });
  it('UTF-16 text', async () => { const t = '\ufeffDate\tDescription\tDebit\tCredit\tBalance\n05/12/2026\tTEA\t20.50\t\t979.50\n'; expect(short(await readStatement(F('a.xls', new Uint8Array(new Uint16Array([...t].map((c) => c.charCodeAt(0))).buffer))))).toEqual([WANT[0]]); });
  it('card file with ~|~ between the columns', async () => { const s = await readStatement(F('a.csv', `Statement for~|~TEST\nDATE~|~Description~|~AMT~|~Debit / Credit\n05/12/2026~|~DEMO TEA~|~20.50~|~\n06/12/2026~|~PAYMENT~|~2,000.00~|~Cr\n`)); expect(short(s)).toEqual([WANT[0], WANT[1]]); });
  it('one amount column with minus signs: a bank with a balance', async () => { const s = await readStatement(F('a.csv', 'Date,Description,Amount,Balance\n05/12/2026,TEA,-20.50,979.50\n06/12/2026,PERSON,2000.00,2979.50\n')); expect(short(s)).toEqual([WANT[0], WANT[1]]); expect(s.mismatches).toBe(0); });
  it('one amount column with minus signs: a card, where minus is money coming back', async () => { const s = await readStatement(F('a.csv', 'Date,Description,Amount\n05/12/2026,TEA,20.50\n05/12/2026,BOOK,100.00\n06/12/2026,PAYMENT RECEIVED,-2000.00\n')); expect(s.rows.map((r) => r.dir)).toEqual(['out', 'out', 'in']); });
});
describe('Excel', () => {
  const head = ['Date', 'Narration', 'Ref No', 'Withdrawal', 'Deposit', 'Balance'];
  const rows = [['DEMO BANK'], [], head, ['05/12/2026', 'UPI-DEMO TEA', '100200200001', '20.50', '', '979.50'], ['06/12/2026', 'NEFT PERSON', '', '', '2,000.00', '2,979.50'], ['07/12/2026', 'DEMO MART', '', '499.99', '', '2,479.51']];
  it.each(['xls', 'xlsx'] as const)('text cells in a real %s', async (t) => { const s = await readStatement(book(rows, t)); expect(short(s)).toEqual(WANT); expect(s.mismatches).toBe(0); expect(s.rows[0].ref).toBe('100200200001'); });
  const D = (d: number) => 46361 + d - 5; // 46361 is 5 December 2026
  it.each(['xls', 'xlsx'] as const)('real dates in American format, rounded display and number refs in %s', async (t) => {
    const s = await readStatement(book([head, [D(5), 'TEA', 100200200001, 20.5, '', 979.5], [D(6), 'PERSON', '', '', 2000, 2979.5], [D(7), 'MART', '', 499.99, '', 2479.51]], t, undefined, (ws) => { for (const c of ['A2', 'A3', 'A4']) ws[c].z = 'm/d/yy'; for (const c of ['D2', 'D4', 'F4']) ws[c].z = '#,##0'; }));
    expect(short(s)).toEqual(WANT); expect(s.mismatches).toBe(0); expect(s.rows[0].ref).toBe('100200200001');
  });
  it('old Mac dates (1904)', async () => { const s = await readStatement(book([head, [D(5) - 1462, 'TEA', '', 20.5, '', 979.5]], 'xlsx', undefined, (ws, wb) => { ws.A2.z = 'dd/mm/yyyy'; wb.Workbook = { WBProps: { date1904: true } }; })); expect(s.rows[0].date).toBe('2026-12-05'); });
  it('a web page saved as .xls', async () => { const s = await readStatement(F('a.xls', `<html><body><table><tr><td colspan="5">DEMO BANK</td></tr><tr><th>Date</th><th>Narration</th><th>Ref No</th><th>Withdrawal</th><th>Deposit</th><th>Balance</th></tr><tr><td>05/12/2026</td><td>UPI-DEMO &amp; TEA</td><td>000100200200001</td><td>20.50</td><td>&nbsp;</td><td>979.50</td></tr><tr><td>06/12/2026</td><td>PERSON</td><td></td><td></td><td>2,000.00</td><td>2,979.50</td></tr><tr><td>07/12/2026</td><td>MART</td><td></td><td>499.99</td><td></td><td>2,479.51</td></tr></table></body></html>`)); expect(short(s)).toEqual(WANT); expect(s.mismatches).toBe(0); expect(s.rows[0].desc).toContain('DEMO & TEA'); expect(s.rows[0].ref).toBe('000100200200001'); });
  it('takes the sheet with the transactions', async () => { const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Welcome']]), 'Info'); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), 'Data'); expect((await readStatement(F('a.xlsx', X.write(wb, { type: 'array' })))).rows).toHaveLength(3); });
  it('a locked xlsx says so in plain words', async () => { await expect(readStatement(fix('locked.xlsx'))).rejects.toThrow(/locked with a password/); });
  it('the wrong ending does not matter', async () => { expect((await readStatement(book(rows, 'xlsx', 'statement.csv'))).rows).toHaveLength(3); });
  it('uses a worker that is stopped after a crash or 30 seconds', async () => {
    const made: any[] = []; let how: (w: any) => void = () => {}; vi.stubGlobal('Worker', class { onmessage: any; onerror: any; stopped = false; constructor() { made.push(this); } postMessage() { how(this); } terminate() { this.stopped = true; } });
    try {
      how = (w) => setTimeout(() => w.onmessage({ data: { grids: [rows.map((r) => r.map(String))] } })); expect((await readStatement(book(rows, 'xlsx'))).rows).toHaveLength(3); expect(made.at(-1).stopped).toBe(true);
      how = (w) => setTimeout(() => w.onerror({})); await expect(readStatement(book(rows, 'xlsx'))).rejects.toThrow(/could not be opened/); expect(made.at(-1).stopped).toBe(true);
      how = () => {}; vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); const p = readStatement(book(rows, 'xlsx')); const e = expect(p).rejects.toThrow(/too long/); while (made.length < 3) await new Promise((r) => setImmediate(r)); await vi.advanceTimersByTimeAsync(30001); await e; expect(made.at(-1).stopped).toBe(true);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });
});
describe('PDF', () => {
  it('bank statement', async () => { const s = await readStatement(fix('bank.pdf')); expect(short(s)).toEqual([['2026-12-01', 'out', 2000], ['2026-12-02', 'out', 34950], ['2026-12-03', 'in', 1200000], ['2026-12-05', 'out', 200000]]); expect(s).toMatchObject({ mismatches: 0, balanceChecked: true, closing: 1463050 }); expect(s.rows[1].desc).toContain('LIMITED-ZEPTO'); expect(s.rows[1].ref).toBe('100200200002'); });
  it('several pages', async () => { const s = await readStatement(fix('many-pages.pdf')); expect(s.rows).toHaveLength(120); expect(s.mismatches).toBe(0); });
  it('card statement: a foreign amount is not mistaken for the rupee amount', async () => { const s = await readStatement(fix('card.pdf')); expect(short(s)).toEqual([['2026-12-10', 'out', 129900], ['2026-12-12', 'out', 170000], ['2026-12-15', 'in', 50000]]); });
  it.each(['locked-rc4.pdf', 'locked-aes.pdf'])('%s: none, wrong and right password', async (n) => {
    const a = await readStatement(fix(n)).catch((e) => e); expect(a).toBeInstanceOf(NeedsPassword); expect(a.wrong).toBe(false);
    const b = await readStatement(fix(n), 'nope').catch((e) => e); expect(b).toBeInstanceOf(NeedsPassword); expect(b.wrong).toBe(true);
    expect((await readStatement(fix(n), 'demo1234')).rows).toHaveLength(4);
  });
  it('a scan says there is no text', async () => { await expect(readStatement(fix('scan.pdf'))).rejects.toThrow(/photo or scan/); });
  it('a broken PDF', async () => { await expect(readStatement(F('a.pdf', '%PDF-1.4 rubbish'))).rejects.toThrow(/could not be opened/); });
});
describe('junk files', () => {
  it.each([['photo.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3])], ['a.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9])], ['a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3])], ['notes.txt', 'hello, this is not a statement\nbye'], ['empty.csv', ''], ['a.csv', 'Date,Narration,Debit,Credit\n'], ['half.xls', '<table><tr><td>']] as [string, BlobPart][])('%s gives a friendly message', async (n, b) => { const e = await readStatement(F(n, b)).catch((x) => x); expect(e).toBeInstanceOf(Error); expect(e.message).toMatch(/^(I could|This (file|Excel))/); });
  it('a file over 25 MB is refused before it is read', async () => { const f = F('a.csv', 'x'); Object.defineProperty(f, 'size', { value: 26e6 }); await expect(readStatement(f)).rejects.toThrow(/too big/); });
});
