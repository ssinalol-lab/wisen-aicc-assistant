import { Ic } from './Ic'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { useCall } from '../lib/session'
import { addDockScript, embedDemoUrl, embedSrc } from '../offline/env'

type Dock = { init: (o: any) => any; open: () => boolean; close: () => void; destroy: () => void; call: (id: string) => void; active: () => boolean }
const dock = () => (window as any).WisenDock as Dock | undefined

/** CCAP 에 넣을 /wisen-dock.js 를 그대로 불러 온다(한 번만) */
function loadDock(): Promise<Dock> {
  if (dock()) return Promise.resolve(dock()!)
  return new Promise((ok, no) => {
    addDockScript(() => (dock() ? ok(dock()!) : no(new Error('wisen-dock.js 를 불러오지 못했습니다'))), () => no(new Error('wisen-dock.js 를 불러오지 못했습니다')))
  })
}

/** 지금 로그인한 사용자로 AI Assist 창용 일회용 SSO 티켓을 받는다 */
export const ssoTicket = () => api<{ ticket: string }>('/auth/sso-ticket', { method: 'POST' }).then((r) => r.ticket)

/**
 * 통합어드민 상단의 [AI Assist] 버튼. CCAP 에서 여는 AI Assist 창(/embed)을 이 화면에서 바로 열어 본다.
 * 고객사 12/18 답변: iFrame 은 본사 보안정책상 쓸 수 없어, SSO 기반 URL 호출로 별도 창을 연다(재로그인 없음).
 * - 새 창(자석 · SSO): 이 브라우저 창 오른쪽에 붙어 따라다닌다
 * - CCAP 연동 모형: /embed/demo 를 새 탭으로
 * 상담지원 화면에서 통화를 진행 중이면 AI Assist 가 그 통화를 따라간다.
 */
export function AssistButton({ say }: { say?: (m: string) => void }) {
  const [menu, setMenu] = useState(false), [on, setOn] = useState(false)
  const callId = useCall((s) => s.snap?.callId), box = useRef<HTMLSpanElement>(null)
  useEffect(() => { loadDock().catch(() => {}) }, []) // 버튼을 누른 순간 창을 열어야 팝업이 막히지 않아 미리 불러 둔다
  useEffect(() => { if (on && callId) dock()?.call(callId) }, [callId, on])
  useEffect(() => {
    if (!menu) return
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [menu])
  useEffect(() => () => dock()?.destroy(), [])
  const open = () => {
    setMenu(false)
    const d = dock(); if (!d) { say?.('wisen-dock.js 를 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요'); return }
    d.init({ src: embedSrc(true), callId: callId || undefined, sso: ssoTicket, onClose: () => setOn(false) })
    if (!d.open()) { say?.('팝업이 차단되었습니다. 주소창 오른쪽에서 팝업을 허용해 주세요.'); return }
    setOn(true)
  }
  return (
    <span className="asB" ref={box}>
      <button className={'area tIc' + (on ? ' on' : '')} aria-expanded={menu} onClick={() => setMenu(!menu)} aria-label={'AI Assist 창' + (on ? ' (열림)' : '')} title="AI Assist 창 · CCAP 에서 여는 창(SSO)을 엽니다"><Ic n="win" /></button>
      {menu && <div className="asM" role="menu">
        <button role="menuitem" onClick={open}><b>새 창으로 열기 (자석 · SSO)</b><small>CCAP 에서 여는 모습 그대로. 이 창 오른쪽에 붙어, 창을 옮기거나 크기를 바꾸면 따라옵니다</small></button>
        <button role="menuitem" onClick={() => { setMenu(false); window.open(embedDemoUrl(), '_blank') }}><b>CCAP 연동 모형</b><small>상담 앱 모형에서 AI Assist 창을 열고 반영·복사까지 시험하는 새 탭</small></button>
        {on && <button role="menuitem" className="x" onClick={() => { setMenu(false); dock()?.close(); setOn(false) }}><b>AI Assist 창 닫기</b></button>}
      </div>}
    </span>
  )
}
