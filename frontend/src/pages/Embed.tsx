import { AssistTabs, NbaList, QuickRows } from '../components/Assist'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAiBusy } from '../lib/busy'
import { api, currentUserId, userKey } from '../lib/api'
import { useCall } from '../lib/session'
import { useCallStream } from '../lib/stomp'
import type { Me, Snapshot } from '../lib/types'
import { ClsBox, CopyBtn, EMO, KmsSearch, RecList, SummaryEditor, TranscriptView, VR } from './Console'

/**
 * CCAP(고객사 상담 앱) 옆에 별도 창으로 여는 AI Assist 화면. 폭 400~560px 기준.
 * 고객사 12/18 답변: iFrame 은 본사 보안정책상 쓸 수 없고, SSO 기반 URL 호출(재로그인 없이)만 허용 → CCAP 메뉴에서 이 주소를 새 창으로 연다.
 *
 * 주소: /embed?callId=…&user=…&origin=https://ccap.ezwel.com
 *  - callId 가 있으면 그 통화를 따라가고(운영: CTI 통화 연결 이벤트로 CCAP 가 넘김), 없으면 시연 컨트롤을 보여 준다.
 *  - sso 는 CCAP 가 넘기는 일회용 SSO 토큰(운영: SAML 2.0 + AD). 시연에서는 user(사번)로 대신한다.
 *  - origin 은 postMessage 대상(CCAP 주소). 없으면 시연용으로 '*'.
 *
 * CCAP ↔ AI Assist 창 메시지 (postMessage, window.opener)
 *  - CCAP → 창  {type:'wisen:call', callId}            통화 전환
 *  - 창 → CCAP  {type:'wisen:ccap-fill', callId, consultType:{code,large,middle,small}, inquiry, action, result}
 *  - CCAP → 창  {type:'wisen:ccap-fill:ack', ok:true}   반영 완료 (1.5초 안에 없으면 복사 버튼 안내)
 */
let ssoOn = false
const setSso = (v: boolean) => { ssoOn = v }

export default function Embed() {
  const qs = new URLSearchParams(window.location.search)
  const o0 = qs.get('origin'), target = !o0 || o0 === 'null' || o0.startsWith('file:') ? '*' : o0 // file:// 로 열면 origin 이 'null'
  const [ready, setReady] = useState(false)
  const [ssoErr, setSsoErr] = useState('')
  useEffect(() => {
    const t = qs.get('sso'), u = qs.get('user')
    // SSO 티켓이 있으면 사용자로 바꿔 재로그인 없이 시작한다 (주소창에서 티켓은 지운다)
    if (t) api<{ userId: string }>('/auth/sso', { method: 'POST', json: { ticket: t } })
      .then((r) => { localStorage.setItem(userKey, r.userId); setSso(true); const q = new URLSearchParams(location.search); q.delete('sso'); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash) } catch { /* 무시 */ } setReady(true) })
      .catch((e) => setSsoErr(e.message))
    else { if (u) localStorage.setItem(userKey, u); else if (!currentUserId()) localStorage.setItem(userKey, 'A1021'); setReady(true) }
  }, []) // eslint-disable-line
  if (ssoErr) return <main className="emb"><p className="empty">SSO 로그인에 실패했습니다: {ssoErr}</p></main>
  if (!ready) return <main className="emb"><p className="empty">SSO 로그인 중…</p></main>
  return <EmbedBody target={target} fixedCall={qs.get('callId')} />
}

