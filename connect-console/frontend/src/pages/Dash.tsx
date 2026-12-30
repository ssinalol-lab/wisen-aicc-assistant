import { Link, useNavigate } from 'react-router-dom'
import { Legend, Split, XYChart } from '../charts'
import { clock, dur, fmt, hm, num, useApp } from '../lib'
import type { Boot, LiveData } from '../types'
import { Ic } from '../Ic'
import Num from '../Num'
import Servers from '../Servers'

export const STATES: [string, string][] = [['AVAILABLE', 'var(--c1)'], ['ON_CONTACT', 'var(--c3)'], ['ACW', 'var(--c5)'], ['WORK', 'var(--c4)'], ['BREAK', 'var(--c6)'], ['MEAL', 'var(--c2)'], ['TRAINING', 'var(--c7)'], ['AWAY', 'var(--mute)'], ['MISSED', 'var(--badC)'], ['OFFLINE', 'var(--c0)']]
export const stateColor = (s: string) => STATES.find(x => x[0] === s)?.[1] ?? 'var(--c0)'
export const LV: Record<string, string> = { OK: '정상', WARN: '경고', CRIT: '장애', UNKNOWN: '연결 전' }

export default function Dash() {
  const { live, boot } = useApp(), nav = useNavigate(); if (!live) return <p className="empty">실시간 값을 기다리는 중입니다.</p>
  const M = (k: string) => boot.catalog.metrics.find(m => m.key === k)!, t = (k: string) => live.total[live.totalKeys.indexOf(k)] ?? null, f = (k: string) => fmt(M(k), t(k))
  const waiting = live.queues.reduce((a, q) => a + q.now.waiting, 0), oldest = Math.max(0, ...live.queues.map(q => q.now.oldestSec)), cnt = (s: string) => live.agents.filter(a => a.now.state === s).length
  const hrs = Array.from({ length: 10 }, (_, i) => 9 + i).filter(h => h <= Math.max(+live.at.slice(11, 13), 9)), hv = (h: number, k: string) => live.hours[h]?.[live.hourKeys.indexOf(k)] ?? null, qk = (q: LiveData['queues'][0], k: string) => q.today[live.queueKeys.indexOf(k)] ?? null
  const slBad = (t('sl') ?? 100) < 70 ? 'crit' : (t('sl') ?? 100) < 75 ? 'warn' : ''
  return <>
    <div className="tiles">
      <Tile name="지금 대기 고객" value={`${waiting}명`} sub={waiting ? `가장 오래 ${dur(oldest)}` : '기다리는 고객 없음'} tone={oldest >= 60 ? 'crit' : waiting >= 5 ? 'warn' : ''} to="/live" />
      <Tile name="수신 가능 상담사" value={`${cnt('AVAILABLE')}명`} sub={`통화 ${cnt('ON_CONTACT')} · 후처리 ${cnt('ACW')}`} tone={cnt('AVAILABLE') === 0 && waiting ? 'crit' : ''} to="/live" />
      <Tile name="오늘 서비스레벨" value={f('sl')} sub="30초 안 응답 · 목표 80%" tone={slBad} to="/stats/sl-queue" />
      <Tile name="오늘 응답률" value={f('ansRate')} sub={`연결 요청 ${f('offered')} · 응답 ${f('answered')}`} to="/stats/call-day" />
      <Tile name="오늘 포기율" value={f('abdRate')} sub={`포기 ${f('abandoned')} · 콜백 요청 ${f('cbReq')}`} to="/stats/abd-queue" />
      <Tile name="평균 대기시간" value={f('asa')} sub={`최장 ${f('waitMax')}`} to="/stats/call-hour" />
    </div>
    <Flow live={live} />
    <div className="grid g21">
      <section className="card"><h2><Ic n="trend" s={17} />시간대별 콜 현황<span className="r"><Link to="/stats/call-hour">자세히</Link></span></h2>
        <div className="panels p2"><div><h4>연결 요청호</h4><Legend items={[{ name: '응답', color: 'var(--c1)' }, { name: '포기', color: 'var(--c2)' }]} /><XYChart kind="stack" height={200} unit="건" labels={hrs.map(h => `${h}시`)} series={[{ name: '응답', values: hrs.map(h => hv(h, 'answered')) }, { name: '포기', values: hrs.map(h => hv(h, 'abandoned')) }]} format={v => num(v ?? 0) + '건'} /></div>
          <div><h4>서비스레벨</h4><div className="legend" /><XYChart kind="line" height={200} unit="%" labels={hrs.map(h => `${h}시`)} series={[{ name: '서비스레벨', values: hrs.map(h => hv(h, 'sl')) }]} format={v => fmt(M('sl'), v)} target={{ value: 80, name: '목표' }} /></div></div></section>
      <section className="card"><h2><Ic n="bell" s={17} />지금 켜진 알림<span className="badge">{live.alarms.length}</span><span className="r"><Link to="/events">전체 보기</Link></span></h2>
        {live.alarms.length ? <ul className="alist">{live.alarms.slice(0, 6).map(a => <li key={a.id}><i className={'lv ' + a.level} /><div><b>{a.target}</b><span>{a.text}</span></div><time>{hm(a.raised_at)}</time></li>)}</ul> : <p className="empty">켜진 알림이 없습니다.</p>}</section>
    </div>
    <div className="grid g21">
      <section className="card"><h2><Ic n="headset" s={17} />상담그룹 현황<span className="r"><Link to="/live">실시간 모니터링</Link></span></h2><div className="tw"><table className="lt"><thead><tr><th>상담그룹</th><th className="r">대기</th><th className="r">최장 대기</th><th className="r">수신 가능</th><th className="r">연결 요청</th><th className="r">응답률</th><th className="r">포기율</th><th className="r">서비스레벨</th></tr></thead>
        <tbody>{live.queues.map(q => { const d = boot.queues.find(x => x.id === q.id)!, sl = qk(q, 'sl'); return <tr key={q.id} data-click onClick={() => nav('/live')}><td>{d.name}</td><td className="r">{q.now.waiting}</td><td className={'r' + (q.now.oldestSec >= 60 ? ' bad' : '')}>{q.now.oldestSec ? clock(q.now.oldestSec) : '–'}</td><td className="r">{q.now.available}</td><td className="r">{fmt(M('offered'), qk(q, 'offered'))}</td><td className="r">{fmt(M('ansRate'), qk(q, 'ansRate'))}</td><td className="r">{fmt(M('abdRate'), qk(q, 'abdRate'))}</td><td className="r"><SlCell v={sl} target={d.slTarget} /></td></tr> })}</tbody></table></div></section>
      <div className="col">
        <section className="card"><h2><Ic n="users" s={17} />상담사 상태<span className="sub">{live.agents.length}명</span></h2><Split parts={STATES.map(([k, c]) => ({ key: k, name: boot.catalog.labels.state[k], value: cnt(k), color: c })).filter(p => p.value || ['AVAILABLE', 'ON_CONTACT', 'ACW'].includes(p.key))} /></section>
        <section className="card"><h2><Ic n="spark" s={17} />AICC 처리 현황<span className="r"><Link to="/stats/aicc">자세히</Link></span></h2><div className="mini"><div><span>AI 요약</span><b><Num t={f('aiSum')} /></b></div><div><span>요약 생성률</span><b><Num t={f('aiSumRate')} /></b></div><div><span>위험 상담 감지</span><b><Num t={f('aiRisk')} /></b></div><div><span>부정 감정</span><b><Num t={f('aiNegRate')} /></b></div></div></section>
      </div>
    </div>
    <section className="card"><h2><Ic n="cpu" s={17} />서버 자원<span className="sub">{live.serversFrom === 'CloudWatch' ? 'Amazon CloudWatch · 1분 평균' : live.serversFrom}</span>{(live.servers ?? []).some(x => x.status !== 'OK') && <span className="badge">{(live.servers ?? []).filter(x => x.status !== 'OK').length}</span>}<span className="r"><Link to="/events">경보 보기</Link></span></h2><Servers list={live.servers ?? []} /></section></>
}
/** 목표에 못 미치면 색과 함께 글자로도 알린다 */
export const SlCell = ({ v, target }: { v: number | null; target: number }) => v == null ? <>–</> : <span className={'slc ' + (target - v >= 10 ? 'crit' : target - v >= 5 ? 'warn' : '')}>{v.toFixed(1)}%{target - v >= 5 && <small>{target - v >= 10 ? '경고' : '주의'}</small>}</span>
const Tile = ({ name, value, sub, tone, to }: { name: string; value: string; sub: string; tone?: string; to: string }) => <Link to={to} className={'tile ' + (tone ?? '')}><span>{name}{tone && <em>{tone === 'crit' ? '경고' : '주의'}</em>}</span><b><Num t={value} /></b><small>{sub}</small></Link>

