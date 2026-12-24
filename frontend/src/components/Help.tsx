import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { MANUAL, manualFor, type MSec } from '../lib/manual'
import { HIc } from './Ic'

/** 매뉴얼 블록 하나를 그린다 (p · h3 · note · ul · ol · tbl) */
function Block({ x }: { x: any[] }) {
  const [k, a, b] = x
  if (k === 'p') return <p>{a}</p>
  if (k === 'h3') return <h3>{a}</h3>
  if (k === 'note') return <div className="gnote">{a}</div>
  if (k === 'ul') return <ul>{a.map((t: string) => <li key={t}>{t}</li>)}</ul>
  if (k === 'ol') return <ol>{a.map((t: string) => <li key={t}>{t}</li>)}</ol>
  if (k === 'tbl') return <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr>{a.map((h: string) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{b.map((r: string[], j: number) => <tr key={j}>{r.map((c, n) => <td key={n} style={n === 0 ? { fontWeight: 700 } : undefined}>{c}</td>)}</tr>)}</tbody></table></div>
  return null
}

const text = (s: MSec) => (s.t + ' ' + JSON.stringify(s.b)).toLowerCase()

export function ManualBody({ q = '', secs = MANUAL }: { q?: string; secs?: MSec[] }) {
  const list = q.trim() ? secs.filter((s) => text(s).includes(q.trim().toLowerCase())) : secs
  if (!list.length) return <p className="empty">"{q}" 에 맞는 설명이 없습니다.</p>
  return <>{list.map((s) => <section key={s.id} id={s.id} className="gsec"><h2>{s.t}</h2>{s.b.map((x, i) => <Block key={i} x={x} />)}</section>)}</>
}

/** 상단바 [?]: 오른쪽 안내 창. 페이지가 바뀌지 않아 상담 중에도 본다. 지금 화면의 장을 먼저 연다. */
export function HelpButton() {
  const [open, setOpen] = useState(false)
  return <>
    <button className="helpB" aria-label="사용 가이드" title="사용 가이드 · 매뉴얼 · 기능 설명" aria-expanded={open} onClick={() => setOpen(!open)}>?</button>
    {open && createPortal(<HelpDrawer onClose={() => setOpen(false)} />, document.body)}
  </>
}

function HelpDrawer({ onClose }: { onClose: () => void }) {
  const loc = useLocation(), nav = useNavigate()
  const [q, setQ] = useState('')
  const body = useRef<HTMLDivElement>(null)
  const start = useMemo(() => manualFor(loc.pathname), []) // eslint-disable-line react-hooks/exhaustive-deps
  const go = (id: string) => { const el = body.current?.querySelector('#' + id) as HTMLElement | null; if (el && body.current) body.current.scrollTop = el.offsetTop - 8 }
  useEffect(() => { requestAnimationFrame(() => { const el = body.current?.querySelector('#' + start) as HTMLElement | null; if (el && body.current) body.current.scrollTop = el.offsetTop - 8 }) }, [start])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="helpD" role="dialog" aria-label="WiseN 사용 가이드">
      <div className="hdh">
        <b>사용 가이드</b>
        <select aria-label="목차" value="" onChange={(e) => { const id = e.target.value; setQ(''); setTimeout(() => go(id), 30) }}>
          <option value="" disabled>목차로 이동</option>
          {MANUAL.map((s) => <option key={s.id} value={s.id}>{s.t}</option>)}
        </select>
        <button className="lnk" onClick={() => { onClose(); nav('/help') }} title="전체 화면으로 보기·인쇄">전체 보기</button>
        <button className="ghost sm" onClick={onClose} aria-label="닫기">닫기 ✕</button>
      </div>
      <input type="search" className="hq" placeholder="궁금한 기능을 검색 (예: 녹취, 고정, 채택률)" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="hdb" ref={body}><ManualBody q={q} /></div>
    </div>
  )
}

/** /help: 전체 매뉴얼 (목차 · 인쇄) */
export default function ManualPage() {
  const [q, setQ] = useState('')
  return (
    <main id="guide">
      <aside className="card" id="gNav"><h2><HIc n="layers" />목차</h2>
        <input type="search" className="hq" placeholder="검색" value={q} onChange={(e) => setQ(e.target.value)} />
        <nav id="gToc">{MANUAL.map((s) => <a key={s.id} href={'#' + s.id} onClick={(e) => { e.preventDefault(); setQ(''); setTimeout(() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })) }}>{s.t}</a>)}</nav>
        <div className="row"><button onClick={() => window.print()}>인쇄 · PDF</button></div></aside>
      <article className="card" id="gBody">
        <h1 className="gh">WiseN AICC 사용 가이드</h1><p className="mute" style={{ margin: '0 0 6px' }}>상담사 · 팀장 · QA 담당자 · 관리자 공통 · 화면 사용법과 기능 설명</p>
        <ManualBody q={q} />
      </article>
    </main>
  )
}
