import { useSyncExternalStore } from 'react';
import type { Account, Candidate, Category, Change, ChatMsg, NoSpendDay, Person, Rule, Settings, Txn } from '../core/types';
import { EXPENSE_CATS, INCOME_CATS, ruleKey } from '../core/categories';
import { setCurrency } from '../core/money';
import { problem } from '../core/ledger';
import { acceptCandidate, payer, sameRef, settleCandidates } from '../core/ingest';
import { goodBudget } from '../core/budget'; import { keyOf } from '../core/split';
import { uid } from '../core/id';
import { cleanRow, goodCurrency } from '../core/clean';
import { readAll, write, type Table, type Write } from './db';
export interface State { ready: boolean; error?: string; accounts: Account[]; txns: Txn[]; categories: Category[]; rules: Rule[]; nospend: NoSpendDay[]; people: Person[]; queue: Candidate[]; chat: ChatMsg[]; settings: Settings }
export const DEFAULTS: Settings = { name: '', currency: 'INR', onboarded: false, reminderTime: '21:30', autoAdd: false, streakOn: false, hideAmounts: false };
let state: State = { ready: false, accounts: [], txns: [], categories: [], rules: [], nospend: [], people: [], queue: [], chat: [], settings: DEFAULTS };
const subs = new Set<() => void>(); const chan = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('arc') : null;
export const get = () => state;
function set(p: Partial<State>) { state = { ...state, ...p }; if (p.settings) setCurrency(p.settings.currency); subs.forEach((f) => f()); }
export const useArc = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, get);
/** Tables that travel to the user's own Google Sheet, when that is switched on. */
export const SYNCED = ['accounts', 'txns', 'categories', 'rules', 'nospend', 'people'] as const; export type Synced = (typeof SYNCED)[number];
const isSynced = (t: string): t is Synced => (SYNCED as readonly string[]).includes(t);
let stamp = 0; export const nowStamp = () => (stamp = Math.max(Date.now(), stamp + 1));
/** A phone with a fast clock can leave times from the future. Later edits here must still count as newer. */
const seen = (rows: { updatedAt?: number }[] = []) => { for (const r of rows) if (r.updatedAt! > stamp && Number.isSafeInteger(r.updatedAt! + 1e9)) stamp = r.updatedAt!; };
/** Saves go one after another, so two at the same moment can never undo each other. */
let tail: Promise<unknown> = Promise.resolve(); const inOrder = <T,>(f: () => Promise<T>): Promise<T> => { const p = tail.then(f); tail = p.catch(() => {}); return p; };
/** Goes up when everything is erased, so a sync that was already running cannot bring anything back. */
let life = 0; export const lifeNo = () => life;

