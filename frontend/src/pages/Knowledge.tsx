import { Two } from '../components/Split'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, currentUserId } from '../lib/api'
import type { Me, Rec } from '../lib/types'
import { DocBadges } from '../components/Badges'
import ImportBox from '../components/ImportBox'

export default function Knowledge({ me }: { me: Me }) {
  const qc = useQueryClient()
  const [q, setQ] = useState(''), [f, setF] = useState(''), [edit, setEdit] = useState<Partial<Rec> | null>(null), [msg, setMsg] = useState('')
  const { data: list } = useQuery({ queryKey: ['kms'], queryFn: () => api<Rec[]>('/kms') })
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types') })
  const rows = (list || []).filter((d) => !q || (d.n + d.title + d.answer + d.path).toLowerCase().includes(q.toLowerCase()))
    .filter((d) => !f || (f === 'dup' ? d.dup.length : f === 'x' ? d.conflict : f === 'nc' ? !d.code : d.source === f))
  const save = async () => {
    if (!edit) return
    try {
      const body = { title: edit.title, answer: edit.answer, code: edit.code, channel: edit.channel, conflict: edit.conflict }
      await api(edit.n ? `/kms/${edit.n}` : '/kms', { method: edit.n ? 'PUT' : 'POST', json: body })
      setMsg('저장 후 재학습했습니다'); setEdit(null); qc.invalidateQueries()
    } catch (e: any) { setMsg(e.message) }
  }
  const act = async (path: string, method: string, done: string) => { try { await api(path, { method }); setMsg(done); setEdit(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) } }
  return (
    <Two id="kms" def={640}>
      <div className="card ck"><h2>상담지식(KMS) 관리 <span className="r">{rows.length} / {list?.length ?? 0}건</span></h2>
        <div className="tb"><ImportBox kind="kms" /><button onClick={() => setEdit({ title: '', answer: '', code: '', channel: '복지몰', conflict: '' })}>새 지식</button>
          <button onClick={async () => { const r = await fetch('/api/v1/kms:export', { headers: { 'X-User-Id': currentUserId() } }); const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'kms.csv'; a.click() }}>내보내기</button></div>
        <div className="tb"><input type="text" placeholder="제목·내용·유형 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={f} onChange={(e) => setF(e.target.value)} aria-label="필터"><option value="">전체</option><option value="수정">수정</option><option value="신규">신규</option><option value="dup">중복</option><option value="x">상충</option><option value="nc">유형 미연결</option></select></div>
        <div className="tw"><table className="lt"><thead><tr><th>No</th><th>제목</th><th>상담유형</th><th>채널</th><th>상태</th></tr></thead>
          <tbody>{rows.map((d) => <tr key={d.n} data-click className={edit?.n === d.n ? 'sel' : ''} onClick={() => setEdit(d)}><td className="n">{d.n}</td><td>{d.title}</td><td className="mute">{d.code || '미연결'}</td><td>{d.channel}</td><td><DocBadges d={d} /></td></tr>)}</tbody></table></div>
        <p className="note">엑셀·CSV(No · 상담유형 · 채널 · 질문내용 · 답변내용)를 받습니다. No나 제목이 같으면 같은 문서로 보고 갱신합니다.</p>
      </div>
      <div className="card"><h2>지식 편집 {edit?.n ? <span className="r">#{edit.n}</span> : null}</h2>
        {edit ? <div className="fld2" style={{ gridTemplateColumns: '90px minmax(0,1fr)' }}>
          <label>제목</label><input type="text" value={edit.title || ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
          <label>상담유형</label><select value={edit.code || ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })}><option value="">(미연결)</option>{(types || []).map((t) => <option key={t.code} value={t.code}>{t.code} {t.large}&gt;{t.middle}&gt;{t.small}</option>)}</select>
          <label>채널</label><input type="text" value={edit.channel || ''} onChange={(e) => setEdit({ ...edit, channel: e.target.value })} />
          <label>답변</label><textarea style={{ minHeight: 280 }} value={edit.answer || ''} onChange={(e) => setEdit({ ...edit, answer: e.target.value })} />
          <label>상충 메모</label><input type="text" value={edit.conflict || ''} onChange={(e) => setEdit({ ...edit, conflict: e.target.value })} />
        </div> : <p className="empty">왼쪽 목록에서 지식을 고르거나 새 지식을 만드세요.</p>}
        {edit && me.features.includes('km') && <div className="row">
          <button className="pri" onClick={save}>저장 후 재학습</button>
          {edit.n && edit.source !== '원본' && edit.source !== '신규' && <button onClick={() => act(`/kms/${edit.n}:revert`, 'POST', '원본으로 되돌렸습니다')}>원본으로 되돌리기</button>}
          {edit.n && <button onClick={() => confirmDel(edit.n!) && act(`/kms/${edit.n}`, 'DELETE', '삭제했습니다')}>삭제</button>}
          <button onClick={() => setEdit(null)}>취소</button></div>}
        {msg && <p className="note">{msg}</p>}
      </div>
    </Two>
  )
}

// 브라우저 확인 창 대신 두 번 누르기로 삭제
let armed = 0
function confirmDel(n: number) { if (armed === n) { armed = 0; return true } armed = n; setTimeout(() => (armed = 0), 3000); return false }
