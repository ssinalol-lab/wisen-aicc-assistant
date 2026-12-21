/**
 * 단독 HTML 데모의 POC 실서버 연동 (상담 분석 API v1, 명세서 0.0.1).
 * 백엔드가 없으므로 브라우저가 POC 서버를 직접 부른다 → 웹 전용 키를 쓴다 (CORS 허용, WebSocket 은 start 의 api_key 로 인증).
 * - 엔진 연동 설정(/admin/engine-link): 이 브라우저 localStorage 에만 저장한다.
 * - 녹취 파일: 브라우저에서 디코딩해 8kHz(또는 16kHz) PCM16 스테레오 인터리브 100ms 로 WS /v1/stt 에 실시간 송출 → final 마다 발화 추가.
 * - 고객 발화 확정마다 /v1/classify, 통화 종료 시 /v1/summarize. 지식 추천은 녹화한 KMS 목록으로 브라우저에서 계산한다.
 */
import { aiBusy } from '../lib/busy'
export type Poc = { baseUrl: string; apiKey: string; stt: boolean; classify: boolean; summarize: boolean; sampleRate: number; customerChannel: 'left' | 'right'; topK: number; classifyMs: number; summarizeMs: number; updatedAt?: string; updatedBy?: string }
const KEY = 'wisen-poc'
const DEF: Poc = { baseUrl: 'https://hyundai-ezwell-poc.wisenstt.com', apiKey: '', stt: false, classify: false, summarize: false, sampleRate: 8000, customerChannel: 'left', topK: 5, classifyMs: 3000, summarizeMs: 20000 }

