import { api } from '../lib/api'
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * 상담 지원 화면 블록 배치 ([화면 편집]).
 * - 세 칸(0 STT 쪽 · 1 가운데 · 2 오른쪽)에 블록을 순서대로 놓는다. 가운데 'main'(Agent Assist · AI Summary · AI QA 탭)은 옮기지 않는다.
 * - 편집 중에만 블록을 끌어 옮기고, 아래 손잡이로 높이를 바꾼다. 평소에는 잠겨 있다.
 * - 크기 고정: 칸 높이 대비 비율(h)로 높이를 정하고 넘치는 내용은 블록 안 스크롤. 끄면 내용에 따라 늘고 준다.
 * - 배치는 사용자별로 이 브라우저(localStorage)에 기억한다. [기본 배치로]로 되돌린다.
 */
export type BlockId = 'tx' | 'nxt' | 'input' | 'main' | 'kms' | 'ta' | 'log'
export const BLOCK_NAME: Record<BlockId, string> = { tx: 'STT 대화록', nxt: '다음 할 일', input: '발화 직접 입력', main: 'Agent Assist', kms: 'KMS 검색', ta: 'TA 분석 · 상담유형 분류', log: '응답시간 · 처리 이력' }
type Blk = { fixed: boolean; h: number; hide?: boolean } // h: 칸 높이 대비 비율 (0~1), hide: 숨김 (편집 막대에서 다시 보이기)
export type Layout = { v: 1; cols: BlockId[][]; b: Partial<Record<BlockId, Blk>> }
/** 다음 할 일 · TA 분석은 처음부터 크기 고정 (내용이 바뀔 때마다 블록 높이가 출렁이지 않게) */
export const DEFAULT: Layout = { v: 1, cols: [['tx', 'nxt', 'input'], ['main'], ['kms', 'ta', 'log']], b: { nxt: { fixed: true, h: 0.3 }, ta: { fixed: true, h: 0.4 } } }
const MIN_PX: Partial<Record<BlockId, number>> = { tx: 200, nxt: 150, kms: 160, ta: 180, log: 90, input: 120 }
const ALL: BlockId[] = ['tx', 'nxt', 'input', 'main', 'kms', 'ta', 'log']

const key = (user: string) => 'wisen-console-layout:' + (user || 'anon')
/** 저장된 배치를 검사해 고친다: 모르는 블록·중복은 빼고, 빠진 블록은 기본 자리에, 가운데 main 은 가운데 칸에. */
function norm(v: any): Layout {
  if (v?.v === 1 && Array.isArray(v.cols) && v.cols.length === 3 && v.cols.every(Array.isArray)) {
    const seen = new Set<string>(), cols = v.cols.map((c: string[]) => c.filter((x) => ALL.includes(x as BlockId) && !seen.has(x) && seen.add(x)) as BlockId[])
    for (const id of ALL) if (!seen.has(id)) { const c = DEFAULT.cols.findIndex((x) => x.includes(id)); cols[c].push(id) } // 새로 생긴 블록은 기본 자리에
    if (!cols[1].includes('main')) { for (const c of cols) { const i = c.indexOf('main'); if (i >= 0) c.splice(i, 1) } cols[1].push('main') }
    const b: Layout['b'] = {}
    for (const id of ALL) { const x = v.b?.[id]; if (x && typeof x === 'object') b[id] = { fixed: !!x.fixed, h: Math.min(0.9, Math.max(0.08, Number(x.h) || 0.3)), ...(x.hide && id !== 'main' ? { hide: true } : {}) } }
    return { v: 1, cols, b }
  }
  return structuredClone(DEFAULT)
}
const cache = (user: string) => { try { return norm(JSON.parse(localStorage.getItem(key(user)) || 'null')) } catch { return structuredClone(DEFAULT) } }

type Ctx = { lay: Layout; edit: boolean; set: (f: (l: Layout) => Layout) => void; drag: BlockId | null; setDrag: (b: BlockId | null) => void; over: { id: BlockId | null; col: number; at: number } | null; setOver: (o: Ctx['over']) => void }
const C = createContext<Ctx | null>(null)

