/** Offline worker and clean updates. A new version downloads in full, then waits for the person to tap Update. */
let reg: ServiceWorkerRegistration | undefined; let ready: ((go: () => void) => void) | undefined;
const offer = () => { const w = reg?.waiting; if (w && navigator.serviceWorker.controller) ready?.(() => w.postMessage('update')); };
const watch = (w: ServiceWorker | null) => w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(); });
export async function startUpdates(onReady: (go: () => void) => void) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return; ready = onReady; let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
  try { reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }); } catch (e) { console.warn('Offline use is not available', e); return; }
  offer(); watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg!.installing)); let last = Date.now();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - last > 30 * 60000) { last = Date.now(); reg!.update().catch(() => {}); } });
}
export async function checkUpdate(): Promise<'new' | 'none'> {
  if (!reg) throw new Error('Updates come by themselves when you reload this page.'); if (!navigator.onLine) throw new Error('You are offline. Try again with internet.');
  try { await reg.update(); } catch { throw new Error('Could not check right now. Try again later.'); }
  const w = reg.installing; if (w) await new Promise<void>((ok) => { const t = setTimeout(ok, 20000); w.addEventListener('statechange', () => { clearTimeout(t); ok(); }); }); if (reg.waiting) { offer(); return 'new'; } return 'none';
}
