import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { Me, Snapshot } from '../lib/types'
import { HIc, Ic } from '../components/Ic'
import { RiskBadge, RiskGauge } from '../components/RiskGauge'
import { ChatCard, TranscriptView } from './Console'

const EMO: Record<string, [string, string]> = { neg: ['b', '부정'], pos: ['g', '긍정'], neu: ['', '중립'] }
const hm = (v?: string | number | null) => (v ? new Date(v).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '')

/** 실시간 모니터링 (팀장·QA·관리자): 진행 중인 통화와 위험 상담 알림을 보고, 통화를 열어 대화·상담유형·감정·추천을 읽기 전용으로 본다. 열람은 감사 로그에 남는다. 팀장은 자기 팀만 */
export default function Monitor({ me }: { me: Me }) {
  const qc = useQueryClient()
  const [sp, setSp] = useSearchParams(), cur = sp.get('call') || ''
  const { data: calls } = useQuery({ queryKey: ['monitor-calls'], queryFn: () => api<any[]>('/monitor/calls'), refetchInterval: 3000 })
  const { data: alerts } = useQuery({ queryKey: ['risk-all'], queryFn: () => api<any[]>('/risk-alerts'), refetchInterval: 4000 })
  const [err, setErr] = useState(''), [tip, setTip] = useState('')
  const { data: inbox } = useQuery({ queryKey: ['chat-inbox'], queryFn: () => api<any[]>('/chat/inbox'), refetchInterval: 3000 })
  const asks = (cid: string) => (inbox || []).find((x) => x.callId === cid)?.unread || 0
  // 처음 열 때 한 번 열람 기록(감사 로그), 그 뒤로는 새로 고침만
  const [opened, setOpened] = useState('')
  useEffect(() => { if (!cur || opened === cur) return; setErr(''); api(`/monitor/calls/${cur}/view`, { method: 'POST' }).then(() => setOpened(cur)).catch((e) => setErr(e.message)) }, [cur, opened])
  const { data: chat } = useQuery({ queryKey: ['chat', cur], queryFn: () => api<any[]>(`/calls/${cur}/chat`), enabled: !!cur && opened === cur, refetchInterval: 3000 })
  const { data: snap } = useQuery({ queryKey: ['monitor-snap', cur], queryFn: () => api<Snapshot>(`/monitor/calls/${cur}`), enabled: !!cur && opened === cur, refetchInterval: 2000 })
  const ack = async (id: number) => { try { await api(`/risk-alerts/${id}/ack`, { method: 'POST' }) } catch (e: any) { setErr(e.message) } qc.invalidateQueries({ queryKey: ['risk-all'] }); qc.invalidateQueries({ queryKey: ['risk-open'] }) }
  const open = (id: string) => setSp(id ? { call: id } : {})
  const al = alerts || [], openN = al.filter((a) => !a.ackAt).length
  const mine = al.filter((a) => a.callId === cur)
  const a = snap?.analysis, cls = a?.classification, ta = a?.ta
  return <div className="page monP">
    <div className="monG">
      <div className="col">
        <div className="card">
          <h2 className="c-bad"><HIc n="alert" />위험 상담 알림 <span className="sub">{me.role === 'lead' ? me.team : '전체 팀'}</span>{openN > 0 && <span className="badge b">확인 대기 {openN}</span>}</h2>
          {al.length === 0 ? <p className="empty">아직 알림이 없습니다. 상담사가 [호출](팀장 호출)을 누르거나 고객 발화에서 위험 표현이 감지되면 여기에 바로 뜹니다.</p>
            : <ul className="riskL monA">{al.slice(0, 30).map((r) => <li key={r.id} className={(r.ackAt ? 'ack' : '') + (r.callId === cur ? ' on' : '')}>
              <span className={'badge ' + (r.kind === 'call' ? 'b' : 'w')}>{r.kind === 'call' ? '호출' : '자동'}</span>
              <div><b>{r.agentName}</b> <span className="mute">· {r.team}</span><br />{r.reason}{r.hits > 1 && <span className="mute"> · {r.hits}회</span>}{r.text && <p className="mute">“{r.text}”</p>}</div>
              <span className="st">{hm(r.lastAt)}<br />{r.ackAt ? <span className="c-ok">{r.ackBy} 확인</span> : <button className="sm" onClick={() => ack(r.id)}>확인</button>}<br /><button className="sm soft" onClick={() => open(r.callId)}>통화 보기</button></span>
            </li>)}</ul>}
        </div>
        <div className="card">
          <h2><HIc n="headset" />진행 중인 통화 <span className="sub">끝난 지 10분 안 포함 · 3초마다</span></h2>
          {(calls || []).length === 0 ? <p className="empty">지금 진행 중인 통화가 없습니다.</p>
            : <table className="lt monT"><thead><tr><th>상담사</th><th>통화</th><th>상담유형 · 감정</th><th /></tr></thead><tbody>
              {(calls || []).map((c) => <tr key={c.callId} className={c.callId === cur ? 'on' : ''}>
                <td><b>{c.agentName}</b><div className="mute">{c.team}</div></td>
                <td>{c.title}<div className="mute">{c.ended ? '통화 종료' : c.startedAt ? c.status : '대화 시작 전'} · {c.lines}줄</div></td>
                <td>{c.type || <span className="mute">분류 중</span>}<div>{c.emotion && <span className={'badge ' + EMO[c.emotion]?.[0]}>{EMO[c.emotion]?.[1]}</span>}{c.risk && c.risk.level !== 'ok' && <RiskBadge r={c.risk} />}{c.openAlerts > 0 && <span className="badge b">알림 {c.openAlerts}</span>}{asks(c.callId) > 0 && <span className="badge p">문의 {asks(c.callId)}</span>}</div></td>
                <td><button className="sm" onClick={() => open(c.callId)}>{c.callId === cur ? '보는 중' : '보기'}</button></td>
              </tr>)}</tbody></table>}
        </div>
      </div>
      <div className="card monV">
        {!cur ? <p className="empty">왼쪽에서 통화를 고르면 대화와 분석을 실시간으로 봅니다. 화면은 읽기 전용이고, 고객에게는 아무것도 전달되지 않습니다. 열람은 감사 로그에 남습니다.</p>
          : err ? <p className="empty">{err}</p>
          : !snap ? <p className="empty">불러오는 중…</p>
          : <>
            <h2><HIc n="screen" />{snap.agentName} · {snap.title} <span className="sub">{snap.ended ? '통화 종료' : snap.status} · 고객 {snap.customer}</span><button className="sm" style={{ marginLeft: 'auto' }} onClick={() => open('')}>닫기</button></h2>
            <div className="monI">
              <span><b>상담유형</b> {cls ? `${cls.middle} › ${cls.small}` : '분류 중'}</span>
              <span><b>고객 감정</b> {ta ? <span className={'badge ' + EMO[ta.emotion]?.[0]}>{ta.emo || EMO[ta.emotion]?.[1]}</span> : '-'}{ta && ta.negCount > 0 && <span className="mute"> 부정 {ta.negCount}회</span>}</span>
              {a?.nextAction?.text && <span className="nx" title={a.nextAction.text}><b>다음 할 일</b> {a.nextAction.text}</span>}
            </div>
            {ta && <RiskGauge r={ta.risk} />}
            {mine.length > 0 && <div className="monAl">{mine.map((r) => <span key={r.id} className={'badge ' + (r.ackAt ? '' : 'b')}><Ic n="alert" />{r.reason}{r.ackAt ? ' · 확인됨' : ''}</span>)}</div>}
            <div className="monTx"><TranscriptView snap={snap} partial={[]} /></div>
            {(a?.recommendations || []).length > 0 && <div className="monR"><b>상담사에게 추천된 지식</b>{(a?.recommendations || []).slice(0, 3).map((r) => <span key={r.n} className="chip">#{r.n} {r.title}</span>)}</div>}
            <div className="monChat"><h3><Ic n="msg" />상담사와 채팅 · 코칭 <span className="mute" style={{ fontWeight: 400, fontSize: 12 }}>고객에게는 가지 않습니다</span></h3>
              <ChatCard callId={cur} list={chat || []} mine="coach" open quick={false} say={(m) => { setTip(m); setTimeout(() => setTip(''), 2500) }} /></div>
            {tip && <p className="note">{tip}</p>}
          </>}
      </div>
    </div>
  </div>
}
