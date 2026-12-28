import { useCallback, useEffect, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { get, post, subscribeLive, tvLogin } from './api'
import { AppCtx, hms, useNow } from './lib'
import type { Boot, LiveData } from './types'
import { Ic } from './Ic'; import { areas, findItem, type Area } from './menu'; import Palette, { remember } from './Palette'; import { Side, TopNav } from './Nav'
import Board from './pages/Board'; import Builder from './pages/Builder'; import Contacts from './pages/Contacts'; import Dash from './pages/Dash'; import Events, { Rules } from './pages/Events'; import FlowPage from './pages/Flow'; import Live from './pages/Live'; import Legacy from './pages/Legacy'; import Metrics from './pages/Metrics'; import Ops from './pages/Ops'; import Reports from './pages/Reports'; import Settings from './pages/Settings'; import Stats from './pages/Stats'; import Status from './pages/Status'; import WallPlay from './pages/Wall'; import WallEdit from './pages/WallEdit'; import Walls from './pages/Walls'

export default function App() {
  const [boot, setBoot] = useState<Boot | null>(null), [live, setLive] = useState<LiveData | null>(null), [ok, setOk] = useState(true), [err, setErr] = useState(''), [toasts, setT] = useState<{ id: number; msg: string; bad?: boolean }[]>([]), loc = useLocation(), nav = useNavigate()
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('cc.theme') ?? 'light' } catch { return 'light' } }), [menu, setMenu] = useState(false), [pal, setPal] = useState(false)
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem('cc.theme', theme) } catch { /* 저장 못 해도 화면은 바뀐다 */ } }, [theme])
  const load = useCallback((): Promise<void> => tvLogin().then(() => get<Boot>('/boot')).then(b => { if (b.ready) { setErr(''); setBoot(b) } else setTimeout(load, 1500) }, e => { setErr(e.message); setTimeout(load, 4000) }), []); useEffect(() => { load() }, [load])
  const can = (p: string) => !!boot?.me.perms.includes(p), hasLive = can('live')
  useEffect(() => { if (!hasLive) return setLive(null); return subscribeLive(setLive, setOk) }, [boot?.me.id, hasLive])
  useEffect(() => { setMenu(false); document.querySelector('main')?.scrollTo(0, 0); if (loc.pathname !== '/') remember(loc.pathname) }, [loc.pathname])
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open],.wedit,.wplay')) setPal(true) } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])
  const toast = useCallback((msg: string, bad?: boolean) => { const id = Date.now() + Math.random(); setT(t => [...t.slice(-2), { id, msg, bad }]); setTimeout(() => setT(t => t.filter(x => x.id !== id)), bad ? 7000 : 4000) }, [])
  if (!boot) return <div className="boot"><b>WiseN 통합관리콘솔</b><p>{err ? `서버에 연결하지 못했습니다. 다시 시도하고 있습니다. (${err})` : '통계를 준비하고 있습니다. 처음 켤 때는 20초쯤 걸립니다.'}</p></div>
  const menuL = areas(boot), here = findItem(menuL, loc.pathname), home = can('tv') ? '/walls' : can('live') ? '/dash' : '/stats/call-day', first = (a: Area) => a.key === 'stats' && here?.area.key === 'stats' ? loc.pathname : a.items[0].to
  const login = async (id: string) => { try { await post('/login', { id }); nav('/'); setBoot(null); load() } catch (e) { toast((e as Error).message, true) } }
  const crit = live?.alarms.filter(a => a.level === 'CRIT').length ?? 0
  const ctx = { boot, live, liveOk: ok, toast, can, reload: load }, toastBox = <div className="toasts" role="status">{toasts.map(t => <p key={t.id} className={t.bad ? 'bad' : ''}>{t.msg}</p>)}</div>
  if (loc.pathname.startsWith('/wall/') && can('live')) return <AppCtx.Provider value={ctx}><Routes><Route path="/wall/:id" element={<WallPlay />} /><Route path="/wall/:id/edit" element={can('wall') ? <WallEdit /> : <Navigate to="/walls" replace />} /></Routes>{toastBox}</AppCtx.Provider>
  return <AppCtx.Provider value={ctx}><div className={'app' + (here && here.area.items.length < 2 ? ' solo' : '')}>
    <header className="top"><button type="button" className="menuB" aria-label="메뉴" onClick={() => setMenu(!menu)}><Ic n="menu" s={20} /></button><NavLink to={home} className="logo"><i>W</i><span><b>WiseN</b><small>통합관리콘솔</small></span></NavLink>
      <TopNav list={menuL} cur={here?.area.key} to={first} /><span className="sp" /><Clock live={live} ok={ok} boot={boot} />
      <button type="button" className="findB" onClick={() => setPal(true)}><Ic n="search" /><span>메뉴 찾기</span><kbd>Ctrl K</kbd></button>
      {can('event') && <NavLink to="/events" className={'tIc' + (crit ? ' crit' : '')} aria-label={`알림 ${live?.alarms.length ?? 0}건`} title={`켜진 알림 ${live?.alarms.length ?? 0}건`}><Ic n="bell" />{!!live?.alarms.length && <b key={live.alarms.length}>{live.alarms.length}</b>}</NavLink>}<button type="button" className="tIc" aria-label={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'} title={theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Ic n={theme === 'dark' ? 'sun' : 'moon'} /></button>
      <label className="who"><i>{boot.me.name[0]}</i><select aria-label="계정" value={boot.me.id} onChange={e => login(e.target.value)}>{boot.accounts.map(a => <option key={a.id} value={a.id}>{a.name} · {a.title}</option>)}</select></label></header>
    <nav className={'side' + (menu ? ' open' : '')} aria-label={(here?.area.name ?? '') + ' 메뉴'}><div className="mAreas">{menuL.map(a => <NavLink key={a.key} to={first(a)} className={here?.area.key === a.key ? 'on' : ''}><Ic n={a.icon} />{a.name}</NavLink>)}</div>{here && <Side area={here.area} cur={here.item.to} />}</nav>
    <main key={boot.me.id + (here?.item.to ?? '')}>{here && !here.item.own && <div className="pageH"><h1>{here.item.name}</h1><p>{here.item.desc}</p></div>}<Routes>
      {can('live') && <><Route path="/dash" element={<Dash />} /><Route path="/live" element={<Live />} /><Route path="/flow" element={<FlowPage />} /><Route path="/walls" element={<Walls />} /></>}<Route path="/ops/:kind" element={<Ops />} /><Route path="/set" element={<Settings />} />{can('rule') && can('event') && <Route path="/rules" element={<Rules />} />}{!boot.me.centerId && <Route path="/legacy" element={<Legacy />} />}{can('event') && <Route path="/events" element={<Events />} />}{can('contact') && <Route path="/contacts" element={<Contacts key={JSON.stringify(loc.state)} />} />}
      <Route path="/stats/:id" element={<Stats />} />{can('report') && <><Route path="/report" element={<Builder key={loc.key} />} /><Route path="/report/:id" element={<Builder />} /></>}<Route path="/reports" element={<Reports />} /><Route path="/board" element={<Board />} /><Route path="/metrics" element={<Metrics />} />{can('setting') && <Route path="/status" element={<Status />} />}<Route path="*" element={<Navigate to={home} replace />} /></Routes></main>
    {toastBox}{pal && <Palette areas={menuL} onClose={() => setPal(false)} />}</div></AppCtx.Provider>
}
function Clock({ live, ok, boot }: { live: LiveData | null; ok: boolean; boot: Boot }) {
  const now = useNow(live?.at), d = new Date(now), s = live?.clock ?? boot.status, p = (n: number) => String(n).padStart(2, '0')
  return <div className="clk"><i className={ok && !s.error ? 'pulse' : 'pulse off'} />{live && <time><span>{live.at.slice(0, 10)}</span> {`${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`}</time>}{s.simulated && <em title={s.demoClock ? '업무시간이 아니라서 근무일 오후를 재현합니다. 숫자는 모두 가상입니다.' : '숫자는 모두 가상입니다.'}>모의 데이터{s.demoClock && ' · 시연 시각'}</em>}{!ok && <em className="bad">연결 끊김, 다시 잇는 중{live && ` (${hms(live.at)} 값)`}</em>}{s.error && <em className="bad">Connect 수집 오류</em>}</div>
}
