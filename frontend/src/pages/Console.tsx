import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api, ms, currentUserId } from '../lib/api'
import { useCall } from '../lib/session'
import { useCallStream } from '../lib/stomp'
import type { Me, Rec, Snapshot } from '../lib/types'
import { Mark, Utter } from '../components/Hl'
import { DocBadges, StatusBadge } from '../components/Badges'
import { HSplitter, Splitter } from '../components/Split'

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function Console({ me }: { me: Me }) {
  const conRef = useRef<HTMLElement>(null), colRRef = useRef<HTMLElement>(null), sumRef = useRef<HTMLDivElement>(null)
  const { data: scenarios } = useQuery({ queryKey: ['scenarios'], queryFn: () => api<{ id: string; title: string }[]>('/scenarios') })
  const snap = useCall((s) => s.snap), partial = useCall((s) => s.partial), log = useCall((s) => s.log)
  const [scn, setScn] = useState('S01'), [speed, setSpeed] = useState(2)
  const [tab, setTab] = useState<'k' | 't' | 'a'>('k'), [dlg, setDlg] = useState<null | 'paste' | 'ccap' | 'spec'>(null)
  const [toast, setToast] = useState(''), [clock, setClock] = useState(0), [txOpen, setTxOpen] = useState(false)
  const nav = useNavigate()
  useCallStream(snap?.callId)

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400) }
  const run = async (f: () => Promise<unknown>) => { try { await f() } catch (e: any) { say(e.message) } }

  const load = async (id: string) => {
    const s = await api<Snapshot>('/calls', { method: 'POST', json: { scenarioId: id } })
    useCall.getState().load(s); useCall.getState().addLog(`시나리오 선택: ${id} ${s.title}`)
  }
  useEffect(() => { if (!snap || snap.agentName !== me.name) run(() => load(scn)) }, [me.id]) // eslint-disable-line

  useEffect(() => {
    if (!snap?.startedAt || snap.ended) return
    const t = setInterval(() => setClock((Date.now() - snap.startedAt) / 1000), 250)
    return () => clearInterval(t)
  }, [snap?.startedAt, snap?.ended])

  if (!snap) return <p className="empty" style={{ padding: 20 }}>통화를 준비하는 중입니다…</p>
  const a = snap.analysis || {}, cls = a.classification, recs = a.recommendations || []
  const kw = a.keywords || []
  const qWords = kw.concat(snap.segments.flatMap((s) => s.terms))
  const id = snap.callId

  const play = () => run(async () => {
    if (snap.playing) { await api(`/calls/${id}:pause`, { method: 'POST' }); return }
    if (snap.ended || snap.position >= snap.scriptLength) { await load(scn) ; return }
    await api(`/calls/${id}:play`, { method: 'POST', json: { speed } }); useCall.getState().addLog('재생 시작')
  })

  const live = snap.status === '통화 중'
  const shown = snap.ended ? clock : snap.startedAt ? clock : 0
  const steps = a.nextAction?.steps || []
  const last = snap.segments[snap.segments.length - 1]

  return (
    <main id="wcon" ref={conRef}>
      <section className="wbar" aria-label="실시간 통화">
        <div className="live"><span className={'badge ' + (live ? 'live' : snap.ended ? 'g dot' : '')}>{snap.status}</span><span className="clock">{fmt(shown)}</span></div>
        <div className={'wave' + (snap.playing ? ' on' : '')} aria-hidden="true">{WAVE.map((h, i) => <i key={i} style={{ height: h, animationDelay: `${(i % 9) * 90}ms` }} className={i < (snap.scriptLength ? Math.round(WAVE.length * snap.position / snap.scriptLength) : 0) ? 'p' : ''} />)}</div>
        <span className="vr" />
        <dl className="info">
          <div><dt>Call ID</dt><dd>{id}</dd></div>
          <div><dt>인입</dt><dd>1588-**** · {cls?.large || '일반상담'}</dd></div>
          <div><dt>고객</dt><dd>{snap.customer}</dd></div>
          <div><dt>마스킹</dt><dd>{a.maskTotal || 0}건</dd></div>
        </dl>
        <span className="sp" />
        <label className="scn"><span>시나리오</span>
          <select aria-label="시연 시나리오" value={scn} onChange={(e) => { setScn(e.target.value); run(() => load(e.target.value)) }}>
            {(scenarios || []).map((s) => <option key={s.id} value={s.id}>{s.id === 'NEW' ? '' : s.id + ' · '}{s.title}</option>)}
          </select></label>
        <div className="ctl">
          <button className="pri" onClick={play}>{snap.playing ? '일시정지' : '재생'}</button>
          <button onClick={() => run(() => api(`/calls/${id}:step`, { method: 'POST' }))} disabled={snap.playing}>한 줄</button>
          <button className="bad" onClick={() => run(() => api(`/calls/${id}:end`, { method: 'POST' }))}>통화 종료</button>
          <button onClick={() => run(() => load(scn))}>초기화</button>
        </div>
        <div className="seg" role="group" aria-label="재생 속도">{[[1, '1x'], [2, '2x'], [4, '4x'], [0, '즉시']].map(([v, n]) => <button key={v} aria-pressed={speed === v} onClick={() => setSpeed(+v)}>{n}</button>)}</div>
      </section>

      <section className="wtick" aria-label="STT 전사">
        <div className="tk" aria-live="polite">{last ? <><b className={last.r}>{last.r === 'c' ? '고객' : '상담사'}</b><span className="at">{last.at}</span><Utter t={last.t} terms={last.terms} /></> : partial ? <><b className={partial.r}>{partial.r === 'c' ? '고객' : '상담사'}</b><span className="mute">{partial.t}…</span></> : <span className="mute">통화가 연결되면 WiseN STT 서버에서 화자별 전사가 실시간으로 들어옵니다. 시연에서는 시나리오 재생으로 대신합니다.</span>}</div>
        <span className="mute src">STT: {snap.source}</span>
        <button className="soft sm" aria-expanded={txOpen} aria-controls="wtxD" onClick={() => setTxOpen(!txOpen)}>{txOpen ? 'STT 전사 닫기' : 'STT 전사 열기'} <b>{snap.segments.length}줄</b></button>
      </section>
      {txOpen && <section className="wtxD" id="wtxD">
        <div className="card"><h2 className="c-bad">실시간 전사 <span className="sub">고객·상담사 화자 분리</span>{live && <span className="badge live">LIVE</span>}<span className="r">업무용어 밑줄 · 개인정보 가림 · {snap.segments.length}줄</span></h2>
          <TranscriptView snap={snap} partial={partial} /></div>
        <InputCard snap={snap} onPaste={() => setDlg('paste')} onSpec={() => setDlg('spec')} say={say} />
      </section>}

      <div className="wcols">
        <section className="wcol" id="wL">
          <div className="card">
            <h2 className="ai">TA 분석 · 상담유형 분류 <span className="r">{a.timing ? 'TA ' + ms(a.timing.taMs) : ''}</span></h2>
            {cls ? <div className="cls">
              <div className="path">{cls.large}<em>›</em>{cls.middle}<em>›</em>{cls.small}</div>
              <div className="cf"><span>{cls.code}</span><div className="bar6"><i style={{ width: `${cls.confidence}%` }} /></div><b>{cls.confidence}%</b></div>
              {cls.alt && <div className="ta2">2순위 {cls.alt.large} › {cls.alt.middle} › {cls.alt.small} · {cls.alt.confidence}%</div>}
              {kw.length > 0 && <div className="kws">{kw.map((k) => <span key={k} className="chip"># {k}</span>)}</div>}
            </div> : <p className="empty">고객 발화가 들어오면 발주사 상담유형 코드로 분류하고 키워드·감정·의도를 분석합니다.</p>}
            {a.ta && <dl className="taR">
              <dt>고객 감정</dt><dd><span className={'emo ' + a.ta.emotion}><i />{EMO[a.ta.emotion]}</span>{a.ta.negCount > 0 && a.ta.emotion !== 'neg' && <span className="mute" style={{ fontSize: 12.5 }}> · 통화 중 불만 {a.ta.negCount}회 → 해소</span>}
                <div className="emoT" aria-label="고객 발화별 감정 흐름">{a.ta.trend.map((x, i) => <i key={i} className={x} title={EMO[x]} />)}</div></dd>
              {a.ta.fromStt && <><dt /><dd className="mute" style={{ fontSize: 12 }}>감정값: Contact Lens 제공</dd></>}
              <dt>문의 의도</dt><dd>{a.ta.intents.length ? a.ta.intents.map((x) => <span key={x} className="chip">{x}</span>) : <span className="mute">분석 중</span>}</dd>
            </dl>}
          </div>
          <div className="card grow">
            <div className="ptabs" role="tablist">
              <button role="tab" aria-selected={tab === 'k'} onClick={() => setTab('k')}>KMS 검색</button>
              <button role="tab" aria-selected={tab === 't'} onClick={() => setTab('t')}>응답시간</button>
              <button role="tab" aria-selected={tab === 'a'} onClick={() => setTab('a')}>처리 이력</button>
            </div>
            {tab === 'k' && <KmsSearch code={cls?.code} />}
            {tab === 't' && <div className="scroll">{snap.timings.length ? <>
              <p className="mute" style={{ fontSize: 12.5, margin: '0 0 6px' }}>{teleSum(snap.timings)}</p>
              {snap.timings.slice(-10).map((r, i) => {
                const max = Math.max(...snap.timings.slice(-10).map((x) => Math.max(x.v, x.g)))
                return <div className="tl" key={i}><span>{r.k}</span><span className={'ms ' + (r.v <= r.g ? 'g' : 'b')}>{ms(r.v)}</span><span className="bar"><i style={{ width: `${Math.max(.4, 100 * r.v / max)}%` }} /><span className="tgt" style={{ left: `${100 * r.g / max}%` }} /></span></div>
              })}</> : <p className="empty">분석할 때마다 처리시간이 쌓입니다. 세로선이 목표(분류·추천 3초, 요약 5초)입니다.</p>}
              <p className="note">WiseN 서버(Spring Boot) 구간별 실측값입니다. BMT 당일에는 WiseN AICC(STT·sLLM) 구간별 지연이 같은 자리에 표시됩니다.</p></div>}
            {tab === 'a' && <div className="scroll"><div id="audit">{log.length ? log.map((x, i) => <div key={i}>{x}</div>) : <p className="empty">아직 없음</p>}</div></div>}
          </div>
        </section>

        <Splitter target={conRef} cssVar="--wL" side="l" def={360} min={260} max={560} storageKey="wisen-cols-conL3" label="왼쪽 열 너비 조절" />

        <section className="wcol" id="wC">
          <div className="card grow">
            <h2 className="ai">Agent Assist · 추천 지식 <span className="sub">근거 문단 포함</span><span className="r">{a.timing ? ms(a.timing.assistMs) : ''}</span></h2>
            <div className="scroll recs">
              {recs.length ? recs.map((r, i) => <RecCard key={r.n} r={r} top={i === 0} callId={id} words={qWords} say={say} />) : <p className="empty">대화 흐름에 맞춰 KMS 지식과 근거 문단을 추천합니다.</p>}
              {a.similar?.length ? <details className="more"><summary>같은 유형의 다른 지식 {a.similar.length}건</summary>
                <ul className="sim">{a.similar.map((d) => <li key={d.n}><b>#{d.n}</b> {d.title}</li>)}</ul></details> : null}
            </div>
          </div>
          <div className="card">
            <h2 className="ai">다음 할 일 · 처리 절차 <span className="r">{(a as any).engine && <span className={'badge ' + (Object.values((a as any).engine).some((x: any) => x?.status === 'fallback') ? 'w' : 'g')} title="WiseN AI 엔진 서버 응답 상태">AI 엔진 {['ta', 'recommend', 'answer'].map((k) => (a as any).engine[k]?.status).filter(Boolean).join('·')}</span>} {a.nextAction ? `근거 KMS #${a.nextAction.sourceKmsNo}` : ''}</span></h2>
            {a.nextAction ? <>
              <div className="nba"><span className="tag">{(a.nextAction as any).answer ? '추천 답변' : '지금 안내'}</span><p>{a.nextAction.text}</p></div>
              {steps.length > 0 && <ol className="steps" style={{ gridTemplateColumns: `repeat(${Math.min(steps.length, 4)},minmax(0,1fr))` }}>{steps.map((s, i) => <li key={i} className={i === 0 ? 'now' : ''}><i>{i + 1}</i><span>{s}</span></li>)}</ol>}
            </> : <p className="empty">추천 지식이 정해지면 단계별 처리 절차를 보여줍니다.</p>}
          </div>
        </section>

        <Splitter target={conRef} cssVar="--wR" side="r" def={480} min={340} max={900} storageKey="wisen-cols-conR3" measure={colRRef} label="오른쪽 열 너비 조절" />

        <section className="wcol" id="wR" ref={colRRef}>
          <div className="card sumc" ref={sumRef}>
            <h2 className="ai">AI Summary<span className="r">{snap.summary ? <>{snap.summary.confirmed ? <span className="badge g dot">확정</span> : <span className="badge w dot">초안</span>} {ms(snap.summary.ms)} · {snap.summary.by === 'sllm' ? 'WiseN sLLM' : '규칙 엔진'}</> : live ? <span className="badge w dot">통화 중</span> : ''}</span></h2>
            <div className="scroll sum">{snap.summary ? <SummaryEditor snap={snap} onCcap={() => setDlg('ccap')} say={say} /> : <p className="empty">통화 종료 시 문의·처리·결과를 정형 포맷으로 요약합니다.</p>}</div>
          </div>
          <HSplitter target={colRRef} cssVar="--sumH" measure={sumRef} def={null} min={160} max={() => (colRRef.current?.clientHeight || 900) - 120} storageKey="wisen-sumH" label="AI Summary 높이 조절" />
          <div className="card grow qac">
            <h2 className="c-ok">AI QA · 필수 점검 <span className="r">{snap.qa ? <button className="ghost sm" onClick={() => nav(`/qa/${id}`)}>상세 보기 ›</button> : '루브릭 실시간'}</span></h2>
            <div className="scroll"><QaNow snap={snap} /></div>
          </div>
        </section>
      </div>

      {dlg === 'paste' && <PasteDialog callId={id} onClose={() => setDlg(null)} say={say} speed={speed} />}
      {dlg === 'ccap' && <CcapDialog callId={id} onClose={() => setDlg(null)} />}
      {dlg === 'spec' && <SpecDialog onClose={() => setDlg(null)} />}
      {toast && <div className="toast">{toast}</div>}
    </main>
  )
}

const EMO: Record<string, string> = { neg: '불만·불편', pos: '긍정·해소', neu: '중립' }
function teleSum(t: { k: string; v: number; g: number }[]) {
  const by = (re: RegExp) => t.filter((x) => re.test(x.k)).map((x) => x.v)
  const p = (a: number[]) => a.length ? ms(a.reduce((s, x) => s + x, 0) / a.length) : '-'
  const ok = t.filter((x) => x.v <= x.g).length
  return `분류 평균 ${p(by(/분류/))} · 추천 평균 ${p(by(/추천/))}${by(/요약/).length ? ` · 요약 ${p(by(/요약/))}` : ''} · 목표 이내 ${ok}/${t.length}건`
}

const WAVE = Array.from({ length: 64 }, (_, i) => Math.round(5 + Math.abs(Math.sin(i * 0.71) * Math.cos(i * 0.23)) * 26))

function TranscriptView({ snap, partial }: { snap: Snapshot; partial: { r: string; t: string } | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.scrollTo({ top: 1e9, behavior: 'smooth' }) }, [snap.segments.length, partial])
  const who = (r: string) => (r === 'c' ? '고객' : '상담사' + (snap.agentName ? ' ' + snap.agentName : ''))
  return (
    <div className="scroll chat" ref={ref}>
      {snap.segments.length === 0 && !partial && <p className="empty">재생을 시작하면 고객·상담사 화자별 전사가 실시간으로 표시됩니다. 업무용어는 밑줄, 개인정보는 가려서 보여줍니다.</p>}
      {snap.segments.map((l) => <div key={l.idx} className={'m ' + l.r}><span className="av">{l.r === 'c' ? '고' : '상'}</span><div><div className="meta"><b>{who(l.r)}</b>{l.at}</div><div className="bub"><Utter t={l.t} terms={l.terms} /></div></div></div>)}
      {partial && <div className={'m typing ' + partial.r}><span className="av">{partial.r === 'c' ? '고' : '상'}</span><div><div className="meta"><b>{who(partial.r)}</b><span className="badge p">인식 중</span></div><div className="bub">{partial.t}</div></div></div>}
    </div>
  )
}

function InputCard({ snap, onPaste, onSpec, say }: { snap: Snapshot; onPaste: () => void; onSpec: () => void; say: (m: string) => void }) {
  const [role, setRole] = useState<'c' | 'a'>('c'), [text, setText] = useState(''), [speed, setSpeed] = useState(1)
  const { data: eng } = useQuery({ queryKey: ['engines'], queryFn: () => api<any>('/system/engines'), staleTime: 60_000 })
  const sttOn = eng?.stt?.mode === 'wisen'
  const send = async (f: File) => {
    const fd = new FormData(); fd.append('file', f); fd.append('speed', String(speed))
    try { const r = await fetch(`/api/v1/calls/${snap.callId}/recording`, { method: 'POST', body: fd, headers: { 'X-User-Id': currentUserId() } }); if (!r.ok) throw new Error((await r.json()).message || r.statusText) } catch (er: any) { say(er.message) }
  }
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); if (!text.trim()) return
    try { await api(`/calls/${snap.callId}/utterance`, { method: 'POST', json: { r: role, t: text } }); setText(''); setRole(role === 'c' ? 'a' : 'c') } catch (er: any) { say(er.message) }
  }
  return (
    <div className="card">
      <h2>상담 입력 <span className="r">STT: {snap.source}</span></h2>
      <form className="inp2" onSubmit={add}>
        <div className="seg" role="group" aria-label="화자"><button type="button" aria-pressed={role === 'c'} onClick={() => setRole('c')}>고객</button><button type="button" aria-pressed={role === 'a'} onClick={() => setRole('a')}>상담사</button></div>
        <div className="box"><input type="text" placeholder="발화를 입력하고 Enter" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" /><button className="soft sm">추가</button></div>
      </form>
      <div className="dz"><button type="button" className="lnk" onClick={onPaste}>전사·Contact Lens JSON 붙여넣기</button><span>·</span><button type="button" className="lnk" onClick={onSpec}>연동 규격</button></div>
      {sttOn && <form className="dz" onSubmit={(e) => e.preventDefault()} style={{ gap: 8, alignItems: 'center' }}>
        <span className="mute" style={{ fontSize: 12.5 }}>녹취 WAV → STT 실시간 송출</span>
        <input type="file" accept=".wav,audio/wav" style={{ fontSize: 12 }} onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = '' }} />
        <select value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-label="송출 속도">{[1, 1.5, 2].map((v) => <option key={v} value={v}>{v}배속</option>)}</select>
        {(snap as any).recording?.state === 'streaming' && <><span className="badge p">송출 {Math.round((snap as any).recording.position)}/{Math.round((snap as any).recording.seconds)}초</span><button type="button" className="sm" onClick={() => api(`/calls/${snap.callId}/recording:stop`, { method: 'POST' })}>중지</button></>}
      </form>}
    </div>
  )
}

