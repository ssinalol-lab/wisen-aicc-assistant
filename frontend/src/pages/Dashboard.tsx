import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import type { Me } from '../lib/types'
import { StatusBadge } from '../components/Badges'
import { HBars, Kpi, LineChart } from '../components/Charts'
import { CoachView } from '../components/Coach'
import { areaRates, avgOf, coachData, daysOf, md, nowStr, passRate, short, type QRow, type StatRow } from '../lib/qa'
import { rubOfTeam, useAccounts, useAcks, useRows, useRubrics, useStats } from '../lib/useQa'

/** 데모 대시보드: 역할마다 다른 화면 (상담사 · 팀장 · QA 담당자 · 전체 관리자). */
export default function Dashboard({ me }: { me: Me }) {
  const { data: rows } = useRows(), { data: stats } = useStats(), { data: sets } = useRubrics(), { data: acks = {} } = useAcks(), { data: accounts = [] } = useAccounts()
  const { data: sys } = useQuery({ queryKey: ['sys-status'], queryFn: () => api('/system/status') })
  if (!rows || !stats || !sets) return <div className="page"><div className="card"><p className="mute">QA 결과를 불러오는 중…</p></div></div>
  const p = { me, rows, stats, sets, acks, accounts, sys }
  if (me.role === 'admin') return <AdminDash {...p} />
  if (me.role === 'lead') return <LeadDash {...p} />
  return <MainDash {...p} />
}

type P = { me: Me; rows: QRow[]; stats: StatRow[]; sets: any; acks: Record<string, string>; accounts: any[]; sys: any }
const byDay = (days: string[], a: { date: string; total: number }[]) => days.map((d) => avgOf(a.filter((r) => r.date === d)))
const ackOf = (acks: Record<string, string>, agId: string, rows: QRow[]) => { const d = daysOf(rows.filter((r) => r.agentId === agId)); return acks[`${agId}_${d[d.length - 1]}`] }
const ackStat = (acks: Record<string, string>, agId: string, stats: StatRow[]) => { const d = [...new Set(stats.filter((r) => r.agentId === agId).map((r) => r.date))].sort(); return acks[`${agId}_${d[d.length - 1]}`] }

function NeedList({ list, nav }: { list: QRow[]; nav: (s: string) => void }) {
  return <>{list.map((r) => <button key={r.id} className="nd" onClick={() => nav(`/qa/${r.id}`)}><span>{md(r.date)} {r.time} · {r.agentName}</span><b>{r.title}</b><span className="wt">{r.total}</span><StatusBadge s={r.status} /></button>)}</>
}

