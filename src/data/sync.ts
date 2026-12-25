import type { Candidate } from '../core/types';
import { fromAlert, settleCandidates } from '../core/ingest';
import { parseCsv } from '../core/statement'; import { toCsv } from '../core/export';
import { cleanRow } from '../core/clean';
import { SYNCED, accept, commit, ctx, get, lifeNo, markSent, markWaiting, saveSettings, waiting, whenChanged, type Synced } from './store';
async function call(url: string, body: unknown) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 60000);
  try {
    // Plain text keeps this a "simple" request, which is what Google's web apps accept from another site.
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: c.signal }); const text = await r.text(); let j: any;
    try { j = JSON.parse(text); } catch { throw new Error('Google did not answer as expected. In the script, open Deploy > Manage deployments and check that access is set to Anyone.'); }
    if (!j.ok) throw new Error(j.error === 'wrong key' ? 'The script in your Sheet has a different key. Copy it again from Arc and deploy a new version.' : `The Sheet reported: ${j.error}`); if (!Array.isArray(j.records) || !Array.isArray(j.inbox)) throw new Error('This link answers, but not like the Arc script. Check that you copied the Web app link and the newest script.'); return j;
  } catch (e) { if ((e as Error).name === 'AbortError') throw new Error('Google took too long. Try again.'); if (e instanceof TypeError) throw new Error(navigator.onLine ? 'Could not reach your Sheet. Check the link and that access is set to Anyone.' : 'You are offline. Arc will sync later.'); throw e; }
  finally { clearTimeout(t); }
}
export const goodUrl = (u: string) => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u.trim());
let busy: Promise<SyncResult> | null = null; export interface SyncResult { sent: number; got: number; found: number; skipped: number; mailError?: string }
export function syncNow(over?: { url: string; key: string }): Promise<SyncResult> {
  // Connecting must really talk to the new link, so it waits for a sync that is already running instead of borrowing its answer.
  if (busy && over) return busy.catch(() => {}).then(() => syncNow(over));
  if (!busy) { const p: Promise<SyncResult> = go(over).finally(() => { if (busy === p) busy = null; }); busy = p; } return busy;
}
/** Stops the link to the Sheet. What is in the Sheet and on this phone stays as it is. */
export const disconnect = () => saveSettings({ sheetUrl: undefined, cursor: undefined, inboxCursor: undefined, lastSync: undefined, lastSyncTry: undefined, syncError: undefined, sheetV: undefined, smsLast: undefined });
/** One Sheet cell holds at most 50,000 characters. Only a very long list of old changes can get near that, so the oldest are left out of the copy. */
const slim = (v: any) => (JSON.stringify(v).length < 45000 || !v.history ? v : { ...v, history: v.history.slice(-100) });
async function go(over?: { url: string; key: string }): Promise<SyncResult> {
  const s = get().settings; const url = over?.url ?? s.sheetUrl, key = over?.key ?? s.sheetKey; if (!url || !key) throw new Error('Connect your Google Sheet first.');
  // If Arc is erased or the Sheet is disconnected while this runs, nothing more may be written.
  const life = lifeNo(); let link = s.sheetUrl; const still = () => lifeNo() === life && get().settings.sheetUrl === link; const save = (x: Parameters<typeof saveSettings>[0]) => commit([], { settings: x, still });
  await save({ lastSyncTry: Date.now() });
  try {
    const first = over !== undefined && over.url !== s.sheetUrl; const dirty = first ? [] : await waiting();
    const all = SYNCED.flatMap((t) => (get()[t] as any[]).map((r) => ({ id: `${t}|${r.id}`, at: r.updatedAt as number, v: slim(r) }))).filter((r) => r.at > 0); const want = new Set(dirty.map((d) => d.id)); const send = first ? all : all.filter((r) => want.has(r.id));
    if (first && still()) await markWaiting(all);
    let since = first ? 0 : s.cursor ?? 0, inbox = first ? 0 : s.inboxCursor ?? 0, got = 0, found = 0, skipped = 0, mailError: string | undefined; const table = () => parseCsv(toCsv(get().txns, get().accounts)).filter((r) => r.length > 1);
    for (let i = 0; i === 0 || i < send.length; i += 400) {
      const part = send.slice(i, i + 400); const last = i + 400 >= send.length;
      const j = await call(url, { key, action: 'sync', since, inbox, records: part, mail: last && s.sheetEmail !== false }); mailError = j.mailError;
      const byTable = new Map<Synced, any[]>(); for (const r of j.records as { id: string; at: number; v: any }[]) { const t = String(r.id).slice(0, String(r.id).indexOf('|')) as Synced; const v = SYNCED.includes(t) ? cleanRow(t, r.v) : null; if (!v) continue; const cur = (get()[t] as any[]).find((x) => x.id === v.id); if (!cur || cur.updatedAt < r.at) byTable.set(t, [...(byTable.get(t) ?? []), v]); }
      got += [...byTable.values()].reduce((n, l) => n + l.length, 0); since = Number(j.rev) || since; const here = new Set((byTable.get('txns') ?? []).map((t) => t.id));
      // Entries come first, so that messages another device has already dealt with are recognised.
      const link2 = over ? url : link; await commit([...[...byTable].map(([table, put]) => ({ table, put })), { table: 'queue', del: get().queue.filter((q) => here.has(q.id)).map((q) => q.id) }], { fromSync: true, still, settings: { cursor: since, sheetV: Number(j.v) || 1, ...(over ? { sheetUrl: url, sheetKey: key } : {}) } }); link = link2;
      inbox = Math.max(inbox, ...j.inbox.map((x: any) => Number(x.no) || 0)); const d = await collect(j.inbox, inbox, still); found += d.found; skipped += d.skipped;
      await markSent(part);
    }
    // The readable list goes last, once everything from the other devices is in it.
    if (send.length || first) await call(url, { key, action: 'sync', since, inbox, records: [], table: table() });
    await save({ lastSync: Date.now(), syncError: mailError ? 'Backup worked, but Google could not read your mail: ' + mailError : undefined }); return { sent: send.length, got, found, skipped, mailError };
  } catch (e) { await save({ syncError: (e as Error).message }).catch(() => {}); throw e; }
}
/** Messages that arrived in the Sheet go through the same reader as Paste Alert. */
/** Safe to save without asking: the account, amount, date and name are certain. If only the category is a guess, the balance is still right, so it is saved as Other and marked to check. A text must also name a bank or account, because anybody can send a text. */
const clear = (c: Candidate) => c.dup === 'none' && !c.pairWith && !(c.friend && !c.friend.sure && c.person === undefined) && (c.source !== 'sms' || !!(c.bank || c.last4)) && (c.sure || !!c.certain);
async function collect(items: { when: string; from: string; text: string; no: number }[], inboxCursor: number, still: () => boolean) {
  const cs: Candidate[] = []; let bad = 0, smsLast = get().settings.smsLast ?? 0;
  for (const m of items) { const d = new Date(m.when); if (m.from === 'sms') { smsLast = Math.max(smsLast, +d || 0); if (/^\s*arc test\b/i.test(String(m.text))) continue; } const r = fromAlert(String(m.text), m.from === 'sms' ? 'sms' : 'email', ctx(), isNaN(+d) ? undefined : d); if (r.ok) cs.push({ ...r.c, id: `in-${m.no}-${m.when}`, ...(r.c.why?.startsWith('No date') && !isNaN(+d) ? { why: undefined, sure: false } : {}) }); else bad++; }
  const known = new Set([...get().txns.map((t) => t.id), ...get().queue.map((q) => q.id)]); let list = settleCandidates(cs.filter((c) => !known.has(c.id)), ctx()); const dups = list.filter((c) => c.dup === 'exact').length; list = list.filter((c) => c.dup !== 'exact');
  await commit([{ table: 'queue', put: list }], { still, settings: { inboxCursor, ...(smsLast ? { smsLast } : {}) } });
  if (list.length && get().settings.autoAdd && still()) await accept(list.filter(clear).map((c) => (c.sure ? c : { ...c, guessed: true }))); return { found: list.length, skipped: bad + dups };
}
let timer: ReturnType<typeof setTimeout> | undefined;
export function startAutoSync() {
  const later = (ms: number) => { if (!get().settings.sheetUrl) return; clearTimeout(timer); timer = setTimeout(() => { if (navigator.onLine) void (busy ?? Promise.resolve()).catch(() => {}).then(() => syncNow()).catch(() => {}); }, ms); };
  whenChanged(() => later(4000)); const wake = () => { if (document.visibilityState === 'visible' && Date.now() - (get().settings.lastSyncTry ?? 0) > (get().settings.smsLast ? 20000 : 5 * 60000)) later(800); };
  document.addEventListener('visibilitychange', wake); window.addEventListener('online', () => later(1000)); wake();
}
