/** The one place that decides what a transaction does to balances, income and spending. */
import type { Account, Txn } from './types';
import type { Paise } from './money';
import { type Day, type Range, inRange, nextMonthly, today, daysBetween } from './dates';

export const live = (t: Txn) => !t.deleted && t.status === 'ok';
export const isCard = (a?: Account | null) => a?.kind === 'card';

/** Change in "what I own" for one account. For a card, minus means you owe more. */
export function effectOn(t: Txn, a: Account): Paise {
  if (!live(t)) return 0;
  // The opening balance already includes everything before that day.
  if (t.date < a.openingDate) return 0;
  let v = 0;
  if (t.accountId === a.id) {
    if (t.type === 'expense' || t.type === 'transfer') v -= t.amount;
    else if (t.type === 'income' || t.type === 'refund') v += t.amount;
    else v += t.dir === 'out' ? -t.amount : t.amount;
  }
  if (t.type === 'transfer' && t.toAccountId === a.id) v += t.amount;
  return v;
}
/** Bank and cash: money available. Card: minus what is owed. */
export function balanceOf(a: Account, txns: Txn[], upTo?: Day): Paise {
  let v = isCard(a) ? -a.opening : a.opening;
  for (const t of txns) if (!upTo || t.date <= upTo) v += effectOn(t, a);
  return v || 0;
}
export const owedOn = (a: Account, txns: Txn[]): Paise => -balanceOf(a, txns) || 0;

/** What a transaction adds to your spending. Transfers, repayments and settlements never count. */
export function spendOf(t: Txn): Paise {
  if (!live(t)) return 0;
  if (t.type === 'expense') return t.split ? t.split.mine : t.amount;
  if (t.type === 'refund') return -t.amount;
  return 0;
}
export const incomeOf = (t: Txn): Paise => (live(t) && t.type === 'income' ? t.amount : 0);

export interface Totals { income: Paise; spend: Paise; net: Paise; count: number }
export function totals(txns: Txn[], r: { from: Day; to: Day }): Totals {
  let income = 0, spend = 0, count = 0;
  for (const t of txns) if (live(t) && inRange(t.date, r)) { income += incomeOf(t); spend += spendOf(t); count++; }
  return { income, spend, net: income - spend, count };
}
export interface Position { available: Paise; owed: Paise; balances: Map<string, Paise> }
export function position(accounts: Account[], txns: Txn[]): Position {
  const balances = new Map<string, Paise>(); let available = 0, owed = 0;
  for (const a of accounts) {
    if (a.deleted) continue;
    const b = balanceOf(a, txns); balances.set(a.id, b);
    if (a.archived) continue;
    if (isCard(a)) owed -= b; else available += b;
  }
  return { available, owed: owed || 0, balances };
}
export function byCategory(txns: Txn[], r: { from: Day; to: Day }): { category: string; amount: Paise; count: number }[] {
  const m = new Map<string, { amount: number; count: number }>();
  for (const t of txns) {
    if (!inRange(t.date, r)) continue; const s = spendOf(t); if (!s) continue;
    const x = m.get(t.category) ?? { amount: 0, count: 0 }; x.amount += s; x.count++; m.set(t.category, x);
  }
  return [...m].map(([category, x]) => ({ category, ...x })).sort((a, b) => b.amount - a.amount);
}
/** Plus: the friend owes you. Minus: you owe the friend. */
export function friends(txns: Txn[]): { name: string; amount: Paise }[] {
  const m = new Map<string, { name: string; amount: Paise }>();
  const add = (name: string, v: number) => { const k = name.trim().toLowerCase(); const x = m.get(k) ?? { name: name.trim(), amount: 0 }; x.amount += v; m.set(k, x); };
  for (const t of txns) {
    if (!live(t)) continue;
    if (t.split) { if (t.split.paidBy === null) t.split.others.forEach((o) => add(o.name, o.share)); else add(t.split.paidBy, -t.split.mine); }
    if (t.type === 'settle' && t.person) add(t.person, t.dir === 'in' ? -t.amount : t.amount);
  }
  return [...m.values()].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}