/** 상담사 · QA 담당자 */
function MainDash({ me, rows, stats, sets, acks, accounts, sys }: P) {
  const nav = useNavigate(), qa = me.features.includes('allqa')
  const [coach, setCoach] = useState(false)
  const days = daysOf(stats), today = days[days.length - 1], th = rubOfTeam(sets, me.team)!.th
  const mine = qa ? rows : rows.filter((r) => r.agentId === me.id)
  const team = qa ? stats : stats.filter((r) => r.team === me.team)
  const Tt = mine.filter((r) => r.date === today), tm = stats.filter((r) => r.date === today)
  const agents = accounts.filter((a) => a.role === 'agent')
  const ackN = agents.filter((a) => ackStat(acks, a.id, stats)).length
  const rv = mine.filter((r) => r.status === 'review').length, ap = mine.filter((r) => r.status === 'appeal').length
  const myAck = ackOf(acks, me.id, rows)
  const ser = qa ? [{ n: '전체 평균', v: byDay(days, stats), c: 'a' }] : [{ n: '나', v: byDay(days, mine), c: 'a' }, { n: '팀', v: byDay(days, team), c: 'b' }]
  const ar = areaRates(mine), arT = qa ? null : areaRates(team)
  const tc: Record<string, number> = {}; for (const r of mine) if (r.type) tc[r.type] = (tc[r.type] || 0) + 1
  const top = Object.entries(tc).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, v]) => ({ k, v }))
  const need = mine.filter((r) => r.status === 'review' || r.status === 'appeal').sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 7)
  const k = sys?.kms || {}
  return (
    <main id="dash" className="page">
      <div className="dh"><div><h2 className="dt">{qa ? '품질 운영 대시보드' : `${me.name}님의 대시보드`}</h2>
        <p className="mute" style={{ margin: '2px 0 0', fontSize: 13 }}>{md(days[0])} ~ {md(today)} · 최근 6영업일 · AI QA 기준 {rubOfTeam(sets, me.team)?.std || 'KSQI'}(합격 {th.pass}점)</p></div>
        <div className="row" style={{ margin: 0 }}>{me.features.includes('console') && <button className="pri" onClick={() => nav('/console')}>상담 화면 열기</button>}
          {qa ? <button onClick={() => nav('/qa')}>AI QA 결과</button> : <button onClick={() => setCoach(true)}>오늘의 코칭</button>}</div></div>
      <div className="kps">{qa ? <>
        <Kpi v={tm.length} l="오늘 평가 통화" sub={`실시간 ${rows.filter((r) => r.live).length}건 포함`} />
        <Kpi v={avgOf(mine) ?? '-'} l="평균 점수" sub={`오늘 ${avgOf(tm) ?? '-'}`} />
        <Kpi v={passRate(mine) + '%'} l="KSQI 합격률" sub={`${th.pass}점 이상`} />
        <Kpi v={rv} l="2차 검수 대기" c={rv ? 'w' : ''} /><Kpi v={ap} l="이의제기" c={ap ? 'b' : ''} />
        <Kpi v={`${ackN}/${agents.length}`} l="오늘 코칭 확인" sub={`상담사 ${agents.length}명`} /></> : <>
        <Kpi v={Tt.length} l="오늘 평가 통화" /><Kpi v={avgOf(mine) ?? '-'} l="내 평균 점수" sub={`팀 평균 ${avgOf(team) ?? '-'}`} />
        <Kpi v={passRate(mine) + '%'} l="KSQI 합격률" sub={`${th.pass}점 이상`} />
        <Kpi v={rv} l="2차 검수 대상" c={rv ? 'w' : ''} /><Kpi v={ap} l="이의제기 진행" c={ap ? 'b' : ''} />
        <Kpi v={myAck ? '확인' : '미확인'} l="오늘의 코칭" c={myAck ? 'g' : 'w'} /></>}</div>
      <div className="dg">
        <div className="card c7">{qa ? <TeamTrend days={days} stats={stats} teams={[...new Set(accounts.filter((a) => a.role === 'agent').map((a) => a.team as string))]} pass={th.pass} /> : <><h2>일자별 평균 점수 <span className="lg2"><i className="a" />나 <i className="b" />팀</span></h2><LineChart days={days} series={ser} refLine={th.pass} /></>}</div>
        <div className="card c5">{qa ? <TeamAreas stats={stats} teams={[...new Set(accounts.filter((a) => a.role === 'agent').map((a) => a.team as string))]} sets={sets} /> : <><h2>KSQI 차원별 이행률 <span className="r">세로선: 팀 평균</span></h2>
          <HBars rows={ar.map((x) => ({ ...x, t: arT ? arT.find((y) => y.k === x.k)?.v : null }))} max={100} fmt={(v) => v + '%'} /></>}
          <p className="note">수신여건은 IPCC 통계(응답률·대기시간)로 별도 집계합니다.</p></div>
        <div className="card c4"><h2>상담유형 상위 <span className="r">{mine.length}건 기준</span></h2><HBars rows={top} fmt={(v) => v + '건'} /></div>
        {qa ? <div className="card c8"><h2>상담사별 현황</h2>
          <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>상담사</th><th>평가</th><th>평균</th><th>오늘</th><th>합격률</th><th>검수</th><th>집중 코칭 항목</th><th>코칭</th></tr></thead>
            <tbody>{agents.map((a) => { const x = rows.filter((r) => r.agentId === a.id), c = coachData(a.id, rows, rubOfTeam(sets, a.team)), t = x.filter((r) => r.date === today)
              return <tr key={a.id} data-click onClick={() => nav(`/qa?agentId=${a.id}`)}><td><b>{a.name}</b><div className="mute" style={{ fontSize: 12 }}>{a.team}</div></td><td className="wt">{x.length}</td><td className="wt">{avgOf(x) ?? '-'}</td><td className="wt">{avgOf(t) ?? '-'}</td><td className="wt">{passRate(x)}%</td>
                <td className={'wt ' + (x.some((r) => r.status === 'review') ? 'w' : '')}>{x.filter((r) => r.status === 'review').length}</td><td style={{ fontSize: 13 }}>{c?.weak[0] ? short(c.weak[0].I.n) : <span className="g">없음</span>}</td>
                <td>{ackOf(acks, a.id, rows) ? <b className="g">✓ 확인</b> : <span className="mute">미확인</span>}</td></tr> })}</tbody></table></div></div>
          : <div className="card c8"><h2>오늘의 코칭 <span className="r"><button className="lnk" onClick={() => nav('/coaching')}>자세히 ›</button></span></h2>
            <CoachView agId={me.id} agName={me.name} rows={rows} rub={rubOfTeam(sets, me.team)} stamp={nowStr().slice(0, 10)} /></div>}
        {qa && <div className="card c4"><h2>지식 현황 <span className="r"><button className="lnk" onClick={() => nav('/admin/kms')}>지식 관리 ›</button></span></h2>
          <div className="kps k2"><Kpi v={k.docs ?? '-'} l="상담지식" /><Kpi v={k.types ?? '-'} l="상담유형" /><Kpi v={k.dup ?? 0} l="중복 의심" c={k.dup ? 'w' : ''} />
            <Kpi v={k.conflict ?? 0} l="내용 상충" c={k.conflict ? 'b' : ''} /><Kpi v={k.noType ?? 0} l="유형 미연결" c={k.noType ? 'w' : ''} /><Kpi v={sys?.index?.chunks ?? '-'} l="검색 조각" /></div></div>}
        <div className={'card ' + (qa ? 'c4' : 'c12')}><h2>{qa ? '확인이 필요한 통화' : '내 검수·이의제기 통화'} <span className="r">{need.length ? '' : '없음'}</span></h2>
          {need.length ? <NeedList list={need} nav={nav} /> : <p className="empty">2차 검수나 이의제기가 걸린 통화가 없습니다.</p>}</div>
        {!qa && <div className="card c12"><h2>최근 평가된 내 통화 <span className="r"><button className="lnk" onClick={() => nav('/qa')}>전체 보기 ›</button></span></h2>
          <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>일시</th><th>상담유형</th><th>점수</th><th>판정</th><th>감점 항목</th></tr></thead>
            <tbody>{[...mine].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 6).map((r) => <tr key={r.id} data-click onClick={() => nav(`/qa/${r.id}`)}><td className="n">{md(r.date)} {r.time}</td><td>{r.type || r.title}</td>
              <td><span className="wt">{r.total}</span> <span className={'gr ' + r.grade}>{r.grade}</span></td><td><StatusBadge s={r.status} /></td><td style={{ fontSize: 13 }}>{r.items.filter((x) => x.sc < x.w).map((x) => short(x.n)).join(', ') || '-'}</td></tr>)}</tbody></table></div></div>}
      </div>
      {coach && <CoachDialog me={me} rows={rows} sets={sets} onClose={() => setCoach(false)} />}
    </main>
  )
}