function EmbedBody({ target, fixedCall }: { target: string; fixedCall: string | null }) {
  const { data: me } = useQuery({ queryKey: ['me', currentUserId()], queryFn: () => api<Me>('/me') })
  const { data: scenarios } = useQuery({ queryKey: ['scenarios'], queryFn: () => api<{ id: string; title: string }[]>('/scenarios'), enabled: !fixedCall })
  const snap = useCall((s) => s.snap), partial = useCall((s) => s.partial)
  const [tab, setTab] = useState<'stt' | 'assist' | 'sum'>('assist'), [seenSum, setSeenSum] = useState(false)
  const [scn, setScn] = useState('S01'), [vr, setVr] = useState(''), [speed, setSpeed] = useState(2)
  const [toast, setToast] = useState(''), [find, setFind] = useState(false)
  const ackT = useRef<number | null>(null), toastT = useRef<number | null>(null)
  useCallStream(snap?.callId)
  const say = (m: string) => { setToast(m); if (toastT.current) clearTimeout(toastT.current); toastT.current = window.setTimeout(() => setToast(''), 2800) }

  const follow = async (callId: string) => { try { useCall.getState().load(await api<Snapshot>(`/calls/${callId}/snapshot`)) } catch (e: any) { say(e.message) } }
  const load = async (id = scn, v = vr) => { try { useCall.getState().load(await api<Snapshot>('/calls', { method: 'POST', json: { scenarioId: id, variants: v ? v.split(',') : [] } })) } catch (e: any) { say(e.message) } }
  useEffect(() => { if (!me) return; if (fixedCall) follow(fixedCall); else load() }, [me?.id]) // eslint-disable-line

  // CCAP 에서 오는 메시지: 통화 전환, 반영 완료 응답
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (target !== '*' && e.origin !== target) return
      const d = e.data || {}
      if (d.type === 'wisen:call' && d.callId) follow(d.callId)
      if (d.type === 'wisen:dock' && d.rect && window.opener) {
        // 별도 창 자석: CCAP 창 오른쪽에 붙는다. 화면에 자리가 없으면 CCAP 창 안쪽 오른쪽에 겹쳐 붙는다
        const r = d.rect, w = Math.max(360, Math.min(720, window.outerWidth || d.w))
        let x = r.x + r.w; if (x + w > r.sl + r.sw) x = Math.max(r.sl, r.x + r.w - w)
        try { window.moveTo(x, r.y); window.resizeTo(w, r.h) } catch { /* 브라우저가 막으면 그대로 둔다 */ }
      }
      if (d.type === 'wisen:ccap-fill:ack') { if (ackT.current) clearTimeout(ackT.current); ackT.current = null; say(d.ok === false ? 'CCAP 가 반영하지 못했습니다 · 복사 아이콘을 쓰세요' : 'CCAP 입력칸에 반영했습니다') }
    }
    window.addEventListener('message', on); return () => window.removeEventListener('message', on)
  }, [target]) // eslint-disable-line

  const cid = snap?.callId
  useEffect(() => { setTab('assist'); setSeenSum(false) }, [cid])
  useAiBusy(!!snap && !!snap.ended && !snap.summary) // 통화 종료 후 요약을 기다리는 동안 작업 중 포인터
  if (!snap || !me) return <main className="emb"><p className="empty">AI Assist 를 준비하는 중입니다…</p></main>

  const a = snap.analysis || {}, cls = a.classification, recs = a.recommendations || [], kw = a.keywords || []
  const words = kw.concat(snap.segments.flatMap((s) => s.terms))
  const ct = snap.summary?.consultType || (cls ? (cls.selected || cls) : null)
  const last = partial.length ? { r: partial[partial.length - 1].r, t: partial[partial.length - 1].t, p: true } : snap.segments.length ? { ...snap.segments[snap.segments.length - 1], p: false } : null
  const sumReady = !!snap.summary
  const live = snap.status === '통화 중'

  const fill = (v: { inquiry: string; action: string; result: string }) => {
    const msg = { type: 'wisen:ccap-fill', callId: snap.callId, consultType: ct ? { code: ct.code, large: ct.large, middle: ct.middle, small: ct.small } : null, ...v }
    // 별도 창으로 열면 CCAP 창(opener)으로 보낸다. 고객사 보안정책상 iFrame 은 쓰지 않는다 (12/18 답변)
    const host = window.opener && !window.opener.closed ? window.opener : window.parent !== window ? window.parent : null
    if (!host) { say('CCAP 창과 연결되어 있지 않습니다 · 복사 아이콘을 쓰세요'); return }
    host.postMessage(msg, target)
    if (ackT.current) clearTimeout(ackT.current)
    ackT.current = window.setTimeout(() => { ackT.current = null; say('CCAP 응답이 없습니다 · 항목 옆 복사 아이콘으로 붙여넣으세요') }, 1500)
  }
  const play = async () => {
    try {
      if (snap.playing) { await api(`/calls/${snap.callId}:pause`, { method: 'POST' }); return }
      if (snap.ended || snap.position >= snap.scriptLength) { await load(); return }
      await api(`/calls/${snap.callId}:play`, { method: 'POST', json: { speed } })
    } catch (e: any) { say(e.message) }
  }

  return (
    <main className="emb">
      {!fixedCall && <div className="ebar" aria-label="시연 컨트롤">
        <select aria-label="시연 시나리오" value={scn} onChange={(e) => { setScn(e.target.value); load(e.target.value) }}>{(scenarios || []).filter((s) => s.id !== 'NEW').map((s) => <option key={s.id} value={s.id}>{s.id} · {s.title}</option>)}</select>
        <select aria-label="시연 응대 품질" value={vr} onChange={(e) => { setVr(e.target.value); load(scn, e.target.value) }}>{VR.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <select aria-label="재생 속도" value={speed} onChange={(e) => setSpeed(+e.target.value)}>{[1, 2, 4, 0].map((x) => <option key={x} value={x}>{x ? x + 'x' : '즉시'}</option>)}</select>
        <button className="pri sm" onClick={play}>{snap.playing ? '일시정지' : '재생'}</button>
        <button className="sm bad" onClick={() => api(`/calls/${snap.callId}:end`, { method: 'POST' }).catch((e) => say(e.message))}>종료</button>
      </div>}
      <div className="etk" aria-live="polite">
        <span className={'badge ' + (live ? 'live' : snap.ended ? 'g dot' : '')}>{snap.status}</span>
        {ssoOn && <span className="badge sso" title="CCAP 로그인 사용자로 SSO 연동 (재로그인 없음)">SSO · {me.name}</span>}
        {last ? <span className="tx"><b className={last.r}>{last.r === 'c' ? '고객' : '상담사'}</b>{last.p && <i>인식 중</i>}{last.t || '…'}</span> : <span className="tx mute">통화가 시작되면 최근 발화가 여기에 보입니다</span>}
      </div>
      <div className="etabs" role="tablist" aria-label="AI Assist">
        <button role="tab" aria-selected={tab === 'stt'} onClick={() => setTab('stt')}>STT 대화록<small>{snap.segments.length}</small></button>
        <button role="tab" aria-selected={tab === 'assist'} onClick={() => setTab('assist')}>TA · 추천{recs.length + (a.faq?.length || 0) + (a.scripts?.length || 0) > 0 && <b>{recs.length + (a.faq?.length || 0) + (a.scripts?.length || 0)}</b>}</button>
        <button role="tab" aria-selected={tab === 'sum'} onClick={() => { setTab('sum'); setSeenSum(true) }} className={sumReady && !seenSum && tab !== 'sum' ? 'fresh' : ''}>유형 · 요약{sumReady ? (!seenSum && tab !== 'sum' ? <small className="nw">완료</small> : null) : snap.ended ? <small className="ing">요약 중</small> : null}</button>
      </div>

      {tab === 'stt' && <section className="epane"><TranscriptView snap={snap} partial={partial} /></section>}

      {tab === 'assist' && <section className="epane scrollY">
        <div className="eta">
          <div><span className="k">키워드</span>{kw.length ? kw.map((k) => <span key={k} className="chip"># {k}</span>) : <span className="mute">분석 중</span>}</div>
          <div><span className="k">의도</span>{a.ta?.intents?.length ? a.ta.intents.map((x) => <span key={x} className="chip">{x}</span>) : <span className="mute">분석 중</span>}
            {a.ta && <span className={'emo ' + a.ta.emotion} style={{ marginLeft: 'auto' }}><i />{EMO[a.ta.emotion]}</span>}</div>
          {a.nextAction && <div className="nba1"><span className="tag">지금 안내</span>{a.nextAction.text}</div>}
        </div>
        {(a.nba?.length || 0) > 0 && <div className="enba"><h4>다음 할 일 <small className="mute">유형별 룰</small></h4><NbaList nba={a.nba || []} callId={snap.callId} compact /></div>}
        <div className="erecs"><AssistTabs a={a} callId={snap.callId} say={say} docs={<div className="recs"><RecList recs={recs} callId={snap.callId} words={words} say={say} typeCode={cls?.selected?.code || cls?.code} mid={<QuickRows a={a} callId={snap.callId} say={say} />} /></div>} /></div>
        <details className="esrch" open={find} onToggle={(e) => setFind((e.currentTarget as HTMLDetailsElement).open)}><summary>지식 검색</summary>{find && <KmsSearch code={cls?.code} />}</details>
      </section>}

      {tab === 'sum' && <section className="epane scrollY">
        <div className="ecls">
          <h4>상담유형 {ct && <CopyBtn text={`${ct.code} ${ct.large} > ${ct.middle} > ${ct.small}`} what="상담유형" say={say} />}</h4>
          {cls ? <ClsBox cls={cls} kw={kw} callId={snap.callId} say={say} /> : <p className="empty">고객 발화가 들어오면 상담유형 후보를 보여줍니다.</p>}
        </div>
        <div className="esum">
          <h4>AI Summary {snap.summary && <span className={'badge ' + (snap.summary.confirmed ? 'g dot' : 'w dot')}>{snap.summary.confirmed ? '확정' : '초안'}</span>}</h4>
          {snap.summary ? <div className="sum"><SummaryEditor snap={snap} say={say} copy onFill={fill} /></div>
            : <p className="empty">{snap.ended ? 'AI 가 요약하는 중입니다…' : '통화가 끝나면 문의·처리·결과를 요약합니다.'}</p>}
        </div>
      </section>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  )
}
