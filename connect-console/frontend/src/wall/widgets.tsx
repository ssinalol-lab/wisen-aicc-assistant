import { useEffect, useState } from 'react'
import { clock, fmt, hm, useApp, useNow, useQuery } from '../lib'
import ReportView, { autoChart } from '../ReportView'
import Num from '../Num'
import ServerTable from '../Servers'
import { stages, stateColor, STATES } from '../pages/Dash'
import type { Doc, LiveData, Spec, Wall, Widget } from '../types'

/** 전광판은 가로 1920 기준의 논리 화면에 그리고 통째로 늘이거나 줄인다. 한 칸은 60 */
export const CELL = 60, FOOT = 56, RATIO: Record<string, [number, number]> = { '16:9': [32, 18], '16:10': [32, 20], '4:3': [24, 18], '21:9': [42, 18], '32:9': [64, 18], '9:16': [18, 32] }
export const THEMES: [string, string][] = [['dark', '어둡게'], ['navy', '남색'], ['light', '밝게']]
export const grid = (w: Pick<Wall, 'ratio' | 'notice' | 'alert'>) => { const [cols, rows] = RATIO[w.ratio] ?? RATIO['16:9'], foot = w.notice || w.alert ? FOOT : 0; return { cols, rows, W: cols * CELL, H: rows * CELL, foot, ch: (rows * CELL - foot) / rows } }
export const WIDGETS: Record<string, { name: string; hint: string; w: number; h: number; init?: Partial<Widget> }> = {
  kpi: { name: '숫자', hint: '지표 하나를 크게', w: 8, h: 4, init: { metric: 'waiting', warn: 5, crit: 10 } }, gauge: { name: '게이지', hint: '비율을 반원으로', w: 8, h: 6, init: { metric: 'sl', warn: 75, crit: 70 } },
  chart: { name: '그래프', hint: '항목과 지표를 골라서', w: 14, h: 8, init: { spec: { rows: ['hour'], series: null, metrics: ['answered', 'abandoned'], chart: 'stack', preset: 'today', filters: {} } } }, queues: { name: '상담그룹 표', hint: '그룹별 대기와 응대', w: 18, h: 9, init: { cols: ['waiting', 'oldest', 'available', 'offered', 'ansRate', 'sl'] } },
  agents: { name: '상담사 현황', hint: '상담사마다 한 칸', w: 20, h: 8, init: { hideOff: true } }, states: { name: '상담사 상태', hint: '상태별 인원', w: 12, h: 5 }, centers: { name: '센터 비교', hint: '센터별 오늘 실적', w: 18, h: 6, init: { cols: ['offered', 'answered', 'ansRate', 'sl', 'transferred'] } },
  servers: { name: '서버 자원', hint: 'CPU·메모리·GPU·디스크', w: 16, h: 8 },
  alarms: { name: '켜진 알림', hint: '지금 주의·경고', w: 12, h: 6 }, flow: { name: '업무 단계', hint: '회선부터 AI 분석까지', w: 24, h: 3 }, notice: { name: '공지', hint: '운영 설정의 공지', w: 12, h: 5 }, clock: { name: '시계', hint: '날짜와 시각', w: 8, h: 2 }, text: { name: '글자', hint: '제목이나 안내 문구', w: 12, h: 2, init: { text: '제목', size: 1.5 } }, image: { name: '그림', hint: '로고나 안내 그림', w: 6, h: 3 },
}
type Now = { key: string; name: string; unit: string; dir: number }
export const NOWS: Now[] = [{ key: 'waiting', name: '지금 대기 고객', unit: '명', dir: -1 }, { key: 'oldest', name: '가장 오래 기다린 시간', unit: '시계', dir: -1 }, { key: 'staffed', name: '근무 인원', unit: '명', dir: 1 }, { key: 'available', name: '수신 가능 상담사', unit: '명', dir: 1 }, { key: 'onContact', name: '통화 중 상담사', unit: '명', dir: 0 }, { key: 'acw', name: '후처리 상담사', unit: '명', dir: -1 },
  ...[['BREAK', '휴식'], ['MEAL', '식사'], ['TRAINING', '교육'], ['WORK', '업무'], ['AWAY', '이석'], ['MISSED', '미응답']].map(([key, n]) => ({ key, name: n + ' 상담사', unit: '명', dir: -1 })), { key: 'concurrent', name: '동시 통화', unit: '건', dir: 0 }, { key: 'lineUse', name: '회선 사용률', unit: '%', dir: -1 }, { key: 'cpuMax', name: '서버 CPU 최고', unit: '%', dir: -1 }, { key: 'memMax', name: '서버 메모리 최고', unit: '%', dir: -1 }, { key: 'gpuUse', name: 'GPU 사용률 (평균)', unit: '%', dir: -1 }, { key: 'alarmsOn', name: '켜진 알림', unit: '건', dir: -1 }]
