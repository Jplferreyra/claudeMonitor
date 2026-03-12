import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/tests/setup.ts'],
  },
  server: {
    proxy: {
      '/api': 'http://localhost:40000',
      '/ws': { target: 'ws://localhost:40000', ws: true },
    },
  },
});
