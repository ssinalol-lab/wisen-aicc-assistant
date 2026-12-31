import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { get } from '../api'
import { useApp } from '../lib'
import type { Doc, Page, Wall } from '../types'
import { CELL, grid, noticesOn, useTick, WidgetView } from './widgets'

/** 공지 목록. 화면마다 따로 부르지 않게 한 번 받은 값을 30초 동안 함께 쓴다 */
let cache: { t: number; p: Promise<Doc[]> } | null = null
export function useNotices(center: string) { const { boot } = useApp(), tick = useTick(30), [l, set] = useState<Doc[]>([]); useEffect(() => { if (!cache || cache.t !== tick) cache = { t: tick, p: get<Doc[]>('/ops/notice').catch(() => []) }; cache.p.then(set) }, [tick]); return noticesOn(l, boot.today, center) }

export default function Stage({ wall, page, over, onScale, foot = true }: { wall: Wall; page: Page; over?: (scale: number, ch: number) => ReactNode; onScale?(s: number): void; foot?: boolean }) {
  const box = useRef<HTMLDivElement>(null), [s, set] = useState(0), g = grid(wall), notices = useNotices(wall.center)
  useLayoutEffect(() => { const el = box.current!, f = () => { const k = Math.min(el.clientWidth / g.W, el.clientHeight / g.H); set(k); onScale?.(k) }; f(); const o = new ResizeObserver(f); o.observe(el); return () => o.disconnect() }, [g.W, g.H])
  return <div className="stageBox" ref={box}><div className="stageFit" style={{ width: g.W * s, height: g.H * s }}>{s > 0 && <div className="stage" data-theme={wall.theme} style={{ width: g.W, height: g.H, transform: `scale(${s})` }}>
    {page.widgets.map((w, i) => <div key={w.id} className="slot" style={{ '--i': i, left: w.x * CELL, top: w.y * g.ch, width: w.w * CELL, height: w.h * g.ch } as never}><WidgetView w={w} wall={wall} W={w.w * CELL - 40} H={w.h * g.ch - 28} notices={notices} /></div>)}
    {over?.(s, g.ch)}{g.foot > 0 && foot && <Foot wall={wall} notices={notices} />}</div>}</div></div>
}
/** 맨 아래 띠: 경고가 있으면 경고를, 없으면 공지를 흘려 보낸다 */
function Foot({ wall, notices }: { wall: Wall; notices: Doc[] }) {
  const { boot, live, liveOk } = useApp(), t = useTick(6), own = boot.me.centerId, al = wall.alert ? (live?.alarms ?? []).filter(a => a.level === 'CRIT' && (!a.center_id || !wall.center || a.center_id === wall.center || a.center_id === own)) : []
  if (!liveOk) return <div className="wfoot crit"><em>연결 끊김</em><b>마지막으로 받은 값을 보여주고 있습니다</b></div>
  if (al.length) { const a = al[t % al.length]; return <div className="wfoot crit" key={a.id}><em>경고 {al.length > 1 ? `${t % al.length + 1}/${al.length}` : ''}</em><b>{a.target}</b><span>{a.text}</span></div> }
  const text = wall.notice ? notices.map(n => (n.level === '긴급' ? '[긴급] ' : '') + n.title + (n.text ? ' · ' + n.text : '')).join('          ') : ''
  return <div className="wfoot">{text && <><em>공지</em><div className="mq"><p key={text} style={{ animationDuration: `${Math.max(18, text.length * .28)}s` }}>{text}</p></div></>}</div>
}
