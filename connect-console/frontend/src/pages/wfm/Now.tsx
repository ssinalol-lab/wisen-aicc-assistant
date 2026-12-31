import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Legend, XYChart } from '../../charts'
import { Ic } from '../../Ic'
import Num from '../../Num'
import { clock, num, secs, useApp, useNow, useQuery } from '../../lib'
import { demand, volume } from '../../wfm/engine'
import type { Adherence, Forecast, Metric, Setup, Shift, TimeOff } from '../../wfm/types'
import { bucket, fits, floor15, hhmm, KIND, kindOf, offAt, slotAt, Tile, useSetup, useWfm, Wait } from './common'

const one = (v: number) => num(Math.round(v * 10) / 10, 1)
export default function Now() {
  const { live, boot } = useApp(), d = live?.at.slice(0, 10) ?? boot.today, q = `?from=${d}&to=${d}`, setup = useSetup(), tick = live?.at.slice(0, 16), m = useWfm<Metric[]>('metrics' + q), f = useWfm<Forecast[]>('forecast' + q), sh = useWfm<Shift[]>('shifts' + q), to = useWfm<{ rows: TimeOff[] }>('timeoffs' + q), ad = useWfm<Adherence[]>('adherence', tick)
  if (!live) return <p className="empty">실시간 값을 기다리는 중입니다.</p>
  return <Wait of={[setup, m, f, sh, to]}>{() => <Body setup={setup.data!} m={m.data!} f={f.data!} sh={sh.data!} off={to.data!.rows} ad={ad.data ?? []} day={d} tick={tick} />}</Wait>
}
function Body({ setup, m, f, sh, off, ad, day, tick }: { setup: Setup; m: Metric[]; f: Forecast[]; sh: Shift[]; off: TimeOff[]; ad: Adherence[]; day: string; tick: unknown }) {
  const { live, boot } = useApp(), now = useNow(live!.at), at = floor15(live!.at), act = useQuery({ from: day, to: day, dims: ['min15'], metrics: ['offered'], filters: { method: ['INBOUND'] } }, tick), L = boot.catalog.labels.state
  const by = useMemo(() => new Map(sh.map(s => [s.agentId, s])), [sh]), acts = useMemo(() => new Map(setup.activities.map(a => [a.id, a])), [setup]), times = [...new Set(m.map(x => bucket(x.at, 30)))].sort()
  const sum = (t: string, k: 'requiredWithShrinkage' | 'scheduled') => { const l = m.filter(x => bucket(x.at, 30) === t), n = new Set(l.map(x => x.at)).size || 1; return Math.round(l.reduce((a, x) => a + x[k], 0) / n * 10) / 10 }
  const cur = m.filter(x => x.at === at), need = cur.reduce((a, x) => a + x.requiredWithShrinkage, 0), have = cur.reduce((a, x) => a + x.scheduled, 0), short = cur.filter(x => x.scheduled < x.requiredWithShrinkage), later = m.filter(x => x.at > at && x.scheduled < x.requiredWithShrinkage), hours = [...new Set(later.map(x => bucket(x.at, 60)))]
  const got = new Map(act.data?.rows.map(r => [`${day}T${String(Math.floor(+r.keys[0]! / 60)).padStart(2, '0')}:${String(+r.keys[0]! % 60).padStart(2, '0')}`, r.values[0] ?? 0]) ?? []), done = f.filter(x => x.at < at), want = done.reduce((a, x) => a + volume(x), 0), real = [...got].filter(([t]) => t < at).reduce((a, x) => a + x[1], 0), gap = want ? (real / want - 1) * 100 : 0
  const state = new Map(live!.agents.map(a => [a.id, a.now])), rows = setup.staff.map(s => { const a = boot.agents.find(x => x.id === s.agentId), shift = by.get(s.agentId), slot = slotAt(shift, live!.at.slice(0, 16)), rest = offAt(off, s.agentId, live!.at.slice(0, 16)), st = state.get(s.agentId); return { s, a, shift, slot, rest, st, kind: slot ? kindOf(slot.activityId ? acts.get(slot.activityId) : undefined) : null } }).filter(r => r.a)
  const due = rows.filter(r => r.slot && !r.rest), on = due.filter(r => r.st && r.st.state !== 'OFFLINE'), wrong = due.filter(r => r.kind && r.st && !fits(r.kind, r.st.state)).map(r => ({ ...r, sec: r.st!.since ? Math.max(0, Math.min((now - new Date(r.st!.since).getTime()) / 1000, secs(r.slot!.start + ':00', live!.at))) : 0 })).sort((a, b) => b.sec - a.sec), bad = wrong.filter(r => r.sec >= 180 || r.st!.state === 'OFFLINE')
  const pct = (l: string[]) => { const x = ad.filter(a => l.includes(a.agentId)), t = x.reduce((a, y) => a + y.scheduledSec, 0); return t ? x.reduce((a, y) => a + y.adherentSec, 0) / t * 100 : null }, all = pct(ad.map(a => a.agentId)), holiday = new Set(off.filter(o => o.status === 'APPROVED').map(o => o.agentId)).size, dg = demand(setup.demandGroups, f)
  if (!m.length) return <section className="card"><p className="empty">오늘은 짜 둔 근무표가 없습니다.</p></section>
  return <>
    <div className="tiles">
      <Tile name="지금 필요 인원" value={<><Num t={one(need)} />명</>} sub={`${hhmm(at)}부터 15분 동안`} />
      <Tile name="지금 배치 인원" value={<><Num t={one(have)} />명</>} sub={have >= need ? `${one(have - need)}명 여유${short.length ? `, 묶음 ${short.length}개는 모자람` : ''}` : `${one(need - have)}명 모자람`} tone={have < need ? 'crit' : short.length ? 'warn' : ''} />
      <Tile name="근무 예정 · 로그인" value={`${due.length} · ${on.length}명`} sub={due.length > on.length ? `${due.length - on.length}명 아직 로그인 안 함` : '모두 로그인'} tone={due.length > on.length ? 'warn' : ''} />
      <Tile name="오늘 근무 준수율" value={all == null ? '–' : <Num t={num(all, 1) + '%'} />} sub="근무표대로 움직인 시간" tone={all != null && all < 85 ? 'warn' : ''} />
      <Tile name="예측 대비 콜" value={<Num t={(gap >= 0 ? '+' : '−') + num(Math.abs(gap), 1) + '%'} />} sub={`예측 ${num(want)} · 실제 ${num(real)}`} tone={Math.abs(gap) >= 15 ? 'warn' : ''} />
      <Tile name="남은 시간 부족" value={hours.length ? `${hours.length}개 시간대` : '없음'} sub={hours.length ? hours.slice(0, 3).map(h => +h.slice(11, 13) + '시').join(', ') + (hours.length > 3 ? ' 등' : '') : `오늘 휴가 ${holiday}명`} tone={hours.length ? 'warn' : ''} />
    </div>
    <div className="grid g21">
      <section className="card"><h2><Ic n="gauge" s={17} />오늘 인원과 콜<span className="r"><Link to="/wfm/staffing">상담 묶음별로 보기</Link></span></h2><div className="panels p2">
        <div><h4>필요 인원과 배치 인원</h4><Legend items={[{ name: '배치', color: 'var(--c1)' }, { name: '필요', color: 'var(--c2)' }]} /><XYChart kind="line" height={215} unit="건" labels={times.map(hhmm)} series={[{ name: '배치', values: times.map(t => sum(t, 'scheduled')) }, { name: '필요', values: times.map(t => sum(t, 'requiredWithShrinkage')) }]} format={v => v == null ? '–' : one(v) + '명'} label="필요 인원과 배치 인원" /></div>
        <div><h4>예측 콜과 실제 콜 <small>30분마다</small></h4><Legend items={[{ name: '실제', color: 'var(--c1)' }, { name: '예측', color: 'var(--c0)' }]} /><XYChart kind="line" height={215} unit="건" labels={times.map(hhmm)} series={[{ name: '실제', values: times.map(t => bucket(at, 30) <= t ? null : [...got].filter(([x]) => bucket(x, 30) === t).reduce((a, x) => a + x[1], 0)) }, { name: '예측', values: times.map(t => Math.round(f.filter(x => bucket(x.at, 30) === t).reduce((a, x) => a + volume(x), 0))), color: 'var(--c0)' }]} format={v => v == null ? '–' : num(v) + '건'} label="예측 콜과 실제 콜" /></div></div></section>
      <section className="card"><h2><Ic n="alert" s={17} />근무표와 다른 상담사<span className="badge">{bad.length}</span><span className="r">3분 넘게 다르거나 로그인 안 함</span></h2>
        {bad.length ? <ul className="alist scr">{bad.map(r => <li key={r.s.agentId}><i className="lv" style={{ background: KIND[r.kind!][1] }} /><div><b>{r.a!.name}</b><span>근무표 {KIND[r.kind!][0]} · 지금 {L[r.st!.state]}</span></div><time>{r.st!.state === 'OFFLINE' ? '–' : clock(r.sec)}</time></li>)}</ul> : <p className="empty">모두 근무표대로 일하고 있습니다.</p>}</section>
    </div>
    <div className="grid g2e">
      <section className="card"><h2><Ic n="headset" s={17} />상담 묶음별 지금<span className="r">{hhmm(at)} 구간</span></h2><div className="tw"><table className="lt"><thead><tr><th>상담 묶음</th><th className="r">예측 콜</th><th className="r">필요</th><th className="r">배치</th><th className="r">차이</th><th className="r">예상 서비스레벨</th></tr></thead><tbody>{cur.map(x => { const g = setup.demandGroups.find(y => y.id === x.demandGroupId)!, d = x.scheduled - x.requiredWithShrinkage, goal = g.goalServiceLevelPercentage ?? 80; return <tr key={g.id}><td>{g.name}<br /><small>{g.queueIds.map(q => boot.queues.find(y => y.id === q)?.name).filter(Boolean).join(', ')}</small></td><td className="r">{one(dg.get(g.id + '|' + at)?.calls ?? 0)}</td><td className="r">{one(x.requiredWithShrinkage)}</td><td className="r">{one(x.scheduled)}</td><td className={'r' + (d < 0 ? ' bad' : '')}>{d > 0 ? '+' : ''}{one(d)}</td><td className={'r' + ((x.serviceLevel ?? 100) < goal ? ' bad' : '')}>{x.serviceLevel == null ? '–' : num(x.serviceLevel, 1) + '%'}<small> / {goal}%</small></td></tr> })}</tbody></table></div></section>
      <section className="card"><h2><Ic n="users" s={17} />근무 그룹별 지금</h2><div className="tw"><table className="lt"><thead><tr><th>근무 그룹</th><th className="r">예정</th><th className="r">로그인</th><th className="r">전화 근무</th><th className="r">휴식·점심</th><th className="r">교육·사무</th><th className="r">휴가</th><th className="r">준수율</th></tr></thead><tbody>{setup.staffingGroups.map(g => { const l = rows.filter(r => r.s.staffingGroupId === g.id), w = l.filter(r => r.slot && !r.rest), n = (...k: string[]) => w.filter(r => k.includes(r.kind!)).length, p = pct(l.map(r => r.s.agentId)); return <tr key={g.id}><td>{g.name}</td><td className="r">{w.length}</td><td className="r">{w.filter(r => r.st && r.st.state !== 'OFFLINE').length}</td><td className="r">{n('WORK')}</td><td className="r">{n('BREAK', 'MEAL')}</td><td className="r">{n('TRAINING', 'ADMIN')}</td><td className="r">{l.filter(r => r.rest).length}</td><td className="r">{p == null ? '–' : num(p, 1) + '%'}</td></tr> })}</tbody></table></div></section>
    </div></>
}
