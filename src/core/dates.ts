/** Days are plain "YYYY-MM-DD" text in the phone's own time zone, so nothing shifts near midnight. */
export type Day = string;
const p2 = (n: number) => String(n).padStart(2, '0');
export const toDay = (d: Date): Day => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const toTime = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const today = (): Day => toDay(new Date());
export function fromDay(d: Day): Date { const [y, m, x] = d.split('-').map(Number); return new Date(y, m - 1, x, 12); }
export function addDays(d: Day, n: number): Day { const x = fromDay(d); x.setDate(x.getDate() + n); return toDay(x); }
const dayNo = (d: Day) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
export const daysBetween = (a: Day, b: Day): number => dayNo(b) - dayNo(a);
export const daysInMonth = (y: number, m1: number) => new Date(y, m1, 0).getDate();
export function monthOf(d: Day) { return d.slice(0, 7); }
export function addMonths(ym: string, n: number): string { const [y, m] = ym.split('-').map(Number); const x = new Date(y, m - 1 + n, 1); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}`; }
export interface Range { from: Day; to: Day; label: string }
export function monthRange(ym: string, label?: string): Range {
  const [y, m] = ym.split('-').map(Number);
  return { from: `${ym}-01`, to: `${ym}-${p2(daysInMonth(y, m))}`, label: label ?? monthName(ym) };
}
export function monthName(ym: string) { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); }
export function weekStart(d: Day): Day { const w = (fromDay(d).getDay() + 6) % 7; return addDays(d, -w); }
export type Preset = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'year' | 'all' | 'custom';
export function presetRange(p: Preset, now: Day = today()): Range {
  switch (p) {
    case 'today': return { from: now, to: now, label: 'Today' };
    case 'yesterday': { const y = addDays(now, -1); return { from: y, to: y, label: 'Yesterday' }; }
    case 'week': return { from: weekStart(now), to: addDays(weekStart(now), 6), label: 'This week' };
    case 'month': return monthRange(monthOf(now), 'This month');
    case 'lastMonth': return monthRange(addMonths(monthOf(now), -1), 'Last month');
    case 'year': return { from: now.slice(0, 4) + '-01-01', to: now.slice(0, 4) + '-12-31', label: 'This year' };
    default: return { from: '0000-01-01', to: '9999-12-31', label: 'All time' };
  }
}
/** The stretch to compare with. Part-finished months compare with the same days of the month before. */
export function previousRange(r: Range, now: Day = today()): Range | null {
  if (r.from <= '0001-01-01') return null;
  const ym = monthOf(r.from), full = monthRange(ym);
  if (r.from === full.from && r.to === full.to) {
    const prev = monthRange(addMonths(ym, -1));
    if (now >= r.from && now < r.to) {
      const lastDay = Number(prev.to.slice(8));
      return { from: prev.from, to: `${prev.from.slice(0, 7)}-${p2(Math.min(Number(now.slice(8)), lastDay))}`, label: 'same days last month' };
    }
    return { ...prev, label: 'the month before' };
  }
  const end = now >= r.from && now < r.to ? now : r.to;
  if (r.from.endsWith('-01-01') && r.to.endsWith('-12-31')) {
    const y = Number(r.from.slice(0, 4)) - 1; const md = end.slice(5) === '02-29' ? '02-28' : end.slice(5);
    return { from: `${y}-01-01`, to: `${y}-${md}`, label: 'same time last year' };
  }
  const len = r.label === 'This week' ? 7 : daysBetween(r.from, r.to) + 1;
  const to = r.label === 'This week' ? addDays(end, -7) : addDays(r.from, -1);
  return { from: addDays(r.from, -len), to, label: len === 1 ? 'the day before' : r.label === 'This week' ? 'same days last week' : `the ${len} days before` };
}
export const inRange = (d: Day, r: { from: Day; to: Day }) => d >= r.from && d <= r.to;
export function niceDay(d: Day, now: Day = today()): string {
  if (d === now) return 'Today';
  if (d === addDays(now, -1)) return 'Yesterday';
  return fromDay(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== now.slice(0, 4) ? { year: 'numeric' } : {}) });
}
export const shortDay = (d: Day) => fromDay(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export function niceTime(t?: string) { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${p2(m)} ${h < 12 ? 'am' : 'pm'}`; }
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
// "24 Dec 18:40" is a time, not the year 2018.
const DMY = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[-\s/.]*${MONTH}[-\s/.,']*(\d{4}|\d{2})\b(?!:\d)`, 'i'), MDY = new RegExp(String.raw`\b${MONTH}\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b`, 'i'), DM = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[-\s/]*${MONTH}\b`, 'i'), MD = new RegExp(String.raw`\b${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!:\d)`, 'i');
const monthNo = (s: string) => MON.indexOf(s.slice(0, 3).toLowerCase()) + 1;
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function validDay(y: number, m: number, d: number): Day | null {
  if (y < 100) y += 2000;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return `${y}-${p2(m)}-${p2(d)}`;
}
/** Reads the date shapes Indian banks use. Day comes before month. */
export function parseDate(s: string, now: Day = today()): Day | null {
  const t = s.trim();
  let m = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(t);
  if (m) return validDay(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(t);
  if (m) return validDay(+m[3], +m[2], +m[1]);
  if ((m = DMY.exec(t))) return validDay(+m[3], monthNo(m[2]), +m[1]);
  if ((m = MDY.exec(t))) return validDay(+m[3], monthNo(m[1]), +m[2]);
  // No year given: use the latest such day that is not in the future.
  let dd = 0, mm = 0;
  if ((m = DM.exec(t))) { dd = +m[1]; mm = monthNo(m[2]); }
  else if ((m = /\b(\d{1,2})[-/](\d{1,2})\b/.exec(t))) { dd = +m[1]; mm = +m[2]; }
  else if ((m = MD.exec(t))) { dd = +m[2]; mm = monthNo(m[1]); }
  if (dd && mm) {
    const y = Number(now.slice(0, 4)); const a = validDay(y, mm, dd);
    return a && a <= addDays(now, 1) ? a : validDay(y - 1, mm, dd);
  }
  return null;
}
export function parseTime(s: string): string | undefined {
  const m = /\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?\b/i.exec(s);
  if (!m) return undefined;
  let h = +m[1]; const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  return h < 24 && +m[2] < 60 ? `${p2(h)}:${m[2]}` : undefined;
}
/** Next time a monthly due day comes round (31 becomes the last day of short months). */
export function nextMonthly(day: number, now: Day = today()): Day {
  for (let i = 0; i < 3; i++) {
    const ym = addMonths(monthOf(now), i); const [y, m] = ym.split('-').map(Number);
    const d = `${ym}-${p2(Math.min(day, daysInMonth(y, m)))}`;
    if (d >= now) return d;
  }
  return now;
}