export const load = () => inOrder(reload);
async function reload() {
  try {
    const d = await readAll(); const settings = { ...DEFAULTS, ...(d.meta.find((m) => m.id === 'settings') ?? {}) }; delete (settings as any).id;
    let categories = d.categories as Category[];
    if (!categories.length) { categories = [...EXPENSE_CATS.map((c) => ({ id: 'e:' + c, name: c, kind: 'expense' as const, updatedAt: 0 })), ...INCOME_CATS.map((c) => ({ id: 'i:' + c, name: c, kind: 'income' as const, updatedAt: 0 }))]; await write([{ table: 'categories', put: categories }]); }
    for (const t of SYNCED) seen(d[t]); set({ ready: true, error: undefined, settings, categories, accounts: d.accounts, txns: d.txns, rules: d.rules, nospend: d.nospend, people: d.people, queue: d.queue, chat: d.chat.sort((a, b) => a.at - b.at) });
  } catch (e) { set({ ready: true, error: 'Arc could not open its storage on this device. Close private browsing, free some space, then open Arc again.' }); console.error(e); }
}
if (chan) chan.onmessage = (e) => { if (e.data === 'erase') life++; void load(); };
/** Saves first, then shows. If saving fails the screen never pretends it worked. */
type Part = { table: Exclude<Table, 'meta' | 'dirty'>; put?: any[]; del?: string[] };
export const commit = (parts: Part[], opt: { fromSync?: boolean; settings?: Partial<Settings>; still?: () => boolean } = {}) => inOrder(async () => {
  if (opt.still && !opt.still()) throw new Error('This was switched off.');
  const ws: Write[] = parts.map((p) => ({ table: p.table, put: p.put, del: p.del })); const dirty = opt.fromSync ? [] : parts.filter((p) => isSynced(p.table)).flatMap((p) => (p.put ?? []).map((r) => ({ id: `${p.table}|${r.id}`, at: r.updatedAt })));
  if (dirty.length) ws.push({ table: 'dirty', put: dirty }); const settings = opt.settings ? { ...state.settings, ...opt.settings } : undefined; if (settings) ws.push({ table: 'meta', put: [{ id: 'settings', ...settings } as any] });
  await write(ws); const next: Partial<State> = settings ? { settings } : {};
  for (const p of parts) { if (isSynced(p.table)) seen(p.put); const cur = ((next as any)[p.table] ?? (state as any)[p.table]) as { id: string }[]; const m = new Map(cur.map((r) => [r.id, r])); p.del?.forEach((id) => m.delete(id)); p.put?.forEach((r) => m.set(r.id, r)); (next as any)[p.table] = [...m.values()]; }
  set(next); chan?.postMessage(1); if (dirty.length) onChange?.();
});
/** What still has to go to the Sheet. */
export const waiting = async () => (await readAll()).dirty as { id: string; at: number }[];
export const markWaiting = (rows: { id: string; at: number }[]) => inOrder(() => write([{ table: 'dirty', put: rows.map(({ id, at }) => ({ id, at })) as any[] }]));
/** Forgets only what was sent, and only if it has not been changed again meanwhile. */
export const markSent = (rows: { id: string; at: number }[]) => inOrder(async () => { const now = new Map((await waiting()).map((x) => [x.id, x.at])); await write([{ table: 'dirty', del: rows.filter((r) => (now.get(r.id) ?? 0) <= r.at).map((r) => r.id) }]); });
let onChange: (() => void) | undefined; export const whenChanged = (f: () => void) => { onChange = f; };
export const saveSettings = (p: Partial<Settings>) => commit([], { settings: p });
export const ctx = () => ({ accounts: state.accounts, txns: state.txns, rules: state.rules, people: state.people, upiAccount: state.settings.upiAccount });