export const PER_QUEUE = ['waiting', 'oldest', 'staffed', 'available', 'onContact', 'acw'], QCOLS = ['waiting', 'oldest', 'staffed', 'available', 'onContact', 'acw', 'offered', 'answered', 'abandoned', 'ansRate', 'abdRate', 'sl', 'asa']
export const useInfo = () => { const { boot } = useApp(); return (k: string): Now => NOWS.find(n => n.key === k) ?? boot.catalog.metrics.find(m => m.key === k) ?? { key: k, name: k, unit: '건', dir: 0 } }
const show = (m: Now & { dec?: number }, v: number | null) => v == null ? '–' : m.unit === '시계' ? clock(v) : m.unit === '초' ? clock(v) : fmt({ unit: m.unit as '건', dec: m.dec ?? 0 }, v)

/** 기준 둘 중 경고가 더 작으면 '낮을수록 나쁨'. 하나만 있으면 지표의 방향을 따른다 */
export function tone(w: Pick<Widget, 'warn' | 'crit'>, v: number | null, dir: number): '' | 'warn' | 'crit' {
  if (v == null) return ''; const low = w.warn != null && w.crit != null ? w.crit < w.warn : dir > 0, hit = (x?: number | null) => x != null && (low ? v <= x : v >= x)
  return hit(w.crit) ? 'crit' : hit(w.warn) ? 'warn' : ''
}
const nowValue = (live: LiveData, k: string, centers: string[], queues: string[], boot: ReturnType<typeof useApp>['boot'], age: number): number | null => {
  const ag = live.agents.filter(a => !centers.length || centers.includes(boot.agents.find(x => x.id === a.id)?.centerId ?? '')), qs = live.queues.filter(q => queues.length ? queues.includes(q.id) : !centers.length || centers.includes(boot.queues.find(x => x.id === q.id)?.centerId ?? '')), st = (s: string) => ag.filter(a => a.now.state === s).length, q = (f: 'staffed' | 'available' | 'onContact' | 'acw') => qs.reduce((n, x) => n + x.now[f], 0)
  switch (k) {
    case 'waiting': return qs.reduce((n, x) => n + x.now.waiting, 0); case 'oldest': return Math.max(0, ...qs.map(x => x.now.waiting ? x.now.oldestSec + age : 0)); case 'staffed': return queues.length ? q('staffed') : ag.length - st('OFFLINE')
    case 'available': return queues.length ? q('available') : st('AVAILABLE'); case 'onContact': return queues.length ? q('onContact') : st('ON_CONTACT'); case 'acw': return queues.length ? q('acw') : st('ACW')
    case 'concurrent': return centers.length ? st('ON_CONTACT') : live.concurrent; case 'lineUse': return live.concurrent / Math.max(1, boot.trunkLines) * 100; case 'cpuMax': return mx(live, 'cpu'); case 'memMax': return mx(live, 'mem'); case 'gpuUse': { const g = (live.servers ?? []).flatMap(x => x.gpu == null ? [] : [x.gpu]); return g.length ? g.reduce((a, b) => a + b, 0) / g.length : null } case 'alarmsOn': return live.alarms.filter(a => !centers.length || centers.includes(a.center_id)).length; default: return st(k)
  }
}
const mx = (live: LiveData, k: 'cpu' | 'mem') => { const v = (live.servers ?? []).flatMap(x => x[k] == null ? [] : [x[k]!]); return v.length ? Math.max(...v) : null }
/** 지금 값은 실시간 수신에서, 오늘 누적은 범위가 전체면 실시간 합계에서, 아니면 15초마다 통계로 */
export function useValue(w: Widget, wall: Wall): number | null {
  const { boot, live } = useApp(), k = w.metric ?? 'waiting', isNow = NOWS.some(n => n.key === k), now = useNow(isNow && k === 'oldest' ? live?.at : undefined), sc = scope(w, wall, boot.me.centerId), i = live?.totalKeys.indexOf(k) ?? -1, useLive = !isNow && !sc.centers.length && !sc.queues.length && i >= 0
  const { data } = useQuery(isNow || useLive || !boot.catalog.metrics.some(m => m.key === k) ? null : { from: boot.today, to: boot.today, dims: [], metrics: [k], filters: filters(sc) }, useTick(15))
  if (!live) return null; return isNow ? nowValue(live, k, sc.centers, sc.queues, boot, now ? Math.max(0, (now - new Date(live.at).getTime()) / 1000) : 0) : useLive ? live.total[i] : data?.metrics[0] === k ? data.totals[0] : null
}
const scope = (w: Widget, wall: Wall, own: string | null) => ({ centers: w.centers?.length ? w.centers : wall.center && wall.center !== own ? [wall.center] : [], queues: w.queues ?? [] })
const filters = (s: { centers: string[]; queues: string[] }) => ({ ...(s.centers.length ? { center: s.centers } : {}), ...(s.queues.length ? { queue: s.queues } : {}) })
/** 여러 위젯이 같은 순간에 다시 묻도록 시각을 잘라 쓴다 */
export function useTick(sec: number) { const [t, set] = useState(() => Math.floor(Date.now() / 1000 / sec)); useEffect(() => { const i = setInterval(() => set(Math.floor(Date.now() / 1000 / sec)), 1000); return () => clearInterval(i) }, [sec]); return t }
/** 전광판에 보이기로 한, 기간 안의 공지 */
export const noticesOn = (l: Doc[], today: string, center: string) => l.filter(n => n.on && n.where?.includes('전광판') && (!n.center || !center || n.center === center) && (!n.from || n.from <= today) && (!n.to || n.to >= today)).sort((a, b) => +(b.level === '긴급') - +(a.level === '긴급'))

