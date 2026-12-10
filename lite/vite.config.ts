import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative paths, so the built site works from any GitHub Pages address (https://<name>.github.io/<repo>/).
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: true, port: 5174, fs: { allow: ['..'] } },
  build: { chunkSizeWarningLimit: 2000 },
});
