import type { Rec } from '../lib/types'

export function DocBadges({ d }: { d: Pick<Rec, 'dup' | 'conflict' | 'date' | 'source'> }) {
  return (
    <>
      {d.dup?.length ? <span className="badge w">중복 #{d.dup.join(', #')}</span> : null}
      {d.conflict ? <span className="badge b">상충 · {d.conflict}</span> : null}
      {d.date ? <span className="badge g">기준일 {d.date}</span> : null}
      {d.source && d.source !== '원본' ? <span className="badge">{d.source}</span> : null}
    </>
  )
}

export function StatusBadge({ s }: { s: string }) {
  const t: Record<string, [string, string]> = { auto: ['자동 확정', 'g'], review: ['2차 검수 대상', 'w'], confirmed: ['검수 완료', 'g'], appeal: ['이의제기', 'b'] }
  const [n, c] = t[s] || [s, '']
  return <span className={`badge ${c}`}>{n}</span>
}
