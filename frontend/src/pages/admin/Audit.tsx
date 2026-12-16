import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'

const TG: Record<string, string> = { kms: '지식', types: '상담유형', feedback: '추천 피드백', search: '검색 설정', qa: 'QA', rubric: '평가기준', coaching: '코칭', user: '사용자', role: '권한', call: '통화' }

/** 통합 어드민 · 감사 로그: 누가 언제 무엇을 바꿨는지. */
export default function Audit() {
  const [target, setTarget] = useState(''), [q, setQ] = useState('')
  const { data: rows } = useQuery({ queryKey: ['audit', target], queryFn: () => api<any[]>(`/audit-logs?target=${target}`) })
  const { data: users } = useQuery({ queryKey: ['admin-users'], queryFn: () => api<any[]>('/admin/users').catch(() => []) })
  const name = (id: string) => users?.find((u) => u.id === id)?.name || id
  const list = (rows || []).filter((r) => !q || (r.message + r.actor + name(r.actor)).includes(q))
  return (
    <div className="page">
      <div className="card"><h2>감사 로그 <span className="r">최근 {list.length}건</span></h2>
        <div className="tb">
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="대상"><option value="">전체 대상</option>{Object.entries(TG).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <input type="text" placeholder="내용·사용자 검색" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="tw"><table className="lt"><thead><tr><th>일시</th><th>사용자</th><th>대상</th><th>내용</th></tr></thead>
          <tbody>{list.map((r) => <tr key={r.id}><td style={{ whiteSpace: 'nowrap' }}>{new Date(r.at).toLocaleString('ko-KR')}</td><td>{name(r.actor)} <span className="mute">{r.actor}</span></td><td>{TG[r.target] || r.target}</td><td>{r.message}</td></tr>)}</tbody></table></div>
        <p className="note">운영에서는 개인정보 열람·다운로드 이력까지 같은 형식으로 남기고 보존 기간 정책을 적용합니다.</p>
      </div>
    </div>
  )
}
