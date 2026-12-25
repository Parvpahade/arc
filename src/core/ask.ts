/** Ask Arc: answers from the real ledger, on the phone. Every figure is added up here, never guessed. */
import type { Account, Budget, Category, Method, Rule, Txn, TxnType } from './types';
import { gauge } from './budget';
import { addDays, addMonths, fromDay, inRange, monthOf, monthRange, niceDay, parseDate, presetRange, previousRange, shortDay, today, type Day, type Range } from './dates';
import { byCategory, cardDues, friends, incomeOf, isCard, live, owedOn, position, spendOf, totals } from './ledger';
import { fmt, parseAmount, type Paise } from './money';
import { guessCategory } from './categories';
export interface Book { accounts: Account[]; txns: Txn[]; categories: Category[]; rules: Rule[]; budget?: Budget; now?: Day }
export interface Draft { type: TxnType; amount: Paise; accountId: string | null; toAccountId?: string; desc: string; category: string; method: Method; date: Day }
export interface Answer { text: string; txns?: string[]; draft?: Draft; understood: boolean }
const say = (text: string, txns?: Txn[]): Answer => ({ text, txns: txns?.slice(0, 8).map((t) => t.id), understood: true });
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function findRange(q: string, now: Day): Range | null {
  if (/\b(day before yesterday|parso)\b/.test(q)) { const d = addDays(now, -2); return { from: d, to: d, label: 'the day before yesterday' }; }
  if (/\b(yesterday|kal)\b/.test(q)) return presetRange('yesterday', now);
  if (/\b(today|aaj|todays|today's)\b/.test(q)) return presetRange('today', now);
  if (/\b(last|previous|pichh?le|past)\s+(week|hafte|hafta)\b/.test(q)) { const w = presetRange('week', now); return { from: addDays(w.from, -7), to: addDays(w.from, -1), label: 'last week' }; }
  if (/\b(this|is)\s+(week|hafte|hafta)\b/.test(q)) return presetRange('week', now);
  if (/\b(last|previous|pichh?le|past)\s+(month|mahine|mahina)\b/.test(q)) return presetRange('lastMonth', now);
  if (/\b(this|is|current)\s+(month|mahine|mahina)\b|\bmonthly\b/.test(q)) return presetRange('month', now);
  if (/\b(this|is)\s+(year|saal)\b/.test(q)) return presetRange('year', now);
  if (/\b(last|previous|pichh?le)\s+(year|saal)\b/.test(q)) { const y = Number(now.slice(0, 4)) - 1; return { from: `${y}-01-01`, to: `${y}-12-31`, label: `in ${y}` }; }
  const D = String.raw`(\d{1,2}(?:st|nd|rd|th)?(?:\s+(?:${MONTHS.map((x) => `${x}|${x.slice(0, 3)}`).join('|')}|sept)\b)?(?:\s+\d{4})?|\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?)`;
  const two = new RegExp(String.raw`\b(?:between|from)\s+${D}\s+(?:and|to|till|until)\s+${D}(?=$|[^\w])`).exec(q);
  if (two) { const to = parseDate(two[2], now); const from = to && parseDate(/[a-z]{3}|[-/]/.test(two[1].replace(/(st|nd|rd|th)$/, '')) ? two[1] : `${parseInt(two[1])}/${to.slice(5, 7)}/${to.slice(0, 4)}`, now); if (from && to && from <= to) return { from, to, label: `from ${shortDay(from)} to ${shortDay(to)}` }; }
  let m = /\b(?:last|past|pichh?le)\s+(\d{1,3})\s+(day|din|week|month|mahine)/.exec(q);
  if (m) { const n = +m[1]; if (/^m/.test(m[2])) return { from: `${addMonths(monthOf(now), -(n - 1))}-01`, to: now, label: `the last ${n} months` }; const days = m[2] === 'week' ? n * 7 : n; return { from: addDays(now, -(days - 1)), to: now, label: `the last ${n} ${m[2] === 'week' ? 'weeks' : 'days'}` }; }
  if (/\b(all time|overall|ever|total till now|so far|ab tak)\b/.test(q)) return presetRange('all', now);
  m = new RegExp(`\\b(${MONTHS.map((x) => (x === 'may' ? '(?:in|for|of|during) may' : `${x}|${x.slice(0, 3)}`)).join('|')}|sept)\\b(?:\\s+(\\d{4}))?`).exec(q);
  if (m && !/\b\d{1,2}(st|nd|rd|th)?\s+$/.test(q.slice(0, m.index)) && !/^\s+\d{1,2}\b(?!\d)/.test(q.slice(m.index + m[1].length))) {
    const i = MONTHS.findIndex((x) => m![1].replace(/^(in|for|of|during) /, '').startsWith(x.slice(0, 3))); const y = m[2] ? +m[2] : Number(now.slice(0, 4)) - (i + 1 > Number(now.slice(5, 7)) ? 1 : 0);
    return monthRange(`${y}-${String(i + 1).padStart(2, '0')}`);
  }
  m = /\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?!\d|:)|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}(?:\s+\d{4})?|\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?)\b/.exec(q);
  if (m) { const d = parseDate(m[1], now); if (d) return { from: d, to: d, label: niceDay(d, now) }; }
  return null;
}
/** Which of the user's accounts a sentence names. The longest name wins, and each word is used once. */
export function findAccounts(q: string, accounts: Account[]): { a: Account; i: number }[] {
  const hits: { a: Account; i: number; n: number }[] = [];
  for (const a of accounts) {
    if (a.deleted || a.archived) continue; const names = [a.name, a.institution ?? ''].map((s) => s.toLowerCase().trim()).filter(Boolean);
    const short = names.map((n) => n.replace(/\b(bank|account|savings?|current|credit|card|mahindra|ltd|my|the|a\/c)\b/g, ' ').replace(/\s+/g, ' ').trim()).filter((s) => s.length > 1);
    let best: { i: number; n: number } | null = null;
    for (const n of [...names, ...short, ...(a.kind === 'cash' ? ['cash', 'nakad'] : [])]) { const m = new RegExp(`(^|[^a-z0-9])${esc(n)}(?![a-z0-9])`).exec(q); if (m && (!best || n.length > best.n)) best = { i: m.index + m[1].length, n: n.length }; }
    if (a.last4 && q.includes(a.last4)) best = { i: q.indexOf(a.last4), n: 20 };
    if (best) hits.push({ a, ...best });
  }
  const card = /\b(credit card|card|cc)\b/.test(q); const out: typeof hits = [];
  // "HDFC card" means the card, "card bill from HDFC" means the bank account.
  const asCard = (h: { i: number; n: number }) => /^\s*(bank\s+)?(credit\s+)?(card|cc)\b/.test(q.slice(h.i + h.n));
  for (const h of hits.sort((x, y) => y.n - x.n || Number(isCard(y.a) === asCard(y)) - Number(isCard(x.a) === asCard(x)))) if (!out.some((o) => h.i < o.i + o.n && o.i < h.i + h.n)) out.push(h);
  if (card && !out.some((h) => isCard(h.a))) { const cards = accounts.filter((a) => isCard(a) && !a.deleted && !a.archived); if (cards.length === 1) { const i = q.search(/\b(credit card|card|cc)\b/); out.push({ a: cards[0], i, n: 4 }); } }
  return out.sort((x, y) => x.i - y.i).map(({ a, i }) => ({ a, i }));
}
const AMT = /(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|hazaa?r|lakhs?|lacs?|crores?|cr)?\b(?!\s*(?:days?|din|weeks?|months?|mahine|th|st|nd|rd|am|pm|:|\/|-\d|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b))/gi;
const AFTER_MONTH = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*$/;
function amounts(q: string, accounts: Account[]) {
  const out: { p: Paise; i: number; len: number }[] = []; let m; AMT.lastIndex = 0;
  while ((m = AMT.exec(q))) { if (accounts.some((a) => a.last4 === m![1]) && !/₹|rs|inr/i.test(m[0])) continue; if (/^\d{1,2}$/.test(m[0].trim()) && AFTER_MONTH.test(q.slice(0, m.index))) continue; const p = parseAmount(m[1] + (m[2] ?? '')); if (p) out.push({ p, i: m.index, len: m[0].length }); }
  return out;
}
const QUESTION = /\?|\b(how|what|where|which|when|show|find|list|tell|did i|do i|can i|am i|compare|kitna|kitne|kitni|kahan|kaha|kya|batao|dikhao|total|summary|afford)\b/;
/** "I spent 250 on lunch", "Received 2000 in Kotak", "chai pe 20 kharch", "Transfer 1500 from HDFC to Kotak". */
export function readEntry(raw: string, b: Book): Answer | null {
  const now = b.now ?? today(); const q = raw.toLowerCase().trim(); const usable = b.accounts.filter((a) => !a.deleted && !a.archived);
  if (QUESTION.test(q)) return null;
  const am = amounts(q, usable); if (!am.length) return null;
  const isTransfer = /\b(transfer(?:red)?|moved?|withdr[ae]w|withdrawn|withdrawal|deposit(?:ed)?|paid (?:my |the )?(?:credit )?card|(?:credit )?card bill|nikal[ae]?|jama)\b/.test(q);
  const isIncome = /\b(received|recieved|got|earned|credited|mila|mile|mili|aaya|aaye|aayi|salary|income|gave me|sent me|diye mujhe|ne\b.*\b(?:diye|diya|di|bheje|bheja))\b/.test(q) && !/\bi (?:have )?(?:spent|paid|bought)\b/.test(q);
  const isRefund = /\brefund/.test(q); const isSpend = /\b(spent|spend|paid|pay|bought|buy|purchased?|kharcha?|kharch|liya|diya|diye|ordered|gave|cost|expense|add)\b/.test(q) || /\b(pe|par|on|for|at)\b/.test(q) || am.length === 1;
  if (!isTransfer && !isIncome && !isSpend && !isRefund) return null;
  if (am.length > 1) return { text: 'I see more than one amount there. Send one payment at a time, for example "250 on lunch from cash".', understood: true };
  const amt = am[0]; const accs = findAccounts(q, usable); let date = now; const r = findRange(q.slice(0, amt.i) + ' ' + q.slice(amt.i + amt.len), now); if (r && r.from === r.to) date = r.from; if (date > now) date = now;
  const cash = usable.find((a) => a.kind === 'cash'); const cards = usable.filter(isCard); const banks = usable.filter((a) => !isCard(a) && a.kind !== 'cash');
  const mk = (d: Partial<Draft>): Draft => ({ type: 'expense', amount: amt.p, accountId: null, desc: '', category: 'Other', method: 'Other', date, ...d });
  if (isTransfer && !isRefund) {
    let from: Account | undefined, to: Account | undefined; const pos = (w: RegExp) => q.search(w); const f = pos(/\b(from|se)\b/), t = pos(/\b(to|into|in|towards)\b/);
    if (/withdr|nikal/.test(q)) { from = accs.find((x) => x.a.kind !== 'cash')?.a ?? (banks.length === 1 ? banks[0] : undefined); to = cash; }
    else if (/deposit|jama/.test(q)) { from = cash; to = accs.find((x) => x.a.kind !== 'cash')?.a ?? (banks.length === 1 ? banks[0] : undefined); }
    else if (/card/.test(q) && cards.length && !(accs.filter((x) => !isCard(x.a)).length > 1)) { to = accs.find((x) => isCard(x.a))?.a ?? (cards.length === 1 ? cards[0] : undefined); from = accs.find((x) => !isCard(x.a))?.a; }
    else if (accs.length >= 2) { const [x, y] = accs; const swap = f > -1 && t > -1 ? t < f && !/\bse\b/.test(q) : f > -1 && f > x.i && f < y.i && !/\bse\b/.test(q); from = swap ? y.a : x.a; to = swap ? x.a : y.a; }
    else if (accs.length === 1) { if (t > -1 && t < accs[0].i && !(f > -1 && f < accs[0].i && f > t)) to = accs[0].a; else from = accs[0].a; }
    const d = mk({ type: 'transfer', accountId: from?.id ?? null, toAccountId: to?.id, category: 'Transfer', desc: isCard(to) ? 'Card repayment' : to?.kind === 'cash' ? 'Cash withdrawal' : from?.kind === 'cash' ? 'Cash deposit' : 'Transfer', method: to?.kind === 'cash' ? 'ATM' : from?.kind === 'cash' ? 'Cash' : 'Bank transfer' });
    return { understood: true, draft: d, text: from && to ? `Move ${fmt(amt.p)} from ${from.name} to ${to.name}? This will not count as spending.` : `Moving ${fmt(amt.p)}. Pick ${from ? 'where it goes' : to ? 'where it comes from' : 'both accounts'} and save.` };
  }
  const type: TxnType = isRefund ? 'refund' : isIncome ? 'income' : 'expense';
  let what = (q.slice(0, amt.i) + ' ' + q.slice(amt.i + amt.len)).replace(/[₹.,!]/g, ' ');
  for (const { a } of accs) for (const n of [a.name, a.institution ?? '', a.name.split(' ')[0], a.last4 ?? '']) if (n.length > 1) what = what.replace(new RegExp(`(^|\\s)${esc(n.toLowerCase())}(?=\\s|$)`, 'g'), ' ');
  what = what.replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\b/g, ' ').replace(/\b(i|have|spent|spend|paid|pay|bought|buy|purchased?|received|recieved|got|earned|credited|for|on|at|in|into|to|from|via|using|use|with|by|my|the|a|an|of|and|was|is|today|yesterday|day before|kal|aaj|parso|rupees?|rs|inr|kharcha?|kiya|kiye|kar|diya|diye|liya|pe|par|ka|ke|ki|ko|ne|se|me|mein|mai|maine|mila|mile|mili|aaya|aaye|aayi|upi|gpay|google pay|phonepe|paytm|cash|nakad|credit|debit|card|account|bank|refund(?:ed)?|add|expense|income|gave|sent|worth|cost|just|now|this|morning|evening|night|january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec|\d{1,2}(?:st|nd|rd|th))\b/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-:]+/, '').trim();
  const acc = accs[0]?.a ?? (/\b(cash|nakad)\b/.test(q) ? cash : /\bcard\b/.test(q) && !/debit/.test(q) && cards.length === 1 ? cards[0] : /\b(upi|gpay|google pay|phonepe|paytm)\b/.test(q) && banks.length === 1 ? banks[0] : usable.length === 1 ? usable[0] : undefined);
  const g = guessCategory(what || q, type === 'income' ? 'income' : 'expense', b.rules); const custom = b.categories.find((c) => !c.deleted && c.custom && new RegExp(`\\b${esc(c.name.toLowerCase())}\\b`).test(q));
  const desc = what ? what[0].toUpperCase() + what.slice(1, 60) : type === 'income' ? 'Money received' : type === 'refund' ? 'Refund' : 'Expense';
  const method: Method = isCard(acc) ? 'Credit card' : acc?.kind === 'cash' ? 'Cash' : /\bdebit card\b/.test(q) ? 'Debit card' : acc ? 'UPI' : 'Other';
  const d = mk({ type, accountId: acc?.id ?? null, desc, category: custom?.name ?? g.category, method });
  const verb = type === 'income' ? 'Add income of' : type === 'refund' ? 'Add a refund of' : 'Add expense of';
  return { understood: true, draft: d, text: `${verb} ${fmt(amt.p)}, ${desc}, under ${d.category}${acc ? `, ${type === 'expense' ? 'from' : 'to'} ${acc.name}` : ''}${date !== now ? `, on ${niceDay(date, now)}` : ''}?${acc ? '' : ' Pick the account and save.'}` };
}
const SYN: [string, RegExp][] = [['Food', /\b(food|restaurants?|eating out|khana|khane|lunch|dinner|breakfast|swiggy|zomato)\b/], ['Groceries', /\b(grocer\w*|kirana|ration)\b/], ['Transport', /\b(transport|cabs?|autos?|commute|uber|ola)\b/], ['Fuel', /\b(fuel|petrol|diesel)\b/], ['Shopping', /\b(shopping|clothes)\b/], ['Entertainment', /\b(entertainment|movies?|games?)\b/], ['Education', /\b(education|college|fees|books)\b/], ['Bills', /\b(bills?|recharge|electricity)\b/], ['Rent', /\brent\b/], ['Health', /\b(health|medical|medicines?|doctor|gym)\b/], ['Subscriptions', /\bsubscriptions?\b/], ['Travel', /\b(travel|trips?|flights?|trains?)\b/], ['Personal', /\bpersonal\b/], ['Bank Charges', /\b(bank charges?|fees and charges)\b/]];
const METHODS: [Method, RegExp][] = [['UPI', /\b(upi|gpay|google pay|phonepe)\b/], ['Debit card', /\bdebit card\b/], ['Credit card', /\bcredit card\b/], ['ATM', /\batm\b/]];
const owes = (v: Paise) => (v > 0 ? `${fmt(v)} extra paid` : `${fmt(-v || 0)} owed`);
const pct = (a: number, b: number) => Math.round((a / b) * 100);
const inLabel = (r: Range) => (/^the last /.test(r.label) ? 'in ' + r.label : /^(today|yesterday)$/i.test(r.label) ? r.label.toLowerCase() : /^(this|last|all|the|same)/i.test(r.label) ? (r.label === 'All time' ? 'in all' : r.label.toLowerCase()) : /^(in|from) /.test(r.label) ? r.label : r.from === r.to ? 'on ' + r.label : 'in ' + r.label);

