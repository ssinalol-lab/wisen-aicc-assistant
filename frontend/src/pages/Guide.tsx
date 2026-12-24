import { useState } from 'react'
import { GUIDE } from '../lib/guide'
import { HIc, Ic } from '../components/Ic'

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })

/** 데모 "시스템 관리 · 운영 가이드": 목차 · 오늘 점검 체크 · .md 내려받기 · 인쇄. */
export default function Guide() {
  const key = 'wisen-chk-' + today()
  const [st, setSt] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem(key) || '{}') } catch { return {} } })
  const chkIds = GUIDE.flatMap((s) => s.b.filter((x) => x[0] === 'chk').flatMap((x) => (x[2] as string[]).map((_, i) => x[1] + i)))
  const toggle = (id: string, v: boolean) => { const o = { ...st, [id]: v }; setSt(o); try { localStorage.setItem(key, JSON.stringify(o)) } catch { /* 무시 */ } }
  const md = () => {
    const L = ['# WiseN AICC 시스템 관리자 운영 가이드', '', `현대이지웰 상담 인프라 재구축 · 대상: 전체 관리자 · 기준일 ${today()}`, '']
    for (const s of GUIDE) {
      L.push('## ' + s.t, '')
      for (const [k, a, b] of s.b) {
        if (k === 'p') L.push(a, ''); else if (k === 'h3') L.push('### ' + a, ''); else if (k === 'note') L.push('> ' + a, '')
        else if (k === 'ul') L.push(...a.map((i: string) => '- ' + i), ''); else if (k === 'ol') L.push(...a.map((i: string, n: number) => `${n + 1}. ${i}`), '')
        else if (k === 'chk') L.push(...b.map((i: string) => '- [ ] ' + i), '')
        else if (k === 'tbl') L.push('| ' + a.join(' | ') + ' |', '|' + a.map(() => '---').join('|') + '|', ...b.map((r: string[]) => '| ' + r.join(' | ') + ' |'), '')
      }
    }
    const blob = new Blob([L.join('\n')], { type: 'text/markdown' }), u = URL.createObjectURL(blob), el = document.createElement('a')
    el.href = u; el.download = 'WiseN_AICC_관리자_운영가이드.md'; el.click(); URL.revokeObjectURL(u)
  }
  const block = (x: any[], i: number) => {
    const [k, a, b] = x
    if (k === 'p') return <p key={i}>{a}</p>
    if (k === 'h3') return <h3 key={i}>{a}</h3>
    if (k === 'note') return <div key={i} className="gnote">{a}</div>
    if (k === 'ul') return <ul key={i}>{a.map((t: string) => <li key={t}>{t}</li>)}</ul>
    if (k === 'ol') return <ol key={i}>{a.map((t: string) => <li key={t}>{t}</li>)}</ol>
    if (k === 'tbl') return <div key={i} className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr>{a.map((h: string) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{b.map((r: string[], j: number) => <tr key={j}>{r.map((c, n) => <td key={n} style={n === 0 ? { fontWeight: 700, whiteSpace: 'nowrap' } : undefined}>{c}</td>)}</tr>)}</tbody></table></div>
    if (k === 'chk') return <ul key={i} className="gchk">{b.map((t: string, j: number) => { const id = a + j; return <li key={id}><label><input type="checkbox" checked={!!st[id]} onChange={(e) => toggle(id, e.target.checked)} /> <span>{t}</span></label></li> })}</ul>
    return null
  }
  return (
    <main id="guide">
      <aside className="card" id="gNav"><h2><HIc n="layers" />목차 <span className="r">{chkIds.length ? `오늘 점검 ${chkIds.filter((x) => st[x]).length}/${chkIds.length}` : ''}</span></h2>
        <nav id="gToc">{GUIDE.map((s) => <a key={s.id} href={'#' + s.id} onClick={(e) => { e.preventDefault(); document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>{s.t}</a>)}</nav>
        <div className="row"><button className="pri" onClick={md}><Ic n="download" />내려받기 (.md)</button><button onClick={() => window.print()}>인쇄·PDF</button></div>
        <p className="note">내려받은 파일은 문서 편집기에서 열어 발주사 양식으로 옮길 수 있습니다.</p></aside>
      <article className="card" id="gBody">
        <h1 className="gh">WiseN AICC 시스템 관리자 운영 가이드</h1><p className="mute" style={{ margin: '0 0 6px' }}>현대이지웰 상담 인프라 재구축 · 대상: 전체 관리자 (QA 담당자 참고) · 기준일 {today()}</p>
        {GUIDE.map((s) => <section key={s.id} id={s.id} className="gsec"><h2>{s.t}</h2>{s.b.map(block)}</section>)}
      </article>
    </main>
  )
}
