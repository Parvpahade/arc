// Each of these failed once. They stay here so that the same mistake cannot come back.
import { describe, expect, it } from 'vitest';
import type { Account, Candidate, Txn } from '../src/core/types';
import { parseDate } from '../src/core/dates';
import { balanceOf, position, totals } from '../src/core/ledger';
import { parseAlert } from '../src/core/parser';
import { ask } from '../src/core/ask';
import { EXPENSE_CATS, INCOME_CATS } from '../src/core/categories';
import { acceptCandidate, fromAlert, fromRow, settleCandidates, type Ctx } from '../src/core/ingest';
import { parseGrid, type Statement } from '../src/core/statement';
const NOW = '2026-12-25', MONTH = { from: '2026-12-01', to: '2026-12-31' }; const rec = new Date(2026, 11, 25, 14, 30);
const acc = (id: string, x: Partial<Account> = {}): Account => ({ id, name: id, kind: 'bank', opening: 500000, openingDate: '2026-12-01', order: 0, updatedAt: 1, ...x });
const A = [acc('HDFC', { institution: 'HDFC Bank', last4: '1234' }), acc('Kotak', { institution: 'Kotak Mahindra Bank', last4: '5678' }), acc('Cash', { kind: 'cash' })];
let n = 0; const tx = (x: Partial<Txn>): Txn => ({ id: 't' + ++n, type: 'expense', status: 'ok', amount: 5000, accountId: 'HDFC', date: '2026-12-20', desc: 'Shop', category: 'Other', method: 'UPI', source: 'manual', reviewed: true, createdAt: n, updatedAt: n, ...x });
const cd = (x: Partial<Candidate>): Candidate => ({ id: 'c' + ++n, source: 'paste', kind: 'expense', amount: 5000, date: '2026-12-20', desc: 'Shop', category: 'Other', method: 'UPI', accountId: 'HDFC', dup: 'none', sure: true, createdAt: n, updatedAt: n, ...x });
const ctx = (txns: Txn[] = [], accounts = A): Ctx => ({ accounts, txns, rules: [] });
const put = (c: Ctx, l: Candidate[]): Ctx => l.reduce((x, k) => { const out = acceptCandidate(k, x); return { ...x, txns: [...x.txns.filter((t) => !out.some((o) => o.id === t.id)), ...out] }; }, c);
const take = (m: string, c: Ctx) => { const r = fromAlert(m, 'paste', c, rec); if (!r.ok) throw new Error(r.why); return settleCandidates([r.c], c)[0]; };
const stmt = (rows: [string, string, string, string][], open = 5000): Statement => { let b = open; return parseGrid([['Date', 'Narration', 'Ref No', 'Withdrawal', 'Deposit', 'Balance'], ...rows.map(([d, t, o, i]) => { b = b - Number(o || 0) + Number(i || 0); return [d, t, '', o, i, b.toFixed(2)]; })], NOW)!; };
const imp = (s: Statement, c: Ctx, a = A[0]) => settleCandidates(s.rows.map((r) => fromRow(r, a, c, c.accounts)), c);
const fresh = (l: Candidate[]) => l.filter((x) => x.dup === 'none');

