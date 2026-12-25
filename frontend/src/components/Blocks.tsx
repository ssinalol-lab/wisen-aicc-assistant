import { api } from '../lib/api'
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * 상담 지원 화면 블록 배치 ([화면 편집]) — 블록마다 독립 카드.
 * - 카드마다 위치·크기(작업 영역 대비 비율 x·y·w·h)와 쌓임 순서(z)를 가진다. 한 카드를 옮기거나 키우거나 숨겨도 다른 카드는 그대로다.
 * - 카드 크기는 항상 고정이고 넘치는 내용은 카드 안에서 스크롤한다 (내용에 따라 크기가 변하지 않는다).
 * - 편집 중에만 이름 막대를 끌어 옮기고, 오른쪽 아래 주름을 끌어 크기를 바꾼다. 다른 카드·가장자리 가까이(8px)에서는 붙는다.
 * - 겹치기를 허용하고 누르거나 옮긴 카드가 맨 위로 온다 (평소에 누른 것은 저장하지 않음).
 * - 화면 어디서나 오른쪽 클릭 → 블록 보이기·숨기기 메뉴. 배치는 상담사 계정에 저장한다.
 */
export type BlockId = 'tx' | 'nxt' | 'input' | 'main' | 'kms' | 'ta' | 'log'
export const BLOCK_NAME: Record<BlockId, string> = { tx: 'STT 대화록', nxt: '다음 할 일', input: '발화 직접 입력', main: 'Agent Assist', kms: 'KMS 검색', ta: 'TA 분석 · 상담유형 분류', log: '응답시간 · 처리 이력' }
type Pos = { x: number; y: number; w: number; h: number }
type Blk = Partial<Pos> & { z?: number; hide?: boolean }
export type Layout = { v: 2; b: Partial<Record<BlockId, Blk>> }
export const ALL: BlockId[] = ['tx', 'nxt', 'input', 'main', 'kms', 'ta', 'log']
const MIN_W: Partial<Record<BlockId, number>> = { main: 360, tx: 240 }
const MIN_H: Partial<Record<BlockId, number>> = { tx: 160, nxt: 110, kms: 140, ta: 140, log: 44, input: 110, main: 260 }
const GAP = 12, SNAP = 8

/** 기본 배치 (세 칸 모습). 발화 직접 입력 카드가 있으면 왼쪽을 나눈다. */
export function defaults(input: boolean): Record<BlockId, Pos> {
  const L = { x: 0, w: 0.29 }, C = { x: 0.302, w: 0.458 }, R = { x: 0.772, w: 0.228 }
  return {
    tx: { ...L, y: 0, h: input ? 0.47 : 0.685 },
    nxt: { ...L, y: input ? 0.485 : 0.70, h: input ? 0.30 : 0.30 },
    input: { ...L, y: 0.80, h: 0.20 },
    main: { ...C, y: 0, h: 1 },
    kms: { ...R, y: 0, h: 0.42 },
    ta: { ...R, y: 0.435, h: 0.475 },
    log: { ...R, y: 0.925, h: 0.075 },
  }
}
const EMPTY: Layout = { v: 2, b: {} }
const key = (user: string) => 'wisen-console-layout:' + (user || 'anon')
const num = (v: any, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined)
/** 저장된 배치를 검사해 고친다. 예전 세 칸 배치(v:1)는 숨김만 이어받고 자리는 기본 배치로. */
function norm(v: any): Layout {
  const b: Layout['b'] = {}
  if ((v?.v === 1 || v?.v === 2) && v.b && typeof v.b === 'object') {
    for (const id of ALL) {
      const x = v.b[id]; if (!x || typeof x !== 'object') continue
      const o: Blk = {}
      if (v.v === 2) {
        const p = { x: num(x.x, 0, 0.98), y: num(x.y, 0, 0.98), w: num(x.w, 0.05, 1), h: num(x.h, 0.03, 1) }
        if (p.x !== undefined && p.y !== undefined && p.w !== undefined && p.h !== undefined) Object.assign(o, p)
        const z = num(x.z, 0, 9999); if (z !== undefined) o.z = Math.round(z)
      }
      if (x.hide && id !== 'main') o.hide = true
      if (Object.keys(o).length) b[id] = o
    }
  }
  return { v: 2, b }
}
const cache = (user: string) => { try { return norm(JSON.parse(localStorage.getItem(key(user)) || 'null')) } catch { return structuredClone(EMPTY) } }
const placed = (l: Layout) => ALL.some((id) => l.b[id]?.x !== undefined)