const NAMES: Partial<Record<keyof Txn, string>> = { amount: 'amount', date: 'date', desc: 'name', category: 'category', accountId: 'account', toAccountId: 'to account', type: 'type', status: 'status', note: 'note', method: 'method', split: 'shares', dir: 'direction', person: 'friend', forBills: 'bills', flagged: 'flag' };
export async function saveTxn(t: Omit<Txn, 'id' | 'createdAt' | 'updatedAt' | 'history'> & { id?: string }): Promise<string> {
  const p = problem(t as Txn); if (p) throw new Error(p); const old = t.id ? state.txns.find((x) => x.id === t.id) : undefined; const at = nowStamp(); const id = t.id ?? uid();
  const changed = old ? (Object.keys(NAMES) as (keyof Txn)[]).filter((k) => JSON.stringify(old[k] ?? null) !== JSON.stringify((t as any)[k] ?? null)) : []; const hist: Change[] = old ? [...(old.history ?? []), ...(changed.length ? [{ at, what: 'Changed ' + changed.map((k) => (k === 'amount' ? `amount from ${(old.amount / 100).toFixed(2)}` : k === 'date' ? `date from ${old.date}` : k === 'category' ? `category from ${old.category}` : NAMES[k])).join(', ') }] : [])] : [];
  const next: Txn = { ...(old ?? {}), ...(t as any), id, createdAt: old?.createdAt ?? at, updatedAt: at, history: hist }; const parts: Parameters<typeof commit>[0] = [{ table: 'txns', put: [next] }];
  // Remember a corrected category for the next time this shop shows up.
  const key = ruleKey(next.desc); if ((next.type === 'expense' || next.type === 'income') && key.length > 2 && (old ? old.category !== next.category : next.category !== 'Other' && next.category !== 'Other Income')) parts.push({ table: 'rules', put: [{ id: `${next.type}:${key}`, category: next.category, updatedAt: at }] });
  await commit(parts); return id;
}
const touch = (t: Txn, x: Partial<Txn>, what?: string): Txn => { const at = nowStamp(); return { ...t, ...x, updatedAt: at, history: what ? [...(t.history ?? []), { at, what }] : t.history }; };
export async function patchTxn(id: string, x: Partial<Txn>, what?: string) { const t = state.txns.find((y) => y.id === id); if (t) await commit([{ table: 'txns', put: [touch(t, x, what)] }]); }
export const removeTxn = (id: string) => patchTxn(id, { deleted: true }, 'Deleted'); export const restoreTxn = (id: string) => patchTxn(id, { deleted: false }, 'Brought back');
/** Several entries change together or not at all. Returns a way to take it back. */
export async function patchMany(list: { id: string; x: Partial<Txn>; what: string }[]) { await commit([{ table: 'txns', put: list.flatMap((l) => { const t = state.txns.find((y) => y.id === l.id); return t ? [touch(t, l.x, l.what)] : []; }) }]); }
export const removeMany = (ids: string[]) => patchMany(ids.map((id) => ({ id, x: { deleted: true }, what: 'Deleted' }))); export const restoreMany = (ids: string[]) => patchMany(ids.map((id) => ({ id, x: { deleted: false }, what: 'Brought back' })));
/** Saves a friend's name and number. A new name is changed on every bill and payment too, so their history stays in one piece. */
export async function savePerson(old: string, p: { name: string; phone?: string }) {
  const name = p.name.trim().replace(/\s+/g, ' '); if (!name) throw new Error('Type a name.'); if (keyOf(name) === 'you' || keyOf(name) === 'me') throw new Error('Use their own name, so you can tell them apart.'); const from = keyOf(old), to = keyOf(name);
  const taken = to !== from && (state.txns.some((t) => !t.deleted && (keyOf(t.person ?? '') === to || keyOf(t.split?.paidBy ?? '') === to || t.split?.others.some((o) => keyOf(o.name) === to))) || state.people.some((x) => x.id === to && !x.deleted)); if (taken) throw new Error(`You already have a friend called ${name}. Add a last name to tell them apart.`);
  const was = state.people.find((x) => x.id === from); const put: Person[] = [{ ...(was ?? {}), id: to, name, phone: p.phone, updatedAt: nowStamp(), deleted: undefined }]; if (was && to !== from) put.push({ ...was, deleted: true, updatedAt: nowStamp() });
  const swap = (n: string) => (keyOf(n) === from ? name : n); const txns = !old || old === name ? [] : state.txns.filter((t) => keyOf(t.person ?? '') === from || keyOf(t.split?.paidBy ?? '') === from || t.split?.others.some((o) => keyOf(o.name) === from))
    .map((t) => touch(t, { ...(t.person ? { person: swap(t.person) } : {}), ...(t.split ? { split: { ...t.split, paidBy: t.split.paidBy === null ? null : swap(t.split.paidBy), others: t.split.others.map((o) => ({ ...o, name: swap(o.name) })) } } : {}) }, `Friend renamed from ${old} to ${name}`));
  await commit([{ table: 'people', put }, { table: 'txns', put: txns }]);
}
export async function reminded(name: string) { const id = keyOf(name); const p = state.people.find((x) => x.id === id && !x.deleted); await commit([{ table: 'people', put: [{ ...(p ?? { id, name: name.trim() }), reminded: Date.now(), updatedAt: nowStamp() }] }]); }
export async function saveAccount(a: Omit<Account, 'updatedAt' | 'order'> & { order?: number }) { const was = state.accounts.find((x) => x.id === a.id); const openedAt = was && was.opening === a.opening && was.openingDate === a.openingDate ? was.openedAt : Date.now(); await commit([{ table: 'accounts', put: [{ ...a, openedAt, order: a.order ?? state.accounts.length, updatedAt: nowStamp() }] }]); }
export async function saveCategory(name: string, kind: Category['kind']) { const n = name.trim(); if (!n) throw new Error('Type a name.'); if (state.categories.some((c) => !c.deleted && c.kind === kind && c.name.toLowerCase() === n.toLowerCase())) throw new Error('That category already exists.'); await commit([{ table: 'categories', put: [{ id: `${kind[0]}:${n}`, name: n, kind, custom: true, updatedAt: nowStamp() }] }]); }
export async function removeCategory(c: Category) { const other = c.kind === 'expense' ? 'Other' : 'Other Income'; await commit([{ table: 'categories', put: [{ ...c, deleted: true, updatedAt: nowStamp() }] }, { table: 'rules', put: state.rules.filter((r) => r.category === c.name).map((r) => ({ ...r, deleted: true, updatedAt: nowStamp() })) }, { table: 'txns', put: state.txns.filter((t) => t.category === c.name && !t.deleted).map((t) => touch(t, { category: other }, `Category ${c.name} was removed`)) }]); }

