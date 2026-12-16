import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { coachData, grade, md, nowStr, rng, short, type QRow, type Rub } from '../lib/qa'

/** 데모 coachHTML(): 규칙 엔진이 쓰는 오늘의 코칭. 같은 상담사·날짜·생성 시각이면 같은 문구. */
export function CoachView({ agId, agName, rows, rub, stamp }: { agId: string; agName: string; rows: QRow[]; rub?: Rub; stamp: string }) {
  const c = coachData(agId, rows, rub)
  const [kms, setKms] = useState<number | null>(null)
  const w0 = c?.weak[0], ex = w0 ? w0.miss[w0.miss.length - 1] : undefined
  const { data: exD } = useQuery({ enabled: !!ex && !!ex.x.ev?.length, queryKey: ['qa-detail', ex?.r.id], queryFn: () => api(`/qa/results/${ex!.r.id}`) })
  if (!c) return <p className="empty">아직 평가된 통화가 없습니다.</p>
  const R = rng(agId + c.today + (stamp || '')), pick = <T,>(a: T[]) => a[Math.floor(R() * a.length)]
  const d = c.avgT != null && c.avgP != null ? Math.round(10 * (c.avgT - c.avgP)) / 10 : null
  const ln = ex && ex.x.ev?.length && exD ? exD.lines[ex.x.ev[0]] : null
  const p1 = pick(['최근', '이번 주']), p2 = pick(['지금 흐름을 유지해 주세요.', '오늘도 같은 리듬으로 가면 됩니다.']), p3 = pick(['고객 신뢰를 만드는 부분이니 계속 유지해 주세요.', '팀 평균보다 안정적입니다.', '이 부분은 그대로 가져가면 됩니다.'])
  const goals: string[] = []
  if (w0) goals.push(`오늘 통화 모두에서 “${short(w0.I.n)}” 이행`)
  goals.push(`평균 ${Math.min(100, Math.max(c.th.A, Math.ceil((c.avgA || 0) / 5) * 5))}점 이상`)
  if (c.review) goals.push(`2차 검수 대상 ${c.review}건 → 0건`)
  const w1 = c.weak[1]
  return (
    <div className="coach">
      <p className="hl1">{agName}님, 최근 {c.days.length}영업일 {c.rs.length}건 평균 <b>{c.avgA}점</b>({grade(c.avgA || 0, c.th)}등급)입니다.
        {d != null && <> 오늘({md(c.today)}) {c.T.length}건은 평균 {c.avgT}점으로 이전보다 <b className={d >= 0 ? 'g' : 'b'}>{d >= 0 ? '+' : ''}{d}점</b>.</>}</p>
      {w0 ? <div className="focus">
        <div><b className="t">오늘 집중할 한 가지 · {w0.I.n}</b> <span className="mute">이행률 {Math.round(w0.pct * 100)}%</span></div>
        <p className="cl" style={{ margin: '4px 0' }}>{p1} {c.rs.length}건 중 {w0.miss.length}건에서 {w0.miss[0]?.x.why || '감점'} 판정이 나왔습니다.{w0.I.crit ? ' 중대 항목이라 감점되면 2차 검수로 넘어갑니다.' : ''}</p>
        {ex && <div className="ex">{md(ex.r.date)} {ex.r.time} · {ex.r.title} — {ln ? `상담사: “${ln.t}”` : ex.x.why}</div>}
        <div className="say"><b>이렇게 말해 보세요</b> {w0.I.tip}</div>
      </div> : <div className="focus"><b className="t">모든 항목 이행률이 92% 이상입니다.</b><p className="cl" style={{ margin: '4px 0' }}>{p2}</p></div>}
      {w1 && <><div className="lab">함께 챙길 점</div><p className="cl" style={{ margin: '2px 0' }}>{w1.I.n} (이행률 {Math.round(w1.pct * 100)}%) — {w1.I.tip}</p></>}
      {c.strong && <><div className="lab">잘하고 있는 점</div><p className="cl" style={{ margin: '2px 0' }}>{c.strong.I.n} 이행률 {Math.round(c.strong.pct * 100)}%. {p3}</p></>}
      {c.docs.length > 0 && <><div className="lab">오늘 다시 볼 지식</div><ul>{c.docs.map((x) => <li key={x.n}><button className="kms" onClick={() => setKms(x.n)}>KMS #{x.n} {x.t}</button> <span className="mute">감점 {x.c}건</span></li>)}</ul></>}
      <div className="lab">오늘 목표</div><ul>{goals.map((g) => <li key={g}>{g}</li>)}</ul>
      <p className="note">규칙 엔진 코칭 · 근거 AI QA {c.rs.length}건 · {stamp || nowStr()} 생성. sLLM 이 연결되면 같은 형식으로 sLLM 이 작성합니다.</p>
      {kms != null && <KmsDialog n={kms} onClose={() => setKms(null)} />}
    </div>
  )
}

export function KmsDialog({ n, onClose }: { n: number; onClose: () => void }) {
  const { data: d } = useQuery({ queryKey: ['kms', n], queryFn: () => api(`/kms/${n}`) })
  return (
    <dialog open style={{ position: 'fixed', inset: 0, margin: 'auto', zIndex: 50 }}>
      <h2>KMS #{n} {d?.title}</h2>
      <p className="note" style={{ marginTop: 0 }}>{d?.path} {d?.channel ? '· ' + d.channel : ''}</p>
      <pre style={{ whiteSpace: 'pre-wrap', font: 'inherit' }}>{d?.answer || '불러오는 중…'}</pre>
      <div className="row"><button className="pri" onClick={onClose}>닫기</button></div>
    </dialog>
  )
}
