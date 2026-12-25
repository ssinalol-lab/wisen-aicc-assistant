import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import type { Me } from '../lib/types'
import { LineChart } from '../components/Charts'
import { CoachView } from '../components/Coach'
import { areaRates, avgOf, daysOf, md, nowStr, passRate, short, type QRow, type StatRow } from '../lib/qa'
import { rubOfTeam, useAccounts, useAcks, useRows, useRubrics, useStats } from '../lib/useQa'
import { HIc, Ic, type IcName } from '../components/Ic'

const PAL = ['#0b8270', '#3b6ef5', '#0ba5ec', '#1fb57a', '#f2a33c', '#d0d5dd']
const C = ['a', 'b', 'c', 'd', 'e']

/**
 * 대시보드 (PR #1 시안 구성): KPI 추세 · 일자별 평균 점수 · KSQI 이행률 · VOC 키워드 · 상담유형 비중 · 상담사별 합격률.
 * 상담사는 내 통화, 팀장은 팀, QA·관리자는 센터 전체 또는 팀을 골라 본다 (팀별 비교 포함).
 */
/** 지표 카드 아이콘 */
const KPI_IC: Record<string, IcName> = { '평가 통화': 'phone', '평균 점수': 'star', '합격률': 'shield', '검수·이의 대기': 'clock', '불만 감정 통화': 'sad', '요약·채점 엔진': 'cpu' }