/** 헤더의 [오늘의 코칭] (상담사). 오늘 확인 전이면 점이 붙고, 로그인 후 처음 한 번 자동으로 뜬다. */
export function CoachButton({ me }: { me: Me }) {
  const { data: rows = [] } = useRows(), { data: sets } = useRubrics(), { data: acks = {} } = useAcks()
  const d = daysOf(rows.filter((r) => r.agentId === me.id)), day = d[d.length - 1]
  const need = !!day && !acks[`${me.id}_${day}`]
  const key = `wisen-coach-seen-${me.id}-${day}`
  const [open, setOpen] = useState(false)
  useEffect(() => { if (need && !sessionStorage.getItem(key)) { sessionStorage.setItem(key, '1'); setOpen(true) } }, [need, key])
  return <>
    <button className={'coB' + (need ? ' dot' : '')} onClick={() => setOpen(true)}>오늘의 코칭</button>
    {open && <CoachDialog me={me} rows={rows} sets={sets} onClose={() => setOpen(false)} />}
  </>
}

export function CoachDialog({ me, rows, sets, onClose }: { me: Me; rows: QRow[]; sets: any; onClose: () => void }) {
  const [stamp, setStamp] = useState(nowStr())
  const { data: acks = {}, refetch } = useAcks()
  const d = daysOf(rows.filter((r) => r.agentId === me.id)), day = d[d.length - 1], ak = acks[`${me.id}_${day}`]
  const ack = async () => { await api('/coachings/acks', { method: 'POST', json: { day } }); refetch() }
  return (
    <dialog open style={{ position: 'fixed', inset: 0, margin: 'auto', zIndex: 40, maxHeight: '86vh', overflow: 'auto' }}>
      <h2>오늘의 코칭 · {me.name} ({me.team})</h2>
      <CoachView agId={me.id} agName={me.name} rows={rows} rub={rubOfTeam(sets, me.team)} stamp={stamp} />
      <div className="row">{day && (ak ? <span className="g" style={{ fontWeight: 700 }}>✓ {ak.slice(11)} 확인함</span> : <button className="pri" onClick={ack}>확인했습니다</button>)}
        <button onClick={() => setStamp(nowStr() + ':' + Math.random().toString(36).slice(2, 5))}>다시 생성</button><button onClick={onClose}>닫기</button></div>
    </dialog>
  )
}

