import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Two } from '../components/Split'
import { api } from '../lib/api'
import type { Me } from '../lib/types'
import { StatusBadge } from '../components/Badges'

export default function QaResults({ me }: { me: Me }) {
  const { id } = useParams(); const [sp] = useSearchParams(); const nav = useNavigate()
  const [status, setStatus] = useState('')
  const agentId = sp.get('agentId') || ''
  const { data: rows } = useQuery({ queryKey: ['qa', me.id, agentId, status], queryFn: () => api<any[]>(`/qa/results?agentId=${agentId}&status=${status}`) })
  const title = me.features.includes('allqa') ? 'AI QA 결과' : me.role === 'lead' ? '팀 QA 결과' : '내 QA 결과'
  return (
    <Two id="qa" def={640}>
      <div className="card"><h2>{title} <span className="r">{rows?.length ?? 0}건</span></h2>
        <div className="tb">
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="상태"><option value="">전체 상태</option><option value="review">2차 검수 대상</option><option value="appeal">이의제기</option><option value="auto">자동 확정</option><option value="confirmed">검수 완료</option></select>
          {agentId && <button onClick={() => nav('/qa')}>상담사 필터 해제</button>}
        </div>
        <div className="tw"><table className="lt"><thead><tr><th>일시</th><th>상담사</th><th>통화</th><th>점수</th><th>판정</th></tr></thead>
          <tbody>{(rows || []).slice(0, 400).map((r) => <tr key={r.id} data-click className={r.id === id ? 'sel' : ''} onClick={() => nav(`/qa/${r.id}${agentId ? '?agentId=' + agentId : ''}`)}>
            <td>{r.date.slice(5)} {r.time}</td><td>{r.agentName}</td><td>{r.title}</td><td className="wt">{r.total} <span className={'gr ' + r.grade}>{r.grade}</span></td><td><StatusBadge s={r.status} /></td></tr>)}</tbody></table></div>
      </div>
      <div className="card">{id ? <Detail id={id} me={me} /> : <p className="empty">왼쪽에서 통화를 고르면 항목별 점수와 근거 발화를 보여줍니다.</p>}</div>
    </Two>
  )
}

function Detail({ id, me }: { id: string; me: Me }) {
  const qc = useQueryClient()
  const { data: d } = useQuery({ queryKey: ['qa-detail', id], queryFn: () => api(`/qa/results/${id}`) })
  const [adj, setAdj] = useState<Record<string, number>>({}), [memo, setMemo] = useState(''), [msg, setMsg] = useState('')
  if (!d) return <p className="empty">불러오는 중…</p>
  const q = d.qa
  const canReview = me.features.includes('review'), mine = d.agentId === me.id
  const refresh = () => { qc.invalidateQueries({ queryKey: ['qa'] }); qc.invalidateQueries({ queryKey: ['qa-detail', id] }) }
  const review = async () => { try { await api(`/qa/results/${id}/review`, { method: 'POST', json: { adjust: adj, memo } }); setMsg('검수 확정했습니다'); setAdj({}); refresh() } catch (e: any) { setMsg(e.message) } }
  const appeal = async () => { try { await api(`/qa/results/${id}/appeal`, { method: 'POST', json: { reason: memo } }); setMsg('이의제기를 접수했습니다'); refresh() } catch (e: any) { setMsg(e.message) } }
  return <>
    <h2>{d.title} <span className="r">{d.agentName} · {d.date} {d.time}</span></h2>
    <div className="qsc"><span className="big">{q.total}</span><span className={'gr ' + q.grade}>{q.grade}</span><StatusBadge s={d.status} /><span className="mute" style={{ fontSize: 12.5 }}>신뢰도 {q.conf}% · {q.engine === 'llm' ? 'LLM 채점' : '규칙 엔진'}</span></div>
    {q.path && <p className="note">상담유형 {q.code} {q.path}{q.doc ? ` · 기준 지식 KMS #${q.doc} ${q.docTitle}` : ''}</p>}
    {d.ops?.length > 0 && <p className="note">시드 통화 변형: {d.ops.join(', ')}</p>}
    {q.items.map((x: any) => <div key={x.id} className={'qit ' + ((x.sc ?? 0) >= x.w ? '' : x.sc ? 'lo' : 'zero')}>
      <span>{x.n}{x.crit ? ' · 중대' : ''}</span>
      <span className="s">{canReview && x.w > 0 ? <input type="number" step={0.5} min={0} max={x.w} style={{ width: 64 }} value={adj[x.id] ?? x.sc ?? 0} onChange={(e) => setAdj({ ...adj, [x.id]: +e.target.value })} /> : x.sc}/{x.w}</span>
      <span className="why">{x.why}{x.ev?.length ? ` · 발화 ${x.ev.map((i: number) => '#' + (i + 1)).join(' ')}` : ''}</span></div>)}
    {q.reasons.length > 0 && <p className="note">2차 검수 사유: {q.reasons.join(' · ')}</p>}
    {q.notes.length > 0 && <p className="note">{q.notes.join(' · ')}</p>}
    {d.review && <p className="note">{d.review.kind === 'appeal' ? '이의제기' : '검수'} · {d.review.byName} · {d.review.memo}</p>}
    {me.features.includes('coach') && !mine && (() => { const low = q.items.filter((x: any) => x.w > 0 && (x.sc ?? 0) < x.w).sort((a: any, b: any) => (a.sc ?? 0) / a.w - (b.sc ?? 0) / b.w)[0]
      return <p className="note"><Link to={`/admin/coaching?agentId=${d.agentId}&callId=${id}${low ? '&itemId=' + low.id : ''}`}>이 통화로 코칭 등록 ›</Link></p> })()}
    {(canReview || mine) && <>
      <textarea placeholder={canReview ? '검수 메모' : '이의제기 사유'} style={{ width: '100%', marginTop: 8 }} value={memo} onChange={(e) => setMemo(e.target.value)} />
      <div className="row">{canReview && <button className="pri" onClick={review}>검수 확정</button>}{mine && <button onClick={appeal}>이의제기</button>}</div>
      {msg && <p className="note">{msg}</p>}
    </>}
    <details className="more" open><summary>전사 (개인정보 가림)</summary>
      <div style={{ marginTop: 6 }}>{d.lines.map((l: any, i: number) => <div key={i} className={'u ' + l.r}><div className="who" style={{ minWidth: 74, whiteSpace: "nowrap" }}><b>#{i + 1} {l.r === 'c' ? '고객' : '상담사'}</b></div><div className="txt">{l.t}</div></div>)}</div></details>
  </>
}
