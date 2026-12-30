import { useState } from 'react';
import { CircleAlert, CircleCheck, OctagonAlert, Target } from 'lucide-react';
import type { Budget } from '../core/types'; import { parseAmount, plain } from '../core/money'; import { gauge, PERIODS, type Gauge as G } from '../core/budget';
import { saveSettings, useArc } from '../data/store'; import { Err, Field, Money, Sheet, Sure, useBusy, useUi } from './kit'; import { useHide } from './Split';
const WORD = { week: 'week', month: 'month', year: 'year' } as const;
export interface Plan { period: Budget['period']; day: string; income: string; limit: string }
export const planOf = (b?: Budget): Plan => ({ period: b?.period ?? 'month', day: String(b?.startDay ?? 1), income: b?.income ? plain(b.income) : '', limit: b?.limit ? plain(b.limit) : '' });
export function readPlan(p: Plan): Budget { const limit = parseAmount(p.limit); if (!limit || limit < 0) throw new Error('Type how much you plan to spend, for example 10000.'); const income = p.income.trim() ? parseAmount(p.income) : 0; if (income == null || income < 0) throw new Error('Money received should be a number, like 20000.'); return { period: p.period, startDay: Number(p.day) || 1, income, limit }; }
export function PlanFields({ p, set }: { p: Plan; set: (p: Plan) => void }) {
  const inc = parseAmount(p.income), lim = parseAmount(p.limit);
  return <><div className="field"><span>Plan for each</span><div className="seg" role="group" aria-label="Plan for each">{PERIODS.map((x) => <button type="button" key={x.v} aria-pressed={p.period === x.v} onClick={() => set({ ...p, period: x.v })}>{x.t}</button>)}</div></div>
    <Field label={`Money you receive in a ${WORD[p.period]}`}><input inputMode="decimal" autoComplete="off" value={p.income} onChange={(e) => set({ ...p, income: e.target.value })} placeholder="0" /></Field>
    <Field label={`How much you plan to spend in a ${WORD[p.period]}`} hint="It is marked on the half circle on Home. The whole half circle is the money you receive."><input inputMode="decimal" autoComplete="off" value={p.limit} onChange={(e) => set({ ...p, limit: e.target.value })} placeholder="0" /></Field>
    {!!inc && !!lim && lim > inc && <p className="tip gold">This is more than you receive.</p>}
    {p.period === 'month' && <Field label="The month starts on day" hint="Choose the day your money comes in, if you like."><select value={p.day} onChange={(e) => set({ ...p, day: e.target.value })}>{Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></Field>}</>;
}
export function BudgetForm() {
  const s = useArc(), ui = useUi(); const [p, set] = useState(() => planOf(s.settings.budget)); const [busy, err, run] = useBusy(); const save = () => run(async () => { await saveSettings({ budget: readPlan(p) }); ui.close(); ui.toast('Spending limit saved'); });
  return <Sheet title="Spending limit" foot={<><Err>{err}</Err><button className="btn main" disabled={busy} onClick={save}>Save</button></>}><form onSubmit={(e) => { e.preventDefault(); void save(); }}><PlanFields p={p} set={set} /><button type="submit" hidden /></form>{s.settings.budget && <Sure className="btn danger" ask="Tap again to remove" run={() => run(async () => { await saveSettings({ budget: undefined }); ui.close(); ui.toast('Limit removed'); })}>Remove the limit</Sure>}</Sheet>;
}
/** Exactly half a circle, 180 degrees, for all the money of the period. Red is spent, green is left up to the limit, grey is beyond the limit, and a line marks the limit. */
function Half({ g }: { g: G }) {
  const red = Math.round(g.part * 18000) / 100, lim = Math.round(g.mark * 18000) / 100, d = 'M16 116a100 100 0 0 1 200 0'; const say = `${g.percent}% of your limit used`;
  return <svg className="half" viewBox="0 0 232 124" role="img" aria-label={say}>{lim < 180 && <path d={d} pathLength="180" className="rest" />}{red < lim && <path d={d} pathLength="180" className="left" strokeDasharray={`${lim} 360`} />}<path d={d} pathLength="180" className="spent" strokeDasharray={`${red} 360`} data-deg={red} />{red > 0 && red < 180 && <g className="cut" style={{ transform: `rotate(${red}deg)` }}><path d="M5 116h22" /></g>}{lim < 180 && <g className="mark" data-deg={lim} style={{ transform: `rotate(${lim}deg)` }}><path d="M3 116h28" /></g>}</svg>;
}
export function Limit() {
  const s = useArc(), ui = useUi(), m = useHide(); const b = s.settings.budget; const edit = () => ui.sheet(<BudgetForm />); if (!b) return <button className="note vio" onClick={edit}><Target size={20} /><b>Set your spending limit</b><span>Set up</span></button>;
  const g = gauge(b, s.txns); const [I, cls, text] = g.state === 'over' ? [OctagonAlert, 'over', `You are ${m(g.over)} over your limit`] as const : g.state === 'full' ? [OctagonAlert, 'over', 'You have reached your limit'] as const : g.state === 'near' ? [CircleAlert, 'near', 'Close to your limit'] as const : [CircleCheck, 'ok', g.spent ? `About ${m(Math.floor(g.left / g.daysLeft / 100) * 100)} a day for ${g.daysLeft === 1 ? 'today' : g.daysLeft + ' days'}` : 'Nothing spent yet'] as const;
  return <section><h2>{b.period === 'month' && b.startDay > 1 ? g.range.label : { week: 'This week', month: 'This month', year: 'This year' }[b.period]}<button className="link" onClick={edit}>Edit limit</button></h2><div className="card limit"><div className="dial"><Half g={g} /><div><small>{g.over ? 'Over by' : 'Left to spend'}</small><Money v={g.over || g.left} className={g.over ? 'neg' : ''} /><small>{g.percent}% used</small></div></div>{g.full > g.limit && <div className="ends"><span>0</span><span><i className="k m" />Limit <Money v={g.limit} /></span><Money v={g.full} /></div>}
    <p className={'state ' + cls}><I size={17} />{text}</p><div className="tri"><div><small>Limit</small><Money v={g.limit} /></div><div><small><i className="k r" />Spent</small><Money v={g.spent} /></div><div><small><i className="k l" />Left</small><Money v={g.left} /></div><p className="inline"><span className="grow">Money received{b.income > 0 ? <> (you planned <Money v={b.income} />)</> : ''}</span><Money v={g.income} className="pos" /></p></div></div></section>;
}

