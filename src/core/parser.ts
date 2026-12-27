/** Reads one pasted bank SMS, email or payment notice. Pure text in, facts out. Never guesses an amount. */
import { classifySms, maskBalances, OTP_PATTERNS, REVERSAL_PATTERNS, AMOUNT_PATTERNS, REF_PATTERNS } from './omoi-parser';
import { parseAmount, type Paise } from './money';
import { type Day, parseDate, parseTime, today, addDays } from './dates';
import type { Method } from './types';

export interface Alert {
  kind: 'expense' | 'income' | 'refund' | 'reversal' | 'failed' | 'atm' | 'repayment';
  amount: Paise; merchant: string; date: Day; dateFound: boolean; time?: string; ref?: string;
  bank?: string; last4?: string; isCard: boolean; method: Method; balance?: Paise; clear: boolean;
  /** The words fit both ways, in and out, so the direction is only the more likely one. */
  twoWays?: boolean;
}
export type AlertResult = { ok: true; alert: Alert } | { ok: false; why: string };

const BANKS: [string, RegExp][] = [
  ['HDFC Bank', /\bhdfc\s*(bank|bk)?\b|hdfcbk/i], ['Kotak811', /\b(kotak\s*811|811)\b/i], ['Kotak Mahindra Bank', /\bkotak\b|\bkmbl\b/i],
  ['ICICI Bank', /\bicici\b|\bimobile\b/i], ['SBI', /\bsbi\b|state bank of india/i], ['Axis Bank', /\baxis\b/i], ['IDFC First Bank', /\bidfc\b/i], ['Yes Bank', /\byes bank\b/i],
  ['Bank of Baroda', /\bbank of baroda\b|\bbob\b/i], ['PNB', /\bpnb\b|punjab national/i], ['Canara Bank', /\bcanara\b/i], ['Union Bank', /\bunion bank\b/i], ['IndusInd Bank', /\bindusind\b/i],
  ['Federal Bank', /\bfederal bank\b|\bfi\.money\b|\bjupiter\b/i], ['RBL Bank', /\brbl\b/i], ['AU Bank', /\bau (small finance )?bank\b/i], ['Bank of Maharashtra', /\bbank of maharashtra\b|\bmahabank\b/i], ['Bank of India', /\bbank of india\b|\bboi\b/i],
  ['American Express', /\bamex\b|american express/i], ['Paytm', /\bpaytm (payments )?bank\b/i], ['OneCard', /\bonecard\b/i], ['Slice', /\bslice\b/i],
];
/** The iPhone always knows an app's code, but not always its name. */
const APPS: [RegExp, string][] = [[/^com\.google\.paisa/, 'Google Pay'], [/^com\.phonepe\./i, 'PhonePe'], [/^com\.one97\./, 'Paytm'], [/npci|\bbhim\b/i, 'BHIM'], [/payzapp/i, 'PayZapp'], [/^in\.amazon|^com\.amazon/i, 'Amazon'], [/^com\.dreamplug|\bcred\b/i, 'CRED'], [/kotak811/i, 'Kotak811'], [/kotak/i, 'Kotak Bank'], [/hdfc/i, 'HDFC Bank'], [/icici|imobile/i, 'ICICI Bank'], [/\bsbi|onlinesbi/i, 'SBI'], [/axis/i, 'Axis Bank'], [/idfc/i, 'IDFC First Bank'], [/indusind/i, 'IndusInd Bank'], [/yesbank/i, 'Yes Bank']];
export const appName = (code: string) => APPS.find(([re]) => re.test(code))?.[1] ?? '';
export function findBank(text: string): string | undefined {
  // The bank that sent it usually signs off, or is named beside the account. Handles such as name@okhdfcbank are not the sender.
  const t = text.replace(/[\w.-]+@\w+/g, ' ');
  let best: { n: string; i: number } | undefined;
  for (const [n, re] of BANKS) { const m = re.exec(t); if (m && (!best || m.index < best.i) && !(n === 'Bank of India' && /state bank of india/i.test(t))) best = { n, i: m.index }; }
  return best?.n;
}
export const sameBank = (a?: string, b?: string) => {
  if (!a || !b) return false; const k = (s: string) => s.toLowerCase().replace(/\b(bank|mahindra|ltd|limited|the|card|credit|savings?|account|first|small finance)\b/g, '').replace(/811/g, '').replace(/[^a-z]/g, '');
  const x = k(a), y = k(b); return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};
