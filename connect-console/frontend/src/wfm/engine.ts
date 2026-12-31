import type { DemandGroup, Forecast, Metric, Setup, Shift, Staff, TimeOff } from './types'

/* 필요 인원 계산(Erlang C). 서버 Erlang.java 와 같은 식이고 check-parity 가 두 쪽을 비교한다.
   실제 연결에서는 Amazon Connect 가 계산한 값을 보여 주고, 여기 계산은 '가정해 보기'와 휴가 영향 어림에만 쓴다. */
export const SPAN = 900
const wait = (a: number, n: number) => { if (a <= 0) return 0; if (n <= a) return 1; let b = 1; for (let k = 1; k <= n; k++) b = a * b / (k + a * b); return n * b / (n - a * (1 - b)) }
const at = (calls: number, aht: number, n: number, sec: number): [number, number | null] => {
  const a = calls * aht / SPAN; if (calls <= 0) return [100, 0]; if (n <= a) return [0, null]
  const p = wait(a, n); return [100 * (1 - p * Math.exp(-(n - a) * sec / aht)), p * aht / (n - a)]
}
export function service(calls: number, aht: number, agents: number, sec: number): [number, number | null] {
  const n = Math.floor(agents), f = agents - n, x = at(calls, aht, n, sec); if (f < 1e-9) return x
  const y = at(calls, aht, n + 1, sec); return [x[0] + (y[0] - x[0]) * f, x[1] == null || y[1] == null ? y[1] : x[1] + (y[1] - x[1]) * f]
}
export function required(calls: number, aht: number, goal: number, sec: number) { if (calls <= 0 || aht <= 0) return 0; let n = Math.floor(calls * aht / SPAN) + 1; while (n < 2000 && at(calls, aht, n, sec)[0] < goal) n++; return n }

const WEIGHT = { HIGH: 6, MEDIUM: 3, LOW: 1 }
/** 겸임 상담사의 한 시간을 우선순위대로 나눈 몫 */
export const shareOf = (s: Staff | undefined, group: string) => { if (!s) return 0; const sum = s.demandGroups.reduce((a, x) => a + WEIGHT[x.priority], 0), g = s.demandGroups.find(x => x.demandGroupId === group); return g ? WEIGHT[g.priority] / sum : 0 }
export const volume = (f: Forecast) => f.contactVolumeOverride ?? f.contactVolume
export const handle = (f: Forecast) => f.averageHandleTimeOverride ?? f.averageHandleTime
const r1 = (v: number) => Math.round(v * 10) / 10

/** 15분 구간 하나의 필요 인원과 예상 서비스레벨. have 는 배치 인원, shrink 는 갑작스러운 빈자리 비율(%) */
export function metric(id: string, t: string, calls: number, aht: number, have: number, goal: number, sec: number, shrink: number): Metric {
  const k = 1 - shrink / 100, eff = have * k, need = required(calls, aht, goal, sec), sl = service(calls, aht, eff, sec)
  return { demandGroupId: id, at: t, required: need, scheduled: r1(have), requiredWithShrinkage: r1(need / k), scheduledWithShrinkage: r1(eff), shrinkage: shrink, occupancy: eff === 0 ? null : r1(Math.min(100, 100 * calls * aht / SPAN / eff)), serviceLevel: r1(sl[0]), asa: sl[1] == null ? null : r1(sl[1]) }
}
/** 상담 묶음마다 구간별 콜과 평균 처리시간 */
export function demand(groups: DemandGroup[], fc: Forecast[]) {
  const by = new Map<string, string>(); groups.forEach(g => g.queueIds.forEach(q => by.set(q, g.id))); const m = new Map<string, { calls: number; load: number }>()
  for (const f of fc) { const g = by.get(f.queueId); if (!g) continue; const k = g + '|' + f.at, x = m.get(k) ?? { calls: 0, load: 0 }; x.calls += volume(f); x.load += volume(f) * handle(f); m.set(k, x) }
  return m
}
/** 근무표·예측·승인된 휴가로 구간별 필요·배치 인원을 만든다 (모의 데이터용) */
export function metricsOf(setup: Setup, fc: Forecast[], shifts: Shift[], off: TimeOff[], shrink: number): Metric[] {
  const have = new Map<string, number>(), staff = new Map(setup.staff.map(s => [s.agentId, s])), mine = new Map<string, TimeOff[]>(); for (const t of off) if (t.status === 'APPROVED') mine.set(t.agentId, [...(mine.get(t.agentId) ?? []), t])
  for (const s of shifts) { const st = staff.get(s.agentId)!, sh = st.demandGroups.map(g => [g.demandGroupId, shareOf(st, g.demandGroupId)] as const), l = mine.get(s.agentId) ?? []
    for (const a of s.activities) if (!a.activityId && !a.overtime) for (let t = a.start; t < a.end; t = plus(t, 15)) { if (l.some(o => o.start < plus(t, 15) && t < o.end)) continue; for (const [g, v] of sh) have.set(g + '|' + t, (have.get(g + '|' + t) ?? 0) + v) } }
  const d = demand(setup.demandGroups, fc), times = [...new Set(fc.map(f => f.at))].sort(), days = [...new Set(times.map(t => t.slice(0, 10)))]
  return days.flatMap(day => setup.demandGroups.flatMap(g => times.filter(t => t.startsWith(day)).map(t => { const x = d.get(g.id + '|' + t) ?? { calls: 0, load: 0 }; return metric(g.id, t, x.calls, x.calls ? x.load / x.calls : 0, have.get(g.id + '|' + t) ?? 0, g.goalServiceLevelPercentage ?? 80, g.goalServiceLevelSeconds ?? 30, shrink) })))
}
const p2 = (n: number) => String(n).padStart(2, '0')
/** 'YYYY-MM-DDTHH:MM' 에 분을 더한다 (같은 날 안에서만) */
export const plus = (t: string, min: number) => { const m = +t.slice(11, 13) * 60 + +t.slice(14, 16) + min; return `${t.slice(0, 11)}${p2(Math.floor(m / 60))}:${p2(m % 60)}` }
export const minute = (t: string) => +t.slice(11, 13) * 60 + +t.slice(14, 16)
