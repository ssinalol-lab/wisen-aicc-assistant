import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import { HeadActions, Stats } from '../../components/Ui'
import { HIc, Ic } from '../../components/Ic'

type Line = { r: 'a' | 'c'; t: string }
type Scn = { id: string; title: string; lines: Line[] }
const toText = (ls: Line[]) => ls.map((l) => (l.r === 'a' ? '상담사: ' : '고객: ') + l.t).join('\n')
const EX = '상담사: 감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?\n고객: 포인트로 결제했는데 주문이 취소됐어요.\n상담사: 불편을 드려 죄송합니다. 본인 확인을 위해 성함과 생년월일 말씀 부탁드립니다.'

/**
 * 통합 어드민 · 시연 시나리오. 실제 STT 연동 전까지 상담 화면에서 재생하는 대본이다.
 * 당일 받은 녹취 전사를 붙여 넣으면 "상담사: / 고객:" 표시로 줄을 나눠 새 시나리오로 등록한다.
 */
export default function Scenarios() {
  const qc = useQueryClient()
  const { data: rows = [] } = useQuery({ queryKey: ['admin-scenarios'], queryFn: () => api<Scn[]>('/admin/scenarios') })
  const [sel, setSel] = useState<string | null>(null), [isNew, setNew] = useState(false)
  const [id, setId] = useState(''), [title, setTitle] = useState(''), [text, setText] = useState(''), [msg, setMsg] = useState('')
  const [prev, setPrev] = useState<Line[]>([])
  const cur = rows.find((s) => s.id === sel)
  useEffect(() => { if (cur && !isNew) { setTitle(cur.title); setText(toText(cur.lines)); setId(cur.id) } }, [cur, isNew])
  useEffect(() => {
    if (!text.trim()) { setPrev([]); return }
    const t = setTimeout(() => api<Line[]>('/admin/scenarios/parse', { method: 'POST', json: { text } }).then(setPrev).catch(() => setPrev([])), 250)
    return () => clearTimeout(t)
  }, [text])
  const open = (s: Scn) => { setNew(false); setSel(s.id); setMsg('') }
  const add = () => { setNew(true); setSel(null); setId(''); setTitle(''); setText(''); setMsg('') }
  const save = async () => {
    try {
      const r = await api<Scn>(isNew ? '/admin/scenarios' : `/admin/scenarios/${sel}`, { method: isNew ? 'POST' : 'PUT', json: { id: isNew ? id : undefined, title, text } })
      setMsg(`${r.id} 저장했습니다. 상담 화면의 시나리오 목록에 바로 나옵니다.`); setNew(false); setSel(r.id); qc.invalidateQueries()
    } catch (e: any) { setMsg(e.message) }
  }
  const del = async () => {
    if (!sel) return
    try { await api(`/admin/scenarios/${sel}`, { method: 'DELETE' }); setMsg(`${sel} 삭제했습니다`); setSel(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) }
  }
  const nA = prev.filter((l) => l.r === 'a').length, nC = prev.length - nA
  const editing = isNew || !!cur
  return (
    <>
      <HeadActions><span className="badge p">{rows.length}개</span><button className="pri" onClick={add}><Ic n="plus" />시나리오 추가</button></HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['시나리오', rows.length, '', '#08806d'], ['대본 줄', rows.reduce((a, s) => a + s.lines.length, 0), '', '#0196ff'], ['평균 줄 수', rows.length ? Math.round(rows.reduce((a, s) => a + s.lines.length, 0) / rows.length) : 0, '', '#12b76a']]} />
        <p className="note" style={{ margin: '8px 0 0' }}>실제 STT 연동 전까지 상담 화면에서 통화를 흉내 내는 재생용 대본입니다. 운영에서는 실시간 STT 전사가 이 자리를 대신하고, 이 목록은 데모·교육용으로만 남깁니다.</p>
      </div>
      <Two id="scn2" def={760} min={480} max={1200}>
        <div className="card">
          <h2 className="c-none"><HIc n="screen" />시나리오 목록</h2>
          <div className="tw"><table className="lt"><thead><tr><th style={{ width: 70 }}>ID</th><th>제목</th><th className="n">줄</th><th>첫 고객 발화</th></tr></thead>
            <tbody>{rows.map((s) => <tr key={s.id} data-click onClick={() => open(s)} className={sel === s.id ? 'sel' : ''}>
              <td className="n">{s.id}</td><td><b>{s.title}</b></td><td className="n">{s.lines.length}</td>
              <td className="mute" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.lines.find((l) => l.r === 'c')?.t}</td></tr>)}</tbody></table></div>
        </div>
        <div className="card">
          <h2 className="c-vio"><HIc n="edit" />{isNew ? '새 시나리오' : cur ? `${cur.id} 편집` : '시나리오 편집'}</h2>
          {!editing ? <p className="empty">왼쪽에서 시나리오를 고르거나 [시나리오 추가]를 누르세요.</p> : <div className="form">
            {isNew && <label><span>ID</span><input type="text" placeholder="비우면 자동 (S13 …)" value={id} onChange={(e) => setId(e.target.value)} /></label>}
            <label><span>제목</span><input type="text" placeholder="예: 포인트 결제 주문 취소 문의" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label style={{ alignItems: 'flex-start' }}><span>녹취 전사</span>
              <textarea rows={12} style={{ width: '100%', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.6 }} placeholder={EX} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <p className="note">한 줄에 한 발화씩, 앞에 "상담사:" 또는 "고객:"을 붙여 주세요. [상담원], A:, C:, 시각 표시(00:12)도 알아봅니다. 화자 표시가 없는 줄은 앞 발화에 이어 붙습니다.</p>
            {prev.length > 0 && <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 10, maxHeight: 260, overflow: 'auto' }}>
              <div className="mute" style={{ fontSize: 12, marginBottom: 6 }}>미리보기 · {prev.length}줄 (상담사 {nA} · 고객 {nC})</div>
              {prev.map((l, i) => <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '3px 0' }}><span className={'badge ' + (l.r === 'a' ? 'p' : 'w')} style={{ flex: 'none' }}>{l.r === 'a' ? '상담사' : '고객'}</span><span>{l.t}</span></div>)}
            </div>}
            <div className="row end">{!isNew && <button className="sm" onClick={del}>삭제</button>}<span style={{ flex: 1 }} />{msg && <span className="mute" style={{ fontSize: 12.5 }}>{msg}</span>}<button onClick={() => { setNew(false); setSel(null) }}>취소</button><button className="pri" disabled={!title.trim() || prev.length < 2} onClick={save}>저장</button></div>
          </div>}
          {!editing && msg && <p className="note">{msg}</p>}
        </div>
      </Two>
    </>
  )
}
