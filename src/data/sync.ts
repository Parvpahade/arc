import type { Arrived, Candidate, Track, Txn } from '../core/types';
import { absorb, fromAlert, joinTwins, readHead, reread, saveable, settleCandidates } from '../core/ingest';
import { parseCsv } from '../core/statement'; import { toCsv } from '../core/export';
import { cleanRow } from '../core/clean';
import { smsLink } from './script'; import { MAIL } from '../core/track';
import { SYNCED, accept, commit, ctx, get, lifeNo, markSent, markWaiting, nowStamp, reviewList, saveSettings, waiting, whenChanged, type Synced } from './store';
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
/** quiet is the check every minute while Arc is open. It reads mail less often, because searching mail is slow. */
export function syncNow(over?: { url: string; key: string }, quiet = false): Promise<SyncResult> {
  // Connecting must really talk to the new link, so it waits for a sync that is already running instead of borrowing its answer.
  if (busy && over) return busy.catch(() => {}).then(() => syncNow(over));
  if (!busy) { const p: Promise<SyncResult> = go(over, quiet).finally(() => { if (busy === p) busy = null; }); busy = p; } return busy;
}
/** Stops the link to the Sheet. What is in the Sheet and on this phone stays as it is. */
export const disconnect = () => saveSettings({ sheetUrl: undefined, cursor: undefined, inboxCursor: undefined, lastSync: undefined, lastSyncTry: undefined, syncError: undefined, sheetV: undefined, smsLast: undefined, bankLast: undefined, inboxLog: undefined, track: undefined, inboxCheck: undefined });
/** One Sheet cell holds at most 50,000 characters. Only a very long list of old changes can get near that, so the oldest are left out of the copy. */
const slim = (v: any) => (JSON.stringify(v).length < 45000 || !v.history ? v : { ...v, history: v.history.slice(-100) });
let mailAt = 0;
async function go(over?: { url: string; key: string }, quiet = false): Promise<SyncResult> {
  const s = get().settings; const url = over?.url ?? s.sheetUrl, key = over?.key ?? s.sheetKey; if (!url || !key) throw new Error('Connect your Google Sheet first.');
  // If Arc is erased or the Sheet is disconnected while this runs, nothing more may be written.
  const life = lifeNo(); let link = s.sheetUrl; const still = () => lifeNo() === life && get().settings.sheetUrl === link; const save = (x: Parameters<typeof saveSettings>[0]) => commit([], { settings: x, still });
  await save({ lastSyncTry: Date.now() });
  try {
    const first = over !== undefined && over.url !== s.sheetUrl; const dirty = first ? [] : await waiting(); const mail = s.sheetEmail !== false && (!quiet || Date.now() - mailAt > 5 * 60000);
    // Once a day, and when the user presses Check, the whole inbox is looked at. If somebody emptied that tab, its numbers start again at 1 and new messages would look old.
    const whole = !first && (s.inboxCursor ?? 0) > 0 && Date.now() - (s.inboxCheck ?? 0) > 864e5;
    const all = SYNCED.flatMap((t) => (get()[t] as any[]).map((r) => ({ id: `${t}|${r.id}`, at: r.updatedAt as number, v: slim(r) }))).filter((r) => r.at > 0); const want = new Set(dirty.map((d) => d.id)); const send = first ? all : all.filter((r) => want.has(r.id));
    if (first && still()) await markWaiting(all);
    let since = first ? 0 : s.cursor ?? 0, inbox = first ? 0 : s.inboxCursor ?? 0, got = 0, found = 0, skipped = 0, mailError: string | undefined; const table = () => parseCsv(toCsv(get().txns, get().accounts)).filter((r) => r.length > 1);
    for (let i = 0; i === 0 || i < send.length; i += 400) {
      const part = send.slice(i, i + 400); const last = i + 400 >= send.length;
      const j = await call(url, { key, action: 'sync', since, inbox: whole && i === 0 ? 0 : inbox, records: part, mail: last && mail }); if (last && mail) mailAt = Date.now(); mailError = j.mailError;
      const byTable = new Map<Synced, any[]>(); for (const r of j.records as { id: string; at: number; v: any }[]) { const t = String(r.id).slice(0, String(r.id).indexOf('|')) as Synced; const v = SYNCED.includes(t) ? cleanRow(t, r.v) : null; if (!v) continue; const cur = (get()[t] as any[]).find((x) => x.id === v.id); if (!cur || cur.updatedAt < r.at) byTable.set(t, [...(byTable.get(t) ?? []), v]); }
      got += [...byTable.values()].reduce((n, l) => n + l.length, 0); since = Number(j.rev) || since; const here = new Set((byTable.get('txns') ?? []).map((t) => t.id));
      // Entries come first, so that messages another device has already dealt with are recognised.
      const link2 = over ? url : link; await commit([...[...byTable].map(([table, put]) => ({ table, put })), { table: 'queue', del: get().queue.filter((q) => here.has(q.id)).map((q) => q.id) }], { fromSync: true, still, settings: { cursor: since, sheetV: Number(j.v) || 1, ...(over ? { sheetUrl: url, sheetKey: key } : {}) } }); link = link2;
      const top = Math.max(0, ...j.inbox.map((x: any) => Number(x.no) || 0)); const from = whole && i === 0 && top < inbox ? 0 : inbox; const news = j.inbox.filter((x: any) => (Number(x.no) || 0) > from); inbox = Math.max(from, top); if (whole && i === 0) await save({ inboxCheck: Date.now() }); const d = await collect(news, inbox, still); found += d.found; skipped += d.skipped;
      await markSent(part);
    }
    // The readable list goes last, once everything from the other devices is in it.
    if (send.length || first) await call(url, { key, action: 'sync', since, inbox, records: [], table: table() });
    await save({ lastSync: Date.now(), ...(mail || !get().settings.syncError?.startsWith(MAIL) ? { syncError: mailError ? MAIL + mailError : undefined } : {}) }); return { sent: send.length, got, found, skipped, mailError };
  } catch (e) { await save({ syncError: (e as Error).message }).catch(() => {}); throw e; }
}
/** Saves everything that is certain. One save can make the next one possible, so it goes on until nothing more fits. */
async function saveClear(still: () => boolean): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < 12 && get().settings.autoAdd && get().queue.length && still(); i++) {
    const l = reviewList().flatMap((c) => saveable(c, get().txns) ?? []); if (!l.length) break; const r = await accept(l); if (!r.saved.length) break; ids.push(...r.saved);
  }
  return ids;
}
/** Looks once more at what waits, for when an account was corrected or saving by itself was switched on. */
export async function tidy(still = () => true): Promise<number> {
  const again = get().queue.flatMap((c) => reread(c, ctx()) ?? []); if (again.length && still()) await commit([{ table: 'queue', put: again }], { still }); const ids = await saveClear(still); await mark(ids, still); return ids.length;
}
const track = (x: Partial<Track>, still?: () => boolean) => commit([], { still, settings: { track: { ...get().settings.track, ...x } } });
const mark = async (ids: string[], still?: () => boolean) => { if (ids.length) await track({ saved: Date.now(), savedId: ids[ids.length - 1] }, still); };
/** Sends a test through the very link the shortcuts use, so Google's side can be told apart from the iPhone's. */
export async function testLine(): Promise<void> {
  const { sheetUrl, sheetKey } = get().settings; if (!sheetUrl || !sheetKey) throw new Error('Connect your Google Sheet first.'); let bad = '';
  try {
    const r = await fetch(smsLink(sheetUrl, sheetKey), { method: 'POST', body: JSON.stringify({ text: 'Arc test line' }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow' }); const j = JSON.parse(await r.text());
    if (!j.ok || !j.saved) bad = j.error === 'wrong code' ? 'The script in your Sheet has a different key than Arc. Copy the script from Arc again and deploy a new version.' : j.error === 'busy' ? 'Google was busy. Try again in a minute.' : `Google answered: ${j.error ?? 'not saved'}`;
  } catch (e) { bad = e instanceof TypeError ? 'Could not reach Google. Check the internet.' : 'Google did not answer as expected. Check that access to the script is set to Anyone.'; }
  await track({ line: Date.now(), lineError: bad || undefined }); if (bad) throw new Error(bad);
}
/** Messages that arrived in the Sheet go through the same reader as Paste Alert. */
async function collect(items: { when: string; from: string; text: string; no: number }[], inboxCursor: number, still: () => boolean) {
  const cs: Candidate[] = [], log = new Map<string, Arrived>(), tr: Track = { ...get().settings.track }; const last = (k: 'sms' | 'app' | 'email' | 'testSms' | 'testApp' | 'bare' | 'nameless' | 'failed', at: number) => { if (at < (tr[k] ?? 0)) return false; tr[k] = at; return true; }; let bad = 0, smsLast = get().settings.smsLast ?? 0, bankLast = get().settings.bankLast ?? 0;
  for (const m of items) {
    const d = new Date(m.when), text = String(m.text), at = +d || 0, id = `in-${m.no}-${m.when}`, head = readHead(text), way = head ? 'app' as const : m.from === 'sms' ? 'sms' as const : 'email' as const; const note = (what: Arrived['what'], why?: string, c?: Candidate) => log.set(id, { id, at, way, text: (head?.body ?? text).replace(/\s+/g, ' ').trim().slice(0, 300), from: head ? head.app || 'App' : m.from === 'sms' ? 'SMS' : 'Email', what, ...(why ? { why } : {}), ...(c?.bank ? { bank: c.bank } : {}), ...(c ? { dir: c.kind === 'expense' || c.kind === 'transfer' ? 'out' as const : 'in' as const } : {}) });
    // Arc's own test proves only Google's side, so it says nothing about the shortcuts.
    if (m.from === 'sms' && /^\s*arc test line\b/i.test(text)) continue;
    if (m.from === 'sms') { smsLast = Math.max(smsLast, at); if (/^\s*arc test\b/i.test(text)) {
      // A notification without a payment in it comes as the name of its app and nothing else.
      const seen = /^\s*arc test seen from (.*?) at /i.exec(text);
      if (seen) { const app = readHead(`Arc bank app alert received from ${seen[1]} at x\n`)?.app || 'an app'; if (last('bare', at)) tr.bareApp = app; continue; }
      last(/^\s*arc test [34]\b/i.test(text) ? 'testApp' : 'testSms', at); note('test'); log.get(id)!.from = /^\s*arc test [34]\b/i.test(text) ? 'Arc Alerts' : 'Arc SMS'; continue; } bankLast = Math.max(bankLast, at); }
    if (way !== 'email') last(way, at); if (head && !head.app) last('nameless', at);
    const r = fromAlert(text, m.from === 'sms' ? 'sms' : 'email', ctx(), isNaN(+d) ? undefined : d); if (!r.ok) { bad++; if (last('failed', at)) tr.failedWhy = r.why; note('no', r.why); continue; } if (way === 'email') last(way, at);
    cs.push({ ...r.c, id, ...(r.c.why?.startsWith('No date') && !isNaN(+d) ? { why: undefined, sure: false } : {}) }); note('waits', undefined, r.c);
  }
  const known = new Set([...get().txns.map((t) => t.id), ...get().queue.map((q) => q.id)]); const { put, del, gone } = joinTwins(get().queue, cs.filter((c) => !known.has(c.id))); const done = settleCandidates(put, ctx());
  const same = done.filter((c) => c.dup === 'exact'), list = done.filter((c) => c.dup !== 'exact'); const better = new Map<string, Txn>();
  for (const c of same) { const t = better.get(c.dupOf ?? '') ?? get().txns.find((x) => x.id === c.dupOf && !x.deleted); const n = t && absorb(t, c); if (n) better.set(n.id, { ...n, updatedAt: nowStamp() }); }
  await commit([{ table: 'txns', put: [...better.values()] }, { table: 'queue', put: list, del: [...del, ...same.map((c) => c.id)] }], { still, settings: { inboxCursor, ...(smsLast ? { smsLast } : {}), ...(bankLast ? { bankLast } : {}), track: tr } });
  if (still()) { await autoOn(); await tidy(still); }
  // What became of each message is kept, so that nothing disappears without a word.
  if (log.size) {
    const waits = new Set(get().queue.map((q) => q.id)), again = new Set(same.map((c) => c.id)); const fate = (id: string): Arrived['what'] => { const x = gone.get(id); return x ? 'repeat' : again.has(id) ? 'repeat' : waits.has(id) ? 'waits' : known.has(id) ? 'repeat' : 'saved'; };
    const news = [...log.values()].map((l) => (l.what === 'waits' ? { ...l, what: fate(l.id), ...(waits.has(l.id) ? { why: get().queue.find((q) => q.id === l.id)?.why ?? (get().settings.autoAdd ? 'Look at it once, then save it.' : 'Saving by itself is off.') } : {}) } : l));
    await commit([], { still, settings: { inboxLog: [...news, ...(get().settings.inboxLog ?? []).filter((l) => !log.has(l.id))].sort((a, b) => b.at - a.at).slice(0, 30) } });
  }
  return { found: list.length, skipped: bad + same.length + gone.size };
}
/** Once automatic tracking is set up, clear messages count at once, because waiting in a list looks like nothing arrived. A choice the user made is never changed. */
export async function autoOn(): Promise<boolean> { const s = get().settings; if (s.autoSet || !s.sheetUrl || !(s.smsLast || s.track?.email)) return false; await saveSettings({ autoAdd: true, autoSet: true }); return !s.autoAdd; }
/** Looks at the whole inbox again, for when something seems to be missing. */
export const checkInbox = async () => { await (busy ?? Promise.resolve()).catch(() => {}); await saveSettings({ inboxCheck: 0 }); return syncNow(); };
let timer: ReturnType<typeof setTimeout> | undefined;
export function startAutoSync() {
  const later = (ms: number) => { if (!get().settings.sheetUrl) return; clearTimeout(timer); timer = setTimeout(() => { if (navigator.onLine) void (busy ?? Promise.resolve()).catch(() => {}).then(() => syncNow()).catch(() => {}); }, ms); };
  whenChanged(() => later(4000)); const wake = () => { if (document.visibilityState === 'visible' && Date.now() - (get().settings.lastSyncTry ?? 0) > (get().settings.smsLast ? 20000 : 5 * 60000)) later(800); };
  // What was left waiting by an older Arc is looked at again. Each start does this, and it does nothing when all is clear.
  void autoOn().then(() => tidy()).catch(() => {});
  // While Arc stays open, new messages are collected about once a minute.
  setInterval(() => { const s = get().settings; if (s.sheetUrl && (s.smsLast || s.track?.email) && !busy && navigator.onLine && document.visibilityState === 'visible' && Date.now() - (s.lastSyncTry ?? 0) > 55000) void syncNow(undefined, true).catch(() => {}); }, 15000);
  document.addEventListener('visibilitychange', wake); window.addEventListener('online', () => later(1000)); wake();
}