export default function Dashboard({ me }: { me: Me }) {
  const nav = useNavigate()
  const { data: stats = [] } = useStats(), { data: sets } = useRubrics(), { data: accounts = [] } = useAccounts()
  const { data: sys } = useQuery({ queryKey: ['sys-status'], queryFn: () => api<any>('/system/status') })
  const wide = me.features.includes('allqa') || me.role === 'admin', lead = me.role === 'lead'
  const teams = [...new Set(accounts.filter((a) => a.role === 'agent').map((a) => a.team as string))]
  const [team, setTeam] = useState('')
  const scope = wide ? team : lead ? me.team : ''
  const rs = stats.filter((r) => (me.role === 'agent' ? r.agentId === me.id : !scope || r.team === scope))
  const all = wide ? stats : rs
  const days = daysOf(stats), pass = rubOfTeam(sets, scope || me.team)?.th.pass ?? 91
  if (!sets) return <p className="empty" style={{ padding: 24 }}>불러오는 중…</p>
  const title = me.role === 'agent' ? `${me.name} 상담사 대시보드` : scope ? `${scope} 팀 대시보드` : '센터 통합 대시보드'
  const per = days.map((d) => { const x = rs.filter((r) => r.date === d); return { date: d, count: x.length, avg: avgOf(x) ?? 0 } })
  const review = rs.filter((r) => r.status === 'review' || r.status === 'appeal').length
  const kpis: [string, any, string, string, number[] | null, string][] = [
    ['평가 통화', rs.length.toLocaleString(), '건', '', per.map((x) => x.count), '#0b8270'],
    ['평균 점수', avgOf(rs) ?? '-', '점', scope && wide ? `센터 ${avgOf(stats) ?? '-'}` : '', per.filter((x) => x.count).map((x) => x.avg), '#3b6ef5'],
    ['합격률', passRate(rs), '%', `기준 ${pass}점`, null, '#1fb57a'],
    ['검수·이의 대기', review, '건', review ? '확인 필요' : '없음', null, '#f2a33c'],
    ['불만 감정 통화', rs.length ? Math.round(100 * rs.filter((r) => r.neg).length / rs.length) : 0, '%', 'TA 감정 분석', null, '#f04438'],
    ['요약·채점 엔진', sys?.llm?.enabled ? 'sLLM' : '규칙', '', sys?.llm?.enabled ? sys.llm.model : '규칙 엔진', null, '#667085'],
  ]
  const agents = accounts.filter((a) => a.role === 'agent' && (me.role === 'agent' ? false : !scope || a.team === scope)).map((a) => {
    const x = stats.filter((r) => r.agentId === a.id); return { id: a.id, name: a.name as string, team: a.team as string, count: x.length, avg: avgOf(x) ?? 0, passRate: passRate(x) } })
  const tc: Record<string, number> = {}; for (const r of rs) if (r.type) tc[r.type] = (tc[r.type] || 0) + 1
  const types = Object.entries(tc).sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count }))
  return (
    <div className="page dash">
      <div className="phead">
        <div><h1>{title}</h1><div className="sub">{days.length ? `${md(days[0])} – ${md(days[days.length - 1])} · ${days.length}영업일` : '평가 데이터 없음'} · AI QA 자동 채점 기준 · {me.name} ({me.roleName})</div></div>
        <span className="sp" />
        {wide && <div className="seg" role="group" aria-label="보기 범위"><button aria-pressed={!team} onClick={() => setTeam('')}>센터 전체</button>{teams.map((t) => <button key={t} aria-pressed={team === t} onClick={() => setTeam(t)}>{t}</button>)}</div>}
        {me.features.includes('console') && <button className="pri" onClick={() => nav('/console')}><Ic n="headset" />상담 화면</button>}
        <button onClick={() => nav('/qa')}><Ic n="clip" />AI QA 결과</button>
      </div>
      <div className="kpi6">
        {kpis.map(([l, v, u, s, sp, c]) => <div className="kpi" key={l}>
          <div className="t"><HIc n={KPI_IC[l] || 'grid'} /><span>{l}</span>{s && <em>{s}</em>}</div>
          <div className="v"><b>{v}</b>{u && <small>{u}</small>}{sp && sp.length > 1 && <Spark data={sp} color={c} />}</div>
        </div>)}
      </div>
      <div className="drow">
        <DayCard per={per} pass={pass} wide={wide && !team} days={days} stats={stats} teams={teams} />
        <KsqiCard rs={rs} all={all} sets={sets} teams={wide && !team ? teams : []} stats={stats} cmp={!!scope && wide} />
      </div>
      <div className="drow">
        <VocCard rs={rs} days={days} stats={stats} teams={wide && !team ? teams : []} />
        <div className="card">
          <h2 className="c-none"><HIc n="pie" />상담유형 비중 <span className="r">평가 통화 기준</span></h2>
          <Donut types={types} />
        </div>
      </div>
      {agents.length > 1 && <div className="card" style={{ marginTop: 16 }}>
        <h2 className="c-vio"><HIc n="users" />상담사별 합격률 <span className="sub">합격 기준 {pass}점 · 70% 미만 코칭 대상</span></h2>
        <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th style={{ width: 56 }}>순위</th><th>상담사</th><th>팀</th><th>평가</th><th>평균 점수</th><th style={{ width: '38%' }}>합격률</th></tr></thead>
          <tbody>{[...agents].sort((a, b) => b.passRate - a.passRate || b.avg - a.avg).map((a, i) => <tr key={a.id} data-click onClick={() => nav(`/qa?agentId=${a.id}`)}>
            <td><span className={'rk' + (i === 0 ? ' g1' : '')}>{i + 1}</span></td>
            <td><span className="pav">{a.name[0]}</span><b>{a.name}</b></td><td>{a.team}</td><td>{a.count}건</td>
            <td><b className={a.avg < pass ? 'w' : ''}>{a.avg}</b></td>
            <td><div className="pr"><div className={'bar6' + (a.passRate < 70 ? ' lo' : '')}><i style={{ width: `${a.passRate}%` }} /></div><b className={a.passRate < 70 ? 'w' : ''}>{a.passRate}%</b>{a.passRate < 70 && <span className="badge w dot">코칭</span>}</div></td></tr>)}</tbody></table></div>
      </div>}
    </div>
  )
}

const byDay = (days: string[], a: { date: string; total: number }[]) => days.map((d) => avgOf(a.filter((r) => r.date === d)))

