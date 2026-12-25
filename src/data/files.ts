import { parseCsv, parseGrid, parseLines, type Statement, type Word } from '../core/statement';
export class NeedsPassword extends Error { constructor(public wrong: boolean) { super(wrong ? 'That password did not work. Try again.' : 'This statement is locked. Type its password.'); } }
const EXCEL_BAD = 'This Excel file could not be opened. Try the CSV version from your bank.';
export async function readStatement(f: File, password?: string): Promise<Statement> {
  if (f.size > 25e6) throw new Error('This file is too big. Download a shorter period.'); const buf = await f.arrayBuffer(); const head = new Uint8Array(buf.slice(0, 1024)); const is = (...b: number[]) => b.every((x, i) => head[i] === x); let out: Statement | null = null;
  if (!buf.byteLength) throw new Error('This file is empty.');
  if (is(0x25, 0x50, 0x44, 0x46) || /%PDF-/.test(String.fromCharCode(...head))) out = await pdf(buf, password);
  else if (is(0x50, 0x4b) || is(0xd0, 0xcf, 0x11, 0xe0)) out = await excel(buf);
  else {
    // Many banks save plain text or a web page under the name .xls, so what is inside decides.
    const text = new TextDecoder(is(0xff, 0xfe) ? 'utf-16le' : is(0xfe, 0xff) ? 'utf-16be' : 'utf-8').decode(buf);
    out = /<table/i.test(text) ? await excel(buf) : /[\0-\x08]/.test(text.slice(0, 1000)) ? null : parseGrid(parseCsv(text));
  }
  if (!out) throw new Error('I could not find a transaction table in this file. Try the CSV or Excel version from your bank.'); return out;
}
/** The Excel reader works in its own worker, so a broken or hostile file can only stop that worker, never Arc. */
function grids(buf: ArrayBuffer): Promise<string[][][]> {
  if (typeof Worker === 'undefined') return import('./excel').then((m) => m.readGrids(buf));
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./excel.worker.ts', import.meta.url), { type: 'module' }); const end = (f: () => void) => { clearTimeout(t); w.terminate(); f(); };
    const t = setTimeout(() => end(() => no(new Error('This Excel file took too long to read. Try the CSV version from your bank.'))), 30000);
    w.onmessage = (e) => end(() => (Array.isArray(e.data?.grids) ? ok(e.data.grids) : no(new Error(e.data?.error || EXCEL_BAD)))); w.onerror = (e) => { e.preventDefault?.(); end(() => no(new Error(EXCEL_BAD))); }; w.postMessage(buf);
  });
}
async function excel(buf: ArrayBuffer): Promise<Statement | null> {
  let best: Statement | null = null; for (const g of await grids(buf)) { const s = parseGrid(g); if (s && s.rows.length > (best?.rows.length ?? 0)) best = s; } return best;
}
async function pdf(buf: ArrayBuffer, password?: string): Promise<Statement | null> {
  const P = await import('pdfjs-dist/legacy/build/pdf.mjs'); P.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default; let doc;
  try { doc = await P.getDocument({ data: buf.slice(0), password, isEvalSupported: false } as any).promise; } catch (e: any) { if (e?.name === 'PasswordException') throw new NeedsPassword(e.code === 2); throw new Error('This PDF could not be opened.'); }
  const lines: Word[][] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent(); const rows: { y: number; w: Word[] }[] = [];
    for (const it of tc.items as any[]) { if (!it.str?.trim()) continue; const x = it.transform[4], y = it.transform[5]; const r = rows.find((q) => Math.abs(q.y - y) < 2.5); if (r) r.w.push({ x, w: it.width, s: it.str }); else rows.push({ y, w: [{ x, w: it.width, s: it.str }] }); }
    rows.sort((a, b) => b.y - a.y).forEach((r) => lines.push(r.w.sort((a, b) => a.x - b.x)));
  }
  await doc.destroy?.(); if (!lines.length) throw new Error('This PDF is a photo or scan, so there is no text to read. Use the CSV or Excel version.'); return parseLines(lines);
}
/** Opens the iPhone share sheet when there is one, otherwise downloads. */
export async function giveFile(name: string, text: string, type: string): Promise<boolean> {
  const f = new File([text], name, { type }); if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return true; } catch (e) { if ((e as Error).name === 'AbortError') return false; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
