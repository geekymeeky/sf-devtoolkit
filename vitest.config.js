import { defineConfig } from 'vitest/config';

// Separate from vite.config.js so the crx plugin doesn't run under tests.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{js,jsx}'],
    setupFiles: ['tests/helpers/setup.js'],
    restoreMocks: true,
  },
});
