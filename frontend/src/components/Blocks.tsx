import { api } from '../lib/api'
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * 상담 지원 화면 블록 배치 ([화면 편집]) — 블록마다 독립 카드.
 * - 카드마다 위치·크기(작업 영역 대비 비율 x·y·w·h)와 쌓임 순서(z)를 가진다. 한 카드를 옮기거나 키우거나 숨겨도 다른 카드는 그대로다.
 * - 카드 크기는 항상 고정이고 넘치는 내용은 카드 안에서 스크롤한다 (내용에 따라 크기가 변하지 않는다).
 * - 편집 중에만 이름 막대를 끌어 옮기고, 오른쪽 아래 점을 끌어 크기를 바꾼다. 다른 카드·가장자리 가까이(8px)에서는 붙는다.
 * - 겹치기를 허용하고 누르거나 옮긴 카드가 맨 위로 온다 (평소에 누른 것은 저장하지 않음).
 * - 화면 어디서나 오른쪽 클릭 → 블록 보이기·숨기기 메뉴. 배치는 상담사 계정에 저장한다.
 */
export type BlockId = 'tx' | 'nxt' | 'input' | 'main' | 'kms' | 'ta' | 'log' | 'chk' | 'memo' | 'hist' | 'notice' | 'risk' | 'chat' | 'sim'
export const BLOCK_NAME: Record<BlockId, string> = { tx: 'STT 대화록', nxt: '다음 할 일', input: '발화 직접 입력', main: 'Agent Assist', kms: 'KMS 검색', ta: 'TA 분석 · 상담유형 분류', log: '응답시간 · 처리 이력', chk: '필수 안내 체크리스트', memo: '상담 메모', hist: '고객 이전 상담', notice: '공지 · 뉴스', risk: '위험 상담 알림', chat: '팀장 문의 채팅', sim: '유사 상담 사례' }
type Pos = { x: number; y: number; w: number; h: number }
type Blk = Partial<Pos> & { z?: number; hide?: boolean; min?: boolean }
export type Layout = { v: 2; b: Partial<Record<BlockId, Blk>>; lock?: boolean }
export const ALL: BlockId[] = ['tx', 'nxt', 'input', 'main', 'kms', 'ta', 'log', 'chk', 'memo', 'hist', 'notice', 'risk', 'chat', 'sim']
/** 처음에는 숨겨 두는 카드 (오른쪽 클릭 메뉴에서 켬) */
export const DEF_HIDE = new Set<BlockId>(['chk', 'memo', 'hist', 'notice', 'risk', 'chat', 'sim'])
/** 숨김 여부: 저장값이 없으면 기본 숨김 목록을 따른다 */
export const hid = (l: Layout, id: BlockId) => l.b[id]?.hide ?? DEF_HIDE.has(id)
const MIN_W: Partial<Record<BlockId, number>> = { main: 360, tx: 240 }
const MIN_H: Partial<Record<BlockId, number>> = { tx: 160, nxt: 110, kms: 140, ta: 140, log: 44, input: 110, main: 260, chk: 120, memo: 120, hist: 140, notice: 44, risk: 100, chat: 180, sim: 140 }
const GAP = 12, SNAP = 8
/** 카드 크기 조절 손잡이: 네 변과 네 모서리 (오른쪽 아래는 점 손잡이 blkR) */
type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'sw']

