import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api'
import { addDays, useApp } from '../../lib'
import type { Activity, Setup, Shift, Skill, TimeOff } from '../../wfm/types'
import { minute, plus } from '../../wfm/engine'

/** 초가 붙은 시각을 분까지로 맞춘다. 서버와 단독 파일이 같은 글자를 쓰게 */
const trim = (v: unknown): any => typeof v === 'string' ? /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(v) ? v.slice(0, 16) : v : Array.isArray(v) ? v.map(trim) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)])) : v
export type Got<T> = { data: T | null; error: string; busy: boolean }
export function useWfm<T>(path: string | null, tick: unknown = 0): Got<T> {
  const [st, set] = useState<Got<T>>({ data: null, error: '', busy: true }), n = useRef(0)
  useEffect(() => { if (!path) return; const i = ++n.current; set(s => ({ ...s, busy: true })); get(`/wfm/${path}`).then(d => { if (i === n.current) set({ data: trim(d), error: '', busy: false }) }, e => { if (i === n.current) set({ data: null, error: e.message, busy: false }) }) }, [path, tick])
  return st
}
export const useSetup = () => useWfm<Setup>('setup')
/** 여러 조회 가운데 하나라도 막히면 이유와 갈 곳을 보여 준다 */
export function Wait({ of, children }: { of: Got<unknown>[]; children: () => ReactNode }) {
  const bad = of.find(x => x.error); if (bad) return <section className="card"><p className="empty">{bad.error}<br /><Link to="/wfm/data">데이터 연결 보기</Link></p></section>
  return of.some(x => !x.data) ? <p className="empty">불러오는 중</p> : <>{children()}</>
}
const DOW = '일월화수목금토'
export const dow = (d: string) => DOW[new Date(d + 'T00:00:00').getDay()], md = (d: string) => `${+d.slice(5, 7)}.${+d.slice(8, 10)}`
export const monday = (d: string) => addDays(d, -((new Date(d + 'T00:00:00').getDay() + 6) % 7))
/** 한 주를 펼쳐 놓고 하루를 고른다. week 면 주 단위로만 옮긴다 */
export function DayPick({ day, setup, onChange, week }: { day: string; setup: Setup; onChange(d: string): void; week?: boolean }) {
  const { boot } = useApp(), m = monday(day), days = Array.from({ length: 7 }, (_, i) => addDays(m, i)), go = (n: number) => { const d = addDays(day, n); onChange(d < setup.from ? setup.from : d > setup.to ? setup.to : d) }
  return <div className="wk"><button type="button" className="ib" aria-label="이전 주" disabled={addDays(m, -1) < setup.from} onClick={() => go(-7)}>‹</button>
    {week ? <b>{m} ~ {md(days[6])}</b> : <div className="seg">{days.map(d => <button key={d} type="button" aria-pressed={d === day} disabled={d < setup.from || d > setup.to} className={d === boot.today ? 'today' : ''} onClick={() => onChange(d)}><small>{dow(d)}</small>{md(d)}</button>)}</div>}
    <button type="button" className="ib" aria-label="다음 주" disabled={addDays(m, 7) > setup.to} onClick={() => go(7)}>›</button>{(week ? monday(boot.today) !== m : day !== boot.today) && <button type="button" className="sm" onClick={() => onChange(boot.today)}>오늘</button>}</div>
}
export const PR: Record<Skill['priority'], string> = { HIGH: '주', MEDIUM: '부', LOW: '보조' }
export const Pri = ({ p }: { p: Skill['priority'] }) => <span className={'pri3 ' + p}>{PR[p]}</span>

export type Kindly = 'WORK' | 'BREAK' | 'MEAL' | 'TRAINING' | 'ADMIN'
export const KIND: Record<Kindly, [string, string]> = { WORK: ['전화 근무', 'var(--k1)'], BREAK: ['휴식', 'var(--k2)'], MEAL: ['점심', 'var(--k3)'], TRAINING: ['교육', 'var(--k4)'], ADMIN: ['사무 처리', 'var(--k5)'] }
/** 활동 이름과 종류로 화면 색과 비교할 상태를 정한다 */
export function kindOf(a: Activity | undefined): Kindly {
  if (!a || a.type === 'PRODUCTIVE') return 'WORK'; if (a.subType === 'BREAK_OR_MEAL') return !a.paid || /점심|식사|lunch|meal/i.test(a.name) ? 'MEAL' : 'BREAK'
  return /교육|훈련|train|coach/i.test(a.name) ? 'TRAINING' : 'ADMIN'
}
const OK: Record<Kindly, string[]> = { WORK: ['AVAILABLE', 'ON_CONTACT', 'ACW'], BREAK: ['BREAK'], MEAL: ['MEAL'], TRAINING: ['TRAINING'], ADMIN: ['WORK'] }
export const fits = (k: Kindly, state: string) => OK[k].includes(state)
export const offAt = (l: TimeOff[], agent: string, t: string) => l.find(o => o.agentId === agent && o.status === 'APPROVED' && o.start <= t && t < o.end)
export const slotAt = (s: Shift | undefined, t: string) => s?.activities.filter(a => a.start <= t && t < a.end).pop()
export const hhmm = (t: string) => t.slice(11, 16)
export const floor15 = (t: string) => plus(t.slice(0, 11) + '00:00', Math.floor(minute(t) / 15) * 15)
/** 15분 구간을 step 분으로 묶는다 */
export const bucket = (t: string, step: number) => plus(t.slice(0, 11) + '00:00', Math.floor(minute(t) / step) * step)
export const ISSUE: Record<string, string> = { INSUFFICIENT_USER_TIME_OFF_BALANCE: '남은 휴가 부족', INSUFFICIENT_GROUP_TIME_OFF_ALLOWANCE: '그룹 휴가 한도 초과', INSUFFICIENT_STAFFING_GROUP_TIME_OFF_ALLOWANCE: '근무조 동시 휴가 초과', CONFLICTING_TIME_OFF_REQUEST: '다른 휴가와 겹침' }
export const Tile = ({ name, value, sub, tone }: { name: string; value: ReactNode; sub: ReactNode; tone?: '' | 'warn' | 'crit' }) => <div className={'tile ' + (tone ?? '')}><span>{name}{tone && <em>{tone === 'crit' ? '부족' : '주의'}</em>}</span><b>{value}</b><small>{sub}</small></div>
/** 예측과 일정은 만드는 API 가 없어 Amazon Connect 화면에서 고친다 */
export function EditThere({ what }: { what: string }) {
  const f = useWfm<{ accessUrl: string }>('feeds'), url = f.data?.accessUrl
  return url ? <a className="btn sm" href={url} target="_blank" rel="noreferrer">{what} 고치기 (Amazon Connect)</a> : <span className="note">{what} 수정은 Amazon Connect에서 합니다</span>
}
