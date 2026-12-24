import { useEffect, useState } from 'react'

/** 화이트/다크 화면 모드. 이 브라우저에 저장하고, 같은 브라우저의 AI Assist 별도 창·문서 창에도 바로 반영한다. */
export type Theme = 'light' | 'dark'
const KEY = 'wisen-theme'
const read = (): Theme => { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light' } catch { return 'light' } }
export const applyTheme = (t: Theme = read()) => { document.documentElement.dataset.theme = t }

export function useTheme(): [Theme, () => void] {
  const [t, setT] = useState<Theme>(read)
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === KEY) { const v = read(); setT(v); applyTheme(v) } }
    window.addEventListener('storage', on); return () => window.removeEventListener('storage', on)
  }, [])
  const toggle = () => { const v: Theme = t === 'dark' ? 'light' : 'dark'; try { localStorage.setItem(KEY, v) } catch { /* 저장 불가 */ } setT(v); applyTheme(v) }
  return [t, toggle]
}

/** 지금 화면 모드 (다른 곳에서 바꿔도 따라옴): 캔버스처럼 CSS 변수를 직접 읽어 그리는 곳의 다시 그리기 신호 */
export function useThemeValue(): Theme {
  const get = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
  const [t, setT] = useState<Theme>(get)
  useEffect(() => { const o = new MutationObserver(() => setT(get())); o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); return () => o.disconnect() }, [])
  return t
}

/** 머리글의 화면 모드 버튼 (해 / 달) */
export function ThemeButton({ className = 'themeB' }: { className?: string }) {
  const [t, toggle] = useTheme()
  const dark = t === 'dark'
  return <button className={className} onClick={toggle} aria-pressed={dark} aria-label={dark ? '화이트 모드로 바꾸기' : '다크 모드로 바꾸기'} title={dark ? '화이트 모드' : '다크 모드'}>
    {dark
      ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2.5M12 19.5V22M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2 12h2.5M19.5 12H22M4.2 19.8 6 18M18 6l1.8-1.8" /></svg>
      : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z" /></svg>}
  </button>
}
