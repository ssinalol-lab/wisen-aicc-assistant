import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { Me } from '../lib/types'
import { CoachView } from '../components/Coach'
import { Two } from '../components/Split'
import { coachData, nowStr, short } from '../lib/qa'
import { rubOfTeam, useAccounts, useAcks, useRows, useRubrics } from '../lib/useQa'
import { HIc } from '../components/Ic'

/** 데모 "품질 관리 · 코칭 현황": 상담사별 코칭(집중 항목·평균·확인 시각) | 선택한 상담사의 오늘의 코칭 + 다시 생성. */
export default function CoachStatus({ me }: { me: Me }) {
  const [sp, setSp] = useSearchParams()
  const qa = me.features.includes('allqa'), lead = me.role === 'lead'
  const { data: rows = [] } = useRows(), { data: sets } = useRubrics(), { data: accounts = [] } = useAccounts(), { data: acks = {}, refetch } = useAcks()
  const ags = accounts.filter((a) => a.role === 'agent' && (qa || (lead ? a.team === me.team : a.id === me.id)))
  const sel = ags.find((a) => a.id === sp.get('agentId'))?.id || ags[0]?.id
  const [stamp, setStamp] = useState<Record<string, string>>({})
  const data = ags.map((a) => { const c = coachData(a.id, rows, rubOfTeam(sets, a.team)); return { a, c, ak: c ? acks[`${a.id}_${c.today}`] : undefined } })
  const cur = data.find((x) => x.a.id === sel)
  const ack = async () => { if (cur?.c) { await api('/coachings/acks', { method: 'POST', json: { day: cur.c.today } }); refetch() } }
  const title = qa ? '코칭 현황' : lead ? '팀 코칭' : '내 코칭'
  return (
    <>
      <div className="page" style={{ paddingBottom: 0 }}><div className="phead"><div><div className="crumb">품질 관리  ›  {title}</div><h1>{title}</h1></div></div></div>
      <Two id="coachP" def={760} min={420} max={1200}>
        <div className="card">
          <h2><HIc n="users" />상담사별 코칭 <span className="r">{ags.length}명 · 확인 {data.filter((x) => x.ak).length}명</span></h2>
          <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>상담사</th><th>팀</th><th>오늘 집중 항목</th><th>평균</th><th>코칭 확인</th></tr></thead>
            <tbody>{data.map(({ a, c, ak }) => <tr key={a.id} data-click className={a.id === sel ? 'sel' : ''} onClick={() => setSp({ agentId: a.id }, { replace: true })}>
              <td><b>{a.name}</b></td><td className="mute">{a.team}</td><td>{c?.weak[0] ? short(c.weak[0].I.n) : <span className="mute">집중 항목 없음</span>}</td>
              <td className="n">{c?.avgA ?? '-'}</td><td>{ak ? <b className="g">✓ {ak.slice(11, 16)}</b> : <span className="w">미확인</span>}</td></tr>)}</tbody></table></div>
          <p className="note">상담사가 로그인하면 오늘의 코칭이 뜨고, [확인했어요]를 누르면 확인 시각이 기록됩니다. 줄을 누르면 오른쪽에 그 상담사의 오늘의 코칭이 나옵니다.</p>
        </div>
        <div className="card" style={{ position: 'sticky', top: 10 }}>
          <h2><HIc n="star" />{cur ? `${cur.a.name} · 오늘의 코칭` : '오늘의 코칭'} <span className="r">{cur?.ak ? <b className="g">✓ {cur.ak.slice(11, 16)} 확인</b> : cur?.c ? <span className="badge w">미확인</span> : ''}</span></h2>
          {cur ? <CoachView agId={cur.a.id} agName={cur.a.name} rows={rows} rub={rubOfTeam(sets, cur.a.team)} stamp={stamp[cur.a.id] || ''} /> : <p className="empty">상담사가 없습니다.</p>}
          <div className="row"><button onClick={() => cur && setStamp({ ...stamp, [cur.a.id]: nowStr() + ':' + Math.random().toString(36).slice(2, 5) })}>다시 생성</button>
            {cur && cur.a.id === me.id && cur.c && !cur.ak && <button className="pri" onClick={ack}>확인했어요</button>}</div>
        </div>
      </Two>
    </>
  )
}