/** 배치는 상담사 계정에 저장한다 (서버 /me/prefs/console-layout, 단독 HTML 은 이 브라우저). 이 브라우저에도 사본을 두어 바로 그린다. */
export function useLayout(user: string, onErr?: (m: string) => void) {
  const [lay, setLay] = useState<Layout>(() => cache(user))
  const [edit, setEdit] = useState(false), [drag, setDrag] = useState<BlockId | null>(null), [over, setOver] = useState<Ctx['over']>(null)
  const timer = useRef(0)
  useEffect(() => {
    setLay(cache(user)); let off = false
    api<any>('/me/prefs/console-layout').then((v) => { if (!off && v) { const n = norm(v); setLay(n); try { localStorage.setItem(key(user), JSON.stringify(n)) } catch { /* 무시 */ } } }).catch(() => { /* 서버에 없으면 사본 사용 */ })
    return () => { off = true }
  }, [user])
  const push = (n: Layout) => { const s0 = ++timer.current; queueMicrotask(() => { if (s0 !== timer.current) return; api('/me/prefs/console-layout', { method: 'PUT', json: n }).catch((e) => onErr?.('화면 배치를 계정에 저장하지 못했습니다 (이 브라우저에는 저장됨): ' + e.message)) }) }
  const set = (f: (l: Layout) => Layout) => setLay((l) => { const n = f(structuredClone(l)); try { localStorage.setItem(key(user), JSON.stringify(n)) } catch { /* 무시 */ } push(n); return n })
  const reset = () => set(() => structuredClone(DEFAULT))
  const fixAll = (on: boolean) => set((l) => { for (const id of ALL) if (id !== 'main') l.b[id] = { fixed: on, h: l.b[id]?.h ?? DEFAULT.b[id]?.h ?? 0.3 }; return l })
  const allFixed = ALL.filter((x) => x !== 'main' && x !== 'input').every((x) => lay.b[x]?.fixed)
  const ctx: Ctx = { lay, edit, set, drag, setDrag, over, setOver }
  const isDefault = JSON.stringify(lay) === JSON.stringify(DEFAULT)
  const hidden = ALL.filter((x) => lay.b[x]?.hide)
  const show = (id: BlockId) => set((l) => { l.b[id] = { ...(l.b[id] || { fixed: false, h: 0.3 }), hide: false }; return l })
  return { ctx, lay, edit, setEdit, reset, fixAll, allFixed, isDefault, hidden, show }
}

export function LayoutProvider({ ctx, children }: { ctx: Ctx; children: ReactNode }) { return <C.Provider value={ctx}>{children}</C.Provider> }

/** 칸 하나: 블록 순서대로 그리고, 편집 중이면 빈 곳에 놓을 수 있게 한다. */
export function Col({ i, render, ...p }: { i: number; render: (id: BlockId) => ReactNode } & Omit<React.HTMLAttributes<HTMLElement>, 'children'> & { ref0?: React.Ref<HTMLElement> }) {
  const c = useContext(C)!, { ref0, className, ...rest } = p as any
  const ids = c.lay.cols[i]
  return <section {...rest} ref={ref0} className={(className || '') + (c.edit ? ' editing' : '') + (c.edit && c.over && c.over.id === null && c.over.col === i ? ' dropEnd' : '')}
    onDragOver={c.edit ? (e) => { if (!c.drag) return; e.preventDefault(); if (e.target === e.currentTarget) c.setOver({ id: null, col: i, at: ids.length }) } : undefined}
    onDrop={c.edit ? (e) => { e.preventDefault(); drop(c) } : undefined}>
    {ids.filter((id) => !c.lay.b[id]?.hide).map((id) => <Slot key={id} id={id}>{render(id)}</Slot>)}
  </section>
}
const Slot = ({ children }: { id: BlockId; children: ReactNode }) => <>{children}</>

function drop(c: Ctx) {
  const d = c.drag, o = c.over; c.setDrag(null); c.setOver(null)
  if (!d || !o || d === 'main') return
  c.set((l) => {
    const from = l.cols.findIndex((x) => x.includes(d)), fi = l.cols[from].indexOf(d)
    let at = o.at; if (from === o.col && fi < at) at--
    l.cols[from].splice(fi, 1); l.cols[o.col].splice(Math.max(0, Math.min(at, l.cols[o.col].length)), 0, d)
    return l
  })
}

