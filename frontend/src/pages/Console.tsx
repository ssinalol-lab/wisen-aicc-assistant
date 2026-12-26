import { AssistTabs, DocLink, NbaList, PrevRecs, QuickRows, recEvent } from '../components/Assist'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { api, ms, currentUserId } from '../lib/api'
import { useCall } from '../lib/session'
import { useAiBusy } from '../lib/busy'
import { useCallStream } from '../lib/stomp'
import type { Me, Rec, Snapshot } from '../lib/types'
import { Mark, Utter } from '../components/Hl'
import { DocBadges, StatusBadge } from '../components/Badges'
import { RecordingBar, type RecState } from '../components/Recording'
import { RiskGauge } from '../components/RiskGauge'
import { playSeg, span, usePlayer } from '../lib/player'
import { HIc, Ic } from '../components/Ic'
import { Block, Canvas, LayoutMenu, LayoutProvider, useLayout, ALL, BLOCK_NAME, hid, DEF_HIDE, type BlockId } from '../components/Blocks'

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

const WAIT_KEY = 'wisen-wait-call' // 이 탭에서 만들어 두고 아직 시작하지 않은 통화

/** 새 카드 중 지금 쓸 수 있는 것 (오른쪽 클릭 메뉴에 나옴) */
const READY = new Set<BlockId>(['chk', 'memo', 'notice', 'risk', 'chat', 'hist', 'sim'])

