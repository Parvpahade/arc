// Notifications of bank and payment apps, from the iPhone shortcut "Arc Alerts" to the account balance, through the very script the user has in Google.
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { position } from '../src/core/ledger';
import { sheetScript, smsCode } from '../src/data/script';
import { Google } from './fakeSheet';
const URL1 = 'https://script.google.com/macros/s/AAA/exec', K = 'a1'.repeat(14) + 'b2'.repeat(10);
let g: Google; const two = (n: number) => String(n).padStart(2, '0');
const phone = async (db = new IDBFactory()) => { globalThis.indexedDB = db; vi.resetModules(); const S = await import('../src/data/store'), Y = await import('../src/data/sync'); await S.load(); return { S, Y }; };
type P = Awaited<ReturnType<typeof phone>>;
const D = (d = new Date()) => `${two(d.getDate())}-${two(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)}`;
/** The text as the shortcut sent it in the iOS 27 simulator. */
const alert = (app: string, title: string, body: string, ago = 0) => { const d = new Date(Date.now() - ago * 60000); return `Arc bank app alert received from ${app} at ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}\n${title}\n\n${body}`; };
const send = (t: string) => JSON.parse(g.sms(JSON.stringify({ text: t }), smsCode(K)));
const ready = async (auto = true): Promise<P> => { const p = await phone(); await p.S.saveAccount({ id: 'H', name: 'HDFC', institution: 'HDFC Bank', last4: '1234', kind: 'bank', opening: 100000, openingDate: '2026-12-01' }); await p.S.saveAccount({ id: 'K', name: 'Kotak', institution: 'Kotak Mahindra Bank', last4: '5678', kind: 'bank', opening: 100000, openingDate: '2026-12-01' }); await p.Y.syncNow({ url: URL1, key: K }); await p.S.saveSettings({ autoAdd: auto, autoSet: true }); return p; };
const bal = (p: P, id = 'H') => position(p.S.get().accounts, p.S.get().txns).balances.get(id); const rows = (p: P) => p.S.get().txns.filter((t) => !t.deleted);
const mail = (id: string, body: string) => g.mails.push({ id, subject: 'Transaction alert', body, date: new Date() });
beforeEach(() => {
  g = new Google(URL1); g.deploy(sheetScript(K, true)); vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', async (_u: string, o: { body: string }) => ({ text: async () => g.post(o.body) }));
});
describe('ten rupees in and out', () => {
  it.each([['the script he already has', 2], ['the new script', 3]])('are both saved with no tap, %s', async (_n, v) => {
    g.deploy(sheetScript(K, true).replace('v: 3', `v: ${v}`)); const p = await ready();
    expect(send(alert('HDFC Bank', 'Money received', `Rs.10.00 credited to a/c XX1234 on ${D()} by a/c linked to VPA mother@okaxis (UPI Ref No 600100200402)`)).saved).toBe(true); await p.Y.syncNow(); expect(bal(p)).toBe(101000);
    expect(send(alert('HDFC Bank', 'Money sent', `Rs.10.00 debited from a/c XX1234 on ${D()} to VPA shop@okaxis (UPI Ref No 600100200403)`)).saved).toBe(true); await p.Y.syncNow(); expect(bal(p)).toBe(100000);
    expect(rows(p).map((t) => [t.type, t.amount, t.source, t.via]).sort()).toEqual([['expense', 1000, 'app', 'HDFC Bank'], ['income', 1000, 'app', 'HDFC Bank']]); expect(p.S.get().queue).toHaveLength(0); expect(p.S.get().settings.inboxLog!.map((l) => l.what)).toEqual(['saved', 'saved']); expect(p.S.get().settings.bankLast).toBeTruthy();
  });
  it('short wordings of bank apps, with no number and no reference', async () => {
    const p = await ready(); send(alert('Kotak Bank', 'Payment received', 'You have received ₹10 from Sunita Devi')); send(alert('Kotak Bank', 'Payment successful', '₹12 paid to Ravi Kumar via UPI')); await p.Y.syncNow(); expect(p.S.get().queue).toEqual([]); expect(bal(p, 'K')).toBe(100000 + 1000 - 1200); expect(bal(p)).toBe(100000);
  });
});
describe('which way the money went', () => {
  it.each([
    ['Google Pay', 'Sunita Devi paid you ₹10.00', 'Paid via Google Pay', 'income', 'Sunita Devi'], ['Google Pay', 'You paid ₹10.00 to Sunita Devi', '', 'expense', 'Sunita Devi'],
    ['PhonePe', 'Received ₹10', 'Sunita Devi has sent ₹10 to your bank account', 'income', 'Sunita Devi'], ['PhonePe', 'Payment successful', 'Payment of ₹10 to Sunita Devi is successful', 'expense', 'Sunita Devi'],
    ['Paytm', 'Money received', '₹10 received from Sunita Devi', 'income', 'Sunita Devi'], ['Paytm', 'Paid successfully', '₹10 paid to Sunita Devi', 'expense', 'Sunita Devi'],
    ['HDFC Bank', 'UPI', 'INR 10.00 sent to Sunita Devi from HDFC Bank a/c 1234', 'expense', 'Sunita Devi'], ['BHIM', 'Sunita Devi sent you Rs 10', '', 'income', 'Sunita Devi'],
  ])('%s: %s / %s', async (app, title, body, kind, name) => { const { fromAlert } = await import('../src/core/ingest'); const r = fromAlert(alert(app, title, body), 'sms', { accounts: [], txns: [], rules: [] }); expect(r.ok && [r.c.kind, r.c.amount, r.c.desc, r.c.source, r.c.via]).toEqual([kind, 1000, name, 'app', app]); });
  it('credited and "sent by" is money in, and words that fit both ways wait for the user', async () => { const p = await ready(); send(alert('HDFC Bank', '₹10 credited', 'Sent by SUNITA DEVI')); await p.Y.syncNow(); expect(bal(p)).toBe(101000); send(alert('HDFC Bank', 'Payment', '₹15 sent. Received by RAVI KUMAR')); await p.Y.syncNow(); expect(bal(p)).toBe(101000); expect(p.S.get().queue).toHaveLength(1); expect(p.S.get().queue[0].why).toMatch(/came in or went out/); });
  it.each([['Google Pay', 'Sunita Devi requested ₹10', 'Tap to pay'], ['Google Pay', 'Payment pending', 'Your payment of ₹10 to Sunita Devi is processing'], ['PhonePe', 'Bill due', 'Your electricity bill of ₹800 is due tomorrow'], ['HDFC Bank', 'Offer', 'Get ₹500 cashback when you spend with your card'], ['HDFC Bank', 'Loan', 'Pre-approved loan of Rs 5,00,000 can be credited to your account today. Apply now']])('no money moved: %s, %s', async (app, title, body) => { const p = await ready(); send(alert(app, title, body)); await p.Y.syncNow(); expect(rows(p)).toHaveLength(0); expect(bal(p)).toBe(100000); });
});
describe('one payment told more than once', () => {
  const app = (ago = 0) => alert('HDFC Bank', 'UPI', `Rs.10.00 debited from a/c XX1234 on ${D()} to VPA sunita@okaxis (UPI Ref No 600100200403)`, ago); const gpay = (ago = 0) => alert('Google Pay', 'You paid ₹10.00 to Sunita Devi', '', ago);
  const sms = `Sent Rs.10.00\nFrom HDFC Bank A/C *1234\nTo SUNITA DEVI\nOn ${D()}\nRef 600100200403`; const email = `Dear Customer, Rs.10.00 has been debited from account 1234 to VPA sunita@okaxis SUNITA DEVI on ${D()}. Your UPI transaction reference number is 600100200403.`;
  it.each([['all at once', false], ['one after another', true]])('app, Google Pay, SMS and email count once, %s', async (_n, step) => { for (const order of [[0, 1, 2, 3], [3, 2, 1, 0], [1, 0, 3, 2]]) { g = new Google(URL1); g.deploy(sheetScript(K, true)); const p = await ready(); for (const i of order) { if (i === 3) mail('m1', email); else send([app(), gpay(), sms][i]); if (step) await p.Y.syncNow(); } await p.Y.syncNow(); expect(g.rows('Arc Inbox')).toHaveLength(4); expect(rows(p), String(order)).toHaveLength(1); expect(p.S.get().queue, String(order)).toHaveLength(0); expect(bal(p)).toBe(99000); } });
  it('the same notification sent twice by the iPhone counts once', async () => { const p = await ready(); send(gpay()); send(gpay(1)); send(app()); send(app(1)); await p.Y.syncNow(); expect(rows(p)).toHaveLength(1); expect(bal(p)).toBe(99000); });
  it('two real payments of ten rupees are never folded into one', async () => {
    const p = await ready(); send(app(20)); send(app().replace('403', '777')); await p.Y.syncNow(); expect(rows(p)).toHaveLength(2);
    const q = await (async () => { g = new Google(URL1); g.deploy(sheetScript(K, true)); return ready(); })(); await q.S.saveSettings({ upiAccount: 'H' }); send(gpay(20)); await q.Y.syncNow(); send(gpay()); await q.Y.syncNow(); expect(rows(q).length + q.S.get().queue.length).toBe(2);
    const r = await (async () => { g = new Google(URL1); g.deploy(sheetScript(K, true)); return ready(); })(); send(app(12)); send(gpay(12)); await r.Y.syncNow(); send(gpay()); await r.Y.syncNow(); expect(rows(r).length + r.S.get().queue.length).toBe(2);
  });
  it('two different people within minutes stay two', async () => { const p = await ready(); send(alert('HDFC Bank', 'UPI', 'You paid ₹10 to Ravi Kumar', 20)); send(gpay()); await p.Y.syncNow(); expect(rows(p).length + p.S.get().queue.length).toBe(2); });
  it('one typed by hand is not counted a second time', async () => { const p = await ready(); const d = new Date(); await p.S.saveTxn({ type: 'expense', status: 'ok', amount: 1000, accountId: 'H', date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, desc: 'Sunita', category: 'Other', method: 'UPI', source: 'manual', reviewed: true }); send(app()); await p.Y.syncNow(); expect(bal(p)).toBe(99000); });
});
describe('payment apps that do not name the bank', () => {
  it('wait for one tap, or go to the usual account when the user has set one', async () => { const p = await ready(); send(alert('Google Pay', 'Sunita Devi paid you ₹10.00', '')); await p.Y.syncNow(); expect(rows(p)).toHaveLength(0); expect(p.S.get().queue).toHaveLength(1); expect(p.S.get().settings.inboxLog![0]).toMatchObject({ what: 'waits', from: 'Google Pay', why: 'Pick the account this belongs to.' }); await p.S.saveSettings({ upiAccount: 'K' }); send(alert('Google Pay', 'Ravi Kumar paid you ₹20.00', '')); await p.Y.syncNow(); expect(bal(p, 'K')).toBe(103000); expect(p.S.get().queue).toHaveLength(0); });
  it.each([[true], [false]])('the bank corrects a wrong usual account, bank last: %s', async (last) => { const p = await ready(); await p.S.saveSettings({ upiAccount: 'K' }); const a = alert('Google Pay', 'Sunita Devi paid you ₹10.00', ''), b = alert('HDFC Bank', 'UPI', `Rs.10.00 credited to a/c XX1234 on ${D()} by a/c linked to VPA mother@okaxis (UPI Ref No 600100200402)`); for (const t of last ? [a, b] : [b, a]) { send(t); await p.Y.syncNow(); } expect(rows(p)).toHaveLength(1); expect([bal(p), bal(p, 'K')]).toEqual([101000, 100000]); });
});
describe('a bank account and a credit card at the same bank', () => {
  const both = async () => { const p = await ready(); await p.S.saveAccount({ id: 'C', name: 'HDFC Credit Card', institution: 'HDFC Bank', last4: '9012', kind: 'card', opening: 0, openingDate: '2026-12-01' }); return p; };
  it.each([['Money received', 'You have received ₹10 from Sunita Devi', 101000], ['Payment successful', '₹10 paid to Ravi Kumar via UPI', 99000], ['UPI', 'You paid ₹10 to Ravi Kumar', 99000]])('%s: %s goes to the bank account', async (t, b, want) => { const p = await both(); send(alert('HDFC Bank', t, b)); await p.Y.syncNow(); expect(rows(p)).toHaveLength(1); expect(rows(p)[0].assumed).toBe(true); expect(bal(p)).toBe(want); });
  it.each([['Card', '₹450 spent at Amazon'], ['Transaction alert', 'Your card was used for ₹450 paid to Amazon'], ['Payment received', 'Payment of ₹5,000 received']])('%s: %s still asks', async (t, b) => { const p = await both(); send(alert('HDFC Bank', t, b)); await p.Y.syncNow(); expect(bal(p)).toBe(100000); expect(rows(p).filter((x) => x.accountId === 'H')).toHaveLength(0); });
  it('an SMS with the card digits corrects it', async () => { const p = await both(); send(alert('HDFC Bank', 'Payment successful', '₹700 paid to Ravi Stores via UPI')); await p.Y.syncNow(); expect(bal(p)).toBe(30000); send(`Rs.700.00 spent on HDFC Bank Credit Card x9012 at RAVI STORES on ${D()} via UPI`); await p.Y.syncNow(); expect({ rows: rows(p).map((x) => [x.accountId, x.amount, x.assumed]), queue: p.S.get().queue.map((c) => [c.accountId, c.dup, c.why]) }).toEqual({ rows: [['C', 70000, undefined]], queue: [] }); });
});
describe('nothing disappears without a word', () => {
  it('the list says what became of each message, and stays out of the backup', async () => { const p = await ready(); send('Arc test 3'); send(alert('HDFC Bank', 'Card', 'Rs 5000 statement is due on 05-01-27')); await p.Y.syncNow(); const l = p.S.get().settings.inboxLog!; expect(l.map((x) => x.what).sort()).toEqual(['no', 'test']); expect(l.find((x) => x.what === 'no')!.why).toBeTruthy(); expect(JSON.stringify(p.S.makeBackup())).not.toContain('inboxLog'); });
  it('a test alone does not count as a bank message', async () => { const p = await ready(); send('Arc test 3'); await p.Y.syncNow(); expect(p.S.get().settings.smsLast).toBeTruthy(); expect(p.S.get().settings.bankLast).toBeUndefined(); });
  it('an inbox tab emptied by hand is noticed', async () => { const p = await ready(); for (const n of [1, 2, 3]) send(alert('HDFC Bank', 'UPI', `Rs.${n}0.00 debited from a/c XX1234 on ${D()} to VPA a@okaxis (UPI Ref No 60010020040${n})`)); await p.Y.syncNow(); const n0 = rows(p).length; expect(n0).toBe(3); g.sheets.get('Arc Inbox')!.cells.splice(1); send(alert('HDFC Bank', 'UPI', `Rs.55.00 debited from a/c XX1234 on ${D()} to VPA b@okaxis (UPI Ref No 600100200999)`)); await p.Y.checkInbox(); expect(rows(p)).toHaveLength(4); });
  it('saving by itself comes on once messages arrive, unless the user chose otherwise', async () => { const p = await ready(false); await p.S.saveSettings({ autoSet: undefined }); expect(await p.Y.autoOn()).toBe(false); send('Arc test 3'); await p.Y.syncNow(); expect(p.S.get().settings.autoAdd).toBe(true); await p.S.saveSettings({ autoAdd: false, autoSet: true }); expect(await p.Y.autoOn()).toBe(false); expect(p.S.get().settings.autoAdd).toBe(false); });
});
