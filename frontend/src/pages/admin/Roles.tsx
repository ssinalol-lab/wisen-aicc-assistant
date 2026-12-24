import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { HIc, Ic, type IcName } from '../../components/Ic'

const FEAT_IC: Record<string, IcName> = { console: 'headset', allqa: 'clip', review: 'checks', rubric: 'sliders', coach: 'star', km: 'book', sys: 'link', users: 'users' }

/** 통합 어드민 · 역할 권한: 역할 × 기능 표에서 체크로 바꾼다. */
export default function Roles() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['admin-roles'], queryFn: () => api('/admin/roles') })
  const [m, setM] = useState<Record<string, string[]>>({}), [msg, setMsg] = useState('')
  useEffect(() => { if (data) setM(Object.fromEntries(data.roles.map((r: any) => [r.role, r.features]))) }, [data])
  if (!data) return <div className="page"><p className="empty">불러오는 중…</p></div>
  const toggle = (role: string, f: string) => setM({ ...m, [role]: m[role].includes(f) ? m[role].filter((x) => x !== f) : [...m[role], f] })
  const dirty = (role: string) => { const r = data.roles.find((x: any) => x.role === role); return [...r.features].sort().join() !== [...(m[role] || [])].sort().join() }
  const save = async (role: string) => {
    try { await api(`/admin/roles/${role}`, { method: 'PUT', json: { features: m[role] } }); setMsg('권한을 저장했습니다. 해당 역할 사용자에게 바로 적용됩니다.'); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) }
  }
  return (
    <div className="page rolep">
      <div className="card"><h2 className="c-vio"><HIc n="lock" />역할별 기능 권한 <span className="r"><span className="badge">변경 시 감사 로그 기록</span></span></h2>
        <table className="lt roles"><thead><tr><th>기능</th>{data.roles.map((r: any) => <th key={r.role}>{r.name}</th>)}</tr></thead>
          <tbody>{data.features.map((f: any) => <tr key={f.code}><td title={f.code}><span className="fn"><Ic n={FEAT_IC[f.code] || 'grid'} /><b>{f.name}</b></span></td>
            {data.roles.map((r: any) => <td key={r.role} className={r.features.includes(f.code) !== !!m[r.role]?.includes(f.code) ? 'chg' : ''}><input type="checkbox" aria-label={`${r.name} ${f.name}`} checked={!!m[r.role]?.includes(f.code)} disabled={r.role === 'admin' && f.code === 'users'} onChange={() => toggle(r.role, f.code)} /></td>)}</tr>)}
          </tbody></table>
      </div>
      <div className="card"><h2><HIc n="users" />역할별 저장</h2>
        <ul className="rsv">{data.roles.map((r: any) => <li key={r.role} className={dirty(r.role) ? 'chg' : ''}><span><b>{r.name}</b><small>{r.users}명 · 기능 {m[r.role]?.length ?? 0}개</small></span>
          <button className={'sm ' + (dirty(r.role) ? 'pri' : '')} disabled={!dirty(r.role)} onClick={() => save(r.role)}>{dirty(r.role) ? '권한 저장' : '저장됨'}</button></li>)}</ul>
        {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
        <p className="note">팀장의 코칭·QA 조회는 자기 팀 상담사로 한정됩니다. 전체 관리자의 사용자·권한 관리는 잠금 방지를 위해 뺄 수 없습니다.</p>
      </div>
    </div>
  )
}
