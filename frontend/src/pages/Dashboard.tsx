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
      <div className="page two" style={{ padding: 0 }}>
        <div className="card"><h2>일자별 평균 점수</h2>
          <div className="bars">{d.days.map((x: any) => <div className="r" key={x.date}><span>{x.date} · {x.count}건</span><i style={{ width: `${100 * x.avg / maxDay}%` }} /><b>{x.avg}</b></div>)}</div></div>
        <div className="card"><h2>KSQI 항목별 이행률</h2>
          <div className="bars">{d.items.map((x: any) => <div className="r" key={x.name}><span>{x.name}</span><i style={{ width: `${x.rate}%`, background: x.rate < 85 ? 'var(--warn)' : undefined }} /><b>{x.rate}%</b></div>)}</div></div>
      </div>
      {d.agents.length > 1 && <div className="card"><h2>상담사별 결과</h2>
        <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>상담사</th><th>팀</th><th>건수</th><th>평균</th><th>합격률</th></tr></thead>
          <tbody>{d.agents.map((a: any) => <tr key={a.id} data-click onClick={() => nav(`/qa?agentId=${a.id}`)}><td><b>{a.name}</b></td><td>{a.team}</td><td>{a.count}</td><td className="wt">{a.avg}</td><td className={a.passRate < 70 ? 'w' : ''}>{a.passRate}%</td></tr>)}</tbody></table></div></div>}
      <div className="card"><h2>상담유형 상위</h2>{d.types.map((t: any) => <span key={t.type} className="chip">{t.type} {t.count}</span>)}</div>
    </div>
  )
}
