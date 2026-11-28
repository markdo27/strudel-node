import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {
  superdoughContextPoolPlugin,
  superdoughEsbuildPlugin,
} from './config/superdough-context-pool';

export default defineConfig({
  plugins: [superdoughContextPoolPlugin(), react()],
  optimizeDeps: {
    esbuildOptions: {
      plugins: [superdoughEsbuildPlugin()],
    },
  },
});
