import { useQuery } from '@tanstack/react-query'
import { api, currentUserId } from './api'
import type { QRow, Rub, StatRow } from './qa'

export interface RSets { def: string; list: { id: string; name: string; desc: string; teams: string[]; isDefault: boolean; version: number; rubric: Rub }[]; teams: string[]; teamAgents: Record<string, number>; engine: string; model: string; variants: Record<string, string> }

/** 내 권한 범위의 QA 결과 (항목 점수 포함). */
export const useRows = () => useQuery({ queryKey: ['qa', 'full', currentUserId()], queryFn: () => api<QRow[]>('/qa/results?full=true') })
/** 팀·센터 비교용 점수 (전사 없음). */
export const useStats = () => useQuery({ queryKey: ['qa', 'stats'], queryFn: () => api<StatRow[]>('/qa/stats') })
export const useRubrics = () => useQuery({ queryKey: ['rubrics'], queryFn: () => api<RSets>('/rubrics') })
export const useAcks = () => useQuery({ queryKey: ['acks'], queryFn: () => api<Record<string, string>>('/coachings/acks') })
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: () => api<any[]>('/accounts') })

/** 팀에 적용되는 루브릭 (지정 안 된 팀은 기본 루브릭). */
export function rubOfTeam(sets: RSets | undefined, team?: string): Rub | undefined {
  if (!sets) return undefined
  const x = sets.list.find((y) => team && y.teams.includes(team)) || sets.list.find((y) => y.id === sets.def) || sets.list[0]
  return x?.rubric
}
export function setOfTeam(sets: RSets | undefined, team?: string) {
  if (!sets) return undefined
  return sets.list.find((y) => team && y.teams.includes(team)) || sets.list.find((y) => y.id === sets.def)
}
