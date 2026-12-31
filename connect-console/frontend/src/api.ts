import type { LiveData } from './types'

export const OFFLINE = import.meta.env.VITE_OFFLINE === '1'
export const FRAMED = OFFLINE && self !== top
/** TV 전광판 주소(?tv=연결키). 서버가 다시 켜져도 스스로 다시 연결한다 */
export const TV = OFFLINE ? null : new URLSearchParams(location.search).get('tv')
export const tvLogin = async () => { if (TV) await call('POST', '/tv', { key: TV }) }
type Offline = { handle(method: string, path: string, body?: unknown): Promise<any>; subscribe(cb: (d: LiveData) => void): () => void }
let off: Promise<Offline> | null = null
const offline = () => (off ??= import('./offline/server').then(m => m.start()))

export async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  if (OFFLINE) return (await offline()).handle(method, path, body)
  const r = await fetch('/api/cc' + path, { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? `서버 응답 오류 (${r.status})`)
  return r.json()
}
export const get = <T = any>(p: string) => call<T>('GET', p)
export const post = <T = any>(p: string, b: unknown = {}) => call<T>('POST', p, b)

/** 서버가 밀어 주는 실시간 값. 끊기면 브라우저가 다시 잇는다 */
export function subscribeLive(cb: (d: LiveData) => void, onState: (ok: boolean) => void): () => void {
  if (OFFLINE) { let stop = () => {}, dead = false; offline().then(o => { if (!dead) { stop = o.subscribe(cb); onState(true) } }); return () => { dead = true; stop() } }
  let es: EventSource, dead = false, timer = 0
  const open = () => {
    es = new EventSource('/api/cc/live/stream')
    es.addEventListener('live', e => { onState(true); cb(JSON.parse((e as MessageEvent).data)) })
    // 서버가 거절해 완전히 닫히면 브라우저가 다시 잇지 않으므로 직접 잇는다
    es.onerror = () => { onState(false); if (es.readyState === 2 && !dead) timer = window.setTimeout(() => tvLogin().catch(() => {}).then(() => { if (!dead) open() }), 5000) }
  }
  open(); return () => { dead = true; clearTimeout(timer); es.close() }
}

/** 파일 내려받기. 서버판은 서버가 만들고 이력을 남긴다 */
export async function download(path: string, body: unknown, name: string) {
  if (FRAMED) throw new Error('웹 미리보기에서는 파일을 내려받을 수 없습니다. 받은 HTML 파일이나 서버판에서 써 주세요.')
  let blob: Blob
  if (OFFLINE) blob = await (await offline()).handle('FILE', path, body)
  else {
    const r = await fetch('/api/cc' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.message ?? '파일을 만들지 못했습니다.')
    blob = await r.blob()
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
