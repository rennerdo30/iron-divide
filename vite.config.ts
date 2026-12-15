import { defineConfig } from 'vite'
export default defineConfig({
  build: { outDir: 'dist/play', target: 'es2022', chunkSizeWarningLimit: 800 },
})
