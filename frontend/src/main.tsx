import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './demo.css'
import './app.css'
import './theme.css'
import App from './App'
import Embed from './pages/Embed'
import EmbedDemo from './pages/EmbedDemo'

// /embed: CCAP iframe 용 AI Assist (머리글·메뉴 없음), /embed/demo: CCAP 모형 옆에 붙인 연동 확인 화면
const path = window.location.pathname
const Root = path.startsWith('/embed/demo') ? EmbedDemo : path.startsWith('/embed') ? Embed : null

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      {Root ? <Root /> : <BrowserRouter><App /></BrowserRouter>}
    </QueryClientProvider>
  </StrictMode>,
)
