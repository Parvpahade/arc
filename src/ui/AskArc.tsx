import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Trash2 } from 'lucide-react';
import type { ChatMsg, Txn } from '../core/types';
import { ask, SUGGESTIONS } from '../core/ask'; import { uid } from '../core/id'; import { today } from '../core/dates'; import { fmt } from '../core/money'; import { kindLabel } from '../core/ledger';
import { commit, get, nowStamp, removeTxn, saveTxn, useArc } from '../data/store';
import { Err, Field, TxnRow, useBusy, useUi } from './kit'; import { AccountPick, TxnForm } from './TxnForm'; import { TxnView } from './TxnView';
const put = (m: ChatMsg[]) => commit([{ table: 'chat', put: m }]);
const msg = (who: ChatMsg['who'], text: string, x: Partial<ChatMsg> = {}): ChatMsg => ({ id: uid(), who, text, at: nowStamp(), updatedAt: Date.now(), ...x });
/** What Arc understood, shown before anything is saved. */
function Draft({ m }: { m: ChatMsg }) {
  const s = useArc(), ui = useUi(); const d = m.draft!; const [busy, err, run] = useBusy(); const saved = m.saved ? s.txns.find((t) => t.id === m.saved) : undefined; const acc = (id?: string | null) => s.accounts.find((a) => a.id === id); const up = (x: Partial<Txn>) => void put([{ ...m, draft: { ...d, ...x }, updatedAt: nowStamp() }]); const cats = s.categories.filter((c) => !c.deleted && c.kind === (d.type === 'income' ? 'income' : 'expense'));
  if (m.saved) return <div className="draft done">{saved && !saved.deleted ? <TxnRow t={saved} open={(t) => ui.sheet(<TxnView id={t.id} />)} /> : <p className="quiet">This entry was removed.</p>}</div>; if (m.deleted) return <p className="quiet">Not saved.</p>;
  const save = () => run(async () => { const id = await saveTxn({ status: 'ok', desc: '', category: 'Other', method: 'Other', date: today(), source: 'ask', reviewed: true, accountId: null, ...d } as Txn); await put([{ ...m, saved: id, updatedAt: nowStamp() }]); ui.toast('Saved', () => void removeTxn(id)); });
  return <div className="draft"><div className="inline"><b className="grow">{d.desc}</b><b className={'num lg ' + (d.type === 'income' || d.type === 'refund' ? 'pos' : '')}>{fmt(d.amount)}</b></div><small>{kindLabel({ ...d, status: 'ok' } as Txn, acc)}</small>
    <span className="lab">{d.type === 'transfer' ? 'From' : d.type === 'expense' ? 'Paid from' : 'Into'}</span><AccountPick label="Account" value={d.accountId} onChange={(id) => up({ accountId: id })} />{d.type === 'transfer' && <><span className="lab">To</span><AccountPick label="To account" value={d.toAccountId} not={d.accountId} onChange={(id) => up({ toAccountId: id })} /></>}
    <div className="two">{d.type !== 'transfer' && <Field label="Category"><select value={d.category} onChange={(e) => up({ category: e.target.value })}>{cats.map((c) => <option key={c.id}>{c.name}</option>)}</select></Field>}<Field label="Date"><input type="date" max={today()} value={d.date ?? today()} onChange={(e) => e.target.value && up({ date: e.target.value })} /></Field></div>
    <Err>{err}</Err><div className="inline end"><button className="btn sm" onClick={() => void put([{ ...m, deleted: true, updatedAt: nowStamp() }])}>Cancel</button><button className="btn sm" onClick={() => ui.sheet(<TxnForm init={{ ...d, source: 'ask' } as Txn} onSaved={(id) => void put([{ ...m, saved: id, updatedAt: nowStamp() }])} />)}>Edit</button><button className="btn main sm" disabled={busy} onClick={save}>Save</button></div></div>;
}
export function AskArc() {
  const s = useArc(), ui = useUi(); const [q, setQ] = useState(''); const [wait, setWait] = useState(false); const end = useRef<HTMLDivElement>(null); const chat = s.chat; const lock = useRef(false);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat.length, wait]);
  const send = async (text: string) => {
    const t = text.trim(); if (!t || lock.current) return; lock.current = true; setQ(''); const st = get(); const before = st.chat.slice(-6).map((m) => ({ who: m.who, text: m.text }));
    try {
      await put([msg('me', t)]); let a = ask(t, { accounts: st.accounts, txns: st.txns, categories: st.categories, rules: st.rules, budget: st.settings.budget });
      if (!a.understood && st.settings.aiKey && st.settings.aiModel) { setWait(true); try { const { askGemini } = await import('../data/gemini'); a = await askGemini(t, before, st); } catch (e) { a = { text: (e as Error).message, understood: true }; } }
      await put([msg('arc', a.text, { draft: a.draft as ChatMsg['draft'], txns: a.txns })]);
    } catch { ui.toast('That could not be saved on this phone. Try again.'); } finally { setWait(false); lock.current = false; }
  };
  const clear = async () => { const old = get().chat; await commit([{ table: 'chat', del: old.map((m) => m.id) }]); ui.toast('Chat cleared', () => void put(old)); };
  return <div className="page ask"><header className="top"><h1>Ask Arc</h1>{chat.length > 0 && <button className="icon" aria-label="Clear chat" onClick={clear}><Trash2 size={18} /></button>}</header>
    <div className="chat" aria-live="polite">{!chat.length && <div className="hello"><h2>Ask about your money, or tell me what you spent.</h2><p>Answers are added up on this phone from your own entries. Try one:</p><div className="stack">{['250 on lunch from cash', ...SUGGESTIONS].map((x) => <button className="try" key={x} onClick={() => void send(x)}>{x}</button>)}</div></div>}
      {chat.map((m) => <div key={m.id} className={'msg ' + m.who}>{m.text && <p className="bub">{s.settings.hideAmounts && m.who === 'arc' ? m.text.replace(/(₹|\$|€|£|[A-Z]{2,3}\s?)\s?[\d,]+(\.\d+)?/g, '••••') : m.text}</p>}{m.draft && <Draft m={m} />}{!!m.txns?.length && <div className="list">{m.txns.map((id) => { const t = s.txns.find((x) => x.id === id && !x.deleted); return t ? <TxnRow key={id} t={t} open={(x) => ui.sheet(<TxnView id={x.id} />)} /> : null; })}</div>}</div>)}
      {wait && <div className="msg arc"><p className="bub typing" aria-label="Thinking"><i /><i /><i /></p></div>}<div ref={end} className="chat-end" /></div>
    <form className="ask-in" onSubmit={(e) => { e.preventDefault(); void send(q); }}><input aria-label="Ask or add" placeholder="Ask, or type: 250 on lunch" value={q} maxLength={300} onChange={(e) => setQ(e.target.value)} enterKeyHint="send" autoComplete="off" /><button className="icon main" aria-label="Send" disabled={!q.trim() || wait}><ArrowUp size={20} /></button></form></div>;
}
