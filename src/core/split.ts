/** Shared bills: who owes what, on which bill, and which payment cleared it. The totals here always equal friends() in ledger.ts. */
import type { Txn } from './types';
import type { Paise } from './money';
import { type Day, daysBetween, today } from './dates';
import { live } from './ledger';

export const keyOf = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');
/** Plus: they owe you. Minus: you owe them. `open` is the part not settled yet. A share of 0 is a bill you were both on, where neither owes the other. */
export interface Line { bill: Txn; share: Paise; open: Paise }
export interface PersonBook { key: string; name: string; net: Paise; lines: Line[]; pays: Txn[]; /** Paid beyond every bill. Plus: they paid too much. */ extra: Paise }
export const signedPay = (t: Pick<Txn, 'dir' | 'amount'>): Paise => (t.dir === 'in' ? t.amount : -t.amount);

/** Splits an amount in the given proportions, in whole paise that always add back to the total. */
export function portion(total: Paise, weights: number[]): Paise[] {
  const sum = weights.reduce((a, b) => a + b, 0); if (!(sum > 0)) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum), out = exact.map(Math.floor); let rest = total - out.reduce((a, b) => a + b, 0);
  for (const i of exact.map((x, i) => i).sort((a, b) => exact[b] - out[b] - (exact[a] - out[a]) || a - b)) { if (rest <= 0) break; if (weights[i] > 0) { out[i]++; rest--; } }
  return out;
}
/** Money that came back on a shared bill belongs to everybody on it, in the same proportions. */
export function refundSplit(bill: Txn, amount: Paise): Txn['split'] {
  const s = bill.split; if (!s || s.paidBy !== null) return undefined;
  const p = portion(amount, [s.mine, ...s.others.map((o) => o.share)]); return { paidBy: null, mine: p[0], others: s.others.map((o, i) => ({ name: o.name, share: p[i + 1] })) };
}
const toward = (have: Paise, want: Paise): Paise => (have > 0 ? Math.max(0, Math.min(have, want)) : Math.min(0, Math.max(have, want)));

