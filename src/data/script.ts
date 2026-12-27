import { OTP_PATTERNS } from '../core/omoi-parser';
/** The small program the user pastes into their OWN Google Sheet. It is the only "server" Arc ever talks to. */
export const makeKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
/** A second, weaker code for the iPhone Shortcut. It can only drop a bank message in, never read anything, and the main key cannot be worked out from it. */
export const smsCode = (key: string) => key.slice(28);
export const smsLink = (url: string, key: string) => `${url.trim()}?k=${smsCode(key)}`;
/** Raised when the script changes in a way the app needs. */
export const SCRIPT_VERSION = 3;
/** From this version on the script takes messages from the iPhone. Newer ones only find more bank mails, so they are advised, not forced. */
export const SMS_SCRIPT = 2;
export function sheetScript(key: string, email: boolean): string {
  return `// Arc backup for your own Google Sheet. Paste all of this, then Deploy > New deployment > Web app.
var KEY = '${key}';
function sheet_(name, head) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.getRange(1, 1, s.getMaxRows(), head.length).setNumberFormat('@'); s.appendRow(head); s.setFrozenRows(1); }
  return s;
}
// A new sheet has only 1,000 rows, so more are added before writing past the end.
function room_(s, rows) { var m = s.getMaxRows(); if (rows > m) s.insertRowsAfter(m, rows - m + 500); }
function data_() { return sheet_('Arc Data', ['id', 'rev', 'updated', 'json']); }
function inbox_() { return sheet_('Arc Inbox', ['no', 'when', 'from', 'text', 'mail id']); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet() { return out_({ ok: true, app: 'arc-finance' }); }
function doPost(e) {
  if (e.parameter && e.parameter.k) return sms_(String(e.parameter.k), String((e.postData && e.postData.contents) || ''));
  var b; try { b = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'bad request' }); }
  if (!b || b.key !== KEY) return out_({ ok: false, error: 'wrong key' });
  var lock = LockService.getScriptLock(); try { lock.waitLock(25000); } catch (x) { return out_({ ok: false, error: 'busy, try again in a minute' }); }
  try {
    if (b.action === 'sync') return out_(sync_(b));
    return out_({ ok: false, error: 'unknown action' });
  } catch (x) { return out_({ ok: false, error: String(x) }); } finally { lock.releaseLock(); }
}
// The iPhone Shortcut sends messages here. Its code can only add a bank message. It cannot read anything.
var OTP = [${OTP_PATTERNS.map(String).join(', ')}];
function isBank_(t) {
  if (/^\\s*arc test\\b/i.test(t)) return true;
  if (!/\\d/.test(t) || OTP.some(function (r) { return r.test(t); })) return false;
  return /\\b(debit(ed)?|credit(ed)?|spent|withdrawn|withdrawal|purchase|paid|sent|deducted|charged|used for|received|deposited|refund(ed)?|added to|declined|failed|unsuccessful|revers(ed|al))\\b/i.test(t) && /\\b(a\\/?c|ac|acct?|account|card|upi|vpa|imps|neft|rtgs|atm|bank|wallet)\\b/i.test(t);
}
function sms_(k, raw) {
  if (k !== KEY.slice(28)) return out_({ ok: false, error: 'wrong code' });
  var t = raw, j; try { j = JSON.parse(raw); if (j && typeof j === 'object') t = String(j.text || ''); else if (typeof j === 'string') t = j; } catch (x) {}
  t = t.trim().slice(0, 2000); if (!isBank_(t)) return out_({ ok: true, saved: false });
  var lock = LockService.getScriptLock(); try { lock.waitLock(25000); } catch (x) { return out_({ ok: false, error: 'busy' }); }
  try {
    // An iPhone sometimes runs an automation twice for one message.
    var s = inbox_(), last = s.getLastRow(), n = Math.min(last - 1, 10), old = n > 0 ? s.getRange(last - n + 1, 1, n, 4).getValues() : [];
    if (old.some(function (r) { return r[2] === 'sms' && r[3] === t && Date.now() - new Date(r[1]).getTime() < 180000; })) return out_({ ok: true, saved: true });
    addInbox_('sms', t, new Date(), ''); return out_({ ok: true, saved: true });
  } catch (x) { return out_({ ok: false, error: String(x) }); } finally { lock.releaseLock(); }
}
function sync_(b) {
  var s = data_(), last = s.getLastRow(), rows = last > 1 ? s.getRange(2, 1, last - 1, 4).getValues() : [], at = {}, rev = 0, i;
  for (i = 0; i < rows.length; i++) { at[rows[i][0]] = i; rev = Math.max(rev, Number(rows[i][1])); }
  var put = b.records || [], next = rev + 1, fresh = [], lo = -1, hi = -1;
  for (i = 0; i < put.length; i++) {
    var r = put[i], row = [r.id, String(next), String(r.at), JSON.stringify(r.v)], k = at[r.id];
    if (k === undefined) { at[r.id] = rows.length + fresh.length; fresh.push(row); }
    else if (k >= rows.length) { fresh[k - rows.length] = row; }
    else if (Number(rows[k][2]) < Number(r.at)) { rows[k] = row; lo = lo < 0 ? k : Math.min(lo, k); hi = Math.max(hi, k); }
  }
  if (lo >= 0) s.getRange(lo + 2, 1, hi - lo + 1, 4).setValues(rows.slice(lo, hi + 1));
  if (fresh.length) room_(s, rows.length + 1 + fresh.length);
  if (fresh.length) s.getRange(rows.length + 2, 1, fresh.length, 4).setNumberFormat('@').setValues(fresh);
  var all = rows.concat(fresh), back = [], top = Number(b.since || 0);
  for (i = 0; i < all.length; i++) { var n = Number(all[i][1]); if (n > Number(b.since || 0)) back.push({ id: all[i][0], at: Number(all[i][2]), v: JSON.parse(all[i][3]) }); top = Math.max(top, n); }
${email ? '  if (b.mail) try { readMail(); } catch (x) { var mailError = String(x); }\n' : ''}  var ib = inbox_(), il = ib.getLastRow(), items = il > 1 ? ib.getRange(2, 1, il - 1, 4).getValues() : [], news = [];
  for (i = 0; i < items.length; i++) if (Number(items[i][0]) > Number(b.inbox || 0)) news.push({ no: Number(items[i][0]), when: String(items[i][1]), from: items[i][2], text: items[i][3] });
  if (b.table) table_(b.table);
  return { ok: true, v: ${SCRIPT_VERSION}, rev: top, records: back, inbox: news${email ? ', mailError: mailError' : ''} };
}
function addInbox_(from, text, when, mail) {
  var s = inbox_(), last = s.getLastRow(), no = last > 1 ? Number(s.getRange(last, 1).getValue()) + 1 : 1;
  room_(s, last + 1);
  s.getRange(last + 1, 1, 1, 5).setNumberFormat('@').setValues([[String(no), when.toISOString(), from, text, mail]]);
}
function table_(t) {
  var s = sheet_('Transactions', t[0]); s.clearContents(); room_(s, t.length);
  s.getRange(1, 1, t.length, t[0].length).setNumberFormat('@').setValues(t);
}
${email ? `// Reads only bank payment emails from the last 14 days.
function readMail() {
  var q = 'newer_than:14d from:(bank.in OR hdfcbank OR hdfc OR kotak OR icicibank OR icici OR sbi OR axisbank OR axis OR idfcfirstbank OR idfcfirst OR indusind OR yesbank OR yes OR rblbank OR rbl OR federalbank OR aubank OR au OR pnb OR bankofbaroda OR canarabank OR unionbankofindia OR idbi OR indianbank OR onecard) (debited OR credited OR spent OR withdrawn OR refund OR reversed OR received)';
  var s = inbox_(), last = s.getLastRow(), seen = {}, i, j; if (last > 1) s.getRange(2, 5, last - 1, 1).getValues().forEach(function (r) { seen[r[0]] = 1; });
  var threads = GmailApp.search(q, 0, 60), list = [];
  for (i = 0; i < threads.length; i++) { var m = threads[i].getMessages(); for (j = 0; j < m.length; j++) if (!seen[m[j].getId()] && m[j].getDate() > new Date(Date.now() - 14 * 864e5)) list.push(m[j]); }
  list.sort(function (a, b) { return a.getDate() - b.getDate(); });
  list.forEach(function (x) { addInbox_('email', (x.getSubject() + '\\n' + x.getPlainBody()).replace(/https?:\\S+/g, '').replace(/[ \\t]+/g, ' ').replace(/\\n\\s*\\n+/g, '\\n').slice(0, 1800), x.getDate(), x.getId()); });
}
// Run this once from the editor if you want Google to check your mail every hour by itself.
function checkMailEveryHour() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'hourly') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hourly').timeBased().everyHours(1).create(); hourly();
}
function hourly() { var l = LockService.getScriptLock(); l.waitLock(25000); try { readMail(); } finally { l.releaseLock(); } }
` : ''}`;
}
