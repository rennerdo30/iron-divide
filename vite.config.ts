import { defineConfig } from 'vite'
export default defineConfig({
  // The same bundle can be mounted on a game portal or served at the LAN root.
  base: './',
  build: { outDir: 'dist/play', target: 'es2022', chunkSizeWarningLimit: 800 },
})