/** 일자별 평균 점수: 기본은 면적+건수 막대(DayChart). 센터 보기에서는 [팀별 비교]로 팀마다 선. */
function DayCard({ per, pass, wide, days, stats, teams }: { per: { date: string; count: number; avg: number }[]; pass: number; wide: boolean; days: string[]; stats: StatRow[]; teams: string[] }) {
  const [cmp, setCmp] = useState(false)
  const on = wide && cmp
  return <div className="card">
    <h2><HIc n="trend" />일자별 평균 점수 <span className="sub">{on ? '팀별 비교' : '막대: 평가 건수'}</span><span className="r">
      {wide && <span className="seg" role="group" aria-label="일자별 보기"><button aria-pressed={!cmp} onClick={() => setCmp(false)}>합계</button><button aria-pressed={cmp} onClick={() => setCmp(true)}>팀별 비교</button></span>}
      <span className="badge w dot">합격 기준 {pass}점</span></span></h2>
    {on ? <><LineChart days={days} series={teams.map((t, i) => ({ n: t, c: C[i] || 'b', v: byDay(days, stats.filter((r) => r.team === t)) }))} refLine={pass} />
      <table className="lt" style={{ marginTop: 6, fontSize: 12.5 }}><thead><tr><th>팀</th>{days.map((d) => <th key={d} className="n">{md(d)}</th>)}<th className="n">평균</th><th className="n">합격률</th></tr></thead>
        <tbody>{teams.map((t) => { const x = stats.filter((r) => r.team === t); return <tr key={t}><td><b>{t}</b></td>{byDay(days, x).map((v, i) => <td key={i} className="n">{v ?? '-'}</td>)}<td className="n"><b>{avgOf(x) ?? '-'}</b></td><td className="n">{passRate(x)}%</td></tr> })}</tbody></table></>
      : <DayChart days={per.filter((x) => x.count)} pass={pass} />}
  </div>
}

/** KSQI 이행률: 항목별/차원별, 팀을 고르면 센터 대비, 센터 보기에서는 팀별 비교 표. */
function KsqiCard({ rs, all, sets, teams, stats, cmp }: { rs: StatRow[]; all: StatRow[]; sets: any; teams: string[]; stats: StatRow[]; cmp: boolean }) {
  const [by, setBy] = useState<'i' | 'a'>('i'), [tbl, setTbl] = useState(false)
  const names: Record<string, string> = {}; for (const x of sets?.list || []) for (const i of x.rubric.items) names[i.id] = names[i.id] || short(i.n)
  const itemRates = (a: StatRow[]) => { const m: Record<string, { s: number; w: number }> = {}; for (const r of a) for (const x of r.items) { if (!x.w) continue; m[x.id] = m[x.id] || { s: 0, w: 0 }; m[x.id].s += x.sc || 0; m[x.id].w += x.w } return Object.keys(m).map((k) => ({ k: names[k] || k, v: Math.round(100 * m[k].s / m[k].w) })) }
  const rate = (a: StatRow[]) => (by === 'a' ? areaRates(a) : itemRates(a))
  const cur = rate(rs), cen = rate(all)
  return <div className="card">
    <h2 className="c-ok"><HIc n="checks" />KSQI {by === 'a' ? '차원별' : '항목별'} 이행률 <span className="r">
      <span className="seg" role="group" aria-label="이행률 기준"><button aria-pressed={by === 'i'} onClick={() => setBy('i')}>항목별</button><button aria-pressed={by === 'a'} onClick={() => setBy('a')}>차원별</button></span>
      {teams.length > 1 && <span className="seg" role="group" aria-label="팀별 비교"><button aria-pressed={tbl} onClick={() => setTbl(!tbl)}>팀별 비교</button></span>}
      <span className="mute" style={{ fontSize: 12 }}>목표 85%{cmp ? ' · ▲▼ 센터 대비' : ''}</span></span></h2>
    {tbl && teams.length > 1 ? <div className="tw" style={{ maxHeight: 'none' }}><table className="lt" style={{ fontSize: 12.5 }}><thead><tr><th>{by === 'a' ? '차원' : '항목'}</th>{teams.map((t) => <th key={t} className="n">{t}</th>)}<th className="n">센터</th></tr></thead>
      <tbody>{cen.map((c) => <tr key={c.k}><td>{c.k}</td>{teams.map((t) => { const v = rate(stats.filter((r) => r.team === t)).find((y) => y.k === c.k)?.v; return <td key={t} className={'n ' + (v != null && v < c.v - 3 ? 'b' : '')}>{v ?? '-'}%</td> })}<td className="n"><b>{c.v}%</b></td></tr>)}</tbody></table></div>
      : <div className="ibars">{cur.map((x) => { const c = cen.find((y) => y.k === x.k)?.v, d = cmp && c != null ? x.v - c : null
        return <div className={'ir' + (x.v < 85 ? ' lo' : '')} key={x.k}><span>{x.k}</span><div className="trk"><i style={{ width: `${x.v}%` }} /><s /></div><b>{x.v}%{d ? <small className={d > 0 ? 'g' : 'b'} style={{ marginLeft: 4, fontSize: 11 }}>{d > 0 ? '▲' : '▼'}{Math.abs(d)}</small> : null}</b></div> })}</div>}
  </div>
}

