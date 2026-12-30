/**
 * 서버 없이 여는 단독 HTML 용. 서버(QueryService·LiveService)와 같은 산식을 브라우저 안에서 계산한다.
 * 데이터는 서버의 --cc.export-offline 이 만든 파일이고, tools/check-parity.mjs 가 서버와 숫자가 같은지 비교한다.
 */
import type { Account, Alarm, BoardItem, Catalog, Doc, Ev, Kind, LiveData, Query, Result, Row, Saved } from '../types'

type Cols = Record<'d' | 's' | 'm' | 'o' | 'dn' | 'st' | 'q' | 'a' | 'ct' | 'cu' | 'iv' | 'w' | 'tk' | 'hd' | 'ac' | 'gp' | 'gn' | 'ql' | 'is' | 'en' | 'fl' | 'xt' | 'lt' | 'jt' | 'ls' | 'cs' | 'tw' | 'tx', Int32Array>
type RawAlarm = { rule_id: number; rule_name: string; kind: string; center_id: string; target_id: string; target: string; raised: number; level: 'WARN' | 'CRIT'; text: string; channels: string; crit?: number; critText?: string; cleared?: number }
export type Data = {
  days: string[]; today: string; dict: Record<'method' | 'outcome' | 'dnis' | 'stage' | 'ctype' | 'end' | 'issue' | 'state', string[]>
  queues: { id: string; name: string; centerId: string; dnis: string; slTarget: number }[]; centers: { id: string; name: string }[]; agents: { id: string; name: string; centerId: string; team: string }[]
  accounts: Account[]; skills: string[][]; rules: Record<string, any>[]; catalog: Catalog
  contacts: Cols; todayTimes: Record<'enq' | 'asg' | 'hup' | 'done', number[]>; agentTime: Record<'d' | 'mi' | 'a' | 's' | 'v', Int32Array>; aux: [number, string, number, number][]; alarms: RawAlarm[]
  trunkLines: number; opsSchema: Kind[]; ops: Record<string, Doc[]>; talks: Record<string, [number, string, string][]>; legacy: { days: string[]; queues: string[]; cols: Record<'d' | 'q' | '0' | '1' | '2' | '3' | '4' | '5', number[]> }
}
const TOTAL = ['ivrIn', 'offered', 'answered', 'abandoned', 'ansRate', 'abdRate', 'sl', 'asa', 'waitMax', 'aht', 'acwAvg', 'transferred', 'obTry', 'obConn', 'cbReq', 'cbDone', 'aiSum', 'aiSumRate', 'aiRisk', 'aiNegRate', 'fcr', 'quality', 'handled', 'selfDone', 'ivrAbd', 'allIn', 'allDone', 'txtIn', 'txtDone', 'csat', 'csatCnt', 'latency', 'jitter', 'loss', 'qualLow', 'obRate', 'cbRate']
const QUEUE = ['offered', 'answered', 'abandoned', 'ansRate', 'abdRate', 'sl', 'asa'], AGENT = ['handled', 'att', 'acwAvg', 'talk'], HOUR = ['offered', 'answered', 'abandoned', 'sl']
const p2 = (n: number) => String(n).padStart(2, '0'), START = 14 * 3600 + 24 * 60, END = 17 * 3600 + 50 * 60
const STATE: Record<string, string> = { BREAK: '휴식', MEAL: '식사', TRAINING: '교육', AWAY: '이석', WORK: '업무', MISSED: '미응답' }

const eul = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return w + (c >= 0 && c < 11172 && c % 28 ? '을' : '를') }
/** 저장소를 못 쓰는 환경에서는 화면을 닫을 때까지만 기억한다 */
const mem: Record<string, string> = {}, store = {
  get<T>(k: string, d: T): T { try { return JSON.parse(localStorage.getItem('cc.off.' + k) ?? mem[k] ?? 'null') ?? d } catch { return JSON.parse(mem[k] ?? 'null') ?? d } },
  set(k: string, v: unknown) { mem[k] = JSON.stringify(v); try { localStorage.setItem('cc.off.' + k, mem[k]) } catch { /* 위 설명 참고 */ } } }

export async function start() {
  const b64 = document.getElementById('cc-data')!.textContent!.trim(), bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  return create(JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()))
}

