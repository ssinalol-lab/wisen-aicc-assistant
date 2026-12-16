import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api, ms } from '../lib/api'
import { useCall } from '../lib/session'
import { useCallStream } from '../lib/stomp'
import type { Me, Rec, Snapshot } from '../lib/types'
import { Mark, Utter } from '../components/Hl'
import { DocBadges, StatusBadge } from '../components/Badges'
import { Splitter } from '../components/Split'

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function Console({ me }: { me: Me }) {
  const conRef = useRef<HTMLElement>(null), colRRef = useRef<HTMLElement>(null)
  const { data: scenarios } = useQuery({ queryKey: ['scenarios'], queryFn: () => api<{ id: string; title: string }[]>('/scenarios') })
  const snap = useCall((s) => s.snap), partial = useCall((s) => s.partial), log = useCall((s) => s.log)
  const [scn, setScn] = useState('S01'), [speed, setSpeed] = useState(2), [txOpen, setTxOpen] = useState(localStorage.getItem('wisen-tx') === '1')
  const [tab, setTab] = useState<'k' | 't' | 'a'>('k'), [dlg, setDlg] = useState<null | 'paste' | 'ccap' | 'spec'>(null)
  const [toast, setToast] = useState(''), [clock, setClock] = useState(0)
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

  return (
    <main id="con" ref={conRef}>
      <section className="card callbar" id="cCall" aria-label="실시간 통화">
        <div className="cb1">
          <div className="cbL">
            <span className="cbT">실시간 통화</span>
            <select aria-label="시연 시나리오" value={scn} onChange={(e) => { setScn(e.target.value); run(() => load(e.target.value)) }}>
              {(scenarios || []).map((s) => <option key={s.id} value={s.id}>{s.id === 'NEW' ? '' : s.id + ' · '}{s.title}</option>)}
            </select>
            <div className="cbBtn">
              <button className="pri" onClick={play}>{snap.playing ? '일시정지' : '재생'}</button>
              <button onClick={() => run(() => api(`/calls/${id}:step`, { method: 'POST' }))} disabled={snap.playing}>한 줄</button>
              <button onClick={() => run(() => api(`/calls/${id}:end`, { method: 'POST' }))}>통화 종료</button>
              <button onClick={() => run(() => load(scn))}>초기화</button>
            </div>
            <select aria-label="재생 속도" value={speed} onChange={(e) => setSpeed(+e.target.value)}>
              <option value={1}>1배</option><option value={2}>2배</option><option value={4}>4배</option><option value={0}>즉시</option>
            </select>
            <span className={'badge' + (snap.status === '통화 중' ? ' live' : '')}>{snap.status}</span>
          </div>
          <div className="cbM"><span id="clock">{fmt(snap.ended ? clock : snap.startedAt ? clock : 0)}</span></div>
          <dl className="kv cbK">
            <dt>Call ID</dt><dd>{id}</dd>
            <dt>인입</dt><dd><span>1588-****</span> · <span>{cls?.large || '일반상담'}</span></dd>
            <dt>고객</dt><dd>{snap.customer}</dd>
            <dt>마스킹</dt><dd>{a.maskTotal || 0}건</dd>
          </dl>
          <button className="txT" aria-expanded={txOpen} onClick={() => { setTxOpen(!txOpen); localStorage.setItem('wisen-tx', txOpen ? '0' : '1') }}>
            STT 전사 {txOpen ? '닫기' : '열기'} <span>{snap.segments.length}줄</span>
          </button>
        </div>
        <div className="tick" aria-live="polite">
          {partial ? <span className={partial.r === 'a' ? 'ag' : ''}><b>{partial.r === 'c' ? '고객' : '상담사'} 입력 중</b>{partial.t}</span>
            : snap.segments.length ? (() => { const l = snap.segments[snap.segments.length - 1]; return <span className={l.r === 'a' ? 'ag' : ''}><b>{l.r === 'c' ? '고객' : '상담사'} {l.at}</b>{l.t}</span> })()
              : <span className="mute">통화가 연결되면 WiseN STT 서버에서 화자별 전사가 실시간으로 들어옵니다. 시연에서는 서버의 시나리오 재생이 STT 결과를 대신 보냅니다.</span>}
        </div>
        {txOpen && <Transcript snap={snap} partial={partial} onPaste={() => setDlg('paste')} onSpec={() => setDlg('spec')} say={say} />}
      </section>

      <section className="col" id="colL">
        <div className="card">
          <h2>TA 분석 · 상담유형 분류 <span className="r">{a.timing ? ms(a.timing.taMs) : ''}</span></h2>
          {cls ? <div>
            <div className="code">{cls.code} · 확신도 {cls.confidence}%</div>
            <div className="path">{cls.large} › {cls.middle} › {cls.small}</div>
            <div className="conf"><i style={{ width: `${cls.confidence}%` }} /></div>
            {cls.alt && <div className="ta2">2순위 {cls.alt.large} › {cls.alt.middle} › {cls.alt.small} · {cls.alt.code} · {cls.alt.confidence}%</div>}
            <div style={{ marginTop: 8 }}>{kw.map((k) => <span key={k} className="chip">{k}</span>)}</div>
          </div> : <p className="empty">고객 발화가 들어오면 발주사 상담유형 코드로 분류하고 키워드를 분석합니다.</p>}
        </div>
        <div className="card grow">
          <div className="ptabs" role="tablist">
            <button role="tab" aria-selected={tab === 'k'} onClick={() => setTab('k')}>KMS 검색</button>
            <button role="tab" aria-selected={tab === 't'} onClick={() => setTab('t')}>응답시간</button>
            <button role="tab" aria-selected={tab === 'a'} onClick={() => setTab('a')}>처리 이력</button>
          </div>
          {tab === 'k' && <KmsSearch code={cls?.code} />}
          {tab === 't' && <div className="scroll">{snap.timings.length ? snap.timings.slice(-8).map((r, i) => {
            const max = Math.max(...snap.timings.slice(-8).map((x) => Math.max(x.v, x.g)))
            return <div className="tl" key={i}><span>{r.k}</span><span className={'ms ' + (r.v <= r.g ? 'g' : 'b')}>{ms(r.v)}</span><span className="bar"><i style={{ width: `${Math.max(.4, 100 * r.v / max)}%` }} /><span className="tgt" style={{ left: `${100 * r.g / max}%` }} /></span></div>
          }) : <p className="empty">분석할 때마다 서버 처리시간이 쌓입니다. 세로선이 목표(분류·추천 3초, 요약 5초)입니다.</p>}
            <p className="note">WiseN 서버(Spring Boot) 구간별 실측값입니다.</p></div>}
          {tab === 'a' && <div className="scroll"><div id="audit">{log.length ? log.map((x, i) => <div key={i}>{x}</div>) : <p className="empty">아직 없음</p>}</div></div>}
        </div>
      </section>

      <Splitter target={conRef} cssVar="--wL" side="l" def={360} min={220} max={520} storageKey="wisen-cols-conL" label="왼쪽 열 너비 조절" />

      <section className="col" id="colC">
        <div className="card grow">
          <h2>Agent Assist · 추천 지식 <span className="r">{a.timing ? ms(a.timing.assistMs) : ''}</span></h2>
          <div className="scroll">
            {recs.length ? recs.map((r) => <RecCard key={r.n} r={r} callId={id} words={qWords} say={say} />) : <p className="empty">대화 흐름에 맞춰 KMS 지식과 근거 문단을 추천합니다.</p>}
            <details className="more"><summary>같은 유형의 다른 지식</summary>
              <div style={{ marginTop: 6 }}>{a.similar?.length ? <ul className="sim" style={{ paddingLeft: 18, margin: 0 }}>{a.similar.map((d) => <li key={d.n}><b style={{ color: 'var(--acc)' }}>#{d.n}</b> {d.title}</li>)}</ul> : <p className="empty">아직 없음</p>}</div>
            </details>
          </div>
        </div>
        <div className="card grow">
          <h2>다음 할 일 · 처리 절차 <span className="r">{a.nextAction ? `근거 KMS #${a.nextAction.sourceKmsNo}` : ''}</span></h2>
          <div className="scroll">
            {a.nextAction ? <><div className="nba"><b>다음 할 일</b> · {a.nextAction.text}</div>
              {a.nextAction.steps.length > 0 && <ol className="todo">{a.nextAction.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}</>
              : <p className="empty">추천 지식이 정해지면 단계별 처리 절차를 보여줍니다.</p>}
          </div>
        </div>
      </section>

      <Splitter target={conRef} cssVar="--wR" side="r" def={null} min={340} max={1100} storageKey="wisen-cols-conR" measure={colRRef} label="오른쪽 열 너비 조절" />

      <section className="col" id="colR" ref={colRRef}>
        <div className="card grow">
          <h2>AI Summary <span className="r">{snap.summary ? `${ms(snap.summary.ms)} · ${snap.summary.by === 'sllm' ? 'WiseN sLLM' : '규칙 엔진'}` : ''}</span></h2>
          <div className="scroll sum">{snap.summary ? <SummaryEditor snap={snap} onCcap={() => setDlg('ccap')} say={say} /> : <p className="empty">통화 종료 시 문의·처리·결과를 정형 포맷으로 요약합니다.</p>}</div>
        </div>
        <div className="card grow">
          <h2>AI QA <span className="r">{snap.qa ? (snap.qa.engine === 'llm' ? 'LLM ' : '규칙 엔진 ') + ms(snap.qa.ms) : ''} {snap.qa && <button className="lnk" onClick={() => nav(`/qa/${id}`)}>상세 보기 ›</button>}</span></h2>
          <div className="scroll"><QaNow snap={snap} /></div>
        </div>
      </section>

      {dlg === 'paste' && <PasteDialog callId={id} onClose={() => setDlg(null)} say={say} speed={speed} />}
      {dlg === 'ccap' && <CcapDialog callId={id} onClose={() => setDlg(null)} />}
      {dlg === 'spec' && <SpecDialog onClose={() => setDlg(null)} />}
      {toast && <div className="toast">{toast}</div>}
    </main>
  )
}

function Transcript({ snap, partial, onPaste, onSpec, say }: { snap: Snapshot; partial: { r: string; t: string } | null; onPaste: () => void; onSpec: () => void; say: (m: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [role, setRole] = useState<'c' | 'a'>('c'), [text, setText] = useState('')
  useEffect(() => { ref.current?.scrollTo(0, 1e9) }, [snap.segments.length, partial])
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); if (!text.trim()) return
    try { await api(`/calls/${snap.callId}/utterance`, { method: 'POST', json: { r: role, t: text } }); setText(''); setRole(role === 'c' ? 'a' : 'c') } catch (er: any) { say(er.message) }
  }
  return (
    <div className="txD">
      <div className="scroll" id="tx" ref={ref}>
        {snap.segments.length === 0 && !partial && <p className="empty">재생을 시작하면 고객·상담사 화자별 전사가 실시간으로 표시됩니다. 업무용어는 밑줄, 개인정보는 가려서 보여줍니다.</p>}
        {snap.segments.map((l) => <div key={l.idx} className={'u ' + l.r}><div className="who"><b>{l.r === 'c' ? '고객' : '상담사'}</b>{l.at}</div><div className="txt"><Utter t={l.t} terms={l.terms} /></div></div>)}
        {partial && <div className={'u typing ' + partial.r}><div className="who"><b>{partial.r === 'c' ? '고객' : '상담사'}</b></div><div className="txt">{partial.t}</div></div>}
      </div>
      <div className="txF">
        <form className="inp" onSubmit={add}>
          <select aria-label="화자" value={role} onChange={(e) => setRole(e.target.value as 'c' | 'a')}><option value="c">고객</option><option value="a">상담사</option></select>
          <input type="text" placeholder="발화 입력 후 Enter" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
          <button className="pri">추가</button>
        </form>
        <div className="sttS"><b>STT: {snap.source}</b>
          <button type="button" className="lnk" onClick={onPaste}>전사·Contact Lens JSON 붙여넣기</button>
          <button type="button" className="lnk" onClick={onSpec}>연동 규격</button>
        </div>
      </div>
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

function RecCard({ r, callId, words, say }: { r: Rec; callId: string; words: string[]; say: (m: string) => void }) {
  const qc = useQueryClient()
  const [fb, setFb] = useState(0), [cp, setCp] = useState('안내문 복사')
  const vote = async (v: number) => { await api(`/calls/${callId}/feedback`, { method: 'POST', json: { kmsNo: r.n, vote: v } }); setFb(v); qc.invalidateQueries({ queryKey: ['feedback'] }); useCall.getState().addLog(`피드백: KMS #${r.n} ${v > 0 ? '적합' : '부적합'}`) }
  return (
    <div className="kc">
      <div className="hd"><span className="no">KMS #{r.n}</span><span className="tt">{r.title}</span><span className="sc">적합도 {r.score}</span></div>
      <div className="src">{r.path} · {r.channel}{r.code ? ' · ' + r.code : ''}</div>
      <div className="tags"><DocBadges d={r} /></div>
      <div className="ev"><Mark s={r.evidence} words={words} /></div>
      <details><summary>원문 보기</summary><pre>{r.answer.replace(/\n{2,}/g, '\n')}</pre></details>
      <div className="act">
        <button onClick={() => vote(1).catch((e) => say(e.message))}>{fb > 0 ? '적합 반영' : '적합'}</button>
        <button onClick={() => vote(-1).catch((e) => say(e.message))}>{fb < 0 ? '부적합 반영' : '부적합'}</button>
        <button onClick={async () => { try { await navigator.clipboard.writeText(r.lead); setCp('복사됨') } catch { setCp('복사 실패') } }}>{cp}</button>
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
  return <>
    <p className="mute" style={{ margin: '0 0 4px', fontSize: 12.5 }}>통화 중 실시간 점검 · 업무 정확성 항목은 종료 후 채점</p>
    <ul className="chk">
      {checks.map((x) => <li key={x.id} title={x.why}>{x.n.replace(/\s*\(.*\)/, '')} {x.pend ? <b className="mute">진행 중</b> : x.flag ? <b className="b">감지</b> : (x.sc ?? 0) >= x.w ? <b className="g">이행</b> : (x.sc ?? 0) > 0 ? <b className="w">부분</b> : <b className="w">미이행</b>}</li>)}
      <li>개인정보 마스킹 <b className="g">{snap.analysis?.maskTotal || 0}건</b></li>
    </ul>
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