/** 전화가 지나가는 단계마다 정상·경고·장애를 보인다. 대기·상담사는 상담그룹 알림으로, 나머지는 연동된 경보로 판정 */
export function stages(live: LiveData, boot: Boot, d: string) {
  const h = (c: string) => live.health.find(x => x.component === c), qs = boot.queues.filter(q => !d || q.dnis === d), ids = new Set(qs.map(q => q.id)), al = live.alarms.filter(a => ['SL_DROP', 'MAX_WAIT', 'WAITING'].includes(a.kind) && ids.has(a.target_id)), now = live.queues.filter(q => ids.has(q.id)), none = now.filter(q => q.now.waiting > 0 && q.now.available === 0), names = [...new Set(al.map(a => a.target))]
  const line = live.alarms.find(a => a.kind === 'TRUNK'), qual = live.alarms.find(a => a.kind === 'QUALITY' && ids.has(a.target_id)), trunk = line ? { s: line.level, t: line.text } : qual ? { s: 'WARN', t: qual.text } : st(h('TRUNK'))
  return [{ n: '회선 인입', ...trunk }, { n: 'IVR 안내', ...st(h('IVR')) }, { n: '상담그룹 대기', s: al.length ? 'WARN' : 'OK', t: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ` 외 ${names.length - 2}` : '') + ' 지연' : `대기 ${now.reduce((a, q) => a + q.now.waiting, 0)}명` }, { n: '상담사 연결', s: none.length ? 'WARN' : 'OK', t: none.length ? `수신 가능 0명 (${none.map(q => boot.queues.find(x => x.id === q.id)!.name).slice(0, 2).join(', ')})` : '정상' }, { n: '녹취 저장', ...st(h('REC')) }, { n: 'AICC 분석', ...st(h('AICC')) }]
}
export function Flow({ live, full }: { live: LiveData; full?: boolean }) {
  const { boot } = useApp(), lines = full ? [...new Set(boot.queues.map(q => q.dnis))] : ['']
  return <section className="card flowC"><h2><Ic n="flow" s={17} />업무 단계별 상태{!full && <span className="r"><Link to="/flow">대표번호별로 보기</Link></span>}</h2>{lines.map(d => <div className="flow" key={d}>{d && <strong>{d}</strong>}<ol>{stages(live, boot, d).map((s, i) => <li key={i} className={s.s} title={s.t}><b>{s.n}</b><em>{LV[s.s]}</em><span>{s.t}</span></li>)}</ol></div>)}</section>
}
const st = (h?: { status: string; note: string | null }) => ({ s: h?.status ?? 'UNKNOWN', t: h?.status === 'UNKNOWN' ? '경보 연동 전' : h?.note ?? '' })
