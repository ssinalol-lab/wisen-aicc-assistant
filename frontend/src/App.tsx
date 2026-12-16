import type { ReactElement } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api, currentUserId, userKey } from './lib/api'
import type { Me } from './lib/types'
import Console from './pages/Console'
import Dashboard from './pages/Dashboard'
import QaResults from './pages/QaResults'
import Coaching from './pages/Coaching'
import Knowledge from './pages/Knowledge'
import Types from './pages/Types'
import IndexSettings from './pages/IndexSettings'
import Sys from './pages/Sys'
import Users from './pages/admin/Users'
import Roles from './pages/admin/Roles'
import Rubric from './pages/admin/Rubric'
import Audit from './pages/admin/Audit'

type Menu = { n: string; feat?: string; tabs: [string, string][] }

/** 응용 앱(상담사·팀장이 매일 쓰는 화면) */
const APP: Menu[] = [
  { n: '대시보드', tabs: [['/dash', '운영 대시보드']] },
  { n: '상담 지원', feat: 'console', tabs: [['/console', '상담 화면']] },
  { n: '품질 관리', tabs: [['/qa', 'AI QA 결과'], ['/coaching', '내 코칭']] },
]

/** 통합 어드민 웹(운영·관리자 화면) */
const ADMIN: Menu[] = [
  { n: '사용자·권한', feat: 'users', tabs: [['/admin/users', '사용자'], ['/admin/roles', '역할 권한']] },
  { n: '평가기준', feat: 'rubric', tabs: [['/admin/rubric', 'AI QA 평가기준']] },
  { n: '코칭', feat: 'coach', tabs: [['/admin/coaching', '코칭 관리']] },
  { n: '지식 관리', feat: 'km', tabs: [['/admin/kms', '상담지식 (KMS)'], ['/admin/types', '상담유형'], ['/admin/index', '검색·학습 설정']] },
  { n: '시스템', feat: 'sys', tabs: [['/admin/sys', '연동 현황 · 규격'], ['/admin/audit', '감사 로그']] },
]

