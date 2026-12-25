import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { Ic } from './Ic'

/** 팀장·QA·관리자: 확인하지 않은 위험 상담 알림을 화면 오른쪽 아래에 바로 띄운다 (어느 화면에 있든). 닫아도 [실시간 모니터링]에 남는다 */
const onMonCall = (sp: URLSearchParams) => sp.get('call') || ''
export function RiskToasts({ userId }: { userId: string }) {
  const qc = useQueryClient(), nav = useNavigate(), onMon = useLocation().pathname === '/monitor'
  const [sp] = useSearchParams(), curCall = onMonCall(sp)
  const { data: inbox } = useQuery({ queryKey: ['chat-inbox'], queryFn: () => api<any[]>('/chat/inbox'), refetchInterval: 4000 })
  const { data } = useQuery({ queryKey: ['risk-open'], queryFn: () => api<any[]>('/risk-alerts?open=true'), refetchInterval: 4000 })
  const k = 'wisen-risk-closed:' + userId
  const [closed, setClosed] = useState<string[]>(() => { try { return JSON.parse(sessionStorage.getItem(k) || '[]') } catch { return [] } })
  useEffect(() => { try { sessionStorage.setItem(k, JSON.stringify(closed.slice(-200))) } catch { /* 무시 */ } }, [closed, k])
  // 같은 알림이 다시 감지되면 (hits 증가) 다시 띄운다. 한 통화는 카드 하나로 묶는다 (가장 최근 알림 + 나머지 건수)
  const tag = (a: any) => a.id + ':' + a.hits
  const byCall = new Map<string, any[]>()
  for (const a of data || []) if (!closed.includes(tag(a))) byCall.set(a.callId, [...(byCall.get(a.callId) || []), a])
  const groups = [...byCall.values()]
  const list = groups.slice(0, 2)
  // 상담사 문의: 모니터링에서 이미 보고 있는 통화는 빼고
  // 모니터링 화면에는 위험 알림·문의가 왼쪽 목록에 이미 있어 띄우지 않는다 (채팅 입력칸을 가리지 않게). 다른 화면에서는 모두 합쳐 2장까지
  const asks0 = onMon ? [] : (inbox || []).filter((m) => !closed.includes('q' + m.id))
  const asks = asks0.slice(0, 2)
  const rl = onMon ? [] : list.slice(0, Math.max(0, 2 - asks.length))
  const more = asks0.length - asks.length + groups.length - rl.length
  if (!rl.length && !asks.length) return null
  const shut = (g: any[]) => setClosed((c) => [...c, ...g.map(tag)])
  const ack = async (g: any[]) => { for (const a of g) { try { await api(`/risk-alerts/${a.id}/ack`, { method: 'POST' }) } catch { /* 목록에서 다시 */ } } qc.invalidateQueries({ queryKey: ['risk-open'] }); qc.invalidateQueries({ queryKey: ['risk-all'] }) }
  return <div className="rtoasts" role="region" aria-label="위험 상담 알림" aria-live="assertive">
    {asks.map((m) => <div key={'q' + m.id} className="rtoast ask">
      <div className="h"><Ic n="msg" /><b>상담사 문의</b><span className="mute">{m.agentName} · {m.team} · {m.at ? new Date(m.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
        <button className="x" aria-label="닫기" onClick={() => setClosed((c) => [...c, 'q' + m.id])}>×</button></div>
      <p>{m.text}{m.unread > 1 && <span className="mute"> 외 {m.unread - 1}건</span>}</p>
      <div className="row"><button className="pri sm" onClick={() => { setClosed((c) => [...c, 'q' + m.id]); nav('/monitor?call=' + encodeURIComponent(m.callId)) }}>통화 보고 답하기</button></div>
    </div>)}
    {rl.map((g) => { const a = g[0]; return <div key={a.callId} className="rtoast">
      <div className="h"><Ic n="alert" /><b>{g.some((x) => x.kind === 'call') ? '상담사 호출' : '위험 상담 감지'}</b><span className="mute">{a.agentName} · {a.team} · {a.lastAt ? new Date(a.lastAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
        <button className="x" aria-label="닫기" onClick={() => shut(g)}>×</button></div>
      <p><b>{a.reason}</b>{a.hits > 1 && <span className="mute"> · {a.hits}회</span>}{g.length > 1 && <span className="mute"> 외 {g.length - 1}건 ({g.slice(1).map((x) => String(x.reason).split(' ·')[0].replace(/ 감지$/, '')).join(', ')})</span>}</p>
      {a.text && <p className="q">“{a.text}”</p>}
      <div className="row"><button className="pri sm" onClick={() => { shut(g); nav('/monitor?call=' + encodeURIComponent(a.callId)) }}>코칭 열기</button><button className="sm" onClick={() => ack(g)}>모두 확인</button></div>
    </div> })}
    {more > 0 && <p className="more">알림 외 {more}건 · 실시간 모니터링에서 모두 보기</p>}
  </div>
}
