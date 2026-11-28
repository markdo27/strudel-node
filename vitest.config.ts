import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { superdoughContextPoolPlugin } from './config/superdough-context-pool';

export default defineConfig({
  plugins: [superdoughContextPoolPlugin()],
  resolve: {
    alias: {
      '@kabelsalat/web': path.resolve(__dirname, 'node_modules/@kabelsalat/web/dist/index.mjs'),
      '@kabelsalat/core': path.resolve(__dirname, 'node_modules/@kabelsalat/core/dist/index.mjs'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
    server: {
      deps: {
        inline: [/@strudel\//, /@kabelsalat\//, /superdough/],
      },
    },
  },
});
