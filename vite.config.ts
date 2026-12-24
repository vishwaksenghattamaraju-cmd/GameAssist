import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  appType: 'spa',
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/public/*.mp4', '**/release/**'],
    },
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
