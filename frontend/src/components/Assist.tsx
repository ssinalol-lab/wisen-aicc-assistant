import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { Analysis, Nba, Rec, Script } from '../lib/types'
import { useCall } from '../lib/session'
import { docUrl } from '../offline/env'
import { opaqueHref } from '../offline/shim'
import { Mark } from './Hl'

/**
 * Agent Assist 추천 (고객사 12/18 답변 SFR-029)
 * - 업무지식 · FAQ · 스크립트를 같은 자리에서 탭으로 나눠 보여 준다 (같은 엔진, 대상만 구분)
 * - 다음 할 일(NBA)은 상담유형·상황별 룰로 고른 처리 액션
 * - 근거 문서명·링크 + 근거 단락, 상담사 활용(열기·활용·처리 완료)은 추천 이력에 남는다
 */

export type RecKind = 'doc' | 'faq' | 'script' | 'nba'
/** 추천 이력에 상담사 활용을 남긴다 (실패해도 화면은 그대로) */
export function recEvent(callId: string, kind: RecKind, ref: string | number, action: 'open' | 'adopt' | 'unadopt' | 'vote', value?: number) {
  api(`/calls/${callId}/recommend-events`, { method: 'POST', json: { kind, ref: String(ref), action, value } }).catch(() => {})
}

const STG: Record<string, string> = { open: 's1', verify: 's2', empathy: 's3', guide: 's4', hold: 's5', close: 's6' }
const CAT: Record<string, string> = { 확인: 'c1', 처리: 'c2', 안내: 'c3', 이관: 'c4', 후속: 'c5' }