function KmsSearch({ code }: { code?: string }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<{ items: Rec[]; tokens: string[]; ms: number } | null>(null)
  const { data: same } = useQuery({ queryKey: ['kms-by-code', code], queryFn: () => api<Rec[]>(`/kms?code=${code}`), enabled: !!code })
  useEffect(() => {
    if (!q.trim()) { setRes(null); return }
    const t = setTimeout(() => api(`/kms/search?q=${encodeURIComponent(q)}&topK=6`).then(setRes), 200)
    return () => clearTimeout(t)
  }, [q])
  return (
    <div className="scroll">
      <input type="text" placeholder="키워드 또는 질문 (예: 출고지연 보상)" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      <ul className="kr">
        {res ? <>
          <li className="mute" style={{ border: 0 }}>{res.items.length}건 · {ms(res.ms)}</li>
          {res.items.map((d) => <li key={d.n}><div className="t">#{d.n} {d.title} <span className="mute">적합도 {d.score}</span></div><div className="mute" style={{ fontSize: 12 }}>{d.path} · {d.channel}</div>
            <div style={{ fontSize: 13 }}><Mark s={d.evidence} words={res.tokens} /></div>
            <details><summary style={{ fontSize: 12.5, cursor: 'pointer' }}>답변 보기</summary><div style={{ whiteSpace: 'pre-line', fontSize: 13, marginTop: 4 }}>{d.answer.slice(0, 800)}</div></details></li>)}
        </> : same?.length ? <>
          <li className="mute" style={{ border: 0 }}>현재 상담유형 지식 {same.length}건 · 검색어를 넣으면 전체에서 찾습니다</li>
          {same.slice(0, 10).map((d) => <li key={d.n}><div className="t">#{d.n} {d.title}</div><div className="mute" style={{ fontSize: 12 }}>{d.channel}</div>
            <details><summary style={{ fontSize: 12.5, cursor: 'pointer' }}>답변 보기</summary><div style={{ whiteSpace: 'pre-line', fontSize: 13, marginTop: 4 }}>{d.answer.slice(0, 600)}</div></details></li>)}
        </> : <li className="mute" style={{ border: 0 }}>상담 중 직접 찾아볼 지식을 검색합니다. 추천 지식과 같은 색인(키워드+벡터)을 씁니다.</li>}
      </ul>
    </div>
  )
}

