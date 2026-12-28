import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { compact } from './lib'

/* 차트 규칙: 축은 하나, 단위가 다르면 그래프를 나눈다. 색은 항목 순서로 고정, 상태색(주황·빨강)은 계열에 쓰지 않는다. */
export type Series = { name: string; values: (number | null)[]; color?: string }
export const color = (i: number) => i < 7 ? `var(--c${i + 1})` : 'var(--c0)'
type Tip = { x: number; y: number; title: string; rows: { name: string; value: string; color?: string }[]; foot?: string }

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null), [w, set] = useState(0)
  useLayoutEffect(() => { const el = ref.current; if (!el) return; set(el.clientWidth); const o = new ResizeObserver(() => set(el.clientWidth)); o.observe(el); return () => o.disconnect() }, [])
  return [ref, w]
}
function TipBox({ tip }: { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null), [p, set] = useState({ x: -999, y: 0 })
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); set({ x: tip.x + 14 + r.width > innerWidth - 8 ? tip.x - r.width - 14 : tip.x + 14, y: Math.max(8, Math.min(tip.y - r.height / 2, innerHeight - r.height - 8)) }) }, [tip])
  return createPortal(<div ref={ref} className="tip" style={{ left: p.x, top: p.y }}><b>{tip.title}</b>{tip.rows.map((r, i) => <div key={i}>{r.color && <i style={{ background: r.color }} />}<strong>{r.value}</strong><span>{r.name}</span></div>)}{tip.foot && <em>{tip.foot}</em>}</div>, document.body)
}
export const Legend = ({ items }: { items: { name: string; color: string }[] }) => items.length < 2 ? null : <div className="legend">{items.map(i => <span key={i.name}><i style={{ background: i.color }} />{i.name}</span>)}</div>

export function ticks(max: number, unit: string, min = 0): number[] {
  if (unit === '%' && max > 60 && max <= 100 && min === 0) return [0, 25, 50, 75, 100]
  const span = Math.max(max - min, unit === '건' || unit === '초' ? 4 : .01), raw = span / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw && (!['건', '초'].includes(unit) || k % 1 === 0)) ?? 10 * p
  const out = []; for (let v = Math.floor(min / step) * step; v < max + step * .999; v += step) out.push(+v.toFixed(6)); return out
}
type XY = { labels: string[]; series: Series[]; unit: string; height?: number; format(v: number | null, s: number): string; onPick?(i: number, s: number | null, e: React.MouseEvent): void; target?: { value: number; name: string } | null; prev?: (number | null)[] | null; label?: string }

