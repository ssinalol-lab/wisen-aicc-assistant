import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Ic } from './Ic'
import type { Area, Item } from './menu'

const read = (): string[] => { try { return JSON.parse(localStorage.getItem('cc.recent') ?? '[]') } catch { return [] } }
export const remember = (to: string) => { try { localStorage.setItem('cc.recent', JSON.stringify([to, ...read().filter(x => x !== to)].slice(0, 6))) } catch { /* 저장 못 하면 최근 목록만 비어 있다 */ } }
/** 메뉴 찾기(Ctrl+K). 메뉴, 통계, 설정 이름과 설명에서 찾는다 */
export default function Palette({ areas, onClose }: { areas: Area[]; onClose(): void }) {
  const nav = useNavigate(), [q, setQ] = useState(''), [i, setI] = useState(0), dlg = useRef<HTMLDialogElement>(null), list = useRef<HTMLUListElement>(null); useEffect(() => { dlg.current?.showModal() }, [])
  const all = useMemo(() => areas.flatMap(a => a.items.map(it => ({ ...it, area: a.name }))), [areas]), n = (s: string) => s.toLowerCase().replace(/[\s·]/g, ''), k = n(q)
  const hits: (Item & { area: string })[] = k ? all.map(x => ({ x, p: n(x.name).startsWith(k) ? 0 : n(x.name).includes(k) ? 1 : n((x.group ?? '') + x.area).includes(k) ? 2 : n(x.desc).includes(k) ? 3 : 9 })).filter(x => x.p < 9).sort((a, b) => a.p - b.p).slice(0, 12).map(x => x.x) : read().map(r => all.find(x => x.to === r)).filter(x => !!x) as never
  const go = (it?: Item) => { if (!it) return; onClose(); nav(it.to) }, move = (d: number) => { const x = Math.max(0, Math.min(hits.length - 1, i + d)); setI(x); list.current?.children[x]?.scrollIntoView({ block: 'nearest' }) }
  return <dialog ref={dlg} className="modal pal" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === dlg.current) onClose() }}><div className="palQ"><Ic n="search" s={18} /><input autoFocus aria-label="메뉴 찾기" placeholder="메뉴, 통계, 설정 찾기" value={q} onChange={e => { setQ(e.target.value); setI(0) }} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1) } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) go(hits[i]) }} /><kbd>Esc</kbd></div>
    {!k && hits.length > 0 && <small className="palH">최근에 연 화면</small>}<ul ref={list}>{hits.map((h, x) => <li key={h.to}><button type="button" className={x === i ? 'on' : ''} onMouseMove={() => setI(x)} onClick={() => go(h)}><Ic n={h.icon} /><span><b>{h.name}</b><small>{h.desc}</small></span><em>{[h.area, h.group].filter(Boolean).join(' › ')}</em></button></li>)}</ul>{!hits.length && <p className="empty">{k ? '찾는 메뉴가 없습니다. 다른 말로 찾아 보세요.' : '이름이나 하려는 일을 입력해 보세요. 예: 휴일, 포기율, 재처리'}</p>}</dialog>
}
