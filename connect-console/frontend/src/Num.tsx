import { useEffect, useRef } from 'react'

export const still = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion:reduce)').matches
/** 값이 바뀌면 앞 숫자에서 새 숫자로 굴러가는 글자. 숫자가 하나일 때만 움직이고 나머지는 그대로 바꾼다 */
export default function Num({ t }: { t: string }) {
  const ref = useRef<HTMLSpanElement>(null), old = useRef<number | null>(null)
  useEffect(() => {
    const el = ref.current!, m = /^([\d,]+(?:\.\d+)?)(\D*)$/.exec(t); if (!m) { old.current = null; return }
    const to = +m[1].replace(/,/g, ''), dec = m[1].split('.')[1]?.length ?? 0, first = old.current == null, from = old.current ?? 0; old.current = to
    if (from === to || still() || document.hidden) return
    let id = 0; const t0 = performance.now(), ms = first ? 700 : 450, put = (s: string) => { if (el.firstChild) el.firstChild.nodeValue = s }
    const step = (n: number) => { const k = Math.min(1, (n - t0) / ms), e = 1 - (1 - k) ** 3; put(k < 1 ? (from + (to - from) * e).toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[2] : t); if (k < 1) id = requestAnimationFrame(step) }
    id = requestAnimationFrame(step); if (!first) el.animate([{ color: 'var(--pri)' }, { color: 'inherit' }], { duration: 1100 })
    return () => { cancelAnimationFrame(id); put(t) }
  }, [t])
  return <span ref={ref}>{t}</span>
}