/** VOC 키워드 통계: 고객 발화의 업무 키워드 상위 10개, 언급 통화 수·비율, 그 중 불만 감정 비율, 오늘 vs 이전 하루 평균. */
function VocCard({ rs, days, stats, teams }: { rs: StatRow[]; days: string[]; stats: StatRow[]; teams: string[] }) {
  const [tbl, setTbl] = useState(false)
  const count = (a: StatRow[]) => { const m: Record<string, { n: number; neg: number }> = {}; for (const r of a) for (const k of r.kw || []) { m[k] = m[k] || { n: 0, neg: 0 }; m[k].n++; if (r.neg) m[k].neg++ } return m }
  const m = count(rs), today = days[days.length - 1]
  const tR = rs.filter((r) => r.date === today), pR = rs.filter((r) => r.date !== today), tM = count(tR), pM = count(pR)
  const top = Object.entries(m).sort((a, b) => b[1].n - a[1].n).slice(0, 10)
  const max = top[0]?.[1].n || 1
  return <div className="card">
    <h2 className="c-bad"><HIc n="msg" />VOC 키워드 통계 <span className="sub">고객 발화 업무 키워드 · {rs.length}건</span><span className="r">
      {teams.length > 1 && <span className="seg" role="group" aria-label="팀별 비교"><button aria-pressed={tbl} onClick={() => setTbl(!tbl)}>팀별 비교</button></span>}</span></h2>
    {!top.length ? <p className="empty">아직 분석된 통화가 없습니다.</p> : tbl && teams.length > 1 ? <div className="tw" style={{ maxHeight: 'none' }}><table className="lt" style={{ fontSize: 12.5 }}><thead><tr><th>키워드</th>{teams.map((t) => <th key={t} className="n">{t}</th>)}<th className="n">센터</th></tr></thead>
      <tbody>{top.map(([k, v]) => <tr key={k}><td><b>{k}</b></td>{teams.map((t) => { const x = stats.filter((r) => r.team === t), n = x.filter((r) => r.kw?.includes(k)).length; return <td key={t} className="n">{n}건 <span className="mute">{x.length ? Math.round(100 * n / x.length) : 0}%</span></td> })}<td className="n"><b>{v.n}건</b></td></tr>)}</tbody></table></div>
      : <div className="voc">{top.map(([k, v]) => { const d = tR.length && pR.length ? Math.round(100 * (tM[k]?.n || 0) / tR.length - 100 * (pM[k]?.n || 0) / pR.length) : 0, negP = Math.round(100 * v.neg / v.n)
        return <div className="vr" key={k}><b className="k">{k}</b><div className="trk"><i style={{ width: `${100 * v.n / max}%` }} /><i className="ng" style={{ width: `${100 * v.neg / max}%` }} /></div>
          <span className="n">{v.n}건 · {Math.round(100 * v.n / rs.length)}%</span><span className={'neg' + (negP >= 50 ? ' hi' : '')}>불만 {negP}%</span>
          <span className={'d ' + (d > 0 ? 'up' : d < 0 ? 'dn' : '')}>{d > 0 ? `▲${d}%p` : d < 0 ? `▼${-d}%p` : '–'}</span></div> })}
        <p className="note" style={{ marginTop: 6 }}>막대: 언급 통화 수 (진한 부분은 불만 감정 통화). ▲▼ 오늘 언급 비율과 이전 기간 비율의 차이(%p). 키워드는 업무용어 사전 기준으로 TA 엔진이 뽑습니다.</p></div>}
  </div>
}

