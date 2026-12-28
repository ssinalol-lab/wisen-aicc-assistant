import { useCallback, useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { get, post, subscribeLive, tvLogin } from './api'
import { AppCtx, hms, useNow } from './lib'
import type { Boot, LiveData } from './types'
import Board from './pages/Board'; import Builder from './pages/Builder'; import Contacts from './pages/Contacts'; import Dash from './pages/Dash'; import Events from './pages/Events'; import FlowPage from './pages/Flow'; import Live from './pages/Live'; import Legacy from './pages/Legacy'; import Metrics from './pages/Metrics'; import Ops from './pages/Ops'; import Reports from './pages/Reports'; import Stats from './pages/Stats'; import Status from './pages/Status'; import WallPlay from './pages/Wall'; import WallEdit from './pages/WallEdit'; import Walls from './pages/Walls'

export default function App() {
  const [boot, setBoot] = useState<Boot | null>(null), [live, setLive] = useState<LiveData | null>(null), [ok, setOk] = useState(true), [err, setErr] = useState(''), [toasts, setT] = useState<{ id: number; msg: string; bad?: boolean }[]>([]), loc = useLocation(), nav = useNavigate()
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('cc.theme') ?? 'light' } catch { return 'light' } }), [menu, setMenu] = useState(false)
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem('cc.theme', theme) } catch { /* 저장 못 해도 화면은 바뀐다 */ } }, [theme])
  const load = useCallback((): Promise<void> => tvLogin().then(() => get<Boot>('/boot')).then(b => { if (b.ready) { setErr(''); setBoot(b) } else setTimeout(load, 1500) }, e => { setErr(e.message); setTimeout(load, 4000) }), []); useEffect(() => { load() }, [load])
  const can = (p: string) => !!boot?.me.perms.includes(p), hasLive = can('live')
  useEffect(() => { if (!hasLive) return setLive(null); return subscribeLive(setLive, setOk) }, [boot?.me.id, hasLive])
  useEffect(() => setMenu(false), [loc.pathname])
  const toast = useCallback((msg: string, bad?: boolean) => { const id = Date.now() + Math.random(); setT(t => [...t.slice(-2), { id, msg, bad }]); setTimeout(() => setT(t => t.filter(x => x.id !== id)), bad ? 7000 : 4000) }, [])
  if (!boot) return <div className="boot"><b>WiseN 통합관리콘솔</b><p>{err ? `서버에 연결하지 못했습니다. 다시 시도하고 있습니다. (${err})` : '통계를 준비하고 있습니다. 처음 켤 때는 20초쯤 걸립니다.'}</p></div>
  const home = can('tv') ? '/walls' : can('live') ? '/dash' : '/stats/call-day', kinds = [...new Set(boot.ops.filter(k => !k.custom && k.key !== 'wallkey' && can(k.perm)).map(k => k.group))], opsG = boot.ops.find(k => loc.pathname === '/ops/' + k.key)?.group, std = boot.catalog.standard, groups = [...new Set(std.map(s => s.group))], inStats = loc.pathname.startsWith('/stats')
  const login = async (id: string) => { try { await post('/login', { id }); nav('/'); setBoot(null); load() } catch (e) { toast((e as Error).message, true) } }
  const crit = live?.alarms.filter(a => a.level === 'CRIT').length ?? 0
  const ctx = { boot, live, liveOk: ok, toast, can, reload: load }, toastBox = <div className="toasts" role="status">{toasts.map(t => <p key={t.id} className={t.bad ? 'bad' : ''}>{t.msg}</p>)}</div>
  if (loc.pathname.startsWith('/wall/') && can('live')) return <AppCtx.Provider value={ctx}><Routes><Route path="/wall/:id" element={<WallPlay />} /><Route path="/wall/:id/edit" element={can('wall') ? <WallEdit /> : <Navigate to="/walls" replace />} /></Routes>{toastBox}</AppCtx.Provider>
  return <AppCtx.Provider value={ctx}><div className="app">
    <header className="top"><button type="button" className="menuB" aria-label="메뉴" onClick={() => setMenu(!menu)}>☰</button><NavLink to={home} className="logo">WiseN<span>통합관리콘솔</span></NavLink><Clock live={live} ok={ok} boot={boot} />
      {can('event') && <NavLink to="/events" className={'bell' + (crit ? ' on' : '')}>알림 <b>{live?.alarms.length ?? 0}</b></NavLink>}<button type="button" className="tb" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? '밝게' : '어둡게'}</button>
      <select aria-label="계정" value={boot.me.id} onChange={e => login(e.target.value)}>{boot.accounts.map(a => <option key={a.id} value={a.id}>{a.name} · {a.title}</option>)}</select></header>
    <nav className={'side' + (menu ? ' open' : '')} aria-label="주 메뉴">
      {can('live') && <div><h3>운영 현황</h3><NavLink to="/dash">통합 대시보드</NavLink><NavLink to="/live">실시간 모니터링</NavLink><NavLink to="/flow">업무 단계별 상태</NavLink><NavLink to="/walls">전광판</NavLink>{can('event') && <NavLink to="/events">이벤트·알림</NavLink>}</div>}
      <div><h3>통화이력·통계</h3>{can('contact') && <NavLink to="/contacts">통화이력</NavLink>}<NavLink to="/stats/call-day" className={inStats ? 'active' : ''}>콜 통계</NavLink>{inStats && <div className="subn">{groups.map(g => <div key={g}><small>{g}</small>{std.filter(s => s.group === g).map(s => <NavLink key={s.id} to={'/stats/' + s.id}>{s.name}</NavLink>)}</div>)}</div>}{!boot.me.centerId && <NavLink to="/legacy">기존 CTI 통계</NavLink>}</div>
      <div><h3>리포트</h3>{can('report') && <NavLink to="/report" end>리포트 만들기</NavLink>}<NavLink to="/reports">저장한 보고서</NavLink><NavLink to="/board">내 대시보드</NavLink></div>
      <div><h3>관리</h3>{kinds.map(g => <NavLink key={g} to={'/ops/' + boot.ops.find(k => k.group === g)!.key} className={opsG === g ? 'active' : ''}>{g}</NavLink>)}<NavLink to="/metrics">지표 정의서</NavLink>{can('setting') && <NavLink to="/status">연동 상태</NavLink>}</div></nav>
    <main key={boot.me.id}><Routes>
      {can('live') && <><Route path="/dash" element={<Dash />} /><Route path="/live" element={<Live />} /><Route path="/flow" element={<FlowPage />} /><Route path="/walls" element={<Walls />} /></>}{(kinds.length > 0 || can('wall')) && <Route path="/ops/:kind" element={<Ops />} />}{!boot.me.centerId && <Route path="/legacy" element={<Legacy />} />}{can('event') && <Route path="/events" element={<Events />} />}{can('contact') && <Route path="/contacts" element={<Contacts key={JSON.stringify(loc.state)} />} />}
      <Route path="/stats/:id" element={<Stats />} />{can('report') && <><Route path="/report" element={<Builder key={loc.key} />} /><Route path="/report/:id" element={<Builder />} /></>}<Route path="/reports" element={<Reports />} /><Route path="/board" element={<Board />} /><Route path="/metrics" element={<Metrics />} />{can('setting') && <Route path="/status" element={<Status />} />}<Route path="*" element={<Navigate to={home} replace />} /></Routes></main>
    {toastBox}</div></AppCtx.Provider>
}
function Clock({ live, ok, boot }: { live: LiveData | null; ok: boolean; boot: Boot }) {
  const now = useNow(live?.at), d = new Date(now), s = live?.clock ?? boot.status, p = (n: number) => String(n).padStart(2, '0')
  return <div className="clk">{live && <time>{live.at.slice(0, 10)} {`${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`}</time>}{s.simulated && <em title={s.demoClock ? '업무시간이 아니라서 근무일 오후를 재현합니다. 숫자는 모두 가상입니다.' : '숫자는 모두 가상입니다.'}>모의 데이터{s.demoClock && ' · 시연 시각'}</em>}{!ok && <em className="bad">연결 끊김, 다시 잇는 중{live && ` (${hms(live.at)} 값)`}</em>}{s.error && <em className="bad">Connect 수집 오류</em>}</div>
}
