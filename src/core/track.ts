/** Works out where automatic tracking stops, from what has really arrived. Nothing here guesses: a step counts as working only after something came through it. */
import type { Account, Arrived, Candidate, Settings, Txn } from './types';
import { digitsOf, fromAlert, unknownDigits } from './ingest';
import { live } from './ledger';
import { findBank } from './parser';
export type State = 'ok' | 'bad' | 'wait' | 'off';
export interface Check { id: 'sheet' | 'script' | 'line' | 'app' | 'sms' | 'email' | 'account' | 'saving'; title: string; state: State; at?: number; text: string }
export const MAIL = 'Backup worked, but Google could not read your mail: ';
/** Long numbers keep only their last 4 digits and payment addresses only their start, so the text can be shown and shared. */
export const mask = (t: string) => t.replace(/([\w.-]{2})[\w.-]*(@[A-Za-z][\w.]*)/g, '$1•••$2').replace(/\d{5,}/g, (d) => '••' + d.slice(-4));
export function checks(s: Settings, accounts: Account[], queue: Candidate[]): Check[] {
  const t = s.track ?? {}; const l: Check[] = []; const add = (id: Check['id'], title: string, state: State, text: string, at?: number) => l.push({ id, title, state, text, at });
  const err = s.syncError && !s.syncError.startsWith(MAIL) ? s.syncError : '';
  if (!s.sheetUrl) { add('sheet', 'Google Sheet', 'bad', 'Not connected. Messages have nowhere to wait for Arc.'); return l; }
  add('sheet', 'Google Sheet', err ? 'bad' : 'ok', err || 'Arc can read it.', s.lastSync);
  if ((s.sheetV ?? 1) < 2) add('script', 'Script in the Sheet', 'bad', 'It is an old one that cannot take messages from the iPhone. Update it once under Set up.');
  add('line', 'Way into the Sheet', t.lineError ? 'bad' : t.line ? 'ok' : 'wait', t.lineError ?? (t.line ? 'Google accepts messages on your link.' : 'Not tested yet. Press Test everything.'), t.line);
  const nameless = !!t.nameless && t.nameless >= (t.app ?? 0);
  add('app', 'Bank app notifications', nameless ? 'bad' : t.app ? 'ok' : t.bare || t.testApp ? 'bad' : 'wait',
    nameless ? 'They arrive, but without the name of the app, so Arc cannot tell the banks apart. Get the new Arc Alerts under Set up and delete the old one.'
      : t.app ? 'They arrive.' : t.bare ? `A notification of ${t.bareApp ?? 'an app'} reached the shortcut, but there was no payment in its text. If it was about a payment, the iPhone hides the text. Open Settings, Notifications, choose the bank's app and set Show Previews to Always.`
      : t.testApp ? 'The test arrived, so the shortcut and its link are right. But no bank notification has come through since. In Shortcuts, open Library, then Automation. Each bank needs its own line with a green switch, and none may stand under Finish Setting Up. Then press and hold the bank\'s icon: if the menu says Don\'t Require Face ID, tap it, because a locked app hides its notifications.' : 'Nothing has come from Arc Alerts yet, not even a test. Under Set up, press Send a test and choose Allow.', nameless ? t.nameless : t.app ?? t.bare ?? t.testApp);
  add('sms', 'Bank SMS', t.sms ? 'ok' : t.testSms ? 'bad' : 'wait', t.sms ? 'They arrive.' : t.testSms ? 'The test arrived, so the shortcut and its link are right. But no bank SMS has come through since. In Shortcuts, open Library, then Automation. The message line needs a green switch and may not stand under Finish Setting Up. Banks send no SMS for many small payments.' : 'Nothing has come from Arc SMS yet, not even a test. Under Set up, press Send a test and choose Allow.', t.sms ?? t.testSms);
  const mail = s.syncError?.startsWith(MAIL) ? s.syncError.slice(MAIL.length) : '';
  add('email', 'Bank emails', s.sheetEmail === false ? 'off' : mail ? 'bad' : t.email ? 'ok' : 'wait', s.sheetEmail === false ? 'Switched off.' : mail ? 'Google could not read your mail: ' + mail : t.email ? 'They arrive.' : 'No payment email from a bank was found in the Gmail that has your Arc sheet. If your bank writes to another Gmail, let that one forward the bank mails.', t.email);
  const ask = unknownDigits(queue, accounts); add('account', 'Accounts', ask.length ? 'bad' : 'ok', ask.length ? `${ask[0].bank} writes a number ending ${ask[0].last4}, and no account in Arc has it. Answer the question about it.` : 'Every message found its account.');
  add('saving', 'Saving by itself', s.autoAdd ? 'ok' : 'bad', s.autoAdd ? 'Clear payments count at once.' : 'Switched off, so payments wait in To check until you save them.', t.saved); return l;
}
/** The first thing that stops a payment, in the order a payment travels. One working way in is enough. */
export function verdict(l: Check[]): { ok: boolean; id?: Check['id']; title: string; text: string } {
  const by = (id: Check['id']) => l.find((c) => c.id === id); const stop = (c: Check) => ({ ok: false, id: c.id, title: `It stops at: ${c.title}`, text: c.text });
  for (const id of ['sheet', 'script', 'line'] as const) { const c = by(id); if (c?.state === 'bad') return stop(c); }
  const ways = [by('app'), by('sms'), by('email')].filter((c): c is Check => !!c); const works = ways.filter((c) => c.state === 'ok');
  if (!works.length) { const c = ways.find((x) => x.state === 'bad'); return c ? stop(c) : { ok: false, id: 'app', title: 'Nothing has arrived yet', text: 'No bank message has reached your Google Sheet. Payments stop on the iPhone, before Arc. Send a test from the shortcut under Set up.' }; }
  for (const id of ['account', 'saving'] as const) { const c = by(id); if (c?.state === 'bad') return stop(c); }
  return { ok: true, title: 'It is working', text: `${works.map((c) => c.title).join(' and ')} reach Arc.` };
}
export const FATE: Record<Arrived['what'], string> = { saved: 'Imported', waits: 'Waiting for you', repeat: 'Rejected, already in Arc', test: 'Test received', no: 'Failed' };
/** What waited then may have been saved or removed since. */
export const fateNow = (l: Arrived, queue: Candidate[], txns: Txn[]): Arrived => (l.what !== 'waits' || queue.some((q) => q.id === l.id) ? l : txns.some((t) => t.id === l.id && !t.deleted) ? { ...l, what: 'saved', why: undefined } : { ...l, what: 'repeat', why: 'You removed it, or it was joined with another entry.' });
export const lastAuto = (a: Account, txns: Txn[]) => txns.filter((t) => live(t) && (t.accountId === a.id || t.toAccountId === a.id) && (t.source === 'sms' || t.source === 'app' || t.source === 'email')).sort((x, y) => y.createdAt - x.createdAt)[0];
export interface Dry { account: Account; dir: 'in' | 'out'; ok: boolean; why?: string }
/** Reads a made-up ₹10 message for every bank account and looks where it would go. Nothing is saved. */
export function dryRun(accounts: Account[], day: string): Dry[] {
  const [y, m, d] = day.split('-'); const D = `${d}-${m}-${y.slice(2)}`; const all = accounts.filter((a) => !a.deleted && !a.archived);
  return all.filter((a) => a.kind === 'bank' || a.kind === 'current').flatMap((a) => (['in', 'out'] as const).map((dir): Dry => {
    const bank = findBank(a.institution || a.name) ?? a.institution ?? a.name, n = digitsOf(a)[0], acc = n ? `A/c XX${n}` : 'account';
    const text = dir === 'in' ? `Rs.10.00 credited to your ${bank} ${acc} on ${D} from VPA arcsample@okaxis (UPI Ref 100000000001)` : `Sent Rs.10.00 from ${bank} ${acc} to arcsample@okaxis on ${D}. UPI Ref 100000000002`;
    const r = fromAlert(text, 'sms', { accounts, txns: [], rules: [] }); if (!r.ok) return { account: a, dir, ok: false, why: r.why }; const to = all.find((x) => x.id === r.c.accountId);
    const ok = r.c.accountId === a.id && r.c.amount === 1000 && r.c.kind === (dir === 'in' ? 'income' : 'expense') && !!(r.c.sure || r.c.certain); return { account: a, dir, ok, ...(ok ? {} : { why: !to ? 'Arc could not choose the account. Add its last 4 digits.' : to.id !== a.id ? `It would go to ${to.name}.` : r.c.why ?? 'It would wait for you.' }) };
  }));
}
/** A text the user can send to whoever helps. It holds no link, key, balance or full number. */
export function report(s: Settings, accounts: Account[], queue: Candidate[], txns: Txn[], build: string, agent: string, when: (t: number) => string): string {
  const v = verdict(checks(s, accounts, queue)); const ios = /Version\/([\d.]+)/.exec(agent)?.[1];
  return ['ARC TRACKING REPORT', `Version ${build}, iOS ${ios ?? 'unknown'}, script ${s.sheetV ?? 'none'}`, `${v.title}. ${v.text}`, '', ...checks(s, accounts, queue).map((c) => `${{ ok: 'OK', bad: 'PROBLEM', wait: 'NOT SEEN', off: 'OFF' }[c.state]}: ${c.title}${c.at ? ', ' + when(c.at) : ''}. ${c.text}`), '',
    ...accounts.filter((a) => !a.deleted && !a.archived && a.kind !== 'cash').map((a) => { const t = lastAuto(a, txns); return `${a.name} (${a.institution ?? 'no bank set'}): ${digitsOf(a).length ? 'ending ' + digitsOf(a).join(', ') : 'no digits'}. ${t ? 'Last automatic: ' + when(t.createdAt) : 'Nothing automatic yet'}`; }), '',
    ...(s.inboxLog ?? []).slice(0, 12).map((l) => fateNow(l, queue, txns)).map((l) => `${when(l.at)} ${l.from}: ${FATE[l.what]}${l.why ? '. ' + l.why : ''}${l.what === 'saved' || l.what === 'test' ? '' : ' | ' + mask(l.text)}`)].join('\n');
}
