import { useEffect, useState } from 'react'
import { get } from '../api'
import { useApp } from '../lib'
import { Ic } from '../Ic'
type S = { source: { mode: string; simulated: boolean; demoClock: boolean; lastSnapshot: string; lastIngest: string; error: string | null }; error: string | null; clients: number; tickMs: number; contacts: number; from: string; to: string; teams: boolean; hook: boolean; ctr: boolean; instance: boolean; audit: { id: number; at: string; account: string; action: string; detail: string }[] }
export default function Status() {
  const { toast, live } = useApp(), [s, set] = useState<S | null>(null); useEffect(() => { get<S>('/status').then(set, e => toast(e.message, true)) }, [live?.at.slice(0, 16)])
  if (!s) return <p className="empty">불러오는 중</p>
  const t = (x: string | null) => x ? x.slice(0, 19).replace('T', ' ') : '–', L = ({ ok, on, off }: { ok: boolean; on: string; off: string }) => <span className={'badge ' + (ok ? 'g' : '')}>{ok ? on : off}</span>, real = !s.source.simulated
  return <><section className="card"><h2><Ic n="link" s={17} />연동 상태</h2>{s.source.simulated && <p className="callout">지금은 모의 데이터로 움직입니다. 실제 Amazon Connect에 붙이려면 인스턴스 ID, 조회용 IAM 역할, 상담 기록 스트림이 필요합니다.</p>}{(s.error || s.source.error) && <p className="callout bad">{s.error ?? s.source.error}</p>}
    <div className="tw"><table className="lt"><thead><tr><th>연동</th><th>상태</th><th>쓰는 곳</th><th>필요한 설정</th></tr></thead><tbody>
      <tr><td><b>실시간 지표</b><br /><small>GetCurrentMetricData · GetCurrentUserData</small></td><td><L ok={real && s.instance && !s.source.error} on="연결됨" off={real ? '확인 필요' : '모의 데이터'} /></td><td>대시보드, 실시간 모니터링, 알림</td><td>인스턴스 ID, 조회 권한</td></tr>
      <tr><td><b>상담 기록 스트림</b><br /><small>Kinesis Data Streams (CTR)</small></td><td><L ok={real && s.ctr} on="연결됨" off={real ? '설정 안 됨' : '모의 데이터'} /></td><td>콜 통계, 통화이력, 보고서</td><td>스트림 이름, 읽기 권한</td></tr>
      <tr><td><b>감청·통화 개입</b><br /><small>MonitorContact</small></td><td><L ok={real} on="사용 가능" off="모의" /></td><td>실시간 모니터링</td><td>관리자 보안 프로필, 소프트폰 주소</td></tr>
      <tr><td><b>장애 경보 수신</b><br /><small>CloudWatch · 와탭</small></td><td><L ok={s.hook} on="받는 중" off="설정 안 됨" /></td><td>업무 단계별 상태</td><td>수신 키</td></tr>
      <tr><td><b>Teams 알림</b></td><td><L ok={s.teams} on="보내는 중" off="설정 안 됨" /></td><td>알림 발송</td><td>Teams 웹훅 주소</td></tr></tbody></table></div></section>
    <section className="card"><h2><Ic n="db" s={17} />수집 현황</h2><dl className="kv wide"><dt>수집 방식</dt><dd>{s.source.mode}, {s.tickMs / 1000}초마다 (접속 화면 {s.clients}개가 함께 씀)</dd><dt>마지막 실시간 값</dt><dd>{t(s.source.lastSnapshot)}</dd><dt>마지막 상담 기록 적재</dt><dd>{t(s.source.lastIngest)}</dd><dt>쌓인 상담 기록</dt><dd>{s.contacts.toLocaleString()}건 ({t(s.from).slice(0, 10)} ~ {t(s.to).slice(0, 10)})</dd></dl></section>
    <section className="card"><h2><Ic n="clip" s={17} />사용 기록</h2>{!s.audit.length ? <p className="empty">내려받기, 감청, 기준 변경을 하면 여기에 남습니다.</p> : <div className="tw"><table className="lt"><thead><tr><th>시각</th><th>계정</th><th>한 일</th><th>내용</th></tr></thead><tbody>{s.audit.map(a => <tr key={a.id}><td className="nw">{t(a.at)}</td><td className="nw">{a.account}</td><td className="nw">{a.action}</td><td>{a.detail}</td></tr>)}</tbody></table></div>}</section></>
}
