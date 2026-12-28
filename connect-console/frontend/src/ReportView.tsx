import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { HBar, Heat, Legend, Popover, XYChart, color, type Series } from './charts'
import { addDays, fmt, range, toQuery, useApp, useQuery } from './lib'
import type { ChartKind, Metric, Result, Row, Spec } from './types'

const DRILL = ['day', 'hour', 'center', 'queue', 'team', 'agent', 'ctype', 'outcome']
export const CHARTS: [ChartKind, string][] = [['auto', '자동'], ['line', '선'], ['bar', '막대'], ['stack', '누적 막대'], ['hbar', '가로 막대'], ['heat', '히트맵'], ['kpi', '숫자'], ['table', '표만']]
export function autoChart(s: Spec, time: (d: string) => boolean): ChartKind {
  if (!s.rows.length) return 'kpi'
  if (s.rows.length > 1) return 'table'
  if (s.series && !time(s.rows[0])) return 'heat'
  return ['hour', 'dow', 'waitBand'].includes(s.rows[0]) ? 'bar' : time(s.rows[0]) ? 'line' : 'hbar'
}
/** 고른 행을 기간·필터로 바꾼다 */
function narrow(s: Spec, dims: string[], keys: (string | null)[], today: string): Spec {
  let [from, to] = range(s, today); const filters = { ...s.filters }
  const clip = (a: string, b: string) => { from = a > from ? a : from; to = b < to ? b : to }
  dims.forEach((d, i) => {
    const k = keys[i]
    if (d === 'day' && k) clip(k, k)
    else if (d === 'week' && k) clip(k, addDays(k, 6))
    else if (d === 'month' && k) clip(k + '-01', addDays(addDays(k + '-28', 4).slice(0, 8) + '01', -1))
    else if (d === 'quarter' && k) { const q = +k.slice(6), y = k.slice(0, 4), e = addDays(`${y}-${String(q * 3).padStart(2, '0')}-28`, 4).slice(0, 8) + '01'; clip(`${y}-${String(q * 3 - 2).padStart(2, '0')}-01`, addDays(e, -1)) }
    else if (d === 'year' && k) clip(k + '-01-01', k + '-12-31')
    else filters[d] = [k ?? '(없음)']
  })
  return { ...s, from, to, preset: undefined, filters }
}
const LINK: Record<string, string> = { center: 'centers', queue: 'queues', agent: 'agents', method: 'methods', outcome: 'outcomes', ctype: 'ctypes', ivrStage: 'stages', dnis: 'dnis', dow: 'dows', hour: 'hours', channel: 'channels', xferTo: 'xferTos', xferCenter: 'xferCenters' }

