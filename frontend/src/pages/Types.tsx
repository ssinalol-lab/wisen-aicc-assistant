import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../components/Split'
import { api } from '../lib/api'
import type { Me } from '../lib/types'
import ImportBox from '../components/ImportBox'

export default function Types({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: rows } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types') })
  const [q, setQ] = useState(''), [edit, setEdit] = useState<any>(null), [isNew, setNew] = useState(false), [msg, setMsg] = useState('')
  const list = (rows || []).filter((t) => !q || (t.code + t.large + t.middle + t.small).includes(q))
  const save = async () => {
    try { await api(isNew ? '/consult-types' : `/consult-types/${edit.code}`, { method: isNew ? 'POST' : 'PUT', json: edit }); setMsg('저장 후 재학습했습니다'); setEdit(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) }
  }
  const del = async () => { try { await api(`/consult-types/${edit.code}`, { method: 'DELETE' }); setMsg('삭제했습니다'); setEdit(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) } }
  return (
    <Two id="types" def={720}>
      <div className="card ct"><h2>상담유형 관리 <span className="r">{rows?.length ?? 0}개</span></h2>
        <div className="tb"><ImportBox kind="types" /><button onClick={() => { setNew(true); setEdit({ code: '', large: '', middle: '', small: '' }) }}>유형 추가</button>
          <input type="text" placeholder="코드·분류 검색" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="tw"><table className="lt"><thead><tr><th>소분류 코드</th><th>대분류</th><th>중분류</th><th>소분류</th><th>지식</th></tr></thead>
          <tbody>{list.map((t) => <tr key={t.code} data-click onClick={() => { setNew(false); setEdit(t) }} className={edit?.code === t.code ? 'sel' : ''}><td className="n">{t.code}</td><td>{t.large}</td><td>{t.middle}</td><td>{t.small}</td><td className={t.kmsCount ? '' : 'mute'}>{t.kmsCount}</td></tr>)}</tbody></table></div>
      </div>
      <div className="card"><h2>상담유형 편집</h2>
        {edit ? <div className="fld2" style={{ gridTemplateColumns: '90px minmax(0,1fr)' }}>
          <label>소분류 코드</label><input type="text" value={edit.code} disabled={!isNew} onChange={(e) => setEdit({ ...edit, code: e.target.value })} />
          <label>대분류</label><input type="text" value={edit.large} onChange={(e) => setEdit({ ...edit, large: e.target.value })} />
          <label>중분류</label><input type="text" value={edit.middle} onChange={(e) => setEdit({ ...edit, middle: e.target.value })} />
          <label>소분류</label><input type="text" value={edit.small} onChange={(e) => setEdit({ ...edit, small: e.target.value })} />
        </div> : <p className="empty">유형을 고르거나 새로 추가하세요.</p>}
        {edit && me.features.includes('km') && <div className="row"><button className="pri" onClick={save}>저장 후 재학습</button>{!isNew && <button onClick={del}>삭제</button>}<button onClick={() => setEdit(null)}>취소</button></div>}
        {msg && <p className="note">{msg}</p>}
      </div>
    </Two>
  )
}