/** 팀장 */
function LeadDash({ me, rows, stats, sets, acks, accounts }: P) {
  const nav = useNavigate()
  const days = daysOf(stats), today = days[days.length - 1], th = rubOfTeam(sets, me.team)!.th
  const tAg = accounts.filter((a) => a.role === 'agent' && a.team === me.team)
  const tr = rows.filter((r) => tAg.some((a) => a.id === r.agentId)), tt = tr.filter((r) => r.date === today)
  const ackN = tAg.filter((a) => ackOf(acks, a.id, rows)).length
  const rv = tr.filter((r) => r.status === 'review').length, ap = tr.filter((r) => r.status === 'appeal').length
  const ar = areaRates(tr), arC = areaRates(stats)
  const its = (rubOfTeam(sets, me.team)?.items || []).filter((i) => i.on && i.w > 0).map((I) => { let s = 0, w = 0, m = 0; for (const r of tr) { const x = r.items.find((y) => y.id === I.id); if (x) { s += x.sc || 0; w += x.w; if (x.sc < x.w) m++ } } return { I, p: w ? Math.round(100 * s / w) : 100, m } }).sort((a, b) => a.p - b.p).slice(0, 3)
  const tc: Record<string, number> = {}; for (const r of tr) if (r.type) tc[r.type] = (tc[r.type] || 0) + 1
  const need = tr.filter((r) => r.status === 'review' || r.status === 'appeal').sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 8)
  return (
    <main id="dash" className="page">
      <div className="dh"><div><h2 className="dt">{me.team} 팀 대시보드</h2><p className="mute" style={{ margin: '2px 0 0', fontSize: 13 }}>팀장 {me.name} · 팀원 {tAg.length}명 · {md(days[0])} ~ {md(today)} · KSQI 합격 {th.pass}점</p></div>
        <div className="row" style={{ margin: 0 }}><button className="pri" onClick={() => nav('/qa')}>팀 QA 결과</button><button onClick={() => nav('/coaching')}>팀 코칭</button></div></div>
      <div className="kps"><Kpi v={tAg.length} l="팀원" /><Kpi v={tt.length} l="오늘 평가 통화" /><Kpi v={avgOf(tr) ?? '-'} l="팀 평균 점수" sub={`센터 ${avgOf(stats) ?? '-'}`} />
        <Kpi v={passRate(tr) + '%'} l="KSQI 합격률" sub={`센터 ${passRate(stats)}%`} /><Kpi v={rv + ap} l="검수·이의 대기" c={rv + ap ? 'w' : ''} sub={`검수 ${rv} · 이의 ${ap}`} />
        <Kpi v={`${ackN}/${tAg.length}`} l="오늘 코칭 확인" c={ackN < tAg.length ? 'w' : 'g'} /></div>
      <div className="dg">
        <div className="card c7"><h2>일자별 평균 점수 <span className="lg2"><i className="a" />우리 팀 <i className="b" />센터</span></h2>
          <LineChart days={days} series={[{ n: '우리 팀', v: byDay(days, tr), c: 'a' }, { n: '센터', v: byDay(days, stats), c: 'b' }]} refLine={th.pass} /></div>
        <div className="card c5"><h2>KSQI 차원별 이행률 <span className="r">세로선: 센터 평균</span></h2><HBars rows={ar.map((x) => ({ ...x, t: arC.find((y) => y.k === x.k)?.v }))} max={100} fmt={(v) => v + '%'} /></div>
        <div className="card c8"><h2>팀원별 현황</h2><div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>상담사</th><th>평가</th><th>평균</th><th>오늘</th><th>변화</th><th>합격률</th><th>검수</th><th>집중 코칭 항목</th><th>코칭</th><th></th></tr></thead>
          <tbody>{tAg.map((a) => { const x = tr.filter((r) => r.agentId === a.id), c = coachData(a.id, rows, rubOfTeam(sets, a.team)), d = c && c.avgT != null && c.avgP != null ? Math.round(10 * (c.avgT - c.avgP)) / 10 : null
            return <tr key={a.id}><td><b>{a.name}</b><div className="mute" style={{ fontSize: 12 }}>{a.id}</div></td><td className="wt">{x.length}</td><td className="wt">{avgOf(x) ?? '-'}</td><td className="wt">{c?.avgT ?? '-'}</td>
              <td className={'wt ' + (d == null ? '' : d >= 0 ? 'g' : 'b')}>{d == null ? '-' : (d >= 0 ? '▲ +' : '▼ ') + d}</td><td className="wt">{passRate(x)}%</td><td className={'wt ' + (x.some((r) => r.status === 'review') ? 'w' : '')}>{x.filter((r) => r.status === 'review').length}</td>
              <td style={{ fontSize: 13 }}>{c?.weak[0] ? short(c.weak[0].I.n) : <span className="g">없음</span>}</td><td>{ackOf(acks, a.id, rows) ? <b className="g">✓ 확인</b> : <span className="w">미확인</span>}</td>
              <td><button className="lnk" onClick={() => nav(`/coaching?agentId=${a.id}`)}>코칭 보기</button></td></tr> })}</tbody></table></div></div>
        <div className="card c4"><h2>팀 미팅 주제 <span className="r">이행률 낮은 항목</span></h2>{its.map((x, i) => <div key={x.I.id} style={{ padding: '7px 0', borderTop: i ? '1px solid var(--line)' : 0 }}><b>{i + 1}. {x.I.n}</b> <span className="mute">이행률 {x.p}% · 감점 {x.m}건</span>
          <div className="say" style={{ marginTop: 4, fontSize: 13, background: 'var(--soft)', borderRadius: 8, padding: '6px 8px' }}>{x.I.tip}</div></div>)}</div>
        <div className="card c4"><h2>팀 상담유형 상위</h2><HBars rows={Object.entries(tc).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => ({ k, v }))} fmt={(v) => v + '건'} /></div>
        <div className="card c8"><h2>팀 검수·이의제기 통화 <span className="r">2차 검수는 QA 담당자가 처리</span></h2>{need.length ? <NeedList list={need} nav={nav} /> : <p className="empty">없음</p>}</div>
      </div>
    </main>
  )
}

