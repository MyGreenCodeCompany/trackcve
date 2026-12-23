import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    // Le socle (React + Material UI) pèse ~550 ko minifié (~180 ko compressé) ;
    // les écrans sont chargés à la demande dans des fichiers séparés.
    chunkSizeWarningLimit: 600,
  },
  server: {
    port: 5173,
    // En développement, les appels /api sont redirigés vers le backend Express.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