export function poc(): Poc { try { return { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { ...DEF } } }
const ready = (p = poc()) => !!p.baseUrl.trim() && !!p.apiKey.trim()
export const on = { stt: () => poc().stt && ready(), classify: () => poc().classify && ready(), summarize: () => poc().summarize && ready() }
const base = (p: Poc) => p.baseUrl.trim().replace(/\/+$/, '')
const wsUrl = (p: Poc) => base(p).replace(/^https:/, 'wss:').replace(/^http:/, 'ws:') + '/v1/stt'
const hint = (k: string) => (k ? '••••' + k.slice(-4) : '')

export function view() {
  const p = poc()
  return { baseUrl: p.baseUrl, wsUrl: wsUrl(p), keySet: !!p.apiKey, keyHint: hint(p.apiKey), stt: p.stt, classify: p.classify, summarize: p.summarize, sampleRate: p.sampleRate, customerChannel: p.customerChannel, topK: p.topK, classifyMs: p.classifyMs, summarizeMs: p.summarizeMs,
    active: { stt: on.stt(), classify: on.classify(), summarize: on.summarize() }, updatedAt: p.updatedAt, updatedBy: p.updatedBy, browser: true }
}
export function save(b: any, who: string) {
  const o = poc(), n: Poc = { ...o }, changed: string[] = []
  for (const k of ['baseUrl', 'stt', 'classify', 'summarize', 'sampleRate', 'customerChannel', 'topK', 'classifyMs', 'summarizeMs'] as const) if (b?.[k] !== undefined && b[k] !== (o as any)[k]) { (n as any)[k] = b[k]; changed.push(k + '=' + b[k]) }
  if (typeof b?.apiKey === 'string' && b.apiKey.trim() !== o.apiKey) { n.apiKey = b.apiKey.trim(); changed.push(n.apiKey ? 'API Key 변경' : 'API Key 삭제') }
  if (changed.length) { n.updatedAt = new Date().toLocaleString('sv-SE').slice(0, 19); n.updatedBy = who; localStorage.setItem(KEY, JSON.stringify(n)) }
  return { ...view(), changed }
}

function call(p: Poc, path: string, body?: any, ms = 10000) { return aiBusy(call0(p, path, body, ms)) }
async function call0(p: Poc, path: string, body?: any, ms = 10000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms)
  try {
    const r = await fetch(base(p) + path, { method: body ? 'POST' : 'GET', headers: { ...(p.apiKey ? { 'X-API-Key': p.apiKey } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ac.signal })
    const j = await r.json().catch(() => null)
    if (!r.ok) { const d = j?.detail; throw new Error(`HTTP ${r.status} · ${Array.isArray(d) ? d.map((x: any) => x.msg).join('; ') : typeof d === 'string' ? d : JSON.stringify(d ?? '')}`) }
    return j
  } catch (e: any) { throw new Error(e?.name === 'AbortError' ? '응답 시간 초과' : e?.message === 'Failed to fetch' ? '연결 실패 (주소·네트워크·CORS 확인)' : e?.message) } finally { clearTimeout(t) }
}

/** 연결 시험: /health → /v1/types → /v1/classify → /v1/summarize → WS /v1/stt. */
export async function test(b: any, types: any[]) {
  const p0 = poc(), p: Poc = { ...p0, baseUrl: b?.baseUrl || p0.baseUrl, apiKey: (b?.apiKey || '').trim() || p0.apiKey }
  const steps: any[] = []
  const step = async (name: string, f: () => Promise<string>) => { const t0 = performance.now(); let ok = true, detail = ''; try { detail = await f() } catch (e: any) { ok = false; detail = e.message } steps.push({ name, ok, ms: Math.round(performance.now() - t0), detail }); return ok }
  await step('서버 확인 GET /health', async () => 'status=' + (await call(p, '/health')).status)
  if (!p.apiKey) { steps.push({ name: '인증 확인', ok: false, ms: 0, detail: 'API Key 가 없습니다' }); return { baseUrl: base(p), wsUrl: wsUrl(p), ok: false, steps } }
  const auth = await step('인증·유형표 GET /v1/types', async () => {
    const t: any[] = await call(p, '/v1/types'); const mine = new Set(types.map((x) => x.code)); const same = t.filter((x) => mine.has(x.small.code)).length
    return `${t.length}건 · 우리 상담유형표와 코드 일치 ${same}건`
  })
  if (auth) {
    await step('분류 POST /v1/classify', async () => { const r = await call(p, '/v1/classify', { utterance: '주문한 상품이 아직도 안 왔어요', top_k: 2 }); const x = r.best; return `matched=${r.matched} · 1순위 ${x.large.name} > ${x.mid.name} > ${x.small.name} (${x.small.code}, ${x.score}) · 후보 ${r.candidates.length}개 · 기준 ${r.threshold}` })
    if (b?.summarize !== false) await step('요약 POST /v1/summarize', async () => ' 전체: ' + (await call(p, '/v1/summarize', { utterances: [{ speaker: 'agent', text: '안녕하세요 이지웰 고객센터입니다 무엇을 도와드릴까요' }, { speaker: 'customer', text: '지난주에 주문한 운동화가 아직도 안 와요' }, { speaker: 'agent', text: '확인해 보겠습니다. 택배사 사정으로 지연되고 있네요. 내일까지 도착하도록 하겠습니다' }, { speaker: 'customer', text: '내일도 안 오면 그냥 취소할게요' }] }, 30000)).overall_summary)
    if (b?.stt !== false) await step('실시간 STT WS /v1/stt', () => new Promise<string>((res, rej) => {
      const t0 = performance.now(); let rd = 0; const ws = new WebSocket(wsUrl(p)); ws.binaryType = 'arraybuffer'
      const to = setTimeout(() => { rej(new Error('응답 시간 초과')); ws.close() }, 20000)
      ws.onopen = () => ws.send(JSON.stringify({ type: 'start', sample_rate: 8000, channels: 2, lang: 'ko', customer_channel: p.customerChannel, key: 'wisen-link-test', api_key: p.apiKey }))
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'ready') { rd = Math.round(performance.now() - t0); const z = new ArrayBuffer(3200); for (let i = 0; i < 10; i++) ws.send(z); ws.send(JSON.stringify({ type: 'end' })) } else if (m.type === 'done') { clearTimeout(to); res(`ready ${rd}ms · 무음 1초 전송 → done (구간 ${m.segments.length}, 길이 ${m.duration}초)`) } else if (m.type === 'error') { clearTimeout(to); rej(new Error('error: ' + m.message)) } }
      ws.onclose = (e) => { clearTimeout(to); rej(new Error('연결 닫힘 ' + e.code + (e.code === 1008 ? ' (인증 실패·잘못된 파라미터)' : e.code === 1013 ? ' (동시 세션 한도)' : ''))) }
    }))
  }
  return { baseUrl: base(p), wsUrl: wsUrl(p), ok: steps.every((s) => s.ok), steps }
}

