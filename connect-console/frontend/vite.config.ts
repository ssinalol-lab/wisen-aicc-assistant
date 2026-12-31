import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// 기본: 서버(8090)에 붙는 화면. --mode offline: 서버 없이 여는 단독 HTML (tools/build-offline.py 가 데이터를 넣어 마무리)
export default defineConfig(({ mode }) => mode === 'offline' ? {
  plugins: [react(), viteSingleFile()],
  define: { 'import.meta.env.VITE_OFFLINE': JSON.stringify('1') },
  resolve: { alias: { 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css': 'pretendard/dist/web/variable/pretendardvariable.css' } },
  build: { outDir: 'dist-offline', assetsInlineLimit: 100_000_000, cssCodeSplit: false },
} : {
  plugins: [react()],
  server: { port: 5190, proxy: { '/api': 'http://localhost:8090' } },
  build: { outDir: 'dist' },
})
