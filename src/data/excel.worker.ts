import { readGrids } from './excel';
self.onmessage = (e: MessageEvent<ArrayBuffer>) => { let m; try { m = { grids: readGrids(e.data) }; } catch (x) { m = { error: (x as Error).message }; } (self as unknown as Worker).postMessage(m); };
