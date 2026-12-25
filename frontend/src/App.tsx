import { useState, type ReactElement } from 'react'
import { ThemeButton } from './lib/theme'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import ManualPage, { HelpButton } from './components/Help'
import { api, currentUserId, loggedIn, userKey } from './lib/api'
import type { Me } from './lib/types'
import Console from './pages/Console'
import Dashboard from './pages/Dashboard'
import QaResults from './pages/QaResults'
import Notices from './pages/admin/Notices'
import RiskRules from './pages/admin/RiskRules'
import KmsCandidates from './pages/admin/KmsCandidates'
import Monitor from './pages/Monitor'
import { RiskToasts } from './components/RiskToasts'
import Coaching from './pages/Coaching'
import CoachStatus from './pages/CoachStatus'
import { CoachButton } from './pages/Dashboard'
import { AssistButton } from './components/AssistDock'
import Knowledge from './pages/Knowledge'
import Types from './pages/Types'
import Scenarios from './pages/admin/Scenarios'
import IndexSettings from './pages/IndexSettings'
import Keywords from './pages/admin/Keywords'
import MaskRules from './pages/admin/MaskRules'
import EngineLink from './pages/admin/EngineLink'
import Sys from './pages/Sys'
import Guide from './pages/Guide'
import Users from './pages/admin/Users'
import Roles from './pages/admin/Roles'
import Rubric from './pages/admin/Rubric'
import Audit from './pages/admin/Audit'
import Scripts from './pages/admin/Scripts'
import NbaRules from './pages/admin/NbaRules'
import RecStats from './pages/admin/RecStats'
import { Ic, type IcName } from './components/Ic'

type Menu = { n: string; feat?: string; tabs: [string, string, string?][] }

/** 응용 앱(상담사·팀장이 매일 쓰는 화면) */
const APP: Menu[] = [
  { n: '대시보드', tabs: [['/dash', '운영 대시보드']] },
  { n: '상담 지원', feat: 'console', tabs: [['/console', '상담 화면'], ['/monitor', '실시간 모니터링', 'coach']] },
  { n: '품질 관리', tabs: [['/qa', 'AI QA 결과'], ['/coach', '코칭 현황', 'coach'], ['/rubric', '평가기준 (루브릭)', 'rubric']] },
]

const NAV_IC: Record<string, IcName> = { '대시보드': 'grid', '상담 지원': 'headset', '품질 관리': 'clip' }
/** 통합 어드민 웹(운영·관리자 화면) */
const ADMIN: Menu[] = [
  { n: '사용자·권한', feat: 'users', tabs: [['/admin/users', '사용자'], ['/admin/roles', '역할 권한']] },
  { n: '평가기준', feat: 'rubric', tabs: [['/admin/rubric', 'AI QA 평가기준']] },
  { n: '코칭 · 상담 운영', feat: 'coach', tabs: [['/admin/coaching', '코칭 관리'], ['/admin/notices', '공지 · 뉴스'], ['/admin/risk-rules', '위험 감지 단어']] },
  { n: '지식 관리', feat: 'km', tabs: [['/admin/kms', '상담지식 (FAQ · 업무지식)'], ['/admin/kms-candidates', '신규 지식 후보'], ['/admin/types', '상담유형'], ['/admin/index', '검색·학습 설정'], ['/admin/keywords', '키워드 관리'], ['/admin/scenarios', '시연 시나리오']] },
  { n: 'Agent Assist 추천', feat: 'km', tabs: [['/admin/scripts', '상담 스크립트'], ['/admin/nba', '다음 할 일 (NBA) 룰'], ['/admin/recommend', '추천 이력 · 통계']] },
  { n: '시스템', feat: 'sys', tabs: [['/admin/guide', '운영 가이드'], ['/admin/sys', '연동 현황 · 규격'], ['/admin/engines', '엔진 연동 설정'], ['/admin/masking', '개인정보 마스킹'], ['/admin/audit', '감사 로그']] },
]

