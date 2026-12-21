/**
 * AI 기능이 도는 동안 마우스 포인터를 "작업 중"(화살표 + 돌아가는 표시, cursor: progress)으로 바꾼다.
 * 화면은 계속 누를 수 있다. 여러 요청이 겹치면 모두 끝날 때 돌아온다.
 * - 요청 단위: aiBusy(promise) 또는 api() 의 AI 경로(AI_PATH)
 * - 상태 단위: useAiBusy(flag) (예: 통화 종료 후 요약·AutoQA 채점을 기다리는 동안)
 */
import { useEffect } from 'react'

let n = 0
const flags = new Set<symbol>()
function sync() { if (typeof document !== 'undefined') document.documentElement.classList.toggle('ai-busy', n > 0 || flags.size > 0) }

export function aiBusy<T>(p: Promise<T>): Promise<T> {
  n++; sync()
  return p.finally(() => { n = Math.max(0, n - 1); sync() })
}

/** flag 가 true 인 동안 작업 중 포인터. 너무 오래 걸리면(기본 60초) 포인터만 되돌린다. */
export function useAiBusy(flag: boolean, maxMs = 60000) {
  useEffect(() => {
    if (!flag) return
    const k = Symbol('ai'); flags.add(k); sync()
    const t = setTimeout(() => { flags.delete(k); sync() }, maxMs)
    return () => { clearTimeout(t); flags.delete(k); sync() }
  }, [flag, maxMs])
}

/** api() 가 자동으로 작업 중 표시를 붙이는 AI 경로: 지식 검색, 통화 종료(요약·채점 시작), 녹취 STT, 전사 적재, 유형 지정(추천 재계산), AI 재채점·다른 기준 채점, 평가기준 저장(재채점), 엔진 연결 시험, 룰 미리보기 */
export const AI_PATH = /^\/kms\/search|^\/calls\/[^/]+(:end|\/recording$|\/segments:import|\/classification|\/summary$)|^\/qa\/results\/[^/]+\/(llm|alt-score)|^\/rubrics\/[^/]+$|^\/admin\/engine-link\/test|^\/assist\/preview|^\/admin\/kms-index/
