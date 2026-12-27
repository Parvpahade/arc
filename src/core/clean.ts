/** Checks a row that comes from outside (a backup file or the user's Sheet) before it may touch the money. Returns null when it cannot be trusted. */
import { daysInMonth } from './dates';
import type { Account, Candidate, Category, NoSpendDay, Person, Rule, Txn } from './types';
type Any = Record<string, any>;
const day = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && +d.slice(5, 7) >= 1 && +d.slice(5, 7) <= 12 && +d.slice(8) >= 1 && +d.slice(8) <= daysInMonth(+d.slice(0, 4), +d.slice(5, 7));
const id = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length < 200;
const paise = (n: unknown): n is number => Number.isSafeInteger(n) && Math.abs(n as number) <= 1e15;
const str = (x: unknown, or: string) => (typeof x === 'string' && x.trim() ? x : or);
const opt = (x: unknown) => (typeof x === 'string' && x ? x : undefined);
const when = (x: unknown) => (Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) < 1e15 ? (x as number) : Date.now());
const within = (x: unknown, a: number, b: number) => (Number.isInteger(x) && (x as number) >= a && (x as number) <= b ? (x as number) : undefined);
const TYPES = ['expense', 'income', 'transfer', 'refund', 'settle', 'adjust'], STATUS = ['ok', 'failed', 'reversed'], KINDS = ['bank', 'current', 'cash', 'wallet', 'card'], WANTS = ['expense', 'income', 'transfer', 'refund', 'reversal', 'failed'];
const METHODS = ['UPI', 'Debit card', 'Credit card', 'Cash', 'Bank transfer', 'ATM', 'Auto debit', 'Other'], SOURCES = ['manual', 'ask', 'paste', 'statement', 'email', 'sms', 'app'];
const time = (x: unknown) => (typeof x === 'string' && /^\d\d:\d\d$/.test(x) ? x : undefined);
export const goodCurrency = (c: unknown): c is string => typeof c === 'string' && /^[A-Z]{3}$/.test(c);

