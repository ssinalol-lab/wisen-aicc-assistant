import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import type { Me } from '../lib/types'

const PAL = ['#2f5bff', '#7a5af8', '#0ba5ec', '#12b76a', '#f79009', '#d0d5dd']

export default function Dashboard({ me }: { me: Me }) {
  const nav = useNavigate()
  const { data: d } = useQuery({ queryKey: ['dash', me.id], queryFn: () => api('/dashboards/me') })
  const { data: sys } = useQuery({ queryKey: ['sys-status'], queryFn: () => api('/system/status') })
  if (!d) return <p className="empty" style={{ padding: 24 }}>불러오는 중…</p>
  const title = d.scope === 'center' ? '센터 통합 대시보드' : d.scope === 'team' ? `${me.team} 팀 대시보드` : `${me.name} 상담사 대시보드`
  const pass = d.passLine ?? 91
  const days: any[] = d.days || []
  const range = days.length ? `${days[0].date.replaceAll('-', '.')} – ${days[days.length - 1].date.slice(5).replace('-', '.')} · ${days.length}일` : '평가 데이터 없음'
  const kpis: [string, any, string, string, number[] | null, string][] = [
    ['평가 통화', d.count?.toLocaleString(), '건', '', days.map((x) => x.count), '#2f5bff'],
    ['평균 점수', d.avg, '점', '', days.map((x) => x.avg), '#7a5af8'],
    ['합격률', d.passRate, '%', `기준 ${pass}점`, null, '#12b76a'],
    ['검수·이의 대기', d.review, '건', d.review ? '확인 필요' : '없음', null, '#f79009'],
    ['상담지식', sys?.index?.docs ?? '-', '건', 'RAG 색인', null, '#0ba5ec'],
    ['요약·채점 엔진', sys?.llm?.enabled ? 'sLLM' : '규칙', '', sys?.llm?.enabled ? sys.llm.model : '규칙 엔진', null, '#667085'],
  ]
  return (
    <div className="page dash">
      <div className="phead">
        <div><h1>{title}</h1><div className="sub">{range} · AI QA 자동 채점 기준 · {me.name} ({me.roleName})</div></div>
        <span className="sp" />
        {me.features.includes('console') && <button className="pri" onClick={() => nav('/console')}>상담 화면</button>}
        <button onClick={() => nav('/qa')}>AI QA 결과</button>
      </div>
      <div className="kpi6">
        {kpis.map(([l, v, u, s, sp, c]) => <div className="kpi" key={l}>
          <div className="t"><span>{l}</span>{s && <em>{s}</em>}</div>
          <div className="v"><b>{v}</b>{u && <small>{u}</small>}{sp && sp.length > 1 && <Spark data={sp} color={c} />}</div>
        </div>)}
      </div>
      <div className="drow">
        <div className="card">
          <h2>일자별 평균 점수 <span className="sub">막대: 평가 건수</span><span className="r"><span className="badge w dot">합격 기준 {pass}점</span> <span className="badge p dot">평균 점수</span></span></h2>
          <DayChart days={days} pass={pass} />
        </div>
        <div className="card">
          <h2 className="c-ok">KSQI 항목별 이행률 <span className="r">목표 85%</span></h2>
          <div className="ibars">{(d.items || []).map((x: any) => <div className={'ir' + (x.rate < 85 ? ' lo' : '')} key={x.name}>
            <span>{x.name}</span><div className="trk"><i style={{ width: `${x.rate}%` }} /><s /></div><b>{x.rate}%</b></div>)}</div>
        </div>
      </div>
      <div className="drow">
        {d.agents.length > 1 ? <div className="card">
          <h2 className="c-vio">상담사별 합격률 <span className="sub">합격 기준 {pass}점 · 70% 미만 코칭 대상</span></h2>
          <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th style={{ width: 56 }}>순위</th><th>상담사</th><th>팀</th><th>평가</th><th>평균 점수</th><th style={{ width: '38%' }}>합격률</th></tr></thead>
            <tbody>{[...d.agents].sort((a: any, b: any) => b.passRate - a.passRate || b.avg - a.avg).map((a: any, i: number) => <tr key={a.id} data-click onClick={() => nav(`/qa?agentId=${a.id}`)}>
              <td><span className={'rk' + (i === 0 ? ' g1' : '')}>{i + 1}</span></td>
              <td><span className="pav">{a.name[0]}</span><b>{a.name}</b></td><td>{a.team}</td><td>{a.count}건</td>
              <td><b className={a.avg < pass ? 'w' : ''}>{a.avg}</b></td>
              <td><div className="pr"><div className={'bar6' + (a.passRate < 70 ? ' lo' : '')}><i style={{ width: `${a.passRate}%` }} /></div><b className={a.passRate < 70 ? 'w' : ''}>{a.passRate}%</b>{a.passRate < 70 && <span className="badge w dot">코칭</span>}</div></td></tr>)}</tbody></table></div>
        </div> : <div className="card"><h2 className="c-vio">내 최근 결과</h2><p className="empty">상담사별 비교는 팀장·QA 계정에서 보입니다.</p></div>}
        <div className="card">
          <h2 className="c-none">상담유형 비중 <span className="r">평가 통화 기준</span></h2>
          <Donut types={d.types || []} />
        </div>
      </div>
    </div>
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
        <defs><linearGradient id="dayA" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#2f5bff" stopOpacity=".2" /><stop offset="1" stopColor="#2f5bff" stopOpacity="0" /></linearGradient></defs>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="#eef1f6" /><text x={L - 10} y={Y(v) + 4} fontSize="11" textAnchor="end" fill="#98a2b3">{v}</text></g>)}
        {days.map((x, i) => { const bh = x.count / maxC * (H - T - B) * .42; return <rect key={'b' + i} x={X(i) - bw * .21} y={H - B - bh} width={bw * .42} height={bh} rx="4" fill="#2f5bff" opacity={i === h ? .16 : .08} /> })}
        <line x1={L} x2={W - R} y1={Y(pass)} y2={Y(pass)} stroke="#f79009" strokeWidth="1.5" strokeDasharray="6 5" />
        <path d={`${line} L${pts[pts.length - 1][0]} ${H - B} L${pts[0][0]} ${H - B} Z`} fill="url(#dayA)" />
        <path d={line} fill="none" stroke="#2f5bff" strokeWidth="2.5" strokeLinejoin="round" />
        {hov != null && <line x1={hx} x2={hx} y1={T} y2={H - B} stroke="#c7d3ff" />}
        {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === h ? 6 : 4} fill="#fff" stroke={days[i].avg < pass ? '#f79009' : '#2f5bff'} strokeWidth={i === h ? 3 : 2} />)}
        {days.map((x, i) => <text key={'d' + i} x={X(i)} y={H - B + 18} fontSize="11" textAnchor="middle" fill={i === h ? '#0b1324' : '#98a2b3'} fontWeight={i === h ? 700 : 400}>{x.date.slice(5).replace('-', '/')}</text>)}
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
        <text x="88" y="86" textAnchor="middle" fontSize="24" fontWeight="800" fill="#0b1324">{total.toLocaleString()}</text>
        <text x="88" y="106" textAnchor="middle" fontSize="12" fill="#667085">평가 통화</text>
      </svg>
      <ul>{rows.map((t, i) => <li key={t.type}><i style={{ background: PAL[i] }} /><span>{t.type}</span><em>{t.count}건</em><b>{Math.round(100 * t.count / total)}%</b></li>)}</ul>
    </div>)
}