export default function Console({ me }: { me: Me }) {
  const conRef = useRef<HTMLElement>(null)
  const { data: scenarios } = useQuery({ queryKey: ['scenarios'], queryFn: () => api<{ id: string; title: string }[]>('/scenarios') })
  const snap = useCall((s) => s.snap), partial = useCall((s) => s.partial), log = useCall((s) => s.log)
  const [scn, setScn] = useState('S01'), [speed, setSpeed] = useState(2), [vr, setVr] = useState('')
  const [tab, setTab] = useState<'t' | 'a'>('t'), [logOpen, setLogOpen] = useState(false), [dlg, setDlg] = useState<null | 'paste' | 'ccap' | 'spec'>(null)
  const [stepsOpen, setStepsOpen] = useState(() => localStorage.getItem('wisen-console-steps2') === '1') // 다음 할 일(룰)이 위에 있어 처리 절차는 접어 둔다
  const toggleSteps = () => setStepsOpen((o) => { try { localStorage.setItem('wisen-console-steps2', o ? '0' : '1') } catch { /* 무시 */ } return !o })
  const [toast, setToast] = useState(''), [clock, setClock] = useState(0), [main, setMain] = useState<'assist' | 'sum' | 'qa'>('assist')
  const nav = useNavigate()
  const isAgent = me.role === 'agent' // 상담사 화면에는 AI QA(평가 결과)를 보이지 않는다. 결과는 QA 담당·관리자가 품질 관리에서 본다
  useCallStream(snap?.callId)

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400) }
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null), [warn, setWarn] = useState<string[] | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const hasInput = scn === 'NEW' && !snap?.summary
  // 공지 · 뉴스 (팀장·관리자 등록). 카드를 숨겨 두어도 새 긴급 공지는 [화면 편집] 옆에 알린다
  const { data: notices } = useQuery({ queryKey: ['notices'], queryFn: () => api<any[]>('/notices'), refetchInterval: 15000 })
  // 이 통화의 위험 상담 알림 (상담사 [팀장 호출] + 자동 감지). 팀장이 확인하면 상태가 바뀐다
  const { data: risks } = useQuery({ queryKey: ['risk', snap?.callId], queryFn: () => api<any[]>(`/calls/${snap!.callId}/risk`), enabled: !!snap?.callId, refetchInterval: 4000 })
  // 팀장 문의 채팅 (이 통화). 카드가 열려 있을 때만 읽음 처리, 숨겨 두면 [팀장 답변 N]으로 알린다
  const { data: chat } = useQuery({ queryKey: ['chat', snap?.callId], queryFn: () => api<any[]>(`/calls/${snap!.callId}/chat`), enabled: !!snap?.callId, refetchInterval: 3000 })
  const seenKey = 'wisen-notice-seen:' + me.id
  const [ntSeen, setSeenN] = useState<number[]>(() => { try { return JSON.parse(localStorage.getItem(seenKey) || '[]') } catch { return [] } })
  const markSeen = (ids: number[]) => { const n = [...new Set([...ntSeen, ...ids])]; setSeenN(n); try { localStorage.setItem(seenKey, JSON.stringify(n)) } catch { /* 무시 */ } }
  const [ntc, setNtc] = useState<any | null>(null)
  const L = useLayout(me.id, hasInput, (m) => { setToast(m); setTimeout(() => setToast(''), 5000) })
  // 고객 이전 상담: 본인확인이 끝난 뒤에만 (그 전에는 부르지 않는다)
  const verified = !!snap?.customer?.includes('본인확인')
  // 고객이 말할 때마다 다시 찾는다 (통화 중 분석과 따로, 카드를 켰을 때만)
  const custN = (snap?.segments || []).filter((x) => x.r === 'c').length
  const { data: simC } = useQuery({ queryKey: ['sim', snap?.callId, custN, snap?.analysis?.classification?.selected?.code || snap?.analysis?.classification?.code], queryFn: () => api<SimCase[]>(`/calls/${snap!.callId}/similar-cases`), enabled: !!snap?.callId && custN > 0 && !hid(L.lay, 'sim'), placeholderData: (p, q) => (q?.queryKey[1] === snap?.callId ? p : undefined) })
  const { data: hist } = useQuery({ queryKey: ['hist', snap?.callId], queryFn: () => api<any>(`/calls/${snap!.callId}/history`), enabled: !!snap?.callId && verified && !hid(L.lay, 'hist'), staleTime: 60_000 })
  const run = async (f: () => Promise<unknown>) => { try { await f() } catch (e: any) { say(e.message) } }

  const load = async (id: string, v = vr) => {
    const s = await api<Snapshot>('/calls', { method: 'POST', json: { scenarioId: id, variants: v ? v.split(',') : [] } })
    if (v) sessionStorage.removeItem(WAIT_KEY); else sessionStorage.setItem(WAIT_KEY, s.callId)
    useCall.getState().load(s); useCall.getState().addLog(`시나리오 선택: ${id} ${s.title}${v ? ' · 응대 ' + (VR.find((x) => x[0] === v)?.[1] || v) : ''}`)
    return s
  }
  // 화면을 열 때마다 빈 통화가 쌓이지 않게, 이 탭에서 만들어 두고 아직 시작하지 않은 통화가 있으면 그대로 쓴다
  const reuse = async () => {
    const old = sessionStorage.getItem(WAIT_KEY)
    if (!old) return false
    try {
      const s = await api<Snapshot>(`/calls/${old}/snapshot`)
      if (s.startedAt || s.ended || s.agentName !== me.name || s.scenarioId !== scn) return false
      useCall.getState().load(s); return true
    } catch { return false }
  }
  useEffect(() => { if (!snap || snap.agentName !== me.name) run(async () => { if (!(await reuse())) await load(scn) }) }, [me.id]) // eslint-disable-line

  useEffect(() => {
    if (!snap?.startedAt || snap.ended) return
    const t = setInterval(() => setClock((Date.now() - snap.startedAt) / 1000), 250)
    return () => clearInterval(t)
  }, [snap?.startedAt, snap?.ended])

  // 통화가 끝나면 AI Summary 탭을 열고, 새 통화를 시작하면 Agent Assist 로 돌아간다
  const ended = !!snap?.ended, cid = snap?.callId
  // 통화가 끝나도 탭을 강제로 바꾸지 않는다. 요약·채점 결과가 실제로 나오면 그 탭이 열리고 '완료' 표시가 붙는다.
  const [kmsDoc, setKmsDoc] = useState<Rec | null>(null) // KMS 검색 결과를 가운데 칸에 크게
  const [kmsSeed, setKmsSeed] = useState<{ q: string; label: string; idx: number; k: number } | null>(null)
  const [seen, setSeen] = useState<{ sum: boolean; qa: boolean }>({ sum: false, qa: false }), [qaWaitOver, setQaWaitOver] = useState(false)
  useEffect(() => { setMain('assist'); setSeen({ sum: false, qa: false }); setQaWaitOver(false); setKmsSeed(null); setKmsDoc(null); setLogOpen(false) }, [cid])
  const qaPending = !!snap?.qa && snap.qa.engine !== "llm" && !!snap.qa.llm
  useEffect(() => { if (!qaPending) return; const t = setTimeout(() => setQaWaitOver(true), 40000); return () => clearTimeout(t) }, [qaPending, cid]) // AutoQA 가 응답하지 않으면 규칙 채점 결과로 연다
  // 통화 종료 후 LLM 요약·AutoQA 채점을 기다리는 동안 마우스 포인터를 작업 중으로
  useAiBusy(!!snap && (snap.ended || !!snap.summary) && (!snap.summary || (!isAgent && ((qaPending && !qaWaitOver) || (!snap.qa && !snap.qaOff)))))

  const logRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!logOpen) return; const h = (e: MouseEvent) => { if (!logRef.current?.contains(e.target as Node)) setLogOpen(false) }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') setLogOpen(false) }; document.addEventListener('mousedown', h); document.addEventListener('keydown', k); return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k) } }, [logOpen])
  const [demo, setDemo] = useState(false), demoRef = useRef<HTMLDivElement>(null)
  const [rec, setRec] = useState<RecState | null>(null), recLive = !!rec?.live
  useEffect(() => { if (!demo) return; const h = (e: MouseEvent) => { if (!demoRef.current?.contains(e.target as Node)) setDemo(false) }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') setDemo(false) }; document.addEventListener('mousedown', h); document.addEventListener('keydown', k); return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k) } }, [demo])
  if (!snap) return <p className="empty" style={{ padding: 20 }}>통화를 준비하는 중입니다…</p>
  const a = snap.analysis || {}, recs = a.recommendations || []
  // 통화가 끝나 요약에 최종 유형이 있으면 TA 분석도 그 유형으로 (서버가 이미 맞춰 보내면 그대로). 단독 HTML 녹화본도 같게 보이게
  const ct = snap.ended && (snap.summary as any)?.consultType, cls0 = a.classification
  const cls = ct && cls0 && !(cls0 as any).final && !cls0.selected && ct.code !== cls0.code
    ? { ...cls0, code: ct.code, large: ct.large, middle: ct.middle, small: ct.small, final: true, candidates: [{ code: ct.code, large: ct.large, middle: ct.middle, small: ct.small, confidence: 0 }] } as typeof cls0
    : ct && cls0 && !(cls0 as any).final && !cls0.selected ? { ...cls0, final: true } as typeof cls0 : cls0
  const kw = a.keywords || []
  const qWords = kw.concat(snap.segments.flatMap((s) => s.terms))
  const id = snap.callId

  const play = () => run(async () => {
    if (snap.playing) { await api(`/calls/${id}:pause`, { method: 'POST' }); return }
    if (snap.ended || snap.position >= snap.scriptLength) { await load(scn) ; return }
    await api(`/calls/${id}:play`, { method: 'POST', json: { speed } }); useCall.getState().addLog('재생 시작')
  })

  const live = snap.status === '통화 중'
  const after = snap.ended || !!snap.summary
  const sumReady = !!snap.summary, qaReady = !!snap.qa && (!qaPending || qaWaitOver)
  const open = (k: 'sum' | 'qa') => { setMain(k); setSeen((x) => ({ ...x, [k]: true })) }
  const shown = snap.ended ? clock : snap.startedAt ? clock : 0
  const steps = a.nextAction?.steps || []

  // 화면 블록 ([화면 편집]으로 옮기고 크기 고정·숨기기). 숨긴 블록도 데이터는 계속 받아 다시 켜면 바로 보인다.
  const blk = (bid: BlockId) => {
    switch (bid) {
      case 'tx': return (
          <Block id="tx" className="card grow tx">
            <h2 className="c-bad"><HIc n="mic" />STT 대화록 <span className="sub">고객·상담사 화자 분리</span>{live && <span className="badge live">LIVE</span>}<span className="r"><KwToggle /> {snap.segments.length}줄</span></h2>
            <TranscriptView snap={snap} partial={partial} onPick={(q, label, idx) => setKmsSeed({ q, label, idx, k: Date.now() })} picked={kmsSeed?.idx} />
            <p className="note txn">고객 말을 누르면 KMS 검색 · 점선 말풍선은 인식 중</p>
          </Block>)
      case 'nxt': return (
          <Block id="nxt" className="card nxt hot" sig={(a.nextAction?.text || '') + '|' + (a.nba || []).length}>
            <h2 className="ai"><HIc n="spark" />다음 할 일 <span className="badge live">실시간</span>{(a as any).nbaPrev && (a.nba || []).length > 0 && <span className="nbaPrev" title={'지금 상담유형에는 등록된 할 일이 없어 직전 유형(' + (a as any).nbaPrev.name + ')의 목록을 보여 줍니다'}>이전 유형 기준</span>} {steps.length > 0 && <button className="lnk stg" aria-expanded={stepsOpen} onClick={() => toggleSteps()}>{stepsOpen ? '절차 접기' : `절차 ${steps.length}단계 보기`}</button>}<span className="r">{(a as any).engine && (a as any).engine.mode !== 'poc' && <span className={'badge ' + (Object.values((a as any).engine).some((x: any) => x?.status === 'fallback') ? 'w' : 'g')} title={'WiseN AI 엔진 응답 상태 · ' + ['ta', 'recommend', 'answer'].filter((k) => (a as any).engine[k]?.status).map((k) => ({ ta: '분석', recommend: '추천', answer: '답변' } as any)[k] + ' ' + ({ ok: '정상', partial: '일부', fallback: '규칙 대체' } as any)[(a as any).engine[k].status]).join(', ')}>AI 엔진 {(() => { const v = ['ta', 'recommend', 'answer'].map((k) => (a as any).engine[k]?.status).filter(Boolean); return v.every((x) => x === 'ok') ? '정상' : v.some((x) => x === 'fallback') ? '일부 규칙 대체' : '일부 응답' })()}</span>} {a.nextAction ? `절차 근거 #${a.nextAction.sourceKmsNo}` : ''}</span></h2>
            {a.nextAction?.text?.trim() && <div className="nba"><span className="tag">{(a.nextAction as any).answer ? '추천 답변' : '지금 안내'}</span><ShortText text={a.nextAction.text} /></div>}
            <NbaList nba={a.nba || []} callId={id} hideEmpty={!!cls} />
            {a.nextAction && steps.length > 0 && stepsOpen && <ol className="steps">{steps.map((s, i) => <li key={i} className={i === 0 ? 'now' : ''}><i>{i + 1}</i><span>{s}</span></li>)}</ol>}
          </Block>)
      case 'input': return <>
          {scn === 'NEW' && !snap.summary ? <Block id="input" className="card inpB"><InputCard snap={snap} onPaste={() => setDlg('paste')} onSpec={() => setDlg('spec')} say={say} /></Block> : null}
      </>
      case 'main': return (
          <Block id="main" className="mainB">
          <div className="mtabs" role="tablist" aria-label="상담 지원 단계">
            <button role="tab" aria-selected={main === 'assist'} onClick={() => setMain('assist')}><Ic n="spark" />Agent Assist</button>
            <button role="tab" aria-selected={main === 'sum'} disabled={!sumReady} onClick={() => open('sum')} title={!after ? '통화가 끝나면 요약합니다' : !sumReady ? 'AI 가 요약하는 중입니다' : ''} className={sumReady && !seen.sum && main !== 'sum' ? 'fresh' : ''}><Ic n="file" />AI Summary{!after ? <small>통화 종료 후</small> : !sumReady ? <small className="ing">요약 중</small> : !seen.sum && main !== 'sum' ? <small className="nw">완료</small> : !snap.summary!.confirmed ? <small className="w">초안</small> : <small className="g">확정</small>}</button>
            {!isAgent && <button role="tab" aria-selected={main === 'qa'} disabled={!qaReady} onClick={() => open('qa')} title={!after ? '통화가 끝나면 채점합니다' : snap.qaOff && !snap.qa ? snap.qaOff : !qaReady ? 'AutoQA 가 평가기준으로 채점하는 중입니다' : ''} className={qaReady && !seen.qa && main !== 'qa' ? 'fresh' : ''}><Ic n="clip" />AI QA{!after ? <small>통화 종료 후</small> : snap.qaOff && !snap.qa ? <small className="w">채점 안 함</small> : !qaReady ? <small className="ing">채점 중</small> : !seen.qa && main !== 'qa' ? <small className="nw">완료 · {(snap.qa as any).total ?? ''}점</small> : <small className="g">{(snap.qa as any).total ?? ''}점</small>}</button>}
          </div>
          {<>
            {main === 'assist' && kmsDoc && <div className="card grow kread">
              <h2><HIc n="book" />KMS 지식 <span className="sub">#{kmsDoc.n}</span><span className="r"><button className="soft sm" onClick={() => setKmsDoc(null)}>닫고 추천 보기</button></span></h2>
              <div className="scroll">
                <h3 className="kt">{kmsDoc.title}</h3>
                <p className="mute kpath">{[kmsDoc.path, kmsDoc.channel].filter(Boolean).join(' · ')}</p>
                {kmsDoc.evidence && <p className="kev"><Mark s={kmsDoc.evidence} words={qWords} /></p>}
                <div className="kans">{kmsDoc.answer}</div>
                <p><DocLink n={kmsDoc.n} title={kmsDoc.title} callId={id} kind="doc" label={`#${kmsDoc.n} 원문 열기`} /></p>
              </div>
            </div>}
            <div className="card grow recc" hidden={main !== 'assist' || !!kmsDoc}>
              <AssistTabs a={a} callId={id} say={say} docs={<div className="recs">
                <RecList recs={recs} callId={id} words={qWords} say={say} typeCode={cls?.selected?.code || cls?.code} mid={<QuickRows a={a} callId={id} say={say} />} />
                <SameType code={cls?.selected?.code || cls?.code} skip={recs[0]?.n} callId={id} words={qWords} />
              </div>} />
            </div>
          </>}
          {main === 'sum' && <div className="card grow">
            <h2 className="ai"><HIc n="file" />AI Summary<span className="r">{snap.summary ? <>{snap.summary.confirmed ? <span className="badge g dot">확정</span> : <span className="badge w dot">초안</span>} {ms(snap.summary.ms)} · {snap.summary.by === 'poc' ? 'WiseN sLLM (POC)' : snap.summary.by === 'sllm' || snap.summary.by === 'engine' ? 'WiseN sLLM' : '규칙 엔진'}</> : <span className="badge w dot">요약 중</span>}</span></h2>
            <div className="scroll sum">{snap.summary ? <SummaryEditor snap={snap} onCcap={() => setDlg('ccap')} say={say} memo={memoOf(id)} /> : <p className="empty">문의·처리·결과를 정형 포맷으로 요약하는 중입니다.</p>}</div>
          </div>}
          {main === 'qa' && !isAgent && <div className="card grow qac">
            <h2 className="c-ok"><HIc n="clip" />AI QA · 평가 결과 <span className="r">{snap.qa ? <button className="ghost sm" onClick={() => nav(`/qa/${id}`)}>상세 보기 ›</button> : '채점 중'}</span></h2>
            <div className="scroll"><QaNow snap={snap} /></div>
          </div>}
          </Block>)
      case 'kms': return (
          <Block id="kms" className="card kmsC">
            <h2><HIc n="search" />KMS 검색 <span className="sub">상담 중 직접 찾기</span></h2>
            <KmsSearch code={cls?.code} seed={kmsSeed} onClear={() => setKmsSeed(null)} callId={id} onOpen={setKmsDoc} />
          </Block>)
      case 'ta': return (
          <Block id="ta" className="card taC" sig={cls?.code || ''}>
            <h2 className="ai"><HIc n="tag" />TA 분석 · 상담유형 분류 <span className="r">{(a as any).engine?.mode === 'poc' && (a as any).engine.ta && <span className={'badge ' + ((a as any).engine.ta.matched ? 'g' : 'w')} title="POC 연동 서버 /v1/classify">POC 분류 {ms((a as any).engine.ta.ms)}</span>} {a.timing ? 'TA ' + ms(a.timing.taMs) : ''}</span></h2>
            {cls ? <ClsBox cls={cls} kw={kw} callId={id} say={say} /> : <p className="empty">고객 발화가 들어오면 발주사 상담유형 코드로 분류하고 키워드·감정·의도를 분석합니다.</p>}
            {(a.ta || kw.length > 0) && <dl className="taR">
              {a.ta && <><dt>고객 감정</dt><dd><span className={'emo ' + a.ta.emotion}><i />{a.ta.emo || EMO[a.ta.emotion]}{a.ta.emo && a.ta.emoLv ? ' ' + '●'.repeat(a.ta.emoLv) : ''}</span>{a.ta.agentEmo && <span className="mute" style={{ fontSize: 12.5 }}> · 상담사 {a.ta.agentEmo}</span>}{a.ta.negCount > 0 && a.ta.emotion !== 'neg' && <span className="mute" style={{ fontSize: 12.5 }}> · 통화 중 불만 {a.ta.negCount}회 → 해소</span>}
                <div className="emoT" aria-label="고객 발화별 감정 흐름">{a.ta.trend.map((x, i) => <i key={i} className={x} title={a.ta!.trendNames?.[i] || EMO[x]} />)}</div></dd>
              {(a.ta.fromStt || a.ta.byEngine) && <><dt /><dd className="mute" style={{ fontSize: 12 }}>감정값: {a.ta.fromStt ? 'Contact Lens 극성' : ''}{a.ta.fromStt && a.ta.byEngine ? ' + ' : ''}{a.ta.byEngine ? 'AI 엔진 세부 감정 (BGE-M3)' : ''}</dd></>}
              <dt>문의 의도</dt><dd>{a.ta.intents.length ? a.ta.intents.map((x) => <span key={x} className="chip">{x}</span>) : <span className="mute">해당 의도 없음</span>}</dd></>}
              <dt>키워드</dt><dd className="kws">{kw.length ? kw.map((k) => <span key={k} className="chip"># {k}</span>) : <span className="mute">{a.ta ? '등록된 업무용어 없음' : '분석 중'}</span>}</dd>
            </dl>}
          </Block>)
      case 'chk': return (
          <Block id="chk" className="card xc chkC" sig={(a.checks || []).map((x) => x.st).join('')}>
            <h2 className="c-ok"><HIc n="checks" />필수 안내 체크리스트 <span className="sub">통화 중 자동 확인</span></h2>
            <LiveChecks snap={snap} />
          </Block>)
      case 'memo': return (
          <Block id="memo" className="card xc memoC">
            <h2><HIc n="file" />상담 메모 <span className="sub">이 통화에만 · 자동 저장</span></h2>
            <MemoCard callId={id} init={snap.memo || ''} ended={!!snap.summary?.confirmed} />
          </Block>)
      case 'notice': return (
          <Block id="notice" className="card xc ntcC" sig={(notices || []).map((n) => n.id).join(',')}>
            <NoticeBar list={notices || []} onOpen={(n) => { setNtc(n); markSeen((notices || []).map((x) => x.id)) }} />
          </Block>)
      case 'risk': return (
          <Block id="risk" className="card xc riskC" sig={(risks || []).map((r) => r.id + ':' + r.hits + ':' + (r.ackAt ? 1 : 0)).join(',')}>
            <h2 className="c-bad"><HIc n="alert" />위험 상담 알림 {(risks || []).some((r) => !r.ackAt) ? <span className="badge b">확인 대기 {(risks || []).filter((r) => !r.ackAt).length}</span> : (risks || []).length > 0 ? <span className="badge g">팀장 확인</span> : <span className="sub">팀장에게 바로 알림</span>}</h2>
            <RiskGauge r={a.ta?.risk} />
            <RiskCard callId={id} list={risks || []} ended={!!snap.ended} say={say} />
          </Block>)
      case 'chat': return (
          <Block id="chat" className="card xc chatC" sig={(chat || []).filter((m) => m.side === 'coach').map((m) => m.id).join(',')}>
            <h2><HIc n="msg" />팀장 문의 채팅 <span className="sub">고객에게는 보이지 않음</span></h2>
            <ChatCard callId={id} list={chat || []} mine="agent" open={!hid(L.lay, 'chat') && !L.lay.b.chat?.min} say={say} />
          </Block>)
      case 'hist': return (
          <Block id="hist" className="card xc histC" sig={verified ? String((hist?.items || []).length) : ''}>
            <h2><HIc n="clock" />고객 이전 상담 <span className="sub">{verified ? snap.customer.replace(' (본인확인)', '') + ' · 본인확인 완료' : '본인확인 뒤 표시'}</span></h2>
            <HistCard key={id} verified={verified} data={hist} cur={cls?.small || ''} />
          </Block>)
      case 'sim': return (
          <Block id="sim" className="card xc simC" sig={(simC || []).map((x) => x.callId).join(',')}>
            <h2><HIc n="book" />유사 상담 사례 <span className="sub">비슷한 지난 통화의 처리</span></h2>
            <SimCard list={simC} started={custN > 0} />
          </Block>)
      case 'log': return (
          <Block id="log" className={'card logC' + (logOpen ? '' : ' shut')} ref0={logRef} lift={logOpen}>
            <div className="ptabs" role="tablist">
              <button role="tab" aria-selected={logOpen && tab === 't'} onClick={() => { setTab('t'); setLogOpen(true) }}>응답시간</button>
              <button role="tab" aria-selected={logOpen && tab === 'a'} onClick={() => { setTab('a'); setLogOpen(true) }}>처리 이력</button>
              <button className="lnk logT" aria-expanded={logOpen} onClick={() => setLogOpen(!logOpen)}>{logOpen ? '접기 ▴' : '펼치기 ▾'}</button>
            </div>
                        {logOpen && tab === 't' && <div className="scroll">{snap.timings.length ? <>
              <p className="mute" style={{ fontSize: 12.5, margin: '0 0 6px' }}>{teleSum(snap.timings)}</p>
              {snap.timings.slice(-10).map((r, i) => {
                const max = Math.max(...snap.timings.slice(-10).map((x) => Math.max(x.v, x.g)))
                return <div className="tl" key={i}><span>{r.k}</span><span className={'ms ' + (r.v <= r.g ? 'g' : 'b')}>{ms(r.v)}</span><span className="bar"><i style={{ width: `${Math.max(.4, 100 * r.v / max)}%` }} /><span className="tgt" style={{ left: `${100 * r.g / max}%` }} /></span></div>
              })}</> : <p className="empty">분석할 때마다 처리시간이 쌓입니다. 세로선이 목표(분류·추천 3초, 요약 3초)입니다.</p>}
              <p className="note">WiseN 서버(Spring Boot) 구간별 실측값입니다. BMT 당일에는 WiseN AICC(STT·sLLM) 구간별 지연이 같은 자리에 표시됩니다.</p></div>}
            {logOpen && tab === 'a' && <div className="scroll"><div id="audit">{log.length ? log.map((x, i) => <div key={i}>{x}</div>) : <p className="empty">아직 없음</p>}</div></div>}
          </Block>)
    }
  }
  const ids = ALL.filter((x) => (x !== 'input' || hasInput) && (!DEF_HIDE.has(x) || READY.has(x)))
  const done = (force = false) => { const c = force ? [] : L.covered(ids.filter((x) => !hid(L.lay, x))); if (c.length) { setWarn(c.map((x) => BLOCK_NAME[x])); return } setWarn(null); L.setEdit(false) }

  return (
    <main id="wcon" ref={conRef}>
      <section className="wbar" aria-label="실시간 통화">
        <div className="live" title={"STT 입력원: " + snap.source}><span className={'badge ' + (live ? 'live' : snap.ended ? 'g dot' : '')}>{snap.status}</span><span className="clock">{fmt(shown)}</span></div>
        <div className={'wave' + (snap.playing || recLive ? ' on' : '')} aria-hidden="true">{WAVE.map((h, i) => <i key={i} style={{ height: h, animationDelay: `${(i % 9) * 90}ms` }} className={i < (recLive ? Math.round(WAVE.length * rec!.p) : snap.scriptLength ? Math.round(WAVE.length * snap.position / snap.scriptLength) : 0) ? 'p' : ''} />)}</div>
        <dl className="info">
          <div><dt>Call ID</dt><dd>{id}</dd></div>
          <div><dt>인입</dt><dd>1588-**** · {cls?.large || '일반상담'}</dd></div>
          <div><dt>고객</dt><dd>{snap.customer}</dd></div>
          <div><dt>마스킹</dt><dd>{a.maskTotal || 0}건</dd></div>
        </dl>
        <span className="sp" />
        {/* 시연용 조작(시나리오·응대·재생·속도·녹취 파일)은 [시연 설정] 하나로 묶어, 평소에는 상담에 필요한 정보만 보인다 */}
        <div className="demoW" ref={demoRef}>
          {recLive ? <button className="ib bad demoPlay" onClick={() => rec!.stop()} aria-label="녹취 송출 정지" title="녹취 송출 정지"><svg width="13" height="13" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="2" /></svg></button> :
          <button className="ib demoPlay" onClick={play} aria-label={snap.playing ? '시연 일시정지' : '시연 재생'} title={snap.playing ? '시연 일시정지' : '시연 재생'}>{snap.playing
            ? <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            : <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z" /></svg>}</button>}
          <button className="demoB" aria-haspopup="dialog" aria-expanded={demo} onClick={() => setDemo(!demo)}>시연 설정<span className="demoSum">{scn === 'NEW' ? '새 통화' : scn}{speed !== 1 ? ' · ' + (speed ? speed + 'x' : '즉시') : ''}</span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
          <div className="demoPop" role="dialog" aria-label="시연 설정" hidden={!demo}>
            <div className="dHd"><b>시연 설정</b><span className="mute">바깥을 누르거나 Esc로도 닫힙니다</span><button type="button" className="dX" onClick={() => setDemo(false)} aria-label="시연 설정 닫기" title="닫기">✕</button></div>
            <div className="dRow"><b>시나리오</b>
              <select aria-label="시연 시나리오" value={scn} onChange={(e) => { setScn(e.target.value); run(() => load(e.target.value)) }}>
                {(scenarios || []).map((s) => <option key={s.id} value={s.id}>{s.id === 'NEW' ? '' : s.id + ' · '}{s.title}</option>)}
              </select></div>
            <div className="dRow" title="감점이 나는 통화를 재현합니다. 대본의 상담사 발화를 바꿉니다"><b>응대</b>
              <select aria-label="시연 응대 품질" value={vr} disabled={scn === 'NEW'} onChange={(e) => { setVr(e.target.value); run(() => load(scn, e.target.value)) }}>
                {VR.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select></div>
            <div className="dRow"><b>재생</b>
              <div className="ctl">
                <button className="pri sm" onClick={play} disabled={recLive} title={recLive ? '녹취 송출 중에는 대본 재생을 쓸 수 없습니다' : undefined}>{snap.playing && !recLive ? '일시정지' : '재생'}</button>
                <button className="sm" onClick={() => run(() => load(scn))} disabled={recLive}>초기화</button>
              </div>
              <div className="seg" role="group" aria-label="재생 속도">{[[1, '1x'], [2, '2x'], [4, '4x'], [0, '즉시']].map(([v, n]) => <button key={v} aria-pressed={speed === v} onClick={() => setSpeed(+v)}>{n}</button>)}</div></div>
            <div className="dRow rec2"><b>녹취 파일</b>
              {/* 녹취 파일 열기·URL·송출 */}
              <RecordingBar snap={snap} fresh={async () => { const s = await load(scn); useCall.getState().addLog('녹취 STT 송출 시작'); return s }} say={say} onRec={setRec} onDropped={() => setDemo(true)} /></div>
            <div className="dRow"><b>STT 입력원</b><span className="stsrc">{snap.source}</span></div>
          </div>
        </div>
        <button className={'editB' + (L.edit ? ' on' : '')} aria-pressed={L.edit} onClick={() => L.edit ? done() : L.setEdit(true)} title={'블록을 옮기고 크기를 바꾸거나 숨깁니다. 화면에서 오른쪽 클릭해도 됩니다. 배치는 내 계정에 저장됩니다' + (L.hidden.length ? ' · 숨긴 블록 ' + L.hidden.length + '개' : '')}><Ic n="layers" />{L.edit ? '편집 끝내기' : '화면 편집'}{!L.edit && L.hidden.filter((x) => ids.includes(x)).length > 0 && <span className="hcnt">숨김 {L.hidden.filter((x) => ids.includes(x)).length}</span>}</button>
        {(() => { const u = (notices || []).filter((n) => n.urgent && !ntSeen.includes(n.id)); return u.length > 0 && hid(L.lay, 'notice') ? <button className="ping bad" onClick={() => { L.show('notice'); setNtc(u[0]); markSeen(u.map((x) => x.id)) }} title="숨겨 둔 공지 · 뉴스 카드에 새 긴급 공지가 있습니다">긴급 공지 {u.length}</button> : null })()}
        {(() => { const u = (chat || []).filter((m) => m.side === 'coach' && !m.readAt).length; return u > 0 && hid(L.lay, 'chat') ? <button className="ping" onClick={() => L.show('chat')} title="숨겨 둔 팀장 문의 채팅 카드에 새 코칭 메시지가 있습니다">팀장 답변 {u}</button> : null })()}
        <button className="bad" onClick={() => run(() => api(`/calls/${id}:end`, { method: 'POST' }))}><Ic n="phone" />통화 종료</button>
      </section>
      {L.edit && <div className="editBar" role="region" aria-label="화면 편집">
        <b>화면 편집 중</b><span className="mute">블록 이름 막대를 끌어 옮기고, 오른쪽 아래 점을 끌어 크기를 바꿉니다. 넘치는 내용은 블록 안에서 스크롤됩니다.</span>
        {L.hidden.filter((x) => ids.includes(x)).length > 0 && <span className="hid">숨긴 블록 {L.hidden.filter((x) => ids.includes(x)).map((h) => <button key={h} className="sm soft" onClick={() => L.show(h)} title="다시 보이기">+ {BLOCK_NAME[h]}</button>)}</span>}
        <span className="sp" />
        {warn ? <span className="cwarn" role="alert"><b>{warn.join(', ')}</b> 블록이 다른 블록에 절반 넘게 가려져 있습니다. <button className="sm" onClick={() => setWarn(null)}>계속 편집</button> <button className="sm pri" onClick={() => done(true)}>그대로 완료</button></span> : <>
        <button className="sm" disabled={L.isDefault} onClick={() => L.reset()}>기본 배치로</button>
        <button className="sm pri" onClick={() => done()}>완료</button></>}
      </div>}

      <LayoutProvider ctx={L.ctx}>
        <Canvas ids={ids} render={blk} onMenu={(x, y) => setMenu({ x, y })} />
      </LayoutProvider>
      {menu && <LayoutMenu at={menu} ids={ids} L={L} onClose={closeMenu} />}

      {ntc && <Dialog title="공지 · 뉴스" onClose={() => setNtc(null)}><NoticeList list={notices || []} pick={ntc} /></Dialog>}
      {dlg === 'paste' && <PasteDialog callId={id} onClose={() => setDlg(null)} say={say} speed={speed} />}
      {dlg === 'ccap' && <CcapDialog callId={id} onClose={() => setDlg(null)} />}
      {dlg === 'spec' && <SpecDialog onClose={() => setDlg(null)} />}
      {toast && <div className="toast">{toast}</div>}
      {L.undo && <div className="toast undoT" role="status">{BLOCK_NAME[L.undo]} 카드를 닫았습니다. 오른쪽 클릭 메뉴에서 다시 열 수 있습니다. <button type="button" onClick={L.undoHide}>되돌리기</button><button type="button" className="uX" onClick={L.dropUndo} aria-label="안내 닫기">✕</button></div>}
    </main>
  )
}

/** 다음 할 일의 추천 답변: 통화 중 한눈에 읽게 앞 2~3문장만 보이고, 나머지는 [전체 보기]로 (엔진 답변은 그대로) */
function ShortText({ text }: { text: string }) {
  const [all, setAll] = useState(false)
  useEffect(() => setAll(false), [text])
  const ss = text.match(/[^.!?。]+(?:[.!?。]+|$)\s*/g) || [text]
  let short = ''
  for (const x of ss) { if (short && (short.length + x.length > 160 || short.split(/[.!?。]/).filter((y) => y.trim()).length >= 2)) break; short += x }
  if (short.length > 170) short = short.slice(0, 160).replace(/\s+\S*$/, '') + '…'
  const cut = short.trim().length < text.trim().length
  const exc = cut && /단[,，]|제외|불가|안 됩니다|되지 않|할 수 없/.test(text.slice(short.trim().length)) // 숨긴 부분에 예외 조건이 있으면 알린다
  return <p>{all || !cut ? text : short.trim()}{cut && <button className={'lnk more' + (exc && !all ? ' exc' : '')} onClick={() => setAll(!all)}>{all ? ' 접기' : exc ? ' 전체 보기 · 예외 있음' : ' 전체 보기'}</button>}</p>
}

/** 화면에 보이는 상담유형에 등록된 다른 지식. 제목을 누르면 그 자리에서 답변(원문)을 펼친다 */
function SameType({ code, skip, callId, words }: { code?: string; skip?: number; callId: string; words: string[] }) {
  const { data } = useQuery({ queryKey: ['kms-by-code', code], queryFn: () => api<Rec[]>(`/kms?code=${code}`), enabled: !!code })
  const [open, setOpen] = useState<number | null>(null)
  const list = (data || []).filter((d) => d.n !== skip).slice(0, 5)
  if (!list.length) return null
  return (
    <details className="more same"><summary>이 상담유형의 다른 지식 {list.length}건 <small>대화와 무관하게 같은 유형으로 등록된 문서</small></summary>
      <ul className="sameL">{list.map((d) => <li key={d.n}>
        <button className="prevI" aria-expanded={open === d.n} onClick={() => { const o = open === d.n; setOpen(o ? null : d.n); if (!o) recEvent(callId, 'doc', d.n, 'open') }}><span className="no">#{d.n}</span><span className="tt">{d.title}</span><span className="ch">{open === d.n ? '▴' : '▾'}</span></button>
        {open === d.n && <div className="sameB"><div className="sameT"><Mark s={d.answer.replace(/\n{2,}/g, '\n')} words={words} /></div><DocLink n={d.n} title={d.title} callId={callId} kind="doc" label={`#${d.n} 근거 문서`} /></div>}
      </li>)}</ul>
    </details>
  )
}

export const EMO: Record<string, string> = { neg: '불만·불편', pos: '긍정·해소', neu: '중립' }
function teleSum(t: { k: string; v: number; g: number }[]) {
  const by = (re: RegExp) => t.filter((x) => re.test(x.k)).map((x) => x.v)
  const p = (a: number[]) => a.length ? ms(a.reduce((s, x) => s + x, 0) / a.length) : '-'
  const ok = t.filter((x) => x.v <= x.g).length
  return `분류 평균 ${p(by(/분류/))} · 추천 평균 ${p(by(/추천/))}${by(/요약/).length ? ` · 요약 ${p(by(/요약/))}` : ''} · 목표 이내 ${ok}/${t.length}건`
}

const WAVE = Array.from({ length: 64 }, (_, i) => Math.round(5 + Math.abs(Math.sin(i * 0.71) * Math.cos(i * 0.23)) * 26))

/** 대화록 업무용어 강조(색·밑줄) 켜기/끄기. 기본은 끔(읽기 불편하다는 의견). 상담 화면·AI Assist 창이 같은 설정을 쓴다 */
const KW_KEY = 'wisen-stt-kw'
export function useSttKw(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => { try { return localStorage.getItem(KW_KEY) === '1' } catch { return false } })
  useEffect(() => { const h = () => { try { setOn(localStorage.getItem(KW_KEY) === '1') } catch { /* 무시 */ } }; window.addEventListener('storage', h); window.addEventListener('wisen-stt-kw', h); return () => { window.removeEventListener('storage', h); window.removeEventListener('wisen-stt-kw', h) } }, [])
  return [on, (v: boolean) => { try { localStorage.setItem(KW_KEY, v ? '1' : '0') } catch { /* 무시 */ } window.dispatchEvent(new Event('wisen-stt-kw')) }]
}
export function KwToggle() {
  const [on, set] = useSttKw()
  return <button className={'kwT' + (on ? ' on' : '')} role="switch" aria-checked={on} onClick={() => set(!on)} title="대화록에서 업무용어를 색·밑줄로 강조할지 정합니다. 개인정보 마스킹 표시는 항상 보입니다">키워드 <i>{on ? '켬' : '끔'}</i></button>
}

/** 고객 말을 눌러 KMS 검색할 때 함께 넣는 바로 앞 발화 수(상담사 말 포함) */
const CTX_PREV = 2
export function TranscriptView({ snap, partial, onPick, picked }: { snap: Snapshot; partial: { r: string; t: string }[]; onPick?: (q: string, label: string, idx: number) => void; picked?: number }) {
  // 고객 말풍선을 누르면 그 말과 바로 앞 발화(CTX_PREV개)로 KMS 검색. 글자를 드래그해 복사할 때는 검색하지 않는다
  const pick = (i: number) => {
    if (!onPick || window.getSelection()?.toString().trim()) return
    const segs = snap.segments.filter((x) => !(x as any).suspect), at = segs.indexOf(snap.segments[i])
    const clean = (t: string) => t.replace(/\*+/g, ' ').replace(/\s+/g, ' ').trim()
    const cur = clean(snap.segments[i].t), ctx = segs.slice(Math.max(0, at - CTX_PREV), Math.max(0, at)).map((x) => clean(x.t))
    let q = [...ctx, cur].join(' ')
    while (q.length > 480 && ctx.length) { ctx.shift(); q = [...ctx, cur].join(' ') } // 서버가 500자에서 자르므로 앞 맥락부터 줄인다
    onPick(q.slice(-480), cur, snap.segments[i].idx)
  }
  const [kwOn] = useSttKw()
  const ref = useRef<HTMLDivElement>(null)
  // 구간 듣기: 녹취 송출이 끝나고 이 화면에 그 녹취가 열려 있을 때만 (모니터링·별도 창에는 녹취가 없다)
  const pl = usePlayer(), hear = !!onPick && pl.ready && pl.callId === snap.callId
  useEffect(() => { if (pl.cur != null && pl.only == null) ref.current?.querySelector(`[data-i="${pl.cur}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [pl.cur, pl.only])
  const [fq, setFq] = useState(''), [fi, setFi] = useState(-1)
  useEffect(() => { setFq(''); setFi(-1) }, [snap.callId])
  const flat = (t: string) => t.replace(/\s+/g, '').toLowerCase()
  const hits = hear && fq.trim() ? snap.segments.filter((x) => flat(x.t).includes(flat(fq))).map((x) => x.idx) : []
  const go = (d: number) => { if (!hits.length) return; const n = (fi + d + hits.length) % hits.length; setFi(n); const g = snap.segments.find((x) => x.idx === hits[n]); ref.current?.querySelector(`[data-i="${hits[n]}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (g && span(g)) playSeg(g) }
  useEffect(() => { ref.current?.scrollTo({ top: 1e9, behavior: 'smooth' }) }, [snap.segments.length, partial])
  const who = (r: string) => (r === 'c' ? '고객' : '상담사' + (snap.agentName ? ' ' + snap.agentName : ''))
  return (
    <>{hear && <form className="txF" onSubmit={(e) => { e.preventDefault(); go(1) }}>
      <input type="search" value={fq} onChange={(e) => { setFq(e.target.value); setFi(-1) }} placeholder="대화에서 찾아 듣기" aria-label="대화에서 찾아 듣기" />
      {fq.trim() && <span className="mute">{hits.length ? `${fi < 0 ? '' : fi + 1 + '/'}${hits.length}건` : '없음'}</span>}
      <button className="sm" disabled={!hits.length}>다음 듣기</button></form>}
    <div className={'scroll chat' + (kwOn ? '' : ' nokw')} ref={ref}>
      {snap.segments.length === 0 && partial.length === 0 && <p className="empty">재생을 시작하면 고객·상담사 화자별 전사가 실시간으로 표시됩니다. 개인정보는 마스킹해서 보여 줍니다.</p>}
      {snap.segments.map((l) => <div key={l.idx} data-i={l.idx} className={'m ' + l.r + ((l as any).suspect ? ' sus' : '') + (pl.cur === l.idx && hear ? ' pl' : '') + (hits.includes(l.idx) ? ' fd' : '')} title={(l as any).suspect ? `STT 인식 의심: ${(l as any).suspect}. 분류·요약·감정·AI QA 에서 뺐습니다.` : undefined}><div><div className="meta"><b>{who(l.r)}</b>{l.at}{hear && span(l) && <button type="button" className="hear" onClick={() => playSeg(l)} aria-label={pl.only === l.idx ? '멈추기' : '이 문장 듣기'} title={pl.only === l.idx ? '멈추기' : l.maskCount > 0 ? '이 문장 듣기 (개인정보가 있어 소리를 끕니다)' : '이 문장 듣기'}>{pl.only === l.idx ? '■' : '▶'}{l.maskCount > 0 && <small>묵음</small>}</button>}{(l as any).suspect && <span className="badge w">인식 의심 · 분석 제외</span>}</div><div className={'bub' + (onPick && l.r === 'c' ? ' pick' : '') + (picked === l.idx ? ' on' : '')} onClick={onPick && l.r === 'c' ? () => pick(snap.segments.indexOf(l)) : undefined} onKeyDown={onPick && l.r === 'c' ? (e) => { if (e.key === 'Enter') pick(snap.segments.indexOf(l)) } : undefined} tabIndex={onPick && l.r === 'c' ? 0 : undefined} title={onPick && l.r === 'c' ? '눌러서 이 말과 앞 대화로 KMS 검색' : undefined}><Utter t={l.t} terms={l.terms} /></div></div></div>)}
      {partial.map((p) => <div key={p.r} className={'m typing ' + p.r}><div><div className="meta"><b>{who(p.r)}</b><span className="badge p">인식 중</span></div><div className={"bub" + (p.t ? "" : " dots")} aria-label={p.t ? undefined : "말하는 중"}>{p.t || <><i /><i /><i /></>}</div></div></div>)}
    </div></>
  )
}

function InputCard({ snap, onPaste, onSpec, say }: { snap: Snapshot; onPaste: () => void; onSpec: () => void; say: (m: string) => void }) {
  const [role, setRole] = useState<'c' | 'a'>('c'), [text, setText] = useState('')
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); if (!text.trim()) return
    try { await api(`/calls/${snap.callId}/utterance`, { method: 'POST', json: { r: role, t: text } }); setText(''); setRole(role === 'c' ? 'a' : 'c') } catch (er: any) { say(er.message) }
  }
  return (
    <div className="card">
      <h2><HIc n="edit" />상담 입력 <span className="r">STT: {snap.source}</span></h2>
      <form className="inp2" onSubmit={add}>
        <div className="seg" role="group" aria-label="화자"><button type="button" aria-pressed={role === 'c'} onClick={() => setRole('c')}>고객</button><button type="button" aria-pressed={role === 'a'} onClick={() => setRole('a')}>상담사</button></div>
        <div className="box"><input type="text" placeholder="발화를 입력하고 Enter" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" /><button className="soft sm">추가</button></div>
      </form>
      <div className="dz"><button type="button" className="lnk" onClick={onPaste}>전사·Contact Lens JSON 붙여넣기</button><span>·</span><button type="button" className="lnk" onClick={onSpec}>연동 규격</button></div>

    </div>
  )
}

export function KmsSearch({ code, seed, onClear, callId, onOpen }: { code?: string; seed?: { q: string; label: string; k: number } | null; onClear?: () => void; callId?: string; onOpen?: (d: Rec) => void }) {
  const [q, setQ] = useState(''), box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (callId) setQ('') }, [callId]) // 새 통화에서는 검색어를 비운다
  const fromTalk = !!seed, query = seed?.q || q
  useEffect(() => { if (!seed) return; setQ(''); box.current?.scrollTo({ top: 0 }); box.current?.closest('.card')?.classList.remove('kflash'); void (box.current?.closest('.card') as HTMLElement | null)?.offsetWidth; box.current?.closest('.card')?.classList.add('kflash') }, [seed?.k]) // eslint-disable-line react-hooks/exhaustive-deps
  const [res, setRes] = useState<{ items: Rec[]; tokens: string[]; ms: number } | null>(null)
  const { data: same } = useQuery({ queryKey: ['kms-by-code', code], queryFn: () => api<Rec[]>(`/kms?code=${code}`), enabled: !!code })
  useEffect(() => {
    if (!query.trim()) { setRes(null); return }
    let live = true // 빠르게 연달아 눌러도 마지막 결과만
    const t = setTimeout(() => api<{ items: Rec[]; tokens: string[]; ms: number }>(`/kms/search?q=${encodeURIComponent(query)}&topK=6`).then((r) => { if (live) setRes(r) }), fromTalk ? 0 : 200)
    return () => { live = false; clearTimeout(t) }
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="scroll" ref={box}>
      <input type="text" placeholder="키워드 또는 질문 (예: 출고지연 보상) · 대화록의 고객 말을 눌러도 검색됩니다" value={q} onChange={(e) => { setQ(e.target.value); if (seed) onClear?.() }} autoComplete="off" />
      {seed && <div className="kctx"><span className="badge p">선택한 고객 발화</span><span className="t" title={'검색어: ' + seed.q}>“{seed.label}” <small>+ 앞 대화</small></span><button className="lnk" onClick={() => onClear?.()}>지우기</button></div>}
      <ul className={'kr' + (res ? ' hits' : '')}>
        {res ? <>
          <li className="mute" style={{ border: 0 }}>{res.items.length}건 · {ms(res.ms)}</li>
          {res.items.map((d) => onOpen ? <li key={d.n} className="kq"><button className="kqb" onClick={() => onOpen(d)} title="가운데 칸에 크게 보기"><span className="t">#{d.n} {d.title}</span><span className="ev"><Mark s={d.evidence} words={res.tokens} /></span></button></li> : <li key={d.n}><div className="t">#{d.n} {d.title} <span className="mute">적합도 {d.score}</span></div><div className="mute" style={{ fontSize: 12 }}>{d.path} · {d.channel}</div>
            <div style={{ fontSize: 13 }}><Mark s={d.evidence} words={res.tokens} /></div>
            <details><summary style={{ fontSize: 12.5, cursor: 'pointer' }}>답변 보기</summary><div style={{ whiteSpace: 'pre-line', fontSize: 13, marginTop: 4 }}>{d.answer.slice(0, 800)}</div></details></li>)}
        </> : same?.length ? <>
          <li className="mute" style={{ border: 0 }}>현재 상담유형 지식 {same.length}건 · 검색어를 넣으면 전체에서 찾습니다</li>
          {same.slice(0, 10).map((d) => onOpen ? <li key={d.n} className="kq"><button className="kqb" onClick={() => onOpen(d)} title="가운데 칸에 크게 보기"><span className="t">#{d.n} {d.title}</span></button></li> : <li key={d.n}><div className="t">#{d.n} {d.title}</div><div className="mute" style={{ fontSize: 12 }}>{d.channel}</div>
            <details><summary style={{ fontSize: 12.5, cursor: 'pointer' }}>답변 보기</summary><div style={{ whiteSpace: 'pre-line', fontSize: 13, marginTop: 4 }}>{d.answer.slice(0, 600)}</div></details></li>)}
        </> : <li className="mute" style={{ border: 0 }}>상담 중 직접 찾아볼 지식을 검색합니다. 추천 지식과 같은 색인(키워드+벡터)을 씁니다.</li>}
      </ul>
    </div>
  )
}

/**
 * 추천 지식 목록. 발화마다 순위가 바뀌어도 상담사가 읽던 문서를 잃지 않게 한다.
 * - 마우스를 올렸거나 원문을 펼친 동안은 목록을 멈추고 "새 추천 N건" 알림만 띄운다.
 * - 고정(📌)하거나 [상담에 활용]한 문서는 맨 위에 남는다.
 * - 새로 들어온 문서는 NEW, 밀려난 문서는 아래 "이전 추천"에 모인다(최대 5건).
 */
export function RecList({ recs, callId, words, say, typeCode, mid }: { recs: Rec[]; callId: string; words: string[]; say: (m: string) => void; typeCode?: string; mid?: React.ReactNode }) {
  const [shown, setShown] = useState<Rec[]>([]), [pending, setPending] = useState<Rec[] | null>(null)
  const [pins, setPins] = useState<Rec[]>([]), [prev, setPrev] = useState<Rec[]>([]), [fresh, setFresh] = useState<Set<number>>(new Set())
  const [hover, setHover] = useState(false), [open, setOpen] = useState<Set<number>>(new Set())
  const seen = useRef<Set<number>>(new Set()), shownRef = useRef<Rec[]>([])
  const hold = hover || open.size > 0
  useEffect(() => { setShown([]); setPending(null); setPins([]); setPrev([]); setFresh(new Set()); setOpen(new Set()); seen.current = new Set(); shownRef.current = [] }, [callId])
  const apply = (all: Rec[]) => {
    const next = all.slice(0, 1) // 지금 대화에 가장 맞는 1건만 크게 보이고, 밀려난 추천은 아래 목록에 쌓인다
    const nn = new Set(next.map((r) => r.n))
    const nw = new Set(next.filter((r) => !seen.current.has(r.n)).map((r) => r.n))
    if (seen.current.size === 0) nw.clear() // 첫 추천은 모두 새것이라 표시하지 않는다
    next.forEach((r) => seen.current.add(r.n))
    const gone = shownRef.current.filter((r) => !nn.has(r.n))
    setPrev((p) => [...gone, ...p.filter((x) => !gone.some((g) => g.n === x.n))].filter((x) => !nn.has(x.n)).slice(0, 10))
    setPins((ps) => ps.map((x) => next.find((r) => r.n === x.n) || x)) // 고정 문서도 최신 점수·근거로
    shownRef.current = next; setShown(next); setPending(null); setFresh(nw)
  }
  useEffect(() => { if (!recs.length && !shownRef.current.length) return; const same = (recs[0]?.n ?? '') + '' === (shownRef.current[0]?.n ?? '') + ''; if (hold && shownRef.current.length && !same) setPending(recs); else if (!hold || !shownRef.current.length) apply(recs) }, [recs]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!hold && pending) apply(pending) }, [hold]) // eslint-disable-line react-hooks/exhaustive-deps
  const pin = (r: Rec, on: boolean) => setPins((ps) => on ? (ps.some((x) => x.n === r.n) ? ps : [...ps, r]) : ps.filter((x) => x.n !== r.n))
  const toggle = (n: number, o: boolean) => setOpen((s) => { const t = new Set(s); if (o) t.add(n); else t.delete(n); return t })
  const list = [...pins, ...shown.filter((r) => !pins.some((p) => p.n === r.n))]
  const pendNew = pending ? pending.filter((r) => !shown.some((x) => x.n === r.n)).length : 0
  const card = (r: Rec, i: number, old?: boolean) => <RecCard key={r.n} r={r} top={!old && i === 0} callId={callId} words={words} say={say} typeHit={!!typeCode && r.code === typeCode}
    pinned={pins.some((p) => p.n === r.n)} isNew={fresh.has(r.n)} old={old} onPin={(on) => pin(r, on)} onOpen={(o) => toggle(r.n, o)} />
  return (
    <div className="reclist" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {pending && <button className="recNew" onClick={() => apply(pending)}>{pendNew ? '새 추천 지식' : '추천이 바뀌었습니다'} · 보기 <small>읽는 동안 목록을 멈춰 두었습니다</small></button>}
      {list.length ? list.map((r, i) => card(r, i)) : <p className="empty">대화 흐름에 맞춰 KMS 지식과 근거 문단을 추천합니다.</p>}
      {mid}
      <PrevRecs items={prev.filter((r) => !pins.some((p) => p.n === r.n))} render={(r) => card(r, 0, true)} />
    </div>
  )
}

function RecCard({ r, top, callId, words, say, pinned, isNew, old, onPin, onOpen, typeHit }: { r: Rec; top?: boolean; callId: string; words: string[]; say: (m: string) => void; pinned?: boolean; isNew?: boolean; old?: boolean; onPin?: (on: boolean) => void; onOpen?: (open: boolean) => void; typeHit?: boolean }) {
  const qc = useQueryClient()
  const [fb, setFb] = useState(0), [cp, setCp] = useState('상담에 활용'), [raw, setRaw] = useState(false)
  const vote = async (v: number) => { await api(`/calls/${callId}/feedback`, { method: 'POST', json: { kmsNo: r.n, vote: v } }); setFb(v); qc.invalidateQueries({ queryKey: ['feedback'] }); useCall.getState().addLog(`피드백: KMS #${r.n} ${v > 0 ? '적합' : '부적합'}`) }
  return (
    <div className={'kc2' + (top ? ' top' : '') + (pinned ? ' pin' : '') + (old ? ' old' : '')}>
      <div className="hd">{top && <span className="badge kndb">업무지식</span>}<span className="no">#{r.n}</span><span className="tt">{r.title}</span>{isNew && <span className="badge new">NEW</span>}{(r.dup?.length || r.conflict || r.date) ? <span className="tags"><DocBadges d={r} /></span> : null}
        {onPin && <button className={'pinb' + (pinned ? ' on' : '')} aria-pressed={!!pinned} title={pinned ? '고정 해제' : '맨 위에 고정'} aria-label={pinned ? '고정 해제' : '맨 위에 고정'} onClick={() => onPin(!pinned)}>📌</button>}</div>
      <div className="ev"><Mark s={r.evidence} words={words} /></div>
      {raw && <pre className="raw">{r.answer.replace(/\n{2,}/g, '\n')}</pre>}
      <div className="ft"><button className="rawb" aria-expanded={raw} onClick={() => { setRaw(!raw); onOpen?.(!raw); if (!raw) recEvent(callId, 'doc', r.n, 'open') }}>{raw ? '원문 닫기 ▴' : '원문 보기 ▾'}</button>
        <span className="src" title={`근거 문서 · ${r.path} · ${r.channel}`}>{typeHit && <span className="tmatch" title="지금 상담유형(실시간 분류·상담사 지정)과 같은 유형의 지식">✓ 유형 일치</span>}<DocLink n={r.n} title={r.title} hl={r.evidence} callId={callId} kind="doc" label="근거 문서" /> <span className="pth">{r.path}</span></span>
        <button className="ghost sm" onClick={() => vote(1).catch((e) => say(e.message))} aria-pressed={fb > 0}>{fb > 0 ? '적합 반영' : '적합'}</button>
        <button className="ghost sm" onClick={() => vote(-1).catch((e) => say(e.message))} aria-pressed={fb < 0}>{fb < 0 ? '부적합 반영' : '부적합'}</button>
        <button className={(top ? 'pri' : 'soft') + ' sm'} onClick={async () => { onPin?.(true); recEvent(callId, 'doc', r.n, 'adopt'); try { await navigator.clipboard.writeText(r.lead); setCp('복사됨 · 고정') } catch { setCp('고정됨') } }}>{cp}</button>
      </div>
    </div>
  )
}

/** copy: 항목마다 복사 아이콘. onFill: CCAP 입력칸에 반영(iframe 모드, 체크한 후속 조치 포함한 값). */
export function SummaryEditor({ snap, onCcap, say, copy, onFill, memo }: { snap: Snapshot; onCcap?: () => void; say: (m: string) => void; copy?: boolean; onFill?: (v: { inquiry: string; action: string; result: string }) => void; memo?: string }) {
  const s = snap.summary!
  const [v, setV] = useState({ inquiry: s.inquiry, action: s.action, result: s.result })
  const [note, setNote] = useState(s.confirmed ? '확정됨' : '상담사가 고친 내용은 확정 시 수정 이력으로 남습니다.')
  useEffect(() => { setV({ inquiry: s.inquiry, action: s.action, result: s.result }) }, [s.inquiry, s.action, s.result])
  const fus = s.followUps || []
  const [fuOn, setFuOn] = useState<Set<number>>(() => new Set(fus.map((_, i) => i)))
  useEffect(() => { setFuOn(new Set((s.followUps || []).map((_, i) => i))) }, [s.followUps])
  const withFu = () => {
    // 체크한 약속·후속 조치는 '상담 결과' 끝에 한 줄로 붙인다 (이미 들어 있으면 그대로)
    const pick = fus.filter((_, i) => fuOn.has(i)).map((f) => f.text).filter((t) => !v.result.includes(t))
    return { pick, body: pick.length ? { ...v, result: (v.result.trim() + '\n후속 조치: ' + pick.join(' / ')).trim() } : v }
  }
  const confirm = async () => {
    const { pick, body } = withFu()
    try { const r = await api(`/calls/${snap.callId}/summary`, { method: 'PUT', json: body }); setV(body); setNote('확정됨' + (r.agentEdited ? ' · 상담사 수정 반영' : '') + (pick.length ? ` · 후속 조치 ${pick.length}건 포함` : '') + ' · CCAP 저장 대기'); useCall.getState().addLog('요약 확정') } catch (e: any) { say(e.message) }
  }
  const ta = snap.analysis?.ta, EM: Record<string, string> = { neg: '불만', pos: '긍정', neu: '중립' }
  const first = ta?.trend?.[0], last = ta?.trend?.[ta.trend.length - 1]
  const dur = s.durationSec ?? 0, ct = s.consultType
  return <>
    <label>문의 내용{copy && <CopyBtn text={v.inquiry} what="문의 내용" say={say} />}</label><textarea value={v.inquiry} onChange={(e) => setV({ ...v, inquiry: e.target.value })} />
    <label>처리 내용{copy && <CopyBtn text={v.action} what="처리 내용" say={say} />}</label><textarea value={v.action} onChange={(e) => setV({ ...v, action: e.target.value })} />
    {(memo || snap.memo || '').trim() && !s.confirmed && <button type="button" className="sm soft memoIn" onClick={() => { const m = (MEMO.get(snap.callId) || snap.memo || '').trim(); if (!m) return; if (v.action.includes(m)) { say('메모가 이미 처리 내용에 들어 있습니다'); return } setV({ ...v, action: (v.action.trim() ? v.action.trim() + '\n' : '') + '[상담 메모] ' + m }) }}>메모를 처리 내용에 넣기</button>}
    <label>상담 결과{copy && <CopyBtn text={withFu().body.result} what="상담 결과(체크한 후속 조치 포함)" say={say} />}</label><textarea value={v.result} onChange={(e) => setV({ ...v, result: e.target.value })} />
    {onFill && <div className="fillR"><button className="pri" onClick={() => onFill(withFu().body)}>CCAP에 반영</button><span className="mute">상담유형·문의·처리 내용을 CCAP 입력칸에 채웁니다. 안 되면 항목 옆 복사 아이콘을 쓰세요.</span></div>}
    <div className="sumX">
      <section className="sinf" aria-label="상담 정보">
        <h4>상담 정보</h4>
        <dl>
          <dt>통화 시간</dt><dd>{dur ? `${Math.floor(dur / 60)}분 ${dur % 60}초` : '-'} · 발화 {snap.segments.length}건</dd>
          <dt>상담유형</dt><dd>{ct ? <>{ct.large} › {ct.middle} › <b>{ct.small}</b> <span className="mute">{ct.code}</span> <span className={'badge ' + (ct.by === 'agent' ? 'g' : '')}>{ct.by === 'agent' ? '상담사 지정' : 'AI 분류'}</span></> : '-'}</dd>
          <dt>고객 감정</dt><dd>{(s as any).emotion?.by === 'engine' && (s as any).emotion.trend?.length ? <>{(s as any).emotion.start} → {(s as any).emotion.peak && (s as any).emotion.peak !== (s as any).emotion.start && (s as any).emotion.peak !== (s as any).emotion.end ? <>{(s as any).emotion.peak} → </> : null}<b>{(s as any).emotion.end}</b>{(s as any).emotion.summary && <div className="mute" style={{ fontSize: 12.5 }}>{(s as any).emotion.summary}</div>}</> : ta ? <>{first && <span className={'emo ' + first}><i />{EM[first]}</span>}{first !== last && last && <> → <span className={'emo ' + last}><i />{EM[last]}</span></>}{ta.negCount > 0 && <span className="mute"> · 불만 {ta.negCount}회</span>}</> : '-'}</dd>
          <dt>참조 KMS</dt><dd>{s.kmsDocs?.length ? <ul className="kd">{s.kmsDocs.map((d) => <li key={d.n}><b>#{d.n}</b> {d.title}</li>)}</ul> : s.recommendedKms.length ? s.recommendedKms.map((n) => '#' + n).join(' ') : '-'}</dd>
          <dt>키워드</dt><dd>{s.keywords.length ? s.keywords.map((k) => <span key={k} className="chip">{k}</span>) : '-'}</dd>
        </dl>
      </section>
      <section className="sfu" aria-label="약속·후속 조치">
        <h4>약속·후속 조치 <span className="mute">{fus.length ? '체크한 항목은 확정 시 상담 결과에 들어갑니다' : ''}</span></h4>
        {fus.length ? <ul>{fus.map((f, i) => <li key={i}><label><input type="checkbox" checked={fuOn.has(i)} onChange={(e) => setFuOn((o) => { const t = new Set(o); if (e.target.checked) t.add(i); else t.delete(i); return t })} />
          <span>{f.text}{f.idx != null && <small> 발화 #{f.idx + 1}</small>}{f.src === 'engine' && <small> AI</small>}</span></label></li>)}</ul>
          : <p className="mute">상담사가 고객에게 약속한 후속 조치가 없습니다.</p>}
      </section>
    </div>
    <div className="row"><button className={onFill ? '' : 'pri'} onClick={confirm}>확정</button>{onCcap && <button onClick={onCcap}>CCAP 저장 미리보기</button>}</div>
    <p className="note">{note}</p>
  </>
}

/** 복사 아이콘: CCAP 가 메시지를 받지 못할 때 붙여넣기용. */
export function CopyBtn({ text, what, say }: { text: string; what: string; say: (m: string) => void }) {
  const [ok, setOk] = useState(false)
  const go = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    try { await navigator.clipboard.writeText(text) } catch {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove() // iframe 에서 clipboard 권한이 없을 때
    }
    setOk(true); say(`${what}을(를) 복사했습니다. CCAP 입력칸에 붙여넣으세요`); setTimeout(() => setOk(false), 1500)
  }
  return <button type="button" className={'cpy' + (ok ? ' ok' : '')} onClick={go} title={`${what} 복사`} aria-label={`${what} 복사`}>{ok ? '✓' : <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="5" y="5" width="9" height="9" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M11 3.5V3a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 2 3v6A1.5 1.5 0 0 0 3.5 10.5H4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>}</button>
}

/** 시연용 응대 품질 (백엔드 Scenarios.variant). 감점 사유·모범 화법 확인용. */
export const VR: [string, string][] = [['', '모범 응대'], ['noVerify', '본인 확인 누락'], ['noGreet,noClose', '첫인사·끝인사 누락'], ['noEmpathy', '공감 표현 없음'], ['ban', '금지어 사용'], ['pii', '개인정보 복창'], ['dropCond,vague', '조건 누락·부정확 안내'], ['noGreet,noVerify,noEmpathy,ban,pii,dropCond,noClose', '종합 미흡 (여러 항목)']]

const QM: Record<string, string> = { kw_all: '키워드 모두', kw_any: '키워드 하나 이상', kw_ban: '금지어', order: '순서', kms: 'KMS 일치', cond: '핵심 조건', pii: '개인정보 복창', ipcc: 'IPCC 통계' }

/** 통화 종료 후: 이 통화를 상담사 팀의 평가기준(루브릭)으로 AutoQA 채점한 항목별 결과. 통화 중: 실시간 점검. */
function QaNow({ snap }: { snap: Snapshot }) {
  const q = snap.qa
  const [onlyLost, setOnlyLost] = useState(false), [openId, setOpenId] = useState<string | null>(null)
  if (q) {
    const st = (x: typeof q.items[number]) => x.flag ? ['bad', '감지'] : (x.sc ?? 0) >= x.w ? ['done', '이행'] : (x.sc ?? 0) > 0 ? ['part', '부분'] : ['miss', '미이행']
    const items = q.items.filter((x) => x.w > 0)
    const cats = [...new Set(items.map((x) => x.a))]
    const sum = (xs: typeof items) => [xs.reduce((t, x) => t + (x.sc ?? 0), 0), xs.reduce((t, x) => t + x.w, 0)]
    const lostN = items.filter((x) => (x.sc ?? 0) < x.w || x.flag).length
    const segs = snap.segments || []
    const ru = q.rubric, fmt = (n: number) => (Math.round(n * 10) / 10).toString()
    const pending = q.engine !== 'llm' && q.llm
    const isLost = (x: typeof items[number]) => (x.sc ?? 0) < x.w || x.flag
    const lost = items.filter(isLost).sort((a, b) => (b.w - (b.sc ?? 0)) - (a.w - (a.sc ?? 0)))
    const lostPt = lost.reduce((t, x) => t + x.w - (x.sc ?? 0), 0)
    const verdict = q.notes.find((n) => n.includes('총평:'))?.replace(/^.*총평:\s*/, '')
    const jump = (id: string) => { setOnlyLost(false); setOpenId(id); setTimeout(() => { const el = document.getElementById('aqa-' + id), sc = el?.closest('.scroll') as HTMLElement | null; if (el && sc) sc.scrollTo({ top: sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 40, behavior: 'smooth' }) }, 30) }
    return <div className="aqa">
      <div className="qsc"><span className="big">{fmt(q.total)}</span><span className={'gr ' + q.grade}>{q.grade}</span><StatusBadge s={q.status} />
        <span className="mute" style={{ fontSize: 12.5 }}>신뢰도 {q.conf}%</span>
        <span className={'badge ' + (q.engine === 'llm' ? 'g dot' : pending ? 'w dot' : '')} title={pending ? '규칙 엔진 결과를 먼저 보여 주고, LLM 채점이 끝나면 바뀝니다' : ''}>{q.engine === 'llm' ? 'WiseN AutoQA (LLM)' : pending ? '규칙 엔진 · AutoQA 채점 중…' : (q as any).aiFailed ? '규칙 채점 · ' + (q as any).aiFailed : '규칙 엔진'}</span></div>
      <p className="aqaM">{ru ? <>평가기준 <b>{ru.name}</b> v{ru.version}{ru.std ? ` · ${ru.std}` : ''}{ru.th ? ` · 합격 ${ru.th.pass}점 · 검수 기준 ${ru.th.review}점` : ''}</> : '평가기준 기본'}{q.path ? ` · 상담유형 ${q.path}` : ''}{q.doc ? ` · 근거 KMS #${q.doc}` : ''}</p>
      {q.reasons.length > 0 && <p className="aqaR">2차 검수 사유: {q.reasons.join(' · ')}</p>}
      <div className={'aqaL' + (lost.length ? '' : ' none')}>
        <h4>{lost.length ? <>감점 요약 <b>−{fmt(lostPt)}점</b> · {lost.length}개 항목</> : '감점 없음 · 모든 항목 만점입니다'}</h4>
        {verdict && <p className="vd"><span>AI 총평</span>{verdict}</p>}
        {lost.length > 0 && <ul>{lost.map((x) => <li key={x.id}><button onClick={() => jump(x.id)} title="항목으로 이동">
          <span className="pt">−{fmt(x.w - (x.sc ?? 0))}</span><span className="nm">{x.n}{x.crit && <span className="badge b">중대</span>}</span><span className="rs">{x.why || '사유 없음'}</span></button></li>)}</ul>}
      </div>
      <div className="aqaC">{cats.map((c) => { const [a, b] = sum(items.filter((x) => x.a === c)); return <span key={c} className={a >= b ? 'ok' : a > 0 ? 'lo' : 'zero'}>{c} <b>{fmt(a)}/{b}</b></span> })}</div>
      <div className="aqaT"><b>항목별 결과 {items.length}개</b><label><input type="checkbox" checked={onlyLost} onChange={(e) => setOnlyLost(e.target.checked)} /> 감점 항목만 ({lostN})</label></div>
      {cats.map((c) => {
        const xs = items.filter((x) => x.a === c && (!onlyLost || (x.sc ?? 0) < x.w || x.flag)); if (!xs.length) return null
        return <div key={c} className="aqaG"><h4>{c}</h4>
          {xs.map((x) => { const [k, n] = st(x), ri = ru?.items[x.id], op = openId === x.id
            const ls = isLost(x)
            return <div key={x.id} id={'aqa-' + x.id} className={'aqaI ' + k + (op ? ' open' : '')}>
              <button className="row" aria-expanded={op} onClick={() => setOpenId(op ? null : x.id)}>
                <span className="nm">{x.n}{x.crit && <span className="badge b">중대</span>}{ri?.m && <small>{QM[ri.m] || ri.m}</small>}</span>
                <span className="bar"><i style={{ width: `${x.w ? 100 * (x.sc ?? 0) / x.w : 0}%` }} /></span>
                <span className="s">{fmt(x.sc ?? 0)}/{x.w}</span><span className={'jd ' + k}>{n}</span></button>
              <p className="why">{x.why}</p>
              {op && <div className="det">
                {ls && <p className="ln why2"><b>감점 사유</b>{x.why || '사유 없음'} <span className="mute">(−{fmt(x.w - (x.sc ?? 0))}점)</span></p>}
                {!ls && ri?.tip && <p className="ln"><b>평가 기준</b>{ri.tip}</p>}
                <p className="ln lb"><b>근거 발화</b></p>
                {x.ev?.length ? <ul className="evs">{[...new Set(x.ev)].map((i) => { const g = segs.find((y) => y.idx === i) ?? segs[i]; return <li key={i}><span className="no">#{i + 1}</span><span className="who">{g?.r === 'c' ? '고객' : '상담사'}</span>{g?.t ?? ''}</li> })}</ul>
                  : <p className="mute ln0">해당 발화 없음{ls ? ' · 통화에서 이 항목을 이행한 발화를 찾지 못했습니다' : ''}</p>}
                {ls && <p className="ln tip"><b>모범 화법</b>{ri?.tip || '평가기준 모범 문구가 등록되지 않았습니다'}</p>}
              </div>}
            </div> })}
        </div>
      })}
      {q.notes.length > 0 && <p className="note">{q.notes.join(' · ')}</p>}
    </div>
  }
  const checks = snap.analysis?.checks || []
  if (!checks.length) return <p className="empty">통화가 시작되면 평가기준(루브릭) 항목을 실시간으로 점검하고, 끝나면 자동 채점해 2차 검수 여부를 판정합니다.</p>
  const st = (x: typeof checks[number]) => [x.st, ({ now: '진행 중', bad: '감지', done: '이행', part: '부분', miss: '미이행' } as const)[x.st]]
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

/** 필수 안내 체크리스트 (상담사용): 이행 상태만, 점수·배점 없음. 누르면 근거 발화로 이동 */
function LiveChecks({ snap }: { snap: Snapshot }) {
  const all = snap.analysis?.checks || [], items = all.filter((x) => !x.post)
  if (!items.length) return <p className="empty">통화가 시작되면 첫인사·공감 표현·본인 확인·금지어·끝인사를 했는지 자동으로 확인합니다.</p>
  const end = snap.ended || !!snap.summary
  const lb = (x: typeof items[number]) => end && x.st === 'now' ? ['miss', '빠짐'] as const : x.ban ? (x.st === 'bad' ? ['bad', '주의'] : ['done', '지킴']) : ({ done: ['done', '완료'], part: ['part', '일부'], miss: ['miss', '빠짐'], now: ['now', '아직'], bad: ['bad', '주의'] } as const)[x.st]
  const go = (ev: number[]) => {
    const i = ev[0]; if (i === undefined) return
    const el = document.querySelector<HTMLElement>(`#wcon .s-tx .m[data-i="${i}"]`) || document.querySelectorAll<HTMLElement>('#wcon .s-tx .m')[i]
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash')
  }
  const ok = items.filter((x) => lb(x)[0] === 'done').length
  return <>
    <div className="ckp"><div className="bar6 ok"><i style={{ width: `${100 * ok / items.length}%` }} /></div><b>{ok} / {items.length}</b></div>
    <ul className="ckl lck">
      {items.map((x) => { const [c, n] = lb(x); const can = x.ev.length > 0; return <li key={x.id} className={c}>
        <button type="button" disabled={!can} onClick={() => go(x.ev)} title={can ? '눌러서 이 말을 한 대화 위치로 이동' : x.why || undefined}><i />{x.n.replace(/\s*\(.*\)/, '')}{x.crit && <span className="crit">필수</span>}<b>{n}</b></button></li> })}
    </ul>
    {all.some((x) => x.post) && <p className="note">정확한 안내·핵심 조건 안내는 통화가 끝난 뒤 확인합니다.</p>}
  </>
}

/** 통화별 메모 (카드를 숨겨도 남도록 화면 밖에 보관). 서버는 개인정보를 마스킹해 저장한다 */
const MEMO = new Map<string, string>()
export const memoOf = (callId: string) => MEMO.get(callId) || ''
function MemoCard({ callId, init, ended }: { callId: string; init: string; ended: boolean }) {
  const [v, setV] = useState(() => MEMO.get(callId) ?? init), [st, setSt] = useState(''), t = useRef(0)
  useEffect(() => { const x = MEMO.get(callId) ?? init; setV(x); MEMO.set(callId, x); setSt('') }, [callId]) // eslint-disable-line
  const save = (x: string) => { window.clearTimeout(t.current); setSt('저장 중…'); t.current = window.setTimeout(() => {
    api<{ memo: string; masked: number }>(`/calls/${callId}/memo`, { method: 'PUT', json: { text: x } }).then((r) => {
      if (r.masked > 0 && MEMO.get(callId) === x) { MEMO.set(callId, r.memo); setV(r.memo) }
      setSt(r.masked > 0 ? `저장됨 · 개인정보 ${r.masked}건 마스킹` : '저장됨')
    }).catch((e) => setSt('저장하지 못했습니다: ' + e.message)) }, 800) }
  return <div className="memoB">
    <textarea value={v} placeholder="통화 중 기억할 내용을 적어 두세요. 요약을 확정할 때 상담 기록에 함께 남습니다. 주민번호·전화번호 같은 개인정보는 저장할 때 마스킹됩니다." aria-label="상담 메모"
      onChange={(e) => { setV(e.target.value); MEMO.set(callId, e.target.value); save(e.target.value) }} />
    <p className="note">{st || (ended ? '요약 확정됨 · 고치면 상담 기록에도 반영됩니다' : 'AI Summary 의 [메모를 처리 내용에 넣기]로 요약에 옮길 수 있습니다')}</p>
  </div>
}

/** 공지 바: 한 줄로 흐르고(마우스를 올리면 멈춤), 움직임 줄이기 설정이면 5초마다 넘긴다. 누르면 전체 내용 */
function NoticeBar({ list, onOpen }: { list: any[]; onOpen: (n: any) => void }) {
  const [i, setI] = useState(0), [hold, setHold] = useState(false)
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  useEffect(() => { if (!still || hold || list.length < 2) return; const t = setInterval(() => setI((x) => (x + 1) % list.length), 5000); return () => clearInterval(t) }, [still, hold, list.length])
  if (!list.length) return <><h2><HIc n="msg" />공지 · 뉴스</h2><p className="empty ntcE0">지금 게시 중인 공지가 없습니다.</p></>
  const it = (n: any) => <button key={n.id} type="button" className={'ntcI' + (n.urgent ? ' urg' : '')} onClick={() => onOpen(n)} title="눌러서 전체 내용 보기">{n.urgent && <span className="badge b">긴급</span>}<b>{n.title}</b><span className="mute">{n.body.split('\n')[0].slice(0, 80)}</span></button>
  return <>
    <h2><HIc n="msg" />공지 · 뉴스 <span className="sub">{list.length}건</span>{list.some((n) => n.urgent) && <span className="badge b">긴급 {list.filter((n) => n.urgent).length}</span>}</h2>
    <div className={'ntcT' + (still ? ' still' : '')} onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
      {still ? it(list[i % list.length]) : <div className="ntcR" style={{ animationDuration: `${Math.max(18, list.length * 12)}s` }}>{list.map(it)}{list.map((n) => <span key={'d' + n.id} aria-hidden="true" style={{ display: 'contents' }}>{it(n)}</span>)}</div>}
    </div>
  </>
}
interface SimCase { callId: string; date: string; title: string; type: string; similarity: number; why: string[]; inquiry: string; action: string; result: string }
/** 비슷한 지난 통화 3건. 누르면 처리 내용과 결과 */
function SimCard({ list, started }: { list?: SimCase[]; started: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!started) return <p className="empty">고객이 문의를 말하면 비슷한 지난 통화를 찾아 어떻게 처리했는지 보여 줍니다.</p>
  if (!list) return <p className="empty">찾는 중…</p>
  if (!list.length) return <p className="empty">비슷한 지난 상담을 찾지 못했습니다.</p>
  return <div className="histB">
    <ul className="histL simL">{list.map((x) => <li key={x.callId} className={open === x.callId ? 'on' : ''}>
      <button type="button" onClick={() => setOpen(open === x.callId ? null : x.callId)} aria-expanded={open === x.callId}>
        <span className="d"><b>{x.similarity}%</b><br /><span className="mute">{x.date.slice(2).replace(/-/g, '.')}</span></span>
        <span className="b"><b>{x.type || x.title}</b><span className="q">{x.inquiry}</span><span className="r">{x.why.join(' · ')}</span></span>
      </button>
      {open === x.callId && <dl><dt>처리</dt><dd>{x.action || '-'}</dd><dt>결과</dt><dd>{x.result || '-'}</dd></dl>}
    </li>)}</ul>
    <p className="note">품질 기준을 통과한 통화에서만 찾고, 개인정보는 마스킹해 보여 줍니다.</p>
  </div>
}

/** 고객 이전 상담 (최근 순). 같은 유형이 최근 30일에 있으면 반복 문의로 알린다. 누르면 처리 내용까지 */
function HistCard({ verified, data, cur }: { verified: boolean; data: any; cur: string }) {
  const [open, setOpen] = useState<number | null>(null)
  if (!verified) return <p className="empty">고객 본인확인이 끝나면 이 고객의 이전 상담(날짜, 유형, 요약, 처리 결과)을 보여 줍니다.</p>
  if (!data) return <p className="empty">불러오는 중…</p>
  const items: any[] = data.items || []
  if (!items.length) return <p className="empty">이 고객의 이전 상담 기록이 없습니다.</p>
  // 반복 문의: 최근 30일에 같은 소분류가 2건 이상이면 이력이 뜨자마자, 아니면 지금 상담유형과 같은 건이 있을 때 (통화 중 분류가 바뀌어도 놓치지 않게)
  const month = Date.now() - 30 * 864e5, recent = items.filter((x) => Date.parse(x.at) >= month && x.type?.small)
  const cnt: Record<string, number> = {}; recent.forEach((x) => { cnt[x.type.small] = (cnt[x.type.small] || 0) + 1 })
  const top = Object.entries(cnt).sort((p, q) => q[1] - p[1])[0]
  const [repT, rep] = top && top[1] >= 2 ? top : cur && cnt[cur] ? [cur, cnt[cur]] : ['', 0]
  const d = (v: string) => { const t = new Date(v); return `${t.getFullYear() % 100}.${String(t.getMonth() + 1).padStart(2, '0')}.${String(t.getDate()).padStart(2, '0')}` }
  return <div className="histB">
    {rep > 0 && <p className="histW"><Ic n="alert" />최근 30일 같은 유형({repT}) 문의 {rep}회 · 반복 문의입니다</p>}
    <ul className="histL">{items.map((x, i) => <li key={x.id ?? i} className={open === i ? 'on' : ''}>
      <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
        <span className="d">{d(x.at)}<br /><span className="mute">{x.channel}</span></span>
        <span className="b"><b>{x.type?.small || '-'}</b>{x.sample && <span className="badge">예시</span>}<span className="q">{x.inquiry}</span>{x.result && <span className="r">→ {x.result}</span>}</span>
      </button>
      {open === i && <dl><dt>문의</dt><dd>{x.inquiry}</dd><dt>처리</dt><dd>{x.action || '-'}</dd><dt>결과</dt><dd>{x.result || '-'}</dd><dt>상담사</dt><dd>{x.agentName || '-'} · {x.type?.large} › {x.type?.middle} › {x.type?.small}</dd></dl>}
    </li>)}</ul>
    <p className="note">{items.some((x) => x.sample) ? '예시는 시연용 데이터입니다. ' : ''}{data.source || ''}</p>
  </div>
}

const ASK = ['고객이 책임자 연결을 요청합니다', '규정 밖 예외 처리가 가능한지 봐 주세요', '보상 기준 확인 부탁드립니다', '지금 통화 화면 봐 주세요']
/** 팀장 문의 채팅 (상담사 카드 · 모니터링 화면 공용). mine = 내가 쓰는 쪽 */
export function ChatCard({ callId, list, mine, open, say, quick = true }: { callId: string; list: any[]; mine: 'agent' | 'coach'; open: boolean; say: (m: string) => void; quick?: boolean }) {
  const [v, setV] = useState(''), [busy, setBusy] = useState(false), qc = useQueryClient(), ref = useRef<HTMLDivElement>(null)
  const unread = list.filter((m) => m.side !== mine && !m.readAt).length
  useEffect(() => { if (open && unread > 0) api(`/calls/${callId}/chat:read`, { method: 'POST' }).then(() => qc.invalidateQueries({ queryKey: ['chat', callId] })).catch(() => {}) }, [open, unread, callId]) // eslint-disable-line
  useEffect(() => { ref.current?.scrollTo({ top: 1e9 }) }, [list.length])
  const send = async (t: string) => {
    if (!t.trim()) return; setBusy(true)
    try { await api(`/calls/${callId}/chat`, { method: 'POST', json: { text: t } }); setV(''); qc.invalidateQueries({ queryKey: ['chat', callId] }) } catch (e: any) { say(e.message) } finally { setBusy(false) }
  }
  const other = mine === 'agent' ? '팀장에게' : '상담사에게'
  return <div className="chatB">
    <div className="chatL" ref={ref}>
      {list.length === 0 ? <p className="note">{mine === 'agent' ? '통화 중 판단이 어려울 때 팀장에게 바로 물어보세요. 팀장은 이 통화 화면을 보면서 답합니다.' : '상담사에게 코칭 메시지를 보냅니다. 상담사 화면의 팀장 문의 채팅에만 보이고 고객에게는 가지 않습니다.'}</p>
        : list.map((m) => <div key={m.id} className={'cm ' + (m.side === mine ? 'me' : 'you')}><div className="meta"><b>{m.fromName}</b> {m.at ? new Date(m.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : ''}{m.side === mine && m.readAt && <span className="mute"> · 읽음</span>}</div><div className="bub">{m.text}</div></div>)}
    </div>
    {quick && mine === 'agent' && list.length === 0 && <div className="chips">{ASK.map((q) => <button key={q} type="button" className="chip" onClick={() => send(q)} disabled={busy}>{q}</button>)}</div>}
    <form className="box" onSubmit={(e) => { e.preventDefault(); send(v) }}><input type="text" value={v} onChange={(e) => setV(e.target.value)} placeholder={other + ' 보낼 말 (개인정보는 마스킹)'} maxLength={1000} aria-label={other + ' 보낼 말'} /><button className="pri sm" disabled={busy || !v.trim()}>보내기</button></form>
  </div>
}

const RISK_WHY = ['폭언', '성희롱', '협박', '민원·소송', '책임자 요구', '업무 판단 필요']
const hm = (v?: string | null) => (v ? new Date(v).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '')
/** 위험 상담 알림: 상담사가 이유를 골라 [팀장 호출], 고객 발화 자동 감지 건도 같은 목록에 (팀장 확인 여부 표시) */
function RiskCard({ callId, list, ended, say }: { callId: string; list: any[]; ended: boolean; say: (m: string) => void }) {
  const [why, setWhy] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const send = async () => {
    setBusy(true)
    try { await api(`/calls/${callId}/risk`, { method: 'POST', json: { reason: why, note } }); setWhy(''); setNote(''); say('팀장에게 알렸습니다'); qc.invalidateQueries({ queryKey: ['risk', callId] }) } catch (e: any) { say(e.message) } finally { setBusy(false) }
  }
  const last = list[0]
  return <div className="riskB">
    {last && <p className={'riskLast' + (last.ackAt ? ' ack' : '')} title={last.reason + (last.text ? ' · ' + last.text : '')}><span className="st">{last.ackAt ? `${last.ackBy} 확인` : '확인 대기'}</span><span className="rs"><b>{last.kind === 'call' ? '호출' : '자동'}</b> {last.reason}</span></p>}
    <div className="box"><select value={why} onChange={(e) => setWhy(e.target.value)} aria-label="호출 이유" title="호출 이유"><option value="">이유</option>{RISK_WHY.map((w) => <option key={w} value={w}>{w}</option>)}</select><input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="메모 (선택)" title="한 줄 메모, 개인정보는 마스킹" maxLength={200} aria-label="호출 메모" />
      <button className="bad sm" onClick={send} disabled={busy || ended} aria-label="팀장 호출" title={ended ? '통화가 끝났습니다' : '팀장·관리자 화면에 바로 알림'}><Ic n="alert" />호출</button></div>
    {list.length === 0 ? <p className="note">고객 발화에서 폭언·협박·민원 위험 표현이나 강한 불만이 이어지면 자동으로 팀장에게 알립니다.</p>
      : <ul className="riskL riskS">{list.map((r) => <li key={r.id} className={r.ackAt ? 'ack' : ''}>
        <span className={'badge ' + (r.kind === 'call' ? 'b' : 'w')}>{r.kind === 'call' ? '호출' : '자동'}</span>
        <div><b>{r.reason}</b>{r.hits > 1 && <span className="mute"> · {r.hits}회</span>}{r.text && <p className="mute">{r.text}</p>}
          <p className="st">{hm(r.createdAt)} · {r.ackAt ? <span className="c-ok">{r.ackBy} 확인</span> : <span className="mute">팀장 확인 대기</span>}</p></div>
      </li>)}</ul>}
  </div>
}

function NoticeList({ list, pick }: { list: any[]; pick: any }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [])
  return <div className="ntcL" ref={ref}>{list.map((n) => <article key={n.id} className={(n.id === pick?.id ? 'on' : '') + (n.urgent ? ' urg' : '')}>
    <h3>{n.urgent && <span className="badge b">긴급</span>} {n.title}</h3>
    <p className="mute">{n.team || '전체'} · {n.authorName} · {n.createdAt ? new Date(n.createdAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}</p>
    <p className="bd">{n.body}</p></article>)}</div>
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

/** 상담유형: AI 후보 2개(1·2순위)와 상담사 확정. 고르면 추천 지식·요약·CCAP 가 그 유형을 따른다. */
export function ClsBox({ cls, kw, callId, say }: { cls: NonNullable<Snapshot['analysis']>['classification'] & {}; kw: string[]; callId: string; say: (m: string) => void }) {
  const [find, setFind] = useState(false), [q, setQ] = useState(''), [busy, setBusy] = useState(false)
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types'), enabled: find, staleTime: 300_000 })
  const cands = cls.candidates?.length ? cls.candidates : [cls, ...(cls.alt ? [cls.alt] : [])]
  const sel = cls.selected, cur = sel || cands[0]
  const choose = async (code: string | null) => {
    setBusy(true)
    try { await api(`/calls/${callId}/classification`, { method: 'PUT', json: { code } }); setFind(false); setQ(''); say(code ? '상담유형을 확정했습니다. 추천 지식을 다시 찾습니다' : 'AI 자동 분류로 되돌렸습니다') } catch (e: any) { say(e.message) } finally { setBusy(false) }
  }
  const hits = (types || []).filter((t) => !q.trim() || `${t.code} ${t.large} ${t.middle} ${t.small}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
  const path = (t: { large: string; middle: string; small: string }) => `${t.large} › ${t.middle} › ${t.small}`
  return (
    <div className="cls">
      <div className="path" title={path(cur)}>{cur.large}<em>›</em>{cur.middle}<em>›</em>{cur.small}</div>
      <div className="clsH"><span className="code">{cur.code}</span>{sel ? <span className="badge g dot">상담사 확정 {sel.at?.slice(0, 5)}</span> : (cls as any).final ? <span className="badge g" title="통화가 끝나 통화 전체를 기준으로 정한 최종 유형입니다. AI Summary 의 상담유형과 같습니다">통화 전체 기준</span> : <span className="badge p">AI 1순위 {cands[0]?.confidence ?? 0}%</span>}
        {sel && <button className="lnk" disabled={busy} onClick={() => choose(null)}>AI 자동으로</button>}
        {!find && <button className="lnk r" onClick={() => setFind(true)}>다른 유형 선택</button>}</div>
      <ol className="cands" aria-label="상담유형 후보">
        {cands.slice(0, 2).map((c, i) => {
          const on = (sel ? sel.code : cands[0].code) === c.code
          return <li key={c.code + (on ? ':on' : '')} className={on ? 'on' + (sel ? ' by' : '') : ''} onClick={on || busy ? undefined : () => choose(c.code)} title={on ? undefined : '눌러서 이 유형으로 확정'}>
            <span className="rk">{i + 1}</span>
            <span className="nm" title={`${path(c)} · ${c.code}`}>{c.small}<small>{(c as any).aux ? '보조 · ' : ''}{c.middle}</small></span>
            <span className="bar6"><i style={{ width: `${c.confidence ?? 0}%` }} /></span><b>{c.confidence ?? 0}%</b>
            {on ? <span className="ok" aria-label="선택됨">✓</span> : <button className="soft sm" disabled={busy} onClick={(e) => { e.stopPropagation(); choose(c.code) }}>선택</button>}
          </li>
        })}
        {sel && !cands.slice(0, 2).some((c) => c.code === sel.code) && <li key={'sel:' + sel.code} className="on by"><span className="rk">✎</span><span className="nm" title={`${path(sel)} · ${sel.code}`}>{sel.small}<small>상담사 지정</small></span><span /><b /><span className="ok">✓</span></li>}
      </ol>
      {find && <div className="clsF">
        <input type="text" autoFocus placeholder="유형 이름이나 코드로 찾기 (예: 배송지연)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="상담유형 찾기" />
        <ul className="tsel">{types ? hits.length ? hits.map((t) => <li key={t.code}><button disabled={busy} onClick={() => choose(t.code)}><b>{t.middle} › {t.small}</b><small>{t.large} · {t.code}</small></button></li>) : <li className="mute">맞는 유형이 없습니다</li> : <li className="mute">불러오는 중…</li>}</ul>
        <button className="lnk" onClick={() => { setFind(false); setQ('') }}>닫기</button>
      </div>}
    </div>
  )
}
