import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChartNoAxesColumn, House, ListOrdered, Settings2, Sparkles, Users, WalletCards } from 'lucide-react';
import { load, useArc } from './data/store'; import { startAutoSync } from './data/sync';
import { UiCtx, type Tab, type Ui } from './ui/kit';
import { Home } from './ui/Home'; import { Activity } from './ui/Activity'; import { Accounts } from './ui/Accounts'; import { SplitPage } from './ui/Split'; import { Insights } from './ui/Insights'; import { AskArc } from './ui/AskArc'; import { backupNow, Settings } from './ui/Settings'; import { Onboarding } from './ui/Onboarding'; import { Lock, session } from './ui/Lock'; import { startUpdates } from './ui/update';
const TABS: { id: Tab; t: string; I: typeof House; S: () => ReactNode }[] = [{ id: 'home', t: 'Home', I: House, S: Home }, { id: 'activity', t: 'Activity', I: ListOrdered, S: Activity }, { id: 'split', t: 'Split', I: Users, S: SplitPage }, { id: 'accounts', t: 'Accounts', I: WalletCards, S: Accounts }, { id: 'insights', t: 'Insights', I: ChartNoAxesColumn, S: Insights }, { id: 'ask', t: 'Ask Arc', I: Sparkles, S: AskArc }, { id: 'settings', t: 'Settings', I: Settings2, S: Settings }];
const RELOCK = 60_000;
/** The keyboard and the browser bars change what is really visible. The whole app follows that size. */
function useVisibleSize() {
  useEffect(() => {
    const v = window.visualViewport; if (!v) return; const root = document.documentElement;
    const fit = () => { if (v.scale > 1.01) return; const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? ''); const kb = typing && innerHeight - v.height > 120; const opened = kb && !root.classList.contains('kb'); root.classList.toggle('kb', kb); if (kb) { root.style.setProperty('--vh', v.height + 'px'); root.style.setProperty('--vt', v.offsetTop + 'px'); } else { root.style.removeProperty('--vh'); root.style.removeProperty('--vt'); } if (opened) setTimeout(() => document.activeElement?.scrollIntoView({ block: 'center' }), 60); };
    fit(); v.addEventListener('resize', fit); v.addEventListener('scroll', fit); return () => { v.removeEventListener('resize', fit); v.removeEventListener('scroll', fit); };
  }, []);
}
export function App() {
  useVisibleSize(); const s = useArc(); const [view, setView] = useState<{ tab: Tab; arg: unknown; n: number }>({ tab: 'home', arg: undefined, n: 0 }); const [sheet, setSheet] = useState<{ node: ReactNode; n: number } | null>(null); const [toast, setToast] = useState<{ text: string; undo?: () => void; n: number } | null>(null); const [update, setUpdate] = useState<(() => void) | null>(null); const [, again] = useState(0); const main = useRef<HTMLElement>(null); const away = useRef(0);
  const actions = useMemo(() => ({ go: (tab: Tab, arg?: unknown) => { setSheet(null); setView((v) => ({ tab, arg, n: v.n + 1 })); main.current?.scrollTo(0, 0); }, sheet: (node: ReactNode) => { setToast(null); setSheet((x) => ({ node, n: (x?.n ?? 0) + 1 })); }, close: () => setSheet(null), toast: (text: string, undo?: () => void) => setToast((x) => ({ text, undo, n: (x?.n ?? 0) + 1 })) }), []);
  const ui: Ui = useMemo(() => ({ tab: view.tab, arg: view.arg, ...actions }), [view, actions]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.undo ? 7000 : 3500); return () => clearTimeout(t); }, [toast?.n]);
  useEffect(() => { startAutoSync(); void startUpdates((go) => setUpdate(() => go)); }, []);
  // Lock again after a minute away.
  useEffect(() => { const f = () => { if (document.visibilityState === 'hidden') away.current = Date.now(); else if (away.current && Date.now() - away.current > RELOCK) { session.open = false; again((n) => n + 1); } }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, []);
  const pin = s.settings.pin; const locked = !!pin && !session.open;
  const shell = (x: ReactNode) => <UiCtx.Provider value={ui}>{x}{sheet && !locked && <div key={'s' + sheet.n} className="layer">{sheet.node}</div>}{toast && !locked && <div className={'toast' + (sheet || !s.settings.onboarded ? ' up' : view.tab === 'ask' ? ' ask' : '')} role="status" key={'t' + toast.n}><span>{toast.text}</span>{toast.undo && <button onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}</div>}</UiCtx.Provider>;
  if (!s.ready) return <div className="boot" aria-label="Opening Arc" />;
  if (s.error) return <main className="onb"><div className="onb-in"><h1>Arc could not open</h1><p>{s.error}</p></div><footer><button className="btn main wide" onClick={() => void load()}>Try again</button></footer></main>;
  if (locked) return shell(<Lock pin={pin} open={() => { away.current = 0; session.open = true; again((n) => n + 1); }} />); if (!s.settings.onboarded) return shell(<Onboarding />); const T = TABS.find((t) => t.id === view.tab)!;
  return shell(<div className="app"><nav aria-label="Main"><div className="brand"><img src="./icons/icon-192.png" alt="" width="34" height="34" /><b>Arc</b></div>{TABS.map(({ id, t, I }) => <button key={id} className={id === 'settings' ? 'wide-only' : undefined} aria-current={view.tab === id ? 'page' : undefined} onClick={() => actions.go(id)}><I size={22} strokeWidth={view.tab === id ? 2.2 : 1.8} /><span>{t}</span>{id === 'home' && s.queue.length > 0 && <i className="badge" aria-label={`${s.queue.length} to check`} />}</button>)}</nav>
    <main ref={main} tabIndex={-1}>{update && <div className="page upd"><button className="note vio" onClick={update}><b>A new version of Arc is ready</b><span>Update</span></button></div>}<T.S key={view.n} /></main></div>);
}
/** If a screen ever breaks, the data is still safe, and there is a way to save it. */
export class Safe extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; }
  render() { return this.state.bad ? <main className="onb"><div className="onb-in"><h1>Something went wrong</h1><p>Your entries are safe on this phone. Reload Arc. If this keeps happening, save a backup first.</p></div><footer><button className="btn main wide" onClick={() => location.reload()}>Reload</button><button className="link" onClick={() => void backupNow()}>Save a backup</button></footer></main> : this.props.children; }
}