type P = { w: Widget; wall: Wall; W: number; H: number; notices: Doc[] }
export function WidgetView(p: P) {
  const { w } = p, T = BODY[w.type]; if (!T) return null
  const bare = ['text', 'clock', 'image', 'kpi'].includes(w.type)
  return <div className={'wgt wg-' + w.type}>{!bare && w.title && <h4>{w.title}</h4>}<div className="wbody"><T {...p} H={p.H - (!bare && w.title ? 50 : 8)} /></div></div>
}
const Kpi = ({ w, wall, W, H }: P) => {
  const m = useInfo()(w.metric ?? 'waiting'), v = useValue(w, wall), t = tone(w, v, m.dir), s = show(m, v), unit = ['건', '명', '점'].includes(m.unit) && v != null ? m.unit : '', head = Math.min(38, Math.max(19, H * .17)), size = Math.min((H - head * 1.5 - (t ? 14 : 6)) * .74, (W - 36) / (s.length * .62 + (unit ? .5 : 0)))
  return <div className={'wkpi ' + t}><span style={{ fontSize: head }}>{w.title || m.name}{t && <em>{t === 'crit' ? '경고' : '주의'}</em>}</span><b style={{ fontSize: size }}><span><Num t={s} />{unit && <small>{unit}</small>}</span></b></div>
}
const Gauge = ({ w, wall, W, H }: P) => {
  const m = useInfo()(w.metric ?? 'sl'), v = useValue(w, wall), t = tone(w, v, m.dir), max = m.unit === '%' ? 100 : m.unit === '점' ? 5 : Math.max((w.crit ?? 10) * 1.5, v ?? 0, 1), r = Math.min(W / 2 - 34, H - 34), cx = W / 2, cy = Math.min(H - 14, (H + r) / 2 + 4), pt = (x: number, q: number) => { const a = Math.PI * (1 - Math.min(1, Math.max(0, x / max))); return [cx + Math.cos(a) * q, cy - Math.sin(a) * q] }, arc = (to: number) => { const [x, y] = pt(to, r); return `M${cx - r},${cy}A${r},${r} 0 0 1 ${x},${y}` }, th = Math.max(16, r * .17), s = show(m, v)
  return <svg width={W} height={H} className={'wgauge ' + t} role="img" aria-label={`${w.title || m.name} ${s}`}><path d={arc(max)} className="tr" strokeWidth={th} />{!!v && <path d={arc(v)} className="fg" pathLength={1} strokeWidth={th} />}
    {([['warn', w.warn], ['crit', w.crit]] as const).map(([k, x]) => x != null && x < max && <line key={k} className={k} x1={pt(x, r - th * .8)[0]} y1={pt(x, r - th * .8)[1]} x2={pt(x, r + th * .8)[0]} y2={pt(x, r + th * .8)[1]} />)}
    <text x={cx} y={cy - r * .12} fontSize={Math.min(r * .5, r * 2.4 / s.length)} textAnchor="middle">{s}</text>{t && <text x={cx} y={cy - r * .62} fontSize={Math.max(16, r * .14)} textAnchor="middle" className="lv">{t === 'crit' ? '경고' : '주의'}</text>}</svg>
}
const Chart = ({ w, wall, W, H }: P) => {
  const { boot } = useApp(), tick = useTick(30), s = w.spec!, z = Math.max(1.25, Math.min(1.7, H / 260)), sc = scope(w, wall, boot.me.centerId), time = (d: string) => !!boot.catalog.dims.find(x => x.key === d)?.time, kind = s.chart === 'auto' ? autoChart(s, time) : s.chart, h = H / z, avail = Math.floor((h - (s.metrics.length > 1 ? 40 : 6)) / 31)
  const ranked = kind === 'hbar' && !s.sort && !time(s.rows[0]) && !['queue', 'center'].includes(s.rows[0]) ? { by: s.metrics[0], desc: true } : s.sort, spec: Spec = { ...s, chart: kind, sort: ranked, filters: { ...filters(sc), ...s.filters }, top: kind === 'hbar' ? Math.min(s.top ?? 14, Math.max(1, avail)) : s.top }
  return <div className="wchart" style={{ width: W / z, height: h, transform: `scale(${z})` }}><ReportView spec={spec} tick={tick} compactView={kind !== 'table'} height={Math.max(60, h - (!s.series && new Set(s.metrics.map(k => boot.catalog.metrics.find(m => m.key === k)?.unit)).size < 2 ? 34 : 54))} /></div>
}
const qv = (live: LiveData, q: LiveData['queues'][0], k: string, age: number) => k === 'oldest' ? (q.now.waiting ? q.now.oldestSec + age : null) : k in q.now ? (q.now as unknown as Record<string, number>)[k] : q.today[live.queueKeys.indexOf(k)] ?? null
/** 줄 수에 맞춰 글자 크기를 정한다 */
const Grid = ({ head, rows, W, H, first }: { head: string[]; rows: { name: string; cells: { t: string; tone?: string }[]; tone?: string; sum?: boolean }[]; W: number; H: number; first: string }) => { const rh = Math.min(74, H / (rows.length + 1)), fs = Math.max(13, Math.min(rh * .5, (W - 30) / (head.length * 5.2 + 8))); return <table className="wt" style={{ fontSize: fs }}><thead><tr style={{ height: rh }}><th>{first}</th>{head.map(h => <th key={h} style={{ fontSize: Math.min(fs * .78, (W - 30) / (head.length + 1.8) / (h.length + 1)) }}>{h}</th>)}</tr></thead><tbody>{rows.map(r => <tr key={r.name} style={{ height: rh }} className={(r.tone ?? '') + (r.sum ? ' sum' : '')}><th>{r.name}</th>{r.cells.map((c, i) => <td key={i} className={c.tone}>{c.t}</td>)}</tr>)}</tbody></table> }
const SHORT: Record<string, string> = { waiting: '대기', oldest: '최장 대기', staffed: '근무', available: '수신 가능', onContact: '통화', acw: '후처리', ivrIn: '콜 인입', offered: '연결 요청', answered: '응답', abandoned: '포기', sl: '서비스레벨', asa: '평균 대기', waitMax: '최장 대기', aht: '평균 처리', acwAvg: '평균 후처리' }
const Queues = ({ w, wall, W, H }: P) => {
  const { boot, live } = useApp(), info = useInfo(), now = useNow(live?.at); if (!live) return null; const age = Math.max(0, (now - new Date(live.at).getTime()) / 1000), sc = scope(w, wall, boot.me.centerId), cols = w.cols?.length ? w.cols : QCOLS.slice(0, 4), D = (id: string) => boot.queues.find(q => q.id === id)
  const list = live.queues.filter(q => D(q.id) && (sc.queues.length ? sc.queues.includes(q.id) : !sc.centers.length || sc.centers.includes(D(q.id)!.centerId))); if (w.sort) list.sort((a, b) => (qv(live, b, w.sort!, 0) ?? -1) - (qv(live, a, w.sort!, 0) ?? -1))
  return <Grid W={W} H={H} first="상담그룹" head={cols.map(c => SHORT[c] ?? info(c).name.replace(/\(.*\)/, ''))} rows={list.map(q => { const al = live.alarms.filter(a => a.target_id === q.id); return { name: D(q.id)!.name, tone: al.some(a => a.level === 'CRIT') ? 'crit' : al.length ? 'warn' : '', cells: cols.map(c => { const v = qv(live, q, c, age), t = D(q.id)!.slTarget; return { t: show(info(c), v), tone: v == null ? '' : c === 'sl' ? (t - v >= 10 ? 'crit' : t - v >= 5 ? 'warn' : '') : c === 'oldest' ? (v >= 60 ? 'crit' : v >= 30 ? 'warn' : '') : '' } }) } })} />
}
const Centers = ({ w, wall, W, H }: P) => {
  const { boot } = useApp(), info = useInfo(), cols = w.cols?.length ? w.cols : ['offered', 'ansRate', 'sl'], sc = scope(w, wall, boot.me.centerId), { data } = useQuery({ from: boot.today, to: boot.today, dims: ['center'], metrics: cols, filters: filters(sc) }, useTick(15)); if (!data || data.metrics.join() !== cols.join()) return null
  return <Grid W={W} H={H} first="센터" head={cols.map(c => SHORT[c] ?? info(c).name.replace(/\(.*\)/, ''))} rows={[...data.rows.map(r => ({ name: r.labels[0], cells: r.values.map((v, i) => ({ t: show(info(cols[i]), v) })) })), ...(data.rows.length > 1 ? [{ name: '전체', sum: true, cells: data.totals.map((v, i) => ({ t: show(info(cols[i]), v) })) }] : [])]} />
}
const Agents = ({ w, wall, W, H }: P) => {
  const { boot, live } = useApp(), now = useNow(live?.at); if (!live) return null; const sc = scope(w, wall, boot.me.centerId), A = new Map(boot.agents.map(a => [a.id, a])), rank = ['MISSED', 'ON_CONTACT', 'ACW', 'AVAILABLE', 'WORK', 'AWAY', 'BREAK', 'MEAL', 'TRAINING', 'OFFLINE']
  const list = live.agents.filter(a => A.has(a.id) && (!sc.centers.length || sc.centers.includes(A.get(a.id)!.centerId)) && (!sc.queues.length || a.now.queueId != null && sc.queues.includes(a.now.queueId)) && !(w.hideOff !== false && a.now.state === 'OFFLINE')).sort((a, b) => w.sort === 'name' ? A.get(a.id)!.name.localeCompare(A.get(b.id)!.name) : rank.indexOf(a.now.state) - rank.indexOf(b.now.state) || (a.now.since ?? '').localeCompare(b.now.since ?? ''))
  let best = { c: 1, f: 0 }; const n = Math.max(1, list.length); for (let c = 1; c <= 24; c++) { const f = Math.min((W / c - 8) / 7.4, (H / Math.ceil(n / c) - 8) / 2.75); if (f > best.f) best = { c, f } }
  return <div className="wag" style={{ gridTemplateColumns: `repeat(${best.c},1fr)`, fontSize: Math.min(27, best.f) }}>{list.map(a => { const al = live.alarms.find(x => x.target_id === a.id), el = a.now.since ? Math.max(0, (now - new Date(a.now.since).getTime()) / 1000) : 0; return <div key={a.id} className={al ? al.level === 'CRIT' ? 'crit' : 'warn' : ''}><i style={{ background: stateColor(a.now.state) }} /><b>{A.get(a.id)!.name}</b><span>{boot.catalog.labels.state[a.now.state]}</span><time>{a.now.state === 'OFFLINE' ? '' : clock(el)}</time></div> })}</div>
}
const States = ({ w, wall, W, H }: P) => {
  const { boot, live } = useApp(); if (!live) return null; const sc = scope(w, wall, boot.me.centerId), ag = live.agents.filter(a => !sc.centers.length || sc.centers.includes(boot.agents.find(x => x.id === a.id)?.centerId ?? '')), parts = STATES.filter(s => s[0] !== 'OFFLINE').map(([k, c]) => ({ k, c, n: ag.filter(a => a.now.state === k).length })).filter(p => p.n || ['AVAILABLE', 'ON_CONTACT', 'ACW'].includes(p.k)), cols = Math.ceil(parts.length / (H > 190 && parts.length > 4 ? 2 : 1)), rows = Math.ceil(parts.length / cols), fs = Math.min((H - 46) / rows / 2.5, W / cols / 4.6)
  return <div className="wst"><div className="bar">{parts.filter(p => p.n).map(p => <i key={p.k} style={{ flexGrow: p.n, background: p.c }} />)}</div><div className="nums" style={{ gridTemplateColumns: `repeat(${cols},1fr)`, fontSize: fs }}>{parts.map(p => <div key={p.k}><span><i style={{ background: p.c }} />{boot.catalog.labels.state[p.k]}</span><b>{p.n}</b></div>)}</div></div>
}
const Alarms = ({ w, wall, H }: P) => {
  const { boot, live } = useApp(); if (!live) return null; const sc = scope(w, wall, boot.me.centerId), l = live.alarms.filter(a => !sc.centers.length || !a.center_id || sc.centers.includes(a.center_id)), n = Math.max(1, Math.floor(H / 66))
  return l.length ? <ul className="wal">{l.slice(0, l.length > n ? n - 1 || 1 : n).map(a => <li key={a.id} className={a.level === 'CRIT' ? 'crit' : 'warn'}><em>{a.level === 'CRIT' ? '경고' : '주의'}</em><b>{a.target}</b><span>{a.text}</span><time>{hm(a.raised_at)}</time></li>)}{l.length > n && <li className="etc">그 밖에 {l.length - (n - 1 || 1)}건</li>}</ul> : <p className="wnone">켜진 알림이 없습니다</p>
}
const ServersW = ({ w, W, H }: P) => {
  const { live } = useApp(); if (!live) return null; const l = live.servers ?? [], cols = (w.cols?.length ? w.cols : ['cpu', 'mem', 'gpu', 'disk']) as ('cpu')[], rh = H / (l.length + 1.3)
  return <div className="wsrv"><ServerTable list={l} cols={cols} role={W / (cols.length + 2) > 260 && rh > 64} fs={Math.max(14, Math.min(26, rh * .42, W / (cols.length * 6 + 14)))} />{live.serversFrom && <small className="from">{live.serversFrom === 'CloudWatch' ? 'Amazon CloudWatch' : live.serversFrom}</small>}</div>
}
const FlowW = ({ H, W }: P) => { const { boot, live } = useApp(); if (!live) return null; return <ol className="wfl" style={{ fontSize: Math.min(H / 3.4, W / 46) }}>{stages(live, boot, '').map((s, i) => <li key={i} className={s.s}><b>{s.n}</b><em>{s.t}</em></li>)}</ol> }
const Notice = ({ notices, H }: P) => notices.length ? <ul className="wno">{notices.slice(0, Math.max(1, Math.floor(H / 84))).map(n => <li key={n.id}>{n.level === '긴급' && <em>긴급</em>}<b>{n.title}</b><p>{n.text}</p></li>)}</ul> : <p className="wnone">지금 보일 공지가 없습니다</p>
const Clock = ({ W, H }: P) => { const { live } = useApp(), now = useNow(live?.at), d = new Date(now || Date.now()), p = (n: number) => String(n).padStart(2, '0'); return <div className="wck" style={{ fontSize: Math.min(H * .56, W / 9.6) }}><span>{d.getMonth() + 1}월 {d.getDate()}일 ({'일월화수목금토'[d.getDay()]})</span><b>{p(d.getHours())}:{p(d.getMinutes())}:{p(d.getSeconds())}</b></div> }
const Text = ({ w }: P) => <div className="wtx" style={{ fontSize: 28 * (w.size ?? 1), justifyContent: w.align === 'center' ? 'center' : w.align === 'right' ? 'flex-end' : 'flex-start', textAlign: (w.align ?? 'left') as 'left', color: w.tone ? `var(--${w.tone})` : undefined }}>{w.text}</div>
const Image = ({ w }: P) => w.src?.startsWith('data:image/') ? <img src={w.src} alt={w.title ?? ''} /> : <p className="wnone">오른쪽에서 그림 파일을 골라 주세요</p>
const BODY: Record<string, (p: P) => React.ReactNode> = { kpi: Kpi, gauge: Gauge, chart: Chart, queues: Queues, centers: Centers, agents: Agents, states: States, alarms: Alarms, servers: ServersW, flow: FlowW, notice: Notice, clock: Clock, text: Text, image: Image }