/** 블록 하나 (카드). 크기 고정이면 높이를 칸 비율로 정하고 내부 스크롤, 편집 중이면 끌기 손잡이·고정 스위치·높이 손잡이를 보인다. */
export function Block({ id, className, style, children, sig, ...rest }: { id: BlockId; className: string; style?: CSSProperties; children: ReactNode; sig?: string } & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'style'> & { ref0?: React.Ref<HTMLDivElement> }) {
  const c = useContext(C)!, el = useRef<HTMLDivElement | null>(null), { ref0, ...r2 } = rest as any
  const b = c.lay.b[id], fixed = !!b?.fixed && id !== 'main'
  const col = c.lay.cols.findIndex((x) => x.includes(id)), at = c.lay.cols[col]?.indexOf(id) ?? 0
  // 크기 고정 블록은 새 내용이 오면 맨 위부터 보이게
  useEffect(() => { if (fixed && el.current) el.current.scrollTop = 0 }, [sig, fixed])
  const st: CSSProperties = { ...style, ...(fixed ? { flex: `0 0 ${(b!.h * 100).toFixed(2)}%`, minHeight: MIN_PX[id] ?? 120, maxHeight: 'none' } : {}) }
  const pos = c.edit && c.over?.id === id ? (c.over.at === at ? ' dropB' : ' dropA') : ''
  const setRef = (n: HTMLDivElement | null) => { el.current = n; if (typeof ref0 === 'function') ref0(n); else if (ref0) ref0.current = n }
  const startH = (e: React.PointerEvent) => { // 아래 손잡이로 높이 조절 → 자동으로 크기 고정
    e.preventDefault(); const n = el.current, colEl = n?.parentElement; if (!n || !colEl) return
    const h0 = n.getBoundingClientRect().height, y0 = e.clientY, ch = colEl.clientHeight || 1
    const mv = (ev: PointerEvent) => { const h = Math.max(MIN_PX[id] ?? 120, h0 + ev.clientY - y0); n.style.flex = `0 0 ${h}px`; n.style.maxHeight = 'none' }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up)
      const h = Math.max(MIN_PX[id] ?? 120, h0 + ev.clientY - y0); n.style.flex = ''
      c.set((l) => { l.b[id] = { fixed: true, h: Math.min(0.9, Math.max(0.08, h / ch)) }; return l })
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  const toggle = () => c.set((l) => { const h = l.b[id]?.h ?? (el.current && el.current.parentElement ? Math.min(0.9, Math.max(0.08, el.current.getBoundingClientRect().height / (el.current.parentElement.clientHeight || 1))) : 0.3); l.b[id] = { fixed: !l.b[id]?.fixed, h }; return l })
  return <div {...r2} ref={setRef} data-blk={id} className={className + (fixed ? ' fixh' : '') + (c.edit ? ' blkE' : '') + (c.drag === id ? ' dragging' : '') + pos} style={st}
    onDragOver={c.edit ? (e) => { if (!c.drag || c.drag === id) return; e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); c.setOver({ id, col, at: e.clientY < r.top + r.height / 2 ? at : at + 1 }) } : undefined}
    onDrop={c.edit ? (e) => { e.preventDefault(); e.stopPropagation(); drop(c) } : undefined}>
    {c.edit && <div className="blkBar" onClick={(e) => e.stopPropagation()}>
      {id !== 'main' ? <span className="grip" draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); c.setDrag(id) }} onDragEnd={() => { c.setDrag(null); c.setOver(null) }} title="끌어서 옮기기">⋮⋮ {BLOCK_NAME[id]}</span>
        : <span className="grip lock" title="가운데 Agent Assist 는 옮기지 않습니다">{BLOCK_NAME[id]} · 고정 위치</span>}
      {id !== 'main' && <label className="fx"><input type="checkbox" className="sw" checked={fixed} onChange={toggle} /> 크기 고정</label>}
      {id !== 'main' && <button type="button" className="hideB" onClick={() => c.set((l) => { l.b[id] = { ...(l.b[id] || { fixed: false, h: 0.3 }), hide: true }; return l })} title="이 블록 숨기기 (편집 막대에서 다시 보이기)">숨기기</button>}
    </div>}
    {children}
    {c.edit && id !== 'main' && <div className="blkH" onPointerDown={startH} title="끌어서 높이 조절 (크기 고정이 켜집니다)" aria-label={BLOCK_NAME[id] + ' 높이 조절'} />}
  </div>
}
