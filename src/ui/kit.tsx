import { createContext, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { X, ArrowLeftRight, Utensils, ShoppingBasket, Bus, Fuel, ShoppingBag, Clapperboard, GraduationCap, ReceiptText, House, HeartPulse, Repeat, Plane, User, Banknote, Landmark, CircleDot, Users, Briefcase, Laptop, Percent, RotateCcw, Wallet, CreditCard, Scale, Check } from 'lucide-react';
import type { Account, Txn } from '../core/types';
import { fmt, type Paise } from '../core/money';
import { incomeOf, isCard, kindLabel, live } from '../core/ledger';
import { niceDay, niceTime } from '../core/dates';
import { useArc } from '../data/store';
export type Tab = 'home' | 'activity' | 'split' | 'accounts' | 'insights' | 'ask' | 'settings';
export interface Ui { tab: Tab; go(t: Tab, arg?: unknown): void; arg: unknown; sheet(n: ReactNode): void; close(): void; toast(text: string, undo?: () => void): void }
export const UiCtx = createContext<Ui>(null as unknown as Ui); export const useUi = () => useContext(UiCtx);

export function Sheet({ title, children, onClose, foot }: { title: string; children: ReactNode; onClose?: () => void; foot?: ReactNode }) {
  const ui = useUi(); const close = onClose ?? ui.close; const ref = useRef<HTMLDivElement>(null); const id = useId();
  useEffect(() => { const was = document.activeElement as HTMLElement | null; if (!ref.current?.contains(was)) ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; addEventListener('keydown', k); return () => { removeEventListener('keydown', k); was?.focus?.(); }; }, []);
  return <div className="scrim" onClick={(e) => e.target === e.currentTarget && close()}><div className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
    <header className="sheet-h"><h2 id={id}>{title}</h2><button className="icon" aria-label="Close" onClick={close}><X size={20} /></button></header><div className="sheet-b">{children}</div>{foot && <footer className="sheet-f">{foot}</footer>}</div></div>;
}
export const Money = ({ v, sign, className = '' }: { v: Paise; sign?: boolean; className?: string }) => { const hide = useArc().settings.hideAmounts; const t = hide ? '••••' : (sign && v > 0 ? '+' : '') + fmt(v); return <span className={'num ' + className} style={{ '--n': t.length } as CSSProperties}>{t}</span>; };
export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
export const Err = ({ children }: { children?: ReactNode }) => (children ? <p className="err" role="alert">{children}</p> : null);
export function Chips<T extends string>({ value, options, onChange, label, wrap }: { value: T | null | undefined; options: { v: T; t: ReactNode }[]; onChange: (v: T) => void; label: string; wrap?: boolean }) { return <div className={'chips' + (wrap ? ' wrap' : '')} role="group" aria-label={label}>{options.map((o) => <button type="button" key={o.v} className="chip" aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.t}</button>)}</div>; }
export const Toggle = ({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint?: string }) => <button type="button" className="line" role="switch" aria-checked={on} onClick={() => set(!on)}><span className="grow"><b>{label}</b>{hint && <small>{hint}</small>}</span><i className="sw" /></button>;
export const Empty = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => <div className="empty"><b>{title}</b>{children && <p>{children}</p>}{action}</div>;
export function useBusy(): [boolean, string, (f: () => Promise<unknown>) => Promise<void>, (s: string) => void] { const [b, sb] = useState(false); const [e, se] = useState(''); const lock = useRef(false); return [b, e, async (f) => { if (lock.current) return; lock.current = true; sb(true); se(''); try { await f(); } catch (x) { se((x as Error).message || 'Something went wrong. Nothing was changed.'); } finally { lock.current = false; sb(false); } }, se]; }
/** A two-step button for anything that removes data. */
export function Sure({ children, ask, run, className = 'btn danger' }: { children: ReactNode; ask: string; run: () => void; className?: string }) { const [on, set] = useState(false); useEffect(() => { if (on) { const t = setTimeout(() => set(false), 5000); return () => clearTimeout(t); } }, [on]); return <button type="button" className={className} onClick={() => (on ? run() : set(true))}>{on ? ask : children}</button>; }
const ICON: Record<string, typeof Utensils> = { Food: Utensils, Groceries: ShoppingBasket, Transport: Bus, Fuel, Shopping: ShoppingBag, Entertainment: Clapperboard, Education: GraduationCap, Bills: ReceiptText, Rent: House, Health: HeartPulse, Subscriptions: Repeat, Travel: Plane, Personal: User, 'Cash Withdrawal': Banknote, 'Bank Charges': Landmark, 'Family Support': Users, Salary: Briefcase, Freelance: Laptop, Interest: Percent, Refund: RotateCcw };
export function TxnIcon({ t }: { t: Pick<Txn, 'type' | 'category'> }) { const I = t.type === 'transfer' ? ArrowLeftRight : t.type === 'refund' ? RotateCcw : t.type === 'settle' ? Users : t.type === 'adjust' ? Scale : ICON[t.category] ?? CircleDot; return <i className={'ti ' + t.type}><I size={18} strokeWidth={1.9} /></i>; }
export const AccIcon = ({ a }: { a: Account }) => { const I = isCard(a) ? CreditCard : a.kind === 'cash' ? Banknote : a.kind === 'wallet' ? Wallet : Landmark; return <I size={18} strokeWidth={1.9} />; };
/** How the amount reads: plus for money in, minus for money out, plain for moves between own accounts. */
export function txnSign(t: Txn, view?: string): number { if (t.type === 'transfer') return view ? (t.toAccountId === view ? 1 : -1) : 0; if (t.type === 'income' || t.type === 'refund') return 1; if (t.type === 'expense') return -1; return t.dir === 'in' ? 1 : -1; }
export function TxnRow({ t, open, view, day = true }: { t: Txn; open: (t: Txn) => void; view?: string; day?: boolean }) {
  const s = useArc(); const acc = (id?: string | null) => s.accounts.find((a) => a.id === id); const sg = txnSign(t, view); const dead = !live(t); const a = acc(t.accountId), b = acc(t.toAccountId);
  const sub = [day ? niceDay(t.date) : '', niceTime(t.time), t.type === 'transfer' ? `${a?.name ?? '?'} to ${b?.name ?? '?'}` : a?.name ?? (t.split?.paidBy ? 'Paid by ' + t.split.paidBy : ''), t.type === 'expense' || t.type === 'income' ? t.category : kindLabel(t, acc)].filter(Boolean).join(' · ');
  return <button className={'row' + (dead ? ' dead' : '')} onClick={() => open(t)}><TxnIcon t={t} /><span className="grow"><b>{t.desc}</b><small>{sub}</small></span><span className="right"><Money v={sg * (t.split?.paidBy ? t.split.mine : t.amount) || t.amount} sign={sg > 0} className={dead ? '' : incomeOf(t) || sg > 0 ? 'pos' : t.type === 'transfer' ? 'mov' : ''} />{dead ? <small>{t.status}</small> : t.flagged ? <small className="gold">Flagged</small> : t.split ? <small>{t.split.paidBy ? 'share of' : 'your share'} {s.settings.hideAmounts ? '••' : fmt(t.split.paidBy ? t.amount : t.split.mine)}</small> : !t.reviewed ? <small className="gold">Check</small> : null}</span></button>;
}
export const Tick = () => <Check size={16} strokeWidth={3} />;
