// HTML 데모의 QA·코칭 계산(coachData, areaRates, avgOf, grade)을 그대로 옮긴 것.
export interface QItem { id: string; n: string; a: string; w: number; sc: number; crit?: boolean; why?: string; ev?: number[]; adj?: boolean }
export interface QRow {
  id: string; agentId: string; agentName: string; team: string; date: string; time: string; title: string; scenarioId?: string
  total: number; grade: string; status: string; live: boolean; pass: boolean; type?: string; code?: string; path?: string
  doc?: number | null; docTitle?: string; eng?: string; conf?: number; aiStatus?: string; items: QItem[]; rubricId?: string; rubricVersion?: number
}
export interface StatRow { agentId: string; team: string; date: string; total: number; pass: boolean; status: string; eng: string; items: { id: string; a: string; w: number; sc: number }[]; type?: string; kw?: string[]; neg?: boolean }
export interface RItem { id: string; a: string; n: string; w: number; m: string; s: string; k: number; kw: string; tip: string; crit: boolean; on: boolean }
export interface Th { pass: number; review: number; conf: number; S: number; A: number; B: number; C: number }
export interface Rub { id: string; name: string; std: string; version: number; items: RItem[]; th: Th }

export const md = (d: string) => (d ? d.slice(5).replace('-', '.') : '')
export const avgOf = (a: { total: number }[]) => (a.length ? Math.round(10 * a.reduce((s, r) => s + r.total, 0) / a.length) / 10 : null)
export const passRate = (a: { pass: boolean }[]) => (a.length ? Math.round(100 * a.filter((r) => r.pass).length / a.length) : 0)
export const grade = (t: number, th: Th) => (t >= th.S ? 'S' : t >= th.A ? 'A' : t >= th.B ? 'B' : t >= th.C ? 'C' : 'D')
export const short = (n: string) => n.replace(/\s*\(.*\)/, '')
export const daysOf = (rows: { date: string }[]) => [...new Set(rows.map((r) => r.date))].sort().slice(-6)

/** KSQI 차원(영역)별 이행률. */
export function areaRates(rs: { items: { a: string; w: number; sc: number }[] }[]) {
  const ar: Record<string, { s: number; w: number }> = {}
  for (const r of rs) for (const x of r.items) { if (!x.w) continue; const a = x.a || '기타'; ar[a] = ar[a] || { s: 0, w: 0 }; ar[a].s += x.sc || 0; ar[a].w += x.w }
  const order = ['맞이인사', '상담태도', '업무처리', '종료태도']
  return Object.keys(ar).sort((a, b) => (order.indexOf(a) + 99) % 99 - (order.indexOf(b) + 99) % 99).map((k) => ({ k, v: Math.round(100 * ar[k].s / ar[k].w) }))
}

export interface CoachData {
  rs: QRow[]; days: string[]; today: string; T: QRow[]; P: QRow[]; avgA: number | null; avgT: number | null; avgP: number | null
  weak: { I: RItem; pct: number; miss: { r: QRow; x: QItem }[] }[]; strong?: { I: RItem; pct: number }; docs: { n: number; t: string; c: number }[]; th: Th; review: number
}

/** 데모 coachData(): 상담사 한 명의 최근 결과로 오늘의 코칭 재료를 만든다. */
export function coachData(agId: string, all: QRow[], rub: Rub | undefined): CoachData | null {
  if (!rub) return null
  const rs = all.filter((r) => r.agentId === agId)
  if (!rs.length) return null
  const days = [...new Set(rs.map((r) => r.date))].sort(), today = days[days.length - 1]
  const T = rs.filter((r) => r.date === today), P = rs.filter((r) => r.date !== today)
  const its = rub.items.filter((i) => i.on).map((I) => {
    let s = 0, w = 0; const miss: { r: QRow; x: QItem }[] = []
    for (const r of rs) { const x = r.items.find((y) => y.id === I.id); if (!x) continue; s += x.sc || 0; w += x.w; if (x.sc < x.w) miss.push({ r, x }) }
    return { I, pct: w ? s / w : 1, miss }
  }).filter((x) => x.I.w > 0)
  const weak = its.filter((x) => x.pct < 0.92).sort((a, b) => a.pct - b.pct).slice(0, 2)
  const strong = [...its].sort((a, b) => b.pct - a.pct || b.I.w - a.I.w)[0]
  const dc: Record<number, { t: string; c: number }> = {}
  for (const r of rs) for (const x of r.items) if ((x.id === 'acc' || x.id === 'cond') && x.sc < x.w * 0.7 && r.doc) { dc[r.doc] = dc[r.doc] || { t: r.docTitle || '', c: 0 }; dc[r.doc].c++ }
  const docs = Object.entries(dc).sort((a, b) => b[1].c - a[1].c).slice(0, 3).map(([n, v]) => ({ n: +n, t: v.t, c: v.c }))
  return { rs, days, today, T, P, avgA: avgOf(rs), avgT: avgOf(T), avgP: avgOf(P), weak, strong, docs, th: rub.th, review: rs.filter((r) => r.status === 'review').length }
}

/** 데모 rng(): 같은 시드는 같은 문구를 고른다. */
export function rng(seed: string) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

export const nowStr = () => { const d = new Date(), p = (x: number) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}` }
