import { Two } from '../components/Split'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, currentUserId } from '../lib/api'
import type { Me, Rec } from '../lib/types'
import { DocBadges } from '../components/Badges'
import ImportBox from '../components/ImportBox'
import RestoreBaseline from '../components/RestoreBaseline'
import { Chips, HeadActions, Stats } from '../components/Ui'
import { HIc, Ic } from '../components/Ic'

export default function Knowledge({ me }: { me: Me }) {
  const qc = useQueryClient()
  const [q, setQ] = useState(''), [f, setF] = useState(''), [kd, setKd] = useState(''), [edit, setEdit] = useState<Partial<Rec> | null>(null), [msg, setMsg] = useState('')
  const { data: list } = useQuery({ queryKey: ['kms'], queryFn: () => api<Rec[]>('/kms') })
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types') })
  const rows = (list || []).filter((d) => !q || (d.n + d.title + d.answer + d.path).toLowerCase().includes(q.toLowerCase()))
    .filter((d) => !kd || (d.kind || 'doc') === kd)
    .filter((d) => !f || (f === 'dup' ? d.dup.length : f === 'x' ? d.conflict : f === 'nc' ? !d.code : d.source === f))
  const save = async () => {
    if (!edit) return
    try {
      const body = { title: edit.title, answer: edit.answer, code: edit.code, channel: edit.channel, conflict: edit.conflict, kind: edit.kind || 'doc' }
      await api(edit.n ? `/kms/${edit.n}` : '/kms', { method: edit.n ? 'PUT' : 'POST', json: body })
      setMsg('저장 후 재학습했습니다'); setEdit(null); qc.invalidateQueries()
    } catch (e: any) { setMsg(e.message) }
  }
  const act = async (path: string, method: string, done: string) => { try { await api(path, { method }); setMsg(done); setEdit(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) } }
  const all = list || []
  const tmap = Object.fromEntries((types || []).map((t) => [t.code, t]))
  const linked = all.filter((d) => d.code).length
  const exp = async () => { const r = await fetch('/api/v1/kms:export', { headers: { 'X-User-Id': currentUserId() } }); const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'kms.csv'; a.click() }
  const stCls: Record<string, string> = { 신규: 'g', 수정: 'p' }
  return (
    <>
      <HeadActions><span className="badge p">{all.length}건</span><button onClick={exp}><Ic n="download" />내보내기</button><button onClick={() => setEdit({ title: '', answer: '', code: '', channel: '복지몰', conflict: '', kind: 'doc' })}><Ic n="plus" />새 지식</button><ImportBox kind="kms" />{me.features.includes('km') && <RestoreBaseline onMsg={setMsg} />}</HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['지식 문서', all.length, '', '#08806d'], ['업무지식 · FAQ', `${all.filter((d) => d.kind !== 'faq').length} · ${all.filter((d) => d.kind === 'faq').length}`, '', '#0196ff'], ['유형 연결', linked, all.length ? ` ${Math.round(100 * linked / all.length)}%` : '', '#12b76a'], ['중복 의심', all.filter((d) => d.dup.length).length, '', '#f79009'], ['내용 상충', all.filter((d) => d.conflict).length, '', '#f04438'], ['유형 미연결', all.length - linked, '', '#98a2b3']]} />
        <div id="pv-slot" />
      </div>
      <Two id="kms2" def={1000} min={560} max={1400}>
        <div className="card">
          <h2 className="c-none"><HIc n="layers" />지식 목록 <span className="sub">{rows.length} / {all.length}건</span><span className="r"><Chips value={kd} onChange={setKd} options={[['', '전체'], ['doc', '업무지식'], ['faq', 'FAQ']]} /> <Chips value={f} onChange={setF} options={[['', '전체'], ['수정', '수정'], ['신규', '신규'], ['dup', '중복'], ['x', '상충'], ['nc', '유형 미연결']]} /></span></h2>
          <input type="search" className="full" placeholder="제목·내용·유형 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="tw" style={{ marginTop: 10 }}><table className="lt tKms"><thead><tr><th style={{ width: 70 }}>No</th><th style={{ width: 80 }}>구분</th><th>제목</th><th>상담유형</th><th>채널</th><th>상태</th></tr></thead>
            <tbody>{rows.map((d) => { const t = tmap[d.code]
              return <tr key={d.n} data-click className={edit?.n === d.n ? 'sel' : ''} onClick={() => setEdit(d)}><td className="n">#{d.n}</td><td>{d.kind === 'faq' ? <span className="badge faqb">FAQ</span> : <span className="badge">업무지식</span>}</td><td><b>{d.title}</b></td>
                <td className="mute" style={{ fontSize: 12.5 }}>{t ? `${t.large} › ${t.middle} › ${t.small}` : d.code || <span className="badge">미연결</span>}</td>
                <td>{(d.channel || '').split(/[,/·]/).filter(Boolean).map((c) => <span key={c} className="badge" style={{ marginRight: 4 }}>{c.trim()}</span>)}</td>
                <td>{stCls[d.source] && <span className={'badge dot ' + stCls[d.source]} style={{ marginRight: 4 }}>{d.source}</span>}<DocBadges d={{ ...d, date: '', source: '원본' }} /></td></tr> })}</tbody></table></div>
          <p className="note">FAQ 는 단순·반복 문의에 바로 답하는 질문·답변 쌍, 업무지식은 절차·규정 확인용 문서입니다(고객사 12/18 답변). 엑셀·CSV(No · 상담유형 · 채널 · 질문내용 · 답변내용)를 받습니다. No나 제목이 같으면 같은 문서로 보고 갱신합니다.</p>
        </div>
        <div className="card">
          <h2 className="c-vio"><HIc n="edit" />지식 편집 {edit?.n ? <span className="r">#{edit.n}</span> : null}</h2>
          {edit ? <div className="form">
            <label><span>제목 {edit.kind === 'faq' ? '(질문)' : ''}</span><input type="text" value={edit.title || ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
            <label><span>구분</span><select value={edit.kind || 'doc'} onChange={(e) => setEdit({ ...edit, kind: e.target.value as any })}><option value="doc">업무지식 (KMS·매뉴얼·공지 문서)</option><option value="faq">FAQ (질문·답변 쌍)</option></select>
              <small className="mute">같은 검색 엔진·색인을 쓰고, 상담 화면에서 업무지식·FAQ 탭으로 나눠 추천합니다.</small></label>
            <div className="g2">
              <label><span>상담유형</span><select value={edit.code || ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })}><option value="">(미연결)</option>{(types || []).map((t) => <option key={t.code} value={t.code}>{t.code} {t.large}&gt;{t.middle}&gt;{t.small}</option>)}</select></label>
              <label><span>채널</span><input type="text" value={edit.channel || ''} onChange={(e) => setEdit({ ...edit, channel: e.target.value })} /></label>
            </div>
            <label><span>답변</span><textarea style={{ minHeight: 300 }} value={edit.answer || ''} onChange={(e) => setEdit({ ...edit, answer: e.target.value })} /></label>
            <label><span>상충 메모</span><input type="text" value={edit.conflict || ''} onChange={(e) => setEdit({ ...edit, conflict: e.target.value })} /></label>
            {me.features.includes('km') && <div className="row end">
              {edit.n && <button className="sm" onClick={() => confirmDel(edit.n!) && act(`/kms/${edit.n}`, 'DELETE', '삭제했습니다')}>삭제 (두 번 누르기)</button>}
              {edit.n && edit.source !== '원본' && edit.source !== '신규' && <button className="sm" onClick={() => act(`/kms/${edit.n}:revert`, 'POST', '원본으로 되돌렸습니다')}>원본으로 되돌리기</button>}
              <span style={{ flex: 1 }} /><button onClick={() => setEdit(null)}>취소</button><button className="pri" onClick={save}>저장 후 재학습</button></div>}
          </div> : <p className="empty">왼쪽 목록에서 지식을 고르거나 새 지식을 만드세요.</p>}
          {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
        </div>
      </Two>
    </>
  )
}

// 브라우저 확인 창 대신 두 번 누르기로 삭제
let armed = 0
function confirmDel(n: number) { if (armed === n) { armed = 0; return true } armed = n; setTimeout(() => (armed = 0), 3000); return false }