type Ctx = {
  lay: Layout; edit: boolean; input: boolean
  set: (f: (l: Layout) => Layout) => void
  pos: (id: BlockId) => Pos; z: (id: BlockId) => number
  front: (id: BlockId, save: boolean) => void
  /** 지금 배치를 모든 카드 좌표로 굳힌다 (처음 옮길 때) */
  pin: (l: Layout) => Layout
}
const C = createContext<Ctx | null>(null)

/** 배치는 상담사 계정에 저장한다 (서버 /me/prefs/console-layout, 단독 HTML 은 이 브라우저). 이 브라우저에도 사본을 두어 바로 그린다. */
export function useLayout(user: string, input: boolean, onErr?: (m: string) => void) {
  const [lay, setLay] = useState<Layout>(() => cache(user))
  const [edit, setEdit] = useState(false), [tmpZ, setTmpZ] = useState<Partial<Record<BlockId, number>>>({})
  const timer = useRef(0)
  useEffect(() => {
    setLay(cache(user)); setTmpZ({}); let off = false
    api<any>('/me/prefs/console-layout').then((v) => { if (!off && v) { const n = norm(v); setLay(n); try { localStorage.setItem(key(user), JSON.stringify(n)) } catch { /* 무시 */ } } }).catch(() => { /* 서버에 없으면 사본 사용 */ })
    return () => { off = true }
  }, [user])
  const push = (n: Layout) => { const s0 = ++timer.current; queueMicrotask(() => { if (s0 !== timer.current) return; api('/me/prefs/console-layout', { method: 'PUT', json: n }).catch((e) => onErr?.('화면 배치를 계정에 저장하지 못했습니다 (이 브라우저에는 저장됨): ' + e.message)) }) }
  const set = (f: (l: Layout) => Layout) => setLay((l) => { const n = f(structuredClone(l)); try { localStorage.setItem(key(user), JSON.stringify(n)) } catch { /* 무시 */ } push(n); return n })
  const def = defaults(input)
  const pos = (id: BlockId): Pos => { const b = lay.b[id]; return b && b.x !== undefined ? (b as Pos) : def[id] }
  const zOf = (id: BlockId) => tmpZ[id] ?? lay.b[id]?.z ?? ALL.indexOf(id) + 1
  const maxZ = () => Math.max(...ALL.map(zOf))
  const pin = (l: Layout) => { if (!placed(l)) for (const id of ALL) l.b[id] = { ...l.b[id], ...def[id] }; return l }
  const front = (id: BlockId, save: boolean) => {
    if (zOf(id) === maxZ() && ALL.filter((x) => zOf(x) === zOf(id)).length === 1) return
    const z = maxZ() + 1
    if (save) { setTmpZ({}); set((l) => { l.b[id] = { ...l.b[id], z }; return l }) } else setTmpZ((t) => ({ ...t, [id]: z }))
  }
  /** 처음 화면으로: 자리·크기·순서·숨김 모두 기본 */
  const reset = () => { setTmpZ({}); set(() => structuredClone(EMPTY)) }
  const ctx: Ctx = { lay, edit, input, set, pos, z: zOf, front, pin }
  const isDefault = !ALL.some((x) => lay.b[x])
  const hidden = ALL.filter((x) => lay.b[x]?.hide)
  const toggle = (id: BlockId, show?: boolean) => { if (id === 'main') return; const on = show ?? !!lay.b[id]?.hide; set((l) => { l.b[id] = { ...l.b[id], hide: !on }; if (on) l.b[id]!.z = Math.max(...ALL.map((x) => l.b[x]?.z ?? ALL.indexOf(x) + 1)) + 1; return l }) }
  /** 다른 카드에 절반 넘게 가려진 카드 */
  const covered = (ids: BlockId[]) => ids.filter((id) => {
    const a = pos(id), area = a.w * a.h; if (!area) return false
    let cov = 0
    for (const o of ids) if (o !== id && zOf(o) > zOf(id)) { const b = pos(o); const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (w > 0 && h > 0) cov += w * h }
    return cov / area > 0.5
  })
  return { ctx, lay, edit, setEdit, reset, isDefault, hidden, show: (id: BlockId) => toggle(id, true), toggle, covered }
}

