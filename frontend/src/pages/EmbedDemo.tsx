import { useEffect, useRef, useState } from 'react'

declare global { interface Window { WisenDock?: { init: (o: any) => any; openWindow: () => boolean; closeWindow: () => void; width: () => number } } }

/**
 * CCAP 연동 모형: 이 페이지가 CCAP 역할을 하고, CCAP 에 넣을 스크립트(/wisen-dock.js)를 그대로 불러 AI Assist 를 붙인다.
 * - 패널 폭은 화면 폭 비율(기본 26%, 380~640px). 경계를 끌면 CCAP 본문이 함께 줄고 늘며, 비율을 기억한다.
 * - [새 창으로 분리]: 별도 창이 CCAP 창 오른쪽에 자석처럼 붙어 따라다닌다.
 * - "CCAP 메시지 수신 끄기": CCAP 가 반영 메시지를 받지 못하는 경우(복사 아이콘 사용)를 시험한다.
 */
export default function EmbedDemo() {
  const [f, setF] = useState({ type: '', inquiry: '', action: '' }), [hl, setHl] = useState(false)
  const [recv, setRecv] = useState(true), [win, setWin] = useState(false), [w, setW] = useState(0)
  const recvRef = useRef(recv); recvRef.current = recv
  const mockRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const s = document.createElement('script'); s.src = '/wisen-dock.js'
    s.onload = () => window.WisenDock?.init({
      src: '/embed', target: mockRef.current,
      onFill: (d: any) => {
        if (!recvRef.current) return null
        const t = d.consultType
        setF({ type: t ? `${t.code} ${t.large} > ${t.middle} > ${t.small}` : '', inquiry: d.inquiry || '', action: [d.action, d.result].filter(Boolean).join('\n') })
        setHl(true); setTimeout(() => setHl(false), 1200); return true
      },
    })
    document.body.appendChild(s)
    const t = setInterval(() => setW(window.WisenDock?.width() || 0), 400)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="edemo2" ref={mockRef}>
      <div className="edemoBar"><b>CCAP 연동 모형</b>
        <span className="mute">이 화면이 CCAP 역할을 하고, 오른쪽 AI Assist 는 CCAP 에 넣을 스크립트(wisen-dock.js)로 붙였습니다. 경계(초록 막대)를 끌어 보세요.</span>
        <span className="badge">AI Assist 폭 {w}px · 화면의 {window.innerWidth ? Math.round(100 * w / window.innerWidth) : 0}%</span>
        {win ? <button className="sm" onClick={() => { window.WisenDock?.closeWindow(); setWin(false) }}>패널로 돌아오기</button>
          : <button className="sm" onClick={() => setWin(!!window.WisenDock?.openWindow())}>새 창으로 분리 (자석)</button>}
        <label><input type="checkbox" checked={!recv} onChange={(e) => setRecv(!e.target.checked)} /> CCAP 메시지 수신 끄기</label></div>
      <section className="mock" aria-label="CCAP 모형">
        <div className="mockH">상담 앱 (CCAP 모형) <span>고객정보 · 상담이력 영역은 생략</span></div>
        <div className={'mockF' + (hl ? ' hl' : '')}>
          <label>상담유형<input readOnly value={f.type} placeholder="선택" /></label>
          <label>문의내용<textarea value={f.inquiry} onChange={(e) => setF({ ...f, inquiry: e.target.value })} rows={4} /></label>
          <label>처리내용<textarea value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} rows={7} /></label>
          <p className="mute">통화가 끝나고 AI Assist [유형 · 요약] 탭에서 "CCAP에 반영"을 누르면 이 칸들이 채워집니다. 처리내용에는 처리 내용과 상담 결과가 함께 들어갑니다.</p>
        </div>
      </section>
    </div>
  )
}