function txn(r: Any): Txn | null {
  const status = r.status ?? 'ok'; if (!id(r.id) || !paise(r.amount) || r.amount < 0 || !day(r.date) || !TYPES.includes(r.type) || !STATUS.includes(status)) return null;
  if (r.accountId != null && !id(r.accountId)) return null; if (r.type === 'transfer' && !id(r.toAccountId)) return null;
  let split: Txn['split']; if (r.split != null) { const s = r.split; if (!paise(s.mine) || s.mine < 0 || !Array.isArray(s.others) || s.others.some((o: Any) => typeof o?.name !== 'string' || !paise(o.share) || o.share < 0) || !(s.paidBy == null || typeof s.paidBy === 'string')) return null; split = { paidBy: s.paidBy ?? null, mine: s.mine, others: s.others.map((o: Any) => ({ name: o.name, share: o.share, ...(day(o.done) ? { done: o.done } : {}) })), ...(['equal', 'amount', 'percent', 'parts'].includes(s.how) ? { how: s.how } : {}), ...(Array.isArray(s.of) && s.of.length === s.others.length + 1 && s.of.every((x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0) ? { of: s.of } : {}) }; }
  const forBills = Array.isArray(r.forBills) && r.forBills.length && r.forBills.every((f: Any) => id(f?.id) && paise(f.amount)) ? r.forBills.map((f: Any) => ({ id: f.id, amount: f.amount })) : undefined;
  return { ...r, id: r.id, type: r.type, status, amount: r.amount, date: r.date, accountId: r.accountId ?? null, time: time(r.time), desc: str(r.desc, 'Payment'), category: str(r.category, r.type === 'income' ? 'Other Income' : 'Other'), method: METHODS.includes(r.method) ? r.method : 'Other', source: SOURCES.includes(r.source) ? r.source : 'manual', via: opt(r.via), also: Array.isArray(r.also) ? r.also.filter((x: unknown) => typeof x === 'string').slice(0, 8) : undefined, assumed: r.assumed === true ? true : undefined, reviewed: r.reviewed !== false, dir: r.dir === 'in' || r.dir === 'out' ? r.dir : undefined, note: opt(r.note), ref: opt(r.ref), person: opt(r.person), undoneOn: day(r.undoneOn) ? r.undoneOn : undefined, split, forBills, history: Array.isArray(r.history) ? r.history.filter((h: Any) => typeof h?.what === 'string' && Number.isFinite(h.at)) : undefined, createdAt: when(r.createdAt), updatedAt: when(r.updatedAt), deleted: r.deleted === true || undefined } as Txn;
}
function account(r: Any): Account | null {
  if (!id(r.id) || !paise(r.opening) || !day(r.openingDate) || !KINDS.includes(r.kind)) return null;
  return { ...r, id: r.id, name: str(r.name, 'Account'), kind: r.kind, opening: r.opening, openingDate: r.openingDate, institution: opt(r.institution), last4: opt(r.last4), digits: Array.isArray(r.digits) && r.digits.some((x: unknown) => typeof x === 'string' && /^\d{3,4}$/.test(x)) ? [...new Set(r.digits.filter((x: unknown) => typeof x === 'string' && /^\d{3,4}$/.test(x)))].slice(0, 12) : undefined, openedAt: Number.isSafeInteger(r.openedAt) ? r.openedAt : undefined, creditLimit: paise(r.creditLimit) ? r.creditLimit : undefined, minDue: paise(r.minDue) ? r.minDue : undefined, statementDay: within(r.statementDay, 1, 31), dueDay: within(r.dueDay, 1, 31), order: Number.isFinite(r.order) ? r.order : 0, archived: r.archived === true || undefined, updatedAt: when(r.updatedAt), deleted: r.deleted === true || undefined } as Account;
}
function category(r: Any): Category | null { return id(r.id) && typeof r.name === 'string' && r.name.trim() && (r.kind === 'expense' || r.kind === 'income') ? ({ ...r, updatedAt: when(r.updatedAt), deleted: r.deleted === true || undefined } as Category) : null; }
function rule(r: Any): Rule | null { return id(r.id) && typeof r.category === 'string' && r.category ? ({ ...r, updatedAt: when(r.updatedAt), deleted: r.deleted === true || undefined } as Rule) : null; }
function nospend(r: Any): NoSpendDay | null { return day(r.id) ? { id: r.id, updatedAt: when(r.updatedAt), deleted: r.deleted === true || undefined } : null; }
function person(r: Any): Person | null { return id(r.id) && typeof r.name === 'string' && r.name.trim() ? { id: r.id, name: r.name.trim().slice(0, 60), phone: typeof r.phone === 'string' && /^\d{11,15}$/.test(r.phone) ? r.phone : undefined, reminded: Number.isSafeInteger(r.reminded) ? r.reminded : undefined, updatedAt: when(r.updatedAt), deleted: r.deleted === true || undefined } : null; }
function waiting(r: Any): Candidate | null {
  if (!id(r.id) || !paise(r.amount) || r.amount <= 0 || !day(r.date) || !WANTS.includes(r.kind) || (r.accountId != null && !id(r.accountId))) return null;
  return { ...r, accountId: r.accountId ?? null, time: time(r.time), desc: str(r.desc, 'Payment'), category: str(r.category, 'Other'), method: METHODS.includes(r.method) ? r.method : 'Other', source: SOURCES.includes(r.source) ? r.source : 'paste', ref: opt(r.ref), ignore: Array.isArray(r.ignore) ? r.ignore : undefined, person: r.person === null ? null : opt(r.person), dup: 'none', sure: r.sure === true, createdAt: when(r.createdAt), updatedAt: when(r.updatedAt) } as Candidate;
}
const BY = { txns: txn, accounts: account, categories: category, rules: rule, nospend, people: person, queue: waiting };
export function cleanRow(table: keyof typeof BY, r: unknown) { return r && typeof r === 'object' && !Array.isArray(r) ? BY[table](r as Any) : null; }
