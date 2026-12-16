import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'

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
    <div className="page">
      <div className="card"><h2 className="c-vio">역할별 기능 권한 <span className="r"><span className="badge">변경 시 감사 로그 기록</span></span></h2>
        <div className="tw" style={{ maxHeight: 'none' }}><table className="lt roles"><thead><tr><th>기능</th>{data.roles.map((r: any) => <th key={r.role} style={{ textAlign: 'center' }}>{r.name}<br /><span className="mute" style={{ fontWeight: 400 }}>{r.users}명</span></th>)}</tr></thead>
          <tbody>{data.features.map((f: any) => <tr key={f.code}><td><b>{f.name}</b> <span className="mute">{f.code}</span></td>
            {data.roles.map((r: any) => <td key={r.role} style={{ textAlign: 'center' }}><input type="checkbox" aria-label={`${r.name} ${f.name}`} checked={!!m[r.role]?.includes(f.code)} disabled={r.role === 'admin' && f.code === 'users'} onChange={() => toggle(r.role, f.code)} /></td>)}</tr>)}
            <tr><td />{data.roles.map((r: any) => <td key={r.role} style={{ textAlign: 'center' }}><button className={'sm ' + (dirty(r.role) ? 'pri' : '')} disabled={!dirty(r.role)} onClick={() => save(r.role)}>{dirty(r.role) ? '권한 저장' : '저장됨'}</button></td>)}</tr>
          </tbody></table></div>
        <p className="note">팀장의 코칭·QA 조회는 자기 팀 상담사로 한정됩니다. 전체 관리자의 사용자·권한 관리는 잠금 방지를 위해 뺄 수 없습니다.</p>
        {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
      </div>
    </div>
  )
}