function RecCard({ r, top, callId, words, say }: { r: Rec; top?: boolean; callId: string; words: string[]; say: (m: string) => void }) {
  const qc = useQueryClient()
  const [fb, setFb] = useState(0), [cp, setCp] = useState('상담에 활용')
  const vote = async (v: number) => { await api(`/calls/${callId}/feedback`, { method: 'POST', json: { kmsNo: r.n, vote: v } }); setFb(v); qc.invalidateQueries({ queryKey: ['feedback'] }); useCall.getState().addLog(`피드백: KMS #${r.n} ${v > 0 ? '적합' : '부적합'}`) }
  return (
    <div className={'kc2' + (top ? ' top' : '')}>
      <div className="hd"><span className="no">#{r.n}</span><span className="tt">{r.title}</span><span className={'badge ' + (top ? 'g' : '')}>적합도 {r.score}</span></div>
      {(r.dup?.length || r.conflict || r.date) ? <div className="tags"><DocBadges d={r} /></div> : null}
      <div className="ev"><Mark s={r.evidence} words={words} /></div>
      <details><summary>원문 보기</summary><pre>{r.answer.replace(/\n{2,}/g, '\n')}</pre></details>
      <div className="ft"><span className="src">{r.path} · {r.channel}</span>
        <button className="ghost sm" onClick={() => vote(1).catch((e) => say(e.message))} aria-pressed={fb > 0}>{fb > 0 ? '적합 반영' : '적합'}</button>
        <button className="ghost sm" onClick={() => vote(-1).catch((e) => say(e.message))} aria-pressed={fb < 0}>{fb < 0 ? '부적합 반영' : '부적합'}</button>
        <button className={(top ? 'pri' : 'soft') + ' sm'} onClick={async () => { try { await navigator.clipboard.writeText(r.lead); setCp('복사됨') } catch { setCp('복사 실패') } }}>{cp}</button>
      </div>
    </div>
  )
}