/** 메뉴 아이콘 */
const TAB_IC: Record<string, IcName> = {
  '/admin/users': 'user', '/admin/roles': 'lock', '/admin/rubric': 'clip', '/admin/coaching': 'star', '/admin/notices': 'msg', '/admin/risk-rules': 'alert', '/admin/kms': 'book', '/admin/kms-candidates': 'plus', '/admin/types': 'tag', '/admin/index': 'search',
  '/admin/keywords': 'layers', '/admin/scenarios': 'screen', '/admin/scripts': 'file', '/admin/nba': 'checks', '/admin/recommend': 'trend', '/admin/guide': 'msg', '/admin/sys': 'link',
  '/admin/engines': 'cpu', '/admin/masking': 'shield', '/admin/audit': 'clock',
}

/** 메뉴 주소와 같거나 그 아래인지 (/admin/kms 와 /admin/kms-candidates 를 구분) */
const under = (path: string, p: string) => path === p || path.startsWith(p + '/')
export default function App() {
  const qc = useQueryClient()
  const loc = useLocation(), nav = useNavigate()
  const [authed, setAuthed] = useState(loggedIn()), [login, setLogin] = useState(!loggedIn())
  const { data: me } = useQuery({ enabled: authed, queryKey: ['me', currentUserId()], queryFn: () => api<Me>('/me') })
  const { data: sys } = useQuery({ queryKey: ['sys-status'], queryFn: () => api<any>('/system/status') })
  const { data: accounts } = useQuery({ queryKey: ['accounts'], queryFn: () => api<Me[]>('/accounts') })
  const can = (f?: string) => !f || !!me?.features.includes(f)
  const isAdmin = loc.pathname.startsWith('/admin')
  const adminMenus = ADMIN.filter((m) => can(m.feat))
  const qaRole = can('allqa'), leadRole = me?.role === 'lead'
  const label = (p: string, n: string) => p === '/qa' && !qaRole ? (leadRole ? '팀 QA 결과' : '내 QA 결과') : p === '/coach' && !qaRole ? (leadRole ? '팀 코칭' : '내 코칭') : n
  const menus = (isAdmin ? adminMenus : APP).filter((m) => can(m.feat)).map((m) => ({ ...m, tabs: m.tabs.filter((t) => can(t[2])).map(([p, n, f]) => [p, label(p, n), f] as [string, string, string?]) }))
  const group = menus.find((m) => m.tabs.some(([p]) => under(loc.pathname, p)))
  const home = adminMenus[0]?.tabs[0][0]

  const switchUser = (id: string) => { localStorage.setItem(userKey, id); qc.clear(); setAuthed(true); setLogin(false); nav(isAdmin ? '/admin' : '/dash') }
  const logout = () => { localStorage.removeItem(userKey); qc.clear(); setAuthed(false); setLogin(true); nav('/dash') }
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
          <Route path="/help" element={<ManualPage />} />
          <Route path="/dash" element={<Dashboard me={me} />} />
          <Route path="/console" element={<Console me={me} />} />
          <Route path="/qa" element={<QaResults me={me} />} />
          <Route path="/qa/:id" element={<QaResults me={me} />} />
          <Route path="/coaching" element={<Navigate to={can('coach') ? '/admin/coaching' : '/dash'} replace />} />
          <Route path="/coach" element={can('coach') ? <CoachStatus me={me} /> : <Navigate to="/qa" replace />} />
          <Route path="/rubric" element={guard('rubric', <Rubric me={me} />)} />
          <Route path="/admin" element={home ? <Navigate to={home} replace /> : noAdmin} />
          <Route path="/admin/users" element={guard('users', <Users />)} />
          <Route path="/admin/roles" element={guard('users', <Roles />)} />
          <Route path="/admin/rubric" element={guard('rubric', <Rubric me={me} />)} />
          <Route path="/admin/coaching" element={guard('coach', <Coaching me={me} admin />)} />
          <Route path="/admin/notices" element={guard('coach', <Notices me={me} />)} />
          <Route path="/admin/risk-rules" element={guard('coach', <RiskRules me={me} />)} />
          <Route path="/monitor" element={can('coach') ? <Monitor me={me} /> : <Navigate to="/console" replace />} />
          <Route path="/admin/kms" element={guard('km', <Knowledge me={me} />)} />
          <Route path="/admin/kms-candidates" element={guard('km', <KmsCandidates />)} />
          <Route path="/admin/types" element={guard('km', <Types me={me} />)} />
          <Route path="/admin/scenarios" element={guard('km', <Scenarios />)} />
          <Route path="/admin/scripts" element={guard('km', <Scripts me={me} />)} />
          <Route path="/admin/nba" element={guard('km', <NbaRules me={me} />)} />
          <Route path="/admin/recommend" element={guard('km', <RecStats />)} />
          <Route path="/admin/keywords" element={guard('km', <Keywords me={me} />)} />
          <Route path="/admin/masking" element={guard('sys', <MaskRules me={me} />)} />
          <Route path="/admin/index" element={guard('km', <IndexSettings me={me} />)} />
          <Route path="/admin/guide" element={guard('sys', <Guide />)} />
          <Route path="/admin/sys" element={guard('sys', <Sys />)} />
          <Route path="/admin/engines" element={guard('sys', <EngineLink />)} />
          <Route path="/admin/audit" element={guard('sys', <Audit />)} />
          {['kms', 'types', 'index', 'sys'].map((p) => <Route key={p} path={'/' + p} element={<Navigate to={'/admin/' + p} replace />} />)}
          <Route path="*" element={<Navigate to="/dash" replace />} />
        </Routes>
  ) : !authed ? <div className="page"><div className="card"><h2>WiseN AICC</h2><p>로그인하면 역할(상담사·팀장·QA 담당자·관리자)에 맞는 대시보드와 메뉴를 보여줍니다.</p><div className="row"><button className="pri" onClick={() => setLogin(true)}>로그인</button></div></div></div> : null
  const tab = group?.tabs.find(([p]) => under(loc.pathname, p))
  const llm = sys?.llm?.enabled
  return (
    <>
      <header className="top">
        <div className="logo"><i>W</i><span><b>WiseN</b><small>{isAdmin ? '통합 어드민' : 'AICC 상담 어시스턴트'}</small></span></div>
        <CoBrand />
        {isAdmin && <span className="adm">ADMIN</span>}
        {authed && !isAdmin && menus.length > 0 && <nav className="nav">
          {menus.map((m) => (
            <button key={m.n} aria-pressed={m === group} onClick={() => nav(m.tabs[0][0])}>{NAV_IC[m.n] && <Ic n={NAV_IC[m.n]} />}{m.n}</button>
          ))}
          <button className="navA" onClick={() => nav(home || '/admin')}><Ic n="sliders" />통합 어드민</button>
        </nav>}
        <span className="sp" />
        {(() => {
          const full = (sys?.sttEngine === 'transcribe' ? 'STT Amazon Transcribe' + (sys?.sttKey === false ? ' (AWS 키 없음)' : '') : 'STT' + (sys?.poc?.stt ? ' POC' : '')) + ' · ' + (sys?.ai?.remote && sys.ai.llm !== 'ok' ? 'AI 엔진 (LLM 응답 없음)' : sys?.poc?.classify || sys?.poc?.summarize ? 'sLLM POC' : sys?.ai?.remote ? 'AI 엔진 · ' + (sys.ai.model || 'sLLM') : llm ? 'sLLM' : '규칙 엔진') + ' · RAG ' + (sys?.index?.docs ? '정상' : '준비 중')
          const bad = (sys?.sttEngine === 'transcribe' && sys?.sttKey === false) || (sys?.ai?.remote && sys.ai.llm !== 'ok') || !sys?.index?.docs
          const poc = sys?.poc && Object.values(sys.poc).some(Boolean)
          // 평소에는 "AI 엔진 정상" 한 마디만, 이상이 있을 때만 전체 상태를 보여 준다 (자세한 내용은 마우스를 올리면)
          return <span className={'sys' + (bad ? ' warn' : '')} title={(poc ? 'POC 연동 서버 사용: ' + [sys!.poc!.stt && 'STT', sys!.poc!.classify && '분류', sys!.poc!.summarize && '요약'].filter(Boolean).join('·') + ' · ' : '') + full}>{sys ? (bad ? full : 'AI 엔진 정상') : ''}</span>
        })()}
        {me?.role === 'agent' && !isAdmin && <CoachButton me={me} />}
        {authed && me && <AssistButton />}
        <HelpButton />
        <ThemeButton />
        {(isAdmin || !(authed && menus.length > 0)) && <button className="area" onClick={() => nav(isAdmin ? '/dash' : home || '/admin')}><Ic n={isAdmin ? 'headset' : 'sliders'} />{isAdmin ? '상담 앱으로' : '통합 어드민'}</button>}
        <button className="who whoB" onClick={() => setLogin(true)} aria-label="계정 전환"><span className="av">{authed ? me?.name?.[0] || '·' : '?'}</span>{authed && me ? <span><b>{me.name}</b> · {me.roleName}<small> · {me.team}</small></span> : <b>로그인</b>}</button>
      </header>
      {login && <LoginDialog accounts={accounts || []} cur={authed ? currentUserId() : ''} onOk={switchUser} onLogout={authed ? logout : undefined} onClose={authed ? () => setLogin(false) : undefined} />}
      {!isAdmin && group && group.tabs.length > 1 && (
        <nav id="sub" role="tablist">
          {group.tabs.map(([p, n]) => <NavLink key={p} to={p}><button role="tab" aria-selected={under(loc.pathname, p)}>{n}</button></NavLink>)}
        </nav>
      )}
      {me && isAdmin && adminMenus.length > 0 ? (
        <div className="ashell">
          <aside className="aside" aria-label="어드민 메뉴">
            {adminMenus.map((m) => <div className="grp" key={m.n}><b>{m.n}</b>
              {m.tabs.map(([p, n]) => <NavLink key={p} to={p} className={({ isActive }) => (isActive ? 'active' : '')}><Ic n={TAB_IC[p] || 'grid'} />{n}</NavLink>)}</div>)}
            <div className="ver"><b>WiseN Admin v1.0</b>BMT 환경 · PostgreSQL</div>
          </aside>
          <div className="amain">
            {group && tab && <div className="phead"><div><div className="crumb">{group.n}  ›  {tab[1]}</div><h1>{tab[1]}</h1></div><span className="sp" /><div id="pha" /></div>}
            {routes}
          </div>
        </div>
      ) : routes}
      {me && can('coach') && <RiskToasts userId={me.id} />}
    </>
  )
}

