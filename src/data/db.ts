/** Everything lives in this phone's own database (IndexedDB). All parts of one change are saved together or not at all. */
export type Table = 'accounts' | 'txns' | 'categories' | 'rules' | 'nospend' | 'people' | 'queue' | 'chat' | 'meta' | 'dirty';
const TABLES: Table[] = ['accounts', 'txns', 'categories', 'rules', 'nospend', 'people', 'queue', 'chat', 'meta', 'dirty'];
let conn: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  conn ??= new Promise((ok, no) => {
    const r = indexedDB.open('arc-finance', 2);
    r.onupgradeneeded = () => TABLES.forEach((t) => r.result.objectStoreNames.contains(t) || r.result.createObjectStore(t, { keyPath: 'id' }));
    r.onsuccess = () => { r.result.onclose = () => { conn = null; }; r.result.onversionchange = () => { r.result.close(); conn = null; }; ok(r.result); };
    r.onerror = () => { conn = null; no(r.error); };
  });
  return conn;
}
/** iPhones sometimes drop the connection while the app is in the background, so one fresh try is made. */
async function run<T>(tables: Table[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => () => T): Promise<T> {
  for (let tryNo = 0; ; tryNo++) {
    try {
      const db = await open();
      return await new Promise<T>((ok, no) => { 
        const t = db.transaction(tables, mode); let done: () => T; t.oncomplete = () => ok(done()); t.onabort = () => no(t.error ?? new Error('Saving was stopped'));
        // If one row cannot be stored, the rows before it must not be kept either.
        try { done = fn(t); } catch (e) { no(e); try { t.abort(); } catch { /* already closed */ } }
      });
    } catch (e) { conn = null; if (tryNo) throw e; }
  }
}
export type Row = { id: string };
export interface Write { table: Table; put?: Row[]; del?: string[]; clear?: boolean }
export const readAll = () => run(TABLES, 'readonly', (t) => { const out = {} as Record<Table, any[]>; for (const n of TABLES) { const r = t.objectStore(n).getAll(); r.onsuccess = () => { out[n] = r.result; }; } return () => out; });
export const write = (ws: Write[]) => (ws.length ? run([...new Set(ws.map((w) => w.table))], 'readwrite', (t) => { for (const w of ws) { const s = t.objectStore(w.table); if (w.clear) s.clear(); w.del?.forEach((id) => s.delete(id)); w.put?.forEach((r) => s.put(r)); } return () => undefined; }) : Promise.resolve(undefined));