function SummaryEditor({ snap, onCcap, say }: { snap: Snapshot; onCcap: () => void; say: (m: string) => void }) {
  const s = snap.summary!
  const [v, setV] = useState({ inquiry: s.inquiry, action: s.action, result: s.result })
  const [note, setNote] = useState(s.confirmed ? '확정됨' : '상담사가 고친 내용은 확정 시 수정 이력으로 남습니다.')
  useEffect(() => { setV({ inquiry: s.inquiry, action: s.action, result: s.result }) }, [s.inquiry, s.action, s.result])
  const confirm = async () => {
    try { const r = await api(`/calls/${snap.callId}/summary`, { method: 'PUT', json: v }); setNote('확정됨' + (r.agentEdited ? ' · 상담사 수정 반영' : '') + ' · CCAP 저장 대기'); useCall.getState().addLog('요약 확정') } catch (e: any) { say(e.message) }
  }
  return <>
    <label>문의 내용</label><textarea value={v.inquiry} onChange={(e) => setV({ ...v, inquiry: e.target.value })} />
    <label>처리 내용</label><textarea value={v.action} onChange={(e) => setV({ ...v, action: e.target.value })} />
    <label>상담 결과</label><textarea value={v.result} onChange={(e) => setV({ ...v, result: e.target.value })} />
    <div style={{ marginTop: 8 }}>{s.consultType && <span className="chip">{s.consultType.code} {s.consultType.small}</span>}{s.keywords.map((k) => <span key={k} className="chip">{k}</span>)}</div>
    <div className="row"><button className="pri" onClick={confirm}>확정</button><button onClick={onCcap}>CCAP 저장 미리보기</button></div>
    <p className="note">{note}</p>
  </>
}

