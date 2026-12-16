import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'

const ROLES: [string, string][] = [['agent', '상담사'], ['lead', '팀장'], ['qa', 'QA 담당자'], ['admin', '전체 관리자']]
const blank = { id: '', name: '', team: '', role: 'agent', active: true }

/** 통합 어드민 · 사용자 관리: 등록, 소속·역할 변경, 비활성. */
export default function Users() {
  const qc = useQueryClient()
  const { data: rows } = useQuery({ queryKey: ['admin-users'], queryFn: () => api<any[]>('/admin/users') })
  const [q, setQ] = useState(''), [role, setRole] = useState(''), [edit, setEdit] = useState<any>(null), [isNew, setNew] = useState(false), [msg, setMsg] = useState('')
  const teams = [...new Set((rows || []).map((u) => u.team).filter(Boolean))]
  const list = (rows || []).filter((u) => (!role || u.role === role) && (!q || (u.id + u.name + u.team).includes(q)))
  const save = async () => {
    try {
      const r = await api(isNew ? '/admin/users' : `/admin/users/${edit.id}`, { method: isNew ? 'POST' : 'PUT', json: edit })
      setMsg(isNew ? `${r.name} 님을 등록했습니다` : '저장했습니다'); setNew(false); setEdit(r)
      qc.invalidateQueries({ queryKey: ['admin-users'] }); qc.invalidateQueries({ queryKey: ['accounts'] })
    } catch (e: any) { setMsg(e.message) }
  }
  return (
    <Two id="users" def={720}>
      <div className="card"><h2>사용자 <span className="r">{list.length} / {rows?.length ?? 0}명</span></h2>
        <div className="tb">
          <button className="pri" onClick={() => { setNew(true); setEdit({ ...blank }); setMsg('') }}>사용자 등록</button>
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="역할"><option value="">전체 역할</option>{ROLES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <input type="text" placeholder="사번·이름·소속 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="tw"><table className="lt"><thead><tr><th>사번</th><th>이름</th><th>소속</th><th>역할</th><th>상태</th></tr></thead>
          <tbody>{list.map((u) => <tr key={u.id} data-click className={edit?.id === u.id && !isNew ? 'sel' : ''} onClick={() => { setNew(false); setEdit({ ...u }); setMsg('') }}>
            <td className="n">{u.id}</td><td><b>{u.name}</b></td><td>{u.team}</td><td>{u.roleName}</td><td>{u.active ? <span className="badge g">사용</span> : <span className="badge mute">비활성</span>}</td></tr>)}</tbody></table></div>
      </div>
      <div className="card"><h2>{isNew ? '사용자 등록' : '사용자 정보'}</h2>
        {edit ? <>
          <div className="fld2" style={{ gridTemplateColumns: '90px minmax(0,1fr)' }}>
            <label htmlFor="u-id">사번</label><input id="u-id" type="text" value={edit.id} disabled={!isNew} onChange={(e) => setEdit({ ...edit, id: e.target.value })} placeholder="예: A2001" />
            <label htmlFor="u-name">이름</label><input id="u-name" type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <label htmlFor="u-team">소속</label><input id="u-team" type="text" list="teams" value={edit.team} onChange={(e) => setEdit({ ...edit, team: e.target.value })} />
            <datalist id="teams">{teams.map((t) => <option key={t} value={t} />)}</datalist>
            <label htmlFor="u-role">역할</label><select id="u-role" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>{ROLES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            {!isNew && <><label>상태</label><label><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> 사용 (끄면 로그인·배정에서 빠짐)</label></>}
          </div>
          {!isNew && <p className="note">이 역할의 기능: {(edit.features || []).join(', ') || '없음'} · 기능 구성은 [역할 권한]에서 바꿉니다.</p>}
          <div className="row"><button className="pri" onClick={save}>{isNew ? '등록' : '저장'}</button><button onClick={() => { setEdit(null); setNew(false) }}>취소</button></div>
        </> : <p className="empty">사용자를 고르거나 새로 등록하세요. 운영에서는 SSO(IF-21) 사용자와 사번으로 맞춥니다.</p>}
        {msg && <p className="note">{msg}</p>}
      </div>
    </Two>
  )
}
