/** 단독 HTML 의 인력 운영. 서버 SimWfm 과 같은 규칙이며, 휴가 신청·승인은 이 브라우저에만 남는다. */
import { metricsOf, minute, plus } from '../wfm/engine'
import type { Adherence, Balance, Daily, Feed, Forecast, Intraday, Issue, Setup, Shift, TimeOff } from '../wfm/types'

export type WfmData = { setup: Setup; longterm: Daily[]; timeoffs: TimeOff[]; forecast: [string, string, number, number, number | null, number | null][]; intraday: [string, string, string, number, number][]; shifts: [string, string, string][]; balances: number[]; feeds: Feed[] }
type Deps = { agents(): { id: string; name: string; centerId: string; team: string }[]; queueCenter(id: string): string | undefined; queueName(id: string): string; me(): { name: string; centerId: string | null }; now(): number; today: string; aux: [number, string, number, number][]; at(sec: number): string; note(action: string, detail: string): void; get<T>(k: string, d: T): T; set(k: string, v: unknown): void; history(from: string, to: string, interval: string): [string, string, number, number | null, number][]; legacy(from: string, to: string, queue: string): [string, number, number, number, number, number, number][] }
const ACTIVITY = [null, 'ac-break', 'ac-meal', 'ac-train', 'ac-admin'], OPEN = 540, SHRINK = 12, ANNUAL = 'ac-annual', p2 = (n: number) => String(n).padStart(2, '0')
const MESSAGE: Record<string, string> = { CONFLICTING_TIME_OFF_REQUEST: '같은 시간에 다른 휴가가 있습니다.', INSUFFICIENT_USER_TIME_OFF_BALANCE: '남은 휴가가 모자랍니다.', INSUFFICIENT_STAFFING_GROUP_TIME_OFF_ALLOWANCE: '근무조가 함께 쉴 수 있는 인원을 넘습니다.' }
const HEAD = 'QueueName,QueueId,ChannelType,TimeStamp,IntervalDuration,IncomingContactVolume,AverageHandleTime,ContactsHandled'

