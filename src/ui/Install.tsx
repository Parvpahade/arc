import { useState } from 'react';
import { Copy, Ellipsis, Share, SquarePlus } from 'lucide-react';
import { isIphone, isSafari } from './platform';
export const appLink = () => location.origin + location.pathname.replace(/index\.html$/, '');
export function CopyLink({ url = appLink(), label = 'Copy the link' }: { url?: string; label?: string }) { const [ok, setOk] = useState<boolean | null>(null); return <><button type="button" className="btn wide" onClick={async () => { try { await navigator.clipboard.writeText(url); setOk(true); } catch { setOk(false); } }}><Copy size={17} />{ok ? 'Copied' : label}</button>{ok === false && <p className="tip sel">{url}</p>}</>; }
/** How to put Arc on the Home Screen, for the browser this is open in. */
export function InstallSteps() {
  if (isIphone && !isSafari) return <><p className="tip gold">You are not in Safari right now. Open this link in Safari first, then follow the steps.</p><CopyLink /><Steps /></>;
  if (!isIphone) return <><p>On an iPhone, open this link in Safari and follow these steps. On a computer, Chrome and Edge show an Install button at the end of the address bar.</p><CopyLink /><Steps /></>;
  return <Steps />;
}
const Steps = () => <ol className="steps big"><li><i><Share size={18} /></i><span>Tap <b>Share</b> at the bottom of Safari. If you do not see it, tap <Ellipsis size={16} className="ic" /> first, then <b>Share</b>.</span></li><li><i><SquarePlus size={18} /></i><span>Scroll down and tap <b>Add to Home Screen</b>. If you do not see it, tap <b>View More</b> first.</span></li><li><i><b>Add</b></i><span>If you see <b>Open as Web App</b>, leave it on. Tap <b>Add</b>.</span></li><li><i><img src="./icons/icon-180.png" alt="" /></i><span>Close Safari and open <b>Arc</b> from your Home Screen.</span></li></ol>;