export function LayoutProvider({ ctx, children }: { ctx: Ctx; children: ReactNode }) { return <C.Provider value={ctx}>{children}</C.Provider> }

/** 카드를 놓는 작업 영역. 오른쪽 클릭 메뉴는 onMenu 로 넘긴다 (입력칸·글자 선택 중에는 브라우저 기본 메뉴). */
export function Canvas({ ids, render, onMenu }: { ids: BlockId[]; render: (id: BlockId) => ReactNode; onMenu: (x: number, y: number) => void }) {
  const c = useContext(C)!
  return <div className={'wcan' + (c.edit ? ' editing' : '')} onContextMenu={(e) => {
    const t = e.target as HTMLElement
    if (t.closest('input,textarea,select,[contenteditable=true],a[href]') || (window.getSelection()?.toString() || '').trim()) return
    e.preventDefault(); onMenu(e.clientX, e.clientY)
  }}>
    {ids.filter((id) => !c.lay.b[id]?.hide).map((id) => <Slot0 key={id}>{render(id)}</Slot0>)}
  </div>
}
const Slot0 = ({ children }: { children: ReactNode }) => <>{children}</>

/** 맞붙일 선: 작업 영역 가장자리와 다른 카드 가장자리(붙이기·간격 두기) */
function snap1(v: number, len: number, lines: number[], max: number) {
  let best = v, d = SNAP + 1
  for (const L of lines) {
    if (Math.abs(v - L) < d) { d = Math.abs(v - L); best = L }
    if (Math.abs(v + len - L) < d) { d = Math.abs(v + len - L); best = L - len }
  }
  return Math.min(Math.max(0, best), Math.max(0, max - len))
}