function QaNow({ snap }: { snap: Snapshot }) {
  const q = snap.qa
  if (q) {
    const lost = q.items.filter((x) => (x.sc ?? 0) < x.w).sort((a, b) => (b.w - (b.sc ?? 0)) - (a.w - (a.sc ?? 0)))
    return <>
      <div className="qsc"><span className="big">{q.total}</span><span className={'gr ' + q.grade}>{q.grade}</span><StatusBadge s={q.status} /><span className="mute" style={{ fontSize: 12.5 }}>신뢰도 {q.conf}%</span></div>
      {lost.length ? lost.slice(0, 4).map((x) => <div key={x.id} className={'qit ' + (x.sc ? 'lo' : 'zero')}><span>{x.n}</span><span className="s">{x.sc}/{x.w}</span><span className="why">{x.why}</span></div>)
        : <p className="g" style={{ margin: '6px 0 0', fontWeight: 700 }}>모든 항목 만점입니다.</p>}
      {q.reasons.length > 0 && <p className="note">2차 검수 사유: {q.reasons.join(' · ')}</p>}
    </>
  }
  const checks = (snap.analysis?.checks || []).filter((x) => x.w > 0)
  if (!checks.length) return <p className="empty">통화가 시작되면 평가기준(루브릭) 항목을 실시간으로 점검하고, 끝나면 자동 채점해 2차 검수 여부를 판정합니다.</p>
  const st = (x: typeof checks[number]) => x.pend ? ['now', '진행 중'] : x.flag ? ['bad', '감지'] : (x.sc ?? 0) >= x.w ? ['done', '이행'] : (x.sc ?? 0) > 0 ? ['part', '부분'] : ['miss', '미이행']
  const done = checks.filter((x) => st(x)[0] === 'done').length
  return <>
    <div className="ckp"><div className="bar6 ok"><i style={{ width: `${100 * done / checks.length}%` }} /></div><b>{done} / {checks.length}</b></div>
    <ul className="ckl">
      {checks.map((x) => { const [c, n] = st(x); return <li key={x.id} className={c} title={x.why}><i />{x.n.replace(/\s*\(.*\)/, '')}<b>{n}</b></li> })}
      <li className="done"><i />개인정보 마스킹<b>{snap.analysis?.maskTotal || 0}건</b></li>
    </ul>
    <p className="note">업무 정확성 항목은 통화 종료 후 채점합니다.</p>
  </>
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onClose={onClose}><h2>{title}</h2>{children}<div className="row"><button onClick={onClose}>닫기</button></div></dialog>
}