export default function App() {
  const qc = useQueryClient()
  const loc = useLocation(), nav = useNavigate()
  const { data: me } = useQuery({ queryKey: ['me', currentUserId()], queryFn: () => api<Me>('/me') })
  const { data: sys } = useQuery({ queryKey: ['sys-status'], queryFn: () => api<any>('/system/status') })
  const { data: accounts } = useQuery({ queryKey: ['accounts'], queryFn: () => api<Me[]>('/accounts') })
  const can = (f?: string) => !f || !!me?.features.includes(f)
  const isAdmin = loc.pathname.startsWith('/admin')
  const adminMenus = ADMIN.filter((m) => can(m.feat))
  const menus = (isAdmin ? adminMenus : APP).filter((m) => can(m.feat))
  const group = menus.find((m) => m.tabs.some(([p]) => loc.pathname.startsWith(p)))
  const home = adminMenus[0]?.tabs[0][0]

  const switchUser = (id: string) => { localStorage.setItem(userKey, id); qc.clear(); nav(isAdmin ? '/admin' : '/dash') }
  const ADMIN_FEATS = ADMIN.map((m) => m.feat)
  const admins = (accounts || []).filter((a) => a.features.some((f) => ADMIN_FEATS.includes(f)))
  const noAdmin = (
    <div className="page"><div className="card"><h2>통합 어드민</h2>
      <p>지금 계정({me?.name} · {me?.roleName})에는 관리 권한이 없습니다. 아래 계정으로 바꾸면 통합 어드민이 열립니다.</p>
      <div className="row">{admins.map((a) => <button key={a.id} className={a.role === 'admin' ? 'pri' : ''} onClick={() => switchUser(a.id)}>{a.name} · {a.roleName} · {a.team}</button>)}</div>
    </div></div>)
  const guard = (feat: string, el: ReactElement) => (can(feat) ? el : noAdmin)

  const routes = me ? (
        <Routes>
          <Route path="/" element={<Navigate to="/dash" replace />} />
          <Route path="/dash" element={<Dashboard me={me} />} />
          <Route path="/console" element={<Console me={me} />} />
          <Route path="/qa" element={<QaResults me={me} />} />
          <Route path="/qa/:id" element={<QaResults me={me} />} />
          <Route path="/coaching" element={<Coaching me={me} />} />
          <Route path="/admin" element={home ? <Navigate to={home} replace /> : noAdmin} />
          <Route path="/admin/users" element={guard('users', <Users />)} />
          <Route path="/admin/roles" element={guard('users', <Roles />)} />
          <Route path="/admin/rubric" element={guard('rubric', <Rubric me={me} />)} />
          <Route path="/admin/coaching" element={guard('coach', <Coaching me={me} admin />)} />
          <Route path="/admin/kms" element={guard('km', <Knowledge me={me} />)} />
          <Route path="/admin/types" element={guard('km', <Types me={me} />)} />
          <Route path="/admin/index" element={guard('km', <IndexSettings me={me} />)} />
          <Route path="/admin/sys" element={guard('sys', <Sys />)} />
          <Route path="/admin/audit" element={guard('sys', <Audit />)} />
          {['kms', 'types', 'index', 'sys'].map((p) => <Route key={p} path={'/' + p} element={<Navigate to={'/admin/' + p} replace />} />)}
          <Route path="*" element={<Navigate to="/dash" replace />} />
        </Routes>
  ) : null
  const tab = group?.tabs.find(([p]) => loc.pathname.startsWith(p))
  const llm = sys?.llm?.enabled
  return (
    <>
      <header className="top">
        <div className="logo"><i>W</i><span><b>WiseN</b><small>{isAdmin ? '통합 어드민' : 'AICC 상담 어시스턴트'}</small></span></div>
        {isAdmin && <span className="adm">ADMIN</span>}
        {!isAdmin && menus.length > 0 && <nav className="nav">
          {menus.map((m) => (
            <button key={m.n} aria-pressed={m === group} onClick={() => nav(m.tabs[0][0])}>{m.n}</button>
          ))}
        </nav>}
        <span className="sp" />
        <span className="sys" title={sys?.stt}>STT · {llm ? 'sLLM' : '규칙 엔진'} · RAG {sys?.index?.docs ? '정상' : '준비 중'}</span>
        <button className="area" onClick={() => nav(isAdmin ? '/dash' : home || '/admin')}>{isAdmin ? '상담 앱으로' : '통합 어드민'}</button>
        <div className="who"><span className="av">{me?.name?.[0] || '·'}</span>
          <select className="whoSel" aria-label="시연 계정" value={me?.id || ''} onChange={(e) => switchUser(e.target.value)}>
            {(accounts || []).map((a) => <option key={a.id} value={a.id}>{a.name} · {a.roleName} · {a.team}</option>)}
          </select></div>
      </header>
      {!isAdmin && group && group.tabs.length > 1 && (
        <nav id="sub" role="tablist">
          {group.tabs.map(([p, n]) => <NavLink key={p} to={p}><button role="tab" aria-selected={loc.pathname.startsWith(p)}>{n}</button></NavLink>)}
        </nav>
      )}
      {me && isAdmin && adminMenus.length > 0 ? (
        <div className="ashell">
          <aside className="aside" aria-label="어드민 메뉴">
            {adminMenus.map((m) => <div className="grp" key={m.n}><b>{m.n}</b>
              {m.tabs.map(([p, n]) => <NavLink key={p} to={p} className={({ isActive }) => (isActive ? 'active' : '')}>{n}</NavLink>)}</div>)}
            <div className="ver"><b>WiseN Admin v1.0</b>BMT 환경 · PostgreSQL</div>
          </aside>
          <div className="amain">
            {group && tab && <div className="phead"><div><div className="crumb">{group.n}  ›  {tab[1]}</div><h1>{tab[1]}</h1></div><span className="sp" /><div id="pha" /></div>}
            {routes}
          </div>
        </div>
      ) : routes}
    </>
  )
}
