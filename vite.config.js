import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.json' with { type: 'json' };

export default defineConfig({
  plugins: [
    react(),
    crx({ manifest }),
  ],
  build: {
    rollupOptions: {
      input: {
        popup: 'src/popup/popup.html',
        app: 'src/app/app.html'
      },
      output: {
        // React in its own chunk (shared by the popup and the app), so the app's
        // own code can be measured against the bundle budget (scripts/check-size.mjs).
        manualChunks: id => (/node_modules\/(react|react-dom|scheduler)\//.test(id) ? 'vendor' : undefined),
      }
    }
  }
});