/** The waiting list is checked again each time, so it always reflects what has already been saved. */
export const reviewList = () => settleCandidates([...state.queue].sort((a, b) => (a.date + (a.time ?? '') < b.date + (b.time ?? '') ? -1 : 1)), ctx());
export interface Accepted { saved: string[]; failed: { c: Candidate; why: string }[]; /** Pass the whole result to undoAccept to take it all back. */ undo: { txns: Txn[]; rules: Rule[]; queue: Candidate[] } }
/** `trusted` is used for a statement, whose repeats were already worked out as one batch. */
let turn: Promise<unknown> = Promise.resolve(); export const accept = (list: Candidate[], trusted = false): Promise<Accepted> => { const p = turn.then(() => acceptNow(list, trusted)); turn = p.catch(() => {}); return p; };
async function acceptNow(list: Candidate[], trusted: boolean): Promise<Accepted> {
  const saved: string[] = [], failed: Accepted['failed'] = []; const work = ctx(); const txns0 = new Map(work.txns.map((t) => [t.id, t])), rules0 = new Map(work.rules.map((r) => [r.id, r])), queue0 = new Map(state.queue.map((q) => [q.id, q])); const puts = new Map<string, Txn>(), rules = new Map<string, Rule>(); const done: string[] = [];
  for (const c0 of list) {
    const c = trusted ? c0 : settleCandidates([c0], work)[0]; if (!trusted && c.dup !== 'none' && c0.dup === 'none') { failed.push({ c, why: 'This looks like a repeat of one just saved.' }); continue; }
    const other = !trusted && c.pairWith && c.pairWith !== c0.pairWith ? work.txns.find((t) => t.id === c.pairWith) : undefined; if (other && !(c.ref && sameRef(other.ref, c.ref))) { failed.push({ c, why: 'This may be the other half of one just saved. Look at it once, then save it.' }); continue; }
    try { for (const t0 of acceptCandidate(c, work)) { const t = { ...t0, updatedAt: nowStamp() }; puts.set(t.id, t); if (!saved.includes(t.id)) saved.push(t.id); work.txns = [...work.txns.filter((x) => x.id !== t.id), t]; } done.push(c.id); const k = ruleKey(c.desc); if (k.length > 2 && !trusted && (c.kind === 'expense' || c.kind === 'income') && !c.pairWith && !payer(c) && !/^Other( Income)?$/.test(c.category)) rules.set(`${c.kind}:${k}`, { id: `${c.kind}:${k}`, category: c.category, updatedAt: nowStamp() }); }
    catch (e) { failed.push({ c, why: (e as Error).message }); }
  }
  await commit([{ table: 'txns', put: [...puts.values()] }, { table: 'rules', put: [...rules.values()] }, { table: 'queue', del: done }]);
  // Each row to go back to carries the time of the version it replaces, so a later change by the user is never overwritten.
  const back = <T extends { id: string; updatedAt: number; deleted?: boolean }>(now: Map<string, T>, was: Map<string, T>) => [...now.values()].map((x): T => ({ ...(was.get(x.id) ?? { ...x, deleted: true }), updatedAt: x.updatedAt }));
  return { saved, failed, undo: { txns: back(puts, txns0), rules: back(rules, rules0), queue: done.flatMap((id) => queue0.get(id) ?? []) } };
}
/** Takes back everything one accept() did: new entries go, joined or cancelled ones return to how they were, and waiting items wait again. */
export async function undoAccept(r: Pick<Accepted, 'undo'>) {
  const same = <T extends { id: string; updatedAt: number }>(cur: T[], l: T[]) => { const m = new Map(cur.map((x) => [x.id, x.updatedAt])); return l.filter((x) => m.get(x.id) === x.updatedAt); }; const txns = same(state.txns, r.undo.txns), rules = same(state.rules, r.undo.rules);
  await commit([{ table: 'txns', put: txns.map((t) => touch(t, {}, 'Undone')) }, { table: 'rules', put: rules.map((x) => ({ ...x, updatedAt: nowStamp() })) }, { table: 'queue', put: txns.length ? r.undo.queue : [] }]);
}
export const queueAdd = (cs: Candidate[]) => commit([{ table: 'queue', put: cs }]); export const queueDrop = (ids: string[]) => commit([{ table: 'queue', del: ids }]);

