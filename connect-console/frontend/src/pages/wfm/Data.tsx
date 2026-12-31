import { useEffect, useState } from 'react'
import { download, get, post } from '../../api'
import { Ic } from '../../Ic'
import { addDays, num, useApp } from '../../lib'
import type { Feeds } from '../../wfm/types'
import { useWfm } from './common'

const STATE: Record<string, [string, string]> = { SIM: ['임시 데이터', ''], OFF: ['설정 안 됨', ''], READY: ['아직 안 읽음', ''], OK: ['연결됨', 'g'], ERROR: ['오류', 'b'] }
const STEPS: [string, string][] = [
  ['예측·일정 기능 켜기', 'Amazon Connect 관리 화면에서 인스턴스의 예측, 용량 계획, 일정 기능을 켭니다.'], ['과거 콜량 넣기', '아래에서 받은 파일을 Amazon Connect 예측의 과거 데이터 가져오기에 올립니다. 콜 기록이 이미 쌓였으면 건너뜁니다.'],
  ['예측과 일정 만들기', '예측 그룹, 상담 묶음, 근무조를 Amazon Connect에서 만들고 게시합니다. 이 부분은 AWS가 API를 제공하지 않습니다.'], ['분석 데이터 공유', '분석 데이터 레이크에서 예측·일정 표를 우리 AWS 계정에 공유하고 Athena 데이터베이스를 만듭니다.'],
  ['콘솔 설정 넣기', '서버 환경 변수에 Athena 데이터베이스 이름과 결과를 둘 S3 주소를 넣고, 서버 역할에 휴가 API와 조회 권한을 줍니다.']]
export default function Data() {
  const { toast } = useApp(), [tick, setTick] = useState(0), f = useWfm<Feeds>('feeds', tick), d = f.data; if (!d) return <p className="empty">{f.error || '불러오는 중'}</p>
  const screens = [...new Set(d.rows.map(r => r.screen))], refresh = async () => { try { await post('/wfm/refresh'); setTick(tick + 1); toast('다음 조회부터 새로 읽습니다.') } catch (e) { toast((e as Error).message, true) } }
  return <>
    <section className="card"><h2><Ic n="link" s={17} />실제 데이터 연결 순서</h2>{d.simulated ? <p className="callout">지금은 임시 데이터입니다. 항목 이름과 모양은 Amazon Connect와 같아서, 아래 순서로 연결하면 같은 화면에 실제 값이 나옵니다.</p> : !d.lake && <p className="callout warn">분석 데이터 레이크가 아직 연결되지 않아 휴가 신청·승인만 됩니다.</p>}<ol className="steps">{STEPS.map(([n, t], i) => <li key={n}><b>{i + 1}</b><div><strong>{n}</strong><span>{t}</span></div></li>)}</ol></section>
    <History />
    <section className="card"><h2><Ic n="db" s={17} />화면마다 쓰는 데이터<span className="r">{!d.simulated && <button type="button" onClick={refresh}>새로 읽기</button>}</span></h2><div className="tw"><table className="lt"><thead><tr><th>화면</th><th>데이터</th><th>받는 방법</th><th>내용</th><th>상태</th><th className="r">마지막 조회</th></tr></thead>{screens.map(s => { const l = d.rows.filter(r => r.screen === s); return <tbody key={s}>{l.map((r, i) => <tr key={r.name}>{i === 0 && <td rowSpan={l.length} className="nw head">{s}</td>}<td className="nw"><code>{r.name}</code></td><td className="nw">{r.name.startsWith('Kinesis') ? '상담 기록 스트림' : r.kind === 'API' ? 'API' : '분석 데이터 레이크'}</td><td>{r.note}</td><td className="nw"><span className={'badge ' + STATE[r.state][1]}>{STATE[r.state][0]}</span></td><td className="r nw">{r.at ? `${r.at.slice(5, 16).replace('T', ' ')}${r.rows == null ? '' : ` · ${num(r.rows)}행`}` : '–'}</td></tr>)}</tbody> })}</table></div>
      <p className="note">예측과 일정은 조회만 됩니다. 콘솔에서 바꿀 수 있는 것은 휴가 신청·승인·반려·취소와 남은 휴가입니다. 분석 데이터는 Amazon Connect보다 늦게 들어올 수 있고, 같은 조회는 {Math.round(d.cacheSec / 60)}분 동안 다시 씁니다.</p></section></>
}
/** Amazon Connect 예측에 올리는 과거 콜량 파일 */
function History() {
  const { boot, can, toast } = useApp(), end = addDays(boot.today, -1), [iv, setIv] = useState('15mins'), [p, setP] = useState({ from: boot.dataFrom ?? addDays(end, -90), to: end }), [old, setOld] = useState<{ from: string; to: string; queues: string[] } | null>(null), [map, setMap] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), legacy = iv === 'legacy'
  useEffect(() => { if (!boot.me.centerId) get(`/legacy?from=2000-01-01&to=${boot.today}&by=year`).then(r => { if (r.from) setOld(r) }, () => {}) }, []); if (!can('export')) return null
  const pickIv = (k: string) => { setIv(k); setP(k === 'legacy' && old ? { from: old.from, to: old.to } : { from: boot.dataFrom ?? addDays(end, -90), to: end }) }
  const go = async () => { setBusy(true); try { await download('/wfm/history', { ...p, interval: iv, map }, `connect-history-${iv}.csv`); toast('과거 콜량 파일을 내려받았습니다.') } catch (e) { toast((e as Error).message, true) } setBusy(false) }
  return <section className="card"><h2><Ic n="download" s={17} />과거 콜량 파일<span className="sub">Amazon Connect 예측의 가져오기 양식 (CSV)</span></h2>
    <div className="filters"><div className="seg">{[['15mins', '15분'], ['30mins', '30분'], ['daily', '하루'], ...(old ? [['legacy', '기존 CTI 통계 (하루)']] : [])].map(([k, n]) => <button key={k} type="button" aria-pressed={iv === k} onClick={() => pickIv(k)}>{n}</button>)}</div><input type="date" aria-label="시작일" value={p.from} max={p.to} onChange={e => e.target.value && setP({ ...p, from: e.target.value })} />~<input type="date" aria-label="종료일" value={p.to} min={p.from} max={legacy ? old?.to : end} onChange={e => e.target.value && setP({ ...p, to: e.target.value })} /><button type="button" className="pri" disabled={busy || legacy && !Object.values(map).some(Boolean)} onClick={go}><Ic n="download" />{busy ? '만드는 중' : '내려받기'}</button></div>
    {legacy && old && <><p className="note">예전 상담그룹을 새 상담그룹에 이어 주세요. 비워 둔 것은 빠집니다.</p><div className="targets">{old.queues.map(q => <label key={q}>{q}<select value={map[q] ?? ''} onChange={e => setMap({ ...map, [q]: e.target.value })}><option value="">넣지 않음</option>{boot.queues.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>)}</div></>}
    <p className="note">담기는 것은 상담그룹, 시각, 들어온 콜, 평균 처리시간, 처리한 콜입니다. AWS는 한 달 콜이 1,000건 넘는 6개월 이상의 기록을 권합니다.</p></section>
}
