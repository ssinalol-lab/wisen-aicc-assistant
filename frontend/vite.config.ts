import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 개발 서버: /api 와 /ws 를 Spring Boot(8080)로 넘긴다.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
      '/ws': { target: 'ws://localhost:8080', ws: true },
    },
  },
  build: { outDir: 'dist' },
})