/** 기본 배치 (세 칸 모습). 발화 직접 입력 카드가 있으면 왼쪽을 나눈다. */
export function defaults(input: boolean): Record<BlockId, Pos> {
  const L = { x: 0, w: 0.29 }, C = { x: 0.297, w: 0.468 }, R = { x: 0.772, w: 0.228 }
  return {
    tx: { ...L, y: 0, h: input ? 0.47 : 0.685 },
    nxt: { ...L, y: input ? 0.485 : 0.70, h: input ? 0.30 : 0.30 },
    input: { ...L, y: 0.80, h: 0.20 },
    main: { ...C, y: 0, h: 1 },
    kms: { ...R, y: 0, h: 0.42 },
    ta: { ...R, y: 0.435, h: 0.475 },
    log: { ...R, y: 0.925, h: 0.075 },
    // 새로 켜는 카드: 가운데 위쪽에 조금씩 비켜서 (서로 똑같은 자리에 포개지지 않게). 공지 바는 늘 다른 카드 위 (한 줄이라 가려지면 못 읽음)
    chk: { x: 0.53, y: 0.40, w: 0.23, h: 0.58 },
    memo: { x: 0.31, y: 0.56, w: 0.22, h: 0.42 },
    hist: { x: 0.535, y: 0.60, w: 0.225, h: 0.38 },
    notice: { x: 0.297, y: 0.90, w: 0.468, h: 0.075 },
    risk: { x: 0.31, y: 0.60, w: 0.22, h: 0.38 },
    chat: { x: 0.52, y: 0.06, w: 0.24, h: 0.52 },
    sim: { x: 0.54, y: 0.34, w: 0.22, h: 0.44 },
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
      else if (x.hide === false && DEF_HIDE.has(id)) o.hide = false
      if (x.min) o.min = true
      if (Object.keys(o).length) b[id] = o
    }
  }
  return { v: 2, b, ...(v?.lock ? { lock: true } : {}) }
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
  /** 카드 닫기(숨김) — 잠깐 [되돌리기]를 띄운다 */
  close: (id: BlockId) => void
}
const C = createContext<Ctx | null>(null)

