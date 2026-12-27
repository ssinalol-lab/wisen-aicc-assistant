import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ms } from '../../lib/api'
import { HIc } from '../../components/Ic'

type Link = {
  baseUrl: string; wsUrl: string; keySet: boolean; keyHint: string
  stt: boolean; classify: boolean; summarize: boolean
  sampleRate: number; customerChannel: 'left' | 'right'; topK: number; classifyMs: number; summarizeMs: number
  active: { stt: boolean; classify: boolean; summarize: boolean }; updatedAt?: string; updatedBy?: string
  /** AI QA 채점 서버 (AutoQA) */
  qa?: { baseUrl: string; enabled: boolean; timeoutMs: number; active: boolean }
  /** 실시간 STT 엔진: WiseN STT(POC·WiseN STT 서버) 또는 Amazon Transcribe. AWS 키는 서버 환경 변수에만 */
  transcribe?: Tr
  /** WiseN AI 엔진 (Gemma 4·BGE-M3). 연결돼 있으면 분류·추천·답변·요약·AI QA 가 이 엔진으로 간다 */
  ai?: { remote: boolean; baseUrl: string; llm?: string; index?: string; model?: string; kmsCount?: number; qaRemote: boolean }
}
type Tr = { provider: 'wisen' | 'transcribe'; region: string; language: string; sampleRate: number; customerChannel: 'left' | 'right'; stability: string; vocabulary: string; keySet: boolean; keyHint: string; sessionToken: boolean; active: boolean; browserKeys?: boolean }
type Step = { name: string; ok: boolean; ms: number; detail: string }

/** [기능, POC API, POC 켜짐 키, AI 엔진 경로(비면 AI 엔진 미사용)] */
const MAP: [string, string, string, string][] = [
  ['실시간 STT (녹취 스트리밍)', 'WS /v1/stt', 'stt', ''],
  ['상담유형 분류 (1·2순위 후보)', 'POST /v1/classify', 'classify', 'POST /ta/analyze (BGE-M3)'],
  ['AI Summary (통화 종료)', 'POST /v1/summarize', 'summarize', 'POST /summary/consult (Gemma 4)'],
  ['TA 키워드·감정', '', '', 'POST /ta/analyze (BGE-M3)'],
  ['지식 추천 · 추천 답변', '', '', 'POST /assist/recommend · /assist/answer (Gemma 4)'],
  ['KMS 검색', '', '', 'POST /kms/search (BGE-M3 + Qdrant)'],
]

