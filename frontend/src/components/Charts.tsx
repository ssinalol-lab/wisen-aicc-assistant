import { md } from '../lib/qa'

/** 데모 lineChart(): 일자별 평균 점수 꺾은선 + 합격선 + 끝점 라벨. */
export function LineChart({ days, series, lo = 60, hi = 100, refLine }: { days: string[]; series: { n: string; c: string; v: (number | null)[] }[]; lo?: number; hi?: number; refLine?: number }) {
  const W = 860, H = 250, L = 34, R = 120, T = 14, B = 26
  const x = (i: number) => L + (W - L - R) * (days.length < 2 ? 0.5 : i / (days.length - 1))
  const y = (v: number) => T + (H - T - B) * (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo))
  const grid = []; for (let v = lo; v <= hi; v += 10) grid.push(v)
  const labs: { x: number; y: number; t: string }[] = []
  const lines = series.map((s) => {
    const pts = s.v.map((v, i) => (v == null ? null : [x(i), y(v), v, i] as [number, number, number, number])).filter(Boolean) as [number, number, number, number][]
    if (!pts.length) return null
    const l = pts[pts.length - 1]; labs.push({ x: l[0] + 10, y: l[1] + 4, t: `${s.n} ${l[2]}` })
    return <g key={s.n}><polyline points={pts.map((p) => p[0] + ',' + p[1]).join(' ')} className={'ln ' + s.c} />
      {pts.map((p) => <g className="pt" key={p[3]}><circle cx={p[0]} cy={p[1]} r={12} fill="transparent" /><circle cx={p[0]} cy={p[1]} r={4} className={'dot ' + s.c} /><title>{`${s.n} ${md(days[p[3]])}: ${p[2]}점`}</title></g>)}</g>
  })
  labs.sort((a, b) => a.y - b.y); for (let i = 1; i < labs.length; i++) if (labs[i].y - labs[i - 1].y < 16) labs[i].y = labs[i - 1].y + 16
  if (!days.length) return <p className="empty">아직 평가된 통화가 없습니다.</p>
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="lc" role="img" aria-label="일자별 평균 점수">
      {grid.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="gl" /><text x={L - 6} y={y(v) + 4} className="ax" textAnchor="end">{v}</text></g>)}
      {refLine != null && <><line x1={L} x2={W - R} y1={y(refLine)} y2={y(refLine)} className="rf" /><text x={W - R - 4} y={y(refLine) + 14} className="ax" textAnchor="end">합격선 {refLine}</text></>}
      {days.map((d, i) => <text key={d} x={x(i)} y={H - 6} className="ax" textAnchor="middle">{md(d)}</text>)}
      {lines}
      {labs.map((l) => <text key={l.t} x={l.x} y={l.y} className="dl">{l.t}</text>)}
    </svg>
  )
}

/** 데모 hbars(): 가로 막대. t = 비교값(세로 눈금), mark = 기준선. */
export function HBars({ rows, max, fmt = (v) => String(v), mark }: { rows: { k: string; v: number; t?: number | null }[]; max?: number | null; fmt?: (v: number) => string; mark?: number }) {
  const mx = max || Math.max(1, ...rows.map((r) => r.v))
  if (!rows.length) return <p className="empty">아직 없음</p>
  return (
    <div className="hb">{rows.map((r) => (
      <div className="hbr" key={r.k} title={`${r.k}: ${fmt(r.v)}${r.t != null ? ` (비교 ${fmt(r.t)})` : ''}`}>
        <span className="hbk">{r.k}</span>
        <span className="hbt"><i style={{ width: `${Math.max(1, 100 * r.v / mx)}%` }} />{r.t != null && <b className="tk" style={{ left: `${100 * r.t / mx}%` }} />}{mark != null && <b className="mk" style={{ left: `${100 * mark / mx}%` }} />}</span>
        <span className="hbv">{fmt(r.v)}</span>
      </div>))}</div>
  )
}

export function Kpi({ v, l, c, sub }: { v: string | number; l: string; c?: string; sub?: string }) {
  return <div className="kp"><b className={c || ''}>{v}</b><span>{l}</span>{sub && <small>{sub}</small>}</div>
}