/** 카드 하나. 자리·크기는 작업 영역 비율, 카드 안 스크롤. 편집 중이면 이름 막대(끌어 옮기기·숨기기)와 오른쪽 아래 크기 손잡이. */
export function Block({ id, className, style, children, sig, lift, ...rest }: { id: BlockId; className: string; style?: CSSProperties; children: ReactNode; sig?: string; lift?: boolean } & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'style'> & { ref0?: React.Ref<HTMLDivElement> }) {
  const c = useContext(C)!, el = useRef<HTMLDivElement | null>(null), slot = useRef<HTMLDivElement | null>(null), { ref0, ...r2 } = rest as any
  const p = c.pos(id)
  // 새 내용이 오면 카드 맨 위부터 보이게
  useEffect(() => { if (el.current && sig !== undefined) el.current.scrollTop = 0 }, [sig])
  const setRef = (n: HTMLDivElement | null) => { el.current = n; if (typeof ref0 === 'function') ref0(n); else if (ref0) ref0.current = n }
  const ss: CSSProperties = { left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, height: `${p.h * 100}%`, zIndex: lift ? 900 : c.z(id), minWidth: MIN_W[id] ?? 200, minHeight: MIN_H[id] ?? 100 }

  // 끌기: mode 'm' 옮기기, 'r' 크기 (오른쪽 아래)
  const start = (mode: 'm' | 'r') => (e: React.PointerEvent) => {
    if (!c.edit || e.button !== 0) return
    const n = slot.current, can = n?.parentElement; if (!n || !can) return
    e.preventDefault(); e.stopPropagation()
    const W = can.clientWidth || 1, H = can.clientHeight || 1
    const r0 = { x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight }, x0 = e.clientX, y0 = e.clientY
    const others = [...can.querySelectorAll<HTMLElement>(':scope>.wslot')].filter((o) => o !== n).map((o) => ({ l: o.offsetLeft, t: o.offsetTop, r: o.offsetLeft + o.offsetWidth, b: o.offsetTop + o.offsetHeight }))
    const xs = [0, W, ...others.flatMap((o) => [o.l, o.r, o.l - GAP, o.r + GAP])], ys = [0, H, ...others.flatMap((o) => [o.t, o.b, o.t - GAP, o.b + GAP])]
    const minW = MIN_W[id] ?? 200, minH = MIN_H[id] ?? 100
    let cur = { ...r0 }
    n.classList.add('moving'); c.front(id, true)
    const mv = (ev: PointerEvent) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0
      if (mode === 'm') cur = { ...r0, x: snap1(r0.x + dx, r0.w, xs, W), y: snap1(r0.y + dy, r0.h, ys, H) }
      else {
        const sn = (v: number, lines: number[]) => { let b = v, d = SNAP + 1; for (const L of lines) if (Math.abs(v - L) < d) { d = Math.abs(v - L); b = L } return b }
        const rgt = Math.min(W, sn(r0.x + r0.w + dx, xs)), bot = Math.min(H, sn(r0.y + r0.h + dy, ys))
        cur = { ...r0, w: Math.max(minW, rgt - r0.x), h: Math.max(minH, bot - r0.y) }
      }
      n.style.left = cur.x + 'px'; n.style.top = cur.y + 'px'; n.style.width = cur.w + 'px'; n.style.height = cur.h + 'px'
    }
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      n.classList.remove('moving')
      const same = cur.x === r0.x && cur.y === r0.y && cur.w === r0.w && cur.h === r0.h
      const f = same ? p : { x: cur.x / W, y: cur.y / H, w: Math.min(1, cur.w / W), h: Math.min(1, cur.h / H) }
      // React 는 바뀌지 않은 속성을 다시 쓰지 않으므로, 끄는 동안 쓴 px 값을 최종 비율로 직접 바꿔 둔다
      n.style.left = f.x * 100 + '%'; n.style.top = f.y * 100 + '%'; n.style.width = f.w * 100 + '%'; n.style.height = f.h * 100 + '%'
      if (same) return
      c.set((l) => { c.pin(l); l.b[id] = { ...l.b[id], ...f }; return l })
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  return <div ref={slot} className={'wcol wslot s-' + id + (c.edit ? ' blkE' : '')} id={id === 'tx' ? 'wL' : id === 'main' ? 'wC' : id === 'kms' ? 'wR' : undefined} style={ss}
    onPointerDownCapture={() => c.front(id, c.edit)}>
    {c.edit && <div className="blkBar" onPointerDown={start('m')} title="끌어서 옮기기">
      <span className="grip">⋮⋮ {BLOCK_NAME[id]}</span>
      {id !== 'main' && <button type="button" className="hideB" onPointerDown={(e) => e.stopPropagation()} onClick={() => c.set((l) => { l.b[id] = { ...l.b[id], hide: true }; return l })} title="이 블록 숨기기 (오른쪽 클릭 메뉴나 편집 막대에서 다시 보이기)">숨기기</button>}
    </div>}
    <div {...r2} ref={setRef} data-blk={id} className={className + ' fixh'} style={style}>{children}</div>
    {c.edit && <div className="blkR" onPointerDown={start('r')} title="끌어서 크기 조절" aria-label={BLOCK_NAME[id] + ' 크기 조절'} />}
  </div>
}

/** 오른쪽 클릭 메뉴: 블록 보이기·숨기기, 화면 편집, 기본 배치로 */
export function LayoutMenu({ at, ids, L, onClose }: { at: { x: number; y: number }; ids: BlockId[]; L: ReturnType<typeof useLayout>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('pointerdown', off, true); window.addEventListener('keydown', esc); window.addEventListener('resize', onClose)
    ref.current?.querySelector<HTMLElement>('button')?.focus()
    return () => { window.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', esc); window.removeEventListener('resize', onClose) }
  }, [onClose])
  const x = Math.min(at.x, window.innerWidth - 250), y = Math.min(at.y, window.innerHeight - 60 - 34 * (ids.length + 2))
  return <div ref={ref} className="lmenu" role="menu" aria-label="화면 블록" style={{ left: x, top: Math.max(8, y) }}>
    <div className="lmh">보일 블록</div>
    {ids.map((id) => { const on = !L.lay.b[id]?.hide; return <button key={id} role="menuitemcheckbox" aria-checked={on} disabled={id === 'main'} title={id === 'main' ? 'Agent Assist 는 숨기지 않습니다 (요약 확정이 여기에 있음)' : undefined} onClick={() => { L.toggle(id); onClose() }}><i>{on ? '✓' : ''}</i>{BLOCK_NAME[id]}</button> })}
    <hr />
    <button role="menuitem" onClick={() => { L.setEdit(!L.edit); onClose() }}><i />{L.edit ? '편집 끝내기' : '화면 편집'}</button>
    <button role="menuitem" disabled={L.isDefault} onClick={() => { L.reset(); onClose() }}><i />기본 배치로</button>
  </div>
}
