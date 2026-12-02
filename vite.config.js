import { defineConfig } from 'vite';
// base './' = relative paths: works on GitHub Pages sub-path (/baki-khata/), Vercel and inside the Android app.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 2000 } });
