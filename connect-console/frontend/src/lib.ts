import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { Boot, LiveData, Metric, Query, Result, Spec } from './types'
import { post } from './api'

export type Ctx = { boot: Boot; live: LiveData | null; liveOk: boolean; toast(msg: string, bad?: boolean): void; can(p: string): boolean; reload(): Promise<void> }
export const AppCtx = createContext<Ctx>(null as never)
export const useApp = () => useContext(AppCtx)

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d) }
export const PRESETS: [string, string][] = [['today', '오늘'], ['yesterday', '어제'], ['last7', '최근 7일'], ['last30', '최근 30일'], ['last90', '최근 90일'], ['week', '이번 주'], ['month', '이번 달'], ['lastMonth', '지난달'], ['quarter', '이번 분기']]
export function range(s: { preset?: string; from?: string; to?: string }, today: string): [string, string] {
  if (s.from && s.to) return [s.from, s.to]
  const d = new Date(today + 'T00:00:00'), y = d.getFullYear(), m = d.getMonth()
  switch (s.preset) {
    case 'yesterday': return [addDays(today, -1), addDays(today, -1)]
    case 'last7': return [addDays(today, -6), today]
    case 'last90': return [addDays(today, -89), today]
    case 'week': return [addDays(today, -((d.getDay() + 6) % 7)), today]
    case 'month': return [iso(new Date(y, m, 1)), today]
    case 'lastMonth': return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))]
    case 'quarter': return [iso(new Date(y, m - m % 3, 1)), today]
    case 'last30': return [addDays(today, -29), today]
    default: return [today, today]
  }
}
export const presetName = (s: Spec) => s.from && s.to ? (s.from === s.to ? s.from : `${s.from} ~ ${s.to}`) : PRESETS.find(p => p[0] === s.preset)?.[1] ?? '오늘'

export const num = (v: number, dec = 0) => v.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
export const dur = (sec: number) => { const s = Math.round(sec); return s < 60 ? `${s}초` : s < 3600 ? `${Math.floor(s / 60)}분 ${s % 60 ? (s % 60) + '초' : ''}`.trim() : `${Math.floor(s / 3600)}시간 ${Math.floor(s % 3600 / 60)}분` }
export const clock = (sec: number) => { const s = Math.max(0, Math.floor(sec)); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export function fmt(m: Pick<Metric, 'unit' | 'dec'>, v: number | null | undefined): string {
  if (v == null) return '–'
  switch (m.unit) { case '초': return dur(v); case '%': return num(v, m.dec) + '%'; case '시간': return num(v, m.dec) + '시간'; case '점': return num(v, 2); case 'ms': return num(v, m.dec) + 'ms'; default: return num(v, m.dec) }
}
export const compact = (v: number, unit: string) => unit === '점' ? String(+v.toFixed(2)) : unit === '%' ? `${+v.toFixed(1)}%` : unit === '초' ? (v >= 120 ? `${+(v / 60).toFixed(1)}분` : `${+v.toFixed(0)}초`) : Math.abs(v) >= 10000 ? `${+(v / 10000).toFixed(1)}만` : num(v, v % 1 ? 1 : 0)
export const hm = (t: string | null | undefined) => t ? t.slice(11, 16) : ''
export const hms = (t: string | null | undefined) => t ? t.slice(11, 19) : ''
export const secs = (a: string, b: string) => (new Date(b.replace('Z', '')).getTime() - new Date(a.replace('Z', '')).getTime()) / 1000
/** 받침에 맞춘 을/를 */
export const eul = (w: string) => { const c = w.replace(/\(.*\)$/, '').charCodeAt(w.replace(/\(.*\)$/, '').length - 1) - 0xac00; return w + (c >= 0 && c < 11172 && c % 28 ? '을' : '를') }

export const toQuery = (s: Spec, today: string): Query => { const [from, to] = range(s, today); return { from, to, dims: [...s.rows, ...(s.series ? [s.series] : [])], metrics: s.metrics, filters: s.filters, slSec: s.slSec, reHours: s.reHours, compare: s.compare ?? null } }

/** 통계 조회. 다시 부르는 동안에는 앞 결과를 흐리게 두어 화면이 튀지 않게 한다 */
export function useQuery(q: Query | null, tick: unknown = 0) {
  const [st, set] = useState<{ data: Result | null; busy: boolean; error: string }>({ data: null, busy: true, error: '' })
  const key = q && JSON.stringify(q), seq = useRef(0)
  useEffect(() => {
    if (!key) return
    const n = ++seq.current; set(s => ({ ...s, busy: true, error: '' }))
    post<Result>('/query', JSON.parse(key)).then(data => { if (n === seq.current) set({ data, busy: false, error: '' }) }, e => { if (n === seq.current) set(s => ({ data: s.data, busy: false, error: e.message })) })
  }, [key, tick])
  return st
}
/** 서버 시각에 맞춰 1초마다 흐르는 시계 */
export function useNow(at: string | undefined) {
  const base = useRef({ at: '', t: 0 }), [, tick] = useState(0)
  if (at && base.current.at !== at) base.current = { at, t: performance.now() }
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(i) }, [])
  return at ? new Date(at).getTime() + performance.now() - base.current.t : 0
}