export function createWfm(W: WfmData, x: Deps) {
  const first = x.agents().map(a => a.id), day = (t: string) => t.slice(0, 10), nowAt = () => x.at(x.now()).slice(0, 19), works = new Set(W.shifts.map(s => s[1]))
  const shifts = (from: string, to: string): Shift[] => W.shifts.filter(s => s[1] >= from && s[1] <= to).map(([agentId, d, code]) => {
    const t = (i: number) => plus(d + 'T00:00', OPEN + i * 15), activities: Shift['activities'] = []; for (let i = 0; i < code.length;) { let e = i; while (e < code.length && code[e] === code[i] && !(e >= 36 && i < 36)) e++; activities.push({ activityId: ACTIVITY[+code[i]], start: t(i), end: t(e), overtime: i >= 36 }); i = e }
    return { shiftId: `sh-${d.replace(/-/g, '')}-${agentId}`, agentId, start: t(0), end: t(code.length), activities } })
  const forecast = (from: string, to: string): Forecast[] => W.forecast.filter(f => day(f[1]) >= from && day(f[1]) <= to).map(f => ({ queueId: f[0], channel: 'VOICE', at: f[1], contactVolume: f[2], averageHandleTime: f[3], contactVolumeOverride: f[4], averageHandleTimeOverride: f[5] }))
  const saved = () => x.get<TimeOff[]>('wfm.timeoff', []), over = (t: TimeOff, a: string, b: string) => t.start < b && a < t.end, alive = (t: TimeOff) => t.status !== 'REJECTED' && t.status !== 'CANCELLED'
  const merged = (from: string, to: string) => { const s = saved(), m = new Map(W.timeoffs.map(t => [t.id, t])); s.forEach(t => m.set(t.id, t)); return [...m.values()].filter(t => over(t, from + 'T00:00', to + 'T24:00')) }
  const balances = (): Balance[] => { const set = x.get<Record<string, number>>('wfm.balance', {}), used: Record<string, number> = {}; for (const t of saved()) if (t.status === 'APPROVED' && t.activityId === ANNUAL) used[t.agentId] = (used[t.agentId] ?? 0) + t.hours; return first.map((id, i) => ({ agentId: id, activityId: ANNUAL, remainingHours: (set[id] ?? W.balances[i]) - (used[id] ?? 0) })) }
  const check = (t: TimeOff): Issue[] => {
    const l: Issue[] = [], add = (code: string) => l.push({ severity: 'ERROR', code }), near = merged(day(t.start), day(t.end)).filter(o => o.id !== t.id && alive(o) && over(o, t.start, t.end)), ag = x.agents(), team = ag.find(a => a.id === t.agentId)?.team, size = ag.filter(a => a.team === team).length
    if (near.some(o => o.agentId === t.agentId)) add('CONFLICTING_TIME_OFF_REQUEST'); if (balances().some(b => b.agentId === t.agentId && b.activityId === t.activityId && b.remainingHours < t.hours)) add('INSUFFICIENT_USER_TIME_OFF_BALANCE')
    if (new Set(near.filter(o => o.status === 'APPROVED' && ag.find(a => a.id === o.agentId)?.team === team).map(o => o.agentId)).size >= Math.ceil(size * .15)) add('INSUFFICIENT_STAFFING_GROUP_TIME_OFF_ALLOWANCE'); return l
  }
  const enforce = (l: Issue[], override: boolean) => { if (l.length && !override) throw new Error(l.map(i => MESSAGE[i.code]).join(' ') + " 그래도 진행하려면 '규칙 무시'를 골라 주세요.") }
  /** 근무 시간(점심 제외, 하루 8시간)과 겹치는 만큼 */
  const hours = (a: string, b: string) => { let h = 0; for (const d of works) { const s = d + 'T09:00' > a ? d + 'T09:00' : a, e = d + 'T18:00' < b ? d + 'T18:00' : b; if (day(s) === d && day(e) === d && s < e) { const v = (minute(e) - minute(s)) / 60; h += v > 5 ? v - 1 : v } } return h }
  const keep = (t: TimeOff) => x.set('wfm.timeoff', [...saved().filter(o => o.id !== t.id), t]), mine = (id: string) => { const a = x.agents().find(o => o.id === id), c = x.me().centerId; if (!a || c && a.centerId !== c) throw new Error('조회 범위 밖의 상담사입니다.'); return a.name }
  const when = (t: TimeOff) => [t.start, t.end].map(v => v.slice(5, 16).replace('T', ' ')).join('~'), text = (s?: string) => (s ?? '').trim()
  const adherence = (): Adherence[] => {
    const t = x.now(), end = Math.min(Math.floor(t / 60), OPEN + 540), real = first.map(() => new Int8Array(1440).fill(-1)), code: Record<string, number> = { LOGIN: 0, BREAK: 1, MEAL: 2, TRAINING: 3, WORK: 4 }
    for (const pass of [true, false]) for (const [a, s, f, to] of x.aux) if ((s === 'LOGIN') === pass) for (let m = Math.floor((f + 59) / 60); m * 60 < to && m < 1440; m++) real[a][m] = code[s] ?? 9
    const off = merged(x.today, x.today).filter(o => o.status === 'APPROVED'); return W.shifts.filter(s => s[1] === x.today).map(([id, d, plan]) => { const i = first.indexOf(id), l = off.filter(o => o.agentId === id); let all = 0, ok = 0; for (let m = OPEN; m < end; m++) { const at = plus(d + 'T00:00', m); if (l.some(o => over(o, at, plus(at, 1)))) continue; all += 60; if (real[i][m] === +plan[Math.floor((m - OPEN) / 15)]) ok += 60 } return { agentId: id, scheduledSec: all, adherentSec: ok } })
  }
  const iso = (d: string, min: number) => new Date(`${d}T${p2(Math.floor(min / 60))}:${p2(min % 60)}:00+09:00`).toISOString().replace('.000Z', 'Z')
  const history = (b: { from: string; to: string; interval: string; map?: Record<string, string> }) => {
    const out = [HEAD], line = (q: string, at: string, n: number, aht: number, done: number) => { const w = x.queueName(q); out.push([/[",\n]/.test(w) ? `"${w.replace(/"/g, '""')}"` : w, q, 'VOICE', at, b.interval === 'legacy' ? 'daily' : b.interval, n, aht, done].join(',')) }
    if (b.interval === 'legacy') {
      if (x.me().centerId) throw new Error('기존 통계는 센터 구분이 없어 본사 계정만 볼 수 있습니다.'); const m = new Map<string, [string, string, number, number, number]>(), l = Object.entries(b.map ?? {}).filter(e => e[1]); if (!l.length) throw new Error('예전 상담그룹을 새 상담그룹에 하나 이상 이어 주세요.')
      for (const [old, q] of l) for (const r of x.legacy(b.from, b.to, old)) { const v = m.get(r[0] + q) ?? [r[0], q, 0, 0, 0]; v[2] += r[1]; v[3] += r[2]; v[4] += r[6]; m.set(r[0] + q, v) }
      for (const v of [...m.values()].sort((p, q) => p[0] + p[1] < q[0] + q[1] ? -1 : 1)) line(v[1], iso(v[0], 0), v[2], v[3] ? Math.round(v[4] / v[3]) : 0, v[3])
    } else for (const [d, k, n, aht, done] of x.history(b.from, b.to, b.interval)) if (n) { const [q, min] = k.split('|'); line(q, iso(d, +min), n, Math.round(aht ?? 0), done) }
    x.note('과거 콜량 내려받기', `${b.from}~${b.to} · ${b.interval} · ${out.length - 1}행`); return new Blob([out.join('\r\n') + '\r\n'], { type: 'text/csv' })
  }

  return function handle(method: string, seg: string[], arg: URLSearchParams, body: any): any {
    const c = x.me().centerId, from = arg.get('from') ?? '', to = arg.get('to') ?? '', S = W.setup, q = (id: string) => !c || x.queueCenter(id) === c, a = (id: string) => !c || x.agents().find(o => o.id === id)?.centerId === c, G = S.demandGroups.filter(g => g.queueIds.some(q))
    switch (method + ' ' + seg[0]) {
      case 'GET setup': { const staff = S.staff.filter(s => a(s.agentId)); return { ...S, demandGroups: G, staff, staffingGroups: S.staffingGroups.filter(g => staff.some(s => s.staffingGroupId === g.id)) } }
      case 'GET forecast': return forecast(from, to).filter(f => q(f.queueId))
      case 'GET longterm': return W.longterm.filter(f => q(f.queueId))
      case 'GET intraday': { const n = nowAt(), last = W.intraday.map(i => i[2]).filter(t => t <= n).sort().pop(); return W.intraday.filter(i => i[2] === last && q(i[0])).map((i): Intraday => ({ queueId: i[0], channel: 'VOICE', at: i[1], createdAt: i[2], contactVolume: i[3], averageHandleTime: i[4] })) }
      case 'GET metrics': return metricsOf(S, forecast(from, to), shifts(from, to), merged(from, to), SHRINK).filter(m => G.some(g => g.id === m.demandGroupId))
      case 'GET shifts': return shifts(from, to).filter(s => a(s.agentId))
      case 'GET timeoffs': return { rows: merged(from, to).filter(t => a(t.agentId)).map(t => t.status === 'AWAITING_APPROVAL' ? { ...t, issues: check(t) } : t).sort((p, r) => p.start + p.id < r.start + r.id ? -1 : 1), balances: balances().filter(b => a(b.agentId)) }
      case 'GET adherence': return adherence().filter(r => a(r.agentId))
      case 'GET feeds': return { simulated: true, lake: false, accessUrl: '', cacheSec: 600, rows: W.feeds }
      case 'POST refresh': return { ok: true }
      case 'POST timeoffs': {
        const n = nowAt(); if (seg.length > 1) {
          const [, agent, id, act] = seg, t = merged('2000-01-01', '2100-01-01').find(o => o.id === id && o.agentId === agent), who = mine(agent); if (!t) throw new Error('없는 휴가입니다.'); if (t.start <= n) throw new Error('이미 시작된 휴가는 여기서 바꿀 수 없습니다.'); if (!(t.status === 'AWAITING_APPROVAL' || act === 'cancel' && t.status === 'APPROVED')) throw new Error('이미 처리된 신청입니다.'); if (act === 'approve') enforce(check(t), body.override)
          const r = { ...t, status: { approve: 'APPROVED', reject: 'REJECTED', cancel: 'CANCELLED' }[act]!, description: text(body.description) || t.description, updatedAt: n, updatedBy: x.me().name, issues: [] }; keep(r); x.note('휴가 ' + { approve: '승인', reject: '반려', cancel: '취소' }[act], `${who} · ${when(r)}${body.override ? ' · 규칙 무시' : ''}`); return r }
        const who = mine(body.agentId), s = body.start.slice(0, 16), e = body.end.slice(0, 16); if (!(s < e)) throw new Error('휴가 시작과 끝을 확인해 주세요.'); if (s <= n) throw new Error('지난 시각에는 휴가를 넣을 수 없습니다.'); if (!S.activities.some(v => v.id === body.activityId && v.type === 'LEAVE')) throw new Error('휴가 종류를 골라 주세요.')
        const h = hours(s, e); if (!h) throw new Error('근무일과 근무 시간을 골라 주세요.'); const t: TimeOff = { id: 'u' + Date.now().toString(36), agentId: body.agentId, activityId: body.activityId, start: s, end: e, status: body.approve ? 'APPROVED' : 'AWAITING_APPROVAL', hours: h, description: text(body.description), updatedAt: n, updatedBy: x.me().name, issues: [] }
        enforce(check(t), body.override); keep(t); x.note('휴가 신청', `${who} · ${when(t)}${body.override ? ' · 규칙 무시' : ''}`); return t }
      case 'PUT balances': { const who = mine(seg[1]), used = saved().filter(t => t.agentId === seg[1] && t.status === 'APPROVED' && t.activityId === ANNUAL).reduce((p, t) => p + t.hours, 0); if (!(body.hours >= 0 && body.hours <= 1000)) throw new Error('남은 휴가는 0~1000시간으로 넣어 주세요.'); x.set('wfm.balance', { ...x.get('wfm.balance', {}), [seg[1]]: body.hours + used }); x.note('남은 휴가 변경', `${who} · ${body.hours}시간`); return { ok: true } }
      case 'FILE history': return history(body)
      default: throw new Error('이 파일에서는 쓸 수 없는 기능입니다.')
    }
  }
}
