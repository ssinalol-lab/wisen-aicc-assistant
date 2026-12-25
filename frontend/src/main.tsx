import { opaqueHref } from './offline/shim'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter, MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './demo.css'
import './app.css'
import './theme.css'
import './polish.css'
import './clean.css'
import App from './App'
import Embed from './pages/Embed'
import EmbedDemo from './pages/EmbedDemo'
import { DocPage } from './components/Assist'
import { OFFLINE, routePath } from './offline/env'
import { applyTheme } from './lib/theme'

applyTheme() // 첫 화면부터 저장된 화이트/다크 모드로 (깜빡임 방지)
window.addEventListener('storage', (e) => { if (e.key === 'wisen-theme') applyTheme() }) // AI Assist 별도 창도 함께 바뀜

// /embed: CCAP 옆 별도 창(SSO)으로 여는 AI Assist (머리글·메뉴 없음), /embed/demo: CCAP 모형과 연동 확인 화면, /doc/:n: 추천 근거 문서
const path = routePath()
const Root = path.startsWith('/embed/demo') ? EmbedDemo : path.startsWith('/embed') ? Embed : path.startsWith('/doc/') ? DocPage : null

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } })

// 미리보기 창(about:srcdoc)처럼 주소를 URL 로 만들 수 없으면 주소창 대신 메모리 라우터로 움직인다
const Router = OFFLINE ? (opaqueHref ? ({ children }: { children: React.ReactNode }) => <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter> : HashRouter) : BrowserRouter
const render = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      {Root ? <Root /> : <Router><App /></Router>}
    </QueryClientProvider>
  </StrictMode>,
)
// 단독 HTML 데모: 파일 안의 녹화 데이터를 풀고 가짜 서버를 붙인 뒤 그린다
if (OFFLINE) import('./offline/server').then((m) => m.bootOffline()).then(render)
else render()
