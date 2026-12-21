// 단독 HTML 데모 빌드(VITE_OFFLINE=1)인지와, 그때 쓰는 경로 도우미
import dockSrc from '../../public/wisen-dock.js?raw'
export const OFFLINE = import.meta.env.VITE_OFFLINE === '1'
const base = () => location.href.split('#')[0]
/** AI Assist 새 창 주소: 서버면 /embed, 단독 HTML 이면 같은 파일의 #/embed */
export const embedSrc = (mirror = false) => {
  if (!OFFLINE) return '/embed'
  const u = new URL(base()); if (mirror) u.searchParams.set('mirror', '1'); return u.toString() + '#/embed'
}
/** 근거 문서 창 주소 (hl: 근거 단락) */
export const docUrl = (n: number, hl?: string) => (OFFLINE ? base() + '#/doc/' + n : '/doc/' + n) + (hl ? '?hl=' + encodeURIComponent(hl.slice(0, 80)) : '')
export const embedDemoUrl = () => (OFFLINE ? base() + '#/embed/demo' : '/embed/demo')
/** 도킹 스크립트(wisen-dock.js)를 붙인다. 단독 HTML 이면 파일 안에 든 내용을 그대로 실행 */
export function addDockScript(onload: () => void, onerror?: () => void) {
  const s = document.createElement('script')
  if (OFFLINE) { s.textContent = dockSrc; document.head.appendChild(s); setTimeout(onload, 0); return }
  s.src = '/wisen-dock.js'; s.onload = onload; if (onerror) s.onerror = onerror; document.head.appendChild(s)
}
/** 화면 경로: 서버면 pathname, 단독 HTML 이면 #/... */
export const routePath = () => (OFFLINE ? (location.hash.replace(/^#/, '').split('?')[0] || '/') : location.pathname)
