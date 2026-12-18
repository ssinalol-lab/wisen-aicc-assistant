import { Children, useEffect, useRef, type ReactNode, type RefObject } from 'react'

/**
 * 데모와 같은 열 경계 드래그. 경계를 끌면 CSS 변수(--wL 등)를 바꾸고 localStorage 에 기억한다.
 * 더블클릭하면 기본값, 키보드 ←/→ 로 20px씩 조절.
 * side 'l': 경계 왼쪽 열 폭을 바꾼다(오른쪽으로 끌면 넓어짐). 'r': 경계 오른쪽 열 폭(왼쪽으로 끌면 넓어짐).
 * def 가 null 이면 기본 폭은 '1fr'(남은 열과 같은 폭), 처음 끌 때 measure 요소의 실제 폭에서 시작한다.
 */
export function Splitter({ target, cssVar, side, def, min, max, storageKey, measure, label, ratio }: {
  target: RefObject<HTMLElement | null>; cssVar: string; side: 'l' | 'r'; def: number | null; min: number; max: number
  storageKey: string; measure?: RefObject<HTMLElement | null>; label: string
  /** 비율 모드: def·저장값을 화면(target) 폭 대비 비율(0~1)로 다룬다. 창을 줄이거나 넓혀도 열들이 같은 비율로 함께 변한다 (min·max 는 px 한계) */
  ratio?: boolean
}) {
  const w = useRef<number | null>(def)
  const tw = () => { // 비율의 기준: 열들이 놓인 격자(measure 의 부모)의 안쪽 폭 = CSS % 의 기준
    const g = measure?.current?.parentElement
    if (g) { const cs = getComputedStyle(g); return g.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }
    return target.current?.getBoundingClientRect().width || window.innerWidth
  }
  const css = () => w.current == null ? '1fr' : ratio ? `clamp(${min}px, ${(w.current * 100).toFixed(3)}%, ${max}px)` : w.current + 'px'
  // 상담사가 직접 조절한 폭만 저장한다. 저장값이 없으면 화면 크기에 맞춘 기본값(def)을 쓴다.
  const apply = (save = true) => {
    target.current?.style.setProperty(cssVar, css())
    if (save) try { localStorage.setItem(storageKey, JSON.stringify({ w: w.current, at: Date.now() })) } catch { /* 저장 공간 없음 */ }
  }
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(storageKey) || 'null')
      const n = typeof v === 'number' ? v : v && typeof v.w === 'number' ? v.w : null
      if (n != null) w.current = ratio ? (n > 1 ? n / tw() : n) : clamp(n) // 비율 모드: 예전 px 저장값은 지금 폭 대비 비율로 바꿔 다시 저장한다
      apply(ratio === true && n != null && n > 1); return
    } catch { /* 무시 */ }
    apply(false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // px 단위 현재 폭 (비율 모드는 실제 보이는 폭)
  const cur = () => measure?.current && (ratio || w.current == null) ? Math.round(measure.current.getBoundingClientRect().width) : w.current ?? (def || 400)
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const setPx = (px: number) => { w.current = ratio ? clamp(px) / tw() : clamp(px) }
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const sp = e.currentTarget; sp.setPointerCapture(e.pointerId); sp.classList.add('drag'); document.body.classList.add('rs')
    const x0 = e.clientX, w0 = cur()
    const mv = (ev: PointerEvent) => { const dx = ev.clientX - x0; setPx(side === 'l' ? w0 + dx : w0 - dx); apply() }
    const up = () => { sp.classList.remove('drag'); document.body.classList.remove('rs'); sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up) }
    sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up)
  }
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0
    if (!d) return
    e.preventDefault(); setPx(cur() + (side === 'l' ? d : -d)); apply()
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
