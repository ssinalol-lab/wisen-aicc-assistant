import { useEffect, useRef, useState } from 'react'
import { useCall } from '../lib/session'
import { OFFLINE, addDockScript, embedDemoUrl, embedSrc } from '../offline/env'

type Dock = { init: (o: any) => any; openWindow: () => boolean; closeWindow: () => void; destroy: () => void; call: (id: string) => void; active: () => boolean }
const dock = () => (window as any).WisenDock as Dock | undefined

/** CCAP 에 넣을 /wisen-dock.js 를 그대로 불러 온다(한 번만) */
function loadDock(): Promise<Dock> {
  if (dock()) return Promise.resolve(dock()!)
  return new Promise((ok, no) => {
    addDockScript(() => (dock() ? ok(dock()!) : no(new Error('wisen-dock.js 를 불러오지 못했습니다'))), () => no(new Error('wisen-dock.js 를 불러오지 못했습니다')))
  })
}

/**
 * 통합어드민 상단의 [AI Assist] 버튼. CCAP 에 들어갈 iframe 화면(/embed)을 이 화면에서 바로 열어 본다.
 * - 오른쪽 패널: 경계를 끌면 어드민 화면과 함께 폭이 조절된다(CCAP 와 같은 스크립트)
 * - 새 창(자석): 이 브라우저 창 오른쪽에 붙어 따라다닌다
 * - CCAP 연동 모형: /embed/demo 를 새 탭으로
 * 상담지원 화면에서 통화를 진행 중이면 AI Assist 가 그 통화를 따라간다.
 */
export function AssistButton({ say }: { say?: (m: string) => void }) {
  const [menu, setMenu] = useState(false), [mode, setMode] = useState<'' | 'panel' | 'window'>('')
  const callId = useCall((s) => s.snap?.callId), box = useRef<HTMLSpanElement>(null)
  // 단독 HTML 데모는 iFrame 이 자기 시연 통화를 돌린다 (파일끼리는 통화 상태를 나눌 수 없음)
  useEffect(() => { if (mode && callId && !OFFLINE) dock()?.call(callId) }, [callId, mode])
  useEffect(() => {
    if (!menu) return
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [menu])
  useEffect(() => () => dock()?.destroy(), [])
  const open = async (m: 'panel' | 'window') => {
    setMenu(false)
    try {
      const d = await loadDock(); if (d.active()) d.destroy()
      d.init({ src: embedSrc(), target: document.getElementById('root'), callId: OFFLINE ? undefined : callId || undefined, mode: m === 'panel' ? 'iframe' : 'none' })
      if (m === 'window' && !d.openWindow()) { d.destroy(); say?.('팝업이 차단되었습니다. 주소창 오른쪽에서 팝업을 허용해 주세요.'); setMode(''); return }
      setMode(m)
    } catch (e: any) { say?.(e.message) }
  }
  const close = () => { dock()?.destroy(); setMode('') }
  return (
    <span className="asB" ref={box}>
      <button className={'area' + (mode ? ' on' : '')} aria-expanded={menu} onClick={() => setMenu(!menu)} title="CCAP 에 들어갈 AI Assist 화면(iFrame)을 엽니다">AI Assist{mode ? ' ●' : ''}</button>
      {menu && <div className="asM" role="menu">
        <button role="menuitem" onClick={() => open('panel')}><b>오른쪽 패널로 열기</b><small>CCAP 에 붙는 모습 그대로. 경계를 끌면 이 화면과 함께 폭이 조절됩니다</small></button>
        <button role="menuitem" onClick={() => open('window')}><b>새 창으로 열기 (자석)</b><small>이 창 오른쪽에 붙어, 창을 옮기거나 크기를 바꾸면 따라옵니다</small></button>
        <button role="menuitem" onClick={() => { setMenu(false); window.open(embedDemoUrl(), '_blank') }}><b>CCAP 연동 모형</b><small>상담 앱 모형에 반영·복사까지 시험하는 새 탭</small></button>
        {mode && <button role="menuitem" className="x" onClick={() => { setMenu(false); close() }}><b>AI Assist 닫기</b></button>}
      </div>}
    </span>
  )
}
