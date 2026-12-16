import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Two } from '../components/Split'
import { api } from '../lib/api'
import type { Me } from '../lib/types'

const ST: Record<string, [string, string]> = { open: ['진행 중', 'w'], ack: ['상담사 확인', ''], done: ['완료', 'g'] }

/**
 * 코칭. 상담 앱(/coaching)에서는 상담사가 받은 코칭을 보고 확인하고,
 * 통합 어드민(/admin/coaching)에서는 팀장·QA 담당자가 취약 항목을 보고 코칭을 등록·완료한다.
 */
export default function Coaching({ me, admin }: { me: Me; admin?: boolean }) {
  const qc = useQueryClient(); const [sp] = useSearchParams()
  const canCoach = me.features.includes('coach')
  const [status, setStatus] = useState(''), [agent, setAgent] = useState(admin ? sp.get('agentId') || '' : ''), [sel, setSel] = useState<number | null>(admin && sp.get('callId') ? -1 : null), [msg, setMsg] = useState('')
  const { data: rows } = useQuery({ queryKey: ['coachings', me.id, status, agent], queryFn: () => api<any[]>(`/coachings?status=${status}&agentId=${agent}`) })
  const { data: accounts } = useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/accounts') })
  const agents = (accounts || []).filter((a) => a.role === 'agent' && (me.role !== 'lead' || a.team === me.team))
  const list = admin ? rows : rows?.filter((c) => c.agentId === me.id)
  const cur = list?.find((c) => c.id === sel)
  const refresh = () => qc.invalidateQueries({ queryKey: ['coachings'] })
  const act = async (kind: 'ack' | 'done', body: any) => { try { await api(`/coachings/${sel}:${kind}`, { method: 'POST', json: body }); setMsg(kind === 'ack' ? '확인했습니다' : '완료 처리했습니다'); refresh() } catch (e: any) { setMsg(e.message) } }
  return (
    <Two id="coach" def={640}>
      <div className="card"><h2>{admin ? '코칭 관리' : '내 코칭'} <span className="r">{list?.length ?? 0}건</span></h2>
        <div className="tb">
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="상태"><option value="">전체 상태</option>{Object.entries(ST).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select>
          {admin && <select value={agent} onChange={(e) => setAgent(e.target.value)} aria-label="상담사"><option value="">전체 상담사</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.team}</option>)}</select>}
          {admin && canCoach && <button className="pri" onClick={() => { setSel(-1); setMsg('') }}>코칭 등록</button>}
        </div>
        {list?.length ? <div className="tw"><table className="lt"><thead><tr><th>등록일</th>{admin && <th>상담사</th>}<th>제목</th><th>항목</th><th>기한</th><th>상태</th></tr></thead>
          <tbody>{list.map((c) => <tr key={c.id} data-click className={sel === c.id ? 'sel' : ''} onClick={() => { setSel(c.id); setMsg('') }}>
            <td style={{ whiteSpace: 'nowrap' }}>{c.createdAt?.slice(5, 10)}</td>{admin && <td>{c.agentName}</td>}<td><b>{c.title}</b></td><td className="mute">{c.itemName || '-'}</td><td>{c.due?.slice(5) || '-'}</td>
            <td><span className={'badge ' + ST[c.status]?.[1]}>{ST[c.status]?.[0]}</span></td></tr>)}</tbody></table></div>
          : <p className="empty">{admin ? '등록된 코칭이 없습니다.' : '받은 코칭이 없습니다.'}</p>}
      </div>
      <div className="card">
        {sel === -1 ? <NewCoaching me={me} agents={agents} onDone={(id) => { refresh(); setSel(id); setMsg('코칭을 등록했습니다. 상담사 화면의 [내 코칭]에 바로 보입니다.') }} />
          : cur ? <Detail c={cur} me={me} act={act} /> : <p className="empty">{admin ? '코칭을 고르거나 새로 등록하세요. 등록 화면에서 상담사별 취약 항목을 먼저 보여줍니다.' : '코칭을 고르면 내용과 근거 통화를 볼 수 있습니다.'}</p>}
        {msg && <p className="note">{msg}</p>}
      </div>
    </Two>
  )
}

