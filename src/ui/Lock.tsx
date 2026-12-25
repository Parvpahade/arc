import { useEffect, useState } from 'react';
import { Delete } from 'lucide-react';
import type { Settings } from '../core/types';
import { eraseAll } from '../data/store';
import { local } from './platform';
import { Sure } from './kit';
/** True once the PIN was typed, or set, since Arc was opened. */
export const session = { open: false };
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b as ArrayBuffer), (x) => x.toString(16).padStart(2, '0')).join('');
async function hashOf(pin: string, salt: string) {
  const enc = new TextEncoder(); const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 210_000 }, k, 256));
}
export async function makePin(pin: string): Promise<NonNullable<Settings['pin']>> { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); return { salt, hash: await hashOf(pin, salt) }; }
export const checkPin = async (pin: string, p: NonNullable<Settings['pin']>) => (await hashOf(pin, p.salt)) === p.hash;
/** Four digits on a keypad. Calls done as soon as the fourth is typed, and clears itself when told the PIN was wrong. */
export function Keypad({ done, title, note, disabled }: { done: (pin: string) => Promise<boolean>; title: string; note?: string; disabled?: boolean }) {
  const [v, setV] = useState(''); const [bad, setBad] = useState(false); const [busy, setBusy] = useState(false);
  const press = (d: string) => { if (busy || disabled) return; setBad(false); const n = (v + d).slice(0, 4); setV(n); if (n.length === 4) { setBusy(true); void done(n).catch(() => false).then((ok) => { setBusy(false); setV(''); if (!ok) setBad(true); }); } };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') setV((x) => x.slice(0, -1)); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  return <div className="pad"><h2>{title}</h2><div className={'dots' + (bad ? ' bad' : '')} role="status" aria-label={bad ? 'Wrong PIN, try again' : `${v.length} of 4 digits typed`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < v.length ? 'on' : ''} />)}</div><p className="quiet" role="alert">{note ?? (bad ? 'Wrong PIN. Try again.' : '\u00a0')}</p>
    <div className="keys">{['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button type="button" key={d} disabled={disabled} onClick={() => press(d)}>{d}</button>)}<span /><button type="button" disabled={disabled} onClick={() => press('0')}>0</button><button type="button" aria-label="Delete digit" disabled={disabled} onClick={() => setV(v.slice(0, -1))}><Delete size={24} /></button></div></div>;
}
export function Lock({ pin, open }: { pin: NonNullable<Settings['pin']>; open: () => void }) {
  const [until, setUntil] = useState(Number(local.get('wait') ?? 0)); const [now, setNow] = useState(Date.now()); const [forgot, setForgot] = useState(false); const wait = Math.ceil((until - now) / 1000);
  useEffect(() => { if (until <= Date.now()) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [until]);
  const tryPin = async (p: string) => {
    if (await checkPin(p, pin)) { local.set('tries', null); local.set('wait', null); open(); return true; }
    // After 5 wrong tries each further one costs a longer wait.
    const n = Number(local.get('tries') ?? 0) + 1; local.set('tries', String(n)); if (n >= 5) { const w = Date.now() + Math.min(300, 30 * (n - 4)) * 1000; local.set('wait', String(w)); setNow(Date.now()); setUntil(w); } return false;
  };
  return <main className="lock"><img src="./icons/icon-192.png" alt="" width="64" height="64" /><Keypad title="Enter your PIN" done={tryPin} disabled={wait > 0} note={wait > 0 ? `Too many tries. Wait ${wait > 60 ? Math.ceil(wait / 60) + ' minutes' : wait + ' seconds'}.` : undefined} />
    {forgot ? <div className="card stack"><p>The PIN cannot be recovered. You can erase Arc on this phone and start again. If you have a backup file or a connected Google Sheet, you can bring your entries back after that.</p><Sure ask="Tap again to erase everything" className="btn danger wide" run={() => { local.set('tries', null); local.set('wait', null); void eraseAll(); }}>Erase and start again</Sure><button className="link" onClick={() => setForgot(false)}>Go back</button></div> : <button className="link" onClick={() => setForgot(true)}>Forgot PIN?</button>}</main>;
}
