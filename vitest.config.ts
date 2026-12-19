import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/parsers.ts', 'src/library.ts', 'src/background.ts', 'src/requests.ts', 'src/order.ts', 'src/playlist.ts', 'src/catalog.ts'],
      exclude: [],
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 90,
        lines: 90,
      },
    },
  },
});
