import { defineConfig } from 'vite';
import path from 'node:path';

// Frontend liegt in client/, gemeinsamer Code in shared/ (wird von Server und Client importiert).
// Im Build entsteht dist/, das der Node-Server in der Produktion ausliefert.
const backend = `http://localhost:${process.env.PORT || 3000}`;

export default defineConfig({
  root: 'client',
  publicDir: 'public',
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    port: 5173,
    host: true,
    fs: { allow: [path.resolve(__dirname)] },
    proxy: {
      '/socket.io': { target: backend, ws: true, changeOrigin: true },
      '/api': { target: backend, changeOrigin: true },
    },
  },
});
