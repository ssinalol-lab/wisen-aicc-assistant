import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { get } from '../api'
import { useApp } from '../lib'
import type { Wall } from '../types'
import Stage from '../wall/Stage'
import { useTick } from '../wall/widgets'

/** 전광판 보기. 메뉴 없이 화면 전체에 띄우고, 고친 내용은 30초 안에 따라온다 */
export default function WallPlay() {
  const { id } = useParams(), { boot, can } = useApp(), nav = useNavigate(), [qs] = useSearchParams(), [wall, set] = useState<Wall | null>(null), [err, setErr] = useState(''), [i, setI] = useState(+(qs.get('page') ?? 0)), [pause, setPause] = useState(false), [ui, setUi] = useState(true), hide = useRef(0), tick = useTick(30), box = useRef<HTMLDivElement>(null)
  useEffect(() => { get<Wall[]>('/ops/wall').then(l => { const w = l.find(x => x.id === id); if (w) { set(w); setErr('') } else setErr('이 전광판이 없거나 볼 권한이 없습니다.') }, e => setErr(e.message)) }, [id, tick])
  const pages = wall?.pages ?? [], n = pages.length, p = pages[n ? i % n : 0], go = (d: number) => setI(x => (x + d + n) % Math.max(1, n))
  useEffect(() => { if (!wall?.rotate || pause || n < 2) return; const t = setTimeout(() => go(1), Math.max(5, p?.sec || 20) * 1000); return () => clearTimeout(t) }, [i, pause, n, p?.sec, wall?.rotate])
  const wake = () => { setUi(true); clearTimeout(hide.current); hide.current = window.setTimeout(() => setUi(false), 3000) }, full = () => document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen().catch(() => {}), close = () => { if (document.fullscreenElement) document.exitFullscreen(); nav('/walls') }
  useEffect(() => { wake(); const k = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === ' ') { e.preventDefault(); setPause(x => !x) } else if (e.key === 'f') full(); else return; wake() }; addEventListener('keydown', k); return () => { removeEventListener('keydown', k); clearTimeout(hide.current) } }, [n])
  // TV 화면이 꺼지지 않게 한다
  useEffect(() => { let l: { release(): void } | null = null; (navigator as any).wakeLock?.request('screen').then((x: typeof l) => { l = x }, () => {}); return () => { l?.release() } }, [])
  if (!wall || !p) return <div className="wplay"><p className="empty">{err || '전광판을 불러오는 중입니다.'}{err && <><br /><button type="button" onClick={close}>목록으로</button></>}</p></div>
  const off = !wall.on || wall.from && boot.today < wall.from || wall.to && boot.today > wall.to
  return <div ref={box} className={'wplay' + (ui ? '' : ' idle')} data-theme={wall.theme} onMouseMove={wake} onClick={wake}>
    {off ? <p className="empty">{wall.name}: 지금은 보여 주는 기간이 아닙니다.</p> : <Stage key={p.id} wall={wall} page={p} />}
    <div className="wctl"><b>{wall.name}</b>{n > 1 && <><button type="button" aria-label="이전 화면" onClick={() => go(-1)}>◀</button><span>{p.name} {i % n + 1}/{n}</span><button type="button" aria-label="다음 화면" onClick={() => go(1)}>▶</button>{wall.rotate && <button type="button" onClick={() => setPause(!pause)}>{pause ? '이어서 넘기기' : '멈춤'}</button>}</>}{document.fullscreenEnabled && <button type="button" onClick={full}>전체 화면</button>}{can('wall') && (!boot.me.centerId || boot.me.centerId === wall.center) && <button type="button" onClick={() => nav(`/wall/${id}/edit`)}>편집</button>}<button type="button" onClick={close}>닫기</button></div></div>
}
