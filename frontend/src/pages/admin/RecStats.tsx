import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { HBars, Kpi, LineChart } from '../../components/Charts'
import { Chips, HeadActions } from '../../components/Ui'
import { DocLink } from '../../components/Assist'
import { HIc } from '../../components/Ic'

const KIND: [string, string][] = [['', '전체'], ['doc', '업무지식'], ['faq', 'FAQ'], ['script', '스크립트'], ['nba', '다음 할 일']]
const KN = Object.fromEntries(KIND)
const pct = (v: number) => (Math.round(v * 10) / 10) + '%'

/**
 * 추천 이력 · 통계 (고객사 12/18 답변 SFR-029 6번).
 * 저장·조회: 상담 건별 추천 결과, 근거 문서, 상담사 활용 여부(클릭·채택)
 * 기본 통계: 추천 건수, 채택률, 상담 유형별·지식별 활용 빈도 → 추천 품질 개선과 지식 보완 대상(SFR-078) 도출
 * 추가 sLLM 처리 없이 DB 집계로 만든다.
 */
export default function RecStats() {
  const [days, setDays] = useState('30'), [kind, setKind] = useState(''), [callId, setCallId] = useState(''), [onlyAdopt, setOnlyAdopt] = useState('')
  const { data: st } = useQuery({ queryKey: ['rec-stats', days], queryFn: () => api<any>(`/assist/recommend-stats?days=${days}`) })
  const { data: logs } = useQuery({ queryKey: ['rec-logs'], queryFn: () => api<any[]>('/assist/recommend-logs?limit=300') })
  const { data: one } = useQuery({ queryKey: ['rec-call', callId], queryFn: () => api<any[]>(`/calls/${callId}/recommend-logs`), enabled: !!callId })
  const t = st?.total
  const rows = (callId ? one || [] : logs || []).filter((r) => (!kind || r.kind === kind) && (!onlyAdopt || (onlyAdopt === 'y' ? r.adopted : !r.adopted)))
  const daily = st?.daily || []
  return (
    <>
      <HeadActions><Chips value={days} onChange={setDays} options={[['7', '최근 7일'], ['30', '30일'], ['90', '90일']]} /></HeadActions>
      <div className="page rstat">
        {!st ? <p className="empty">불러오는 중…</p> : <>
          <div className="kps">
            <Kpi v={t.shown.toLocaleString()} l="추천 건수" sub={`통화 ${st.calls}건`} />
            <Kpi v={pct(t.clickRate)} l="열어 본 비율" sub={`${t.clicked.toLocaleString()}건 (원문·근거 문서)`} c="b" />
            <Kpi v={pct(t.adoptRate)} l="채택률" sub={`${t.adopted.toLocaleString()}건 (활용·복사·처리 완료)`} c="g" />
            <Kpi v={`${t.up} / ${t.down}`} l="적합 / 부적합" sub="상담사 피드백" />
            <Kpi v={st.weak.length} l="보완 대상 지식" sub="추천은 많은데 채택 15% 미만" c="w" />
            <Kpi v={`${days}일`} l="집계 기간" sub={`${st.from.slice(5)} ~ ${st.to.slice(5)}` + (st.seedShare ? ` · 시연용 시드 이력 ${st.seedShare}%` : '')} />
          </div>
          <div className="g2c">
            <div className="card"><h2 className="c-ok"><HIc n="pie" />종류별 추천·채택</h2>
              <table className="lt"><thead><tr><th>종류</th><th className="n">추천</th><th className="n">열어 봄</th><th className="n">채택</th><th className="n">채택률</th></tr></thead>
                <tbody>{st.byKind.map((k: any) => <tr key={k.kind}><td><b>{k.name}</b></td><td className="n">{k.shown}</td><td className="n">{k.clicked}</td><td className="n">{k.adopted}</td><td className="n"><b>{pct(k.adoptRate)}</b></td></tr>)}</tbody></table>
              <h3 className="sub2">일자별 열어 본 비율 · 채택률</h3>
              <LineChart days={daily.map((d: any) => d.date)} series={[{ n: '채택률', c: 'a', v: daily.map((d: any) => d.adoptRate) }, { n: '열어 봄', c: 'b', v: daily.map((d: any) => d.clickRate) }]} lo={0} hi={100} />
            </div>
            <div className="card"><h2 className="c-vio"><HIc n="tag" />상담유형별 활용 <span className="sub">추천 많은 순 15개</span></h2>
              <table className="lt"><thead><tr><th>상담유형</th><th className="n">통화</th><th className="n">추천</th><th className="n">채택률</th></tr></thead>
                <tbody>{st.byType.map((r: any) => <tr key={r.code}><td><span className="n mute">{r.code}</span> {r.name.split(' > ').slice(1).join(' > ')}</td><td className="n">{r.calls}</td><td className="n">{r.shown}</td><td className="n"><b>{pct(r.adoptRate)}</b></td></tr>)}</tbody></table>
            </div>
          </div>
          <div className="g2c">
            <div className="card"><h2 className="c-ok"><HIc n="trend" />지식·스크립트별 활용 빈도 <span className="sub">채택 많은 순 20개</span></h2>
              <HBars rows={st.byItem.map((r: any) => ({ k: `[${r.kindName}] ${r.title}`, v: r.adopted, t: null }))} fmt={(v) => v + '건'} />
            </div>
            <div className="card"><h2 className="c-bad"><HIc n="alert" />지식 보완 대상 <span className="sub">5회 이상 추천, 채택 15% 미만 → 지식 후보 생성·개선(SFR-078)</span></h2>
              {st.weak.length ? <table className="lt"><thead><tr><th>지식</th><th className="n">추천</th><th className="n">채택률</th><th className="n">평균 순위</th></tr></thead>
                <tbody>{st.weak.map((r: any) => <tr key={r.kind + r.ref}><td><DocLink n={r.docNo} title={r.title} /></td><td className="n">{r.shown}</td><td className="n">{pct(r.adoptRate)}</td><td className="n">{r.avgRank}</td></tr>)}</tbody></table>
                : <p className="empty">보완 대상이 없습니다.</p>}
            </div>
          </div>
        </>}
        <div className="card">
          <h2 className="c-none"><HIc n="clock" />추천 이력 <span className="sub">{callId ? `통화 ${callId}` : '최근 300건'} · {rows.length}건</span>
            <span className="r"><Chips value={kind} onChange={setKind} options={KIND} /> <Chips value={onlyAdopt} onChange={setOnlyAdopt} options={[['', '전체'], ['y', '채택'], ['n', '미채택']]} /></span></h2>
          <div className="row"><input type="search" placeholder="통화 ID 로 한 건 조회 (예: A1021-2026-12-18-1)" value={callId} onChange={(e) => setCallId(e.target.value.trim())} style={{ flex: 1 }} />{callId && <button className="sm" onClick={() => setCallId('')}>전체 보기</button>}</div>
          <div className="tw" style={{ marginTop: 10 }}><table className="lt"><thead><tr><th style={{ width: 132 }}>추천 시각</th><th style={{ width: 160 }}>통화</th><th style={{ width: 84 }}>종류</th><th>추천 결과</th><th>근거 문서 · 단락</th><th style={{ width: 150 }}>상담유형</th><th style={{ width: 54 }}>순위</th><th style={{ width: 110 }}>활용</th></tr></thead>
            <tbody>{rows.slice(0, 200).map((r) => <tr key={r.id}>
              <td className="n mute">{(r.shownAt || '').replace('T', ' ').slice(5, 16)}</td>
              <td><button className="lnk" onClick={() => setCallId(r.callId)}>{r.callId}</button><div className="mute" style={{ fontSize: 11.5 }}>{r.agentId}</div></td>
              <td><span className={'badge k-' + r.kind}>{KN[r.kind]}</span></td>
              <td><b>{r.title}</b></td>
              <td>{r.docNo ? <DocLink n={r.docNo} title={r.docTitle} hl={r.kind === 'doc' || r.kind === 'faq' ? r.evidence : undefined} /> : <span className="mute">-</span>}
                {r.evidence && <div className="mute ev1" title={r.evidence}>{r.evidence}</div>}</td>
              <td className="mute" style={{ fontSize: 12 }}>{r.typeName || r.typeCode}</td><td className="n">{r.rank}</td>
              <td>{r.adopted ? <span className="badge g">채택</span> : r.clicked ? <span className="badge b">열어 봄</span> : <span className="badge">미사용</span>}{r.vote > 0 ? ' 👍' : r.vote < 0 ? ' 👎' : ''}</td></tr>)}</tbody></table></div>
          <p className="note">상담 화면에서 처음 추천된 항목이 통화별로 한 번 저장되고, 상담사가 원문·근거 문서를 열면 '열어 봄', [상담에 활용]·복사·처리 완료를 누르면 '채택'으로 바뀝니다. 시드 평가 통화의 이력은 시연용으로 만든 값입니다.</p>
        </div>
      </div>
    </>
  )
}