export function create(D: Data, clock?: () => number) {
  const C = D.contacts, T = D.agentTime, N = C.d.length; for (const o of [C, T]) for (const k in o) (o as any)[k] = Int32Array.from((o as any)[k])
  const nt = D.todayTimes.enq.length, T0 = N - nt, tt = D.todayTimes, cat = D.catalog, t0 = performance.now(), now = clock ?? (() => START + Math.floor((performance.now() - t0) / 1000) % (END - START))
  const code = (d: keyof Data['dict'], v: string) => D.dict[d].indexOf(v), ANS = code('outcome', 'ANSWERED'), QAB = code('outcome', 'QUEUE_ABANDON'), IAB = code('outcome', 'IVR_ABANDON'), SELF = code('outcome', 'SELF'), CON = code('outcome', 'CONNECTED'), INB = code('method', 'INBOUND'), OUT = code('method', 'OUTBOUND'), CBK = code('method', 'CALLBACK'), CHAT = code('method', 'CHAT'), MAIL = code('method', 'MAIL'), DONE = code('outcome', 'DONE'), EXT = 99, isText = (i: number) => C.m[i] === CHAT || C.m[i] === MAIL
  const dayAt = D.days.map(d => new Date(d + 'T00:00:00')), qC = D.queues.map(q => D.centers.findIndex(c => c.id === q.centerId)), aC = D.agents.map(a => D.centers.findIndex(c => c.id === a.centerId)), teams = [...new Set(D.agents.map(a => a.team))], aT = D.agents.map(a => teams.indexOf(a.team)), dnC = D.dict.dnis.map(d => qC[D.queues.findIndex(q => q.dnis === d)])
  const monday = (d: Date) => { const x = new Date(d); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}` }
  const uniq = (f: (i: number) => string) => { const names: string[] = [], ix = D.days.map((_, i) => { const v = f(i); let k = names.indexOf(v); if (k < 0) k = names.push(v) - 1; return k }); return { names, ix } }
  const TIME = { year: uniq(i => D.days[i].slice(0, 4)), quarter: uniq(i => D.days[i].slice(0, 4) + '-Q' + (Math.floor(dayAt[i].getMonth() / 3) + 1)), month: uniq(i => D.days[i].slice(0, 7)), week: uniq(i => monday(dayAt[i])), day: uniq(i => D.days[i]), dow: uniq(i => String((dayAt[i].getDay() + 6) % 7 + 1)) } as Record<string, { names: string[]; ix: number[] }>
  // 다음 전화가 오늘 온 경우, 그 전화가 끝나기 전에는 재인입으로 세지 않는다
  const nextToday = new Map<number, number>(); { const last = new Map<number, number>(); for (let i = 0; i < N; i++) if (C.m[i] === INB && (C.o[i] === ANS || C.o[i] === QAB)) { const p = last.get(C.cu[i]); if (i >= T0 && p != null) nextToday.set(p, i); last.set(C.cu[i], i) } }
  const shown = (i: number, t: number) => i < T0 || tt.done[i - T0] <= t, offered = (i: number) => C.m[i] === INB && (C.o[i] === ANS || C.o[i] === QAB), handled = (i: number) => C.o[i] === ANS || C.o[i] === CON
  const centerOf = (i: number) => C.a[i] >= 0 ? aC[C.a[i]] : C.q[i] >= 0 ? qC[C.q[i]] : dnC[C.dn[i]], band = (i: number) => !offered(i) ? -1 : [10, 20, 30, 60, 120, 1e9].findIndex(x => C.w[i] <= x)

  type Dim = { code(i: number): number; key(c: number): string }
  const minuteDim = (min: (i: number) => number, day: (i: number) => number, k: string): Dim | null => TIME[k] ? { code: i => TIME[k].ix[day(i)], key: c => TIME[k].names[c] } : ({ hour: { code: i => Math.floor(min(i) / 60), key: String }, min30: { code: i => Math.floor(min(i) / 30) * 30, key: String }, min15: { code: i => Math.floor(min(i) / 15) * 15, key: String }, min1: { code: min, key: String } } as Record<string, Dim>)[k] ?? null
  const list = (f: (i: number) => number, names: string[]): Dim => ({ code: f, key: c => names[c] }), aIds = D.agents.map(a => a.id), cIds = D.centers.map(c => c.id)
  const dimC = (k: string): Dim => minuteDim(i => Math.floor(C.s[i] / 60), i => C.d[i], k) ?? ({ center: list(centerOf, cIds), team: list(i => C.a[i] < 0 ? -1 : aT[C.a[i]], teams), agent: list(i => C.a[i], aIds), queue: list(i => C.q[i], D.queues.map(q => q.id)), dnis: list(i => C.dn[i], D.dict.dnis), method: list(i => C.m[i], D.dict.method), ctype: list(i => C.ct[i], D.dict.ctype), outcome: list(i => C.o[i], D.dict.outcome), ivrStage: list(i => C.st[i], D.dict.stage), waitBand: { code: band, key: String }, channel: list(i => C.m[i] === CHAT ? 1 : C.m[i] === MAIL ? 2 : 0, ['VOICE', 'CHAT', 'MAIL']), xferTo: { code: i => C.xt[i], key: c => c === EXT ? 'EXT' : D.queues[c].id }, xferCenter: { code: i => C.xt[i] < 0 ? -1 : C.xt[i] === EXT ? EXT : qC[C.xt[i]], key: c => c === EXT ? 'EXT' : cIds[c] } } as Record<string, Dim>)[k]
  type TimeRows = { d: ArrayLike<number>; mi: ArrayLike<number>; a: ArrayLike<number>; s: ArrayLike<number>; v: ArrayLike<number> }
  const dimT = (t: TimeRows, k: string): Dim => minuteDim(i => t.mi[i], i => t.d[i], k) ?? ({ center: list(i => aC[t.a[i]], cIds), team: list(i => aT[t.a[i]], teams), agent: list(i => t.a[i], aIds) } as Record<string, Dim>)[k]

  const measure = (k: string, sl: number, re: number, t: number): (i: number) => number => {
    const n = (f: (i: number) => boolean) => (i: number) => f(i) ? 1 : 0
    switch (k) {
      case 'ivrIn': return n(i => C.m[i] === INB); case 'selfDone': return n(i => C.o[i] === SELF); case 'ivrAbd': return n(i => C.o[i] === IAB); case 'offered': return n(offered); case 'answered': return n(i => C.o[i] === ANS); case 'abandoned': return n(i => C.o[i] === QAB)
      case 'ansInSl': return n(i => C.o[i] === ANS && C.w[i] <= sl); case 'abdOverSl': return n(i => C.o[i] === QAB && C.w[i] > sl); case 'waitAns': return i => C.o[i] === ANS ? C.w[i] : 0; case 'waitAll': case 'waitMax': return i => offered(i) ? C.w[i] : 0
      case 'talk': return i => C.tk[i]; case 'hold': return i => C.hd[i]; case 'acw': return i => C.ac[i]; case 'handled': return n(handled); case 'transferred': return n(i => !!(C.fl[i] & 1))
      case 'reIn': return n(i => offered(i) && C.gp[i] >= 0 && C.gp[i] <= re * 60); case 'repeated': return n(i => C.o[i] === ANS && C.gn[i] >= 0 && C.gn[i] <= re * 60 && shown(nextToday.get(i) ?? 0, t))
      case 'qualSum': return i => C.ql[i] >= 0 ? C.ql[i] / 100 : 0; case 'qualCnt': return n(i => C.ql[i] >= 0); case 'qualLow': return n(i => C.ql[i] >= 0 && C.ql[i] < 350)
      case 'obTry': return n(i => C.m[i] === OUT); case 'obConn': return n(i => C.m[i] === OUT && C.o[i] === CON); case 'cbReq': return n(i => !!(C.fl[i] & 2)); case 'cbTry': return n(i => C.m[i] === CBK); case 'cbDone': return n(i => C.m[i] === CBK && C.o[i] === CON)
      case 'allIn': return n(i => C.m[i] === INB || isText(i)); case 'allDone': return n(i => handled(i) || C.o[i] === DONE); case 'txtIn': return n(isText); case 'txtDone': return n(i => C.o[i] === DONE); case 'txtWait': return i => C.o[i] === DONE ? C.tw[i] : 0; case 'txtSec': return i => C.tx[i]
      case 'latSum': return i => C.lt[i] < 0 ? 0 : C.lt[i]; case 'jitSum': return i => C.jt[i]; case 'lossSum': return i => C.ls[i] / 100; case 'netCnt': return n(i => C.lt[i] >= 0)
      case 'csatSent': return n(i => !!(C.fl[i] & 32)); case 'csatCnt': return n(i => C.cs[i] > 0); case 'csatSum': return i => C.cs[i]; case 'csatHigh': return n(i => C.cs[i] >= 4); case 'csatLow': return n(i => C.cs[i] > 0 && C.cs[i] <= 2)
      case 'aiSum': return n(i => !!(C.fl[i] & 4)); case 'aiRisk': return n(i => !!(C.fl[i] & 8)); case 'aiNeg': return n(i => !!(C.fl[i] & 16)); default: throw new Error('모르는 측정값: ' + k)
    }
  }
  const STATES: Record<string, (s: string) => boolean> = { login: s => s === 'LOGIN', aux: s => s !== 'LOGIN', stBreak: s => s === 'BREAK', stMeal: s => s === 'MEAL', stTrain: s => s === 'TRAINING', stAway: s => s === 'AWAY' || s === 'MISSED', stWork: s => s === 'WORK' }
  const todayTime = (t: number): TimeRows => { const o = { d: [] as number[], mi: [] as number[], a: [] as number[], s: [] as number[], v: [] as number[] }, di = D.days.length - 1; for (const [a, st, from, to0] of D.aux) { const to = Math.min(to0, t); for (let x = from; x < to;) { const e = Math.min((Math.floor(x / 1800) + 1) * 1800, to); o.d.push(di); o.mi.push(Math.floor(x / 1800) * 30); o.a.push(a); o.s.push(code('state', st)); o.v.push(e - x); x = e } } return o }

  type Acc = Map<number, { keys: (string | null)[]; v: Float64Array }>
  const scan = (acc: Acc, off: number, width: number, n: number, day: ArrayLike<number>, from: number, to: number, dims: Dim[], filters: [Dim, string[]][], ms: ((i: number) => number)[], max: boolean[], ok: ((i: number) => boolean) | null) => {
    const fs = filters.map(([d, v]) => { const memo = new Map<number, boolean>(); return (i: number) => { const c = d.code(i); let r = memo.get(c); if (r == null) memo.set(c, r = c < 0 ? v.includes('(없음)') : v.includes(d.key(c))); return r } })
    for (let i = 0; i < n; i++) {
      if (day[i] < from || day[i] > to || ok && !ok(i) || !fs.every(f => f(i))) continue
      let k = 0; for (const d of dims) k = k * 2000 + d.code(i) + 1
      let g = acc.get(k); if (!g) acc.set(k, g = { keys: dims.map(d => { const c = d.code(i); return c < 0 ? null : d.key(c) }), v: new Float64Array(width) })
      for (let j = 0; j < ms.length; j++) { const x = ms[j](i); g.v[off + j] = max[j] ? Math.max(g.v[off + j], x) : g.v[off + j] + x }
    }
  }
  const label = (dim: string, k: string | null) => k == null ? cat.labels.none[dim] ?? '없음' : k !== 'EXT' && (dim === 'center' || dim === 'xferCenter') ? D.centers.find(c => c.id === k)!.name : k !== 'EXT' && (dim === 'queue' || dim === 'xferTo') ? D.queues.find(c => c.id === k)!.name : dim === 'agent' ? D.agents.find(c => c.id === k)!.name : dim === 'hour' ? p2(+k) + '시' : /^min/.test(dim) ? `${p2(Math.floor(+k / 60))}:${p2(+k % 60)}` : dim === 'quarter' ? k.replace('-Q', '년 ') + '분기' : dim === 'year' ? k + '년' : dim === 'week' ? k.slice(5).replace('-', '/') + ' 주' : cat.labels[dim]?.[k] ?? k
  const rank = (dim: string, k: string) => ['dow', 'hour', 'min30', 'min15', 'min1', 'waitBand'].includes(dim) ? +k : dim === 'center' || dim === 'xferCenter' ? (cIds.indexOf(k) + 1 || 1e6) : dim === 'queue' || dim === 'xferTo' ? (D.queues.findIndex(q => q.id === k) + 1 || 1e6) : dim === 'agent' ? aIds.indexOf(k) : 0
  const part = (q: Query, fromD: string, toD: string, dims: string[], t: number): Row[] => {
    const sl = q.slSec ?? 30, re = q.reHours ?? 24, need = [...new Set(q.metrics.flatMap(k => { const m = cat.metrics.find(x => x.key === k); if (!m) throw new Error('모르는 지표: ' + k); return [...m.num, ...m.den] }).map(x => x.replace('-', '')))], st = need.filter(x => cat.stateMeasures.includes(x)), ct = need.filter(x => !cat.stateMeasures.includes(x)), keys = [...ct, ...st]
    const fl = Object.entries(q.filters ?? {}).filter(f => f[1].length), isState = (d: string) => cat.dims.find(x => x.key === d)!.state, stateOk = st.length > 0 && dims.every(isState) && fl.every(f => isState(f[0]))
    let a = D.days.findIndex(d => d >= fromD), b = D.days.length - 1; while (b >= 0 && D.days[b] > toD) b--; if (a < 0) a = 1e9
    const acc: Acc = new Map()
    if (ct.length) scan(acc, 0, keys.length, N, C.d, a, b, dims.map(dimC), fl.map(f => [dimC(f[0]), f[1]]), ct.map(m => measure(m, sl, re, t)), ct.map(m => m === 'waitMax'), i => shown(i, t))
    if (stateOk) for (const x of [T as TimeRows, todayTime(t)]) { const ss = D.dict.state; scan(acc, ct.length, keys.length, x.d.length, x.d, a, b, dims.map(d => dimT(x, d)), fl.map(f => [dimT(x, f[0]), f[1]]), st.map(m => (i: number) => STATES[m](ss[x.s[i]]) ? x.v[i] : 0), st.map(() => false), null) }
    if (!dims.length && !acc.size) acc.set(0, { keys: [], v: new Float64Array(keys.length) })
    const val = (mk: string, v: Float64Array) => { const m = cat.metrics.find(x => x.key === mk)!, add = (l: string[]) => l.reduce((s, k) => s + (k[0] === '-' ? -v[keys.indexOf(k.slice(1))] : v[keys.indexOf(k)]), 0); if (!stateOk && [...m.num, ...m.den].some(k => cat.stateMeasures.includes(k.replace('-', '')))) return null; const n = add(m.num); if (!m.den.length) return n * m.scale; const d = add(m.den); return d <= 0 ? null : n / d * m.scale }
    const out: Row[] = []; for (const g of acc.values()) { const values = q.metrics.map(m => val(m, g.v)); if (!dims.length || values.some(x => x)) out.push({ keys: g.keys, labels: g.keys.map((k, i) => label(dims[i], k)), values }) }
    return out.sort((x, y) => { for (let i = 0; i < dims.length; i++) { const p = x.keys[i], q = y.keys[i]; if (p === q) continue; if (p == null) return 1; if (q == null) return -1; const c = rank(dims[i], p) - rank(dims[i], q) || (p < q ? -1 : 1); if (c) return c } return 0 })
  }
  const shift = (s: string, n: number, y = 0) => { const d = new Date(s + 'T00:00:00'); d.setFullYear(d.getFullYear() + y); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` }
  const run = (q0: Query, c: string | null, t = now()): Result => {
    const q = { ...q0, filters: { ...q0.filters, ...(c ? { center: [c] } : {}) } }, empty = q.metrics.map(() => null), tot = (a: string, b: string) => part(q, a, b, [], t)[0]?.values ?? empty; let pf: string | null = null, pt: string | null = null
    if (q.compare === 'prev') { const n = Math.round((+new Date(q.to) - +new Date(q.from)) / 864e5) + 1; pf = shift(q.from, -n); pt = shift(q.from, -1) } else if (q.compare === 'year') { pf = shift(q.from, 0, -1); pt = shift(q.to, 0, -1) }
    return { dims: q.dims, metrics: q.metrics, rows: part(q, q.from, q.to, q.dims, t), totals: tot(q.from, q.to), prevRows: pf ? part(q, pf, pt!, q.dims, t) : null, prevTotals: pf ? tot(pf, pt!) : null, prevFrom: pf, prevTo: pt, truncated: false }
  }

  // ── 실시간 ──
  const at = (s: number) => `${D.today}T${p2(Math.floor(s / 3600))}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}`, dayFirst = D.days.map((_, d) => C.d.indexOf(d)), cid = (i: number) => `SIM-${D.days[C.d[i]].replace(/-/g, '')}-${String(i - dayFirst[C.d[i]] + 1).padStart(5, '0')}`
  const snapshot = (t: number) => {
    const n = D.agents.length, cur = new Array(n).fill(null) as (null | { state: string; since: number; i: number })[], last = new Array(n).fill(0), on = new Array(n).fill(false), waiting = D.queues.map(() => 0), oldest = D.queues.map(() => 0); let concurrent = 0
    for (const [a, s, f, to] of D.aux) { if (s === 'LOGIN') { if (f <= t && t < to) { on[a] = true; last[a] = Math.max(last[a], f) } } else if (f <= t && t < to) cur[a] = { state: s, since: f, i: -1 }; else if (to <= t) last[a] = Math.max(last[a], to) }
    for (let k = 0; k < nt; k++) { const i = T0 + k; if (C.s[i] > t) break; if (isText(i)) continue; const enq = tt.enq[k], asg = tt.asg[k], hup = tt.hup[k], a = C.a[i], q = C.q[i]; if (enq >= 0 && enq <= t && t < (asg >= 0 ? asg : hup)) { waiting[q]++; oldest[q] = Math.max(oldest[q], t - enq) } if (t < hup) concurrent++; if (a < 0 || asg > t) continue; if (t < tt.done[k]) { const w = t >= hup; cur[a] = { state: w ? 'ACW' : 'ON_CONTACT', since: w ? hup : asg, i } } else last[a] = Math.max(last[a], tt.done[k]) }
    const agents = D.agents.map((a, x) => { const c = cur[x]; return { id: a.id, state: c?.state ?? (on[x] ? 'AVAILABLE' : 'OFFLINE'), since: c ? at(c.since) : on[x] ? at(last[x]) : null, queueId: c && c.i >= 0 ? D.queues[C.q[c.i]].id : null, contactId: c && c.i >= 0 ? cid(c.i) : null, method: c && c.i >= 0 ? D.dict.method[C.m[c.i]] : null } })
    const queues = D.queues.map((q, x) => { const o = { id: q.id, waiting: waiting[x], oldestSec: oldest[x], staffed: 0, available: 0, onContact: 0, acw: 0, aux: 0 }; D.skills.forEach((s, a) => { if (!s.includes(q.id)) return; const st = agents[a].state; if (st === 'OFFLINE') return; o.staffed++; st === 'AVAILABLE' ? o.available++ : st === 'ON_CONTACT' ? o.onContact++ : st === 'ACW' ? o.acw++ : o.aux++ }); return o })
    return { agents, queues, concurrent }
  }
  const acks = new Map<number, { by: string; at: string }>()
  const alarms = (t: number, c: string | null): Alarm[] => D.alarms.flatMap((a, i) => a.raised > t || c && a.center_id && a.center_id !== c ? [] : [{ id: i + 1, rule_id: a.rule_id, rule_name: a.rule_name, kind: a.kind, center_id: a.center_id, target_id: a.target_id, target: a.target, level: a.crit != null && a.crit <= t ? 'CRIT' : a.level, text: a.crit != null && a.crit <= t ? a.critText! : a.text, raised_at: at(a.raised), cleared_at: a.cleared != null && a.cleared <= t ? at(a.cleared) : null, ack_by: acks.get(i + 1)?.by ?? null, ack_at: acks.get(i + 1)?.at ?? null, channels: a.channels, sent: '대시보드' + ['문자', '메일'].filter(x => a.channels.includes(x)).map(x => `, ${x}(모의)`).join('') + (a.channels.includes('Teams') ? ', Teams(주소 미설정)' : '') } as Alarm]).reverse()
  const REC: [number, number] = [14 * 3600 + 1140, 14 * 3600 + 2700], REC_TEXT = '녹취 파일 저장이 평소보다 늦습니다 (약 4분)', health = (t: number) => [['TRUNK', '회선 인입'], ['IVR', 'IVR 안내'], ['REC', '녹취 저장'], ['AICC', 'AICC 분석']].map(([component, name]) => { const w = component === 'REC' && t >= REC[0] && t < REC[1]; return { component, name, status: w ? 'WARN' : 'OK', note: w ? REC_TEXT : '정상', updated_at: at(w ? REC[0] : 8 * 3600 + 2700) } })
  const log = (() => {
    const l: (Omit<Ev, 'id' | 'at'> & { t: number; c: string | null })[] = [], ag = (t: number, a: number, text: string, level = 'INFO') => l.push({ t, kind: 'AGENT', level, target: D.agents[a].name, text, c: D.agents[a].centerId }), q = (i: number) => D.queues[C.q[i]]?.name ?? '상담그룹'
    for (const [a, s, f, to] of D.aux) if (s === 'LOGIN') { ag(f, a, '로그인'); ag(to, a, '로그아웃') } else ag(f, a, STATE[s], s === 'MISSED' ? 'WARN' : 'INFO')
    for (let k = 0; k < nt; k++) { const i = T0 + k; if (isText(i)) continue; const done = tt.done[k], ce = cIds[centerOf(i)]; if (C.a[i] >= 0) { ag(tt.asg[k], C.a[i], `통화 시작 · ${q(i)}${C.m[i] === OUT ? ' 아웃바운드' : C.m[i] === CBK ? ' 콜백' : ''}`); if (done > tt.hup[k]) ag(tt.hup[k], C.a[i], '후처리') }
      const text = C.fl[i] & 8 ? '위험 상담 감지' : C.fl[i] & 1 ? '호전환' : C.o[i] === QAB ? `${C.w[i]}초 기다린 뒤 ${C.fl[i] & 2 ? '콜백 요청' : '포기'}` : ''; if (text) l.push({ t: done, kind: 'CALL', level: C.fl[i] & 8 ? 'WARN' : 'INFO', target: q(i), text: `${text} · ${cid(i)}`, c: ce }) }
    for (const a of D.alarms) { l.push({ t: a.raised, kind: 'ALARM', level: a.level, target: a.target, text: `${a.rule_name} · ${a.text}`, c: a.center_id }); if (a.crit != null) l.push({ t: a.crit, kind: 'ALARM', level: 'CRIT', target: a.target, text: `${a.rule_name} · ${a.critText}`, c: a.center_id }); if (a.cleared != null && (a.level === 'CRIT' || a.crit != null)) l.push({ t: a.cleared, kind: 'ALARM', level: 'INFO', target: a.target, text: a.rule_name + ' 해제', c: a.center_id }) }
    l.push({ t: REC[0], kind: 'SYSTEM', level: 'WARN', target: '녹취 저장', text: REC_TEXT, c: null }, { t: REC[1], kind: 'SYSTEM', level: 'INFO', target: '녹취 저장', text: '정상으로 돌아옴', c: null })
    return l.sort((a, b) => a.t - b.t).map((e, i) => ({ ...e, id: i + 1, at: at(e.t) }))
  })()
  // 서버 자원: 백엔드 SimResources 와 같은 계산 (동시 통화와 시각으로 정함)
  const SRV: [string, string, string, number[]][] = [['gw-1', 'AI 연동 G/W 1', '통화 음성·이벤트 중계', [18, 45, 34, 14, -1, 0, 41]], ['gw-2', 'AI 연동 G/W 2', '통화 음성·이벤트 중계', [17, 44, 33, 14, -1, 0, 40]], ['was-1', 'AICC WAS 1', 'Agent Assist·통합 어드민', [21, 38, 47, 18, -1, 0, 46]], ['was-2', 'AICC WAS 2', 'Agent Assist·통합 어드민', [20, 37, 46, 18, -1, 0, 45]],
    ['gpu-1', 'sLLM·요약 GPU 1', '요약·답변 생성·검색', [14, 24, 41, 10, 22, 62, 63]], ['gpu-2', 'sLLM·요약 GPU 2', '요약·답변 생성·검색', [13, 23, 40, 10, 20, 60, 62]], ['cc-1', '통합관리콘솔', '통계·전광판·모니터링', [11, 12, 38, 6, -1, 0, 31]], ['db-1', 'DB (RDS)', '상담·통계 데이터', [19, 30, 52, 9, -1, 0, 57]]]
  const r1 = (v: number) => Math.round(Math.min(99, Math.max(1, v)) * 10) / 10, lvl = (...v: (number | null)[]) => { const m = Math.max(0, ...v.filter((x): x is number => x != null)); return m >= 90 ? 'CRIT' : m >= 80 ? 'WARN' : 'OK' }
  const servers = (t: number, concurrent: number) => { const load = Math.min(1, concurrent / 100), m = t / 60; return SRV.map(([id, name, role, n], k) => { const w = Math.sin(m / 7 + k * 1.7) * .5 + Math.sin(m / 2.3 + k * .9) * .5, cpu = r1(n[0] + n[1] * load + 4 * w), mem = r1(n[2] + n[3] * load + 1.5 * w), gpu = n[4] < 0 ? null : r1(n[4] + n[5] * load + 5 * w), gpuMem = n[4] < 0 ? null : r1(78 + 6 * load), disk = r1(n[6] + .3 * w); return { id, name, role, cpu, mem, gpu, gpuMem, disk, status: lvl(cpu, mem, gpu, disk), at: at(t) } }) }
  const status = (t: number) => ({ mode: '모의 데이터', simulated: true, demoClock: true, lastSnapshot: at(t), lastIngest: at(t), error: null })
  const live = (c: string | null, t = now()): LiveData => {
    const s = snapshot(t), q = (dims: string[], metrics: string[]) => run({ from: D.today, to: D.today, dims, metrics }, c, t), by = (d: string, m: string[]) => Object.fromEntries(q([d], m).rows.filter(r => r.keys[0] != null).map(r => [r.keys[0]!, r.values])), qv = by('queue', QUEUE), av = by('agent', AGENT), al = alarms(t, c).filter(a => !a.cleared_at)
    return { at: at(t), clock: status(t), total: q([], TOTAL).totals, totalKeys: TOTAL, concurrent: c ? s.agents.filter((a, i) => a.state === 'ON_CONTACT' && D.agents[i].centerId === c).length : s.concurrent, queues: s.queues.filter((_, i) => !c || D.queues[i].centerId === c).map(x => ({ id: x.id, now: x, today: qv[x.id] ?? QUEUE.map(() => null) })), queueKeys: QUEUE, agents: s.agents.filter((_, i) => !c || D.agents[i].centerId === c).map(x => ({ id: x.id, now: x, today: av[x.id] ?? AGENT.map(() => null) })), agentKeys: AGENT, hours: by('hour', HOUR), hourKeys: HOUR, alarms: [...al.filter(a => a.level === 'CRIT'), ...al.filter(a => a.level !== 'CRIT')], events: [], health: health(t), servers: servers(t, s.concurrent), serversFrom: '모의 데이터' }
  }

  // ── 통화이력 ──
  const contact = (i: number) => { const sec = C.s[i], n = (v: number) => v < 0 ? null : v, dc = (d: keyof Data['dict'], v: number) => v < 0 ? null : D.dict[d][v]; return { contact_id: cid(i), initiated_at: `${D.days[C.d[i]]}T${p2(Math.floor(sec / 3600))}:${p2(Math.floor(sec / 60) % 60)}:${p2(sec % 60)}`, method: D.dict.method[C.m[i]], outcome: D.dict.outcome[C.o[i]], dnis: dc('dnis', C.dn[i]), ivr_stage: dc('stage', C.st[i]), queue_id: C.q[i] < 0 ? null : D.queues[C.q[i]].id, agent_id: C.a[i] < 0 ? null : aIds[C.a[i]], center_id: cIds[centerOf(i)], ctype: dc('ctype', C.ct[i]), customer_disp: `010-****-${String(C.cu[i] * 7 % 10000).padStart(4, '0')}`, ivr_sec: C.iv[i], queue_sec: C.w[i], talk_sec: C.tk[i], hold_sec: C.hd[i], acw_sec: C.ac[i], transferred: !!(C.fl[i] & 1), cb_request: !!(C.fl[i] & 2), ai_summary: !!(C.fl[i] & 4), ai_risk: !!(C.fl[i] & 8), ai_negative: !!(C.fl[i] & 16), gap_prev_min: n(C.gp[i]), quality: C.ql[i] < 0 ? null : C.ql[i] / 100, quality_issue: dc('issue', C.is[i]), end_reason: dc('end', C.en[i]) } }
  const more = (i: number) => ({ xfer_to: C.xt[i] < 0 ? null : C.xt[i] === EXT ? 'EXT' : D.queues[C.xt[i]].id, latency_ms: C.lt[i] < 0 ? null : C.lt[i], jitter_ms: C.lt[i] < 0 ? null : C.jt[i], loss_pct: C.lt[i] < 0 ? null : C.ls[i] / 100, csat_sent: !!(C.fl[i] & 32), csat: C.cs[i] || null, txt_wait: C.tw[i], txt_sec: C.tx[i] })
  const LINK: [string, string][] = [['centers', 'center'], ['queues', 'queue'], ['agents', 'agent'], ['methods', 'method'], ['outcomes', 'outcome'], ['ctypes', 'ctype'], ['stages', 'ivrStage'], ['dnis', 'dnis'], ['dows', 'dow'], ['hours', 'hour'], ['channels', 'channel'], ['xferTos', 'xferTo'], ['xferCenters', 'xferCenter']]
  const search = (s: any, c: string | null) => {
    const t = now(), fs: ((i: number) => boolean)[] = [i => shown(i, t), i => D.days[C.d[i]] >= s.from && D.days[C.d[i]] <= s.to]; if (c) fs.push(i => cIds[centerOf(i)] === c)
    for (const [f, d] of LINK) if (s[f]?.length) { const x = dimC(d); fs.push(i => { const k = x.code(i); return k >= 0 && s[f].includes(x.key(k)) }) }
    if (s.text?.trim()) fs.push(i => cid(i).includes(s.text.trim())); if (s.phone) fs.push(i => String(C.cu[i] * 7 % 10000).padStart(4, '0').endsWith(s.phone)); if (s.minTalk != null) fs.push(i => C.tk[i] >= s.minTalk); if (s.minWait != null) fs.push(i => C.w[i] >= s.minWait)
    if (s.reentry) fs.push(i => C.gp[i] >= 0 && C.gp[i] <= 1440); if (s.risk) fs.push(i => !!(C.fl[i] & 8)); if (s.lowQuality) fs.push(i => C.ql[i] >= 0 && C.ql[i] < 350); if (s.transferred) fs.push(i => !!(C.fl[i] & 1)); if (s.lowCsat) fs.push(i => C.cs[i] > 0 && C.cs[i] <= 2)
    const out: number[] = []; for (let i = N - 1; i >= 0; i--) if (fs.every(f => f(i))) out.push(i)
    const k = String(s.sort ?? 'time'), asc = k[0] === '+', col = { wait: C.w, talk: C.tk, acw: C.ac, quality: C.ql }[k.replace('+', '')]
    if (col) out.sort((a, b) => col === C.ql && (col[a] < 0) !== (col[b] < 0) ? (col[a] < 0 ? 1 : -1) : (col[b] - col[a]) * (asc ? -1 : 1)); else if (asc) out.reverse()
    return out
  }
  const csv = (rows: unknown[][]) => new Blob(['\uFEFF' + rows.map(r => r.map(o => { let v = o == null ? '' : String(o); if (typeof o !== 'number' && /^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v }).join(',')).join('\r\n')], { type: 'text/csv' })

  let me = D.accounts[0]; const audit: Record<string, unknown>[] = [], note = (action: string, detail: string) => audit.unshift({ id: audit.length + 1, at: at(now()), account: `${me.name} (${me.title})`, action, detail })
  const need = (p: string) => { if (!me.perms.includes(p)) throw new Error('이 기능을 쓸 권한이 없습니다.') }
  type Rep = Saved & { centerId: string | null }

  // ── 운영 설정: 서버의 OpsStore 와 같은 규칙. 바꾼 내용은 이 브라우저에만 남는다 ──
  const kindOf = (k: string) => { const d = D.opsSchema.find(x => x.key === k); if (!d) throw new Error('없는 항목입니다.'); return d }, all = (k: string) => store.get<Doc[] | null>('ops.' + k, null) ?? D.ops[k], put = (k: string, l: Doc[]) => { try { store.set('ops.' + k, l) } catch { throw new Error('저장 공간이 부족합니다. 그림 크기를 줄여 주세요.') } }
  const docs = (k: string, t: number): Doc[] => all(k).filter(d => !['batchlog', 'msg'].includes(k) || d.at <= at(t)).map(d => k === 'batchlog' && d.state === '실행 중' && secOf(d.at) + d.sec <= t ? { ...d, state: '성공', msg: '정상 완료' } : d), secOf = (s: string) => +s.slice(11, 13) * 3600 + +s.slice(14, 16) * 60 + +(s.slice(17, 19) || 0)
  const mineOnly = (k: string, l: Doc[]) => { const c = me.centerId; l = c ? l.filter(d => d.center === c || !d.center && k !== 'wallkey' && k !== 'account') : l; return k === 'batchlog' || k === 'msg' ? [...l].sort((a, b) => a.at < b.at ? 1 : -1) : k === 'route' ? [...l].sort((a, b) => a.order - b.order) : k === 'holiday' ? [...l].sort((a, b) => a.date < b.date ? -1 : 1) : l }
  const writable = (k: string) => { const d = kindOf(k); need(d.perm); if (me.centerId && !d.center) throw new Error('모든 센터가 함께 쓰는 설정이라 본사 계정만 바꿀 수 있습니다.'); return d }, owned = (k: string, id: string) => { const d = docs(k, now()).find(x => x.id === id); if (!d) throw new Error('없는 항목입니다.'); if (me.centerId && d.center !== me.centerId) throw new Error('우리 센터 것만 바꿀 수 있습니다.'); return d }
  const nameOf = (d: Doc) => d.name || d.title || d.no || d.phone || ''
  const save = (k: string, b: Doc) => {
    const def = writable(k), old = b.id ? owned(k, b.id) : null; let d: Doc
    if (k === 'wall') { d = { ...b }; if (!d.name?.trim()) throw new Error('전광판 이름을 넣어 주세요.') } else {
      d = { id: b.id }; for (const f of def.fields) { let v = b[f.key]; if (typeof v === 'string') v = v.trim(); if (f.type === 'key') v = old?.key && !b.newKey ? old.key : [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join(''); else if (f.type === 'bool') v = !!v; else if (f.type === 'multi') v ??= []
        if (f.req && (v == null || v === '' || Array.isArray(v) && !v.length)) throw new Error(`${eul(f.name)} 넣어 주세요.`); if (f.type === 'number' && v != null && v !== '') { v = +v; if (isNaN(v) || v < (f.min ?? -1e9) || v > (f.max ?? 1e9)) throw new Error(`${f.name} 값은 ${f.min ?? 0}~${f.max ?? ''} 사이로 넣어 주세요.`) } else if (f.type === 'number') continue
        if (f.type === 'phone' && v) { const n = String(v).replace(/[^0-9*]/g, ''); if (!/^\d{2,3}[\d*]{3,4}\d{4}$/.test(n)) throw new Error(`${eul(f.name)} 확인해 주세요.`); v = n.replace(/^(\d{2,3}?)[\d*]{3,4}(\d{4})$/, '$1-****-$2') } d[f.key] = v ?? '' }
      if (d.from && d.to && d.to < d.from) throw new Error('종료일이 시작일보다 빠릅니다.'); if (d.open && d.close <= d.open) throw new Error('종료 시각이 시작 시각보다 빠릅니다.') }
    if (me.centerId && d.center !== me.centerId) throw new Error('센터를 우리 센터로 골라 주세요.'); if (k === 'account' && d.id === me.id && (!d.on || !d.perms.includes('setting'))) throw new Error('지금 쓰는 계정의 관리 권한은 뺄 수 없습니다.')
    const uq = k === 'ext' ? 'no' : k === 'reason' ? 'code' : ''; if (uq && all(k).some(x => x.id !== d.id && x[uq] === d[uq])) throw new Error(`이미 쓰고 있는 ${uq === 'no' ? '내선번호' : '코드'}입니다.`)
    const l = all(k); d.id ||= k === 'queue' ? 'Q' + p2(l.length + 1) : k === 'agent' ? 'A' + String(l.length + 1).padStart(3, '0') : 'u' + Date.now().toString(36); d._by = me.name; const x = new Date(); d._at = `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}T${p2(x.getHours())}:${p2(x.getMinutes())}:00`
    put(k, old ? l.map(x => x.id === d.id ? d : x) : [...l, d]); sync(); note(`${def.name} ${old ? '변경' : '추가'}`, nameOf(d)); return d
  }
  /** 고친 상담그룹·상담사·계정을 필터와 통계 이름에도 반영한다. 이미 계산에 쓰인 순서는 그대로 둔다 */
  function sync() {
    for (const q of store.get<Doc[]>('ops.queue', [])) { const x = D.queues.find(k => k.id === q.id), v = { name: q.name, centerId: q.center, dnis: q.dnis, slTarget: q.slTarget }; if (x) Object.assign(x, v); else { D.queues.push({ id: q.id, ...v }); qC.push(cIds.indexOf(q.center)) } }
    for (const a of store.get<Doc[]>('ops.agent', [])) { const x = D.agents.find(k => k.id === a.id), v = { name: a.name, centerId: a.center, team: a.team }; if (x) Object.assign(x, v); else { D.agents.push({ id: a.id, ...v }); D.skills.push(a.skills); aIds.push(a.id); aC.push(cIds.indexOf(a.center)); if (!teams.includes(a.team)) teams.push(a.team); aT.push(teams.indexOf(a.team)) } }
    const ac = store.get<Doc[] | null>('ops.account', null); if (ac) { D.accounts.splice(0, 99, ...ac.filter(a => a.on).map(a => ({ id: a.id, name: a.name, title: a.title, centerId: a.center || null, perms: a.perms }) as Account)); me = D.accounts.find(a => a.id === me.id) ?? D.accounts[0] }
  }
  sync()
  const action = (k: string, id: string, act: string, t: number) => {
    writable(k); const job = (j: string) => docs('batch', t).find(x => x.id === j)!, l = docs('batchlog', t), run = (j: string, how: string) => { if (l.some(x => x.job === j && x.state === '실행 중')) throw new Error('이미 실행 중입니다.'); note('배치 ' + how, job(j).name); return { id: 'D' + Date.now().toString(36), at: at(t), job: j, state: '실행 중', sec: Math.min(20, job(j).sec ?? 10), rows: 200 + Math.floor(Math.random() * 3000), how, msg: '처리 중', center: '', _by: me.name } as Doc }
    if (k === 'check') { const bad = l.some(x => x.state === '실패' && !x.again); put(k, all(k).map(d => ({ ...d, at: at(t), ...(d.item.startsWith('배치') ? { state: bad ? '주의' : '정상', msg: bad ? '실패한 배치가 남아 있음' : '실패한 배치 없음' } : {}) }))); note('일일 점검 실행', at(t).replace('T', ' ')) }
    else if (k === 'batch') put('batchlog', [...all('batchlog'), run(id, '직접 실행')])
    else { const d = owned(k, id); if (act === 'retry') { if (!['실패', '중지'].includes(d.state)) throw new Error('실패하거나 멈춘 작업만 다시 실행할 수 있습니다.'); const n = run(d.job, '재처리'); put(k, [...all(k).map(x => x.id === id ? { ...x, again: true } : x), n]) } else { if (d.state !== '실행 중') throw new Error('이미 끝난 작업입니다.'); put(k, all(k).map(x => x.id === id ? { ...x, state: '중지', sec: t - secOf(x.at), msg: `${me.name} 님이 멈춤` } : x)); note('배치 중지', job(d.job).name) } }
    return { ok: true }
  }
  const legacy = (arg: URLSearchParams) => {
    if (me.centerId) throw new Error('기존 통계는 센터 구분이 없어 본사 계정만 볼 수 있습니다.')
    const L = D.legacy, by = arg.get('by')!, from = arg.get('from')!, to = arg.get('to')!, qs = arg.getAll('queues'), m = new Map<string, number[]>(), key = L.days.map(d => by === 'day' ? d : by === 'month' ? d.slice(0, 7) : by === 'quarter' ? `${d.slice(0, 4)}-Q${Math.floor((+d.slice(5, 7) + 2) / 3)}` : by === 'year' ? d.slice(0, 4) : by === 'dow' ? String((new Date(d + 'T00:00:00').getDay() + 6) % 7 + 1) : '')
    for (let i = 0; i < L.cols.d.length; i++) { const d = L.cols.d[i], q = L.queues[L.cols.q[i]]; if (L.days[d] < from || L.days[d] > to || qs.length && !qs.includes(q)) continue; const k = by === 'queue' ? q : key[d], g = m.get(k) ?? [0, 0, 0, 0, 0, 0]; for (let j = 0; j < 6; j++) g[j] += L.cols[String(j) as '0'][i]; m.set(k, g) }
    const last = L.days[L.days.length - 1]; return { from: L.days[0], to: last, queues: L.queues, rows: [...m].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, v]) => [k, ...v]) }
  }

  async function handle(method: string, path: string, body?: any): Promise<any> {
    const u = new URL(path, 'http://x'), seg = u.pathname.slice(1).split('/'), arg = u.searchParams, t = now(), c = me.centerId, reps = () => store.get<Rep[]>('reports', [])
    switch (method + ' ' + seg[0]) {
      case 'POST login': me = D.accounts.find(a => a.id === body.id)!; return me
      case 'GET boot': return { me, accounts: D.accounts, catalog: cat, status: status(t), today: D.today, ready: true, ops: D.opsSchema, trunkLines: D.trunkLines, dataFrom: D.days[0], assistUrl: '', centers: D.centers.filter(x => !c || x.id === c), queues: D.queues.filter(x => !c || x.centerId === c), agents: D.agents.filter(x => !c || x.centerId === c) }
      case 'GET live': need('live'); return live(c)
      case 'POST query': need('stats'); return run(body, c)
      case 'GET values': return [...(seg[1] === 'team' ? D.agents.filter(a => !c || a.centerId === c).map(a => a.team).filter((x, i, l) => l.indexOf(x) === i) : D.dict[({ ctype: 'ctype', ivrStage: 'stage', dnis: 'dnis' } as const)[seg[1] as 'ctype']])].sort()
      case 'POST monitor': need('monitor'); note(body.capability === 'BARGE' ? '통화 개입' : '통화 감청', `${D.agents.find(a => a.id === body.agentId)?.name} · ${body.contactId}`); return { ok: true, simulated: true, message: '시연 모드라 실제 통화에 연결하지 않았습니다. Amazon Connect에 연결하면 관리자 소프트폰(CCP) 창에서 소리가 들립니다.', ccpUrl: null }
      case 'POST contacts': { need('contact'); const l = search(body, c); return { total: l.length, rows: l.slice(body.page * body.size, (body.page + 1) * body.size).map(contact) } }
      case 'GET contacts': { need('contact'); const id = decodeURIComponent(seg[1]), d = D.days.findIndex(x => x.replace(/-/g, '') === id.slice(4, 12)), i = dayFirst[d] + +id.slice(13) - 1; if (d < 0 || !(i < N)) throw new Error('통화를 찾을 수 없습니다.'); const x = { ...contact(i), ...more(i) }, others = []; for (let k = N - 1; k >= 0 && others.length < 8; k--) if (C.cu[k] === C.cu[i] && k !== i && shown(k, t) && (+dayAt[C.d[i]] - +dayAt[C.d[k]]) <= 30 * 864e5) others.push(contact(k)); return { contact: x, others } }
      case 'GET events': { need('event'); const k = arg.get('kind'), x = arg.get('text') ?? '', p = +(arg.get('page') ?? 0), l = arg.get('day') === D.today ? log.filter(e => e.t <= t && (!c || !e.c || e.c === c) && (!k || e.kind === k) && (!x || (e.target + e.text).includes(x))).reverse() : []; return { total: l.length, rows: l.slice(p * 100, p * 100 + 100) } }
      case 'GET alarms': need('event'); return arg.get('from')! <= D.today && arg.get('to')! >= D.today ? alarms(t, c) : []
      case 'POST alarms': acks.set(+seg[1], { by: me.name, at: at(t) }); return { updated: 1 }
      case 'GET talk': return { lines: D.talks[arg.get('queue') ?? ''] ?? D.talks.Q01, note: '' }
      case 'POST coach': need('monitor'); note('코칭 메시지', `${D.agents.find(a => a.id === body.agentId)?.name} · ${body.text}`); return { ok: true, message: '코칭 메시지를 남겼습니다. 시연 모드라 상담사 화면에는 뜨지 않습니다.' }
      case 'GET ops': { const k = kindOf(seg[1]); need(['wall', 'notice'].includes(k.key) ? 'live' : k.perm); return mineOnly(k.key, docs(k.key, t)) }
      case 'POST ops': return seg.length > 2 ? action(seg[1], seg[2], seg[3], t) : save(seg[1], body)
      case 'DELETE ops': { const k = writable(seg[1]), d = owned(k.key, seg[2]); if (k.key === 'account' && d.id === me.id) throw new Error('지금 쓰는 계정은 지울 수 없습니다.'); if ((k.key === 'queue' || k.key === 'agent') && D.ops[k.key].some(x => x.id === d.id)) throw new Error('상담 기록이 있어 지울 수 없습니다. 과거 통계가 사라지지 않게 남겨 둡니다.'); put(k.key, all(k.key).filter(x => x.id !== d.id)); if (k.key === 'account') sync(); if (k.key === 'queue') D.queues.splice(D.queues.findIndex(q => q.id === d.id), 1); if (k.key === 'agent') { const i = aIds.indexOf(d.id); for (const l of [D.agents, D.skills, aIds, aC, aT] as unknown[][]) l.splice(i, 1) } note(k.name + ' 삭제', nameOf(d)); return { ok: true } }
      case 'GET legacy': need('stats'); return legacy(arg)
      case 'FILE legacy': { need('export'); const x = legacy(arg); note('기존 통계 내려받기', `${arg.get('from')}~${arg.get('to')} · ${x.rows.length}행`); return csv([['구분', '인입호', '응답호', '포기호', '기준시간 안 응답', '총 대기(초)', '총 통화(초)'], ...x.rows]) }
      case 'GET rules': return D.rules
      case 'PUT rules': need('rule'); Object.assign(D.rules.find(r => r.id === +seg[1])!, body); note('알림 규칙 변경', body.name); return { ok: true }
      case 'PUT queues': need('rule'); D.queues.find(q => q.id === seg[1])!.slTarget = body.slTarget; put('queue', all('queue').map(d => d.id === seg[1] ? { ...d, slTarget: body.slTarget } : d)); note('SL 목표 변경', `${seg[1]} · ${body.slTarget}%`); return { ok: true }
      case 'GET reports': return reps().filter(r => r.owner === me.id || r.share === 'ALL' || r.share === 'CENTER' && (!c || r.centerId === c))
      case 'POST reports': { need('report'); const l = reps(), id = body.id || Math.max(0, ...l.map(r => r.id)) + 1, d = new Date(); store.set('reports', [{ ...body, id, owner: me.id, ownerName: me.name, centerId: c, updatedAt: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:00` }, ...l.filter(r => r.id !== id)]); return { id } }
      case 'DELETE reports': store.set('reports', reps().filter(r => r.id !== +seg[1])); return { ok: true }
      case 'GET board': return store.get<BoardItem[]>('board.' + me.id, [])
      case 'PUT board': store.set('board.' + me.id, body); return { ok: true }
      case 'GET status': { need('setting'); let n = 0; for (let i = 0; i < N; i++) if (shown(i, t)) n++; return { source: status(t), error: null, clients: 1, tickMs: 5000, contacts: n, from: contact(0).initiated_at, to: at(t), teams: false, hook: false, ctr: false, instance: false, audit } }
      case 'FILE export': { need('export'); const r = run(body, c), si = r.metrics.indexOf(arg.get('sort') ?? ''); if (si >= 0) r.rows.sort((a, b) => ((b.values[si] ?? -1) - (a.values[si] ?? -1)) * (arg.get('desc') === 'true' ? 1 : -1)); if (arg.get('top')) r.rows.length = Math.min(r.rows.length, +arg.get('top')!); const ms = r.metrics.map(k => cat.metrics.find(m => m.key === k)!), rd = (v: number | null, d: number) => v == null ? null : +v.toFixed(d); note('통계 내려받기', `${arg.get('title')} · ${body.from}~${body.to} · CSV ${r.rows.length}행`); return csv([[...r.dims.map(d => cat.dims.find(x => x.key === d)!.name), ...ms.map(m => `${m.name}(${m.unit})`)], ...r.rows.map(x => [...x.labels, ...x.values.map((v, i) => rd(v, ms[i].dec))]), ...(r.dims.length ? [[...r.dims.map((_, i) => i ? '' : '전체'), ...r.totals.map(v => rd(v, 2))]] : [])]) }
      case 'FILE contacts': { need('export'); const l = search(body, c).slice(0, 50000).map(i => ({ ...contact(i), ...more(i) })); note('통화이력 내려받기', `${body.from}~${body.to} · ${l.length}건`); return csv([['상담 ID', '시작 시각', '호 유형', '처리 결과', '고객 번호', '대표번호', '상담그룹', '상담사', '상담유형', '대기(초)', '통화(초)', '보류(초)', '후처리(초)', '품질', '만족도', '전환 받은 곳', '종료'], ...l.map(x => [x.contact_id, x.initiated_at.replace('T', ' '), label('method', x.method), label('outcome', x.outcome), x.customer_disp, x.dnis, x.queue_id && label('queue', x.queue_id), x.agent_id && label('agent', x.agent_id), x.ctype, x.queue_sec, x.talk_sec, x.hold_sec, x.acw_sec, x.quality, x.csat, x.xfer_to && label('xferTo', x.xfer_to), x.end_reason])]) }
      default: throw new Error('이 파일에서는 쓸 수 없는 기능입니다.')
    }
  }
  const subscribe = (cb: (d: LiveData) => void) => { let c = me.centerId; const push = () => cb(live(c)); push(); const i = setInterval(push, 5000); return () => clearInterval(i) }
  return { handle, subscribe }
}