/** 전체 관리자 */
function AdminDash({ rows, stats, sets, acks, accounts, sys }: P) {
  const nav = useNavigate()
  const { data: logs = [] } = useQuery({ queryKey: ['audit', ''], queryFn: () => api<any[]>('/audit-logs?target=') })
  const days = daysOf(stats), today = days[days.length - 1], th = rubOfTeam(sets)!.th
  const tm = stats.filter((r) => r.date === today), agents = accounts.filter((a) => a.role === 'agent')
  const ackN = agents.filter((a) => ackStat(acks, a.id, stats)).length
  const auto = stats.length ? Math.round(100 * stats.filter((r) => r.status === 'auto' || r.status === 'confirmed').length / stats.length) : 0
  const llmN = stats.filter((r) => r.eng === 'llm').length, rv = stats.filter((r) => r.status === 'review').length, ap = stats.filter((r) => r.status === 'appeal').length
  const SR: [string, string, string][] = sys?.components || [], bad = SR.filter((r) => r[1] === 'warn').length
  const teams = [...new Set(agents.map((a) => a.team))] as string[]
  const lead = (t: string) => accounts.find((a) => a.role === 'lead' && a.team === t)
  const k = sys?.kms || {}
  const ROLEN: Record<string, string> = { agent: '상담사', lead: '팀장', qa: 'QA 담당자', admin: '전체 관리자' }
  return (
    <main id="dash" className="page">
      <div className="dh"><div><h2 className="dt">센터 통합 대시보드</h2><p className="mute" style={{ margin: '2px 0 0', fontSize: 13 }}>{md(days[0])} ~ {md(today)} · 현대이지웰 고객센터 · 상담사 {agents.length}명 · 평가기준 {sets.list.length > 1 ? `${sets.list.length}개 루브릭 (팀별 적용)` : sets.list[0]?.rubric.std} (합격 {th.pass}점)</p></div>
        <div className="row" style={{ margin: 0 }}><button className="pri" onClick={() => nav('/console')}>상담 화면</button><button onClick={() => nav('/qa')}>AI QA</button><button onClick={() => nav('/admin/guide')}>운영 가이드</button></div></div>
      <div className="kps"><Kpi v={tm.length} l="오늘 평가 통화" sub={`6영업일 ${stats.length}건`} /><Kpi v={avgOf(stats) ?? '-'} l="센터 평균 QA" sub={`오늘 ${avgOf(tm) ?? '-'}`} />
        <Kpi v={passRate(stats) + '%'} l="KSQI 합격률" sub={`${th.pass}점 이상`} /><Kpi v={auto + '%'} l="AI 자동 확정률" sub={`LLM 채점 ${llmN}건`} />
        <Kpi v={rv + ap} l="검수·이의 대기" c={rv + ap ? 'w' : ''} sub={`검수 ${rv} · 이의 ${ap}`} /><Kpi v={bad ? `주의 ${bad}` : '정상'} l="시스템 상태" c={bad ? 'w' : 'g'} sub={`구성 요소 ${SR.length}개`} /></div>
      <div className="dg">
        <div className="card c7"><TeamTrend days={days} stats={stats} teams={teams} pass={th.pass} /></div>
        <div className="card c5"><h2>시스템 상태</h2><div className="ss">{SR.map((r) => <div className="ssr" key={r[0]}><i className={'sd ' + r[1]} aria-hidden="true" /><b>{r[0]}</b><span>{({ ok: '정상', warn: '주의', plan: '연동 예정', opt: '추후 결정' } as any)[r[1]]}</span><small>{r[2]}</small></div>)}</div></div>
        <div className="card c7"><h2>팀별 현황</h2><div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>팀</th><th>팀장</th><th>인원</th><th>평가</th><th>평균</th><th>오늘</th><th>합격률</th><th>검수·이의</th><th>코칭 확인</th><th>취약 차원</th></tr></thead>
          <tbody>{teams.map((t) => { const ag = agents.filter((a) => a.team === t), x = stats.filter((r) => r.team === t), wa = areaRates(x).sort((a, b) => a.v - b.v)[0], ak = ag.filter((a) => ackStat(acks, a.id, stats)).length
            return <tr key={t}><td><b>{t}</b></td><td>{lead(t)?.name || '-'}</td><td className="wt">{ag.length}</td><td className="wt">{x.length}</td><td className="wt">{avgOf(x) ?? '-'}</td><td className="wt">{avgOf(x.filter((r) => r.date === today)) ?? '-'}</td>
              <td className="wt">{passRate(x)}%</td><td className={'wt ' + (x.some((r) => r.status === 'review' || r.status === 'appeal') ? 'w' : '')}>{x.filter((r) => r.status === 'review' || r.status === 'appeal').length}</td><td className="wt">{ak}/{ag.length}</td><td>{wa ? `${wa.k} ${wa.v}%` : '-'}</td></tr> })}</tbody></table></div>
          <TeamAreas stats={stats} teams={teams} sets={sets} /></div>
        <div className="card c5"><h2>AI 자동화 · 지식 품질</h2><div className="kps k2"><Kpi v={auto + '%'} l="자동 확정" /><Kpi v={stats.length ? Math.round(100 * llmN / stats.length) + '%' : '0%'} l="LLM 채점 비율" />
          <Kpi v={`${ackN}/${agents.length}`} l="오늘 코칭 확인" /><Kpi v={k.docs ?? '-'} l="상담지식" /><Kpi v={k.dup ?? 0} l="중복 의심" c={k.dup ? 'w' : ''} /><Kpi v={(k.conflict ?? 0) + (k.noType ?? 0)} l="상충·미연결" c={(k.conflict ?? 0) + (k.noType ?? 0) ? 'b' : ''} /></div></div>
        <div className="card c7"><h2>최근 변경 이력 <span className="r">지식·평가기준·검수</span></h2>{logs.length ? logs.slice(0, 10).map((x) => <div key={x.id} style={{ padding: '5px 0', borderBottom: '1px dashed var(--line)', fontSize: 13 }}><span className="badge" style={{ fontSize: 11 }}>{x.target}</span> <b>{new Date(x.at).toLocaleString('ko-KR')}</b> {accounts.find((a) => a.id === x.actor)?.name || x.actor} · {x.message}</div>) : <p className="empty">아직 변경 이력이 없습니다.</p>}</div>
        <div className="card c5"><h2>계정·권한 <span className="r"><button className="lnk" onClick={() => nav('/admin/users')}>관리 ›</button></span></h2><HBars rows={Object.keys(ROLEN).map((r) => ({ k: ROLEN[r], v: accounts.filter((a) => a.role === r).length }))} fmt={(v) => v + '명'} /></div>
      </div>
      {rows.length === 0 && null}
    </main>
  )
}