export function cardDues(accounts: Account[], txns: Txn[], now = today()) {
  return accounts.filter((a) => isCard(a) && !a.deleted && !a.archived && a.dueDay).map((a) => {
    const due = nextMonthly(a.dueDay!, now); return { account: a, due, days: daysBetween(now, due), owed: owedOn(a, txns) };
  }).filter((x) => x.owed > 0).sort((a, b) => a.days - b.days);
}
/** A plain name for what happened, worked out from the accounts. */
export function kindLabel(t: Txn, acc: (id?: string | null) => Account | undefined): string {
  if (t.type === 'transfer') {
    const from = acc(t.accountId), to = acc(t.toAccountId);
    if (isCard(to)) return 'Card repayment';
    if (isCard(from)) return 'Cash from card';
    if (to?.kind === 'cash') return 'Cash withdrawal';
    if (from?.kind === 'cash') return 'Cash deposit';
    return 'Transfer';
  }
  if (t.type === 'expense') return t.split?.paidBy ? 'Paid by ' + t.split.paidBy : isCard(acc(t.accountId)) ? 'Card purchase' : t.category === 'Bank Charges' ? 'Bank charge' : 'Expense';
  return { income: 'Income', refund: 'Refund', settle: 'Settled up', adjust: 'Balance fix' }[t.type];
}
/** Marked no-spend days that really had no spending. */
export function noSpend(marked: Day[], txns: Txn[], now = today()) {
  const spent = new Set<Day>(); for (const t of txns) if (live(t) && t.type === 'expense') spent.add(t.date);
  const ok = [...new Set(marked)].filter((d) => !spent.has(d) && d <= now).sort();
  let best = 0, run = 0, prev = '';
  const streaks: { from: Day; to: Day; days: number }[] = [];
  for (const d of ok) {
    if (prev && daysBetween(prev, d) === 1) { run++; streaks[streaks.length - 1].to = d; streaks[streaks.length - 1].days = run; }
    else { run = 1; streaks.push({ from: d, to: d, days: 1 }); }
    best = Math.max(best, run); prev = d;
  }
  const last = streaks[streaks.length - 1];
  const current = last && daysBetween(last.to, now) <= 1 ? last.days : 0;
  return { days: new Set(ok), current, best, streaks: streaks.reverse(), spentToday: spent.has(now) };
}
/** Problems worth telling the user before saving. Null means fine. */
export function problem(t: Pick<Txn, 'type' | 'amount' | 'accountId' | 'toAccountId' | 'date' | 'split' | 'person'>): string | null {
  if (!Number.isSafeInteger(t.amount) || t.amount <= 0) return 'Enter an amount above zero.';
  if (!/^\d{4}-\d\d-\d\d$/.test(t.date)) return 'Pick a date.';
  if (!t.accountId && !(t.type === 'expense' && t.split?.paidBy)) return 'Pick an account.';
  if (t.type === 'transfer' && !t.toAccountId) return 'Pick where the money goes.';
  if (t.type === 'transfer' && t.accountId === t.toAccountId) return 'Pick two different accounts.';
  if (t.type === 'settle' && !t.person?.trim()) return 'Who did you settle with?';
  if (t.split) {
    if (t.type !== 'expense') return 'Only an expense can be shared.';
    if (!t.split.others.length) return 'Add at least one friend.';
    if (t.split.mine < 0 || t.split.others.some((o) => o.share < 0)) return 'Shares cannot be below zero.';
    if (t.split.mine + t.split.others.reduce((s, o) => s + o.share, 0) !== t.amount) return 'The shares must add up to the full amount.';
  }
  return null;
}
export function applyRange(txns: Txn[], r?: Range | null) { return r ? txns.filter((t) => inRange(t.date, r)) : txns; }
