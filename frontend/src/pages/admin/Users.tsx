import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import { Av, Chips, HeadActions, Stats } from '../../components/Ui'
import { HIc, Ic } from '../../components/Ic'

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
  const all = rows || []
  const rc: Record<string, string> = { agent: '', lead: 'p', qa: 'v', admin: 'k' }
  return (
    <>
      <HeadActions><input type="search" className="memo" placeholder="사번·이름·소속 검색" value={q} onChange={(e) => setQ(e.target.value)} /><button className="pri" onClick={() => { setNew(true); setEdit({ ...blank }); setMsg('') }}><Ic n="plus" />사용자 등록</button></HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['전체 사용자', all.length, '', '#08806d'], ['상담사', all.filter((u) => u.role === 'agent').length, ` ${teams.length}개 팀`, '#0196ff'], ['팀장·QA·관리자', all.filter((u) => u.role !== 'agent').length, '', '#0ba5ec'], ['비활성', all.filter((u) => !u.active).length, '', '#f79009']]} />
      </div>
      <Two id="users2" def={1000} min={560} max={1400}>
        <div className="card">
          <h2 className="c-none"><HIc n="users" />사용자 목록 <span className="sub">{list.length} / {all.length}명</span><span className="r"><Chips value={role} onChange={setRole} options={[['', '전체'], ...ROLES]} /></span></h2>
          <div className="tw"><table className="lt"><thead><tr><th>이름</th><th>사번</th><th>소속</th><th>역할</th><th>상태</th></tr></thead>
            <tbody>{list.map((u) => <tr key={u.id} data-click className={edit?.id === u.id && !isNew ? 'sel' : ''} onClick={() => { setNew(false); setEdit({ ...u }); setMsg('') }}>
              <td><Av name={u.name} /><b>{u.name}</b></td><td className="mute">{u.id}</td><td>{u.team}</td><td><span className={'badge ' + rc[u.role]}>{u.roleName}</span></td>
              <td>{u.active ? <span className="st on">사용</span> : <span className="st">비활성</span>}</td></tr>)}</tbody></table></div>
        </div>
        <div className="card">
          <h2 className="c-vio"><HIc n="user" />{isNew ? '사용자 등록' : '사용자 정보'} {edit && !isNew && <span className="r">{edit.id}</span>}</h2>
          {edit ? <div className="form">
            {!isNew && <div className="cust"><span className="av">{edit.name?.[0]}</span><div><b>{edit.name}</b><small>{edit.team} · {ROLES.find(([k]) => k === edit.role)?.[1]}</small></div></div>}
            <div className="g2">
              <label><span>사번</span><input type="text" value={edit.id} disabled={!isNew} onChange={(e) => setEdit({ ...edit, id: e.target.value })} placeholder="예: A2001" /></label>
              <label><span>이름</span><input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            </div>
            <div className="g2">
              <label><span>소속</span><input type="text" list="teams" value={edit.team} onChange={(e) => setEdit({ ...edit, team: e.target.value })} /></label>
              <label><span>역할</span><select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>{ROLES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            </div>
            <datalist id="teams">{teams.map((t) => <option key={t} value={t} />)}</datalist>
            {!isNew && <label className="crit ok"><div><b>사용</b><small>끄면 로그인·배정에서 빠집니다</small></div><input type="checkbox" className="sw" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /></label>}
            {!isNew && <div className="kwg"><div><em>이 역할의 기능</em>{(edit.features || []).map((f: string) => <span key={f} className="chip">{f}</span>)}{!(edit.features || []).length && <span className="mute">없음</span>}</div></div>}
            <div className="row end"><span className="note" style={{ flex: 1 }}>기능 구성은 [역할 권한]에서 바꿉니다.</span><button onClick={() => { setEdit(null); setNew(false) }}>취소</button><button className="pri" onClick={save}>{isNew ? '등록' : '저장'}</button></div>
          </div> : <p className="empty">사용자를 고르거나 새로 등록하세요. 운영에서는 SSO(IF-21) 사용자와 사번으로 맞춥니다.</p>}
          {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
        </div>
      </Two>
    </>
  )
}
