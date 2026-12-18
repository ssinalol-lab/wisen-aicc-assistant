import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './demo.css'
import './app.css'
import './theme.css'
import App from './App'
import Embed from './pages/Embed'
import EmbedDemo from './pages/EmbedDemo'
import { OFFLINE, routePath } from './offline/env'

// /embed: CCAP iframe 용 AI Assist (머리글·메뉴 없음), /embed/demo: CCAP 모형 옆에 붙인 연동 확인 화면
const path = routePath()
const Root = path.startsWith('/embed/demo') ? EmbedDemo : path.startsWith('/embed') ? Embed : null

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } })

const Router = OFFLINE ? HashRouter : BrowserRouter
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
