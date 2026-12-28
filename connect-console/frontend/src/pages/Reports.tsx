import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { get } from '../api'
import { presetName, useApp } from '../lib'
import type { Saved, Spec } from '../types'
import { Ic } from '../Ic'

const START: [string, string, Spec][] = [
  ['상담그룹별 월간 비교', '상담그룹마다 인입·응답률·서비스레벨을 지난 기간과 비교', { rows: ['queue'], series: null, metrics: ['offered', 'ansRate', 'sl', 'aht'], chart: 'table', preset: 'last30', filters: {}, compare: 'prev', sort: { by: 'offered', desc: true } }],
  ['시간대 × 상담그룹 인입', '어느 시간에 어떤 전화가 몰리는지', { rows: ['hour'], series: 'queue', metrics: ['offered'], chart: 'stack', preset: 'last30', filters: {} }],
  ['재인입이 많은 상담사 상위 10', '첫 통화 해결률이 낮은 순서로', { rows: ['agent'], series: null, metrics: ['fcr', 'answered', 'aht'], chart: 'hbar', preset: 'last30', filters: { method: ['INBOUND'], outcome: ['ANSWERED'] }, sort: { by: 'fcr', desc: false }, top: 10 }]]
const SHARE = { PRIVATE: '나만', CENTER: '우리 센터', ALL: '모든 사용자' }
export default function Reports() {
  const { boot, can, toast } = useApp(), nav = useNavigate(), [l, set] = useState<Saved[] | null>(null); useEffect(() => { get<Saved[]>('/reports').then(set, e => toast(e.message, true)) }, [])
  const n = (s: Spec) => [...s.rows, s.series].filter(Boolean).map(k => boot.catalog.dims.find(d => d.key === k)?.name).join(' × ') || '전체'
  return <><section className="card"><h2><Ic n="file" s={17} />저장한 보고서{can('report') && <span className="r"><Link className="btn pri" to="/report">새 보고서 만들기</Link></span>}</h2>{!l ? <p className="empty">불러오는 중</p> : !l.length ? <p className="empty">아직 저장한 보고서가 없습니다. 아래 예시로 시작하거나 새로 만들어 보세요.</p> : <div className="tw"><table className="lt"><thead><tr><th>이름</th><th>구성</th><th>기간</th><th>만든 사람</th><th>공유</th><th>고친 날</th></tr></thead><tbody>{l.map(r => <tr key={r.id} data-click tabIndex={0} onClick={() => nav('/report/' + r.id)} onKeyDown={e => e.key === 'Enter' && nav('/report/' + r.id)}><td><b>{r.name}</b></td><td>{n(r.spec)}</td><td className="nw">{presetName(r.spec)}</td><td>{r.ownerName}</td><td>{SHARE[r.share]}</td><td className="nw">{r.updatedAt.slice(0, 16).replace('T', ' ')}</td></tr>)}</tbody></table></div>}</section>
    {can('report') && <section className="card"><h2><Ic n="spark" s={17} />예시로 시작하기</h2><div className="starts">{START.map(s => <button key={s[0]} type="button" onClick={() => nav('/report', { state: { name: s[0], spec: s[2] } })}><b>{s[0]}</b><span>{s[1]}</span></button>)}</div></section>}</>
}
