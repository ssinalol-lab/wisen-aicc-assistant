import { useEffect, useRef, useState } from 'react'
import { addDockScript, embedSrc } from '../offline/env'
import { ssoTicket } from '../components/AssistDock'

declare global { interface Window { WisenDock?: { init: (o: any) => any; open: () => boolean; close: () => void; active: () => boolean; width: () => number } } }

/**
 * CCAP 연동 모형: 이 페이지가 CCAP 역할을 하고, CCAP 에 넣을 스크립트(/wisen-dock.js)를 그대로 불러 AI Assist 창을 연다.
 * - 고객사 12/18 답변: iFrame 은 본사 보안정책상 쓸 수 없다 → CCAP 메뉴의 [AI Assist] 가 SSO 티켓을 붙여 별도 창으로 연다(재로그인 없음).
 * - 창은 CCAP 창 오른쪽에 자석처럼 붙어 따라다닌다.
 * - "CCAP 메시지 수신 끄기": CCAP 가 반영 메시지를 받지 못하는 경우(복사 아이콘 사용)를 시험한다.
 */
export default function EmbedDemo() {
  const [f, setF] = useState({ type: '', inquiry: '', action: '' }), [hl, setHl] = useState(false)
  const [recv, setRecv] = useState(true), [win, setWin] = useState(false), [msg, setMsg] = useState('')
  const recvRef = useRef(recv); recvRef.current = recv
  useEffect(() => {
    addDockScript(() => window.WisenDock?.init({
      src: embedSrc(true), sso: ssoTicket, onClose: () => setWin(false),
      onFill: (d: any) => {
        if (!recvRef.current) return null
        const t = d.consultType
        setF({ type: t ? `${t.code} ${t.large} > ${t.middle} > ${t.small}` : '', inquiry: d.inquiry || '', action: [d.action, d.result].filter(Boolean).join('\n') })
        setHl(true); setTimeout(() => setHl(false), 1200); return true
      },
    }))
  }, [])
  const open = () => { const ok = !!window.WisenDock?.open(); setWin(ok); setMsg(ok ? '' : '팝업이 차단되었습니다. 주소창 오른쪽에서 이 페이지의 팝업을 허용해 주세요.') }
  return (
    <div className="edemo2">
      <div className="edemoBar"><b>CCAP 연동 모형</b>
        <span className="mute">이 화면이 CCAP 역할을 합니다. [AI Assist] 를 누르면 CCAP 에 넣을 스크립트(wisen-dock.js)가 SSO 티켓을 붙여 별도 창을 열고, 이 창 오른쪽에 붙입니다. iFrame 은 쓰지 않습니다(고객사 보안정책).</span>
        {win ? <button className="sm" onClick={() => { window.WisenDock?.close(); setWin(false) }}>AI Assist 창 닫기</button>
          : <button className="sm pri" onClick={open}>AI Assist 열기 (별도 창 · SSO)</button>}
        <label><input type="checkbox" checked={!recv} onChange={(e) => setRecv(!e.target.checked)} /> CCAP 메시지 수신 끄기</label></div>
      {msg && <p className="note" role="status" style={{ margin: '8px 16px' }}>{msg}</p>}
      <section className="mock" aria-label="CCAP 모형">
        <div className="mockH">상담 앱 (CCAP 모형) <span>고객정보 · 상담이력 영역은 생략</span><button className="sm" style={{ marginLeft: 'auto' }} onClick={open}>AI Assist</button></div>
        <div className={'mockF' + (hl ? ' hl' : '')}>
          <label>상담유형<input readOnly value={f.type} placeholder="선택" /></label>
          <label>문의내용<textarea value={f.inquiry} onChange={(e) => setF({ ...f, inquiry: e.target.value })} rows={4} /></label>
          <label>처리내용<textarea value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} rows={7} /></label>
          <p className="mute">통화가 끝나고 AI Assist 창 [유형 · 요약] 탭에서 "CCAP에 반영"을 누르면 이 칸들이 채워집니다. 처리내용에는 처리 내용과 상담 결과가 함께 들어갑니다.</p>
        </div>
      </section>
    </div>
  )
}