export function people(txns: Txn[]): PersonBook[] {
  const use = txns.filter((t) => live(t) && ((t.type === 'expense' && t.split) || (t.type === 'refund' && t.split) || (t.type === 'settle' && t.person)));
  const byId = new Map(use.map((t) => [t.id, t])); const at = (t: Txn) => t.date + (t.time ?? '');
  // A payment made for a bill is always read after that bill, whatever dates were typed.
  const when = (t: Txn): string => [t.refundOf, ...(t.forBills?.map((f) => f.id) ?? [])].reduce<string>((m, id) => { const b = id ? byId.get(id) : undefined; return b && at(b) > m ? at(b) : m; }, at(t));
  const order = use.map((t) => ({ t, w: when(t), k: t.type === 'expense' ? 0 : 1 })).sort((a, b) => (a.w < b.w ? -1 : a.w > b.w ? 1 : a.k - b.k || a.t.createdAt - b.t.createdAt));
  const m = new Map<string, PersonBook>();
  const book = (name: string) => { const key = keyOf(name); let b = m.get(key); if (!b) m.set(key, (b = { key, name: name.trim(), net: 0, lines: [], pays: [], extra: 0 })); return b; };
  /** Clears the oldest open bills first. What is left over stays as extra. */
  const spread = (b: PersonBook) => { for (const l of b.lines) { if (!b.extra) break; if (l.open * b.extra > 0) { const x = toward(l.open, b.extra); l.open -= x; b.extra -= x; } } };
  const bill = (name: string, t: Txn, share: Paise) => { const b = book(name); b.net += share; b.lines.push({ bill: t, share, open: share }); if (b.extra) spread(b); };
  const pay = (b: PersonBook, id: string, amount: Paise) => { const l = b.lines.find((x) => x.bill.id === id); const x = l && l.open * amount > 0 ? toward(l.open, amount) : 0; if (l) l.open -= x; b.extra += amount - x; };
  for (const { t } of order) {
    if (t.type === 'expense') {
      const s = t.split!; if (s.paidBy === null) { for (const o of s.others) bill(o.name, t, o.share); continue; }
      bill(s.paidBy, t, -s.mine || 0); for (const o of s.others) if (keyOf(o.name) !== keyOf(s.paidBy)) bill(o.name, t, 0);
    } else if (t.type === 'refund') { for (const o of t.split!.others) { const b = book(o.name); b.net -= o.share; if (o.share) { pay(b, t.refundOf ?? '', o.share); spread(b); } } }
    else {
      const b = book(t.person!), v = signedPay(t); b.net -= v; b.pays.push(t);
      const f = t.forBills?.length === 1 ? [{ id: t.forBills[0].id, amount: v }] : t.forBills && t.forBills.reduce((s, x) => s + x.amount, 0) === v ? t.forBills : [{ id: '', amount: v }];
      for (const x of f) pay(b, x.id, x.amount); spread(b);
      // Both sides are even, so bills that cancelled each other out are done too.
      if (b.net === 0) { b.extra = 0; for (const l of b.lines) l.open = 0; }
    }
  }
  return [...m.values()].sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || (a.name < b.name ? -1 : 1));
}
export const owedToMe = (l: PersonBook[]): Paise => l.reduce((n, b) => n + Math.max(0, b.net), 0);
export const iOwe = (l: PersonBook[]): Paise => l.reduce((n, b) => n - Math.min(0, b.net), 0);
/** Days after which money to receive is called late. */
export const LATE = 7;
export function late(b: PersonBook, now: Day = today()): Paise {
  return b.net <= 0 ? 0 : Math.min(b.net, b.lines.reduce((n, l) => n + (l.open > 0 && daysBetween(l.bill.date, now) > LATE ? l.open : 0), 0));
}
export interface Part { name: string; share: Paise; /** Still to pay. */ open: Paise; me?: boolean; payer?: boolean; /** Between two friends, so it is not your money. */ aside?: boolean; done?: Day }
/** Everybody on one bill, with what is still open for each. */
export function parts(t: Txn, books: PersonBook[]): Part[] {
  const s = t.split; if (!s) return []; const open = (n: string) => Math.abs(books.find((b) => b.key === keyOf(n))?.lines.find((l) => l.bill.id === t.id)?.open ?? 0);
  if (s.paidBy === null) return [{ name: 'You', share: s.mine, open: 0, me: true, payer: true }, ...s.others.map((o) => ({ name: o.name, share: o.share, open: open(o.name) }))];
  const payer = keyOf(s.paidBy); return [{ name: 'You', share: s.mine, open: open(s.paidBy), me: true }, ...s.others.map((o) => (keyOf(o.name) === payer ? { name: o.name, share: o.share, open: 0, payer: true } : { name: o.name, share: o.share, open: o.done ? 0 : o.share, aside: true, done: o.done }))];
}
/** What is still open on a bill between you and the others. */
export const openOn = (t: Txn, books: PersonBook[]): Paise => parts(t, books).reduce((n, p) => n + (p.aside ? 0 : p.open), 0);
/** Which bills a payment is for: the bill with exactly this amount, or all of them when it clears everything. Otherwise the oldest are cleared first. */
export function billsFor(b: PersonBook | undefined, pay: Paise): Txn['forBills'] {
  if (!b) return undefined; const one = b.lines.find((l) => l.open && l.open === pay); if (one) return [{ id: one.bill.id, amount: pay }];
  const all = b.lines.filter((l) => l.open).map((l) => ({ id: l.bill.id, amount: l.open })); return b.net === pay && all.length && all.reduce((n, x) => n + x.amount, 0) === pay ? all : undefined;
}
/** Payments made only for this bill, and what friends or you already paid on it. */
export function paidOn(t: Txn, txns: Txn[], books = people(txns)) {
  const paid = parts(t, books).filter((p) => !p.payer && !p.aside && p.share > p.open).map((p) => ({ name: p.name, me: p.me, amount: p.share - p.open }));
  return { paid, pays: txns.filter((x) => live(x) && ((x.type === 'settle' && !!x.forBills?.length && x.forBills.every((f) => f.id === t.id)))), refunds: txns.filter((x) => live(x) && x.type === 'refund' && x.refundOf === t.id) };
}
/** An Indian number typed any way becomes 91XXXXXXXXXX, which is what WhatsApp needs. */
export function phoneOf(raw: string, home = '91'): string | null {
  const plus = /^\s*(\+|00)/.test(raw); let d = raw.replace(/\D/g, ''); if (/^\s*00/.test(raw)) d = d.slice(2);
  if (!plus) { d = d.replace(/^0+/, ''); if (d.length === 10) d = home + d; } return d.length >= 11 && d.length <= 15 ? d : null;
}
export const showPhone = (p: string) => (/^91\d{10}$/.test(p) ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : '+' + p);
export function reminderText(name: string, amount: string, bills: string[]): string {
  const what = bills.length === 1 ? ` from our shared ${/\bbill\b/i.test(bills[0]) ? bills[0] : bills[0] + ' bill'}` : bills.length ? ` from our shared bills (${bills.join(', ')})` : '';
  return `Hey ${name}, just a reminder that ${amount} is still pending${what}. Please settle it whenever convenient.`;
}
