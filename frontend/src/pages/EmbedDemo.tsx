import { useEffect, useRef, useState } from 'react'

/**
 * iframe 연동 확인용 모형 화면: 왼쪽은 CCAP 상담 입력 화면을 단순화한 모형, 오른쪽은 실제 /embed iframe.
 * 모형은 wisen:ccap-fill 메시지를 받아 입력칸을 채우고 ack 를 돌려준다. "메시지 수신 끄기"로 복사 대체 흐름을 시험한다.
 */
export default function EmbedDemo() {
  const [w, setW] = useState(480), [recv, setRecv] = useState(true)
  const [f, setF] = useState({ type: '', inquiry: '', action: '', result: '' }), [hl, setHl] = useState(false)
  const ifr = useRef<HTMLIFrameElement>(null)
  const recvRef = useRef(recv); recvRef.current = recv
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'wisen:ccap-fill' || !recvRef.current) return
      const d = e.data, t = d.consultType
      setF({ type: t ? `${t.code} ${t.large} > ${t.middle} > ${t.small}` : '', inquiry: d.inquiry || '', action: d.action || '', result: d.result || '' })
      setHl(true); setTimeout(() => setHl(false), 1200)
      ifr.current?.contentWindow?.postMessage({ type: 'wisen:ccap-fill:ack', ok: true }, window.location.origin)
    }
    window.addEventListener('message', on); return () => window.removeEventListener('message', on)
  }, [])
  const src = `/embed?origin=${encodeURIComponent(window.location.origin)}`
  return (
    <div className="edemo">
      <div className="edemoBar"><b>CCAP iframe 연동 모형</b><span className="mute">왼쪽은 상담 앱(CCAP) 입력 화면을 단순화한 모형이고, 오른쪽이 실제로 들어갈 WiseN AI Assist 화면입니다.</span>
        <label>iframe 폭 <input type="range" min={380} max={640} step={10} value={w} onChange={(e) => setW(+e.target.value)} /> {w}px</label>
        <label><input type="checkbox" checked={!recv} onChange={(e) => setRecv(!e.target.checked)} /> CCAP 메시지 수신 끄기 (복사 대체 시험)</label></div>
      <div className="edemoBody">
        <section className="mock" aria-label="CCAP 모형">
          <div className="mockH">상담 앱 (CCAP 모형) <span>고객정보 · 상담이력 영역은 생략</span></div>
          <div className={'mockF' + (hl ? ' hl' : '')}>
            <label>상담유형<input readOnly value={f.type} placeholder="선택" /></label>
            <label>문의내용<textarea value={f.inquiry} onChange={(e) => setF({ ...f, inquiry: e.target.value })} rows={4} /></label>
            <label>처리내용<textarea value={f.action + (f.result ? '\n' + f.result : '')} onChange={(e) => setF({ ...f, action: e.target.value, result: '' })} rows={7} /></label>
            <p className="mute">통화가 끝나고 오른쪽 [유형 · 요약] 탭에서 "CCAP에 반영"을 누르면 이 칸들이 채워집니다. 처리내용에는 처리 내용과 상담 결과가 함께 들어갑니다.</p>
          </div>
        </section>
        <iframe ref={ifr} title="WiseN AI Assist" src={src} style={{ width: w }} />
      </div>
    </div>
  )
}
