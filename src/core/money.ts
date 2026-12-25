/** All money in Arc is whole paise (integers). No decimals are ever added up. */
export type Paise = number;

/** "1,500.50" / "2k" / "1.5 lakh" / "₹3,000" to paise. Returns null when it is not a clean amount. */
export function parseAmount(raw: string): Paise | null {
  let s = raw.trim().toLowerCase().replace(/^(₹|rs\.?|inr|\$|€|£)\s*/i, '').replace(/\s*(rupees?|rs\.?|\/-|bucks)$/i, '').trim();
  let mult = 1;
  const suffix = /\s*(k|thousand|hazaa?r|lakhs?|lacs?|l|crores?|cr)$/.exec(s);
  if (suffix) {
    const u = suffix[1];
    mult = /^(k|t|h)/.test(u) ? 1000 : /^l/.test(u) ? 100_000 : 10_000_000;
    s = s.slice(0, suffix.index).trim();
  }
  s = s.replace(/,/g, '');
  const m = /^(\d{1,12})?(?:\.(\d*))?$/.exec(s);
  if (!s || s === '.' || !m) return null;
  if (mult === 1 && (m[2]?.length ?? 0) > 2) return null;
  const frac = (m[2] ?? '').padEnd(8, '0').slice(0, 8);
  const v = Number(m[1] ?? '0') * 100 * mult + Math.round((Number(frac) * mult) / 1_000_000);
  return Number.isSafeInteger(v) && v <= 1e14 ? v : null;
}

let currency = 'INR';
export const setCurrency = (c: string) => { currency = c; };
export const getCurrency = () => currency;
const cache = new Map<string, Intl.NumberFormat>();
function nf(dec: number) {
  const k = currency + dec;
  if (!cache.has(k)) cache.set(k, new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, minimumFractionDigits: dec, maximumFractionDigits: dec }));
  return cache.get(k)!;
}
/** ₹1,23,456 or ₹1,23,456.50. Negative amounts get a plain minus in front. */
export function fmt(p: Paise): string {
  const abs = Math.abs(p);
  const s = nf(abs % 100 === 0 ? 0 : 2).format(abs / 100);
  return p < 0 ? '-' + s : s;
}
/** Short form for charts: ₹1.2L, ₹45K. */
export function fmtShort(p: Paise): string {
  const v = Math.abs(p) / 100, sign = p < 0 ? '-' : '';
  const sym = nf(0).formatToParts(0).find((x) => x.type === 'currency')?.value ?? '';
  const t = (n: number) => String(Math.round(n * 10) / 10);
  if (currency === 'INR') {
    if (v >= 1e7) return sign + sym + t(v / 1e7) + 'Cr';
    if (v >= 1e5) return sign + sym + t(v / 1e5) + 'L';
  } else if (v >= 1e6) return sign + sym + t(v / 1e6) + 'M';
  if (v >= 1e3) return sign + sym + t(v / 1e3) + 'K';
  return sign + sym + Math.round(v);
}
/** 123450 -> "1234.50", for input boxes and exports. */
export function plain(p: Paise): string {
  const a = Math.abs(p), r = a % 100;
  return (p < 0 ? '-' : '') + Math.floor(a / 100) + (r ? '.' + String(r).padStart(2, '0') : '');
}
/** Split into equal whole-paise shares that always add back to the total. */
export function equalShares(total: Paise, n: number): Paise[] {
  const base = Math.floor(total / n), extra = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}
