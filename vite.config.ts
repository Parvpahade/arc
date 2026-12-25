import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
const BUILD = process.env.ARC_BUILD ?? new Date().toISOString().slice(0, 16).replace('T', ' ');
/** Writes the offline worker with the exact list of files in this build, so an update is all or nothing. */
function offline(): Plugin {
  let out = 'dist';
  return {
    name: 'arc-offline', apply: 'build',
    configResolved(c) { out = resolve(c.root, c.build.outDir); },
    // Only these addresses may ever be contacted. Checked by the browser itself.
    transformIndexHtml: () => [{ tag: 'meta', injectTo: 'head-prepend', attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' https://script.google.com https://script.googleusercontent.com https://generativelanguage.googleapis.com; object-src 'none'; base-uri 'self'; form-action 'self'" } }, { tag: 'meta', injectTo: 'head', attrs: { name: 'arc-build', content: BUILD } }],
    closeBundle() {
      copyFileSync('THIRD-PARTY.md', join(out, 'licenses.txt'));
      const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
      const files = walk(out).map((f) => relative(out, f).replace(/\\/g, '/')).filter((f) => !/^(reminders|splash|ios2[67])\/|^sw\.js$|\.map$|^\.nojekyll$/.test(f)).sort();
      const h = createHash('sha256'); for (const f of files) h.update(f).update(readFileSync(join(out, f)));
      const sw = readFileSync('src/sw.js', 'utf8').replace('__ID__', h.digest('hex').slice(0, 12)).replace('__BUILD__', BUILD).replace("'__FILES__'", JSON.stringify(files.filter((f) => f !== 'index.html')));
      writeFileSync(join(out, 'sw.js'), sw); writeFileSync(join(out, '.nojekyll'), '');
    },
  };
}
export default defineConfig({
  // Relative links, so the same build works under /arc/ or any other folder.
  base: './',
  plugins: [react(), offline()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  build: { target: ['es2022', 'safari16.4'], chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  worker: { format: 'es' },
});