/** 데모 로그인: 시연 계정을 고르면 역할(상담사·팀장·QA 담당자·관리자)에 맞는 메뉴와 대시보드로 바뀐다. 운영은 발주사 SSO. */
function LoginDialog({ accounts, cur, onOk, onLogout, onClose }: { accounts: Me[]; cur: string; onOk: (id: string) => void; onLogout?: () => void; onClose?: () => void }) {
  const [v, setV] = useState(cur || 'A1021')
  return (
    <div className="lgBack"><dialog open className="lgD" aria-label="WiseN AICC 로그인">
      <h2>WiseN AICC 로그인</h2>
      <p className="mute" style={{ margin: 0, fontSize: 13.5 }}>시연용 계정입니다. 운영에서는 발주사 SSO·계정 권한(상담사·QA 담당자·관리자)과 연동합니다.</p>
      <div className="lg">{accounts.map((a) => <label key={a.id} className={v === a.id ? 'on' : ''}><input type="radio" name="lg" value={a.id} checked={v === a.id} onChange={() => setV(a.id)} /><span><b>{a.name}</b> · {a.roleName}</span><small>{a.team} · {a.id}</small></label>)}</div>
      <div className="row"><button className="pri" style={{ flex: 1 }} onClick={() => onOk(v)}>로그인</button>{onLogout && <button onClick={onLogout}>로그아웃</button>}{onClose && <button onClick={onClose}>닫기</button>}</div>
    </dialog></div>
  )
}

/** 발주사 공동 표기: public/brand/hyundaiezwel.png 가 있으면 로고, 없으면 글자 표기. */
function CoBrand() {
  const [img, setImg] = useState(true)
  return <span className="cobrand" title="현대이지웰 상담센터">{img ? <img src="/brand/hyundaiezwel.png" alt="현대이지웰" onError={() => setImg(false)} /> : <b>현대이지웰</b>}</span>
}