const ACC = [
  /\b(?:a\/?c|acct?|account|ac)\b\.?\s*(?:no\.?|number|ending|ending with|ending in)?\s*[:.]?\s*(?:[xX*.•]+\s*)?-?(\d{3,18})\b/i,
  /\b(?:a\/?c|acct?|account|ac)\b\.?\s*(?:no\.?|number|ending)?\s*[:.]?\s*\w*?[xX*•]+(\d{3,6})\b/i,
  /\bcard\b\s*(?:no\.?|number|ending|ending with|ending in)?\s*[:.]?\s*(?:[xX*.•]+\s*)?-?(\d{4})\b/i,
  /\b(?:ending|ending with|ending in)\s*(?:[xX*.•]+)?(\d{4})\b/i,
  /[xX*•]{1,12}(\d{4})\b/,
];
export function findLast4(t: string): string | undefined {
  for (const re of ACC) { const m = re.exec(t); if (m) return m[1].slice(-4); }
  return undefined;
}
const BAL = /\b(?:avl|avbl|avail|available|updated|clear|current|a\/c)?\.?\s*bal(?:ance)?\b(?!\s*(?:due|transfer))[^\d\n₹]{0,25}(?:rs\.?|inr|₹)?\s*(-?[\d,]+(?:\.\d{1,2})?)/i;
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s\-:.,/*]+|[\s\-:.,/*]+$/g, '').trim();
export function tidyName(raw: string): string {
  let s = clean(raw.includes('@') ? raw.split('@')[0] : raw).replace(/^(vpa|upi|m\/s|mr|mrs|ms)\b[\s./-]*/i, '');
  s = s.replace(/\b(pvt|private|ltd|limited|llp|india|technologies|services)\b\.?/gi, (m, _g, off) => (off === 0 ? m : ' '));
  s = clean(s.replace(/\b(standing instruction|auto ?pay|e-?mandate|mandate|subscription)\b.*$/i, (m, _g, off) => (off === 0 ? m : ''))).slice(0, 48);
  if (!s) return '';
  return s === s.toUpperCase() || s === s.toLowerCase() ? s.toLowerCase().replace(/(^|[\s.&-])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : s;
}
const STOP = String.raw`(?=\s+(?:successfully|successful|was|on|dated|ref|refno|upi|avl|avail|via|using|by|from|not|if|call|is|has|for|bal|umrn|info|thru|through|w\.e\.f|in (?:your|a\/?c|account))\b|\s*[.;,:(\n]|\s+\d{1,2}[-/]|\s*$)`;
const PACKED = /\b((?:UPI\/P2[MA]|IMPS|NEFT)\/\d{6,}\/[^.;,\n]+)/i;
/** HDFC's mails write the name after the address: "to VPA name@okaxis SUNITA DEVI on 27-12-26". */
const AFTER_VPA = /\b(?:[Tt]o|[Bb]y|[Ff]rom|[Tt]owards)\s+(?:VPA\s+)?[\w.-]+@[A-Za-z][\w.]*\s+([A-Z][A-Za-z.&']*(?: [A-Z][A-Za-z.&']*){0,5})(?=\s+on\b)/;
/** "Sunita Devi paid you ₹10", as payment apps put it. */
const INWARD = /\b(?:paid|sent|transferred)\s+(?:you\b|(?:rs\.?|inr|₹)\s?[\d,.]+\s+to\s+(?:you\b|your\s+(?:\w+\s+){0,3}?(?:a\/?c|account|upi|wallet)\b))/i;
const SENDER = /(?:^|\n|[.!:]\s)\s*([A-Z][A-Za-z .&'-]{1,44}?)\s+(?:has\s+|have\s+|just\s+)?(?:paid|sent|transferred)\s+(?:you\b|(?:Rs|INR|₹))/;
const OUT_NAMES = [
  AFTER_VPA, PACKED,
  /\b(?:to|towards)\s+(?:VPA\s+)?([A-Za-z0-9][\w.-]*@[A-Za-z][\w.]*)(?:\s*\(([^)]+)\))?/i,
  /\bInfo\b\s*[:\-]\s*([^.;\n]+)/i, /;\s*([A-Za-z][^;.\n]{1,40}?)\s+credited\b/i,
  new RegExp(String.raw`\b(?:at|to|towards|on|for)\s+(?!(?:your|a\/?c|acct?|account|ac|card|hdfc bank|kotak bank|block|report|the|call|rs|inr|upi|chq|ref|vpa|be|mobile|date)\b)([A-Za-z][A-Za-z0-9 .&'*/_-]{1,44}?)${STOP}`, 'i'),
];
const IN_NAMES = [
  AFTER_VPA, PACKED,
  /\b(?:from|by)\s+(?:(?:a\/?c|account)\s+linked\s+to\s+)?(?:VPA\s+)?([A-Za-z0-9][\w.-]*@[A-Za-z][\w.]*)(?:\s*\(([^)]+)\))?/i,
  /\bInfo\b\s*[:\-]\s*([^.;\n]+)/i,
  new RegExp(String.raw`\b(?:from|by|for)\s+(?!(?:your|a\/?c|acct?|account|ac|card|rs|inr|the|upi|neft|imps|rtgs|vpa|transfer|cash|mobile)\b)([A-Za-z][A-Za-z0-9 .&'*/_-]{1,44}?)${STOP}`, 'i'),
  /\b(?:NEFT|IMPS|RTGS)\b[^A-Za-z\n]{0,4}(?:Cr[-\s]*)?(?:[A-Z]{4}\w{7}[-\s]+)?([A-Za-z][A-Za-z .&]{2,40})/,
];
function nameFrom(list: RegExp[], text: string) {
  for (const re of list) {
    const m = re.exec(text);
    if (m) {
      let n = m[2] && !/^\s*(?:(?:upi|ref(?:no)?|no|txn|id)\b\W*)*\d*\s*$/i.test(m[2]) ? m[2] : m[1];
      if (/^(?:IMPS|NEFT)-/i.test(n)) n = n.replace(/-/g, '/'); if (/^UPI[/-]/i.test(n) || (n.match(/\//g)?.length ?? 0) > 1) n = n.split('/').filter((p) => /[A-Za-z]{3}/.test(p) && !/^(upi|p2m|p2a|imps|neft|dr|cr|payment|x+|[A-Z]{4})$/.test(p.trim()) && !/^(upi|p2m|p2a|imps|neft|dr|cr|payment|x+)$/i.test(p.trim())).sort((a, b) => b.length - a.length)[0] ?? n;
      const x = tidyName(n); if (x.length > 1 && !/^\d+$/.test(x) && !/^(?:(?:upi|imps|neft)\s*)?(?:ref|refno|utr|txn|transaction)\b/i.test(x)) return x;
    }
  }
  return '';
}
const refOf = (t: string) => {
  for (const re of [...REF_PATTERNS, /\breference\s*(?:no\.?|number|id)?\s*(?:is)?\s*:?\s*([A-Z]{0,5}\d{9,16})\b/i, /\bUPI(?:\s*Ref)?[\s:/.-]*(?:no\.?\s*)?(?:P2[MA]\/)?(\d{9,16})\b/i, /\bref(?:no)?\s*[-:]\s*(\d{9,16})\b/i, /\b(?:txn|transaction)\s*(?:id|no|ref)?\.?\s*[:#-]?\s*([A-Z]{0,5}\d{9,16})\b/i, /\(UPI\s+(\d{9,16})\)/i]) { const m = re.exec(t); if (m?.[1]) return m[1]; }
  return undefined;
};
function amountIn(text: string): Paise | null {
  const masked = maskBalances(text); let best: { v: string; i: number } | null = null;
  for (const re of [...AMOUNT_PATTERNS, /\b(?:credited|debited|received|credit|debit)\s+(?:by|with|for|of)\s+([\d,]+(?:\.\d{1,2})?)\b/i, /\b([\d,]+\.\d{2})\s*(?:rs|inr)\b/i]) {
    const m = re.exec(masked); if (m?.[1] && /\d/.test(m[1]) && (!best || m.index < best.i)) best = { v: m[1], i: m.index };
  }
  const p = best ? parseAmount(best.v.replace(/^,+|,+$/g, '')) : null; return p && p > 0 ? p : null;
}
function methodOf(t: string, isCard: boolean, kind: string): Method {
  if (kind === 'atm') return 'ATM';
  if (isCard) return 'Credit card';
  if (/\bupi\b|vpa|@\w+/i.test(t)) return 'UPI';
  if (/\b(neft|imps|rtgs|net ?banking|transfer)\b/i.test(t)) return 'Bank transfer';
  // HDFC's UPI message never says UPI: "Sent Rs.120.00 From HDFC Bank A/C x1234 To Zomato On 20/12/26 Ref 6354..."
  if (/^sent\s+rs/i.test(t.trim()) && /\bref(?:no)?\b\W*\d{12}\b/i.test(t)) return 'UPI';
  if (/\b(autopay|auto[- ]?debit|e-?mandate|nach|ach|standing instruction|si)\b/i.test(t)) return 'Auto debit';
  if (/\bdebit card\b|\bcard\b/i.test(t)) return 'Debit card';
  return 'Other';
}
export function parseAlert(input: string, received?: Date): AlertResult {
  const text = input.replace(/\u00a0/g, ' ').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/Rs\s*\.\s*/gi, 'Rs.').trim();
  const now = received ? `${received.getFullYear()}-${String(received.getMonth() + 1).padStart(2, '0')}-${String(received.getDate()).padStart(2, '0')}` : today();
  if (!text) return { ok: false, why: 'Nothing to read.' };
  if (OTP_PATTERNS.some((r) => r.test(text))) return { ok: false, why: 'This is an OTP message, not a payment.' };
  const amount = amountIn(text);
  // "If the transaction failed, the amount will be refunded" is advice, not news.
  const news = text.replace(/\b(?:if|in case)\b[^.\n]*/gi, ' ');
  const c = classifySms(news);
  if (c.kind === 'card_bill' && !/\b(received|credited)\b/i.test(text)) return { ok: false, why: 'This is a card bill reminder. No money has moved yet.' };
  if (c.kind === 'upcoming') return { ok: false, why: 'This is about a future payment. No money has moved yet.' };
  if (!amount) return { ok: false, why: 'No amount found in this message.' };
  const failed = /\b(declined|failed|unsuccessful|could not be (?:processed|completed)|not (?:been )?(?:processed|successful))\b/i.test(news);
  if (/\brequest(?:ed|s|ing)?\b/i.test(news) && !/\b(debited|credited|spent|withdrawn)\b/i.test(news)) return { ok: false, why: 'This is a request for money. Nothing has moved yet.' };
  if (!failed && /\b(pending|processing|in progress)\b/i.test(news) && !/\b(debited|credited|spent|withdrawn|received)\b/i.test(news)) return { ok: false, why: 'This payment is not finished yet.' };
  const inward = (INWARD.test(news) || (/\b(credited|received|deposited)\b/i.test(news) && /\b(?:sent|paid|transferred) by\b/i.test(news) && !/\bdebited\b/i.test(news))) && !/\byou(?:'ve| have)?\s+(?:paid|sent|transferred)\s+(?!you\b)/i.test(news);
  const credited = inward || /\b(credited|received|deposited|refund(?:ed)?|credit of|added to)\b/i.test(news);
  const debited = (!credited && /\b(?:payment|transfer|transaction)\b[\s\S]{0,90}\b(?:successful|successfully|completed|done)\b|\btransferred\b/i.test(news)) || /\b(debited|spent|withdrawn|withdrawal|purchase|paid|sent|deducted|charged|used for)\b/i.test(news) || /\bdebit by transfer\b/i.test(news);
  if (!failed && !debited && !credited && c.kind !== 'reversal') return { ok: false, why: c.kind === 'non_financial' ? 'This does not look like a payment message.' : 'I could not tell if money came in or went out.' };
  if (!failed && c.kind === 'non_financial' && !/\ba\/?c|account|card|upi|vpa\b/i.test(text)) return { ok: false, why: 'This looks like an offer, not a payment.' };
  if (!failed && /\b(pre-?approved|eligible for|apply now|claim now|shop now|buy now|t&c apply|flat (?:rs|inr|₹)|win )\b/i.test(text) && !/\bdebited|spent\b/i.test(text)) return { ok: false, why: 'This looks like an offer, not a payment.' };
  const isCard = /\bcredit card\b/i.test(text) || (/\bcard\b/i.test(text) && /\b(spent|avl limit|available limit|avl lmt|credit limit|avail(?:able)? credit)\b/i.test(text) && !/\bdebit card\b|\bblock dc\b/i.test(text));
  let kind: Alert['kind'];
  const reversed = REVERSAL_PATTERNS.some((r) => r.test(news));
  if (reversed) kind = 'reversal';
  else if (failed) kind = 'failed';
  else if (/\brefund(?:ed)?\b/i.test(news) && credited && !/\bdebited\b/i.test(text)) kind = 'refund';
  else if (isCard && /\bpayment\b[^.]{0,60}\b(received|credited)\b|\b(received|credited)\b[^.]{0,60}\b(payment|towards your[^.]{0,30}card)\b/i.test(text) && !/\bspent|debited\b/i.test(text)) kind = 'repayment';
  else {
    // "debited from your account and credited to shop@upi" is money out. "credited to your account" alone is money in.
    const myCredit = /\bcredited\s+(?:to|in|into)\s+(?:your\s+)?(?:\w+\s+){0,3}?(?:a\/?c|acct?|account)\b|\b(?:a\/?c|acct?|account)\s*(?:no\.?)?\s*[\w*.]*\s+(?:is\s+|has been\s+)?credited\b|\breceived\s+(?:rs|inr|₹)|(?:rs\.?|inr|₹)\s?[\d,.]+\s+(?:was\s+|has been\s+)?received\b|\b(?:payment|money)\s+received\b/i.test(text);
    const out = debited && !inward && !(credited && myCredit && !/\bdebited|spent|withdrawn|sent\b/i.test(text));
    kind = out ? (/\b(withdrawn|withdrawal)\b/i.test(text) && /\b(atm|cash|withdrawn)\b/i.test(text) ? 'atm' : 'expense') : 'income';
  }
  const names = kind === 'income' || kind === 'refund' || kind === 'repayment' ? IN_NAMES : OUT_NAMES;
  // Look after the amount first, so greetings and sign-offs are not mistaken for a shop.
  const at = text.search(/(?:rs\.?|inr|₹)\s?[\d,]+|\bby\s+[\d,]+/i);
  let merchant = (inward && kind === 'income' ? tidyName(SENDER.exec(text)?.[1] ?? '') : '') || nameFrom(names, at >= 0 ? text.slice(at) : text) || (kind === 'reversal' || kind === 'failed' ? nameFrom(OUT_NAMES, text) : '');
  if (kind === 'atm') merchant = 'ATM withdrawal'; if (kind === 'repayment') merchant = 'Card payment received';
  if (!merchant && kind === 'income' && /\binterest\b/i.test(text)) merchant = 'Interest';
  if (!merchant && /\bcharges?|\bfee\b/i.test(text)) merchant = 'Bank charges';
  if (!merchant && /cash deposit/i.test(text)) merchant = 'Cash deposit';
  let date = parseDate(text.replace(/(?:a\/?c|card)\s*(?:no\.?)?\s*[xX*]*\d+/gi, ' '), now); const dateFound = !!date && date <= addDays(now, 1);
  if (!dateFound) date = now;
  const bm = BAL.exec(text); const bal = bm ? parseAmount(bm[1].replace('-', '')) : null;
  const last4 = findLast4(text), ref = refOf(text), bank = findBank(text);
  const methodText = text;
  return { ok: true, alert: { kind, amount, merchant, date: date!, dateFound, time: parseTime(text.replace(/\d{1,4}[-/][A-Za-z0-9]{1,3}[-/]\d{2,4}:?/g, ' ')), ref, bank, last4, isCard, method: methodOf(methodText, isCard, kind), balance: bal == null || isCard ? undefined : bm![1].startsWith('-') ? -bal : bal, twoWays: (credited && debited && !inward && !/\bdebited\b/i.test(news)) || /\breceived by (?!you\b)/i.test(news), clear: !!merchant && (kind === 'expense' || kind === 'income' || kind === 'atm') } };
}
/** Several messages pasted together: split on blank lines, or on new lines that each start like a bank alert. */
export function splitAlerts(text: string): string[] {
  const parts = text.split(/\n\s*\n+/).map((s) => s.trim()).filter(Boolean); const out: string[] = [];
  for (const p of parts) {
    const lines = p.split('\n').map((s) => s.trim()).filter(Boolean);
    const starts = lines.filter((l) => (l.match(/(?:rs\.?|inr|₹)\s?[\d,]+/i) && /\b(debited|credited|spent|sent|received|withdrawn|paid|refund\w*|reversed|declined|failed)\b/i.test(l) && l.length > 50));
    if (starts.length > 1 && starts.length === lines.length) out.push(...lines); else out.push(p);
  }
  return out;
}