function PasteDialog({ callId, onClose, say, speed }: { callId: string; onClose: () => void; say: (m: string) => void; speed: number }) {
  const [v, setV] = useState('')
  const example = () => setV(JSON.stringify({ Channel: 'VOICE', InstanceId: '(Amazon Connect 인스턴스 ID)', ContactId: '(Contact ID)', Segments: [
    { Transcript: { Id: 't1', ParticipantRole: 'AGENT', Content: '감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?', BeginOffsetMillis: 0, EndOffsetMillis: 3000, Sentiment: 'NEUTRAL' } },
    { Transcript: { Id: 't2', ParticipantRole: 'CUSTOMER', Content: '주문한 지 4일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?', BeginOffsetMillis: 3200, EndOffsetMillis: 7000, Sentiment: 'NEGATIVE' } },
    { Transcript: { Id: 't3', ParticipantRole: 'AGENT', Content: '불편을 드려 죄송합니다. 주문완료 후 영업일 2일이 지나 출고지연 보상 신청 대상입니다. 14일 이내 신청하시면 됩니다.', BeginOffsetMillis: 7300, EndOffsetMillis: 13000, Sentiment: 'NEUTRAL' } }] }, null, 2))
  const ok = async () => {
    try { const r = await api(`/calls/${callId}/segments:import`, { method: 'POST', json: { text: v } }); useCall.getState().addLog(`세그먼트 ${r.count}건 적재`); await api(`/calls/${callId}:play`, { method: 'POST', json: { speed } }); onClose() } catch (e: any) { say(e.message) }
  }
  return <Dialog title="전사 · STT 세그먼트 불러오기" onClose={onClose}>
    <p className="note">한 줄에 하나씩 "고객: ...", "상담사: ..." 형식의 텍스트나 Amazon Connect Contact Lens 실시간 분석 세그먼트 JSON을 넣으면 같은 분석 흐름으로 재생합니다.</p>
    <textarea style={{ width: '100%', minHeight: 220 }} value={v} onChange={(e) => setV(e.target.value)} />
    <div className="row"><button className="pri" onClick={ok}>불러와서 재생</button><button onClick={example}>Contact Lens 예시 넣기</button></div>
  </Dialog>
}

