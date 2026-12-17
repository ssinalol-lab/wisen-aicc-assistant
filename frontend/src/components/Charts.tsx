import { useId, useState } from 'react'
import { md } from '../lib/qa'

/** 데모 lineChart(): 일자별 평균 점수 꺾은선 + 합격선 + 끝점 라벨. 첫 계열은 그라데이션 영역, 마우스를 올리면 그 날의 값을 모두 보여 줍니다. */
export function LineChart({ days, series, lo, hi = 100, refLine }: { days: string[]; series: { n: string; c: string; v: (number | null)[] }[]; lo?: number; hi?: number; refLine?: number }) {
  const [hv, setHv] = useState<number | null>(null)
  const W = 860, H = 260, L = 34, R = 120, T = 14, B = 26
  const all = series.flatMap((s) => s.v.filter((v): v is number => v != null)).concat(refLine != null ? [refLine] : [])
  const lo2 = lo ?? Math.max(0, Math.min(hi - 10, Math.floor(((all.length ? Math.min(...all) : 60) - 3) / 5) * 5))
  const step = hi - lo2 <= 30 ? 5 : 10
  const x = (i: number) => L + (W - L - R) * (days.length < 2 ? 0.5 : i / (days.length - 1))
  const y = (v: number) => T + (H - T - B) * (1 - (Math.max(lo2, Math.min(hi, v)) - lo2) / (hi - lo2))
  const grid = []; for (let v = lo2; v <= hi; v += step) grid.push(v)
  const labs: { x: number; y: number; t: string; c: string }[] = []
  const uid = useId().replace(/:/g, '')
  const lines = series.map((s, si) => {
    const pts = s.v.map((v, i) => (v == null ? null : [x(i), y(v), v, i] as [number, number, number, number])).filter(Boolean) as [number, number, number, number][]
    if (!pts.length) return null
    const l = pts[pts.length - 1]; labs.push({ x: l[0] + 10, y: l[1] + 4, t: `${s.n} ${l[2]}`, c: s.c })
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join(' ')
    return <g key={s.n}>
      {si === 0 && pts.length > 1 && <path d={`${d} L${pts[pts.length - 1][0]} ${H - B} L${pts[0][0]} ${H - B} Z`} fill={`url(#ar${uid})`} />}
      <path d={d} className={'ln ' + s.c} />
      {pts.map((p) => <g className="pt" key={p[3]}><circle cx={p[0]} cy={p[1]} r={hv === p[3] ? 5.5 : 4} className={'dot ' + s.c} /><title>{`${s.n} ${md(days[p[3]])}: ${p[2]}점`}</title></g>)}</g>
  })
  labs.sort((a, b) => a.y - b.y); for (let i = 1; i < labs.length; i++) if (labs[i].y - labs[i - 1].y < 16) labs[i].y = labs[i - 1].y + 16
  if (!days.length) return <p className="empty">아직 평가된 통화가 없습니다.</p>
  const tipX = hv != null ? x(hv) : 0
  return (
    <div className="lcw">
      <svg viewBox={`0 0 ${W} ${H}`} className="lc" role="img" aria-label="일자별 평균 점수" onMouseLeave={() => setHv(null)}>
        <defs><linearGradient id={`ar${uid}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#08806d" stopOpacity=".2" /><stop offset="1" stopColor="#08806d" stopOpacity="0" /></linearGradient></defs>
        {grid.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="gl" /><text x={L - 6} y={y(v) + 4} className="ax" textAnchor="end">{v}</text></g>)}
        {refLine != null && <><line x1={L} x2={W - R} y1={y(refLine)} y2={y(refLine)} className="rf" /><text x={L + 6} y={y(refLine) - 6} className="ax rft">합격선 {refLine}</text></>}
        {days.map((d, i) => <text key={d} x={x(i)} y={H - 6} className="ax" textAnchor="middle">{md(d)}</text>)}
        {hv != null && <line x1={tipX} x2={tipX} y1={T} y2={H - B} className="hvl" />}
        {lines}
        {labs.map((l) => <text key={l.t} x={l.x} y={l.y} className={'dl ' + l.c}>{l.t}</text>)}
        {days.map((d, i) => <rect key={d} x={x(i) - (W - L - R) / Math.max(1, days.length - 1) / 2} y={T} width={(W - L - R) / Math.max(1, days.length - 1)} height={H - T - B} fill="transparent" onMouseEnter={() => setHv(i)} />)}
      </svg>
      {hv != null && <div className="lct" style={{ left: `${100 * tipX / W}%` }}><b>{md(days[hv])}</b>{series.map((s) => s.v[hv] != null && <span key={s.n}><i className={s.c} />{s.n}<em>{s.v[hv]}</em></span>)}</div>}
    </div>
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
