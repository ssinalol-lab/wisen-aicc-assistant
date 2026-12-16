import { useQuery, useQueryClient } from '@tanstack/react-query'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api, currentUserId, userKey } from './lib/api'
import type { Me } from './lib/types'
import Console from './pages/Console'
import Dashboard from './pages/Dashboard'
import QaResults from './pages/QaResults'
import Knowledge from './pages/Knowledge'
import Types from './pages/Types'
import IndexSettings from './pages/IndexSettings'
import Sys from './pages/Sys'

// 데모의 메뉴 구성 그대로: 대시보드 · 상담 지원 · 품질 관리 · 지식 관리 · 시스템 관리
const MENU = [
  { n: '대시보드', tabs: [['/dash', '운영 대시보드']] },
  { n: '상담 지원', feat: 'console', tabs: [['/console', '상담 화면']] },
  { n: '품질 관리', tabs: [['/qa', 'AI QA 결과']] },
  { n: '지식 관리', feat: 'km', tabs: [['/kms', '상담지식 (KMS)'], ['/types', '상담유형'], ['/index', '검색·학습 설정']] },
  { n: '시스템 관리', feat: 'sys', tabs: [['/sys', '연동 현황 · 규격']] },
] as const

export default function App() {
  const qc = useQueryClient()
  const loc = useLocation(), nav = useNavigate()
  const { data: me } = useQuery({ queryKey: ['me', currentUserId()], queryFn: () => api<Me>('/me') })
  const { data: accounts } = useQuery({ queryKey: ['accounts'], queryFn: () => api<Me[]>('/accounts') })
  const can = (f?: string) => !f || !!me?.features.includes(f)
  const menus = MENU.filter((m) => can('feat' in m ? m.feat : undefined))
  const group = menus.find((m) => m.tabs.some(([p]) => loc.pathname.startsWith(p)))

  const switchUser = (id: string) => { localStorage.setItem(userKey, id); qc.clear(); nav('/dash') }

  return (
    <>
      <header>
        <h1>WiseN AICC 상담 어시스턴트</h1>
        <nav className="nav">
          {menus.map((m) => (
            <button key={m.n} aria-pressed={m === group} onClick={() => nav(m.tabs[0][0])}>{m.n}</button>
          ))}
        </nav>
        <select className="whoSel" aria-label="시연 계정" value={me?.id || ''} onChange={(e) => switchUser(e.target.value)}>
          {(accounts || []).map((a) => <option key={a.id} value={a.id}>{a.name} · {a.roleName} · {a.team}</option>)}
        </select>
      </header>
      {group && group.tabs.length > 1 && (
        <nav id="sub" role="tablist">
          {group.tabs.map(([p, n]) => <NavLink key={p} to={p} role="tab" aria-selected={loc.pathname.startsWith(p)}><button role="tab" aria-selected={loc.pathname.startsWith(p)}>{n}</button></NavLink>)}
        </nav>
      )}
      {me && (
        <Routes>
          <Route path="/" element={<Navigate to="/dash" replace />} />
          <Route path="/dash" element={<Dashboard me={me} />} />
          <Route path="/console" element={<Console me={me} />} />
          <Route path="/qa" element={<QaResults me={me} />} />
          <Route path="/qa/:id" element={<QaResults me={me} />} />
          <Route path="/kms" element={<Knowledge me={me} />} />
          <Route path="/types" element={<Types me={me} />} />
          <Route path="/index" element={<IndexSettings me={me} />} />
          <Route path="/sys" element={<Sys />} />
          <Route path="*" element={<Navigate to="/dash" replace />} />
        </Routes>
      )}
    </>
  )
}