export interface Backup { app: 'arc-finance'; version: 1; at: string; settings: Partial<Settings>; accounts: Account[]; txns: Txn[]; categories: Category[]; rules: Rule[]; nospend: NoSpendDay[]; people: Person[]; queue: Candidate[] }
export function makeBackup(): Backup { const { pin: _p, sheetKey: _k, sheetUrl: _u, aiKey: _a, cursor: _c, inboxCursor: _i, inboxLog: _l, track: _t, inboxCheck: _n, upiAccount: _w, ...settings } = state.settings; const { accounts, txns, categories, rules, nospend, people, queue } = state; return { app: 'arc-finance', version: 1, at: new Date().toISOString(), settings, accounts, txns, categories, rules, nospend, people, queue }; }
const DAMAGED = 'This backup file is damaged, so nothing was changed.';
export function readBackup(text: string): Backup {
  let b: any; try { b = JSON.parse(text.replace(/^\ufeff/, '')); } catch { throw new Error('This file is not an Arc backup.'); }
  if (b?.app !== 'arc-finance' || !Array.isArray(b.accounts) || !Array.isArray(b.txns)) throw new Error('This file is not an Arc backup.');
  if (b.version > 1) throw new Error('This backup is from a newer Arc. Update Arc first, then restore.');
  // Money rows are never dropped quietly: one bad row and the file is refused. Smaller things that cannot be read are left out.
  const must = <T,>(t: Synced) => b[t].map((r: any) => { const x = cleanRow(t, r); if (!x) throw new Error(DAMAGED); return x as T; }) as T[]; const may = <T,>(t: Synced | 'queue') => (Array.isArray(b[t]) ? b[t].map((r: any) => cleanRow(t, r)).filter(Boolean) : []) as T[];
  const s = b.settings && typeof b.settings === 'object' ? b.settings : {}; const settings: Partial<Settings> = {}; if (typeof s.name === 'string') settings.name = s.name.slice(0, 60); if (goodCurrency(s.currency)) settings.currency = s.currency; if (/^([01]\d|2[0-3]):[0-5]\d$/.test(s.reminderTime)) settings.reminderTime = s.reminderTime; for (const k of ['autoAdd', 'streakOn'] as const) if (typeof s[k] === 'boolean') settings[k] = s[k]; const bud = goodBudget(s.budget); if (bud) settings.budget = bud;
  return { app: 'arc-finance', version: 1, at: typeof b.at === 'string' ? b.at : '', settings, accounts: must('accounts'), txns: must('txns'), categories: may('categories'), rules: may('rules'), nospend: may('nospend'), people: may('people'), queue: may('queue') };
}
/** Adds everything in the file. When both have the same entry, the newer one is kept. */
export async function restore(b: Backup) {
  const newer = (t: Synced | 'queue') => { const cur = new Map((state[t] as any[]).map((r) => [r.id, r])); return (b[t] as any[]).filter((r) => !cur.has(r.id) || cur.get(r.id).updatedAt < r.updatedAt).filter((r) => t !== 'queue' || !state.txns.some((x) => x.id === r.id)); };
  const { name, currency, reminderTime, autoAdd, streakOn, budget } = b.settings; await commit([...SYNCED, 'queue' as const].map((t) => ({ table: t, put: newer(t) })), { settings: { ...(name && !state.settings.name ? { name } : {}), ...(currency ? { currency } : {}), ...(reminderTime ? { reminderTime } : {}), ...(autoAdd !== undefined ? { autoAdd } : {}), ...(streakOn !== undefined ? { streakOn } : {}), ...(budget && !state.settings.budget ? { budget } : {}), onboarded: true } });
}
const ALL: Table[] = ['accounts', 'txns', 'categories', 'rules', 'nospend', 'people', 'queue', 'chat', 'meta', 'dirty'];
export function eraseAll(): Promise<void> { life++; chan?.postMessage('erase'); return inOrder(async () => { await write(ALL.map((table) => ({ table, clear: true }))); state = { ...state, accounts: [], txns: [], rules: [], nospend: [], people: [], queue: [], chat: [], categories: [], settings: DEFAULTS }; await reload(); chan?.postMessage('erase'); }); }
