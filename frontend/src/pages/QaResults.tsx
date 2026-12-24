import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Me } from '../lib/types'
import { StatusBadge } from '../components/Badges'
import { Splitter } from '../components/Split'
import { CoachView } from '../components/Coach'
import { avgOf, coachData, daysOf, md, nowStr, short, type QRow } from '../lib/qa'
import { rubOfTeam, useAccounts, useRows, useRubrics } from '../lib/useQa'
import { HIc } from '../components/Ic'

const isLost = (x: any) => (x.sc ?? 0) < x.w || !!x.flag
const f1 = (n: number) => (Math.round(n * 10) / 10).toString()

const STN: Record<string, string> = { auto: '자동 확정', review: '2차 검수 대상', confirmed: '검수 완료', appeal: '이의제기' }

/** 데모 "품질 관리 · AI QA 결과": 현황 | 평가 대상 통화 | 통화 상세 + 코칭 미리보기 (3단, 경계 드래그). */
export default function QaResults({ me }: { me: Me }) {
  const { id } = useParams(); const [sp, setSp] = useSearchParams(); const nav = useNavigate()
  const qa = me.features.includes('allqa'), lead = me.role === 'lead'
  const [st, setSt] = useState(''), [dt, setDt] = useState('')
  const ag = sp.get('agentId') || (!qa && !lead ? me.id : '')
  const { data: all = [] } = useRows()
  const { data: sets } = useRubrics()
  const { data: accounts = [] } = useAccounts()
  const ref = useRef<HTMLElement>(null), detRef = useRef<HTMLElement>(null)
  const days = daysOf(all), today = days[days.length - 1]
  const base = useMemo(() => all.filter((r) => (!ag || r.agentId === ag) && (dt !== 'today' || r.date === today)), [all, ag, dt, today])
  const rs = base.filter((r) => !st || r.status === st)
  const th = rubOfTeam(sets, me.team)?.th || { pass: 91 } as any
  const agents = accounts.filter((a) => a.role === 'agent' && (qa || (lead ? a.team === me.team : a.id === me.id)))
  const sel = id || rs[0]?.id
  useEffect(() => { if (!id && rs[0]) nav(`/qa/${rs[0].id}${sp.toString() ? '?' + sp : ''}`, { replace: true }) }, [id, rs[0]?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const items = rubOfTeam(sets, agents.find((a) => a.id === ag)?.team || me.team)?.items.filter((i) => i.on && i.w > 0) || []
  const setAg = (v: string) => { const n = new URLSearchParams(sp); if (v) n.set('agentId', v); else n.delete('agentId'); setSp(n); nav(`/qa${n.toString() ? '?' + n : ''}`) }
  const selRow = all.find((r) => r.id === sel)
  const coAg = selRow ? selRow.agentId : me.role === 'agent' ? me.id : null
  return (
    <main id="qa" ref={ref}>
      <section className="col">
        <div className="card">
          <h2><HIc n="trend" />AI QA 현황 <span className="r">{days.length ? `${md(days[0])} ~ ${md(today)}` : ''}</span></h2>
          <div className="qst">
            <div><b>{base.length}</b><span>평가 통화</span></div>
            <div><b>{avgOf(base) ?? 0}</b><span>평균 점수</span></div>
            <div><b className={base.some((r) => r.status === 'review') ? 'w' : ''}>{base.filter((r) => r.status === 'review').length}</b><span>2차 검수 대기</span></div>
            <div><b className={base.some((r) => r.status === 'appeal') ? 'b' : ''}>{base.filter((r) => r.status === 'appeal').length}</b><span>이의제기</span></div>
            <div><b>{base.length ? Math.round(100 * base.filter((r) => r.pass).length / base.length) : 0}%</b><span>합격률 ({th.pass}점)</span></div>
            <div><b>{base.length ? Math.round(100 * base.filter((r) => r.status === 'auto').length / base.length) : 0}%</b><span>자동 확정 비율</span></div>
          </div>
          <div className="tb" style={{ marginTop: 10 }}>
            <select aria-label="상담사" value={ag} disabled={!qa && !lead} onChange={(e) => setAg(e.target.value)}>
              {(qa || lead) && <option value="">{lead ? '팀 전체' : '전체 상담사'}</option>}
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.team}</option>)}
            </select>
            <select aria-label="판정" value={st} onChange={(e) => setSt(e.target.value)}><option value="">전체 판정</option>{Object.entries(STN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            <select aria-label="기간" value={dt} onChange={(e) => setDt(e.target.value)}><option value="">최근 6영업일</option><option value="today">오늘</option></select>
          </div>
          <p className="note">통화가 끝나면 AI가 평가기준(루브릭)으로 1차 채점합니다. 점수가 기준보다 낮거나 금지어·개인정보 같은 중대 항목이 걸리거나 판단 근거가 약하면 2차 검수 대상으로 보냅니다.</p>
        </div>
        {(qa || lead) && <div className="card">
          <h2><HIc n="users" />상담사별 결과</h2>
          <div className="tw" style={{ maxHeight: 'none' }}><table className="lt ag"><thead><tr><th>상담사</th><th>건수</th><th>평균</th><th>검수</th><th>취약 항목</th></tr></thead>
            <tbody>{agents.map((a) => { const x = all.filter((r) => r.agentId === a.id), c = coachData(a.id, all, rubOfTeam(sets, a.team))
              return <tr key={a.id} data-click className={ag === a.id ? 'sel' : ''} onClick={() => setAg(ag === a.id ? '' : a.id)}><td>{a.name}<div className="mute" style={{ fontSize: 12, fontWeight: 400 }}>{a.team}</div></td><td className="wt">{x.length}</td><td className="wt">{c?.avgA ?? '-'}</td>
                <td className={'wt ' + (x.some((r) => r.status === 'review') ? 'w' : '')}>{x.filter((r) => r.status === 'review').length}</td><td style={{ fontSize: 12.5 }}>{c?.weak[0] ? short(c.weak[0].I.n) : <span className="g">없음</span>}</td></tr> })}</tbody></table></div>
        </div>}
        <div className="card">
          <h2><HIc n="checks" />항목별 이행률</h2>
          {items.map((I) => { let s = 0, w = 0; for (const r of rs) { const x = r.items.find((y) => y.id === I.id); if (x) { s += x.sc || 0; w += x.w } } const p = w ? Math.round(100 * s / w) : 0
            return <div key={I.id} className={'qit ' + (p < 80 ? 'lo' : '')}><span>{I.n}</span><span className="s">{p}%</span><span className="bar"><i style={{ width: p + '%' }} /></span></div> })}
        </div>
      </section>
      <Splitter target={ref} cssVar="--qL" side="l" def={330} min={240} max={560} storageKey="wisen-cols-qaL" label="AI QA 현황 너비 조절" />
      <section className="col">
        <div className="card">
          <h2><HIc n="phone" />평가 대상 통화 <span className="r">{rs.length}건</span></h2>
          <div className="tw" style={{ maxHeight: 780 }}><table className="lt"><thead><tr><th>일시</th><th>상담사</th><th>상담유형</th><th>점수</th><th>판정</th></tr></thead>
            <tbody>{rs.slice(0, 300).map((r) => <tr key={r.id} data-click className={r.id === sel ? 'sel' : ''} onClick={() => nav(`/qa/${r.id}${sp.toString() ? '?' + sp : ''}`)}>
              <td className="n">{md(r.date)} {r.time}{r.live && <> <span className="badge g">실시간</span></>}</td><td>{r.agentName}</td>
              <td>{r.type || r.title}<div className="mute" style={{ fontSize: 12 }}>{r.title}</div></td>
              <td><span className="wt">{r.total}</span> <span className={'gr ' + r.grade}>{r.grade}</span></td><td><StatusBadge s={r.status} /></td></tr>)}
              {!rs.length && <tr><td colSpan={5} className="mute">조건에 맞는 통화가 없습니다.</td></tr>}</tbody></table></div>
        </div>
      </section>
      <Splitter target={ref} cssVar="--qR" side="r" def={null} min={360} max={1100} storageKey="wisen-cols-qaR" measure={detRef} label="통화 상세 너비 조절" />
      <section className="col" id="qaD" ref={detRef}>
        <div className="card">{sel ? <Detail id={sel} me={me} sets={sets} /> : <p className="empty">왼쪽 목록에서 통화를 고르면 항목별 점수와 근거 발화, 검수·이의제기 내역을 보여줍니다.</p>}</div>
        {coAg && <CoachCard agId={coAg} me={me} all={all} sets={sets} accounts={accounts} />}
      </section>
    </main>
  )
}

function CoachCard({ agId, me, all, sets, accounts }: { agId: string; me: Me; all: QRow[]; sets: any; accounts: any[] }) {
  const a = accounts.find((x) => x.id === agId)
  return <div className="card"><h2><HIc n="star" />코칭 미리보기 <span className="r">{a?.name}{me.features.includes('allqa') ? ' 상담사에게 보이는 내용' : ''}</span></h2>
    <CoachView agId={agId} agName={a?.name || agId} rows={all} rub={rubOfTeam(sets, a?.team)} stamp={nowStr().slice(0, 10)} /></div>
}

function Detail({ id, me, sets }: { id: string; me: Me; sets: any }) {
  const qc = useQueryClient()
  const { data: d } = useQuery({ queryKey: ['qa-detail', id], queryFn: () => api(`/qa/results/${id}`) })
  const [hit, setHit] = useState<string | null>(null), [adj, setAdj] = useState<Record<string, string>>({}), [cm, setCm] = useState(''), [ap, setAp] = useState(''), [msg, setMsg] = useState(''), [alt, setAlt] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { setHit(null); setAdj({}); setMsg(''); setAlt(''); setAp('') }, [id])
  useEffect(() => { if (d) setCm(d.rv?.cm || '') }, [d?.id, d?.rv?.cm]) // eslint-disable-line react-hooks/exhaustive-deps
  const { data: altR } = useQuery({ enabled: !!alt, queryKey: ['alt', id, alt], queryFn: () => api(`/qa/results/${id}/alt-score`, { method: 'POST', json: { rubricId: alt } }) })
  if (!d) return <p className="empty">불러오는 중…</p>
  const rv = d.rv || {}, canReview = me.features.includes('review'), mine = d.agentId === me.id, qa = me.features.includes('allqa')
  const hits = new Set<number>(hit ? (d.items.find((x: any) => x.id === hit)?.ev || []) : [])
  const refresh = () => { qc.invalidateQueries({ queryKey: ['qa'] }); qc.invalidateQueries({ queryKey: ['qa-detail', id] }) }
  const call = async (path: string, json: any, done: string) => { setBusy(true); try { await api(`/qa/results/${id}/${path}`, { method: 'POST', json }); setMsg(done); setAdj({}); refresh() } catch (e: any) { setMsg(e.message) } finally { setBusy(false) } }
  const pendingAp = rv.ap && !rv.apDone
  const aiItems: any[] = d.ai?.items || []
  const review = () => { const o: Record<string, number> = {}; for (const x of aiItems) { const v = parseFloat(adj[x.id] ?? String(rv.adj?.[x.id] ?? x.sc)); if (!isNaN(v)) o[x.id] = v } call('review', { adjust: o, memo: cm }, pendingAp ? '이의 처리를 완료했습니다' : '검수를 확정했습니다') }
  const others = (sets?.list || []).filter((y: any) => y.id !== d.rubricId)
  return <>
    <h2><HIc n="clip" />{d.title} <span className="r">{md(d.date)} {d.time} · {d.agentName} · {d.id}</span></h2>
    <div className="mute" style={{ fontSize: 12.5 }}>{d.path}{d.code ? ' · ' + d.code : ''}{d.doc ? ` · 근거 KMS #${d.doc}` : ''}{d.rubricName ? ` · 기준 ${d.rubricName} v${d.rubricVersion}` : ''}</div>
    <div className="qsc" style={{ marginTop: 6 }}><span className="big">{d.total}</span><span className={'gr ' + d.grade}>{d.grade}</span><StatusBadge s={d.status} />
      <span className="mute" style={{ fontSize: 12.5 }}>AI 1차 판정 {STN[d.aiStatus] || d.aiStatus} · 신뢰도 {d.conf}% · {d.eng === 'llm' ? 'LLM 채점' : '규칙 엔진'}</span>
      {d.llm && qa && <button style={{ marginLeft: 'auto', minHeight: 32, padding: '3px 10px' }} disabled={busy} onClick={() => call('llm', {}, 'LLM으로 채점했습니다')}>{busy ? 'LLM 채점 중…' : d.eng === 'llm' ? 'LLM으로 다시 채점' : 'LLM으로 채점'}</button>}</div>
    {d.qa.reasons?.length ? <div className="sumw">2차 검수 사유 · {d.qa.reasons.join(' · ')}</div> : <div className="sumw">AI 1차 판정: 기준을 모두 충족해 자동 확정</div>}
    {d.qa.notes?.length > 0 && <p className="note" style={{ marginTop: -4 }}>AI 참고: {d.qa.notes.join(' · ')}</p>}
    {qa && d.ops?.length > 0 && <p className="note" style={{ marginTop: 0 }}>시연용 응대 변형: {d.ops.join(', ')}</p>}
    {(() => {
      // 감점 요약: 감점 큰 순, 한 줄 사유, 누르면 아래 항목이 펼쳐지고 전사의 근거 발화가 강조된다 (상담 지원 AI QA 탭과 같은 구성)
      const lost = d.items.filter(isLost).sort((a: any, b: any) => (b.w - b.sc) - (a.w - a.sc))
      const pt = lost.reduce((t: number, x: any) => t + x.w - x.sc, 0)
      const verdict = (d.qa.notes || []).find((n: string) => n.includes('총평:'))?.replace(/^.*총평:\s*/, '')
      return <div className={'aqaL' + (lost.length ? '' : ' none')}>
        <h4>{lost.length ? <>감점 요약 <b>−{f1(pt)}점</b> · {lost.length}개 항목</> : '감점 없음 · 모든 항목 만점입니다'}</h4>
        {verdict && <p className="vd"><span>AI 총평</span>{verdict}</p>}
        {lost.length > 0 && <ul>{lost.map((x: any) => <li key={x.id}><button onClick={() => setHit(x.id)} title="항목 펼치기 · 근거 발화 강조">
          <span className="pt">−{f1(x.w - x.sc)}</span><span className="nm">{x.n}{x.crit && <span className="badge b">중대</span>}</span><span className="rs">{x.why || '사유 없음'}</span></button></li>)}</ul>}
      </div>
    })()}
    <div>{d.items.map((x: any) => { const op = hit === x.id, ls = isLost(x), tip = rubOfTeam(sets, d.team)?.items.find((i) => i.id === x.id)?.tip
      return <Fragment key={x.id}><div className={'qit ' + (x.sc >= x.w ? '' : x.sc ? 'lo' : 'zero') + (op ? ' on' : '')} style={{ cursor: 'pointer' }} title="눌러서 감점 사유·근거 발화·모범 화법 보기" onClick={() => setHit(op ? null : x.id)}>
      <span>{x.n}{x.crit && <> <span className="badge b" style={{ fontSize: 11 }}>중대</span></>}{x.adj && <> <span className="badge" style={{ fontSize: 11 }}>검수 조정</span></>}{op ? ' ▾' : ''}</span>
      <span className="s">{x.sc}/{x.w}</span><span className="why">{x.why}{x.ev?.length ? ` · 발화 ${x.ev.map((i: number) => '#' + (i + 1)).join(' ')}` : ''}</span><span className="bar"><i style={{ width: `${x.w ? 100 * x.sc / x.w : 0}%` }} /></span></div>
      {op && <div className="aqaI open"><div className="det">
        {ls && <p className="ln why2"><b>감점 사유</b>{x.why || '사유 없음'} <span className="mute">(−{f1(x.w - x.sc)}점)</span></p>}
        <p className="ln lb"><b>근거 발화</b></p>
        {x.ev?.length ? <ul className="evs">{[...new Set<number>(x.ev)].map((i) => { const l = d.lines[i]; return <li key={i}><span className="no">#{i + 1}</span><span className="who">{l?.r === 'c' ? '고객' : '상담사'}</span>{l?.t ?? ''}</li> })}</ul>
          : <p className="mute ln0">해당 발화 없음{ls ? ' · 통화에서 이 항목을 이행한 발화를 찾지 못했습니다' : ''}</p>}
        <p className="ln tip"><b>모범 화법</b>{tip || '평가기준 모범 문구가 등록되지 않았습니다'}</p>
      </div></div>}</Fragment> })}</div>
    {others.length > 0 && (qa || canReview) && <>
      <div className="tb" style={{ marginTop: 8 }}><label htmlFor="qaAlt" style={{ fontWeight: 700, fontSize: 13.5 }}>다른 루브릭으로 채점해 보기</label>
        <select id="qaAlt" value={alt} onChange={(e) => setAlt(e.target.value)}><option value="">루브릭 선택</option>{others.map((y: any) => <option key={y.id} value={y.id}>{y.name} v{y.version}</option>)}</select></div>
      {alt && altR && <><div className="sumw" style={{ marginTop: 6 }}><b>{altR.name} v{altR.version}</b> 기준이면 <b>{altR.result.total}점 · {altR.result.grade}</b> (지금 {d.total}점 · {d.grade}) · {altR.result.status === 'review' ? '2차 검수 대상' : '자동 확정'} · 규칙 엔진 시험 채점이며 저장하지 않습니다</div>
        {altR.result.items.map((x: any) => { const c = d.items.find((y: any) => y.id === x.id); return <div key={x.id} className={'qit ' + (x.sc >= x.w ? '' : x.sc ? 'lo' : 'zero')}><span>{x.n}{!c && <> <span className="badge" style={{ fontSize: 11 }}>이 루브릭에만 있음</span></>}</span><span className="s">{x.sc}/{x.w}</span><span className="why">{x.why}{c ? ` · 지금 ${c.sc}/${c.w}` : ''}</span></div> })}</>}
    </>}
    <h2 style={{ marginTop: 12 }}><HIc n="msg" />통화 전사 <span className="r">항목을 누르면 근거 발화가 강조됩니다</span></h2>
    <div className="tx2">{d.lines.map((l: any, i: number) => <div key={i} className={hits.has(i) ? 'hit' : ''}><span className="r">{l.r === 'c' ? '고객' : '상담사'}</span><span>{l.t}</span></div>)}</div>
    {rv.ap && <div className={'sumw ' + (rv.apDone ? '' : 'bad')} style={{ marginTop: 10 }}><b>이의제기</b> · {rv.ap.at} {rv.ap.byName}: {rv.ap.msg}{rv.apDone && <><br /><b>처리</b> · {rv.apDone.at} {rv.apDone.byName}: {rv.apDone.cm}</>}</div>}
    {rv.ok && <p className="note">검수 완료 · {rv.ok.at} {rv.ok.byName}{rv.cm ? ` · “${rv.cm}”` : ''}</p>}
    {canReview ? <>
      <h2 style={{ marginTop: 12 }}><HIc n="clip" />2차 검수</h2>
      <div className="rvF">{aiItems.map((x: any) => <Fragment key={x.id}><label htmlFor={'adj_' + x.id}>{x.n} <span className="mute">AI {x.sc}/{x.w}</span></label>
        <input type="text" inputMode="decimal" id={'adj_' + x.id} value={adj[x.id] ?? String(rv.adj?.[x.id] ?? x.sc)} onChange={(e) => setAdj({ ...adj, [x.id]: e.target.value })} /></Fragment>)}</div>
      <label className="fld" htmlFor="rvC" style={{ marginTop: 8 }}>검수 의견</label>
      <textarea id="rvC" style={{ width: '100%', minHeight: 60 }} value={cm} onChange={(e) => setCm(e.target.value)} />
      <div className="row"><button className="pri" disabled={busy} onClick={review}>{pendingAp ? '이의 처리 완료' : '검수 확정'}</button>{(rv.ok || rv.adj) && <button disabled={busy} onClick={() => call('review:undo', {}, 'AI 판정으로 되돌렸습니다')}>AI 판정으로 되돌리기</button>}</div>
    </> : mine && !pendingAp ? <>
      <h2 style={{ marginTop: 12 }}><HIc n="alert" />이의제기</h2>
      <textarea style={{ width: '100%', minHeight: 60 }} placeholder="예: 본인 확인은 IVR에서 이미 완료된 통화입니다." value={ap} onChange={(e) => setAp(e.target.value)} />
      <div className="row"><button className="pri" disabled={busy} onClick={() => { if (!ap.trim()) { setMsg('이의 내용을 적어 주세요'); return } call('appeal', { reason: ap }, '이의제기를 보냈습니다') }}>이의제기 보내기</button></div>
      <p className="note">QA 담당자가 검수한 뒤 점수를 조정하거나 유지합니다.</p>
    </> : null}
    {msg && <p className="note">{msg}</p>}
    {me.features.includes('coach') && !mine && <p className="note"><Link to={`/admin/coaching?agentId=${d.agentId}&callId=${id}`}>이 통화로 코칭 과제 등록 ›</Link></p>}
  </>
}