function Detail({ c, me, act }: { c: any; me: Me; act: (k: 'ack' | 'done', b: any) => void }) {
  const [text, setText] = useState('')
  useEffect(() => setText(''), [c.id])
  const mine = c.agentId === me.id, coach = c.coachId === me.id || me.features.includes('coach')
  return <>
    <h2>{c.title} <span className="r">{c.coachName} → {c.agentName}</span></h2>
    <dl className="kv">
      <dt>상태</dt><dd><span className={'badge ' + ST[c.status]?.[1]}>{ST[c.status]?.[0]}</span></dd>
      {c.itemName && <><dt>평가 항목</dt><dd>{c.itemName}</dd></>}
      {c.callId && <><dt>근거 통화</dt><dd><Link to={`/qa/${c.callId}`}>{c.callId}</Link></dd></>}
      <dt>기한</dt><dd>{c.due || '-'}</dd>
      <dt>등록</dt><dd>{new Date(c.createdAt).toLocaleString('ko-KR')}</dd>
    </dl>
    {c.note && <p style={{ whiteSpace: 'pre-wrap' }}>{c.note}</p>}
    {c.agentComment && <p className="note">상담사 의견: {c.agentComment}</p>}
    {c.result && <p className="note">완료 메모: {c.result}</p>}
    {mine && c.status === 'open' && <><textarea style={{ width: '100%', marginTop: 8 }} placeholder="확인 의견 (선택)" value={text} onChange={(e) => setText(e.target.value)} /><div className="row"><button className="pri" onClick={() => act('ack', { comment: text })}>확인했습니다</button></div></>}
    {!mine && coach && c.status !== 'done' && <><textarea style={{ width: '100%', marginTop: 8 }} placeholder="완료 메모 (개선 결과)" value={text} onChange={(e) => setText(e.target.value)} /><div className="row"><button className="pri" onClick={() => act('done', { result: text })}>완료 처리</button></div></>}
  </>
}

function NewCoaching({ me, agents, onDone }: { me: Me; agents: any[]; onDone: (id: number) => void }) {
  const [sp] = useSearchParams()
  const [f, setF] = useState({ agentId: sp.get('agentId') || '', callId: sp.get('callId') || '', itemId: sp.get('itemId') || '', title: '', note: '', due: '' })
  const [err, setErr] = useState('')
  const { data: weak } = useQuery({ enabled: !!f.agentId, queryKey: ['weak', f.agentId], queryFn: () => api<any[]>(`/qa/weak-items?agentId=${f.agentId}`) })
  const { data: rub } = useQuery({ queryKey: ['rubric'], queryFn: () => api('/rubrics/default') })
  const items = (rub?.rubric.items || []).filter((i: any) => i.on && i.w > 0)
  const pick = (id: string, ex?: string) => { const it = items.find((i: any) => i.id === id); setF({ ...f, itemId: id, callId: ex || f.callId, title: f.title || (it ? `${it.n} 개선` : ''), note: f.note || it?.tip || '' }) }
  useEffect(() => { if (f.itemId && !f.title && items.length) pick(f.itemId) }, [items.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => { try { const c = await api('/coachings', { method: 'POST', json: f }); onDone(c.id) } catch (e: any) { setErr(e.message) } }
  return <>
    <h2>코칭 등록 <span className="r">{me.name}</span></h2>
    <div className="fld2" style={{ gridTemplateColumns: '90px minmax(0,1fr)' }}>
      <label>상담사</label><select value={f.agentId} onChange={(e) => setF({ ...f, agentId: e.target.value })}><option value="">고르세요</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.team}</option>)}</select>
    </div>
    {weak && <><p className="note">항목별 이행률 (낮은 순) · 누르면 그 항목으로 코칭을 채웁니다</p>
      <div className="bars">{weak.slice(0, 5).map((w) => <div key={w.item} className="r" data-click style={{ cursor: 'pointer' }} onClick={() => pick(w.item, w.examples?.[0])}><span>{w.name}</span><i style={{ width: w.rate + '%', background: w.rate < 80 ? 'var(--warn)' : undefined }} /><b>{w.rate}%</b></div>)}</div></>}
    <div className="fld2" style={{ gridTemplateColumns: '90px minmax(0,1fr)' }}>
      <label>평가 항목</label><select value={f.itemId} onChange={(e) => pick(e.target.value)}><option value="">(선택 안 함)</option>{items.map((i: any) => <option key={i.id} value={i.id}>{i.n}</option>)}</select>
      <label>근거 통화</label><input type="text" value={f.callId} onChange={(e) => setF({ ...f, callId: e.target.value })} placeholder="QA 결과의 통화 ID (선택)" />
      <label>제목</label><input type="text" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <label>내용</label><textarea rows={4} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      <label>기한</label><input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />
    </div>
    <div className="row"><button className="pri" disabled={!f.agentId || !f.title} onClick={save}>등록</button></div>
    {err && <p className="note b">{err}</p>}
  </>
}