describe('reversals and failed payments', () => {
  it('two reversals undo two payments, not the same one twice', () => { let c = ctx([tx({}), tx({})]); const l = settleCandidates([cd({ kind: 'reversal' }), cd({ kind: 'reversal' })], c); expect(new Set(l.map((x) => x.original)).size).toBe(2); c = put(c, l); expect(balanceOf(A[0], c.txns)).toBe(500000); });
  const S = stmt([['20/12/2026', 'UPI-DEMO SHOP', '50.00', ''], ['21/12/2026', 'UPI REVERSAL DEMO SHOP', '', '50.00'], ['22/12/2026', 'UPI-TEA', '10.00', '']]);
  it('importing the same statement twice adds a reversal once', () => { let c = ctx(); c = put(c, fresh(imp(S, c))); expect(balanceOf(A[0], c.txns)).toBe(S.closing); expect(fresh(imp(S, c))).toHaveLength(0); });
  it('and when the reversal cancelled a payment that was already there', () => { let c = ctx([tx({ desc: 'Demo Shop' })]); const l = imp(S, c); c = put(c, fresh(l)); expect(balanceOf(A[0], c.txns)).toBe(S.closing); expect(fresh(imp(S, c))).toHaveLength(0); });
  it('and when the user marked it as reversed by hand', () => { let c = ctx([tx({ desc: 'Demo Shop', status: 'reversed' })]); c = put(c, fresh(imp(S, c))); expect(balanceOf(A[0], c.txns)).toBe(S.closing); });
  it('the same reversal message twice counts once', () => { const m = 'Your UPI transaction of 50.00 has been reversed to A/c XX1234. Ref 100200293255 - HDFC Bank'; let c = ctx([tx({ ref: '100200293255' })]); c = put(c, [take(m, c)]); expect(balanceOf(A[0], c.txns)).toBe(500000); expect(take(m, c).dup).toBe('exact'); });
  it('part of a payment coming back does not cancel all of it', () => { let c = ctx([tx({ ref: '100200293255', amount: 100000 })]); const k = settleCandidates([cd({ kind: 'reversal', ref: '100200293255', amount: 20000 })], c); c = put(c, k); expect(balanceOf(A[0], c.txns)).toBe(420000); });
  it('money back for a payment from before the starting balance counts', () => { let c = ctx([tx({ date: '2026-11-29' })]); c = put(c, settleCandidates([cd({ kind: 'reversal', date: '2026-12-02' })], c)); expect(balanceOf(A[0], c.txns)).toBe(505000); });
  it('a failed notice for a payment already saved is not called a repeat', () => { let c = ctx([tx({ ref: '112233445577', amount: 10000 })]); const k = take('Your UPI transaction of Rs 100.00 on HDFC Bank A/c XX1234 has failed. Ref 112233445577', c); expect(k.dup).toBe('none'); c = put(c, [k]); expect(balanceOf(A[0], c.txns)).toBe(500000); expect(take('Your UPI transaction of Rs 100.00 on HDFC Bank A/c XX1234 has failed. Ref 112233445577', c).dup).toBe('exact'); });
  it('a failed notice never cancels some other payment of the same amount', () => { const c = ctx([tx({ ref: '999988887777', date: '2026-12-24', amount: 10000 }), tx({ date: '2026-12-02', amount: 10000 })]); const k = take('Your UPI transaction of Rs 100.00 on HDFC Bank A/c XX1234 has failed. Ref 112233445577', c); expect(k.original).toBeUndefined(); expect(balanceOf(A[0], put(c, [k]).txns)).toBe(480000); });
});
describe('repeats', () => {
  it('a row never takes the entry that belongs to a later row', () => { const c = ctx([tx({ date: '2026-12-21', ref: '100200200009' })]); const l = settleCandidates([cd({ source: 'statement', date: '2026-12-20', desc: 'Auto' }), cd({ source: 'statement', date: '2026-12-21', ref: '0000100200200009' })], c); expect(l.map((x) => x.dup)).toEqual(['none', 'exact']); });
  it('a daily tea: next month\'s statement keeps the first tea, and an overlap adds only the new days', () => {
    const tea = (from: number, to: number) => stmt(Array.from({ length: to - from + 1 }, (_, i) => [`${String(from + i).padStart(2, '0')}/12/2026`, 'DEMO TEA STALL', '20.00', ''] as [string, string, string, string]), 5000 - (from - 1) * 20);
    let c = ctx(); c = put(c, fresh(imp(tea(1, 10), c))); const next = imp(tea(11, 15), c); expect(fresh(next)).toHaveLength(5); const over = imp(tea(8, 15), c); expect(over.map((x) => x.dup)).toEqual(['exact', 'exact', 'exact', 'none', 'none', 'none', 'none', 'none']); c = put(c, fresh(over)); expect(balanceOf(A[0], c.txns)).toBe(500000 - 15 * 2000);
  });
  it('a bank message and the statement may differ by two days', () => { expect(settleCandidates([cd({ source: 'statement', date: '2026-12-22', desc: 'POS SHOP' })], ctx([tx({ source: 'sms' })]))[0].dup).toBe('maybe'); });
  it('a big statement against 5,000 entries stays quick', () => { const txns = Array.from({ length: 5000 }, (_, i) => tx({ amount: (i % 40 + 1) * 1000, date: `2026-${String(i % 12 + 1).padStart(2, '0')}-${String(i % 28 + 1).padStart(2, '0')}`, ref: String(3e11 + i), desc: 'Shop ' + i })); const l = Array.from({ length: 1000 }, (_, i) => cd({ source: 'statement', amount: (i % 40 + 1) * 1000, date: `2026-12-${String(i % 28 + 1).padStart(2, '0')}`, ref: String(4e11 + i), desc: 'Shop ' + i, kind: i % 20 ? (i % 3 ? 'expense' : 'income') : 'refund' })); const t = performance.now(); settleCandidates(l, ctx(txns)); const ms = performance.now() - t; expect(ms).toBeLessThan(1000); });
});
describe('own transfers', () => {
  it('money spent and money received with two different bank references are not one transfer', () => { const c = ctx([tx({ amount: 50000, ref: '100200200001', desc: 'Swiggy' })]); expect(settleCandidates([cd({ kind: 'income', amount: 50000, accountId: 'Kotak', ref: '663098765432', desc: 'Papa' })], c)[0].pairWith).toBeUndefined(); });
  it('the entry with the same reference is joined, not the first of that amount', () => { const c = ctx([tx({ amount: 50000 }), tx({ id: 'right', amount: 50000, ref: '100200200001' })]); expect(settleCandidates([cd({ kind: 'income', amount: 50000, accountId: 'Kotak', ref: '100200200001' })], c)[0].pairWith).toBe('right'); });
  it('a join across a starting balance keeps both balances right', () => { const accounts = [acc('HDFC', { openingDate: '2026-11-01' }), acc('Kotak', { openingDate: '2026-12-01' })]; let c = ctx([tx({ amount: 50000, date: '2026-11-30' })], accounts); const k = settleCandidates([cd({ kind: 'income', amount: 50000, accountId: 'Kotak', date: '2026-12-01' })], c); expect(k[0].pairWith).toBeTruthy(); c = put(c, k); expect([...position(accounts, c.txns).balances.values()]).toEqual([450000, 550000]); });
  it('cash put into the bank is a transfer from Cash, not income', () => { let c = ctx(); c = put(c, [take('Rs.5,000.00 credited to HDFC Bank A/c XX1234 on 22-12-26 by cash deposit', c)]); expect(totals(c.txns, MONTH).income).toBe(0); expect(balanceOf(A[2], c.txns)).toBe(0); expect(balanceOf(A[0], c.txns)).toBe(1000000); });
  it('ATM charges are spending, not cash in hand', () => { const s = stmt([['20/12/2026', 'ATM DECLINE CHARGES', '25.00', ''], ['21/12/2026', 'ATM-CASH DEMO CITY', '500.00', '']]); expect(imp(s, ctx()).map((x) => x.kind)).toEqual(['expense', 'transfer']); });
});
describe('dates and accounts in messages', () => {
  it.each([['on 24 Dec 18:40', '2026-12-24'], ['24-Dec 09:15', '2026-12-24'], ['Rs 50 for 20 teas on 5 Dec 26', '2026-12-05'], ['24 december 2026', '2026-12-24'], ['5th Sept 2026', '2026-09-05'], ['24Dec2026', '2026-12-24'], ['5 declined 10', null], ['29 Feb 2027', null]])('%s', (s, want) => expect(parseDate(s, NOW)).toBe(want));
  it('a payment with a time but no year keeps this year', () => { const r = parseAlert('Rs.250.00 debited from A/c XX1234 on 24 Dec 18:40 to DEMO SHOP. HDFC Bank', rec); expect(r.ok && r.alert.date).toBe('2026-12-24'); });
  it('the same last four digits at another bank is never sure', () => { const r = fromAlert('Rs.99.00 debited from Axis Bank A/c XX1234 on 24-12-26 to SWIGGY', 'email', ctx(), rec); expect(r.ok && r.c.sure).toBe(false); });
});
describe('what a message says', () => {
  const p = (m: string) => { const r = parseAlert(m, rec); if (!r.ok) throw new Error(r.why); return r.alert; };
  it('advice about failed payments does not turn a real payment into a failed one', () => { for (const m of ['Rs 500.00 debited from A/c XX1234 on 24-12-26 to DEMO SHOP. UPI Ref 100200293255. If transaction failed, amount will be refunded in 3 days. HDFC Bank', 'Rs 500.00 debited from A/c XX1234 on 24-12-26 to DEMO SHOP. In case of failure it will be reversed within 5 days. HDFC Bank']) expect(p(m)).toMatchObject({ kind: 'expense', amount: 50000, merchant: 'Demo Shop' }); expect(p('Your UPI transaction of Rs 100.00 on HDFC Bank A/c XX1234 has failed. If debited, it will be refunded.').kind).toBe('failed'); });
  it.each([['Your a/c no. XXXXXXXX1234 is credited by Rs.750.00 on 24-Dec-26 by a/c linked to mobile XX4321 (IMPS Ref no 100200293256). - Kotak Bank', ''], ['UPDATE: INR 1,200.00 debited from HDFC Bank XX1234 on 24-DEC-26. Info: IMPS-100200293255-TEST PERSON-ICIC-xxxx-Rent. Avl bal:INR 3,800.00', 'Test Person'], ['Dear UPI user A/C X1234 debited by 120.0 on date 24Dec26 trf to DEMO TEA Refno 435512345679. -SBI', 'Demo Tea'], ['INR 540.00 debited from A/c no. XX4444 on 24-12-26, 18:22:01 IST. UPI/P2M/100200293262/DEMO KIRANA. - Axis Bank', 'Demo Kirana']])('name in: %s', (m, want) => expect(p(m).merchant).toBe(want));
});
describe('Ask Arc', () => {
  const cats = [...EXPENSE_CATS.map((c) => ({ id: c, name: c, kind: 'expense' as const, updatedAt: 0 })), ...INCOME_CATS.map((c) => ({ id: c, name: c, kind: 'income' as const, updatedAt: 0 }))]; const card = acc('Card', { kind: 'card', opening: 0 });
  const q = (s: string) => ask(s, { accounts: [...A, card], txns: [tx({ desc: 'Lunch', category: 'Food' }), tx({ date: NOW, amount: 4000, desc: 'Auto', category: 'Transport' }), tx({ type: 'transfer', toAccountId: 'Card', amount: 20000 })], categories: cats, rules: [], now: NOW });
  it('a date in the sentence is not a second amount', () => { expect(q('spent 200 on lunch on 5 dec').draft).toMatchObject({ amount: 20000, date: '2026-12-05', desc: 'Lunch' }); expect(q('dec 5 petrol 300').draft).toMatchObject({ amount: 30000, date: '2026-12-05', desc: 'Petrol' }); expect(q('20 dec ko 300 petrol').draft).toMatchObject({ amount: 30000, date: '2026-12-20', desc: 'Petrol' }); });
  it('money someone gave me is income', () => { expect(q('rohan ne 600 diye').draft).toMatchObject({ type: 'income', desc: 'Rohan' }); expect(q('maine rohan ko 600 diye').draft).toMatchObject({ type: 'expense' }); });
  it('adds up the last days and a stretch between two dates', () => { expect(q('last 7 days spending').text).toBe('You spent ₹90 in the last 7 days, in 2 entries.'); expect(q('how much did I spend between 1 dec and 20 dec').text).toContain('₹50 from'); expect(q('how much did I spend from 1 to 24 dec').text).toContain('₹50 from'); });
  it('a card paid more than owed is not a minus amount', () => { expect(q('what is my total balance').text).toContain('₹200 extra paid'); expect(q('card balance').text).not.toContain('-'); });
});
import { ask as askNow } from '../src/core/ask';
import type { Txn as T0 } from '../src/core/types';
it('"more than last month" compares this month with last month', () => {
  const t = (id: string, date: string, amount: number) => ({ id, type: 'expense', status: 'ok', amount, accountId: 'a', date, desc: 'x', category: 'Food', method: 'UPI', source: 'manual', reviewed: true, createdAt: 1, updatedAt: 1 }) as T0;
  const book = { accounts: [], categories: [], rules: [], now: '2026-12-25', txns: [t('1', '2026-12-05', 30000), t('2', '2026-11-05', 10000), t('3', '2026-10-05', 90000)] };
  for (const q of ['Did I spend more than last month?', 'Did I spend more this month than last month?', 'compare with last month']) expect(askNow(q, book).text, q).toMatch(/₹300 this month, against ₹100/);
  expect(askNow('compare last month with the month before', book).text).toMatch(/₹100 last month, against ₹900/);
});