/** 헤더의 [오늘의 코칭] (상담사). 오늘 확인 전이면 점이 붙고, 로그인 후 처음 한 번 자동으로 뜬다. */
export function CoachButton({ me }: { me: Me }) {
  const { data: rows = [] } = useRows(), { data: sets } = useRubrics(), { data: acks = {} } = useAcks()
  const d = daysOf(rows.filter((r) => r.agentId === me.id)), day = d[d.length - 1]
  const need = !!day && !acks[`${me.id}_${day}`]
  const key = `wisen-coach-seen-${me.id}-${day}`
  const [open, setOpen] = useState(false)
  useEffect(() => { if (need && !sessionStorage.getItem(key)) { sessionStorage.setItem(key, '1'); setOpen(true) } }, [need, key])
  return <>
    <button className={'coB tIc' + (need ? ' dot' : '')} onClick={() => setOpen(true)} aria-label={'오늘의 코칭' + (need ? ' (새 코칭)' : '')} title="오늘의 코칭"><Ic n="bell" /></button>
    {open && <CoachDialog me={me} rows={rows} sets={sets} onClose={() => setOpen(false)} />}
  </>
}

export function CoachDialog({ me, rows, sets, onClose }: { me: Me; rows: QRow[]; sets: any; onClose: () => void }) {
  const [stamp, setStamp] = useState(nowStr())
  const { data: acks = {}, refetch } = useAcks()
  const d = daysOf(rows.filter((r) => r.agentId === me.id)), day = d[d.length - 1], ak = acks[`${me.id}_${day}`]
  const ack = async () => { await api('/coachings/acks', { method: 'POST', json: { day } }); refetch() }
  return (
    <dialog open style={{ position: 'fixed', inset: 0, right: 'var(--wisen-dock-w, 0px)', margin: 'auto', maxWidth: 'min(900px, calc(100vw - var(--wisen-dock-w, 0px) - 32px))', zIndex: 40, maxHeight: '86vh', overflow: 'auto' }}>
      <h2><HIc n="star" />오늘의 코칭 · {me.name} ({me.team})</h2>
      <CoachView agId={me.id} agName={me.name} rows={rows} rub={rubOfTeam(sets, me.team)} stamp={stamp} />
      <div className="row">{day && (ak ? <span className="g" style={{ fontWeight: 700 }}>✓ {ak.slice(11)} 확인함</span> : <button className="pri" onClick={ack}>확인했습니다</button>)}
        <button onClick={() => setStamp(nowStr() + ':' + Math.random().toString(36).slice(2, 5))}>다시 생성</button><button onClick={onClose}>닫기</button></div>
    </dialog>
  )
}


function Spark({ data, color }: { data: number[]; color: string }) {
  const W = 96, H = 34, mn = Math.min(...data), mx = Math.max(...data)
  const pts = data.map((v, i) => [i * W / (data.length - 1), H - 3 - (v - mn) / ((mx - mn) || 1) * (H - 6)])
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ')
  const id = 'sg' + color.slice(1)
  return <svg className="spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
    <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".2" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
    <path d={`${line} L${W} ${H} L0 ${H} Z`} fill={`url(#${id})`} /><path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
  </svg>
}