/** 일자별 평균 점수: 센터 전체 / 팀별 비교 / 한 팀 vs 센터 (관리자·QA). */
function TeamTrend({ days, stats, teams, pass }: { days: string[]; stats: StatRow[]; teams: string[]; pass: number }) {
  const [v, setV] = useState('cmp')
  const C = ['a', 'b', 'c', 'd', 'e']
  const series = v === 'all' ? [{ n: '센터', v: byDay(days, stats), c: 'a' }]
    : v === 'cmp' ? teams.map((t, i) => ({ n: t, c: C[i] || 'b', v: byDay(days, stats.filter((r) => r.team === t)) }))
    : [{ n: v, v: byDay(days, stats.filter((r) => r.team === v)), c: 'a' }, { n: '센터', v: byDay(days, stats), c: 'b' }]
  const sub = v === 'all' || v === 'cmp' ? null : stats.filter((r) => r.team === v)
  return <>
    <h2>일자별 평균 점수 <span className="lg2">{series.map((x) => <span key={x.n}><i className={x.c} />{x.n} </span>)}</span></h2>
    <div className="seg" role="group" aria-label="팀 선택" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
      <button aria-pressed={v === 'all'} onClick={() => setV('all')}>센터 전체</button><button aria-pressed={v === 'cmp'} onClick={() => setV('cmp')}>팀별 비교</button>
      {teams.map((t) => <button key={t} aria-pressed={v === t} onClick={() => setV(t)}>{t}</button>)}</div>
    <LineChart days={days} series={series} refLine={pass} />
    <table className="lt" style={{ marginTop: 6, fontSize: 12.5 }}><thead><tr><th>{sub ? v : '팀'}</th>{days.map((d) => <th key={d} className="n">{md(d)}</th>)}<th className="n">평균</th><th className="n">합격률</th></tr></thead>
      <tbody>{(v === 'all' ? [['센터', stats]] as [string, StatRow[]][] : (sub ? [[v, sub], ['센터', stats]] : teams.map((t) => [t, stats.filter((r) => r.team === t)])) as [string, StatRow[]][]).map(([n, rs]) =>
        <tr key={n}><td><b>{n}</b></td>{byDay(days, rs).map((x, i) => <td key={i} className="n">{x ?? '-'}</td>)}<td className="n"><b>{avgOf(rs) ?? '-'}</b></td><td className="n">{passRate(rs)}%</td></tr>)}</tbody></table>
  </>
}

