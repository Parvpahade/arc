/** What kind of phone and window Arc is running in. */
const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
export const isIphone = /iPhone|iPod/.test(ua) || (/iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** Real Safari, not the small browser inside WhatsApp, Instagram and others. */
export const isSafari = isIphone && /Version\/[\d.]+.*Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPT\/|DuckDuckGo|GSA\//.test(ua);
/** Private keyed settings that belong to this phone only and are not money: lock tries and so on. */
export const local = { get: (k: string) => { try { return localStorage.getItem('arc-' + k); } catch { return null; } }, set: (k: string, v: string | null) => { try { v === null ? localStorage.removeItem('arc-' + k) : localStorage.setItem('arc-' + k, v); } catch { /* storage off */ } } };
