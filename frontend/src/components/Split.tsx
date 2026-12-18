import { Children, useEffect, useRef, type ReactNode, type RefObject } from 'react'

/**
 * 데모와 같은 열 경계 드래그. 경계를 끌면 CSS 변수(--wL 등)를 바꾸고 localStorage 에 기억한다.
 * 더블클릭하면 기본값, 키보드 ←/→ 로 20px씩 조절.
 * side 'l': 경계 왼쪽 열 폭을 바꾼다(오른쪽으로 끌면 넓어짐). 'r': 경계 오른쪽 열 폭(왼쪽으로 끌면 넓어짐).
 * def 가 null 이면 기본 폭은 '1fr'(남은 열과 같은 폭), 처음 끌 때 measure 요소의 실제 폭에서 시작한다.
 */
export function Splitter({ target, cssVar, side, def, min, max, storageKey, measure, label }: {
  target: RefObject<HTMLElement | null>; cssVar: string; side: 'l' | 'r'; def: number | null; min: number; max: number
  storageKey: string; measure?: RefObject<HTMLElement | null>; label: string
}) {
  const w = useRef<number | null>(def)
  // 상담사가 직접 조절한 폭만 저장한다. 저장값이 없으면 화면 크기에 맞춘 기본값(def)을 쓴다.
  const apply = (save = true) => {
    target.current?.style.setProperty(cssVar, w.current == null ? '1fr' : w.current + 'px')
    if (save) try { localStorage.setItem(storageKey, JSON.stringify({ w: w.current, at: Date.now() })) } catch { /* 저장 공간 없음 */ }
  }
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(storageKey) || 'null')
      const n = typeof v === 'number' ? v : v && typeof v.w === 'number' ? v.w : null
      if (n != null) w.current = clamp(n)
    } catch { /* 무시 */ }
    apply(false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = () => w.current ?? Math.round(measure?.current?.getBoundingClientRect().width || def || 400)
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const sp = e.currentTarget; sp.setPointerCapture(e.pointerId); sp.classList.add('drag'); document.body.classList.add('rs')
    const x0 = e.clientX, w0 = cur()
    const mv = (ev: PointerEvent) => { const dx = ev.clientX - x0; w.current = clamp(side === 'l' ? w0 + dx : w0 - dx); apply() }
    const up = () => { sp.classList.remove('drag'); document.body.classList.remove('rs'); sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up) }
    sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up)
  }
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0
    if (!d) return
    e.preventDefault(); w.current = clamp(cur() + (side === 'l' ? d : -d)); apply()
  }
  return <div className="split" role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
    title="드래그해서 너비 조절 · 더블클릭 시 기본값" onPointerDown={down} onDoubleClick={() => { w.current = def; apply(false); try { localStorage.removeItem(storageKey) } catch { /* 무시 */ } }} onKeyDown={key} />
}

/** 두 열 화면: 왼쪽 열 폭을 경계로 조절한다. */
export function Two({ id, def = 640, min = 320, max = 1200, children }: { id: string; def?: number; min?: number; max?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [a, b] = Children.toArray(children)
  return (
    <div className="page two sp" ref={ref}>
      {a}
      <Splitter target={ref} cssVar="--sL" side="l" def={def} min={min} max={max} storageKey={`wisen-cols-${id}`} label="왼쪽 열 너비 조절" />
      {b}
    </div>
  )
}

/**
 * 위아래 경계 드래그: 위 카드의 높이(px)를 CSS 변수로 바꾸고 localStorage 에 기억한다.
 * 더블클릭하면 기본값(def=null 이면 CSS 기본), 키보드 ↑/↓ 로 20px씩.
 */
export function HSplitter({ target, cssVar, measure, def, min, max, storageKey, label }: {
  target: RefObject<HTMLElement | null>; cssVar: string; measure: RefObject<HTMLElement | null>; def: number | null; min: number; max: () => number
  storageKey: string; label: string
}) {
  const h = useRef<number | null>(def)
  const apply = () => {
    if (h.current == null) target.current?.style.removeProperty(cssVar); else target.current?.style.setProperty(cssVar, h.current + 'px')
    try { localStorage.setItem(storageKey, JSON.stringify(h.current)) } catch { /* 저장 공간 없음 */ }
  }
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(storageKey) || 'null'); if (typeof v === 'number') h.current = v } catch { /* 무시 */ }
    apply()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = () => h.current ?? Math.round(measure.current?.getBoundingClientRect().height || 400)
  const clamp = (v: number) => Math.min(max(), Math.max(min, v))
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const sp = e.currentTarget; sp.setPointerCapture(e.pointerId); sp.classList.add('drag'); document.body.classList.add('rs', 'rsv')
    const y0 = e.clientY, h0 = cur()
    const mv = (ev: PointerEvent) => { h.current = clamp(h0 + ev.clientY - y0); apply() }
    const up = () => { sp.classList.remove('drag'); document.body.classList.remove('rs', 'rsv'); sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up) }
    sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up)
  }
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0
    if (!d) return
    e.preventDefault(); h.current = clamp(cur() + d); apply()
  }
  return <div className="hsplit" role="separator" aria-orientation="horizontal" aria-label={label} tabIndex={0}
    title="드래그해서 높이 조절 · 더블클릭 시 기본값" onPointerDown={down} onDoubleClick={() => { h.current = def; apply() }} onKeyDown={key} />
}
