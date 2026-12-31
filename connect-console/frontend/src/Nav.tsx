import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Ic } from './Ic'
import type { Area, Item } from './menu'

/** 위 메뉴. 고른 자리로 바탕이 미끄러져 간다 */
export function TopNav({ list, cur, to }: { list: Area[]; cur?: string; to(a: Area): string }) {
  const ref = useRef<HTMLElement>(null), [p, set] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => { const f = () => { const e = ref.current?.querySelector<HTMLElement>('.on'); set(e && e.offsetWidth ? { left: e.offsetLeft, width: e.offsetWidth } : null) }; f(); const o = new ResizeObserver(f); o.observe(ref.current!); return () => o.disconnect() }, [cur, list.length])
  return <nav ref={ref} className="nav" aria-label="주 메뉴">{p && <i className="pill" style={p} />}{list.map(a => <NavLink key={a.key} to={to(a)} className={cur === a.key ? 'on' : ''} aria-current={cur === a.key ? 'true' : undefined}><Ic n={a.icon} />{a.name}</NavLink>)}</nav>
}
/** 고른 메뉴의 세부 메뉴. 묶음이 있으면 접었다 편다 */
export function Side({ area, cur }: { area: Area; cur: string }) {
  const top = area.items.filter(i => !i.group), groups = [...new Set(area.items.map(i => i.group).filter((g): g is string => !!g))], mine = area.items.find(i => i.to === cur)?.group, fold = ['stats', 'set'].includes(area.key), [open, set] = useState<string[]>(mine ? [mine] : groups.slice(0, 1))
  useEffect(() => { if (mine) set(o => o.includes(mine) ? o : [...o, mine]) }, [mine])
  const L = (i: Item, icon = true) => <NavLink key={i.to} to={i.to} className={i.to === cur ? 'on' : ''}>{icon && <Ic n={i.icon} />}{i.name}</NavLink>
  return <div className="sideL" key={area.key}><h2>{area.name}</h2>{top.map(i => L(i))}{groups.map(g => { const l = area.items.filter(i => i.group === g), on = !fold || open.includes(g); return <div key={g} className={'sg' + (on ? ' open' : '')}>{fold ? <button type="button" aria-expanded={on} onClick={() => set(on ? open.filter(x => x !== g) : [...open, g])}><Ic n={l[0].icon} />{g}<Ic n="down" s={14} /></button> : <h3>{g}</h3>}<div className="sgl"><div>{l.map(i => L(i, false))}</div></div></div> })}</div>
}