/** KSQI 차원별·항목별 이행률을 센터 또는 팀 단위로 본다 (세로선: 센터). */
function TeamAreas({ stats, teams, sets }: { stats: StatRow[]; teams: string[]; sets: any }) {
  const [t, setT] = useState(''), [by, setBy] = useState<'a' | 'i'>('a')
  const rs = t ? stats.filter((r) => r.team === t) : stats
  const names: Record<string, string> = {}; for (const x of sets?.list || []) for (const i of x.rubric.items) names[i.id] = names[i.id] || short(i.n)
  const itemRates = (a: StatRow[]) => { const m: Record<string, { s: number; w: number }> = {}; for (const r of a) for (const x of r.items) { if (!x.w) continue; m[x.id] = m[x.id] || { s: 0, w: 0 }; m[x.id].s += x.sc || 0; m[x.id].w += x.w } return Object.keys(m).map((k) => ({ k: names[k] || k, v: Math.round(100 * m[k].s / m[k].w) })) }
  const cur = by === 'a' ? areaRates(rs) : itemRates(rs), cen = by === 'a' ? areaRates(stats) : itemRates(stats)
  return <>
    <h2 style={{ marginTop: 14 }}>KSQI {by === 'a' ? '차원별' : '항목별'} 이행률 · {t || '센터'} {t && <span className="r">세로선: 센터</span>}</h2>
    <div className="row" style={{ margin: '0 0 8px', gap: 8, flexWrap: 'wrap' }}>
      <div className="seg" role="group" aria-label="이행률 기준"><button aria-pressed={by === 'a'} onClick={() => setBy('a')}>차원별</button><button aria-pressed={by === 'i'} onClick={() => setBy('i')}>항목별</button></div>
      <select aria-label="팀" value={t} onChange={(e) => setT(e.target.value)}><option value="">센터 전체</option>{teams.map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
    <HBars rows={cur.map((x) => ({ ...x, t: t ? cen.find((y) => y.k === x.k)?.v : null }))} max={100} fmt={(v) => v + '%'} />
    {!t && teams.length > 1 && <div className="tw" style={{ maxHeight: 'none', marginTop: 8 }}><table className="lt" style={{ fontSize: 12.5 }}><thead><tr><th>{by === 'a' ? '차원' : '항목'}</th>{teams.map((x) => <th key={x} className="n">{x}</th>)}<th className="n">센터</th></tr></thead>
      <tbody>{cen.map((c) => <tr key={c.k}><td>{c.k}</td>{teams.map((x) => { const v = (by === 'a' ? areaRates(stats.filter((r) => r.team === x)) : itemRates(stats.filter((r) => r.team === x))).find((y) => y.k === c.k)?.v; return <td key={x} className={'n ' + (v != null && v < c.v - 3 ? 'b' : '')}>{v ?? '-'}%</td> })}<td className="n"><b>{c.v}%</b></td></tr>)}</tbody></table></div>}
  </>
}