/** 통합 어드민 > 시스템 > 엔진 연동 설정: POC 연동 서버(상담 분석 API v1) 주소·API Key·기능별 사용 여부, 연결 시험. */
export default function EngineLink() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['engine-link'], queryFn: () => api<Link>('/admin/engine-link') })
  // 실시간 STT 의 실제 상태 (백엔드: WiseN STT 서버가 설정돼 있는지, 아니면 내장 시뮬레이터인지)
  const { data: eng0 } = useQuery({ queryKey: ['engines'], queryFn: () => api<any>('/system/engines'), enabled: !!data && !(data as any).browser })
  const [v, setV] = useState<Link | null>(null), [key, setKey] = useState(''), [show, setShow] = useState(false)
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(''), [res, setRes] = useState<{ ok: boolean; steps: Step[]; wsUrl: string } | null>(null)
  const [tSum, setTSum] = useState(true), [tStt, setTStt] = useState(true)
  const [q, setQ] = useState({ baseUrl: '', enabled: false, timeoutMs: 30000 })
  const [tr, setTr] = useState<Tr | null>(null)
  const [ak, setAk] = useState({ id: '', secret: '', token: '' }) // 단독 HTML: AWS 키는 이 탭에만 (파일·저장소에 남기지 않음)
  useEffect(() => { if (data) { setV(data); if (data.transcribe) setTr(data.transcribe); if (data.qa) setQ({ baseUrl: data.qa.baseUrl || '', enabled: data.qa.enabled, timeoutMs: data.qa.timeoutMs || 30000 }) } }, [data])
  if (!v) return null
  const dirty = !!data && (key.trim() !== '' || (['baseUrl', 'stt', 'classify', 'summarize', 'sampleRate', 'customerChannel', 'topK', 'classifyMs', 'summarizeMs'] as const).some((k) => (v as any)[k] !== (data as any)[k]))
  const save = async (extra?: Partial<{ apiKey: string }>) => {
    setBusy('save'); setMsg('')
    try {
      const body: any = { baseUrl: v.baseUrl, stt: v.stt, classify: v.classify, summarize: v.summarize, sampleRate: v.sampleRate, customerChannel: v.customerChannel, topK: v.topK, classifyMs: v.classifyMs, summarizeMs: v.summarizeMs }
      if (key.trim()) body.apiKey = key.trim()
      Object.assign(body, extra)
      const r = await api<Link & { changed: string[] }>('/admin/engine-link', { method: 'PUT', json: body })
      setKey(''); setMsg(r.changed.length ? '저장하고 바로 적용했습니다 · ' + r.changed.join(', ') : '바뀐 내용이 없습니다')
      qc.invalidateQueries()
    } catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }
  const test = async () => {
    setBusy('test'); setRes(null); setMsg('')
    try { setRes(await api('/admin/engine-link/test', { method: 'POST', json: { baseUrl: v.baseUrl, apiKey: key.trim() || undefined, summarize: tSum, stt: tStt } })) }
    catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }
  const qDirty = !!data?.qa && (q.baseUrl !== data.qa.baseUrl || q.enabled !== data.qa.enabled || q.timeoutMs !== data.qa.timeoutMs)
  const saveQa = async () => {
    setBusy('qsave'); setMsg('')
    try {
      const r = await api<Link & { changed: string[] }>('/admin/engine-link', { method: 'PUT', json: { qaBaseUrl: q.baseUrl, qa: q.enabled, qaMs: q.timeoutMs } })
      setMsg(r.changed.length ? '저장하고 바로 적용했습니다 · ' + r.changed.join(', ') : '바뀐 내용이 없습니다'); qc.invalidateQueries()
    } catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }
  const testQa = async () => {
    setBusy('qtest'); setRes(null); setMsg('')
    try { setRes(await api('/admin/engine-link/qa-test', { method: 'POST', json: { baseUrl: q.baseUrl } })) }
    catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }
  const trDirty = !!data?.transcribe && !!tr && (['provider', 'region', 'sampleRate', 'customerChannel', 'stability', 'vocabulary'] as const).some((k) => tr[k] !== (data.transcribe as any)[k])
  const saveTr = async (clearKeys = false) => {
    if (!tr) return
    setBusy('tsave'); setMsg('')
    try {
      const keys = clearKeys ? { awsClearKeys: true } : ak.id.trim() ? { awsAccessKeyId: ak.id, awsSecretKey: ak.secret, awsSessionToken: ak.token } : {}
      const r = await api<Link & { changed: string[] }>('/admin/engine-link', { method: 'PUT', json: { sttProvider: tr.provider, awsRegion: tr.region, awsSampleRate: tr.sampleRate, awsCustomerChannel: tr.customerChannel, awsStability: tr.stability, awsVocabulary: tr.vocabulary, ...keys } })
      setAk({ id: '', secret: '', token: '' })
      setMsg(r.changed.length ? '저장하고 바로 적용했습니다 · ' + r.changed.join(', ') : '바뀐 내용이 없습니다'); qc.invalidateQueries()
    } catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }
  const testTr = async () => {
    setBusy('ttest'); setRes(null); setMsg('')
    try { setRes(await api('/admin/engine-link/transcribe-test', { method: 'POST' })) }
    catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }
  const set = (p: Partial<Link>) => setV({ ...v, ...p })
  const noKey = !v.keySet && !key.trim()
  const eng = !!data?.ai?.remote, fb = eng ? 'WiseN AI 엔진' : '내장 엔진'
  return (
    <div className="page iset elink">
      <section className="stack">
        {tr && <div className="card"><h2 className="ai"><HIc n="mic" />실시간 STT 엔진 <span className="r">{tr.provider === 'transcribe' ? (data?.transcribe?.keySet ? <span className="badge g dot">AWS 키 {data.transcribe.keyHint}</span> : <span className="badge b dot">AWS 키 없음</span>) : data?.active?.stt ? <span className="badge g dot">WiseN STT · ① POC 서버 연결</span>
            : (data as any)?.browser ? <span className="badge b dot" title="시연 시나리오 재생은 녹화 결과라 그대로 됩니다">WiseN STT · 키·실시간 STT 필요</span>
            : eng0?.stt?.mode === 'wisen' ? <span className="badge g dot">WiseN STT 서버</span>
            : eng0?.stt?.mode === 'sim' ? <span className="badge b dot" title="녹취를 열면 실제 STT 가 아니라 연습용 시뮬레이터로 동작합니다">내장 시뮬레이터 (STT 미연결)</span>
            : <span className="badge dot">WiseN STT</span>}</span></h2>
          <p className="note" style={{ marginTop: 0 }}>상담 지원 화면에서 녹취 파일을 스트리밍할 때 쓸 STT 를 고릅니다. 유형 분류 · 지식 추천 · 요약 · AI QA 와 개인정보 마스킹은 어느 쪽이든 그대로 WiseN 이 처리합니다.</p>
          <label className="chk"><input type="radio" name="sttp" checked={tr.provider === 'wisen'} onChange={() => setTr({ ...tr, provider: 'wisen' })} /> <b>WiseN STT</b> <span className="mute">아래 ① POC 서버(실시간 STT 켬) 또는 WiseN STT 서버</span></label>
          <label className="chk"><input type="radio" name="sttp" checked={tr.provider === 'transcribe'} onChange={() => setTr({ ...tr, provider: 'transcribe' })} /> <b>Amazon Transcribe</b> <span className="mute">실시간 스트리밍 · 한국어(ko-KR) · 2채널 화자 분리</span></label>
          {tr.provider === 'transcribe' && <>
            <div className="fld2"><label>리전</label><input type="text" value={tr.region} onChange={(e) => setTr({ ...tr, region: e.target.value.trim() })} placeholder="ap-northeast-2" style={{ width: 180 }} /><span className="mute">{tr.region === 'ap-northeast-2' ? '서울' : ''}</span></div>
            <div className="fld2"><label>샘플레이트</label>
              <select value={tr.sampleRate} onChange={(e) => setTr({ ...tr, sampleRate: +e.target.value })}>{[8000, 16000].map((r) => <option key={r} value={r}>{r.toLocaleString()} Hz{r === 8000 ? ' (콜센터 녹취 그대로)' : ''}</option>)}</select></div>
            <div className="fld2"><label>고객 채널</label>
              <select value={tr.customerChannel} onChange={(e) => setTr({ ...tr, customerChannel: e.target.value as 'left' | 'right' })}><option value="left">left (채널 0 · Amazon Connect 녹취)</option><option value="right">right (채널 1)</option></select></div>
            <div className="fld2"><label>중간 자막 안정화</label>
              <select value={tr.stability} onChange={(e) => setTr({ ...tr, stability: e.target.value })}><option value="high">high (빠르고 덜 바뀜 · 정확도 조금 낮음)</option><option value="medium">medium</option><option value="low">low (정확도 가장 높음 · 중간 자막이 자주 바뀜)</option><option value="">끔</option></select></div>
            <div className="fld2"><label>사용자 지정 어휘</label><input type="text" value={tr.vocabulary} onChange={(e) => setTr({ ...tr, vocabulary: e.target.value })} placeholder="비우면 사용 안 함 · AWS 에 등록한 어휘 이름" style={{ width: 260 }} /></div>
            {tr.browserKeys ? <>
              <div className="fld2"><label>Access Key ID</label><input type="text" autoComplete="off" spellCheck={false} value={ak.id} onChange={(e) => setAk({ ...ak, id: e.target.value.trim() })} placeholder={data?.transcribe?.keySet ? '입력됨 ' + data.transcribe.keyHint + ' · 바꿀 때만 입력' : 'AKIA… 또는 ASIA…'} style={{ width: 260 }} /></div>
              <div className="fld2"><label>Secret Access Key</label><input type="password" autoComplete="off" value={ak.secret} onChange={(e) => setAk({ ...ak, secret: e.target.value.trim() })} style={{ width: 260 }} /></div>
              <div className="fld2"><label>Session Token</label><input type="password" autoComplete="off" value={ak.token} onChange={(e) => setAk({ ...ak, token: e.target.value.trim() })} placeholder="임시 키(ASIA…)일 때만" style={{ width: 260 }} /></div>
              <p className="note">단독 HTML 은 서버가 없어 이 브라우저가 AWS 에 바로 접속합니다. 키는 <b>이 탭에만</b> 임시로 두고 HTML 파일에는 저장하지 않으므로, 파일을 보내도 키는 따라가지 않습니다. 탭을 닫으면 지워집니다. 시연이 끝나면 [키 지우기]를 누르세요. 가능하면 transcribe:StartStreamTranscriptionWebSocket 권한만 있는 키나 임시 키를 쓰세요. 인터넷과 8443 포트가 열려 있어야 합니다.</p>
            </> : <p className="note">AWS 키는 이 화면에 넣지 않습니다. 서버의 <b>deploy/bmt/.env</b> 에 <code>AWS_ACCESS_KEY_ID</code> · <code>AWS_SECRET_ACCESS_KEY</code> (필요하면 <code>AWS_SESSION_TOKEN</code>) 를 넣고 app 을 다시 띄우면 여기에 끝 4자리만 보입니다. 필요한 권한은 transcribe:StartStreamTranscriptionWebSocket 입니다.</p>}
            <p className="note">한국어는 Transcribe 자체 개인정보 마스킹을 지원하지 않아 WiseN 마스킹이 그대로 적용됩니다. 녹취 음성이 AWS 로 전송되므로 고객사 녹취는 외부 전송 허용 여부를 먼저 확인하세요. 연결에 실패하면 다른 STT 로 넘기지 않고 상담 화면에 알립니다.</p>
          </>}
          <div className="row">
            <button className="pri" disabled={busy !== '' || (!trDirty && !(ak.id && ak.secret))} onClick={() => saveTr()}>{busy === 'tsave' ? '저장 중…' : '저장 · 바로 적용'}</button>
            {tr.browserKeys && data?.transcribe?.keySet && <button disabled={busy !== ''} onClick={() => saveTr(true)}>키 지우기</button>}
            {tr.provider === 'transcribe' && <button disabled={busy !== '' || !data?.transcribe?.keySet} onClick={testTr}>{busy === 'ttest' ? '시험 중…' : 'Transcribe 연결 시험'}</button>}
          </div>
        </div>}
        <div className="card"><h2 className="ai"><HIc n="cpu" />① POC 상담 분석 서버 <small className="mute">선택</small> <span className="r">{data?.keySet ? <span className="badge g dot">키 등록됨 {data.keyHint}</span> : <span className="badge w dot">API Key 없음</span>}</span></h2>
          <p className="note" style={{ marginTop: 0 }}>상담 분석 API v1 (명세서 0.0.1). 아래에서 켠 기능(STT · 상담유형 분류 · 요약)만 이 서버로 보내고, 끈 기능은 {fb}이 처리합니다. 저장하면 재시작 없이 바로 적용됩니다.</p>
          <label className="fld">서버 주소</label>
          <input type="text" value={v.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder="https://hyundai-ezwell-poc.wisenstt.com" style={{ width: '100%' }} />
          <p className="note">WebSocket: {v.baseUrl.replace(/\/+$/, '').replace(/^https:/, 'wss:').replace(/^http:/, 'ws:')}/v1/stt · 인증 헤더 X-API-Key</p>
          <label className="fld">API Key ({(data as any)?.browser ? '웹 전용 키' : '서버용 키'})</label>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type={show ? 'text' : 'password'} autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
              placeholder={v.keySet ? `등록됨 ${v.keyHint} · 바꿀 때만 입력` : ((data as any)?.browser ? '발급받은 웹 전용 키를 붙여 넣으세요' : '발급받은 서버용 키를 붙여 넣으세요')} style={{ flex: 1 }} />
            <button onClick={() => setShow(!show)}>{show ? '가리기' : '보기'}</button>
            {v.keySet && <button onClick={() => { if (confirm('저장된 API Key 를 지울까요? POC 서버로 보내던 기능이 모두 ' + fb + '으로 돌아갑니다.')) save({ apiKey: '' }) }}>키 삭제</button>}
          </div>
          {(data as any)?.browser
            ? <p className="note">단독 HTML 데모: 설정은 <b>이 브라우저에만</b> 저장되고, 브라우저가 POC 서버를 직접 부릅니다. 그래서 서버용 키가 아니라 <b>웹 전용 키</b>를 넣으세요. Claude 앱 미리보기처럼 외부 접속을 막는 곳에서 열면 연결되지 않으니, 파일을 Edge·Chrome으로 직접 여세요.</p>
            : <p className="note">키는 백엔드 DB에만 저장되고 화면에는 끝 4자리만 보입니다. 백엔드가 대신 호출하므로 웹 전용 키가 아니라 서버용 키를 씁니다.</p>}

          <h2 className="c-vio" style={{ marginTop: 16 }}><HIc n="checks" />POC 서버로 보낼 기능 <small className="mute">끄면 {fb}</small></h2>
          <label className="chk"><input type="checkbox" checked={v.stt} onChange={(e) => set({ stt: e.target.checked })} /> <b>실시간 STT</b> <span className="mute">WS /v1/stt · 상담 지원 녹취 파일 스트리밍 (스테레오, 채널 = 화자)</span></label>
          <label className="chk"><input type="checkbox" checked={v.classify} onChange={(e) => set({ classify: e.target.checked })} /> <b>상담유형 분류</b> <span className="mute">POST /v1/classify · 고객 발화가 확정될 때마다 1·2순위 후보</span></label>
          <label className="chk"><input type="checkbox" checked={v.summarize} onChange={(e) => set({ summarize: e.target.checked })} /> <b>AI Summary</b> <span className="mute">POST /v1/summarize · 통화 종료 시 고객·상담사·전체 요약</span></label>

          <h2 className="c-none" style={{ marginTop: 16 }}><HIc n="sliders" />세부 설정</h2>
          <div className="fld2"><label>STT 샘플레이트</label>
            <select value={v.sampleRate} onChange={(e) => set({ sampleRate: +e.target.value })}>{[8000, 16000].map((r) => <option key={r} value={r}>{r.toLocaleString()} Hz{r === 8000 ? ' (콜센터 녹취 그대로)' : ' (서버 기본)'}</option>)}</select></div>
          <div className="fld2"><label>고객 채널</label>
            <select value={v.customerChannel} onChange={(e) => set({ customerChannel: e.target.value as 'left' | 'right' })}><option value="left">left (채널 0 · Amazon Connect 녹취)</option><option value="right">right (채널 1)</option></select></div>
          <div className="fld2"><label>분류 후보 수 (top_k)</label><input type="range" min={2} max={10} value={v.topK} onChange={(e) => set({ topK: +e.target.value })} /><b>{v.topK}</b></div>
          <div className="fld2"><label>분류 시간 제한</label><input type="range" min={1000} max={10000} step={500} value={v.classifyMs} onChange={(e) => set({ classifyMs: +e.target.value })} /><b>{(v.classifyMs / 1000).toFixed(1)}초</b></div>
          <div className="fld2"><label>요약 시간 제한</label><input type="range" min={5000} max={60000} step={1000} value={v.summarizeMs} onChange={(e) => set({ summarizeMs: +e.target.value })} /><b>{Math.round(v.summarizeMs / 1000)}초</b></div>
          <p className="note">호출이 실패하거나 시간을 넘기면 그 기능만 내장 엔진으로 대신 처리하고 상담 화면에 알립니다. 연속 3회 실패하면 30초 동안 호출을 멈춥니다.</p>
          <div className="row">
            <button className="pri" disabled={busy !== '' || !dirty} onClick={() => save()}>{busy === 'save' ? '저장 중…' : '저장 · 바로 적용'}</button>
            <button disabled={busy !== '' || noKey} onClick={test}>{busy === 'test' ? '시험 중…' : '연결 시험'}</button>
            <label className="chk sm"><input type="checkbox" checked={tSum} onChange={(e) => setTSum(e.target.checked)} /> 요약 포함</label>
            <label className="chk sm"><input type="checkbox" checked={tStt} onChange={(e) => setTStt(e.target.checked)} /> STT 포함</label>
          </div>
          {data?.updatedAt && <p className="note">마지막 저장 {data.updatedAt.replace('T', ' ')} · {data.updatedBy}</p>}
          {msg && <div className="flash">{msg}</div>}
        </div>
        <div className="card"><h2 className="ai"><HIc n="clip" />② 별도 AutoQA 채점 서버 <small className="mute">선택</small> <span className="r">{data?.qa?.active ? <span className="badge g dot">사용 중</span> : data?.ai?.remote ? <span className="badge g dot">WiseN AI 엔진(Gemma 4) 채점 중</span> : <span className="badge dot">규칙 채점만</span>}</span></h2>
          <p className="note" style={{ marginTop: 0 }}>{eng ? 'AI QA 는 기본으로 WiseN AI 엔진(Gemma 4)이 채점합니다. 다른 AutoQA 서버를 쓸 때만 넣으세요. ' : ''}자체 LLM 채점 API v1.0.0 · POST /qa/score · GET /health · 인증 없음(사내망). 통화가 끝나면 규칙 채점 점수를 먼저 보여 주고, AutoQA 결과가 오면 그 점수·감점 사유로 바꿉니다.</p>
          <label className="fld">서버 주소</label>
          <input type="text" value={q.baseUrl} onChange={(e) => setQ({ ...q, baseUrl: e.target.value })} placeholder="http://AutoQA 호스트:36063" style={{ width: '100%' }} />
          <label className="chk"><input type="checkbox" checked={q.enabled} onChange={(e) => setQ({ ...q, enabled: e.target.checked })} /> <b>AutoQA 로 채점</b> <span className="mute">{data?.ai?.remote ? '비워 두면 WiseN AI 엔진(Gemma 4)이 채점합니다' : '끄면 규칙 채점만 씁니다'}</span></label>
          <div className="fld2"><label>채점 시간 제한</label><input type="range" min={10000} max={120000} step={5000} value={q.timeoutMs} onChange={(e) => setQ({ ...q, timeoutMs: +e.target.value })} /><b>{Math.round(q.timeoutMs / 1000)}초</b></div>
          {(data as any)?.browser
            ? <p className="note">단독 HTML 데모: 이 브라우저가 AutoQA 서버를 직접 부릅니다. 사내망 PC 에서 열고, 서버가 CORS 를 허용해야 합니다(https 페이지에서는 http 주소를 막을 수 있음).</p>
            : <p className="note">백엔드가 AutoQA 를 부릅니다. 백엔드 서버에서 이 주소로 접속할 수 있어야 합니다. 실패하면 규칙 채점 결과를 그대로 둡니다.</p>}
          <div className="row">
            <button className="pri" disabled={busy !== '' || !qDirty} onClick={saveQa}>{busy === 'qsave' ? '저장 중…' : '저장 · 바로 적용'}</button>
            <button disabled={busy !== '' || !q.baseUrl.trim()} onClick={testQa}>{busy === 'qtest' ? '시험 중…' : 'AutoQA 연결 시험'}</button>
          </div>
        </div>
      </section>
      <section className="stack">
        <div className="card"><h2 className="c-none"><HIc n="layers" />지금 기능별 처리 경로 <span className="r">{eng ? <span className="badge g dot">WiseN AI 엔진 연결 · LLM {data?.ai?.llm}</span> : <span className="badge dot">내장 엔진만</span>}</span></h2>
          <p className="note" style={{ marginTop: 0 }}>{eng
            ? <>기본은 <b>WiseN AI 엔진</b>(Gemma 4 · BGE-M3 · Qdrant)이 처리합니다. 왼쪽 ① POC 서버, ② AutoQA 는 <b>선택 사항</b>이고, 켠 기능만 그쪽으로 보냅니다. 엔진 키는 엔진 서버 설정(.env)에 있어 여기서 넣지 않습니다.</>
            : <>AI 엔진 서버가 연결되지 않아 내장 규칙·검색 엔진으로 처리합니다. 왼쪽 ① POC 서버, ② AutoQA 를 켜면 그 기능만 그쪽으로 보냅니다.</>}</p>
          <table className="lt"><thead><tr><th>WiseN 기능</th><th>호출 경로</th><th>처리하는 곳</th></tr></thead>
            <tbody>{MAP.map(([f, api0, k, eng]) => {
              const poc = !!k && !!(data?.active as any)?.[k], ai = !!eng && !!data?.ai?.remote
              const awsStt = k === 'stt' && data?.transcribe?.provider === 'transcribe', awsNoKey = awsStt && !data?.transcribe?.keySet
              const who = awsStt ? 'Amazon Transcribe' : poc ? 'POC 서버' : ai ? 'WiseN AI 엔진' : k === 'stt' ? '시연 대본' : '내장 엔진', path = awsStt ? 'StartStreamTranscription (WebSocket · ' + data?.transcribe?.region + ')' : poc ? 'POC ' + api0 : ai ? eng : k === 'stt' ? '시나리오 대본 재생 · 전사 붙여넣기 (Contact Lens 수신)' : '내장 규칙·검색'
              return <tr key={f}><td><b>{f}</b></td><td>{path}</td><td className={awsNoKey ? 'b' : awsStt || poc || ai ? 'g' : 'mute'}>{who}{awsNoKey ? ' (AWS 키 없음)' : ''}</td></tr> })}
              <tr><td><b>AI QA 채점</b></td><td>규칙 채점 → {data?.qa?.active ? 'AutoQA POST /qa/score' : data?.ai?.remote ? 'POST /qa/score (Gemma 4)' : '없음'}</td><td className={data?.qa?.active || data?.ai?.remote ? 'g' : 'mute'}>{data?.qa?.active ? 'AutoQA' : data?.ai?.remote ? 'WiseN AI 엔진' : '규칙 채점'}</td></tr></tbody></table>
          {data?.ai?.remote && <p className="note">WiseN AI 엔진 {data.ai.baseUrl} · LLM {data.ai.llm} ({data.ai.model}) · 지식 {data.ai.kmsCount}건 {data.ai.index}. POC 서버 기능을 켜면 그 기능만 POC 서버로 갑니다.</p>}
          <p className="note">POC 요약 대응: 고객 요약 → 문의 내용, 상담사 요약 → 처리 내용, 전체 요약 → 처리 결과. 분류 점수(0.80~0.95 유사도)는 ×100 해서 신뢰도로 보여 주고, matched=false 면 직전 분류를 유지합니다.</p>
        </div>
        <div className="card"><h2 className="c-ok"><HIc n="link" />연결 시험 결과 {res && <span className="r">{res.ok ? <span className="badge g dot">모두 통과</span> : <span className="badge b dot">실패 있음</span>}</span>}</h2>
          {res ? <table className="lt"><thead><tr><th>단계</th><th>결과</th><th>시간</th></tr></thead>
            <tbody>{res.steps.map((s) => <tr key={s.name}><td><b>{s.name}</b><div className={s.ok ? 'mute' : 'b'} style={{ fontSize: 12, wordBreak: 'break-all' }}>{s.detail}</div></td><td className={s.ok ? 'g' : 'b'}>{s.ok ? '정상' : '실패'}</td><td className="n">{ms(s.ms)}</td></tr>)}</tbody></table>
            : <p className="empty">{noKey ? 'API Key 를 넣으면 시험할 수 있습니다. 저장 전 값으로도 시험합니다.' : '[연결 시험]을 누르면 /health → /v1/types(인증·유형 코드 대조) → /v1/classify → /v1/summarize → WS /v1/stt 순서로 확인합니다.'}</p>}
        </div>
      </section>
    </div>
  )
}
