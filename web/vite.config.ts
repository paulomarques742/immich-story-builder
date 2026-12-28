import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // A CSP do site não aceita tipos de letra embutidos na CSS.
  build: { assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined) },
  // ../server/src/lib/places.ts é partilhado com o servidor.
  server: { port: 3000, fs: { allow: ['.', '../server/src/lib'] }, proxy: { '/api': process.env.API_URL || 'http://localhost:3001' } },
});
