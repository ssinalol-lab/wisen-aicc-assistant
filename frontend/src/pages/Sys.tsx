import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { HIc } from '../components/Ic'

export default function Sys() {
  const { data: ifs } = useQuery({ queryKey: ['ifs'], queryFn: () => api<any[]>('/system/interfaces') })
  const { data: st } = useQuery({ queryKey: ['sys-status'], queryFn: () => api('/system/status') })
  return (
    <div className="page">
      <div className="card"><h2><HIc n="sliders" />설계 방향 · 자체 구축 기준</h2>
        <p>화면은 <b>React</b>, 서버는 <b>Spring Boot</b>로 나누고, 외부 시스템(Amazon Connect, WiseN STT, WiseN sLLM, 임베딩, CCAP, SSO)은 모두 서버 어댑터 뒤에 둡니다. 화면은 서버 REST(IF-11~17)와 STOMP WebSocket(IF-10)만 씁니다.</p>
        <p className="note">sLLM: {st?.llm?.enabled ? `연결됨 (${st.llm.model})` : '설정 안 됨 · 규칙 엔진으로 요약·채점'} · STT: {st?.stt}</p></div>
      <div className="card"><h2><HIc n="link" />인터페이스 목록 <span className="r">{ifs?.length ?? 0}개</span></h2>
        <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>ID</th><th>이름</th><th>송신 → 수신</th><th>방식</th><th>상태</th></tr></thead>
          <tbody>{(ifs || []).map((x) => <tr key={x.id}><td className="n">{x.id}</td><td><b>{x.name}</b></td><td>{x.flow}</td><td>{x.method}</td><td className={/동작|연결됨/.test(x.status) ? 'g' : 'mute'}>{x.status}</td></tr>)}</tbody></table></div></div>
    </div>
  )
}
