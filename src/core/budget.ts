/** The spending limit the user sets for a week, month or year, and how much of it is used. */
import type { Budget, Txn } from './types';
import type { Paise } from './money';
import { addDays, addMonths, daysBetween, monthOf, presetRange, shortDay, today, type Day, type Range } from './dates';
import { totals } from './ledger';
export const PERIODS: { v: Budget['period']; t: string }[] = [{ v: 'week', t: 'Week' }, { v: 'month', t: 'Month' }, { v: 'year', t: 'Year' }];
export function budgetRange(b: Budget, now: Day = today()): Range {
  if (b.period !== 'month') return presetRange(b.period, now); if (b.startDay <= 1) return presetRange('month', now);
  // A month that starts on salary day, for example the 5th to the 4th.
  const at = (ym: string) => `${ym}-${String(b.startDay).padStart(2, '0')}`; const ym = monthOf(now); const from = now >= at(ym) ? at(ym) : at(addMonths(ym, -1)); const to = addDays(at(addMonths(monthOf(from), 1)), -1);
  return { from, to, label: `${shortDay(from)} to ${shortDay(to)}` };
}
export interface Gauge { range: Range; limit: Paise; spent: Paise; left: Paise; over: Paise; /** What the whole half circle stands for: the money of the period, or the limit if that is more. */ full: Paise; /** 0 to 1, how much of the half circle is red. */ part: number; /** 0 to 1, where the limit stands on it. */ mark: number; percent: number; state: 'ok' | 'near' | 'full' | 'over'; daysLeft: number; income: Paise }
export const NEAR = 0.8;
export function gauge(b: Budget, txns: Txn[], now: Day = today()): Gauge {
  const range = budgetRange(b, now); const t = totals(txns, range); const spent = Math.max(0, t.spend); const raw = b.limit > 0 ? spent / b.limit : 0; const full = Math.max(b.limit, b.income, t.income);
  return { range, limit: b.limit, spent, left: Math.max(0, b.limit - spent), over: Math.max(0, spent - b.limit), full, part: full > 0 ? Math.min(1, spent / full) : 0, mark: full > 0 ? b.limit / full : 1, percent: Math.floor(raw * 100 + 1e-9), state: spent > b.limit ? 'over' : spent === b.limit ? 'full' : raw >= NEAR ? 'near' : 'ok', daysLeft: daysBetween(now, range.to) + 1, income: t.income };
}
export function goodBudget(b: any): Budget | undefined {
  const n = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= 1e14;
  return b && typeof b === 'object' && /^(week|month|year)$/.test(b.period) && n(b.income) && n(b.limit) && b.limit > 0 ? { period: b.period, income: b.income, limit: b.limit, startDay: Number.isInteger(b.startDay) && b.startDay >= 1 && b.startDay <= 28 ? b.startDay : 1 } : undefined;
}