/** 근거 문서명 + 링크. 새 창으로 원문(근거 단락 표시)을 연다. 주소를 만들 수 없는 미리보기 창이면 화면 안에서 연다 */
export function DocLink({ n, title, hl, callId, kind, label, refId }: { n: number; title?: string; hl?: string; callId?: string; kind?: RecKind; label?: string; refId?: string | number }) {
  const [inline, setInline] = useState(false)
  const url = docUrl(n, hl)
  const log = () => { if (callId && kind) recEvent(callId, kind, refId ?? n, 'open') }
  return <>
    <a className="doclink" href={opaqueHref ? undefined : url} target="_blank" rel="noopener" title={`근거 문서 #${n}${title ? ' ' + title : ''} · 새 창으로 열기`}
      onClick={(e) => { log(); if (opaqueHref) { e.preventDefault(); setInline(true) } }}>
      <span aria-hidden="true">📄</span>{label ?? <>#{n}{title ? ' ' + title : ''}</>}<span className="ext" aria-hidden="true">↗</span></a>
    {inline && createPortal(<div className="dlg" role="dialog" aria-label="근거 문서" onClick={(e) => { if (e.target === e.currentTarget) setInline(false) }}>
      <div className="box docbox"><button className="x" aria-label="닫기" onClick={() => setInline(false)}>×</button><DocBody n={n} hl={hl} /></div></div>, document.body)}
  </>
}

/** 근거 문서 보기 (/doc/:n?hl=근거 단락). 근거 단락이 있는 문단에 표시하고 그 자리로 옮긴다 */
export function DocBody({ n, hl }: { n: number; hl?: string }) {
  const { data: d, error } = useQuery({ queryKey: ['kms', n], queryFn: () => api<Rec & { kind: string }>(`/kms/${n}`) })
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { ref.current?.scrollIntoView({ block: 'center' }) }, [d])
  if (error) return <p className="empty">문서를 찾지 못했습니다: {(error as Error).message}</p>
  if (!d) return <p className="empty">불러오는 중…</p>
  const key = (hl || '').replace(/[.…]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 40)
  const paras = d.answer.split(/\n{2,}|\n(?=[■▶①②③④⑤\[]|\d+\.\s)/).map((x) => x.trim()).filter(Boolean)
  const flat = (s: string) => s.replace(/\s+/g, ' ')
  let hit = key ? paras.findIndex((p) => flat(p).includes(key)) : -1
  if (hit < 0 && key) hit = paras.findIndex((p) => key.split(' ').filter((w) => w.length > 1).some((w) => flat(p).includes(w)))
  return (
    <article className="docv">
      <div className="mute crumb">{d.kind === 'faq' ? 'FAQ' : '업무지식'} · {d.path || '유형 없음'} · {d.channel}{d.date ? ' · 기준일 ' + d.date : ''}</div>
      <h1>#{d.n} {d.title}</h1>
      {hit >= 0 && <p className="mute hlnote">노란색 단락이 추천 근거로 쓰인 부분입니다 (검색 단계에서 찾은 단락).</p>}
      {paras.map((p, i) => i === hit ? <p key={i} className="hl" ref={ref as any}>{p}</p> : <p key={i}>{p}</p>)}
    </article>
  )
}

/** 단독 창: /doc/:n?hl=… */
export function DocPage() {
  const path = (location.hash.startsWith('#/doc/') ? location.hash.slice(1) : location.pathname)
  const n = parseInt(path.split('/doc/')[1] || '0', 10)
  const qs = new URLSearchParams(path.includes('?') ? path.split('?')[1] : location.search)
  useEffect(() => { document.title = `근거 문서 #${n} · WiseN` }, [n])
  return <main className="docpage"><div className="box"><DocBody n={n} hl={qs.get('hl') || undefined} /></div></main>
}

function FaqCard({ r, callId, say, top }: { r: Rec; callId: string; say: (m: string) => void; top?: boolean }) {
  const [open, setOpen] = useState(false), [used, setUsed] = useState(false)
  const q = r.title.replace(/^\[[^\]]+\]\s*/, '')
  return (
    <div className={'kc2 faq' + (top ? ' top' : '')}>
      <div className="hd"><span className="badge faqb">FAQ</span><span className="tt">Q. {q}</span></div>
      <div className="ev"><b className="qa">A.</b> {r.lead || r.evidence}</div>
      {open && <pre className="raw">{r.answer.replace(/\n{2,}/g, '\n')}</pre>}
      <div className="ft"><button className="rawb" aria-expanded={open} onClick={() => { setOpen(!open); if (!open) recEvent(callId, 'faq', r.n, 'open') }}>{open ? '답변 닫기 ▴' : '전체 답변 ▾'}</button>
        <DocLink n={r.n} title={r.title} hl={r.evidence} callId={callId} kind="faq" label={`#${r.n} 원문`} />
        <span className="sp" />
        <button className={(top ? 'pri' : 'soft') + ' sm'} onClick={async () => { recEvent(callId, 'faq', r.n, 'adopt'); setUsed(true); try { await navigator.clipboard.writeText(r.lead) } catch { say('복사하지 못했습니다') } }}>{used ? '복사됨' : '답변 복사'}</button></div>
    </div>
  )
}

function ScriptCard({ s, callId, say }: { s: Script; callId: string; say: (m: string) => void }) {
  const [used, setUsed] = useState(false)
  return (
    <div className="kc2 scr">
      <div className="hd"><span className={'stg ' + (STG[s.stage] || '')}>{s.stageName}</span><span className="tt">{s.title}</span><span className="why" title="추천 이유">{s.why}</span></div>
      <p className="body">{s.body}</p>
      <div className="ft">{s.kmsNo ? <DocLink n={s.kmsNo} title={s.kmsTitle} callId={callId} kind="script" refId={s.id} label={`근거 #${s.kmsNo}`} /> : <span className="mute" style={{ fontSize: 12 }}>공통 스크립트</span>}
        <span className="sp" />
        <button className="soft sm" onClick={async () => { recEvent(callId, 'script', s.id, 'adopt'); setUsed(true); try { await navigator.clipboard.writeText(s.body) } catch { say('복사하지 못했습니다') } }}>{used ? '복사됨' : '문구 복사'}</button></div>
    </div>
  )
}

