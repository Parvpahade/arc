import type { Account, Txn } from './types';
import { kindLabel } from './ledger';
import { plain } from './money';
/** Text that starts like a formula is made safe, so a spreadsheet never runs it. */
export const cell = (v: string) => { const s = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? "'" + v : v; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(txns: Txn[], accounts: Account[]): string {
  const acc = (id?: string | null) => accounts.find((a) => a.id === id);
  const head = ['Date', 'Time', 'Description', 'Type', 'Category', 'Amount', 'Money in', 'Money out', 'My share', 'Account', 'To account', 'Paid by', 'Reference', 'Status', 'Note', 'Added from', 'Friends'];
  const rows = [...txns].filter((t) => !t.deleted).sort((a, b) => (a.date + (a.time ?? '') < b.date + (b.time ?? '') ? -1 : 1)).map((t) => {
    const out = t.accountId ? t.type === 'expense' || t.type === 'transfer' || t.dir === 'out' : false; const inn = t.type === 'income' || t.type === 'refund' || t.dir === 'in';
    return [t.date, t.time ?? '', t.desc, kindLabel(t, acc), t.category, plain(t.amount), inn ? plain(t.amount) : '', out ? plain(t.amount) : '', t.split ? plain(t.split.mine) : '', acc(t.accountId)?.name ?? (t.split?.paidBy ?? ''), acc(t.toAccountId)?.name ?? '', t.method, t.ref ? 'Ref ' + t.ref : '', t.status === 'ok' ? 'Done' : t.status, t.note ?? '', t.source, t.person ?? t.split?.others.map((o) => `${o.name} ${plain(o.share)}`).join('; ') ?? ''].map((x) => cell(String(x))).join(',');
  });
  return '\ufeff' + [head.join(','), ...rows].join('\r\n') + '\r\n';
}
