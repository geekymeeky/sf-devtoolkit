import { defineConfig } from 'vitest/config';

// Separate from vite.config.js so the crx plugin doesn't run under tests.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{js,jsx}'],
    setupFiles: ['tests/helpers/setup.js'],
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.js'],
      reporter: ['text-summary', 'html'],
      // A floor, not a target: CI fails if lib coverage drops below where it is today.
      thresholds: { lines: 75, statements: 72, functions: 70, branches: 62 },
    },
  },
});
