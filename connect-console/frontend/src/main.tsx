import { createRoot } from 'react-dom/client'
import { HashRouter, MemoryRouter } from 'react-router-dom'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './style.css'
import './wall.css'
import './motion.css'
import App from './App'
import { FRAMED } from './api'
// 다른 페이지 안에서 열리면(웹 미리보기) 주소를 바꿀 수 없어 화면 이동을 기억만 한다
const Router = FRAMED ? MemoryRouter : HashRouter
createRoot(document.getElementById('root')!).render(<Router><App /></Router>)
