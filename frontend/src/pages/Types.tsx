import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../components/Split'
import { api } from '../lib/api'
import type { Me } from '../lib/types'
import ImportBox from '../components/ImportBox'
import { HeadActions, Stats } from '../components/Ui'
import RestoreBaseline from '../components/RestoreBaseline'
import { HIc, Ic } from '../components/Ic'

export default function Types({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: rows } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types') })
  const [q, setQ] = useState(''), [edit, setEdit] = useState<any>(null), [isNew, setNew] = useState(false), [msg, setMsg] = useState('')
  const list = (rows || []).filter((t) => !q || (t.code + t.large + t.middle + t.small).includes(q))
  const save = async () => {
    try { await api(isNew ? '/consult-types' : `/consult-types/${edit.code}`, { method: isNew ? 'POST' : 'PUT', json: edit }); setMsg('저장 후 재학습했습니다'); setEdit(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) }
  }
  const del = async () => { try { await api(`/consult-types/${edit.code}`, { method: 'DELETE' }); setMsg('삭제했습니다'); setEdit(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) } }
  const all = rows || []
  return (
    <>
      <HeadActions><span className="badge p">{all.length}개</span><button onClick={() => { setNew(true); setEdit({ code: '', large: '', middle: '', small: '' }) }}><Ic n="plus" />유형 추가</button><ImportBox kind="types" /><RestoreBaseline onMsg={setMsg} /></HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['상담유형', all.length, '', '#08806d'], ['대분류', new Set(all.map((t) => t.large)).size, '', '#0196ff'], ['지식 연결', all.filter((t) => t.kmsCount).length, '', '#12b76a'], ['연결 지식 없음', all.filter((t) => !t.kmsCount).length, '', '#f79009']]} />
        <div id="pv-slot" />
      </div>
      <Two id="types2" def={1000} min={560} max={1400}>
        <div className="card">
          <h2 className="c-none"><HIc n="tag" />상담유형 목록 <span className="sub">{list.length} / {all.length}개</span></h2>
          <input type="search" className="full" placeholder="코드·분류 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="tw" style={{ marginTop: 10 }}><table className="lt"><thead><tr><th>소분류 코드</th><th>대분류</th><th>중분류</th><th>소분류</th><th>지식</th></tr></thead>
            <tbody>{list.map((t) => <tr key={t.code} data-click onClick={() => { setNew(false); setEdit(t) }} className={edit?.code === t.code ? 'sel' : ''}><td className="n">{t.code}</td><td><span className="badge p">{t.large}</span></td><td>{t.middle}</td><td><b>{t.small}</b></td><td>{t.kmsCount ? <span className="badge g">{t.kmsCount}건</span> : <span className="badge w">없음</span>}</td></tr>)}</tbody></table></div>
        </div>
        <div className="card">
          <h2 className="c-vio"><HIc n="edit" />상담유형 편집</h2>
          {edit ? <div className="form">
            <label><span>소분류 코드</span><input type="text" value={edit.code} disabled={!isNew} onChange={(e) => setEdit({ ...edit, code: e.target.value })} /></label>
            <label><span>대분류</span><input type="text" value={edit.large} onChange={(e) => setEdit({ ...edit, large: e.target.value })} /></label>
            <label><span>중분류</span><input type="text" value={edit.middle} onChange={(e) => setEdit({ ...edit, middle: e.target.value })} /></label>
            <label><span>소분류</span><input type="text" value={edit.small} onChange={(e) => setEdit({ ...edit, small: e.target.value })} /></label>
            {me.features.includes('km') && <div className="row end">{!isNew && <button className="sm" onClick={del}>삭제</button>}<span style={{ flex: 1 }} /><button onClick={() => setEdit(null)}>취소</button><button className="pri" onClick={save}>저장 후 재학습</button></div>}
          </div> : <p className="empty">유형을 고르거나 새로 추가하세요.</p>}
          {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
        </div>
      </Two>
    </>
  )
}
