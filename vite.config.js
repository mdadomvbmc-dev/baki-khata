import { defineConfig } from 'vite';
import { readFileSync, readdirSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const BUILD = String(Date.now());

// Generates dist/sw.js (offline cache for the PWA) with the exact list of built files inside it.
function pwaServiceWorker() {
  return {
    name: 'baki-pwa-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = new Set(['./', './index.html']);
      Object.keys(bundle).forEach((f) => files.add('./' + f));
      readdirSync(new URL('./public', import.meta.url)).forEach((f) => files.add('./' + f));
      files.delete('./sw.js');
      [...files].forEach((f) => { if (f.endsWith('.woff')) files.delete(f); }); // woff2 is enough for every browser that can install a PWA
      const src = readFileSync(new URL('./sw.template.js', import.meta.url), 'utf8')
        .replace('__BUILD__', BUILD)
        .replace('__FILES__', JSON.stringify([...files]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    }
  };
}

// base './' = relative paths: works on GitHub Pages sub-path (/baki-khata/), Vercel and inside the Android app.
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_ID__: JSON.stringify(BUILD) },
  // Old browsers (Windows 7 = Chrome/Edge 109 max, Firefox 115 ESR max) -> compile for older syntax too.
  build: { target: ['chrome87', 'edge88', 'firefox78', 'safari14'], chunkSizeWarningLimit: 2000 },
  plugins: [pwaServiceWorker()]
});
