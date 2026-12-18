import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// 개발 서버: /api 와 /ws 를 Spring Boot(8080)로 넘긴다.
// `vite build --mode offline`: 서버 없이 여는 단독 HTML 데모 (tools/offline/build.sh 가 녹화 데이터를 넣어 마무리)
export default defineConfig(({ mode }) => mode === 'offline' ? {
  plugins: [react(), viteSingleFile()],
  define: { 'import.meta.env.VITE_OFFLINE': JSON.stringify('1') },
  resolve: { alias: { 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css': 'pretendard/dist/web/variable/pretendardvariable.css' } },
  build: { outDir: 'dist-offline', assetsInlineLimit: 100_000_000, cssCodeSplit: false, copyPublicDir: false },
} : {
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