function CcapDialog({ callId, onClose }: { callId: string; onClose: () => void }) {
  const [j, setJ] = useState<string>('불러오는 중…')
  useEffect(() => { api(`/calls/${callId}/ccap-preview`).then((r) => setJ(JSON.stringify(r, null, 2))).catch((e) => setJ(e.message)) }, [callId])
  return <Dialog title="CCAP 저장 데이터 미리보기" onClose={onClose}><pre>{j}</pre><p className="note">IF-20 상담 이력 저장 형식 초안입니다. 실제 전송 방식(API 또는 DB 연계)은 발주사와 협의 후 서버 어댑터로 붙입니다.</p></Dialog>
}

function SpecDialog({ onClose }: { onClose: () => void }) {
  return <Dialog title="STT · Amazon Connect Contact Lens 연동 규격" onClose={onClose}><pre>{`화면은 어떤 STT를 쓰든 서버가 정규화한 세그먼트 이벤트만 받습니다 (STOMP /topic/call/{callId}).
{ "type": "segment", "callId": "...", "seq": 42, "data": { "idx": 17, "r": "c" | "a", "t": "마스킹된 발화", "maskCount": 1, "terms": ["비밀번호"], "at": "01:02", "src": "WiseN STT" } }

1. WiseN STT 서버 (기본 · 자체 구축): 서버의 stt 어댑터가 WebSocket 으로 화자별 부분·확정 결과를 받아 위 형식으로 바꿉니다.
2. Amazon Connect Contact Lens (선택): Kinesis Data Streams 세그먼트를 같은 형식으로 매핑합니다 (ParticipantRole AGENT→a, CUSTOMER→c).
3. 서버 처리 (STT 소스와 무관): 마스킹 → 상담유형 분류 → 지식 추천·다음 할 일 → 실시간 QA 점검 → 통화 종료 시 요약·AI QA.`}</pre></Dialog>
}