// ---------------- 통화 ----------------
export type Host = {
  id: string; snap: any
  push(type: string, data: any): void
  kms(q: string, topK: number): any[]
  types(): any[]
  /** 등록 스크립트·NBA 룰 추천 (offline/assist.ts) */
  assist(code: string | null, lines: { r: string; t: string }[], neg: boolean): { scripts: any[]; nba: any[] }
}
const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') }
const NEG = /안 돼|안돼|안 되|안 와|못 받|왜|불량|화나|짜증|답답|빨리|아직|안 들어|잃어버|없어요/, POS = /감사|고맙|좋네|좋아요|알겠습니다|그럼 그렇게/
const toks = (s: string) => [...new Set((s.match(/[가-힣A-Za-z0-9]{2,}/g) || []).filter((w) => !/^(네|예|아|음|그럼|지금|혹시|그리고|제가|저희|고객님|있는데요|있어요|해요|했어요|합니다|입니다)$/.test(w)))]

export class LiveCall {
  h: Host; ws: WebSocket | null = null; timer = 0; idx = 0; finals = 0; sent: number[] = []; t0 = 0; seconds = 0; stopped = false; done = false; cls: any = null; lastClsMs = 0
  constructor(h: Host) { this.h = h }
  private seg(r: 'a' | 'c', t: string, src: string, extra: any = {}) {
    const s = this.h.snap; if (s.ended) return
    if (!s.startedAt) s.startedAt = Date.now()
    const d = { idx: s.segments.length, r, t, maskCount: 0, terms: [], at: mmss(Date.now() - s.startedAt), src, sent: r === 'c' ? (NEG.test(t) ? 'neg' : POS.test(t) ? 'pos' : 'neu') : null, ...extra }
    this.h.push('segment', d)
    this.analyze()
  }
  /** 발화가 들어올 때마다: 고객 발화면 POC 분류(켜져 있으면), 지식 추천은 KMS 목록 검색. */
  async analyze() {
    const s = this.h.snap, L: any[] = s.segments, cust = L.filter((x) => x.r === 'c').map((x) => x.t as string)
    const last = L[L.length - 1]
    if (last?.r === 'c' && on.classify()) {
      const p = poc(), t0 = performance.now()
      try {
        let r = await call(p, '/v1/classify', { utterance: last.t.slice(-2000), top_k: Math.max(2, Math.min(20, p.topK)) }, p.classifyMs)
        if (!r.matched && cust.length > 1) { const r2 = await call(p, '/v1/classify', { utterance: cust.join(' ').slice(-2000), top_k: p.topK }, p.classifyMs); if (r2.matched) r = r2 }
        this.lastClsMs = Math.round(performance.now() - t0)
        if (r.matched) {
          const seen = new Set<string>(), cs = (r.candidates as any[]).filter((c) => !seen.has(c.small.code) && seen.add(c.small.code)).slice(0, 2)
            .map((c) => ({ code: c.small.code, large: c.large.name, middle: c.mid.name, small: c.small.name, confidence: Math.round(c.score * 100) }))
          this.cls = { ...cs[0], alt: cs[1], candidates: cs }
        }
        this.engine = { mode: 'poc', ta: { status: 'partial', ms: this.lastClsMs, matched: !!r.matched } }
      } catch (e: any) { this.h.push('notice', { level: 'warn', message: 'POC 분류 서버 호출 실패: ' + e.message }) }
    }
    const q = cust.slice(-2).join(' ')
    const all = q ? this.h.kms(q, 9) : [], mx0 = all.reduce((m, d) => Math.max(m, d.score || 0), 0)
    let recs = all.filter((d) => d.kind !== 'faq')
    if (this.cls) { const k = this.cls.code; recs = [...recs.filter((d) => d.code === k), ...recs.filter((d) => d.code !== k)] }
    recs = recs.slice(0, 3)
    // FAQ 는 같은 검색에서 대상만 나눈다: 점수가 충분하고 대분류가 같거나 아주 높을 때만
    const code: string | null = s.analysis?.classification?.selected?.code || this.cls?.code || null, lg = code ? code.slice(0, 4) : ''
    const faq = all.filter((d) => d.kind === 'faq' && (d.score || 0) >= 0.45 * mx0 && ((lg && String(d.code || '').startsWith(lg)) || (d.score || 0) >= 0.8 * mx0)).slice(0, 3)
    const kw = toks(cust.join(' ')).slice(0, 8), top = recs[0]
    const sents = L.filter((x) => x.r === 'c').map((x) => x.sent)
    const a: any = {
      classification: this.cls ? { ...this.cls, ...(s.analysis?.classification?.selected ? { selected: s.analysis.classification.selected } : {}) } : s.analysis?.classification,
      keywords: kw, recommendations: recs, faq,
      ...this.h.assist(code, L.map((x) => ({ r: x.r, t: x.t })), last?.r === 'c' ? last.sent === 'neg' : (L.filter((x) => x.r === 'c').pop()?.sent === 'neg')),
      similar: this.cls ? (this.h.kms(this.cls.small, 8).filter((d) => d.code === this.cls.code && !recs.some((r) => r.n === d.n)).slice(0, 5).map((d) => ({ n: d.n, title: d.title }))) : [],
      nextAction: top ? { text: top.lead || '', steps: (top.answer || '').split('\n').map((x: string) => x.trim()).filter((x: string) => /^\d+[.)]|^[-*•]/.test(x)).slice(0, 4).map((x: string) => x.replace(/^(\d+[.)]|[-*•])\s*/, '')), sourceKmsNo: top.n } : undefined,
      checks: [], ta: { emotion: sents[sents.length - 1] || 'neu', trend: sents, negCount: sents.filter((x) => x === 'neg').length, fromStt: false, intents: [] }, maskTotal: 0,
      timing: { taMs: this.lastClsMs, assistMs: 3 }, ...(this.engine ? { engine: this.engine } : {}),
    }
    if (!a.classification) delete a.classification
    this.h.push('analysis', a)
  }
  engine: any = null; ending = false

  utterance(r: 'a' | 'c', t: string) { if (t?.trim()) this.seg(r, t.trim(), '직접 입력') }

  /** 녹취 파일을 브라우저에서 디코딩해 WS /v1/stt 로 실시간 송출한다. */
  async start(file: Blob, speed: number) {
    const p = poc(), rate = p.sampleRate
    const buf = await file.arrayBuffer()
    const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: rate })
    const a = await ctx.decodeAudioData(buf)
    const n = a.length, ch0 = a.getChannelData(0), mono = a.numberOfChannels < 2, ch1 = mono ? null : a.getChannelData(1)
    const custLeft = p.customerChannel !== 'right'
    const per = rate / 10, packets = Math.ceil(n / per)
    this.seconds = Math.round(a.duration * 10) / 10; this.sent = new Array(packets).fill(0); this.idx = 0; this.finals = 0; this.stopped = false; this.done = false
    const pk = (i: number) => {
      const o = new Int16Array(per * 2)
      for (let k = 0; k < per; k++) {
        const f = i * per + k; if (f >= n) break
        const c = mono ? ch0[f] : custLeft ? ch0[f] : ch1![f], g = mono ? 0 : custLeft ? ch1![f] : ch0[f]
        const L = custLeft ? c : g, R = custLeft ? g : c
        o[k * 2] = Math.max(-32768, Math.min(32767, Math.round(L * 32767))); o[k * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(R * 32767)))
      }
      return o.buffer
    }
    if (mono) this.h.push('notice', { level: 'warn', message: '모노 녹취라 상담사·고객을 나눌 수 없습니다. 고객 채널에 넣고 반대쪽은 무음으로 보냅니다.' })
    const s = this.h.snap; s.source = 'WiseN STT (POC) (녹취 스트리밍)'; s.playing = true; if (!s.startedAt) s.startedAt = Date.now()
    this.h.push('status', { status: '통화 중', playing: true, position: s.segments.length, customer: s.customer, source: s.source })
    this.h.push('recording', { state: 'streaming', seconds: this.seconds, sourceRate: a.sampleRate, channels: a.numberOfChannels, position: 0 })
    this.t0 = performance.now()
    const ws = new WebSocket(wsUrl(p)); ws.binaryType = 'arraybuffer'; this.ws = ws
    ws.onopen = () => ws.send(JSON.stringify({ type: 'start', sample_rate: rate, channels: 2, lang: 'ko', customer_channel: custLeft ? 'left' : 'right', key: this.h.id, api_key: p.apiKey }))
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.type === 'ready') {
        const period = Math.max(10, Math.round(100 / Math.max(0.5, Math.min(4, speed || 1))))
        this.timer = window.setInterval(() => {
          if (this.stopped || ws.readyState !== 1) { clearInterval(this.timer); return }
          const i = this.idx
          if (i >= packets) { clearInterval(this.timer); this.end(); return }
          ws.send(pk(i)); this.sent[i] = performance.now(); this.idx = i + 1
          if (i % 10 === 0) this.h.push('recording', { state: 'streaming', seconds: this.seconds, position: (i + 1) / 10 })
        }, period)
      } else if (m.type === 'final') {
        const k = Math.min(packets - 1, Math.max(0, Math.ceil((m.end ?? 0) * 10) - 1)), at = this.sent[k] || performance.now()
        this.finals++
        this.seg(m.speaker === 'agent' ? 'a' : 'c', String(m.text || '').trim(), 'WiseN STT (POC)', { sttMs: Math.round(performance.now() - at), audioMs: { start: Math.round(m.start * 1000), end: Math.round(m.end * 1000) } })
      } else if (m.type === 'done') { if (m.failed_segments) this.h.push('notice', { level: 'warn', message: `STT 인식 실패 구간 ${m.failed_segments}개` }); this.finish() }
      else if (m.type === 'error') this.h.push('notice', { level: 'warn', message: 'STT 오류: ' + m.message })
    }
    ws.onclose = (e) => {
      if (!this.done && e.code !== 1000) this.h.push('notice', { level: 'warn', message: 'STT 세션 종료: ' + ({ 1008: '인증 실패 또는 잘못된 파라미터 (API Key 확인)', 1013: '동시 세션 한도(키당 4개) 초과', 1001: '30초 동안 음성이 오지 않음', 1009: '최대 세션 길이(60분) 초과' } as any)[e.code] || '코드 ' + e.code })
      this.finish()
    }
    ws.onerror = () => this.h.push('notice', { level: 'warn', message: 'STT 연결 오류 (주소·네트워크 확인)' })
    return { seconds: this.seconds, sourceRate: a.sampleRate, channels: a.numberOfChannels, stt: 'WiseN STT (POC)', sendRate: rate, payloadBytes: per * 4, chunkMs: 100, speed, protocol: 'WS /v1/stt (브라우저 직접)' }
  }
  private end() { try { this.ws?.send(JSON.stringify({ type: 'end' })) } catch { this.finish() } }
  stop() { this.stopped = true; clearInterval(this.timer); this.end() }
  private finish() {
    if (this.done) return; this.done = true; clearInterval(this.timer)
    try { if (this.ws && this.ws.readyState === 1) this.ws.close(1000) } catch { /* */ }
    const pos = this.stopped ? this.idx / 10 : this.seconds, s = this.h.snap
    s.playing = false
    this.h.push('recording', { state: 'done', seconds: this.seconds, position: Math.min(pos, this.seconds), stopped: this.stopped, finals: this.finals, elapsedMs: Math.round(performance.now() - this.t0) })
    this.h.push('status', { status: s.ended ? s.status : this.stopped ? '녹취 송출 정지' : '녹취 전사 완료', playing: false, position: s.segments.length, customer: s.customer, source: s.source })
    // 녹취가 끝까지 재생되면 통화 종료로 넘긴다 (요약 시작). 정지한 경우는 그대로 둔다.
    if (!this.stopped && !s.ended && s.segments.length) setTimeout(() => { this.endCall() }, 300)
  }

  /** 통화 종료: POC 요약(켜져 있으면) → summary_draft, call_ended. */
  async endCall() {
    if (this.ws && !this.done) this.stop()
    const s = this.h.snap, L: any[] = s.segments
    if (!L.length || s.ended || this.ending) return
    this.ending = true
    const t0 = performance.now(), cls = s.analysis?.classification, sel = cls?.selected
    const recs: any[] = s.analysis?.recommendations || []
    let sm: any = null
    if (on.summarize()) {
      try {
        const r = await call(poc(), '/v1/summarize', { utterances: L.map((x) => ({ speaker: x.r === 'c' ? 'customer' : 'agent', text: String(x.t).slice(0, 5000) })) }, poc().summarizeMs)
        sm = { inquiry: r.customer_summary, action: r.agent_summary, result: r.overall_summary, by: 'poc' }
      } catch (e: any) { this.h.push('notice', { level: 'warn', message: 'POC 요약 서버 호출 실패, 간단 요약으로 대체: ' + e.message }) }
    }
    if (!sm) { const c = L.find((x) => x.r === 'c'), a = L.filter((x) => x.r === 'a').slice(-1)[0]; sm = { inquiry: c ? '고객: "' + c.t + '"' : '해당 발언 없음', action: a ? a.t : '해당 발언 없음', result: '(단독 HTML 간단 요약)', by: 'rule' } }
    const ct = sel ? { ...sel, by: 'agent' } : cls ? { code: cls.code, large: cls.large, middle: cls.middle, small: cls.small, by: 'ai' } : undefined
    if (ct) delete (ct as any).at
    const summary = { ...sm, ms: Math.round(performance.now() - t0), keywords: s.analysis?.keywords || [], recommendedKms: recs.map((d) => d.n), confirmed: false, edited: false, ...(ct ? { consultType: ct } : {}), followUps: [], durationSec: s.startedAt ? Math.round((Date.now() - s.startedAt) / 1000) : 0, kmsDocs: recs.map((d) => ({ n: d.n, title: d.title })) }
    s.ended = true
    this.h.push('status', { status: '통화 종료', playing: false, position: L.length, customer: s.customer, source: s.source })
    this.h.push('summary_draft', summary)
    this.h.push('qa_off', { reason: '단독 HTML 녹취 통화는 AI QA 채점 엔진(AutoQA)을 연결하지 않아 채점하지 않습니다' })
    this.h.push('notice', { level: 'info', message: '단독 HTML 녹취 통화는 AI QA 채점 엔진이 연결되지 않아 AI QA 를 채점하지 않습니다 (서버 버전·시연 대본은 채점)' })
    this.h.push('call_ended', { durationSec: summary.durationSec })
  }
}
