import { defineConfig } from 'vitest/config';

/** Unit tests of the UI (rules, field component, manual anchors). The browser suite lives in e2e/ and has its own runner. */
export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
    globals: false,
    restoreMocks: true,
  },
});
