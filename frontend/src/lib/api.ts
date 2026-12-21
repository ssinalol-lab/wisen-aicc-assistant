import { AI_PATH, aiBusy } from './busy'

// 서버 REST API 호출. 시연 계정은 X-User-Id 헤더로 보낸다 (운영: SSO 토큰).
export const userKey = 'wisen-user'
export const currentUserId = () => localStorage.getItem(userKey) || 'A1021'
export const loggedIn = () => !!localStorage.getItem(userKey)

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const m = (init.method || 'GET').toUpperCase()
  // AI 기능 요청은 끝날 때까지 마우스 포인터를 작업 중으로 (GET 평가기준 조회 등은 제외)
  return AI_PATH.test(path) && (m !== 'GET' || path.startsWith('/kms/search')) ? aiBusy(call<T>(path, init)) : call<T>(path, init)
}

async function call<T>(path: string, init: RequestInit & { json?: unknown }): Promise<T> {
  const headers: Record<string, string> = { 'X-User-Id': currentUserId(), ...(init.headers as Record<string, string> || {}) }
  let body = init.body
  if (init.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.json) }
  const res = await fetch('/api/v1' + path, { ...init, headers, body })
  if (!res.ok) {
    let msg = res.statusText
    try { const j = await res.json(); msg = j.message || msg } catch { /* 본문 없음 */ }
    throw new ApiError(res.status, msg)
  }
  const ct = res.headers.get('content-type') || ''
  return (ct.includes('json') ? res.json() : res.text()) as Promise<T>
}

export const ms = (v?: number) => v == null ? '' : v < 1000 ? Math.round(v) + 'ms' : (v / 1000).toFixed(2) + '초'
