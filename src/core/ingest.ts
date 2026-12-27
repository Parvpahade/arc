/** One pipeline for every automatic source: pasted alerts, statements, bank emails, shared messages. */
import type { Account, Candidate, Person, Rule, Source, Txn } from './types';
import { billsFor, keyOf, people as booksOf, refundSplit, type PersonBook } from './split';
import { appName, findBank, parseAlert, sameBank } from './parser';
import { guessCategory } from './categories';
import { daysBetween, type Day } from './dates';
import { isCard, live } from './ledger';
import type { Paise } from './money';
import { uid } from './id';

export interface StatementRow { date: Day; desc: string; amount: Paise; dir: 'in' | 'out'; balance?: Paise; ref?: string }
export interface Ctx { accounts: Account[]; txns: Txn[]; rules: Rule[]; people?: Person[]; /** The account for payment apps that do not name one. */ upiAccount?: string }
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length > 2 && !/^(upi|the|and|bank|payment|ltd|pvt)$/.test(w)));
export const alike = (a: string, b: string) => { const x = words(a), y = words(b); if (!x.size || !y.size) return false; for (const w of x) for (const v of y) if (w === v || (w.length > 4 && v.length > 4 && (w.startsWith(v) || v.startsWith(w)))) return true; return false; };

/** Every last-digits number the user has confirmed for this account. */
export const digitsOf = (a: Account) => [a.last4, ...(a.digits ?? [])].filter((d): d is string => !!d);
export function matchAccount(ctx: Ctx, bank?: string, last4?: string, card?: boolean): { id: string | null; sure: boolean } {
  const pool = ctx.accounts.filter((a) => !a.deleted && !a.archived && a.kind !== 'cash');
  if (last4) {
    const hit = pool.filter((a) => digitsOf(a).some((d) => d === last4 || (last4.length === 3 && d.endsWith(last4)))); const other = (a: Account) => { const own = findBank(a.institution || a.name); return !!bank && !!own && !sameBank(own, bank); };
    // The same digits at another bank are a coincidence, never the same account.
    if (hit.length === 1 && !other(hit[0])) return { id: hit[0].id, sure: true };
    if (hit.length > 1) { const b = hit.filter((a) => sameBank(a.institution || a.name, bank)); if (b.length === 1) return { id: b[0].id, sure: true }; }
  }
  if (bank) {
    const b = pool.filter((a) => (sameBank(a.institution || a.name, bank) || sameBank(a.name, bank)) && (card === undefined || isCard(a) === card));
    // A different number saved on that account means the message is about some other account.
    const free = b.filter((a) => !last4 || !digitsOf(a).length);
    // Kotak and Kotak811 are one bank, but only a Kotak811 notice names the second.
    const own = bank === 'Kotak811' && free.length > 1 ? free.filter((a) => /811/.test(a.institution + ' ' + a.name)) : []; if (own.length === 1) return { id: own[0].id, sure: !last4 };
    if (free.length === 1) return { id: free[0].id, sure: !last4 || b.length === 1 };
  }
  return { id: null, sure: false };
}
/** Banks pad the same UPI reference with zeros in statements but not in messages. */
export const normRef = (r?: string) => (r ?? '').replace(/^0+/, '');
const refsOf = (t: Txn) => (t.ref ?? '').split(' ').map(normRef).filter((r) => r.length > 5);
/** True when an entry's reference (it can hold two after a join) includes this one. */
export const sameRef = (have?: string, ref?: string) => normRef(ref).length > 5 && (have ?? '').split(' ').some((r) => normRef(r) === normRef(ref));
const joinRefs = (a?: string, b?: string) => [...new Set([...(a ?? '').split(' '), b].filter(Boolean))].join(' ') || undefined;
const clearlyDifferent = (a?: string, b?: string) => { const x = normRef(a), y = normRef(b); return /^\d{9,}$/.test(x) && /^\d{9,}$/.test(y) && x.length === y.length && x !== y; };
const inflow = (t: Txn) => t.type === 'income' || t.type === 'refund' || ((t.type === 'settle' || t.type === 'adjust') && t.dir === 'in');

const plainWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim().split(' ').filter((w) => w.length > 1);
/** The friend who is settling up with this payment, if the user said so or if everything fits. */
export const payer = (c: Candidate): string | undefined => (c.kind !== 'income' && c.kind !== 'expense' ? undefined : c.person === undefined ? (c.friend?.sure ? c.friend.name : undefined) : c.person ?? undefined);
/** Looks for a friend with an open bill in this direction whose name or phone number is in the bank message. */
function friendFor(c: Candidate, books: PersonBook[], people: Person[]): Candidate['friend'] {
  const way = c.kind === 'income' ? 1 : -1; const cw = plainWords(c.desc), run = cw.join(''); const digits = (c.raw ?? '').replace(/[^\d]+/g, ' ');
  const hits = books.filter((b) => b.net * way > 0 || b.lines.some((l) => l.open * way > 0)).map((b) => {
    const fw = plainWords(b.name), phone = people.find((p) => p.id === b.key && !p.deleted)?.phone; const has = (a: string[], z: string[]) => a.length > 0 && a.every((w) => z.includes(w));
    return { b, rank: (phone && digits.includes(phone.slice(-10))) || has(fw, cw) || has(cw, fw) ? 2 : fw[0]?.length >= 4 && run.startsWith(fw[0]) ? 1 : 0 };
  }).filter((x) => x.rank).sort((a, z) => z.rank - a.rank); if (!hits.length) return undefined;
  const top = hits.filter((x) => x.rank === hits[0].rank); const v = c.amount * way; const fits = (b: PersonBook) => b.net === v || b.lines.some((l) => l.open === v); const best = top.find((x) => fits(x.b)) ?? top[0];
  return { name: best.b.name, sure: best.rank === 2 && top.length === 1 && fits(best.b) };
}
type Seen = { source: Source; via?: string; also?: string[]; date: Day; time?: string; desc: string; ref?: string };
const auto = (x: Seen) => x.source === 'sms' || x.source === 'email' || x.source === 'app';
const channel = (x: Seen) => (x.source === 'app' ? 'app:' + (x.via ?? '') : x.source);
const heard = (x: Seen) => [channel(x), ...(x.also ?? [])];
const minutes = (a: Seen, b: Seen) => (a.time && b.time ? Math.abs(Date.parse(`${a.date}T${a.time}:00Z`) - Date.parse(`${b.date}T${b.time}:00Z`)) / 60000 : Infinity);
const overlap = (a: Seen, b: Seen) => heard(a).some((x) => heard(b).includes(x));
/** One payment can be told three ways: the bank's app, an SMS and an email. The same amount from two different ways within half an hour is one payment. */
const twin = (a: Seen, b: Seen) => auto(a) && auto(b) && !overlap(a, b) && minutes(a, b) <= 30;
/** The same way telling the same thing again some minutes later may well be a second payment, so it is never dropped quietly. */
const again = (a: Seen, b: Seen) => auto(a) && auto(b) && overlap(a, b) && minutes(a, b) >= 2;
const noName = (d: string) => /^(?:Payment|Money received)$/.test(d);
/** Twins that name two different people, some minutes apart, are left for the user to judge. */
const sameStory = (a: Seen, b: Seen) => minutes(a, b) <= 5 || noName(a.desc) || noName(b.desc) || alike(a.desc, b.desc) || sameRef(a.ref, b.ref);
/** Two messages about one payment that are both still waiting become one. The one that names the account is kept. */
export function joinTwins(waiting: Candidate[], fresh: Candidate[]): { put: Candidate[]; del: string[]; gone: Map<string, string> } {
  const all = new Map(waiting.map((c) => [c.id, c])); const put = new Map<string, Candidate>(), del: string[] = [], gone = new Map<string, string>(); const vague = (c: Candidate) => !c.accountId || !!c.assumed; const others = (a: Candidate, b: Candidate) => !!a.bank && !!b.bank && !sameBank(a.bank, b.bank);
  for (const c of fresh) {
    const q = c.kind !== 'income' && c.kind !== 'expense' ? undefined : [...all.values()].filter((x) => x.kind === c.kind && x.amount === c.amount && !others(x, c) && twin(x, c) && sameStory(x, c) && (vague(x) || vague(c) || x.accountId === c.accountId) && !clearlyDifferent(x.ref, c.ref)).sort((a, b) => minutes(a, c) - minutes(b, c))[0];
    if (!q) { all.set(c.id, c); put.set(c.id, c); continue; }
    const [keep, drop] = (vague(q) && !vague(c)) || (!q.accountId && c.accountId) || (vague(q) === vague(c) && !q.certain && c.certain) ? [c, q] : [q, c]; const named = noName(keep.desc) && !noName(drop.desc);
    const one: Candidate = { ...keep, ref: keep.ref ?? drop.ref, last4: keep.last4 ?? drop.last4, ...(named ? { desc: drop.desc, category: drop.category } : {}), also: [...new Set([...(keep.also ?? []), ...heard(drop)])] };
    all.delete(drop.id); all.set(one.id, one); put.delete(drop.id); put.set(one.id, one); gone.set(drop.id, one.id); if (drop === q) del.push(q.id);
  }
  return { put: [...put.values()], del, gone };
}
/** What a repeat still adds to the saved entry: where else it was told, its reference, a name, and the real account if that one was only assumed. */
export function absorb(t: Txn, c: Candidate): Txn | null {
  if (!auto(t) || !auto(c)) return null; const also = heard(c).filter((x) => !heard(t).includes(x)); const ref = c.ref && !sameRef(t.ref, c.ref); const named = noName(t.desc) && !noName(c.desc); const right = t.assumed && !c.assumed && c.accountId;
  if (!also.length && !ref && !named && !right) return null;
  return { ...t, ...(also.length ? { also: [...(t.also ?? []), ...also] } : {}), ...(ref ? { ref: joinRefs(t.ref, c.ref) } : {}), ...(named ? { desc: c.desc } : {}), ...(right ? { accountId: c.accountId, assumed: undefined } : {}) };
}
/** Marks repeats, finds the other half of transfers, and links refunds and reversals. */
export function settleCandidates(list: Candidate[], ctx: Ctx): Candidate[] {
  const usedDup = new Set<string>(), usedPair = new Set<string>(), usedOrig = new Set(list.filter((c) => c.kind !== 'refund').map((c) => c.original).filter(Boolean)); const txns = ctx.txns.filter((t) => !t.deleted);
  // Looking up by amount first keeps a big statement quick against thousands of entries.
  const byAmount = new Map<Paise, Txn[]>(); for (const t of txns) { const l = byAmount.get(t.amount); if (l) l.push(t); else byAmount.set(t.amount, [t]); }
  const kept = new Map(txns.map((t) => [t.id, refsOf(t)])); const refs = (t: Txn) => kept.get(t.id)!;
  const seenRef = new Map<string, Candidate>(); const accs = new Map(ctx.accounts.map((a) => [a.id, a])); const card = (id: string | null) => isCard(accs.get(id ?? ''));
  // A reversed payment explains two statement rows: the money going out and the same money coming back.
  const slot = (c: Candidate, t: Txn) => (c.kind === 'reversal' && t.status === 'reversed' ? 'back:' : '') + t.id;
  // Two banks never tell about the same side of one payment. An account that was only assumed is judged by the app that told it.
  const bankOf = (x: Txn) => { const a = accs.get(x.accountId ?? ''); return x.assumed ? findBank(x.via ?? '') : a && (findBank(a.institution || a.name) ?? a.institution); };
  const others = (c: Candidate, t: Txn) => { if (t.type === 'transfer' || c.source === 'statement') return false; const b = bankOf(t); return !!c.bank && !!b && !sameBank(c.bank, b); };
  const rows = list.map((c0) => {
    const c: Candidate = { ...c0, dup: 'none', dupOf: undefined, pairWith: undefined, friend: undefined };
    const into = c.kind === 'income' || c.kind === 'refund' || c.kind === 'reversal' || (c.kind === 'transfer' && c.toAccountId != null && c.accountId == null);
    const mine = c.kind === 'transfer' && c.accountId == null ? c.toAccountId ?? null : c.accountId;
    const touches = (t: Txn) => {
      // A reversal is saved either as a refund, or as a mark on the payment it undid.
      if (c.kind === 'reversal') return (t.type === 'refund' || t.status === 'reversed') && (!mine || t.accountId === mine);
      if (c.kind === 'failed' && t.status === 'ok') return false;
      if (!mine) return t.type === 'transfer' || (inflow(t) === into && !others(c, t));
      if (t.type === 'transfer') return into ? t.toAccountId === mine : t.accountId === mine;
      return t.accountId === mine && inflow(t) === into;
    };
    return { c, into, mine, touches, same: byAmount.get(c.amount) ?? [], keep: c.ignore ?? [] };
  });
  // 1. Same reference and amount is the same payment, unless it is the other side of a transfer.
  for (const { c, into, mine, touches, same, keep } of rows) {
    if (keep.includes('dup') || normRef(c.ref).length <= 5) continue;
    const d = same.find((t) => !usedDup.has(slot(c, t)) && touches(t) && refs(t).includes(normRef(c.ref)));
    if (d) { usedDup.add(slot(c, d)); c.dup = 'exact'; c.dupOf = d.id; continue; }
    const k = `${normRef(c.ref)}|${c.amount}|${into}|${mine ?? ''}`;
    if (seenRef.has(k) && c.source !== 'statement') { c.dup = 'exact'; c.why = 'This message is in the list twice.'; } else seenRef.set(k, c);
  }
  // 2. Same account, amount and nearly the same day. Each saved entry can explain only one row, so two equal teas on one day both survive.
  // The best matches are taken first, so a row never takes the entry that belongs to another row.
  const near: { c: Candidate; t: Txn; rank: number; exact: boolean }[] = [];
  for (const { c, touches, same, keep } of rows) {
    if (c.dup !== 'none' || keep.includes('dup') || c.kind === 'failed') continue;
    for (const t of same) {
      if (usedDup.has(slot(c, t)) || t.status === 'failed' || !(touches(t) || ((c.assumed || t.assumed) && t.type === c.kind && !others(c, t) && twin(c, t)))) continue; const back = c.kind === 'reversal' && t.status === 'reversed'; const on = back ? t.undoneOn : t.date;
      if (!on) { if (t.date <= c.date && daysBetween(t.date, c.date) <= 90) near.push({ c, t, rank: 20, exact: false }); continue; }
      // Two statements of one account always give a payment the same day.
      const st = c.source === 'statement', ts = t.source === 'statement'; const gap = Math.abs(daysBetween(on, c.date)); if (gap > (st && ts && !back ? 0 : st || ts ? 3 : 1) || refs(t).some((r) => clearlyDifferent(r, c.ref))) continue;
      const like = alike(t.desc, c.desc), two = twin(c, t); near.push({ c, t, rank: two ? minutes(c, t) / 100 - 1 : (like ? 0 : 10) + gap, exact: two ? sameStory(c, t) : (!again(c, t) && !gap && (like || back || (st && ts && t.desc === c.desc))) });
    }
  }
  for (const { c, t, exact } of near.sort((a, b) => a.rank - b.rank)) if (c.dup === 'none' && !usedDup.has(slot(c, t))) { usedDup.add(slot(c, t)); c.dup = exact ? 'exact' : 'maybe'; c.dupOf = t.id; c.sure = false; }
  for (const { c, into, mine, same, keep } of rows) {
    if (c.dup !== 'none') continue; const sameRef = (t: Txn) => !!c.ref && refs(t).includes(normRef(c.ref));
    // 3. Money out of one of your accounts and into another within 2 days is probably your own transfer. Two different bank references mean it is not.
    if (!keep.includes('pair') && (c.kind === 'expense' || c.kind === 'income' || (c.kind === 'transfer' && (!c.accountId || !c.toAccountId))) && mine) {
      const p = same.filter((t) => !usedPair.has(t.id) && live(t) && !t.split && t.accountId && t.accountId !== mine && (into ? t.type === 'expense' : t.type === 'income') && !(into && card(t.accountId)) && Math.abs(daysBetween(t.date, c.date)) <= 2 && (sameRef(t) || !refs(t).some((r) => clearlyDifferent(r, c.ref))))
        .sort((a, b) => Number(sameRef(b)) - Number(sameRef(a)) || Math.abs(daysBetween(a.date, c.date)) - Math.abs(daysBetween(b.date, c.date)))[0];
      if (p) { usedPair.add(p.id); c.pairWith = p.id; c.sure = false; }
    }
    // 4. Refunds and reversals look for the purchase they undo.
    if ((c.kind === 'refund' || c.kind === 'reversal' || c.kind === 'failed') && !c.original) {
      const whole = c.kind !== 'refund'; const start = accs.get(mine ?? '')?.openingDate;
      const back = (whole ? same : txns).filter((t) => live(t) && (t.type === 'expense' || (whole && t.type === 'transfer')) && (!mine || t.accountId === mine) && t.date <= c.date && daysBetween(t.date, c.date) <= 90
        // One payment can be undone only once, and one from before the starting balance has nothing to give back.
        && (!whole || (!usedOrig.has(t.id) && !(start && t.date < start && c.date >= start)))
        && (c.kind !== 'failed' || sameRef(t) || (daysBetween(t.date, c.date) <= 3 && !refs(t).some((r) => clearlyDifferent(r, c.ref)))));
      const near = () => { const l = back.map((t) => ({ t, like: alike(t.desc, c.desc) })).filter((x) => x.t.amount === c.amount || (x.t.amount >= c.amount && x.like)); return l.sort((a, b) => Number(b.like) - Number(a.like) || (a.t.date < b.t.date ? 1 : -1))[0]?.t; }; const o = back.find(sameRef) ?? near();
      if (o) { c.original = o.id; if (whole) usedOrig.add(o.id); else c.category = o.category; }
      c.sure = false;
    }
  }
  // 5. A friend with an open bill who pays, or is paid, is settling up. That is not income and not spending.
  const open = rows.filter(({ c }) => c.dup === 'none' && !c.pairWith && (c.kind === 'income' || c.kind === 'expense'));
  if (open.length && txns.some((t) => t.split)) { const books = booksOf(txns), used = new Set<string>(); for (const { c } of open) { const f = friendFor(c, books, ctx.people ?? []); if (!f) continue; const k = keyOf(f.name) + c.amount; c.friend = f.sure && used.has(k) ? { ...f, sure: false } : f; if (f.sure) used.add(k); } }
  return rows.map((r) => r.c);
}
/** The shortcut "Arc Alerts" writes this line above each notification. */
const HEAD = /^\s*Arc bank app alert received from ([^\n]*?) at ([^\n]*)\n/;
export function readHead(text: string): { app: string; at?: Date; body: string } | null {
  const m = HEAD.exec(text); if (!m) return null; const t = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)$/.exec(m[2].trim()); const at = t ? new Date(`${t[1]}T${t[2]}:00`) : undefined;
  const x = /^(.*?)\s*\[([\w.-]*)\]$/.exec(m[1].trim()); const name = x ? x[1].trim() : m[1].trim(), known = appName(x?.[2] ?? '');
  // The app's code decides when its name is missing or does not say which bank it is.
  return { app: known && !findBank(name) ? known : name, at: at && !isNaN(+at) ? at : undefined, body: text.slice(m[0].length).trim() };
}
export function fromAlert(text: string, source: Source, ctx: Ctx, received?: Date): { ok: true; c: Candidate } | { ok: false; why: string } {
  const head = readHead(text); if (head) { text = head.body; source = 'app'; received = head.at ?? received; }
  const r = parseAlert(text, received); if (!r.ok) return r; const a = r.alert;
  // A notification shows up the moment the money moves, so the day it came is the day of the payment. The app itself says which bank it is.
  if (head) { a.bank = findBank(head.app) ?? a.bank; if (received) a.dateFound = true; }
  const usual = head && head.app && !a.bank && !a.last4 ? ctx.accounts.find((x) => x.id === ctx.upiAccount && !x.deleted && !x.archived) : undefined;
  const found = usual ? { id: usual.id, sure: true } : matchAccount(ctx, a.bank, a.last4, a.isCard ? true : /debit card/i.test(text) ? false : a.kind === 'repayment' ? true : undefined);
  // One bank, both an account and a credit card there, and a notification with no digits. A card notice says card. Money from a person, UPI and "paid to" belong to the bank account. A later SMS or email with the digits corrects it.
  const plain = head && a.bank && !a.last4 && !found.id && !a.isCard && !/\bcard\b|\bspent\b/i.test(text) && ((a.kind === 'income' && /\bfrom\s+(?!you\b|your\b)[A-Za-z]|\b(?:paid|sent) you\b/i.test(text)) || /\bupi\b|\ba\/?c\b|\baccount\b|\b(?:neft|imps)\b/i.test(text) || (a.kind === 'expense' && /\b(?:paid|sent|transferred)\b.*\bto\b/i.test(text))) ? matchAccount(ctx, a.bank, undefined, false) : undefined;
  const acc = plain?.id ? plain : found; const guessed = !!usual || !!plain?.id;
  // The Sheet writes down when a message came, so a text or email without a date is still dated.
  const dated = a.dateFound || (!!received && source !== 'paste');
  const now = Date.now(); const cash = ctx.accounts.filter((x) => x.kind === 'cash' && !x.deleted && !x.archived);
  const into = a.kind === 'income' || a.kind === 'refund' || a.kind === 'reversal';
  const g = guessCategory(a.merchant || text, a.kind === 'income' ? 'income' : 'expense', ctx.rules);
  const c: Candidate = {
    id: uid(), source, ...(head?.app ? { via: head.app } : {}), ...(guessed ? { assumed: true } : {}), raw: text.slice(0, 1500), kind: a.kind === 'atm' ? (cash.length ? 'transfer' : 'expense') : a.kind === 'repayment' ? 'transfer' : a.kind, amount: a.amount, date: a.date, time: a.time ?? (received ? `${String(received.getHours()).padStart(2, '0')}:${String(received.getMinutes()).padStart(2, '0')}` : undefined),
    desc: a.merchant || (into ? 'Money received' : 'Payment'), category: a.kind === 'atm' ? 'Cash Withdrawal' : g.category, method: a.method, ref: a.ref, bank: a.bank, last4: a.last4, balance: a.balance,
    accountId: a.kind === 'repayment' ? null : acc.id, toAccountId: a.kind === 'atm' && cash.length === 1 ? cash[0].id : a.kind === 'repayment' ? acc.id ?? undefined : undefined,
    dup: 'none', certain: acc.sure && dated && !(head && a.twoWays) && (a.kind === 'expense' || a.kind === 'income') && ((a.clear && !/^(?:Payment|Money received)$/.test(a.merchant)) || !!a.last4 || !!head), sure: a.clear && acc.sure && a.dateFound && !(head && a.twoWays) && g.known && (a.kind !== 'atm' || cash.length === 1), createdAt: now, updatedAt: now,
  };
  // Your own cash put into the bank is not new income.
  if (a.kind === 'income' && cash.length === 1 && acc.id && /\bcash dep(?:osit(?:ed)?)?\b|\bdeposited in cash\b/i.test(text)) { c.kind = 'transfer'; c.accountId = cash[0].id; c.toAccountId = acc.id; c.category = 'Transfer'; c.method = 'Cash'; c.sure = false; c.certain = false; }
  if (!acc.id) c.why = head && !head.app && !a.bank ? 'The iPhone did not say which app this came from. Pick the account.' : 'Pick the account this belongs to.'; else if (head && a.twoWays) c.why = 'Check if this money came in or went out.'; else if (!dated) c.why = 'No date in the message, so today is used.'; else if (a.kind === 'repayment') c.why = 'Pick the bank account that paid the card.';
  // What happened earlier on the day the starting balance was typed is probably in that balance already.
  const to = ctx.accounts.find((x) => x.id === acc.id); if (to?.openedAt && received && source !== 'paste' && c.date === to.openingDate && +received < to.openedAt - 60000) { c.sure = false; c.certain = false; c.why = `This came before you typed the starting balance of ${to.name}. Save it only if that balance did not include it.`; }
  return { ok: true, c };
}
export function fromRow(row: StatementRow, account: Account, ctx: Ctx, others: Account[]): Candidate {
  const now = Date.now(); const d = row.desc; const into = row.dir === 'in'; const card = isCard(account); const cash = others.filter((x) => x.kind === 'cash');
  let kind: Candidate['kind'] = into ? 'income' : 'expense'; let accountId: string | null = account.id; let toAccountId: string | undefined;
  if (into && /\brefund\b/i.test(d)) kind = 'refund';
  else if (/\b(reversal|reversed|rev[- ]upi|upi[- ]rev\w*)\b/i.test(d) && into) kind = 'reversal';
  else if (into && card) { if (/\b(payment|received|autopay|bppy|neft|imps|billdesk|cc ?payment|thank you)\b/i.test(d)) { kind = 'transfer'; accountId = null; toAccountId = account.id; } else kind = 'refund'; }
  else if (!into && !card && !/\b(charges?|chrgs?|chgs?|fees?|gst|amc)\b/i.test(d) && /\b(atm|nwd|eaw|atw|cash w(ith)?d(rawa)?l?|atl)\b/i.test(d) && cash.length === 1) { kind = 'transfer'; toAccountId = cash[0].id; }
  else if (into && !card && /\b(cash dep(osit)?|cdm|by cash)\b/i.test(d) && cash.length === 1) { kind = 'transfer'; accountId = cash[0].id; toAccountId = account.id; }
  const nice = rowName(d); const g = guessCategory(nice + ' ' + d, kind === 'income' ? 'income' : 'expense', ctx.rules); const own = guessCategory(nice, kind === 'income' ? 'income' : 'expense', ctx.rules);
  return { id: uid(), source: 'statement', raw: d, kind, amount: row.amount, date: row.date, desc: nice, category: own.known ? own.category : g.category, method: card ? 'Credit card' : /\bupi\b/i.test(d) ? 'UPI' : /\b(atm|nwd|atw|eaw)\b/i.test(d) ? 'ATM' : /\b(neft|imps|rtgs|tpt|ib)\b/i.test(d) ? 'Bank transfer' : /\b(pos|ecom|debit card|pcd)\b/i.test(d) ? 'Debit card' : /\b(ach|nach|emi|si)\b/i.test(d) ? 'Auto debit' : 'Other', ref: row.ref, balance: row.balance, accountId, toAccountId, dup: 'none', sure: false, createdAt: now, updatedAt: now };
}
/** "UPI-SWIGGY LTD-swiggy@ybl-HDFC0000-4021..." to "Swiggy". */
export function rowName(d: string): string {
  const s = d.replace(/\s+/g, ' ').trim(); let n = s;
  const parts = s.split(/[-/|]/).map((x) => x.trim()).filter(Boolean);
  if (/^(upi|imps|neft|rtgs|pos|ach|nach|mb|ib|recd|sent)\b/i.test(s) && parts.length > 1) n = parts.slice(1).find((p) => /[A-Za-z]{3}/.test(p) && !/@/.test(p) && !/^(upi|p2m|p2a|dr|cr|imps|neft|payment|[A-Z]{4}0\w{6})$/i.test(p) && !/^[xX*\d]+$/.test(p)) ?? s;
  else n = s.replace(/^(pos|ecom|atm|nwd|eaw|atw)[-\s]*(?:\d[\dxX*]*)?[-\s]*/i, '');
  n = n.replace(/\b\d{6,}\b/g, '').replace(/[xX*]{4,}\d*/g, '').replace(/\s+/g, ' ').replace(/^[\s\-:/]+|[\s\-:/]+$/g, '').slice(0, 48) || s.slice(0, 48);
  return n === n.toUpperCase() || n === n.toLowerCase() ? n.toLowerCase().replace(/(^|[\s.&-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : n;
}
/** Turns an accepted candidate into ledger changes. Throws a plain message when something is missing. */
export function acceptCandidate(c: Candidate, ctx: Ctx): Txn[] {
  const now = Date.now(); const find = (id?: string) => ctx.txns.find((t) => t.id === id && !t.deleted);
  const hist = (t: Txn, what: string): Txn => ({ ...t, updatedAt: now, history: [...(t.history ?? []), { at: now, what }] });
  const base = { status: 'ok' as const, amount: c.amount, date: c.date, time: c.time, desc: c.desc.trim() || 'Payment', category: c.category, method: c.method, ref: c.ref, source: c.source, ...(c.via ? { via: c.via } : {}), ...(c.also?.length ? { also: c.also } : {}), ...(c.assumed ? { assumed: true } : {}), reviewed: !c.guessed, createdAt: now, updatedAt: now };
  if (c.kind === 'reversal' || c.kind === 'failed') {
    const o = find(c.original);
    if (o && !live(o)) throw new Error('That payment is already marked as failed or reversed.');
    if (o) return [{ ...hist(o, c.kind === 'failed' ? 'Marked as failed. It no longer counts.' : 'Marked as reversed by the bank. It no longer counts.'), status: c.kind === 'failed' ? 'failed' : 'reversed', undoneOn: c.date, ref: joinRefs(o.ref, c.ref) }];
    if (c.kind === 'failed') return [{ id: c.id, type: 'expense', ...base, accountId: c.accountId ?? ctx.accounts.find((a) => !a.deleted)?.id ?? null, status: 'failed' }];
    if (!c.accountId) throw new Error('Pick the account first.');
    return [{ id: c.id, type: 'refund', ...base, accountId: c.accountId }];
  }
  const pair = find(c.pairWith);
  if (pair && live(pair)) {
    const mine = c.accountId ?? c.toAccountId; if (!mine) throw new Error('Pick the account first.');
    const into = c.kind === 'income' || (c.kind === 'transfer' && !c.accountId);
    // The one day kept must fall on the right side of both starting balances.
    const after = (id: string | null, d: Day) => d >= (ctx.accounts.find((a) => a.id === id)?.openingDate ?? ''); const fits = (d: Day) => after(pair.accountId, d) === after(pair.accountId, pair.date) && after(mine, d) === after(mine, c.date); const date = !fits(pair.date) && fits(c.date) ? c.date : pair.date;
    return [{ ...hist(pair, 'Joined with a matching entry and changed to a transfer between your accounts.'), type: 'transfer', accountId: into ? pair.accountId : mine, toAccountId: into ? mine : pair.accountId!, category: 'Transfer', date, ref: joinRefs(pair.ref, c.ref) }];
  }
  if (c.kind === 'transfer') {
    if (!c.accountId || !c.toAccountId) throw new Error('Pick both accounts for this transfer.');
    if (c.accountId === c.toAccountId) throw new Error('Pick two different accounts.');
    return [{ id: c.id, type: 'transfer', ...base, category: 'Transfer', accountId: c.accountId, toAccountId: c.toAccountId }];
  }
  if (!c.accountId) throw new Error('Pick the account first.');
  const who = payer(c); if (who) { const into = c.kind === 'income'; const b = booksOf(ctx.txns).find((x) => x.key === keyOf(who)); return [{ id: c.id, type: 'settle', ...base, desc: into ? `${who} paid me back` : `Paid back ${who}`, category: 'Settlement', note: keyOf(base.desc) === keyOf(who) ? undefined : `Name in the bank message: ${base.desc}`, dir: into ? 'in' : 'out', person: who, accountId: c.accountId, forBills: billsFor(b, into ? c.amount : -c.amount) }]; }
  const bill = c.kind === 'refund' ? find(c.original) : undefined; return [{ id: c.id, type: c.kind, ...base, accountId: c.accountId, ...(bill ? { refundOf: bill.id, split: live(bill) ? refundSplit(bill, c.amount) : undefined } : {}) }];
}

const fromBank = (c: Candidate) => c.source === 'sms' || c.source === 'email' || c.source === 'app';
/** What may be saved without asking. The account, amount and direction are certain. If something smaller is not, the entry is saved and marked to check, because a payment stuck in a list looks like one that never came. */
export function saveable(c: Candidate, txns: Txn[]): Candidate | null {
  if (!fromBank(c) || c.dup === 'exact' || !(c.sure || c.certain) || (c.friend && !c.friend.sure && c.person === undefined)) return null;
  // Anybody can send a text, so it must name a bank or an account.
  if (c.source === 'sms' && !c.bank && !c.last4) return null;
  let r: Candidate = c.sure ? c : { ...c, guessed: true };
  // The same way telling the same amount again some minutes later is a second payment: a bank does not report one payment twice.
  if (c.dup === 'maybe') { const t = txns.find((x) => x.id === c.dupOf); if (!t || c.source === 'email' || !again(c, t)) return null; r = { ...r, dup: 'none', dupOf: undefined, ignore: [...(c.ignore ?? []), 'dup'], guessed: true }; }
  // Two of your accounts with the same bank reference are one transfer. Without that proof both sides are saved as they were told, so both balances are right, and the entry offers to join them.
  if (c.pairWith && !sameRef(txns.find((x) => x.id === c.pairWith)?.ref, c.ref)) r = { ...r, pairWith: undefined, ignore: [...(r.ignore ?? []), 'pair'], guessed: true };
  return r;
}
/** Reads a waiting message once more, after an account was added or corrected. What the user changed on it is kept. */
export function reread(c: Candidate, ctx: Ctx): Candidate | null {
  if (!fromBank(c) || !c.raw || c.sure || c.certain) return null; const at = new Date(`${c.date}T${c.time ?? '12:00'}:00`);
  const r = fromAlert(c.source === 'app' ? `Arc bank app alert received from ${c.via ?? ''} at ${c.date} ${c.time ?? '12:00'}\n${c.raw}` : c.raw, c.source, ctx, at);
  if (!r.ok || !(r.c.sure || r.c.certain) || r.c.kind !== c.kind || (c.accountId && c.accountId !== r.c.accountId)) return null;
  return { ...r.c, id: c.id, createdAt: c.createdAt, desc: c.desc, category: c.category, date: c.date, time: c.time, also: c.also, ignore: c.ignore, person: c.person };
}
export interface Asks { bank: string; last4: string; card: boolean; debit: boolean; n: number; accounts: Account[] }
/** Digits a bank writes that belong to no account in Arc yet. The user is asked once and Arc never decides that by itself. */
export function unknownDigits(queue: Candidate[], accounts: Account[]): Asks[] {
  const m = new Map<string, Asks>();
  for (const c of queue) {
    if (!fromBank(c) || c.accountId || !c.last4 || !c.bank || (c.kind === 'transfer' && c.method !== 'ATM')) continue; const k = `${c.bank}|${c.last4}`; const have = m.get(k); if (have) { have.n++; continue; }
    const debit = c.method === 'Debit card' || (c.method === 'ATM' && /\bcard\b/i.test(c.raw ?? '')) || /debit card|\bblock dc\b/i.test(c.raw ?? ''), card = c.method === 'Credit card';
    const own = accounts.filter((a) => !a.deleted && !a.archived && a.kind !== 'cash' && (sameBank(a.institution || a.name, c.bank) || sameBank(a.name, c.bank)) && isCard(a) === card); m.set(k, { bank: c.bank, last4: c.last4, card, debit, n: 1, accounts: own });
  }
  return [...m.values()];
}
/** The other side of a move between two of the user's own accounts, when both sides were saved as separate payments. */
export function otherHalf(t: Txn, txns: Txn[]): Txn | undefined {
  if (!live(t) || t.split || !t.accountId || !auto(t) || (t.type !== 'expense' && t.type !== 'income')) return undefined; const want = t.type === 'expense' ? 'income' : 'expense';
  return txns.filter((x) => live(x) && !x.split && x.type === want && x.amount === t.amount && x.accountId && x.accountId !== t.accountId && auto(x) && Math.abs(daysBetween(x.date, t.date)) <= 2 && !clearlyDifferent(x.ref, t.ref)).sort((a, b) => minutes(a, t) - minutes(b, t))[0];
}
export function joinHalves(t: Txn, o: Txn): { id: string; x: Partial<Txn>; what: string }[] {
  const [out, into] = t.type === 'expense' ? [t, o] : [o, t];
  return [{ id: out.id, x: { type: 'transfer', toAccountId: into.accountId!, category: 'Transfer', ref: joinRefs(out.ref, into.ref), reviewed: true }, what: 'Joined with the matching entry as a transfer between your accounts.' }, { id: into.id, x: { deleted: true }, what: 'Joined into the matching transfer.' }];
}
