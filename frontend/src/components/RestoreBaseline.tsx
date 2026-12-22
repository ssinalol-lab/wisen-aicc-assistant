import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'

type Part = { baseline: number; current: number; added: string[]; changed: string[]; removed: string[]; same: boolean }
type Diff = { kms: Part; types: Part; same: boolean; capturedAt: string }

const n = (p?: Part) => (p ? p.added.length + p.changed.length + p.removed.length : 0)

/**
 * BMT 원본(지식 139건·상담유형 135개)으로 전체 복구. 시연 중 추가·수정·삭제한 지식과 상담유형을 한 번에 되돌린다.
 * 확인 창 대신 두 번 누르기 (3초 안에 다시 누르면 실행).
 */
export default function RestoreBaseline({ onMsg }: { onMsg?: (m: string) => void }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['kms-baseline'], queryFn: () => api<Diff>('/kms/baseline') })
  const [armed, setArmed] = useState(false), [busy, setBusy] = useState(false)
  const k = n(data?.kms), t = n(data?.types)
  const title = data ? `BMT 원본과 다른 것: 지식 ${k}건 (추가 ${data.kms.added.length} · 수정 ${data.kms.changed.length} · 삭제 ${data.kms.removed.length}), 상담유형 ${t}개 (추가 ${data.types.added.length} · 수정 ${data.types.changed.length} · 삭제 ${data.types.removed.length})` : ''
  const run = async () => {
    if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3000); return }
    setArmed(false); setBusy(true)
    try {
      await api('/kms:restore-baseline', { method: 'POST' })
      onMsg?.(`BMT 원본으로 복구했습니다 (지식 ${k}건, 상담유형 ${t}개 되돌림)`)
      qc.invalidateQueries()
    } catch (e: any) { onMsg?.(e.message) } finally { setBusy(false) }
  }
  if (!data) return null
  return data.same
    ? <span className="badge g" title="지식·상담유형이 BMT 원본과 같습니다">BMT 원본 상태</span>
    : <button className={armed ? 'pri' : ''} disabled={busy} title={title} onClick={run}>{busy ? '복구 중…' : armed ? '한 번 더 누르면 복구' : `BMT 원본으로 복구 (${k + t})`}</button>
}