/** 지난 추천: 한 줄씩 쌓이고 오래될수록 흐려진다. 누르면 그 자리에서 카드로 펼친다 */
export function PrevRecs<T extends { n: number; title: string }>({ items, render, label = '지난 추천' }: { items: T[]; render: (r: T) => React.ReactNode; label?: string }) {
  const [open, setOpen] = useState<number | null>(null)
  if (!items.length) return null
  return (
    <div className="prevR">
      <div className="prevH">{label} <b>{items.length}</b><small>대화가 바뀌며 밀려난 추천 · 눌러서 보기</small></div>
      <ul>{items.map((r, i) => <li key={r.n} style={{ opacity: open === r.n ? 1 : Math.max(.45, 1 - i * .12) }}>
        <button className="prevI" aria-expanded={open === r.n} onClick={() => setOpen(open === r.n ? null : r.n)}><span className="no">#{r.n}</span><span className="tt">{r.title.replace(/^\[[^\]]+\]\s*/, '')}</span><span className="ch">{open === r.n ? '▴' : '▾'}</span></button>
        {open === r.n && render(r)}</li>)}</ul>
    </div>
  )
}

/** 업무지식 · FAQ · 스크립트 탭. 업무지식 목록은 Console 의 RecList 를 받아 그린다 */
export function AssistTabs({ a, callId, say, docs }: { a: Analysis; callId: string; say: (m: string) => void; docs: React.ReactNode }) {
  const recs = a.recommendations || [], faq = a.faq || [], scripts = a.scripts || []
  const seen = useRef<Record<string, string>>({}), [fresh, setFresh] = useState<Record<string, boolean>>({})
  useEffect(() => { seen.current = {}; setFresh({}) }, [callId])
  // 다른 탭에 새 추천이 들어오면 점으로 알린다
  useEffect(() => {
    const now = { faq: faq.map((x) => x.n).join(), script: scripts.map((x) => x.id).join() } as Record<string, string>
    const on: string[] = []
    for (const k of ['faq', 'script']) { if (now[k] && now[k] !== seen.current[k]) on.push(k); seen.current[k] = now[k] }
    // 함수형으로 갱신해야 새 통화에서 비운 상태 위에 쌓인다 (앞 통화의 점이 남지 않게)
    if (on.length) setFresh((p) => ({ ...p, ...Object.fromEntries(on.map((k) => [k, true])) }))
  }, [faq.map((x) => x.n).join(), scripts.map((x) => x.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  // FAQ 도 지금 맞는 1건만 크게, 앞서 나왔던 FAQ 는 아래에 한 줄씩 쌓는다
  const [faqPrev, setFaqPrev] = useState<Rec[]>([]), faqTop = useRef<Rec | null>(null)
  useEffect(() => { setFaqPrev([]); faqTop.current = null }, [callId])
  useEffect(() => {
    const t = faq[0] || null, o = faqTop.current
    if (o && (!t || t.n !== o.n)) setFaqPrev((p) => [o, ...p.filter((x) => x.n !== o.n)].filter((x) => !t || x.n !== t.n).slice(0, 10))
    faqTop.current = t
  }, [faq[0]?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  // 탭 없이 한 화면에: 업무지식 1위 카드 → 스크립트·FAQ 한 줄씩 → 지난 추천 (RecList 가 mid 자리에 QuickRows 를 끼운다)
  return <div className="atabs stack"><div className="apane scroll">{docs}</div></div>
}

/** 스크립트·FAQ 를 한 줄씩. 누르면 전문이 펼쳐지고, [복사]는 바로. 없으면 숨김 */
export function QuickRows({ a, callId, say }: { a: Analysis; callId: string; say: (m: string) => void }) {
  // 마우스를 올린 동안·펼친 동안은 목록을 고정해 누르려는 순간 줄이 바뀌지 않게 한다
  const [hold, setHold] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const last = useRef<{ faq: Rec[]; scripts: Script[] }>({ faq: [], scripts: [] })
  const live = { faq: (a.faq || []).slice(0, 2), scripts: (a.scripts || []).slice(0, 3) }
  if (!(hold || open) || !last.current.faq.length && !last.current.scripts.length) last.current = live
  const { faq, scripts } = last.current
  useEffect(() => { setOpen(null); setHold(false); last.current = { faq: [], scripts: [] } }, [callId])
  if (!faq.length && !scripts.length) return null
  const copy = async (t: string, kind: 'script' | 'faq', id: number) => { recEvent(callId, kind, id, 'adopt'); try { await navigator.clipboard.writeText(t); say('복사했습니다') } catch { say('복사하지 못했습니다') } }
  return (
    <div className="qrows" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)}>
      {scripts.map((x) => { const k = 's' + x.id; return <div key={k} className={'qr scr' + (open === k ? ' on' : '')}>
        <button className="qh" aria-expanded={open === k} onClick={() => { setOpen(open === k ? null : k); if (open !== k) recEvent(callId, 'script', x.id, 'open') }}>
          <span className="badge scrb">스크립트</span><span className={'stg ' + (STG[x.stage] || '')}>{x.stageName}</span><span className="qt">{open === k && x.title ? x.title : x.body}</span></button>
        <button className="soft sm" onClick={() => copy(x.body, 'script', x.id)}>복사</button>
        {open === k && <p className="qb">{x.body}{x.kmsNo ? <> <DocLink n={x.kmsNo} title={x.kmsTitle} callId={callId} kind="script" refId={x.id} label={`근거 #${x.kmsNo}`} /></> : null}</p>}
      </div> })}
      {faq.map((r) => { const k = 'f' + r.n; return <div key={k} className={'qr faq' + (open === k ? ' on' : '')}>
        <button className="qh" aria-expanded={open === k} onClick={() => { setOpen(open === k ? null : k); if (open !== k) recEvent(callId, 'faq', r.n, 'open') }}>
          <span className="badge faqb">FAQ</span><span className="qt">Q. {r.title.replace(/^\[[^\]]+\]\s*/, '')}</span></button>
        <button className="soft sm" onClick={() => copy(r.lead || r.evidence, 'faq', r.n)}>복사</button>
        {open === k && <p className="qb"><b>A.</b> {r.lead || r.evidence} <DocLink n={r.n} title={r.title} hl={r.evidence} callId={callId} kind="faq" label={`#${r.n} 원문`} /></p>}
      </div> })}
    </div>
  )
}

/** 다음 할 일 (Next Best Action): 룰 기반 처리 액션. 처리하면 체크 → 추천 이력에 '채택' */
export function NbaList({ nba, callId, compact, hideEmpty }: { nba: Nba[]; callId: string; compact?: boolean; hideEmpty?: boolean }) {
  const [done, setDone] = useState<Set<number>>(new Set())
  useEffect(() => setDone(new Set()), [callId])
  const words = useCall((s) => s.snap?.analysis?.keywords) || []
  if (!nba.length && hideEmpty) return null
  if (!nba.length) return <p className="empty">상담유형이 정해지면 그 유형의 처리 액션(룰)을 보여 줍니다.</p>
  return (
    <ol className={'nbal' + (compact ? ' cmp' : '')}>
      {nba.map((x, i) => {
        const on = done.has(x.id)
        return <li key={x.id} className={on ? 'done' : ''}>
          <button className="chk" role="checkbox" aria-checked={on} title={on ? '처리 완료 취소' : '처리 완료로 표시'}
            onClick={() => { const t = new Set(done); if (on) t.delete(x.id); else t.add(x.id); setDone(t); recEvent(callId, 'nba', x.id, on ? 'unadopt' : 'adopt') }}>{on ? '✓' : i + 1}</button>
          <span className={'cat ' + (CAT[x.category] || '')}>{x.category}</span>
          <span className="act" title={x.why}><Mark s={x.action} words={words} /></span>
          {x.kmsNo && <DocLink n={x.kmsNo} title={x.kmsTitle} callId={callId} kind="nba" refId={x.id} label={`#${x.kmsNo}`} />}
        </li>
      })}
    </ol>
  )
}
