import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import type { Me } from '../lib/types'

export default function Dashboard({ me }: { me: Me }) {
  const nav = useNavigate()
  const { data: d } = useQuery({ queryKey: ['dash', me.id], queryFn: () => api('/dashboards/me') })
  const { data: sys } = useQuery({ queryKey: ['sys-status'], queryFn: () => api('/system/status') })
  if (!d) return <p className="empty" style={{ padding: 20 }}>불러오는 중…</p>
  const title = d.scope === 'center' ? '센터 통합 대시보드' : d.scope === 'team' ? `${me.team} 팀 대시보드` : `${me.name} 상담사 대시보드`
  const maxDay = Math.max(100, ...d.days.map((x: any) => x.avg))
  return (
    <div className="page">
      <div className="card">
        <h2>{title} <span className="r">{me.name} · {me.roleName}</span></h2>
        <div className="kpis">
          <div><b>{d.count}</b><span>평가 통화</span></div>
          <div><b>{d.avg}</b><span>평균 점수</span></div>
          <div><b>{d.passRate}%</b><span>합격률</span></div>
          <div><b className={d.review ? 'w' : ''}>{d.review}</b><span>검수·이의 대기</span></div>
          <div><b>{sys?.index?.docs ?? '-'}</b><span>상담지식</span></div>
          <div><b>{sys?.llm?.enabled ? 'sLLM' : '규칙'}</b><span>요약·채점 엔진</span></div>
        </div>
        <div className="row">{me.features.includes('console') && <button className="pri" onClick={() => nav('/console')}>상담 화면</button>}<button onClick={() => nav('/qa')}>AI QA 결과</button></div>
      </div>
      <div className="dgrid">
        <div className="card"><h2>일자별 평균 점수 <span className="r">합격 기준 {d.passLine ?? 91}점</span></h2>
          <DayChart days={d.days} pass={d.passLine ?? 91} max={maxDay} /></div>
        <div className="card"><h2>KSQI 항목별 이행률</h2>
          <div className="bars">{d.items.map((x: any) => <div className="r" key={x.name}><span>{x.name}</span><i style={{ width: `${x.rate}%`, background: x.rate < 85 ? 'var(--warn)' : undefined }} /><b>{x.rate}%</b></div>)}</div></div>
      </div>
      {d.agents.length > 1 && <div className="card"><h2>상담사별 결과</h2>
        <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>상담사</th><th>팀</th><th>건수</th><th>평균</th><th>합격률</th></tr></thead>
          <tbody>{d.agents.map((a: any) => <tr key={a.id} data-click onClick={() => nav(`/qa?agentId=${a.id}`)}><td><b>{a.name}</b></td><td>{a.team}</td><td>{a.count}</td><td className="wt">{a.avg}</td>
            <td style={{ width: '40%' }}><div className="bars"><div className="r" style={{ gridTemplateColumns: 'minmax(0,1fr) 48px', margin: 0 }}><i style={{ width: `${a.passRate}%`, background: a.passRate < 70 ? 'var(--warn)' : undefined }} /><b className={a.passRate < 70 ? 'w' : ''}>{a.passRate}%</b></div></div></td></tr>)}</tbody></table></div></div>}
      <div className="card"><h2>상담유형 상위</h2>{d.types.map((t: any) => <span key={t.type} className="chip">{t.type} {t.count}</span>)}</div>
    </div>
  )
}

/** 일자별 평균 점수 막대 + 합격 기준선 (SVG, 외부 차트 라이브러리 없이). */
function DayChart({ days, pass, max }: { days: any[]; pass: number; max: number }) {
  if (!days.length) return <p className="empty">아직 평가된 통화가 없습니다.</p>
  const W = 560, H = 220, L = 34, B = 34, T = 14, min = Math.max(0, Math.min(60, ...days.map((x) => x.avg)) - 10)
  const y = (v: number) => T + (H - T - B) * (1 - (v - min) / (max - min))
  const bw = (W - L - 10) / days.length
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="일자별 평균 점수">
      {[min, (min + max) / 2, max].map((v) => <g key={v}><line x1={L} x2={W - 6} y1={y(v)} y2={y(v)} stroke="var(--line)" /><text x={L - 6} y={y(v) + 4} fontSize="11" textAnchor="end" fill="var(--mute)">{Math.round(v)}</text></g>)}
      <line x1={L} x2={W - 6} y1={y(pass)} y2={y(pass)} stroke="var(--warn)" strokeDasharray="4 3" />
      {days.map((x, i) => { const cx = L + i * bw + bw / 2, h = H - B - y(x.avg)
        return <g key={x.date}>
          <rect x={cx - bw * 0.3} y={y(x.avg)} width={bw * 0.6} height={Math.max(1, h)} rx="4" fill={x.avg < pass ? 'var(--warn)' : 'var(--acc)'} />
          <text x={cx} y={y(x.avg) - 5} fontSize="12" fontWeight="700" textAnchor="middle" fill="var(--ink)">{x.avg}</text>
          <text x={cx} y={H - B + 15} fontSize="11" textAnchor="middle" fill="var(--mute)">{x.date.slice(5)}</text>
          <text x={cx} y={H - B + 28} fontSize="10" textAnchor="middle" fill="var(--mute)">{x.count}건</text></g> })}
    </svg>)
}
