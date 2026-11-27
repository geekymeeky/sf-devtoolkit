import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.json' with { type: 'json' };
import { toFirefoxManifest } from './scripts/firefoxManifest.js';

// TARGET=firefox builds the Firefox version into dist-firefox/ (npm run build:firefox).
const firefox = process.env.TARGET === 'firefox';

export default defineConfig({
  plugins: [
    react(),
    firefox ? crx({ manifest: toFirefoxManifest(manifest), browser: 'firefox' }) : crx({ manifest }),
  ],
  build: {
    outDir: firefox ? 'dist-firefox' : 'dist',
    rollupOptions: {
      input: {
        popup: 'src/popup/popup.html',
        app: 'src/app/app.html'
      },
      output: {
        // React in its own chunk (shared by the popup and the app), so the app's
        // own code can be measured against the bundle budget (scripts/check-size.mjs).
        manualChunks: id =>
          /node_modules\/(react|react-dom|scheduler)\//.test(id)
            ? 'vendor'
            : /node_modules\/@anthropic-ai\//.test(id)
              ? 'anthropic-sdk' // only loaded when the optional AI assistant sends a request
              : undefined,
      }
    }
  }
});
