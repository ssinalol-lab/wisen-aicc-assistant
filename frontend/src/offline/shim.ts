/**
 * 미리보기 창(about:srcdoc, blob: 등)에서 단독 HTML 을 열 때를 위한 보정. 다른 모듈보다 먼저 불러온다.
 * - 저장소(localStorage·sessionStorage)를 막아 두면 메모리 저장소로 대신한다 (새로고침하면 사라짐).
 */
function memStore(): Storage {
  const m = new Map<string, string>()
  return { get length() { return m.size }, clear: () => m.clear(), getItem: (k) => (m.has(k) ? m.get(k)! : null), key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => { m.delete(k) }, setItem: (k, v) => { m.set(k, String(v)) } }
}
for (const name of ['localStorage', 'sessionStorage'] as const) {
  try { const s = window[name]; s.getItem('_') } catch { try { Object.defineProperty(window, name, { value: memStore(), configurable: true }) } catch { /* 바꿀 수 없음 */ } }
}
/** 주소가 about:srcdoc 처럼 기준 URL 이 될 수 없으면 true (라우터가 주소창 대신 메모리로 움직여야 함). */
export const opaqueHref = (() => { try { new URL('/', location.href); return false } catch { return true } })()