export function ask(raw: string, b: Book): Answer {
  const now = b.now ?? today(); const q = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim(); const accounts = b.accounts.filter((a) => !a.deleted); const name = (id?: string | null) => accounts.find((a) => a.id === id)?.name ?? '';
  if (!q) return { text: 'Ask me anything about your money.', understood: true };
  if (/^(hi|hello|hey|namaste|hii+|yo|thanks?|thank you|ok|okay)\b[\s!.]*$/.test(q)) return say(/^th/.test(q) ? 'Any time.' : 'Hi. Ask me about your balance or spending, or tell me what you spent, like "250 on lunch from cash".');
  const entry = readEntry(raw, b); if (entry) return entry;
  const pos = position(accounts, b.txns); const accs = findAccounts(q, accounts); const range = findRange(q, now); const dues = cardDues(accounts, b.txns, now);
  // The spending limit
  if (/\b(budget|spending limit|how much (?:more )?can i (?:still )?spend|left to spend)\b/.test(q)) {
    if (!b.budget) return say('You have not set a spending limit yet. Set it on Home and I will keep count.'); const g = gauge(b.budget, b.txns, now);
    return say(`You have spent ${fmt(g.spent)} of your ${fmt(g.limit)} limit ${/^\d/.test(g.range.label) ? 'for ' + g.range.label : g.range.label.toLowerCase()} (${g.percent}%). ${g.over ? `That is ${fmt(g.over)} over.` : g.left ? `${fmt(g.left)} left${g.daysLeft > 1 ? ` for ${g.daysLeft} days, about ${fmt(Math.floor(g.left / g.daysLeft / 100) * 100)} a day` : ' for today'}.` : 'Nothing is left.'}`);
  }
  // Can I afford it?
  if (/\b(afford|can i (?:buy|spend|get)|le sakta|le sakti|kharid sak)/.test(q)) {
    const a = amounts(q, accounts)[0]; if (!a) return say('How much does it cost? For example: "Can I afford 3,000?"');
    const debts = friends(b.txns).filter((f) => f.amount < 0).reduce((s, f) => s - f.amount, 0); const owed = Math.max(0, pos.owed); const free = pos.available - owed - debts; const after = free - a.p;
    const m = presetRange('month', now); const past = [1, 2, 3].map((i) => totals(b.txns, monthRange(addMonths(monthOf(now), -i))).spend).filter((x) => x > 0); const usual = past.length ? Math.round(past.reduce((s, x) => s + x, 0) / past.length) : 0; const left = Math.max(0, usual - totals(b.txns, m).spend);
    const lines = [`You have ${fmt(pos.available)} in bank and cash.`]; if (owed) lines.push(`${fmt(owed)} of that is needed for credit cards${dues[0] ? ` (next due ${shortDay(dues[0].due)})` : ''}.`); if (debts) lines.push(`You owe friends ${fmt(debts)}.`);
    lines.push(after < 0 ? `So ${fmt(a.p)} is more than you really have free (${fmt(Math.max(0, free))}). Short by ${fmt(-after)}.` : `After ${fmt(a.p)} you would have ${fmt(after)} left.`);
    if (after >= 0 && left > 0) lines.push(after < left ? `Careful: going by past months you may still spend about ${fmt(left)} this month, so it would be tight.` : `Going by past months you may still spend about ${fmt(left)} this month, and that is covered.`);
    const credit = accounts.filter((x) => isCard(x) && !x.archived && x.creditLimit).reduce((s, x) => s + Math.max(0, x.creditLimit! - owedOn(x, b.txns)), 0); if (credit) lines.push(`Your cards have ${fmt(credit)} of unused limit, but that is borrowed money, so I left it out.`);
    lines.push('Rent, bills or anything else not in Arc is not included.'); return say(lines.join(' '));
  }
  if (/\b(owes? me|lena hai|who owes|friends?|udhaa?r|split|i owe\b.*(friend|whom|who))\b/.test(q)) { const f = friends(b.txns).filter((x) => x.amount); return say(f.length ? f.map((x) => (x.amount > 0 ? `${x.name} owes you ${fmt(x.amount)}.` : `You owe ${x.name} ${fmt(-x.amount)}.`)).join(' ') : 'Nobody owes anybody. All shared bills are settled.'); }
  const wantsSpend = /\b(spen[dt]|spending|spends|expenses?|expenditure|kharcha?|kharch|paid)\b/.test(q); const wantsIncome = /\b(income|earn(?:ed)?|received?|receive|aaya|mila|came in|credited)\b/.test(q);
  // Card owed
  if (/\b(outstanding|owed?|due|dues|bill due|baki|baaki)\b/.test(q) || (/\bcredit card\b/.test(q) && /\b(balance|limit|how much is)\b/.test(q) && !wantsSpend)) {
    const cards = accounts.filter((a) => isCard(a) && !a.archived); const pick = accs.filter((x) => isCard(x.a)).map((x) => x.a); const list = pick.length ? pick : cards; if (!list.length) return say('You have not added a credit card yet. Add one in Accounts and I will track what you owe.');
    return say(list.map((a) => { const o = owedOn(a, b.txns); const d = dues.find((x) => x.account.id === a.id); return `${a.name}: ${o < 0 ? `${fmt(-o)} extra paid` : `${fmt(o)} owed`}${a.creditLimit ? o > a.creditLimit ? `, ${fmt(o - a.creditLimit)} over the ${fmt(a.creditLimit)} limit` : `, ${fmt(a.creditLimit - o)} of ${fmt(a.creditLimit)} limit free` : ''}${d ? `, due ${shortDay(d.due)}` : ''}.`; }).join('\n') + (list.length > 1 ? `\nTotal owed: ${fmt(list.reduce((s, a) => s + owedOn(a, b.txns), 0))}.` : ''));
  }
  // Balance
  if (/\b(balance|how much (?:money )?(?:do i have|have i got|is in|is left|money)|paisa hai|paise hai|kitna (?:paisa|hai)|kitne paise|money do i have|across my accounts|net worth|available)\b/.test(q) && !wantsSpend && !wantsIncome) {
    if (accs.length) return say(accs.map(({ a }) => { const v = pos.balances.get(a.id) ?? 0; return isCard(a) ? `${a.name}: ${owes(v)}.` : `${a.name}: ${fmt(v)}.`; }).join('\n'));
    const l = accounts.filter((a) => !a.archived && !isCard(a)); return say(l.length ? `You have ${fmt(pos.available)} in all.\n${l.map((a) => `${a.name}: ${fmt(pos.balances.get(a.id) ?? 0)}`).join('\n')}${pos.owed ? `\nCredit cards, kept separate: ${owes(-pos.owed)}.` : ''}` : 'Add an account first and I will keep its balance for you.');
  }
  const rg = range ?? presetRange('month', now); const cats = [...new Set(b.categories.filter((c) => !c.deleted).map((c) => c.name))]; const cat = cats.find((c) => c !== 'Other' && new RegExp(`\\b${esc(c.toLowerCase())}\\b`).test(q)) ?? SYN.find(([, re]) => re.test(q))?.[0];
  const method = METHODS.find(([, re]) => re.test(q))?.[0]; const acc = accs.map((x) => x.a);
  const where = (t: Txn) => (!acc.length || acc.some((a) => t.accountId === a.id || t.toAccountId === a.id)) && (!method || acc.length > 0 && method === 'Credit card' || t.method === method);
  // This month against last month
  if (/\b(compare|compared|than|versus|vs|more or less|zyada|increase|decrease)\b/.test(q)) {
    // "more than last month" means now against last month.
    const now0 = /\b(this|is)\b/.test(q) || !range || (/\b(last|previous|pichh?le|past)\s+(week|hafte|hafta|month|mahine|mahina|year|saal)\b/.test(q) && !/\bbefore\b/.test(q)); const cur = now0 ? presetRange(/week|hafte/.test(q) ? 'week' : /year|saal/.test(q) ? 'year' : 'month', now) : range; const prev = previousRange(cur, now); if (!prev) return say('Pick a month or week to compare.');
    const f = (r: { from: Day; to: Day }) => (wantsIncome && !wantsSpend ? totals(b.txns, r).income : b.txns.filter((t) => inRange(t.date, r) && where(t) && (!cat || t.category === cat)).reduce((s, t) => s + spendOf(t), 0)); const x = f(cur), y = f(prev), d = x - y; const noun = wantsIncome && !wantsSpend ? 'received' : 'spent';
    return say(`${cat ? cat + ': y' : 'Y'}ou ${noun} ${fmt(x)} ${inLabel(cur)}, against ${fmt(y)} for the ${prev.label.replace(/^the /, '')}. ${d === 0 ? 'Exactly the same.' : `That is ${fmt(Math.abs(d))} ${d > 0 ? 'more' : 'less'}${y > 0 ? ` (${Math.abs(pct(d, y))}%)` : ''}.`}`);
  }
  // Transfers
  if (/\b(transfer(?:red|s)?|moved|repay\w*|repaid|withdrew|withdrawals?|withdrawn)\b/.test(q)) {
    const l = b.txns.filter((t) => live(t) && t.type === 'transfer' && inRange(t.date, rg) && (!acc.length || acc.some((a) => t.accountId === a.id || t.toAccountId === a.id)) && (!/repa/.test(q) || isCard(accounts.find((a) => a.id === t.toAccountId))) && (!/withdr/.test(q) || accounts.find((a) => a.id === t.toAccountId)?.kind === 'cash')).sort((a, z) => (a.date < z.date ? 1 : -1));
    const s = l.reduce((x, t) => x + t.amount, 0); return say(l.length ? `${fmt(s)} moved between your own accounts ${inLabel(rg)}, in ${l.length} ${l.length === 1 ? 'transfer' : 'transfers'}. This is not counted as spending.` : `No transfers ${inLabel(rg)}.`, l);
  }
  // Where is it going
  if (/\b(where|most|top|biggest|largest|highest|breakdown|categor(?:y|ies)|kahan|sabse|patterns?|summary|summari[sz]e)\b/.test(q) && !/\b(transactions?|purchase|payment)\b/.test(q)) {
    const list = byCategory(b.txns.filter(where), rg).filter((x) => x.amount > 0); const t = totals(b.txns.filter(where), rg); if (!list.length) return say(`No spending recorded ${inLabel(rg)}.`); const base = list.reduce((s, x) => s + x.amount, 0);
    return say(`${/summar/.test(q) ? `Income ${fmt(t.income)}, spending ${fmt(t.spend)} ${inLabel(rg)}, so ${fmt(Math.abs(t.net))} ${t.net >= 0 ? 'saved' : 'more went out than came in'}.\n` : ''}Most went to ${list[0].category}: ${fmt(list[0].amount)}, ${pct(list[0].amount, base)}% of your spending ${inLabel(rg)}.${list.length > 1 ? '\nThen ' + list.slice(1, 4).map((x) => `${x.category} ${fmt(x.amount)}`).join(', ') + '.' : ''}`);
  }
  // Find or list
  // "last 7 days" is a time, not a wish to see the last entry.
  const ql = q.replace(/\b(?:last|past|previous)\s+(?:\d{1,3}\s+)?(?:days?|din|weeks?|hafte|hafta|months?|mahine|mahina|years?|saal)\b/g, ' ');
  const listy = /\b(show|find|list|latest|recent|last|transactions?|payments?|purchase|entries|dikhao|biggest|largest)\b/.test(ql);
  const words = q.replace(/[^a-z0-9' ]/g, ' ').split(' ').filter((w) => w.length > 2 && !/^(show|find|list|the|latest|recent|last|transactions?|payments?|purchases?|entries|my|all|for|from|with|using|this|that|month|week|today|yesterday|year|days?|how|much|did|spend|spent|spending|expenses?|have|what|was|were|total|income|money|account|bank|card|credit|debit|cash|upi|and|see|dikhao|kitna|kiya|kharcha?|kharch|mahine|pichhle|pichle|aaj|kal|biggest|largest|highest|when|which|give|tell|about|paid|pay|received|receive|get|got|earned?|previous|past|are|any|many|times|there|been|through|over|per|hua|hai|mera|maine|par|pay|between|accounts?|in|on|at|of|to|me|is|i)$/.test(w) && !accs.some((x) => (x.a.name + ' ' + (x.a.institution ?? '')).toLowerCase().includes(w)) && !MONTHS.some((m) => m.startsWith(w)) && !/^\d+$/.test(w));
  const hay = (t: Txn) => `${t.desc} ${t.note ?? ''} ${t.category} ${t.person ?? ''}`.toLowerCase();
  const byWord = words.filter((w) => b.txns.some((t) => live(t) && hay(t).includes(w)));
  // "restaurant" is a kind of food, so it also finds Swiggy.
  const match = (t: Txn) => { const direct = byWord.length > 0 && byWord.every((w) => hay(t).includes(w)); return byWord.length || cat ? direct || (!!cat && t.category === cat && byWord.every((w) => hay(t).includes(w) || cats.some((c) => c.toLowerCase() === w) || SYN.some(([c, re]) => c === cat && re.test(w)))) : true; };
  if (words.length && !byWord.length && !cat && (listy || wantsSpend)) return say(`I found nothing matching "${words.join(' ')}" in your entries.`);
  if (wantsIncome && !wantsSpend && !listy) {
    const l = b.txns.filter((t) => incomeOf(t) && inRange(t.date, rg) && where(t) && match(t)).sort((a, z) => (a.date < z.date ? 1 : -1)); return say(l.length ? `You received ${fmt(l.reduce((s, t) => s + t.amount, 0))} ${inLabel(rg)}, in ${l.length} ${l.length === 1 ? 'entry' : 'entries'}. Transfers between your own accounts are not counted.` : `No income recorded ${inLabel(rg)}.`, l);
  }
  if (listy && !(wantsSpend && /\bhow much|kitna|total\b/.test(q))) {
    let l = b.txns.filter((t) => !t.deleted && (!range || inRange(t.date, range)) && where(t) && match(t) && (!wantsSpend || t.type === 'expense') && (!wantsIncome || t.type === 'income')); l = /\b(biggest|largest|highest)\b/.test(q) ? l.filter((t) => spendOf(t) > 0).sort((a, z) => spendOf(z) - spendOf(a)) : l.sort((a, z) => (a.date + (a.time ?? '') < z.date + (z.time ?? '') ? 1 : -1));
    if (!l.length) return say(`Nothing found${range ? ' ' + inLabel(range) : ''}.`); const one = /\b(latest|last|biggest|largest|highest)\b/.test(ql) && !/transactions|payments|purchases|entries/.test(q); const f = l[0];
    return one ? say(`${f.desc}, ${fmt(f.amount)}, ${niceDay(f.date, now)}${name(f.accountId) ? ', ' + name(f.accountId) : ''}.`, [f]) : say(`${l.length > 8 ? `The latest 8 of ${l.length}` : l.length === 1 ? 'Found 1' : `Found ${l.length}`}${acc.length ? ` in ${acc.map((a) => a.name).join(', ')}` : ''}${range ? ' ' + inLabel(range) : ''}:`, l);
  }
  if (wantsSpend || cat || (range && /\bhow much|kitna|total\b/.test(q))) {
    const l = b.txns.filter((t) => spendOf(t) !== 0 && inRange(t.date, rg) && where(t) && match(t)).sort((a, z) => (a.date < z.date ? 1 : -1)); const s = l.reduce((x, t) => x + spendOf(t), 0); const on = cat && !byWord.filter((w) => !cats.some((c) => c.toLowerCase() === w)).length ? ` on ${cat}` : byWord.length ? ` on ${byWord.join(' ')}` : ''; const how = acc.length ? ` from ${acc.map((a) => a.name).join(', ')}` : method ? ` by ${method}` : '';
    return say(l.length ? `You spent ${fmt(s)}${on}${how} ${inLabel(rg)}, in ${l.length} ${l.length === 1 ? 'entry' : 'entries'}.` : `No spending${on}${how} ${inLabel(rg)}.`, l);
  }
  if (accs.length) return say(accs.map(({ a }) => { const v = pos.balances.get(a.id) ?? 0; return isCard(a) ? `${a.name}: ${owes(v)}.` : `${a.name}: ${fmt(v)}.`; }).join('\n'));
  if (range) { const t = totals(b.txns, range); return say(`${inLabel(range)[0].toUpperCase() + inLabel(range).slice(1)}: ${fmt(t.income)} in, ${fmt(t.spend)} spent.`); }
  return { understood: false, text: 'I did not follow that. Try "How much did I spend this month?", "Show my HDFC transactions", "Can I afford 3,000?" or just "250 on lunch from cash".' };
}
export const SUGGESTIONS = ['How much did I spend this month?', 'Where is most of my money going?', 'How much money do I have?', 'Can I afford a purchase of 3,000?', 'Did I spend more than last month?', 'Show my recent transactions'];
void fromDay;