/** 배치는 상담사 계정에 저장한다 (서버 /me/prefs/console-layout, 단독 HTML 은 이 브라우저). 이 브라우저에도 사본을 두어 바로 그린다. */
export function useLayout(user: string, input: boolean, onErr?: (m: string) => void) {
  const [lay, setLay] = useState<Layout>(() => cache(user))
  const [undo, setUndo] = useState<BlockId | null>(null), undoT = useRef(0), undoB = useRef<Layout['b'][BlockId]>(undefined)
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
  /** 카드를 맨 위로. 편집 중이 아니면, 그 때문에 절반 넘게 가려질 카드는 그 위에 그대로 남긴다(다만 누른 카드를 절반 넘게 가리는 카드는 남기지 않는다). save 면 순서를 계정에 저장 */
  const front = (id: BlockId, save: boolean) => {
    const order = ALL.filter((x) => !hid(lay, x)).sort((x, y) => zOf(x) - zOf(y)), a = pos(id)
    const keep = new Set<BlockId>()
    if (!edit) for (const o of order) {
      if (o === id) continue
      const q = pos(o), w = Math.min(a.x + a.w, q.x + q.w) - Math.max(a.x, q.x), h = Math.min(a.y + a.h, q.y + q.h) - Math.max(a.y, q.y)
      if (w > 0 && h > 0 && (w * h) / (q.w * q.h || 1) > 0.5 && (w * h) / (a.w * a.h || 1) <= 0.5) keep.add(o)
    }
    const zi = zOf(id), same = order.every((o) => o === id || (keep.has(o) ? zOf(o) > zi : zOf(o) < zi))
    if (same && !save) return
    if (same && save && !Object.keys(tmpZ).length) return
    const t: Partial<Record<BlockId, number>> = { ...tmpZ }; let k = maxZ()
    if (!same) { t[id] = ++k; for (const o of order) if (keep.has(o)) t[o] = ++k }
    if (save) { setTmpZ({}); set((l) => { for (const [o, z] of Object.entries(t)) l.b[o as BlockId] = { ...l.b[o as BlockId], z }; return l }) }
    else setTmpZ(t)
  }
  /** 처음 화면으로: 자리·크기·순서·숨김 모두 기본 */
  const reset = () => { setTmpZ({}); set(() => structuredClone(EMPTY)) }
  const close = (id: BlockId) => { undoB.current = lay.b[id] ? { ...lay.b[id] } : undefined; set((l) => { l.b[id] = { ...l.b[id], hide: true }; return l }); setUndo(id); clearTimeout(undoT.current); undoT.current = window.setTimeout(() => setUndo(null), 7000) }
  const ctx: Ctx = { lay, edit, input, set, pos, z: zOf, front, pin, close }
  const isDefault = !ALL.some((x) => lay.b[x]) && !lay.lock
  const hidden = ALL.filter((x) => hid(lay, x) && !DEF_HIDE.has(x))
  /** 새 카드를 처음 켤 때: 기본 자리가 이미 켜 둔 다른 새 카드와 겹치면 빈 자리 후보로 옮긴다 (추천 지식이 있는 가운데 위쪽은 마지막 후보) */
  const freeSpot = (l: Layout, id: BlockId): Pos | null => {
    if (!DEF_HIDE.has(id) || id === 'notice' || l.b[id]?.x !== undefined) return null  // 공지는 늘 기본 띠 자리
    const others = ALL.filter((o) => o !== id && DEF_HIDE.has(o) && !hid(l, o)).map((o) => { const b = l.b[o]; return b && b.x !== undefined ? (b as Pos) : def[o] })
    const ov = (a: Pos) => Math.max(0, ...others.map((b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 0 && h > 0 ? (w * h) / (a.w * a.h) : 0 }))
    const d = def[id], cand: Pos[] = [d, { x: 0.31, y: 0.60, w: d.w, h: 0.38 }, { x: 0.76 - d.w, y: 0.60, w: d.w, h: 0.38 }, { x: 0.76 - d.w, y: 0.06, w: d.w, h: 0.52 }, { x: 0.31, y: 0.06, w: d.w, h: 0.48 }]
    const ok = cand.find((c) => ov(c) < 0.15)
    return ok && ok !== d ? ok : null
  }
  const toggle = (id: BlockId, show?: boolean) => { if (id === 'main') return; const on = show ?? hid(lay, id); if (on && id === undo) setUndo(null); set((l) => { const sp = on ? freeSpot(l, id) : null; l.b[id] = { ...l.b[id], ...(sp || {}), hide: !on }; if (on) l.b[id]!.z = Math.max(...ALL.filter((x) => x !== id).map((x) => tmpZ[x] ?? l.b[x]?.z ?? ALL.indexOf(x) + 1)) + 1; return l }); if (on && tmpZ[id] !== undefined) setTmpZ((t) => { const n = { ...t }; delete n[id]; return n }) }
  // 새로 켠 카드는 눌러서 잠깐 올린 카드(tmpZ)보다도 위에 둔다. 예전 tmpZ 가 남아 있으면 새 순서를 덮으므로 지운다
  /** 다른 카드에 절반 넘게 가려진 카드 */
  const covered = (ids: BlockId[]) => ids.filter((id) => {
    const a = pos(id), area = a.w * a.h; if (!area) return false
    let cov = 0
    for (const o of ids) if (o !== id && zOf(o) > zOf(id)) { const b = pos(o); const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (w > 0 && h > 0) cov += w * h }
    return cov / area > 0.5
  })
  const setLock = (on: boolean) => set((l) => { if (on) l.lock = true; else delete l.lock; return l })
  return { ctx, lay, edit, setEdit, reset, isDefault, setLock, hidden, show: (id: BlockId) => toggle(id, true), toggle, covered, undo, undoHide: () => { const id = undo, b0 = undoB.current; if (id) set((l) => { if (b0) l.b[id] = { ...b0 }; else delete l.b[id]; return l }); setUndo(null) }, dropUndo: () => setUndo(null) }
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
    {ids.filter((id) => !hid(c.lay, id)).map((id) => <Slot0 key={id}>{render(id)}</Slot0>)}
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
  const mini0 = !!c.lay.b[id]?.min
  const ss: CSSProperties = { left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, ...(mini0 ? {} : { height: `${p.h * 100}%`, minHeight: MIN_H[id] ?? 100 }), zIndex: lift ? 900 : mini0 || id === 'notice' ? 600 + c.z(id) : c.z(id), minWidth: MIN_W[id] ?? 200 }

  // 끌기: mode 'm' 옮기기, 'r' 크기 (오른쪽 아래)
  const b = c.lay.b[id], mini = !!b?.min, movable = c.edit || !c.lay.lock
  // 접어 둔 동안 새 내용이 오면 제목 줄에 점 표시
  const [dot, setDot] = useState(false), sig0 = useRef(sig)
  useEffect(() => { if (sig !== sig0.current) { sig0.current = sig; if (mini) setDot(true) } }, [sig, mini])
  useEffect(() => { if (!mini) setDot(false) }, [mini])
  const toggleMin = () => c.set((l) => { l.b[id] = { ...l.b[id], min: !l.b[id]?.min }; if (!l.b[id]!.min) delete l.b[id]!.min; return l })
  /** 끌기 시작: 이름 막대는 바로, 카드 제목 줄은 4px 넘게 움직였을 때부터 (단추·입력칸 누름은 그대로) */
  const start = (mode: 'm' | Edge, soft = false) => (e: React.PointerEvent) => {
    if (!movable || e.button !== 0 || (mode !== 'm' && mini && /[ns]/.test(mode))) return
    const n = slot.current as HTMLDivElement, can = n?.parentElement as HTMLElement; if (!n || !can) return
    if (soft) {
      const t = e.target as HTMLElement
      if (!t.closest('h2,.mtabs,.ptabs') || (t.closest('button,a,input,select,textarea,label,.r .badge') && !t.closest('.mtabs [role=tab]'))) return
      if (getComputedStyle(n).position !== 'absolute') return
      const x1 = e.clientX, y1 = e.clientY, pe = e.nativeEvent
      const mv0 = (ev: PointerEvent) => { if (Math.abs(ev.clientX - x1) + Math.abs(ev.clientY - y1) > 4) { off(); noClick(); go(pe) } }
      // 끌고 난 뒤의 클릭(탭 전환 등)은 막는다
      const noClick = () => { const k = (ev: Event) => { ev.stopPropagation(); ev.preventDefault() }; window.addEventListener('click', k, true); window.addEventListener('pointerup', () => setTimeout(() => window.removeEventListener('click', k, true), 0), { once: true }) }
      const off = () => { window.removeEventListener('pointermove', mv0); window.removeEventListener('pointerup', off) }
      window.addEventListener('pointermove', mv0); window.addEventListener('pointerup', off)
      return
    }
    e.preventDefault(); e.stopPropagation(); go(e.nativeEvent)
    function go(e: PointerEvent) {
    const W = can.clientWidth || 1, H = can.clientHeight || 1
    const r0 = { x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight }, x0 = e.clientX, y0 = e.clientY
    const others = [...can.querySelectorAll<HTMLElement>(':scope>.wslot')].filter((o) => o !== n).map((o) => ({ l: o.offsetLeft, t: o.offsetTop, r: o.offsetLeft + o.offsetWidth, b: o.offsetTop + o.offsetHeight }))
    const xs = [0, W, ...others.flatMap((o) => [o.l, o.r, o.l - GAP, o.r + GAP])], ys = [0, H, ...others.flatMap((o) => [o.t, o.b, o.t - GAP, o.b + GAP])]
    const minW = MIN_W[id] ?? 240, minH = MIN_H[id] ?? 100
    let cur = { ...r0 }
    n.classList.add('moving'); c.front(id, true); document.body.classList.add('blkDrag')
    const mv = (ev: PointerEvent) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0
      if (mode === 'm') cur = { ...r0, x: snap1(r0.x + dx, r0.w, xs, W), y: snap1(r0.y + dy, r0.h, ys, H) }
      else {
        // 가장자리·모서리 끌기: 움직이는 변만 바꾸고, 반대쪽 변은 그대로 둔다
        const sn = (v: number, lines: number[]) => { let b = v, d = SNAP + 1; for (const L of lines) if (Math.abs(v - L) < d) { d = Math.abs(v - L); b = L } return b }
        let l = r0.x, t = r0.y, r = r0.x + r0.w, b = r0.y + r0.h
        if (mode.includes('e')) r = Math.max(l + minW, Math.min(W, sn(r + dx, xs)))
        if (mode.includes('w')) l = Math.min(r - minW, Math.max(0, sn(l + dx, xs)))
        if (mode.includes('s')) b = Math.max(t + minH, Math.min(H, sn(b + dy, ys)))
        if (mode.includes('n')) t = Math.min(b - minH, Math.max(0, sn(t + dy, ys)))
        cur = { x: l, y: t, w: r - l, h: b - t }
      }
      n.style.left = cur.x + 'px'; n.style.top = cur.y + 'px'; n.style.width = cur.w + 'px'; n.style.height = cur.h + 'px'
    }
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      n.classList.remove('moving'); document.body.classList.remove('blkDrag')
      const same = cur.x === r0.x && cur.y === r0.y && cur.w === r0.w && cur.h === r0.h
      const f = same ? p : { x: cur.x / W, y: cur.y / H, w: Math.min(1, cur.w / W), h: mini ? p.h : Math.min(1, cur.h / H) }
      // React 는 바뀌지 않은 속성을 다시 쓰지 않으므로, 끄는 동안 쓴 px 값을 최종 비율로 직접 바꿔 둔다
      n.style.left = f.x * 100 + '%'; n.style.top = f.y * 100 + '%'; n.style.width = f.w * 100 + '%'; n.style.height = mini ? '' : f.h * 100 + '%'
      if (same) return
      c.set((l) => { c.pin(l); l.b[id] = { ...l.b[id], ...f }; return l })
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    }
  }
  return <div ref={slot} className={'wcol wslot s-' + id + (c.edit ? ' blkE' : '') + (mini ? ' mini' : '') + (movable ? ' mov' : '') + (id !== 'main' ? ' hasX' : '')} id={id === 'tx' ? 'wL' : id === 'main' ? 'wC' : id === 'kms' ? 'wR' : undefined} style={ss}
    onPointerDownCapture={() => c.front(id, c.edit)} onPointerDown={start('m', true)}>
    {c.edit && <div className="blkBar" onPointerDown={start('m')} title="끌어서 옮기기">
      <span className="grip">⋮⋮ {BLOCK_NAME[id]}</span>
      {id !== 'log' && <button type="button" className="hideB" onPointerDown={(e) => e.stopPropagation()} onClick={toggleMin} title={mini ? '펼치기' : '제목 줄만 남기고 접기'}>{mini ? '펼치기' : '접기'}</button>}
      {id !== 'main' && <button type="button" className="hideB" onPointerDown={(e) => e.stopPropagation()} onClick={() => c.set((l) => { l.b[id] = { ...l.b[id], hide: true }; return l })} title="이 블록 숨기기 (오른쪽 클릭 메뉴나 편집 막대에서 다시 보이기)">숨기기</button>}
    </div>}
    <div {...r2} ref={setRef} data-blk={id} className={className + ' fixh'} style={style}>{children}</div>
    {!c.edit && id !== 'log' && <button type="button" className={'blkMin' + (dot ? ' dot' : '')} onClick={() => { toggleMin(); if (mini) c.front(id, false) }} aria-expanded={!mini} title={mini ? '원래 크기로 펼치기' : '제목 줄만 남기고 접기'} aria-label={BLOCK_NAME[id] + (mini ? ' 펼치기' : ' 접기')}>{mini ? <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg> : <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 9h7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>}</button>}
    {!c.edit && id !== 'main' && <button type="button" className="blkX" onClick={() => c.close(id)} title="카드 닫기 (오른쪽 클릭 메뉴에서 다시 열기)" aria-label={BLOCK_NAME[id] + ' 닫기'}><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg></button>}
    {movable && !mini && <div className="blkR" onPointerDown={start('se')} title="끌어서 크기 조절" aria-label={BLOCK_NAME[id] + ' 크기 조절'} />}
    {movable && EDGES.filter((g) => !mini || g === 'e' || g === 'w').map((g) => <div key={g} className={'blkE_ e-' + g} onPointerDown={start(g)} aria-hidden="true" />)}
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
    {ids.map((id, i) => { const on = !hid(L.lay, id); return <span key={id} style={{ display: 'contents' }}>{DEF_HIDE.has(id) && !DEF_HIDE.has(ids[i - 1]) && <div className="lmh">추가 카드</div>} <button key={id} role="menuitemcheckbox" aria-checked={on} disabled={id === 'main'} title={id === 'main' ? 'Agent Assist 는 숨기지 않습니다 (요약 확정이 여기에 있음)' : undefined} onClick={() => { L.toggle(id); onClose() }}><i>{on ? '✓' : ''}</i>{BLOCK_NAME[id]}</button></span> })}
    <hr />
    <button role="menuitem" onClick={() => { L.setEdit(!L.edit); onClose() }}><i />{L.edit ? '편집 끝내기' : '화면 편집'}</button>
    <button role="menuitemcheckbox" aria-checked={!!L.lay.lock} onClick={() => { L.setLock(!L.lay.lock); onClose() }} title="켜면 평소에는 카드를 옮기거나 크기를 바꿀 수 없습니다 ([화면 편집]에서는 가능)"><i>{L.lay.lock ? '✓' : ''}</i>배치 잠금</button>
    <button role="menuitem" disabled={L.isDefault} onClick={() => { L.reset(); onClose() }}><i />기본 배치로</button>
  </div>
}
