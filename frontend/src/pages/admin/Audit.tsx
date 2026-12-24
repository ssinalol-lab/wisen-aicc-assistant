import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { Av, Chips, HeadActions } from '../../components/Ui'
import { HIc } from '../../components/Ic'

const TG: Record<string, string> = { kms: '지식', types: '상담유형', feedback: '추천 피드백', search: '검색 설정', qa: 'QA', rubric: '평가기준', coaching: '코칭', user: '사용자', role: '권한', call: '통화', scenario: '시나리오' }

/** 통합 어드민 · 감사 로그: 누가 언제 무엇을 바꿨는지. */
export default function Audit() {
  const [target, setTarget] = useState(''), [q, setQ] = useState('')
  const { data: rows } = useQuery({ queryKey: ['audit', target], queryFn: () => api<any[]>(`/audit-logs?target=${target}`) })
  const { data: users } = useQuery({ queryKey: ['admin-users'], queryFn: () => api<any[]>('/admin/users').catch(() => []) })
  const name = (id: string) => users?.find((u) => u.id === id)?.name || id
  const list = (rows || []).filter((r) => !q || (r.message + r.actor + name(r.actor)).includes(q))
  const tc: Record<string, string> = { kms: 'p', types: 'p', feedback: 'p', search: 'p', qa: 'g', rubric: 'v', coaching: 'g', user: 'w', role: 'v', call: '', scenario: 'p' }
  return (
    <>
      <HeadActions><input type="search" className="memo" placeholder="내용·사용자 검색" value={q} onChange={(e) => setQ(e.target.value)} /></HeadActions>
      <div className="page">
        <div className="card">
          <h2 className="c-none"><HIc n="clock" />감사 로그 <span className="sub">최근 {list.length}건</span><span className="r"><Chips value={target} onChange={setTarget} options={[['', '전체'], ...Object.entries(TG)] as [string, string][]} /></span></h2>
          <div className="tw" style={{ maxHeight: 'calc(100vh - 300px)' }}><table className="lt"><thead><tr><th style={{ width: 190 }}>일시</th><th style={{ width: 200 }}>사용자</th><th style={{ width: 120 }}>대상</th><th>내용</th></tr></thead>
            <tbody>{list.map((r) => <tr key={r.id}><td className="mute" style={{ whiteSpace: 'nowrap' }}>{new Date(r.at).toLocaleString('ko-KR')}</td><td><Av name={name(r.actor)} /><b>{name(r.actor)}</b> <span className="mute" style={{ fontSize: 12 }}>{r.actor}</span></td>
              <td><span className={'badge ' + (tc[r.target] ?? '')}>{TG[r.target] || r.target}</span></td><td>{r.message}</td></tr>)}</tbody></table></div>
          <p className="note">운영에서는 개인정보 열람·다운로드 이력까지 같은 형식으로 남기고 보존 기간 정책을 적용합니다.</p>
        </div>
      </div>
    </>
  )
}