export default function ReportView({ spec: root, height, compactView, tick, onResult }: { spec: Spec; height?: number; compactView?: boolean; tick?: unknown; onResult?(r: Result | null, s: Spec): void }) {
  const { boot, can } = useApp(), nav = useNavigate(), cat = boot.catalog
  const [stack, setStack] = useState<{ name: string; spec: Spec }[]>([]), rootKey = JSON.stringify(root)
  useEffect(() => setStack([]), [rootKey])
  const spec = stack.length ? stack[stack.length - 1].spec : root
  const { data, busy, error } = useQuery(spec.metrics.length ? toQuery(spec, boot.today) : null, tick)
  const [pick, setPick] = useState<{ x: number; y: number; keys: (string | null)[]; title: string; dims: string[] } | null>(null), [mi, setMi] = useState(0)
  useEffect(() => { onResult?.(data, spec) }, [data])
  const mets = useMemo(() => (data?.metrics ?? []).map(k => cat.metrics.find(m => m.key === k)!), [data]), time = (d: string) => !!cat.dims.find(x => x.key === d)?.time
  const kind = spec.chart === 'auto' ? autoChart(spec, time) : spec.chart

  if (!spec.metrics.length) return <p className="empty">지표를 하나 이상 고르면 결과가 나옵니다.</p>
  if (error) return <p className="empty bad">{error}</p>
  if (!data || data.metrics.join() !== spec.metrics.join() && busy) return <p className="empty">불러오는 중</p>

  const dims = data.dims, ri = Math.min(mi, mets.length - 1), rows = sorted(data, spec)
  const open = (keys: (string | null)[], ds: string[], labels: string[], e: React.MouseEvent) => setPick({ x: e.clientX, y: e.clientY, keys, dims: ds, title: labels.join(' · ') })
  const drill = (d: string) => { const s = narrow(spec, pick!.dims, pick!.keys, boot.today); setStack([...stack, { name: `${pick!.title} → ${cat.dims.find(x => x.key === d)!.name}`, spec: { ...s, rows: [d], series: null, chart: 'auto', compare: null, sort: null } }]); setPick(null) }
  const contactLink = () => { const s = narrow(spec, pick!.dims, pick!.keys, boot.today), f: Record<string, unknown> = { from: s.from, to: s.to }; for (const [d, v] of Object.entries(s.filters)) if (v.length) { if (d === 'team') f.agents = boot.agents.filter(a => v.includes(a.team)).map(a => a.id); else f[LINK[d]] = v } nav('/contacts', { state: f }) }
  const linkable = pick && [...pick.dims.filter(d => !['year', 'quarter', 'month', 'week', 'day'].includes(d)), ...Object.keys(spec.filters).filter(k => spec.filters[k].length)].every(d => LINK[d] || d === 'team') && !pick.keys.some(k => k == null)
  const noState = mets.some(m => [...m.num, ...m.den].some(b => cat.stateMeasures.includes(b.replace('-', '')))) && data.totals.some((v, i) => v == null && mets[i].src.startsWith('상담사 이벤트'))

  return <div className={'report' + (busy ? ' busy' : '')}>
    {stack.length > 0 && <nav className="crumbs"><button type="button" onClick={() => setStack([])}>처음</button>{stack.map((s, i) => <span key={i}>›<button type="button" disabled={i === stack.length - 1} onClick={() => setStack(stack.slice(0, i + 1))}>{s.name}</button></span>)}</nav>}
    {(['hbar', 'heat'].includes(kind) || spec.series && kind !== 'table' && kind !== 'kpi') && mets.length > 1 && (compactView ? <select aria-label="그래프에 그릴 지표" value={ri} onChange={e => setMi(+e.target.value)}>{mets.map((m, i) => <option key={m.key} value={i}>{m.name}</option>)}</select> : <div className="seg metricSeg" role="group" aria-label="그래프에 그릴 지표">{mets.map((m, i) => <button key={m.key} type="button" aria-pressed={i === ri} onClick={() => setMi(i)}>{m.name}</button>)}</div>)}
    {!data.rows.length ? <p className="empty">이 조건에 맞는 통화가 없습니다. 기간이나 필터를 바꿔 보세요.</p> : <Chart kind={kind} data={data} rows={rows} mets={mets} ri={ri} spec={spec} height={height} onPick={open} />}
    {noState && <p className="note">상담사 상태 시간은 기간·센터·팀·상담사로만 나눌 수 있어, 다른 항목을 함께 쓰면 비워 둡니다.</p>}
    {!compactView && dims.length > 0 && data.rows.length > 0 && <Table data={data} rows={rows} mets={mets} onPick={open} init={spec.sort} />}
    {data.prevFrom && <p className="note">이전 기간: {data.prevFrom} ~ {data.prevTo}{kind === 'hbar' ? '. 막대의 세로줄이 이전 기간 값입니다.' : ''}{boot.dataFrom && data.prevFrom < boot.dataFrom ? ` (통계는 ${boot.dataFrom}부터 있어 일부가 비어 있을 수 있습니다)` : ''}</p>}
    {data.truncated && <p className="note">결과가 많아 20,000행까지만 보여줍니다. 기간이나 항목을 줄여 주세요.</p>}
    {pick && <Popover at={pick} onClose={() => setPick(null)}><b className="ptitle">{pick.title}</b><small>나눠 보기</small><div className="pgrid">{DRILL.filter(d => !pick.dims.includes(d) && !(spec.filters[d]?.length === 1)).map(d => <button key={d} type="button" onClick={() => drill(d)}>{cat.dims.find(x => x.key === d)!.name}별</button>)}</div>{linkable && can('contact') && <button type="button" className="plink" onClick={contactLink}>통화이력에서 보기</button>}</Popover>}
  </div>
}
function sorted(d: Result, s: Spec): Row[] {
  let r = d.rows
  if (s.sort) { const i = d.metrics.indexOf(s.sort.by); if (i >= 0) r = [...r].sort((a, b) => ((b.values[i] ?? -1) - (a.values[i] ?? -1)) * (s.sort!.desc ? 1 : -1)) }
  return s.top && !s.series ? r.slice(0, s.top) : r
}

