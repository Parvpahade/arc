/** Turns a bank statement (CSV, Excel or PDF text) into clean rows, and checks them against the bank's own running balance. */
import type { StatementRow } from './ingest';
import { parseDate, today } from './dates';
import { parseAmount, type Paise } from './money';
export interface Statement { rows: StatementRow[]; skipped: number; balanceChecked: boolean; mismatches: number; closing?: Paise; closingDate?: string; opening?: Paise }
const norm = (s: unknown) => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\ufeff/, '').replace(/~\|~/g, '|'); const head = t.split(/\r?\n/).slice(0, 40).join('\n');
  const delim = [',', '\t', ';', '|'].map((d) => ({ d, n: head.split(d).length })).sort((a, b) => b.n - a.n)[0].d;
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"' && !cell.trim()) { q = true; cell = ''; }
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
/** "1,234.50 Cr", "(500.00)", "-500", "₹ 20" */
export function readMoney(v: unknown): { p: Paise; sign?: 'in' | 'out' } | null {
  if (typeof v === 'number' && Number.isFinite(v)) return { p: Math.round(Math.abs(v) * 100), sign: v < 0 ? 'out' : undefined };
  let s = norm(v); if (!s || !/\d/.test(s)) return null; let sign: 'in' | 'out' | undefined;
  if (/\bcr\.?\)?$/i.test(s) || /\dcr\.?$/i.test(s)) sign = 'in'; else if (/\bdr\.?\)?$/i.test(s) || /\ddr\.?$/i.test(s)) sign = 'out';
  s = s.replace(/\(?\s*(cr|dr)\.?\s*\)?$/i, '').trim();
  if (/^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s)) { sign ??= 'out'; s = s.replace(/^\(|\)$/g, '').replace(/^-|-$/g, ''); }
  if (/^\+/.test(s)) { sign = 'in'; s = s.slice(1); }
  s = s.replace(/^(₹|rs\.?|inr)\s*/i, '').trim(); if (!/^[\d,]*(\.\d{1,2}0*)?$/.test(s)) return null;
  s = s.replace(/(\.\d{2})0+$/, '$1');
  const p = parseAmount(s); return p == null ? null : { p, sign };
}
const HEAD = {
  date: /^(txn|tran|trans(action)?|value|posting|post)?\.?\s*(date|dt)\b.*|^date\b.*/i,
  desc: /narration|description|particulars|details|remarks|merchant|transaction$/i,
  debit: /debit|withdraw|\bdr\b(?!.*cr)|paid out|money out/i, credit: /credit(?!.*(limit|card))|deposit|\bcr\b(?!.*dr)|paid in|money in/i,
  amount: /amount|\bamt\b/i, type: /^(dr\s*\/?\s*cr|cr\s*\/?\s*dr|type|debit\s*\/\s*credit|txn type|transaction type)\.?$/i, balance: /balance/i, ref: /ref|chq|cheque|utr/i,
};
export function parseGrid(grid: unknown[][], now = today()): Statement | null {
  let h = -1; const col = { date: -1, desc: -1, debit: -1, credit: -1, amount: -1, type: -1, balance: -1, ref: -1 };
  for (let i = 0; i < Math.min(grid.length, 80); i++) {
    const cells = grid[i].map(norm); const find = (re: RegExp, not: number[] = []) => cells.findIndex((c, j) => c.length < 60 && !not.includes(j) && re.test(c));
    const type = find(HEAD.type), date = find(HEAD.date), balance = find(HEAD.balance), ref = find(HEAD.ref);
    const skip = [type, date, balance]; const debit = find(HEAD.debit, skip), credit = find(HEAD.credit, [...skip, debit]);
    const amount = find(HEAD.amount, [...skip, debit, credit]); const desc = find(HEAD.desc, [type, date, balance, debit, credit, amount]);
    const refc = ref === desc ? -1 : ref;
    if (date >= 0 && desc >= 0 && (debit >= 0 || credit >= 0 || amount >= 0)) { h = i; Object.assign(col, { date, desc, debit, credit, amount, type, balance, ref: refc }); break; }
  }
  if (h < 0) return null;
  const rows: StatementRow[] = []; let skipped = 0; const bare: { row: StatementRow; minus: boolean }[] = [];
  for (const r of grid.slice(h + 1)) {
    const raw = r[col.date]; const dt = raw instanceof Date ? `${raw.getFullYear()}-${raw.getMonth() + 1}-${raw.getDate()}` : norm(raw);
    const date = parseDate(dt, now); const desc = norm(r[col.desc]);
    if (!date) {
      // A long description that ran on to the next line.
      const others = r.filter((c, j) => j !== col.desc && norm(c)); if (desc && !others.length && rows.length && !/total|statement|\*{3}|generated|closing|opening/i.test(desc)) rows[rows.length - 1].desc += ' ' + desc;
      continue;
    }
    if (/^(opening|closing) balance|^b\/f|brought forward|carried forward/i.test(desc)) continue;
    const de = col.debit >= 0 ? readMoney(r[col.debit]) : null, cr = col.credit >= 0 ? readMoney(r[col.credit]) : null, am = col.amount >= 0 ? readMoney(r[col.amount]) : null;
    const bal = col.balance >= 0 ? readMoney(r[col.balance]) : null; const ty = col.type >= 0 ? norm(r[col.type]) : '';
    let amount = 0, dir: 'in' | 'out' = 'out';
    if (de?.p) { amount = de.p; dir = 'out'; } else if (cr?.p) { amount = cr.p; dir = 'in'; }
    else if (am?.p) { amount = am.p; dir = /^c|deposit/i.test(ty) ? 'in' : /^d|withdraw/i.test(ty) ? 'out' : am.sign ?? 'out'; }
    if (!amount) { skipped++; continue; }
    const ref = col.ref >= 0 ? norm(r[col.ref]).replace(/^'+/, '') : ''; const rf = /\d{6}/.test(ref) && !/^0+$/.test(ref) ? ref : /\b(\d{12})\b/.exec(desc)?.[1];
    const row: StatementRow = { date, desc: desc || 'Payment', amount, dir, balance: bal ? (bal.sign === 'out' ? -bal.p : bal.p) : undefined, ref: rf }; rows.push(row);
    if (!de?.p && !cr?.p && !/^[cd]|deposit|withdraw/i.test(ty) && !/[cd]r\.?\)?$/i.test(norm(r[col.amount])) && am!.sign !== 'in') bare.push({ row, minus: am!.sign === 'out' });
  }
  // One amount column with only plus and minus: a bank uses minus for money out, a card uses it for money coming back.
  const minus = bare.filter((b) => b.minus).length; if (minus && minus < bare.length) for (const b of bare) b.row.dir = b.minus === (col.balance >= 0 || minus * 2 > bare.length) ? 'out' : 'in';
  return rows.length ? check(rows, skipped) : null;
}
/** Uses the running balance to prove every row (and works for newest-first statements too). */
function check(rows: StatementRow[], skipped: number): Statement {
  const signed = (r: StatementRow) => (r.dir === 'in' ? r.amount : -r.amount); const all = rows.length > 1 && rows.every((r) => r.balance !== undefined);
  if (!all) { const last = rows[rows.length - 1]; const one = rows.length === 1 && last.balance !== undefined; return { rows, skipped, balanceChecked: false, mismatches: 0, ...(one ? { closing: last.balance, closingDate: last.date } : {}) }; }
  const bad = (list: StatementRow[]) => list.slice(1).filter((r, i) => list[i].balance! + signed(r) !== r.balance).length;
  const rev = [...rows].reverse(); const f = bad(rows), b = bad(rev); const list = b < f || (b === f && rows[0].date > rows[rows.length - 1].date) ? rev : rows; const last = list[list.length - 1];
  return { rows: list, skipped, balanceChecked: true, mismatches: Math.min(f, b), closing: last.balance, closingDate: last.date, opening: list[0].balance! - signed(list[0]) };
}
export interface Word { x: number; w: number; s: string }
/** PDF text, already grouped into lines. A row starts with a date and ends with its amount and usually a balance. */
export function parseLines(lines: Word[][], now = today()): Statement | null {
  const a = readLines(lines, now, true); if (!a || a.sure) return a?.st ?? null;
  // Nothing shows that the last number is a balance (a card row can hold "USD 20.00  1,700.00"), so read it as the amount.
  return readLines(lines, now, false)?.st ?? a.st;
}
function readLines(lines: Word[][], now: string, balances: boolean): { st: Statement; sure: boolean } | null {
  const rows: (StatementRow & { known: boolean })[] = []; let outX: number | null = null, inX: number | null = null, hasBalance = false, opening: Paise | undefined, skipped = 0;
  const DATE = /^(\d{1,2}[-/. ](?:\d{1,2}|[A-Za-z]{3,9})[-/. ,']*(?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}|[A-Za-z]{3}\s+\d{1,2},?\s+\d{4})\b/; const MONEY = /^[+\-(₹]?\s*(?:rs\.?|inr|₹|`|c)?\s*[\d,]*\d\.\d{2}\)?\s*(?:cr|dr|c|d|\((?:cr|dr)\))?\.?$/i;
  for (const words of lines) {
    const text = words.map((w) => w.s).join(' ').replace(/\s+/g, ' ').trim(); if (!text) continue;
    if (/date/i.test(text) && /(withdraw|debit|deposit|credit|amount)/i.test(text)) {
      for (const w of words) { const mid = w.x + w.w / 2; if (/withdraw|debit/i.test(w.s)) outX = mid; else if (/deposit|credit/i.test(w.s) && !/card/i.test(w.s)) inX = mid; if (/balance/i.test(w.s)) hasBalance = true; } continue;
    }
    const ob = /opening balance\b\D*([\d,]+\.\d{2})/i.exec(text); if (ob && opening === undefined) { opening = parseAmount(ob[1]) ?? undefined; if (!DATE.test(text)) continue; }
    const serial = text.replace(/^\d{1,4}\s+(?=\d{1,2}[-/ ](\d{1,2}|[A-Za-z]{3}))/, ''); const dm = DATE.exec(serial) ?? DATE.exec(text); const body = DATE.exec(serial) ? serial : text; const date = dm && parseDate(dm[1], now);
    // Put split pieces such as "1,200.00" "Cr" back together, then read money from the right-hand side.
    const toks: { s: string; mid: number }[] = [];
    for (const w of words) for (const p of splitWord(w)) { const l = toks[toks.length - 1]; if (/^(cr|dr|c|d)\.?$/i.test(p.s) && l && MONEY.test(l.s)) l.s += ' ' + p.s; else if (/^[+₹]$/.test(p.s)) toks.push(p); else if (l && /^[+₹]$/.test(l.s) && MONEY.test(p.s)) { l.s += p.s; l.mid = p.mid; } else toks.push(p); }
    const money = toks.filter((t) => MONEY.test(t.s)).map((t) => ({ ...t, m: readMoney(t.s.replace(/[`c](?=\s*[\d,])/i, '').replace(/\bC$/, 'Cr').replace(/\bD$/, 'Dr')) })).filter((t) => t.m);
    if (!date) { const l = rows[rows.length - 1]; if (l && !money.length && text.length < 90 && l.desc.length < 160 && !/page|statement|total|registered|address|customer|branch|nomin|gstin|closing|summary|contents|computer gen|\blimit\b|reward/i.test(text)) l.desc += ' ' + text; continue; }
    if (!money.length) { skipped++; continue; }
    if (/opening balance|closing balance|brought forward|\bb\/f\b/i.test(text)) { opening ??= money[money.length - 1].m!.p; continue; }
    const withBal = balances && money.length >= 2 && (hasBalance || !/reward/i.test(text)); const bal = withBal ? money[money.length - 1] : null; const cands = (bal ? money.slice(0, -1) : money).filter((t) => t.m!.p > 0); const a = cands[cands.length - 1]; if (!a) { skipped++; continue; }
    const balance = bal ? (bal.m!.sign === 'out' ? -bal.m!.p : bal.m!.p) : undefined;
    let dir = a.m!.sign, known = !!dir;
    if (!dir && outX !== null && inX !== null) { dir = Math.abs(a.mid - outX) <= Math.abs(a.mid - inX) ? 'out' : 'in'; }
    let desc = body.slice(dm![0].length); for (const t of money) desc = desc.replace(t.s, ' '); desc = desc.replace(DATE, ' ').replace(/^\s*[|,]?\s*\d{1,2}:\d{2}(:\d{2})?/, '').replace(/\s\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g, ' ').replace(/\s+/g, ' ').trim();
    rows.push({ date, desc, amount: a.m!.p, dir: dir ?? 'out', balance, known });
  }
  if (!rows.length) return null;
  // The balance going up or down is the truth about direction.
  const desc = rows.length > 1 && rows[0].date > rows[rows.length - 1].date; const list = desc ? [...rows].reverse() : rows;
  let proved = 0; for (let i = 0; i < list.length; i++) { const r = list[i], prev = i ? list[i - 1].balance : opening; if (r.balance === undefined || prev === undefined) continue; if (prev + r.amount === r.balance) { r.dir = 'in'; proved++; } else if (prev - r.amount === r.balance) { r.dir = 'out'; proved++; } }
  const out = list.map(({ known: _k, ...r }) => ({ ...r, desc: r.desc || 'Payment', ref: /\b0*(\d{12})\b/.exec(r.desc)?.[1] }));
  return { st: check(out, skipped), sure: hasBalance || proved > 0 || rows.length < 2 || rows.every((r) => r.balance === undefined) };
}
function splitWord(w: Word): { s: string; mid: number }[] {
  const parts = w.s.split(/\s+/).filter(Boolean); const per = w.w / Math.max(1, w.s.length); let pos = 0;
  return parts.map((s) => { const i = w.s.indexOf(s, pos); pos = i + s.length; return { s, mid: w.x + (i + s.length / 2) * per }; });
}
