import type { Day } from './dates';
import type { Paise } from './money';
export type AccountKind = 'bank' | 'current' | 'cash' | 'wallet' | 'card';
export interface Account {
  id: string; name: string; institution?: string; kind: AccountKind; last4?: string;
  /** Other last digits the bank writes for this account, such as its debit card. Added only after the user said yes. */
  digits?: string[];
  /** When the starting balance was typed. A message from earlier that same day may already be in it. */
  openedAt?: number;
  /** Money in the account on openingDate. For a card this is what is owed, saved as a positive number. */
  opening: Paise; openingDate: Day;
  creditLimit?: Paise; statementDay?: number; dueDay?: number; minDue?: Paise;
  archived?: boolean; order: number; updatedAt: number; deleted?: boolean;
}
/**
 * expense   money spent (from a bank, cash or card)
 * income    money earned or received
 * transfer  between two of your own accounts. To a card it is a card repayment.
 * refund    a purchase that came back
 * settle    money given to or taken from a friend to clear a shared bill
 * adjust    a visible correction so that Arc matches the real balance
 */
export type TxnType = 'expense' | 'income' | 'transfer' | 'refund' | 'settle' | 'adjust';
export type TxnStatus = 'ok' | 'failed' | 'reversed';
export type Method = 'UPI' | 'Debit card' | 'Credit card' | 'Cash' | 'Bank transfer' | 'ATM' | 'Auto debit' | 'Other';
export type Source = 'manual' | 'ask' | 'paste' | 'statement' | 'email' | 'sms' | 'app';
/** done: the day this friend paid the friend who covered the bill. It is not your money, only a tick for your records. */
export interface Share { name: string; share: Paise; done?: Day }
export interface Change { at: number; what: string }
export interface Txn {
  id: string; type: TxnType; status: TxnStatus;
  amount: Paise;
  /** adjust and settle can go either way. */
  dir?: 'in' | 'out';
  /** null only when a friend paid for a shared bill. */
  accountId: string | null; toAccountId?: string;
  date: Day; time?: string;
  desc: string; category: string; method: Method; note?: string; ref?: string;
  source: Source; reviewed: boolean; flagged?: boolean;
  /** Which app the notification came from, when source is app. */
  via?: string;
  /** Other ways the same payment was also told: sms, email or another app. */
  also?: string[];
  /** The account is the usual one for payment apps, not named by the message. A bank message may still correct it. */
  assumed?: boolean;
  refundOf?: string;
  /** The day a failed or reversed payment came back, so the same notice is not used twice. */
  undoneOn?: Day;
  /** On a refund: how the money that came back is shared, in the same proportions as the bill. */
  split?: { paidBy: string | null; mine: Paise; others: Share[]; how?: 'equal' | 'amount' | 'percent' | 'parts'; /** The percentages or parts typed, mine first. */ of?: number[] };
  person?: string;
  /** For settle: the bills this payment is for. Plus when the friend pays you, minus when you pay them. Without it the oldest bills are cleared first. */
  forBills?: { id: string; amount: Paise }[];
  history?: Change[];
  createdAt: number; updatedAt: number; deleted?: boolean;
}
export interface Category { id: string; name: string; kind: 'expense' | 'income'; custom?: boolean; updatedAt: number; deleted?: boolean }
/** Remembers "this shop is Food" after you correct it once. */
export interface Rule { id: string; category: string; updatedAt: number; deleted?: boolean }
/** A friend you share bills with. id is the name in small letters, which is how bills point to them. */
export interface Person { id: string; name: string; phone?: string; reminded?: number; updatedAt: number; deleted?: boolean }
/** What the user plans for each week, month or year. */
export interface Budget { period: 'week' | 'month' | 'year'; startDay: number; income: Paise; limit: Paise }
/** From an older Arc. Kept so nothing in a phone or backup is lost, but no longer shown. */
export interface NoSpendDay { id: Day; updatedAt: number; deleted?: boolean }
export interface Settings {
  name: string; currency: string; onboarded: boolean; reminderTime: string; autoAdd: boolean; streakOn: boolean; budget?: Budget; hideAmounts: boolean;
  pin?: { salt: string; hash: string };
  sheetUrl?: string; sheetKey?: string; sheetEmail?: boolean; sheetV?: number; smsLast?: number;
  /** The last real bank message. smsLast also counts tests, which only prove that the link works. */
  bankLast?: number;
  /** The user has chosen themself whether clear messages are saved, so Arc leaves that switch alone. */
  autoSet?: boolean;
  /** Google Pay, PhonePe and Paytm do not say which bank account was used. This one is taken then. */
  upiAccount?: string;
  /** The last messages that arrived and what became of each. Stays on this phone. */
  inboxLog?: Arrived[]; /** When each part of automatic tracking was last seen working. Stays on this phone. */ track?: Track; inboxCheck?: number; cursor?: number; inboxCursor?: number; lastSync?: number; lastSyncTry?: number; syncError?: string;
  aiKey?: string; aiModel?: string; lastBackup?: number; installDismissed?: boolean;
}
export type Way = 'sms' | 'app' | 'email';
export interface Arrived { id: string; at: number; text: string; from: string; what: 'saved' | 'waits' | 'repeat' | 'test' | 'no'; why?: string; way?: Way; bank?: string; dir?: 'in' | 'out' }
export interface Track {
  /** The last real bank message, notification and email that reached the Sheet. */
  sms?: number; app?: number; email?: number;
  /** The last test each shortcut sent. */
  testSms?: number; testApp?: number;
  /** A notification came, but without an amount in it. The iPhone hides it when previews are off. */
  bare?: number; bareApp?: string;
  /** A notification came without the name of its app. An older Arc Alerts does that on some iPhones. */
  nameless?: number;
  /** The last payment saved without a tap, and the last message that could not be read. */
  saved?: number; savedId?: string; failed?: number; failedWhy?: string;
  /** Arc sent itself a test through the same link the shortcuts use. */
  line?: number; lineError?: string;
}
export interface Candidate {
  id: string; source: Source; via?: string; also?: string[]; assumed?: boolean; raw?: string;
  kind: 'expense' | 'income' | 'transfer' | 'refund' | 'reversal' | 'failed';
  amount: Paise; date: Day; time?: string; desc: string; category: string; method: Method; ref?: string;
  bank?: string; last4?: string; balance?: Paise;
  accountId: string | null; toAccountId?: string;
  dup: 'none' | 'exact' | 'maybe'; dupOf?: string;
  /** An entry already in Arc that looks like the other half of a transfer between your own accounts. */
  pairWith?: string;
  /** For refunds and reversals: the purchase it belongs to. */
  original?: string;
  /** Everything is certain except the category. */
  certain?: boolean;
  /** Saved by itself with a guessed category, so it is marked to check. */
  guessed?: boolean;
  /** A friend with an open bill whose name or number fits. sure: the amount fits a bill too. Worked out fresh each time. */
  friend?: { name: string; sure: boolean };
  /** What the user chose: this friend is settling up, or null for "no, it is not". */
  person?: string | null;
  /** Things the user has already said no to. */
  ignore?: ('dup' | 'pair')[];
  sure: boolean; why?: string; createdAt: number; updatedAt: number; deleted?: boolean;
}
export interface ChatMsg { id: string; who: 'me' | 'arc'; text: string; at: number; draft?: Partial<Txn> & { amount: Paise; type: TxnType }; saved?: string; txns?: string[]; deleted?: boolean; updatedAt: number }