function Chart({ kind, data, rows, mets, ri, spec, height, onPick }: { kind: ChartKind; data: Result; rows: Row[]; mets: Metric[]; ri: number; spec: Spec; height?: number; onPick(k: (string | null)[], d: string[], l: string[], e: React.MouseEvent): void }) {
  const { boot } = useApp()
  if (kind === 'table') return null
  if (kind === 'kpi') return <div className="kpis">{mets.map((m, i) => <Kpi key={m.key} m={m} v={data.totals[i]} prev={data.prevTotals?.[i]} />)}</div>
  const dims = data.dims, m = mets[ri], target = (x: Metric) => { const q = spec.filters.queue; return x.key === 'sl' && q?.length === 1 ? { value: boot.queues.find(k => k.id === q[0])?.slTarget ?? 80, name: '목표' } : null }
  if (spec.series && dims.length === spec.rows.length + 1 && spec.rows.length > 0) {
    const si = dims.length - 1, rk = new Map<string, Row>(), sk = new Map<string, { label: string; key: string | null; sum: number }>(), cell = new Map<string, number | null>(), id = (r: Row) => r.keys.slice(0, si).join('|')
    for (const r of data.rows) { rk.has(id(r)) || rk.set(id(r), r); const s = String(r.keys[si]), v = sk.get(s) ?? { label: r.labels[si], key: r.keys[si], sum: 0 }; v.sum += r.values[ri] ?? 0; sk.set(s, v); cell.set(id(r) + '¦' + s, r.values[ri]) }
    const rl = [...rk.values()]
    if (kind === 'heat') { const cs = [...sk.entries()].sort((a, b) => order(boot, spec.series!, a[1].key) - order(boot, spec.series!, b[1].key)), shown = rl.slice(0, 60); return <><Heat rows={shown.map(r => r.labels.slice(0, si).join(' · '))} cols={cs.map(c => c[1].label)} at={(r, c) => cell.get(id(shown[r]) + '¦' + cs[c][0]) ?? null} format={v => m.unit === '초' && v != null ? `${Math.round(v)}` : fmt(m, v)} onPick={(r, c, e) => onPick([...shown[r].keys.slice(0, si), cs[c][1].key], dims, [...shown[r].labels.slice(0, si), cs[c][1].label], e)} />{m.unit === '초' && <p className="note">단위: 초</p>}{rl.length > 60 && <p className="note">앞의 60행만 그렸습니다. 전체는 아래 표에 있습니다.</p>}</> }
    const top = [...sk.entries()].sort((a, b) => b[1].sum - a[1].sum).slice(0, sk.size === 8 ? 8 : 7).map(x => x[0]), keep = [...sk.entries()].filter(x => top.includes(x[0])).sort((a, b) => order(boot, spec.series!, a[1].key) - order(boot, spec.series!, b[1].key))
    const series: Series[] = keep.map(([k, s], i) => ({ name: s.label, color: color(['queue', 'center'].includes(spec.series!) ? order(boot, spec.series!, s.key) : i), values: rl.map(r => cell.get(id(r) + '¦' + k) ?? null) }))
    return <><Legend items={series.map(s => ({ name: s.name, color: s.color! }))} /><XYChart kind={kind === 'line' ? 'line' : kind === 'bar' ? 'bar' : m.den.length ? 'line' : 'stack'} labels={rl.map(r => spec.rows[0] === 'day' && si === 1 ? r.labels[0].slice(5).replace('-', '/') : r.labels.slice(0, si).join(' · '))} series={series} unit={m.unit} height={height ?? 270} format={v => fmt(m, v)} onPick={(i, _s, e) => onPick(rl[i].keys.slice(0, si), dims.slice(0, si), rl[i].labels.slice(0, si), e)} />{sk.size > 8 && <p className="note">값이 큰 7개만 그렸습니다. 전체는 아래 표에 있습니다.</p>}</>
  }
  const short = dims.length === 1 && dims[0] === 'day', labels = rows.map(r => short ? r.labels[0].slice(5).replace('-', '/') : r.labels.join(' · ')), prevOf = (k: number) => data.prevRows ? align(rows, data.prevRows, data.dims, k) : null, go = (i: number, _s: unknown, e: React.MouseEvent) => onPick(rows[i].keys, dims, rows[i].labels, e)
  if (kind === 'hbar') return <HBar labels={labels} values={rows.map(r => r.values[ri])} unit={m.unit} format={v => fmt(m, v)} onPick={go} prev={prevOf(ri)} target={target(m)} />
  // 단위마다 그래프를 하나씩: 건수와 비율을 한 축에 겹치지 않는다
  const groups = new Map<string, number[]>(); mets.forEach((x, i) => { const g = x.unit === '%' && x.dir < 0 ? '%-' : x.unit; groups.set(g, [...(groups.get(g) ?? []), i]) })
  const panels = [...groups.values()].map(g => g.slice(0, 4)).slice(0, 4)
  return <div className={'panels p' + panels.length}>{panels.map(g => <section key={g[0]}><h4>{g.length === 1 ? mets[g[0]].name : `${mets[g[0]].unit === '건' ? '건수' : mets[g[0]].unit === '초' ? '시간' : mets[g[0]].unit === '%' ? '비율' : mets[g[0]].cat}`}{data.prevRows && g.length === 1 && <small>회색은 이전 기간</small>}</h4>
    {g.length < 2 && panels.some(x => x.length > 1) && <div className="legend" />}<Legend items={g.map((i, k) => ({ name: mets[i].name, color: color(k) }))} />
    <XYChart kind={kind === 'stack' && !mets[g[0]].den.length ? 'stack' : kind === 'line' || mets[g[0]].den.length > 0 && panels.length > 1 ? 'line' : 'bar'} labels={labels} series={g.map(i => ({ name: mets[i].name, values: rows.map(r => r.values[i]) }))} unit={mets[g[0]].unit} height={height ?? (panels.length > 1 ? 210 : 270)} format={(v, s) => fmt(mets[g[s] ?? g[0]], v)} onPick={go} prev={g.length === 1 ? prevOf(g[0]) : null} target={g.length === 1 ? target(mets[g[0]]) : null} /></section>)}</div>
}
const order = (b: { queues: { id: string }[]; centers: { id: string }[] }, d: string, k: string | null) => { if (k == null) return 98; const i = k === 'EXT' ? 96 : d === 'queue' || d === 'xferTo' ? b.queues.findIndex(q => q.id === k) : d === 'center' || d === 'xferCenter' ? b.centers.findIndex(q => q.id === k) : /^\d+$/.test(k) ? +k : -1; return i < 0 ? 97 : i }
/** 이전 기간 맞추기: 날짜는 순서대로, 그 밖의 항목은 같은 이름끼리 */
function align(rows: Row[], prev: Row[], dims: string[], k: number) {
  if (dims.some(d => ['day', 'week', 'month', 'quarter', 'year'].includes(d))) return rows.map((_, i) => dims.length > 1 ? null : i).map(i => i == null ? null : prev[i]?.values[k] ?? null)
  const m = new Map(prev.map(r => [r.keys.join('|'), r])); return rows.map(r => m.get(r.keys.join('|'))?.values[k] ?? null)
}
export function Delta({ m, v, prev }: { m: Metric; v: number | null; prev: number | null | undefined }) {
  if (v == null || prev == null) return null
  const d = m.unit === '%' || m.unit === '점' ? v - prev : prev ? (v - prev) / prev * 100 : 0, flat = Math.abs(d) < .05, good = m.dir === 0 ? '' : d * m.dir > 0 ? ' good' : ' badT'
  return <span className={'delta' + (flat ? '' : good)}>{flat ? '변화 없음' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(m.unit === '점' ? 2 : 1)}${m.unit === '%' ? '%p' : m.unit === '점' ? '점' : '%'}`}</span>
}
export const Kpi = ({ m, v, prev, sub }: { m: Metric; v: number | null; prev?: number | null; sub?: string }) => <div className="kpi" title={m.desc}><span>{m.name}</span><b>{fmt(m, v)}</b><Delta m={m} v={v} prev={prev} />{sub && <small>{sub}</small>}</div>

function Table({ data, rows, mets, onPick, init }: { data: Result; rows: Row[]; mets: Metric[]; onPick(k: (string | null)[], d: string[], l: string[], e: React.MouseEvent): void; init?: Spec['sort'] }) {
  const { boot } = useApp(), [sort, setSort] = useState<{ i: number; desc: boolean } | null>(null), [n, setN] = useState(50)
  useEffect(() => { setSort(null); setN(50) }, [data.dims.join(), data.metrics.join()])
  const prev = data.prevRows ? mets.map((_, k) => new Map(align(rows, data.prevRows!, data.dims, k).map((v, i) => [rows[i], v]))) : null
  const list = sort ? [...rows].sort((a, b) => ((b.values[sort.i] ?? -1) - (a.values[sort.i] ?? -1)) * (sort.desc ? 1 : -1)) : rows
  const click = (i: number) => setSort(s => s?.i !== i ? { i, desc: true } : s.desc ? { i, desc: false } : null), mark = (i: number) => sort ? sort.i === i ? sort.desc ? ' ↓' : ' ↑' : '' : init && data.metrics[i] === init.by ? init.desc ? ' ↓' : ' ↑' : ''
  return <div className="tw"><table className="lt"><thead><tr>{data.dims.map(d => <th key={d}>{boot.catalog.dims.find(x => x.key === d)!.name}</th>)}{mets.map((m, i) => <th key={m.key} className="r"><button type="button" onClick={() => click(i)} title={m.desc}>{m.name}{mark(i)}</button></th>)}</tr></thead>
    <tbody>{list.slice(0, n).map((r, k) => <tr key={k} data-click tabIndex={0} onClick={e => onPick(r.keys, data.dims, r.labels, e)} onKeyDown={e => { if (e.key === 'Enter') { const b = e.currentTarget.getBoundingClientRect(); onPick(r.keys, data.dims, r.labels, { clientX: b.left + 80, clientY: b.bottom } as never) } }}>{r.labels.map((l, i) => <td key={i}>{l}</td>)}{r.values.map((v, i) => <td key={i} className="r">{fmt(mets[i], v)}{prev && <Delta m={mets[i]} v={v} prev={prev[i].get(r)} />}</td>)}</tr>)}</tbody>
    <tfoot><tr><th colSpan={data.dims.length}>전체</th>{data.totals.map((v, i) => <td key={i} className="r">{fmt(mets[i], v)}{data.prevTotals && <Delta m={mets[i]} v={v} prev={data.prevTotals[i]} />}</td>)}</tr></tfoot></table>
    {list.length > n && <button type="button" className="more" onClick={() => setN(n + 200)}>더 보기 ({list.length - n}행 남음)</button>}</div>
}