/** 선·세로 막대·누적 막대 */
export function XYChart({ kind, labels, series, unit, height = 230, format, onPick, target, prev, label }: XY & { kind: 'line' | 'bar' | 'stack' }) {
  const [box, w] = useWidth<HTMLDivElement>(), [hot, setHot] = useState<{ i: number; tip: Tip } | null>(null), id = useId()
  const n = labels.length, all = kind === 'stack' ? labels.map((_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0)) : [...series.flatMap(s => s.values), ...(prev ?? [])].filter((v): v is number => v != null)
  const top = Math.max(...all, target?.value ?? 0, 0), low = Math.min(...all, target?.value ?? Infinity)
  // 선 그래프의 비율·점수는 0부터 그리면 변화가 안 보여 아래를 자른다 (막대는 늘 0부터)
  const cut = kind === 'line' && (unit === '%' || unit === '점') && low > (unit === '%' ? 40 : 2) ? low - (top - low) * .3 - .01 : 0
  const cap = unit === '%' ? 100 : unit === '점' ? 5 : Infinity, ts = ticks(top || 1, unit, cut).filter(t => t <= cap || top > cap), y0 = ts[0], y1 = Math.max(ts[ts.length - 1], top)
  const L = Math.max(34, ...ts.map(t => compact(t, unit).length * 7 + 12)), R = target ? 14 : 12, T = 12, B = 26, W = Math.max(0, w - L - R), H = height - T - B
  const y = (v: number) => T + H - (v - y0) / (y1 - y0 || 1) * H, band = W / Math.max(n, 1), x = (i: number) => L + band * (i + .5)
  const every = Math.max(1, Math.ceil(n * (Math.max(...labels.map(l => l.length), 1) * 7.2 + 12) / Math.max(W, 1)))
  const bars = kind === 'bar' ? series.length : 1, bw = Math.max(1.5, Math.min(24, (band * .72 - 2 * (bars - 1)) / bars)), radius = Math.min(4, bw / 2)
  const show = (i: number, cx: number, cy: number) => setHot({ i, tip: { x: cx, y: cy, title: labels[i], rows: [...series.map((s, k) => ({ name: s.name, value: format(s.values[i], k), color: s.color ?? color(k) })), ...(prev ? [{ name: '이전 기간', value: format(prev[i] ?? null, 0), color: 'var(--c0)' }] : []), ...(target ? [{ name: target.name, value: format(target.value, 0) }] : [])], foot: onPick ? '누르면 자세히 볼 수 있습니다' : undefined } })
  const move = (e: React.MouseEvent) => { const r = box.current!.getBoundingClientRect(), i = Math.floor((e.clientX - r.left - L) / band); i >= 0 && i < n ? show(i, e.clientX, e.clientY) : setHot(null) }
  const col = (cx: number, a: number, b: number, round: boolean) => { const t = Math.min(a, b), h = Math.abs(a - b); if (h < .5) return ''; const r = round ? Math.min(radius, h) : 0; return `M${cx - bw / 2},${t + h}V${t + r}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}V${t + h}z` }
  return <div ref={box} className="chart" onMouseLeave={() => setHot(null)}>
    {w > 0 && <svg width={w} height={height} role="img" aria-label={label ?? series.map(s => s.name).join(', ')} onMouseMove={move} onClick={e => { if (onPick && hot) onPick(hot.i, null, e) }} style={{ cursor: onPick ? 'pointer' : 'default' }}>
      {ts.map(t => <g key={t}><line x1={L} x2={w - R} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 8} y={y(t) + 4} textAnchor="end">{compact(t, unit)}</text></g>)}
      {hot && (kind === 'line' ? <line x1={x(hot.i)} x2={x(hot.i)} y1={T} y2={T + H} className="cross" /> : <rect x={L + band * hot.i} y={T} width={band} height={H} className="hover" />)}
      {kind === 'line' ? <g>{series.length === 1 && cut === 0 && <path className="ar" d={area(series[0].values, x, y, y(y0))} fill={series[0].color ?? color(0)} opacity=".1" />}
        {prev && <path d={path(prev, x, y)} fill="none" stroke="var(--c0)" strokeWidth="2" />}
        {series.map((s, k) => <path key={k} className="ln" pathLength={1} d={path(s.values, x, y)} fill="none" stroke={s.color ?? color(k)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
        {series.map((s, k) => { const only = n === 1 ? 0 : hot?.i; return only != null && s.values[only] != null && <circle key={k} cx={x(only)} cy={y(s.values[only]!)} r="4.5" fill={s.color ?? color(k)} stroke="var(--card)" strokeWidth="2" /> })}</g>
        : kind === 'stack' ? labels.map((_, i) => { let acc = 0; const last = series.reduce((a, s, k) => (s.values[i] ? k : a), -1); return <g key={i} className="col" style={{ '--i': i } as never}>{series.map((s, k) => { const v = s.values[i] ?? 0; if (!v) return null; const a = y(acc), b = y(acc + v); acc += v; return <path key={k} d={col(x(i), a - (k ? 2 : 0), Math.min(b, a - (k ? 2 : 0)), k === last)} fill={s.color ?? color(k)} /> })}</g> })
          : labels.map((_, i) => <g key={i} className="col" style={{ '--i': i } as never}>{series.map((s, k) => s.values[i] != null && <path key={k} d={col(x(i) + (k - (bars - 1) / 2) * (bw + 2), y(y0), y(s.values[i]!), true)} fill={s.color ?? color(k)} />)}{prev?.[i] != null && series.length === 1 && <line x1={x(i) - bw / 2 - 3} x2={x(i) + bw / 2 + 3} y1={y(prev[i]!)} y2={y(prev[i]!)} stroke="var(--mute)" strokeWidth="2" />}</g>)}
      {target && target.value >= y0 && <g><line x1={L} x2={w - R} y1={y(target.value)} y2={y(target.value)} className="target" /><text x={w - R} y={y(target.value) - 5} textAnchor="end" className="halo">{target.name} {compact(target.value, unit)}</text></g>}
      {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={height - 8} textAnchor="middle">{l}</text>)}
    </svg>}
    {hot && <TipBox tip={hot.tip} />}<span hidden id={id} />
  </div>
}
const path = (v: (number | null)[], x: (i: number) => number, y: (v: number) => number) => { let d = '', pen = false; v.forEach((a, i) => { if (a == null) { pen = false; return } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(a).toFixed(1)}`; pen = true }); return d }
const area = (v: (number | null)[], x: (i: number) => number, y: (v: number) => number, base: number) => { const p = v.map((a, i) => [i, a] as const).filter(a => a[1] != null); return p.length < 2 ? '' : `M${x(p[0][0])},${base}` + p.map(a => `L${x(a[0])},${y(a[1]!)}`).join('') + `L${x(p[p.length - 1][0])},${base}z` }

/** 가로 막대: 이름이 길거나 순위를 볼 때 */
export function HBar({ labels, values, unit, format, onPick, max = 14, prev, seriesColor = color(0), target }: { labels: string[]; values: (number | null)[]; unit: string; format(v: number | null): string; onPick?(i: number, s: null, e: React.MouseEvent): void; max?: number; prev?: (number | null)[] | null; seriesColor?: string; target?: { value: number; name: string } | null }) {
  const top = Math.max(...values.map(v => v ?? 0), ...(prev ?? []).map(v => v ?? 0), unit === '%' && Math.max(...values.map(v => v ?? 0)) > 50 ? 100 : 0, target?.value ?? 0) || 1, [tip, set] = useState<Tip | null>(null)
  return <div className="hbar" onMouseLeave={() => set(null)}>
    {labels.slice(0, max).map((l, i) => <button key={i} type="button" className="hb" disabled={!onPick} onClick={e => onPick?.(i, null, e)} onMouseMove={e => set({ x: e.clientX, y: e.clientY, title: l, rows: [{ name: '', value: format(values[i]) }, ...(prev ? [{ name: '이전 기간', value: format(prev[i] ?? null) }] : [])] })}>
      <span className="nm">{l}</span><span className="tr"><i style={{ width: `${(values[i] ?? 0) / top * 100}%`, background: seriesColor }} />{prev?.[i] != null && <u style={{ left: `${prev[i]! / top * 100}%` }} />}{target && <s style={{ left: `${target.value / top * 100}%` }} />}</span><b>{format(values[i])}</b></button>)}
    {labels.length > max && <p className="note">상위 {max}개만 그렸습니다. 나머지 {labels.length - max}개는 아래 표에 있습니다.</p>}
    {tip && <TipBox tip={tip} />}
  </div>
}
/** 두 항목이 만나는 칸의 크기를 한 색의 진하기로 */
export function Heat({ rows, cols, at, format, onPick }: { rows: string[]; cols: string[]; at(r: number, c: number): number | null; format(v: number | null): string; onPick?(r: number, c: number, e: React.MouseEvent): void }) {
  const all = rows.flatMap((_, r) => cols.map((_, c) => at(r, c) ?? 0)), top = Math.max(...all, 0) || 1, [tip, set] = useState<Tip | null>(null)
  return <div className="heatw" onMouseLeave={() => set(null)}><table className="heat"><thead><tr><th />{cols.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}><th>{r}</th>{cols.map((c, j) => { const v = at(i, j), k = (v ?? 0) / top; return <td key={j} onMouseMove={e => set({ x: e.clientX, y: e.clientY, title: `${r} · ${c}`, rows: [{ name: '', value: format(v) }] })} onClick={e => onPick?.(i, j, e)} style={{ background: v ? `color-mix(in oklab, var(--heat1) ${Math.round(8 + k * 92)}%, var(--card))` : undefined, color: k > .72 ? 'var(--heatInk)' : undefined, cursor: onPick ? 'pointer' : undefined }}>{v ? format(v) : ''}</td> })}</tr>)}</tbody></table>{tip && <TipBox tip={tip} />}</div>
}
/** 한 덩어리를 비율로 나눈 막대 */
export function Split({ parts, onPick, active }: { parts: { key: string; name: string; value: number; color: string }[]; onPick?(k: string): void; active?: string | null }) {
  const sum = parts.reduce((a, p) => a + p.value, 0) || 1
  return <div className="split"><div className="bar">{parts.filter(p => p.value > 0).map(p => <i key={p.key} title={`${p.name} ${p.value}명 (${Math.round(p.value / sum * 100)}%)`} style={{ flexGrow: p.value, background: p.color }} />)}</div>
    <div className="keys">{parts.map(p => onPick ? <button key={p.key} type="button" aria-pressed={active === p.key} onClick={() => onPick(p.key)}><i style={{ background: p.color }} />{p.name}<b>{p.value}</b></button> : <span key={p.key}><i style={{ background: p.color }} />{p.name}<b>{p.value}</b></span>)}</div></div>
}
export function Popover({ at, onClose, children }: { at: { x: number; y: number }; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [p, set] = useState(at)
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); set({ x: Math.min(at.x, innerWidth - r.width - 10), y: Math.min(at.y, innerHeight - r.height - 10) }) }, [at])
  useEffect(() => { const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) onClose() }; addEventListener('mousedown', f); addEventListener('keydown', f); return () => { removeEventListener('mousedown', f); removeEventListener('keydown', f) } }, [onClose])
  return createPortal(<div ref={ref} className="pop" style={{ left: p.x, top: p.y }}>{children}</div>, document.body)
}