/** 일자별 평균 점수: 면적+선 그래프, 건수 막대, 합격 기준선, 마우스를 올리면 툴팁. */
function DayChart({ days, pass }: { days: any[]; pass: number }) {
  const [hov, setHov] = useState<number | null>(null)
  if (!days.length) return <p className="empty">아직 평가된 통화가 없습니다.</p>
  const W = 1000, H = 260, L = 40, R = 12, T = 16, B = 34
  const lo = Math.floor(Math.min(pass, ...days.map((x) => x.avg)) - 4), hi = Math.ceil(Math.max(pass, ...days.map((x) => x.avg)) + 2)
  const maxC = Math.max(1, ...days.map((x) => x.count))
  const bw = (W - L - R) / days.length
  const X = (i: number) => L + bw * (i + .5), Y = (v: number) => T + (H - T - B) * (1 - (v - lo) / (hi - lo))
  const ticks = [0, 1, 2, 3].map((k) => Math.round(lo + (hi - lo) * k / 3))
  const pts = days.map((x, i) => [X(i), Y(x.avg)])
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ')
  const h = hov ?? days.length - 1, hx = pts[h][0], hy = pts[h][1], hd = days[h]
  return (
    <div className="chart" onMouseLeave={() => setHov(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="일자별 평균 점수">
        <defs><linearGradient id="dayA" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0b8270" stopOpacity=".2" /><stop offset="1" stopColor="#0b8270" stopOpacity="0" /></linearGradient></defs>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} style={{ stroke: 'var(--line2)' }} /><text x={L - 10} y={Y(v) + 4} fontSize="11" textAnchor="end" style={{ fill: 'var(--faint)' }}>{v}</text></g>)}
        {days.map((x, i) => { const bh = x.count / maxC * (H - T - B) * .42; return <rect key={'b' + i} x={X(i) - bw * .21} y={H - B - bh} width={bw * .42} height={bh} rx="4" fill="#0b8270" opacity={i === h ? .16 : .08} /> })}
        <line x1={L} x2={W - R} y1={Y(pass)} y2={Y(pass)} stroke="#f2a33c" strokeWidth="1.5" strokeDasharray="6 5" />
        <path d={`${line} L${pts[pts.length - 1][0]} ${H - B} L${pts[0][0]} ${H - B} Z`} fill="url(#dayA)" />
        <path className="draw" pathLength={1} d={line} fill="none" stroke="#0b8270" strokeWidth="2.5" strokeLinejoin="round" />
        {hov != null && <line x1={hx} x2={hx} y1={T} y2={H - B} style={{ stroke: 'var(--line3)' }} />}
        {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === h ? 6 : 4} style={{ fill: 'var(--card)' }} stroke={days[i].avg < pass ? '#f2a33c' : '#0b8270'} strokeWidth={i === h ? 3 : 2} />)}
        {days.map((x, i) => <text key={'d' + i} x={X(i)} y={H - B + 18} fontSize="11" textAnchor="middle" style={{ fill: i === h ? 'var(--ink)' : 'var(--faint)' }} fontWeight={i === h ? 700 : 400}>{x.date.slice(5).replace('-', '/')}</text>)}
        {days.map((_, i) => <rect key={'h' + i} x={L + bw * i} y={0} width={bw} height={H} fill="transparent" onMouseEnter={() => setHov(i)} />)}
      </svg>
      <div className="tip" style={{ left: `${hx / W * 100}%`, top: `${hy / H * 100}%`, transform: `translate(${hx > W * .7 ? 'calc(-100% - 14px)' : '14px'},-50%)` }}>
        <span>{hd.date.slice(5).replace('-', '/')}</span><b>평균 {hd.avg}점</b><span>평가 {hd.count}건{hd.avg < pass ? ' · 기준 미달' : ''}</span>
      </div>
    </div>)
}

function Donut({ types }: { types: { type: string; count: number }[] }) {
  if (!types.length) return <p className="empty">아직 없음</p>
  const top = types.slice(0, 5), rest = types.slice(5).reduce((s, t) => s + t.count, 0)
  const rows = rest ? [...top, { type: '기타', count: rest }] : top
  const total = rows.reduce((s, t) => s + t.count, 0)
  const r = 70, c = 2 * Math.PI * r
  let acc = 0
  return (
    <div className="donut">
      <svg viewBox="0 0 176 176" width="176" height="176" role="img" aria-label="상담유형 비중">
        {rows.map((t, i) => { const len = c * t.count / total, el = <circle key={t.type} cx="88" cy="88" r={r} fill="none" stroke={PAL[i]} strokeWidth="24" strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-acc} transform="rotate(-90 88 88)" />; acc += len; return el })}
        <text x="88" y="86" textAnchor="middle" fontSize="24" fontWeight="800" style={{ fill: 'var(--ink)' }}>{total.toLocaleString()}</text>
        <text x="88" y="106" textAnchor="middle" fontSize="12" style={{ fill: 'var(--mute)' }}>평가 통화</text>
      </svg>
      <ul>{rows.map((t, i) => <li key={t.type}><i style={{ background: PAL[i] }} /><span>{t.type}</span><em>{t.count}건</em><b>{Math.round(100 * t.count / total)}%</b></li>)}</ul>
    </div>)
}
