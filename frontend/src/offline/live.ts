/**
 * 단독 HTML 데모의 POC 실서버 연동 (상담 분석 API v1, 명세서 0.0.1).
 * 백엔드가 없으므로 브라우저가 POC 서버를 직접 부른다 → 웹 전용 키를 쓴다 (CORS 허용, WebSocket 은 start 의 api_key 로 인증).
 * - 엔진 연동 설정(/admin/engine-link): 이 브라우저 localStorage 에만 저장한다.
 * - 녹취 파일: 브라우저에서 디코딩해 8kHz(또는 16kHz) PCM16 스테레오 인터리브 100ms 로 WS /v1/stt 에 실시간 송출 → final 마다 발화 추가.
 * - 고객 발화 확정마다 /v1/classify, 통화 종료 시 /v1/summarize. 지식 추천은 녹화한 KMS 목록으로 브라우저에서 계산한다.
 */
import { aiBusy } from '../lib/busy'
import * as DICT from './dict'
import * as QA from './qa'
import * as TR from './transcribe'
export type Poc = { baseUrl: string; apiKey: string; stt: boolean; classify: boolean; summarize: boolean; sampleRate: number; customerChannel: 'left' | 'right'; topK: number; classifyMs: number; summarizeMs: number; qaBaseUrl?: string; qa?: boolean; qaMs?: number; updatedAt?: string; updatedBy?: string }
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
    active: { stt: on.stt(), classify: on.classify(), summarize: on.summarize() }, updatedAt: p.updatedAt, updatedBy: p.updatedBy, browser: true,
    qa: { baseUrl: p.qaBaseUrl || '', enabled: !!p.qa, timeoutMs: p.qaMs || 30000, active: qaOn() } }
}
export function save(b: any, who: string) {
  const o = poc(), n: Poc = { ...o }, changed: string[] = []
  for (const k of ['baseUrl', 'stt', 'classify', 'summarize', 'sampleRate', 'customerChannel', 'topK', 'classifyMs', 'summarizeMs'] as const) if (b?.[k] !== undefined && b[k] !== (o as any)[k]) { (n as any)[k] = b[k]; changed.push(k + '=' + b[k]) }
  if (typeof b?.qaBaseUrl === 'string' && b.qaBaseUrl.trim() !== (o.qaBaseUrl || '')) { const u = b.qaBaseUrl.trim(); if (u && !/^https?:\/\/[^\s/]+(:\d+)?(\/\S*)?$/i.test(u)) throw new Error('AutoQA 주소는 http(s)://호스트:포트 형식이어야 합니다'); n.qaBaseUrl = u; changed.push('autoqa.base_url=' + u) }
  if (typeof b?.qa === 'boolean' && b.qa !== !!o.qa) { n.qa = b.qa; changed.push('autoqa.enabled=' + b.qa) }
  if (typeof b?.qaMs === 'number' && b.qaMs !== (o.qaMs || 30000)) { n.qaMs = Math.max(5000, Math.min(120000, b.qaMs)); changed.push('autoqa.timeout_ms=' + n.qaMs) }
  if (typeof b?.apiKey === 'string' && b.apiKey.trim() !== o.apiKey) { n.apiKey = b.apiKey.trim(); changed.push(n.apiKey ? 'API Key 변경' : 'API Key 삭제') }
  if (changed.length) { n.updatedAt = new Date().toLocaleString('sv-SE').slice(0, 19); n.updatedBy = who; localStorage.setItem(KEY, JSON.stringify(n)) }
  return { ...view(), changed }
}

function call(p: Poc, path: string, body?: any, ms = 10000) { return aiBusy(call0(p, path, body, ms)) }

// ---------------- AI QA 채점 서버 (AutoQA, POST /qa/score · GET /health, 인증 없음) ----------------
const qaBase = (p: Poc) => (p.qaBaseUrl || '').trim().replace(/\/+$/, '')
export const qaOn = () => { const p = poc(); return !!p.qa && !!qaBase(p) }
async function qaFetch(url: string, body: any, ms: number) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms)
  try {
    const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: ac.signal })
    const j = await r.json().catch(() => null)
    if (!r.ok) { const d = j?.detail; throw new Error(`HTTP ${r.status} · ${typeof d === 'string' ? d : d?.message || JSON.stringify(d ?? '')}`) }
    return j
  } catch (e: any) { throw new Error(e?.name === 'AbortError' ? '응답 시간 초과' : e?.message === 'Failed to fetch' ? '연결 실패 (사내망·주소·CORS·https 페이지의 http 차단 확인. 앱 미리보기에서는 외부 접속이 막히니 파일을 Edge·Chrome으로 직접 여세요)' : e?.message) } finally { clearTimeout(t) }
}
/** AutoQA 연결 시험: /health → /qa/score (첫인사 항목 1개) */
export async function qaTest(b: any) {
  const p0 = poc(), url = String(b?.baseUrl || qaBase(p0)).trim().replace(/\/+$/, ''), steps: any[] = []
  const step = async (name: string, f: () => Promise<string>) => { const t0 = performance.now(); try { steps.push({ name, ok: true, detail: await f(), ms: Math.round(performance.now() - t0) }); return true } catch (e: any) { steps.push({ name, ok: false, detail: e.message, ms: Math.round(performance.now() - t0) }); return false } }
  if (!url) throw new Error('AutoQA 주소를 넣으세요')
  if (await step('서버 확인 GET /health', async () => { const h = await qaFetch(url + '/health', null, 5000); return 'status=' + (h?.status ?? '?') }))
    await step('채점 POST /qa/score', async () => {
      const j = await qaFetch(url + '/qa/score', { conversation_id: 'wisen-link-test', history: [{ agent: '감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?' }, { customer: '주문한 상품이 아직 안 왔어요' }, { agent: '불편을 드려 죄송합니다. 바로 확인해 드리겠습니다.' }],
        rubric: { id: 'link-test', version: 1, items: [{ id: 'greet', area: '맞이인사', name: '첫인사 (인사·소속·이름)', weight: 10, method: 'kw_all', scope: 'first', scope_count: 1, keywords: '감사합니다|안녕하세요\n이지웰|고객센터\n상담사', tip: '밝은 인사와 소속·이름을 함께 전합니다.', critical: false }] }, kms_refs: [], rule_scores: [] }, (p0.qaMs || 30000))
      const it = j?.items?.[0] || {}; return `status=${j?.status} · total ${j?.total} · 첫인사 ${it.score ?? 'null'}점 (${it.reason || ''}) · ${j?.elapsed_ms ?? '?'}ms`
    })
  return { baseUrl: url, ok: steps.every((x) => x.ok), steps }
}
const MASK = (t: string) => String(t).replace(/01[016789]-?\d{3,4}-?(\d{4})/g, '010-****-$1').replace(/(?<!\d)(\d{2})\d{4}(?!\d)/g, '$1****')
/** 규칙 채점 결과(base)를 AutoQA 로 다시 채점해 같은 모양으로 돌려준다. 실패·fallback 이면 null. */
export async function qaScore(callId: string, lines: { r: string; t: string }[], base: any, rub: any) {
  const p = poc(); if (!qaOn()) return null
  const items = rub.items.filter((i: any) => i.on && i.m !== 'pii' && i.m !== 'ipcc')
    .map((i: any) => ({ id: i.id, area: i.a, name: i.n, weight: i.w, method: i.m, scope: i.s, scope_count: i.k, keywords: i.kw, tip: i.tip, critical: i.crit }))
  const sent = new Set(items.map((i: any) => i.id))
  const r = await aiBusy(qaFetch(qaBase(p) + '/qa/score', {
    conversation_id: callId, history: lines.map((l) => ({ [l.r === 'c' ? 'customer' : 'agent']: MASK(l.t) })),
    rubric: { id: rub.id, version: rub.version, items }, kms_refs: base.doc != null ? [base.doc] : [],
    rule_scores: base.items.filter((x: any) => sent.has(x.id)).map((x: any) => ({ id: x.id, score: x.sc, reason: x.why, evidence: x.ev })),
  }, p.qaMs || 30000))
  if (!r || r.status === 'fallback' || !Array.isArray(r.items)) return null
  const out = base.items.map((x: any) => {
    const y = r.items.find((z: any) => z.id === x.id)
    if (!y || x.id === 'pii' || y.score == null) return x
    const sc = Math.max(0, Math.min(x.w, Math.round(Number(y.score) * 2) / 2))
    const ev = [...new Set<number>((y.evidence || []).filter((v: any) => Number.isInteger(v) && v >= 0 && v < lines.length))].sort((a, b) => a - b).slice(0, 8)
    return { ...x, sc, why: String(y.reason || '').slice(0, 200), ev, flag: x.flag && sc === 0 }
  })
  const tw = Math.max(1, out.reduce((s: number, x: any) => s + x.w, 0)), total = Math.round((10 * out.reduce((s: number, x: any) => s + (x.sc ?? 0), 0) * 100) / tw) / 10
  const conf = Math.max(5, Math.min(99, Math.round(Number(r.confidence ?? 50)))), th = rub.th, reasons: string[] = []
  if (total < th.review) reasons.push(`총점 ${total}점 < 검수 기준 ${th.review}점`)
  for (const x of out) if (x.crit && (x.sc ?? 0) < x.w) reasons.push('중대 항목 감점: ' + x.n)
  if (conf < th.conf) reasons.push(`AI 판단 신뢰도 ${conf}% < ${th.conf}%`)
  const notes = [...(base.notes || []).filter((t: string) => !t.includes('KMS 일치')), ...(r.comment ? ['AutoQA 총평: ' + r.comment] : [])]
  const grade = total >= th.S ? 'S' : total >= th.A ? 'A' : total >= th.B ? 'B' : total >= th.C ? 'C' : 'D'
  return { ...base, items: out, total, conf, notes, reasons, status: reasons.length ? 'review' : 'auto', grade, pass: total >= th.pass, engine: 'llm', llm: true, ms: r.elapsed_ms }
}
async function call0(p: Poc, path: string, body?: any, ms = 10000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms)
  try {
    const r = await fetch(base(p) + path, { method: body ? 'POST' : 'GET', headers: { ...(p.apiKey ? { 'X-API-Key': p.apiKey } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ac.signal })
    const j = await r.json().catch(() => null)
    if (!r.ok) { const d = j?.detail; throw new Error(`HTTP ${r.status} · ${Array.isArray(d) ? d.map((x: any) => x.msg).join('; ') : typeof d === 'string' ? d : JSON.stringify(d ?? '')}`) }
    return j
  } catch (e: any) { throw new Error(e?.name === 'AbortError' ? '응답 시간 초과' : e?.message === 'Failed to fetch' ? '연결 실패 (주소·네트워크 확인. 앱 미리보기에서는 외부 접속이 막히니 파일을 Edge·Chrome으로 직접 여세요)' : e?.message) } finally { clearTimeout(t) }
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
  /** 상담사 팀의 평가기준(루브릭) */
  rubric(): QA.Rubric | null
  /** 업무용어 사전 (상담유형 이름·KMS 제목 [말머리]·기본 용어·검색 설정 업무용어) */
  terms(): string[]
}
const mmss = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') }
/** 감정 규칙 (백엔드 CallService.sentOf 와 비슷하게) */
export const sentOf = (t: string) => (NEG.test(t) ? 'neg' : POS.test(t) ? 'pos' : 'neu')
const NEG = /안 돼|안돼|안 되|안 와|못 받|왜|불량|화나|짜증|답답|빨리|아직|안 들어|잃어버|없어요/, POS = /감사|고맙|좋네|좋아요|알겠습니다|그럼 그렇게/
const toks = (s: string) => [...new Set((s.match(/[가-힣A-Za-z0-9]{2,}/g) || []).filter((w) => !/^(네|예|아|음|그럼|지금|혹시|그리고|제가|저희|고객님|있는데요|있어요|해요|했어요|합니다|입니다)$/.test(w)))]

/** 개인정보 마스킹 (백엔드 Text.mask 와 같은 규칙: 통합 어드민 > 시스템 > 개인정보 마스킹의 규칙을 순서대로) */
export function maskText(t: string) { const m = DICT.mask(t); return { text: m.text, count: m.count } }

/** WiseN STT 는 중간 자막이 없어, 보내는 음성에 말소리가 있으면 그 화자에 "인식 중 (…)" 말풍선을 띄운다 (서버 VoiceDots 와 같은 규칙) */
class VoiceDots {
  static ON = Math.pow(10, -50 / 20); static ONSET = 0.2; static RESEND = 400; static END = 3000
  private lastVoice = 0; private lastSent = 0; private run = 0; private on = false
  constructor(private push: (t: string, d: any) => void, private r: 'a' | 'c', private rate: number) {}
  feed(x: Float32Array, from: number, to: number) {
    const now = performance.now(); let sum = 0, n = 0
    for (let i = Math.max(0, from), e = Math.min(x.length, to); i < e; i++) { sum += x[i] * x[i]; n++ }
    const voice = n > 0 && Math.sqrt(sum / n) > VoiceDots.ON
    this.run = voice ? this.run + n : 0
    if (voice && this.run >= this.rate * VoiceDots.ONSET) {
      this.lastVoice = now
      if (!this.on || now - this.lastSent > VoiceDots.RESEND) { this.push('partial', { r: this.r, t: '', v: true }); this.lastSent = now; this.on = true }
    } else if (!voice && this.on && now - this.lastVoice > VoiceDots.END) this.end()
  }
  reset() { this.on = false; this.run = 0 }
  end() { if (this.on) { this.on = false; this.push('partial_end', { r: this.r }) } }
}

export class LiveCall {
  h: Host; ws: WebSocket | null = null; timer = 0; idx = 0; finals = 0; sent: number[] = []; t0 = 0; seconds = 0; stopped = false; done = false; cls: any = null; lastClsMs = 0
  constructor(h: Host) { this.h = h }
  private seg(r: 'a' | 'c', t: string, src: string, extra: any = {}) {
    const s = this.h.snap; if (s.ended) return
    if (!s.startedAt) s.startedAt = Date.now()
    // STT 할루시네이션 거르기 (백엔드 CallService.collapseRepeats·SttV1Session.suspect 와 같은 규칙)
    const t0 = t; t = collapseRepeats(t); if (!t) return
    const am = extra.audioMs, sec = am ? (am.end - am.start) / 1000 : 0
    const suspect = t0.length - t.length >= 50 ? '같은 말이 비정상적으로 반복됨' : sec > 0 && t.length > 30 && t.length / sec > 15 ? '말 길이에 비해 글자가 너무 많음' : null
    if (suspect) { const mk = maskText(t); this.h.push('segment', { idx: -1 - s.segments.filter((x: any) => x.suspect).length, r, t: mk.text, maskCount: mk.count, terms: [], at: mmss(Date.now() - s.startedAt), src, suspect, ...extra }); return }
    const mk = maskText(t), n = t.toLowerCase(), ks = [...new Set(this.h.terms().filter((w) => n.includes(w.toLowerCase())))]
    const terms = ks.filter((w) => !ks.some((o) => o !== w && o.toLowerCase().includes(w.toLowerCase()))).slice(0, 8)
    const d = { idx: s.segments.filter((x: any) => !x.suspect).length, r, t: mk.text, maskCount: mk.count, terms, at: mmss(Date.now() - s.startedAt), src, sent: r === 'c' ? sentOf(t) : null, ...extra }
    this.h.push('segment', d)
    this.analyze()
  }
  /** 발화가 들어올 때마다: 고객 발화면 POC 분류(켜져 있으면), 지식 추천은 KMS 목록 검색. */
  async analyze() {
    const s = this.h.snap, L: any[] = s.segments.filter((x: any) => !x.suspect), cust = L.filter((x) => x.r === 'c').map((x) => x.t as string)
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
    recs.forEach((d, i) => { const c = this.seen.get(d.n) || { d, v: 0 }; c.v += 3 - i; c.d = d; this.seen.set(d.n, c) }) // 통화 동안 많이·높게 추천된 지식 (AI QA 채점 기준)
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
  engine: any = null; ending = false; seen = new Map<number, { d: any; v: number }>()

  utterance(r: 'a' | 'c', t: string) { if (t?.trim()) this.seg(r, t.trim(), '직접 입력') }

  /** 녹취 파일을 브라우저에서 디코딩해 WS /v1/stt 로 실시간 송출한다. */
  async start(file: Blob, speed: number) {
    const p = poc(), tr = TR.chosen() ? TR.cfg() : null, rate = tr ? tr.sampleRate : p.sampleRate
    if (tr && !TR.active()) throw new Error('Amazon Transcribe 를 고르셨는데 이 탭에 AWS 키가 없습니다. 통합 어드민 > 시스템 > 엔진 연동 설정에서 키를 넣으세요')
    const buf = await file.arrayBuffer()
    const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: rate })
    const a = await ctx.decodeAudioData(buf)
    const n = a.length, ch0 = a.getChannelData(0), mono = a.numberOfChannels < 2, ch1 = mono ? null : a.getChannelData(1)
    const custLeft = (tr ? tr.customerChannel : p.customerChannel) !== 'right'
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
    if (tr) return this.startTr(a, pk, packets, per, rate, custLeft, speed)
    const s = this.h.snap; s.source = 'WiseN STT (POC) (녹취 스트리밍)'; s.playing = true; if (!s.startedAt) s.startedAt = Date.now()
    this.h.push('status', { status: '통화 중', playing: true, position: s.segments.length, customer: s.customer, source: s.source })
    this.h.push('recording', { state: 'streaming', seconds: this.seconds, sourceRate: a.sampleRate, channels: a.numberOfChannels, position: 0 })
    this.t0 = performance.now()
    const push = (t: string, d: any) => this.h.push(t, d), dc = new VoiceDots(push, 'c', rate), da = mono ? null : new VoiceDots(push, 'a', rate)
    this.dots = () => { dc.end(); da?.end() }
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
          dc.feed(custLeft || mono ? ch0 : ch1!, i * per, (i + 1) * per); if (da && ch1) da.feed(custLeft ? ch1 : ch0, i * per, (i + 1) * per)
          if (i % 10 === 0) this.h.push('recording', { state: 'streaming', seconds: this.seconds, position: (i + 1) / 10 })
        }, period)
      } else if (m.type === 'partial') { // 명세 0.0.1 에는 없음. 오면 중간 자막으로만
        const t = String(m.text || '').trim(); if (t) this.h.push('partial', { r: m.speaker === 'agent' ? 'a' : 'c', t: maskText(t).text })
      } else if (m.type === 'final') {
        const k = Math.min(packets - 1, Math.max(0, Math.ceil((m.end ?? 0) * 10) - 1)), at = this.sent[k] || performance.now()
        this.finals++
        ;(m.speaker === 'agent' ? da : dc)?.reset()
        this.seg(m.speaker === 'agent' ? 'a' : 'c', String(m.text || '').trim(), 'WiseN STT (POC)', { sttMs: Math.round(performance.now() - at), audioMs: { start: Math.round(m.start * 1000), end: Math.round(m.end * 1000) } })
      } else if (m.type === 'done') { if (m.failed_segments) this.h.push('notice', { level: 'warn', message: `STT 인식 실패 구간 ${m.failed_segments}개` }); this.finish() }
      else if (m.type === 'error') this.h.push('notice', { level: 'warn', message: 'STT 오류: ' + m.message })
    }
    ws.onclose = (e) => {
      if (!this.done && e.code !== 1000) this.h.push('notice', { level: 'warn', message: 'STT 세션 종료: ' + ({ 1008: '인증 실패 또는 잘못된 파라미터 (API Key 확인)', 1013: '동시 세션 한도(키당 4개) 초과', 1001: '30초 동안 음성이 오지 않음', 1009: '최대 세션 길이(60분) 초과' } as any)[e.code] || '코드 ' + e.code })
      this.finish()
    }
    ws.onerror = () => this.h.push('notice', { level: 'warn', message: 'STT 연결 오류 (주소·네트워크 확인. 앱 미리보기에서는 외부 접속이 막히니 파일을 Edge·Chrome으로 직접 여세요)' })
    return { seconds: this.seconds, sourceRate: a.sampleRate, channels: a.numberOfChannels, stt: 'WiseN STT (POC)', sendRate: rate, payloadBytes: per * 4, chunkMs: 100, speed, protocol: 'WS /v1/stt (브라우저 직접)' }
  }
  /** Amazon Transcribe 로 송출 (브라우저 → AWS 직접, SigV4 서명 주소). 이벤트 스트림 프레임 안에 PCM16 2채널 인터리브 100ms. */
  private async startTr(a: AudioBuffer, pk: (i: number) => ArrayBuffer, packets: number, per: number, rate: number, custLeft: boolean, speed: number) {
    const LABEL = 'Amazon Transcribe', s = this.h.snap
    s.source = LABEL + ' (녹취 스트리밍)'; s.playing = true; if (!s.startedAt) s.startedAt = Date.now(); this.tr = true
    this.h.push('status', { status: '통화 중', playing: true, position: s.segments.length, customer: s.customer, source: s.source })
    this.h.push('recording', { state: 'streaming', seconds: this.seconds, sourceRate: a.sampleRate, channels: a.numberOfChannels, position: 0 })
    this.t0 = performance.now()
    const { ws, c } = await TR.open(true); this.ws = ws
    const ch0 = a.getChannelData(0), ch1 = a.numberOfChannels < 2 ? null : a.getChannelData(1)
    const db = (r: 'a' | 'c', st: number, en: number) => { // 말 없는 구간에서 만든 문장 거르기 (백엔드 TranscribeSession.suspect 와 같은 기준)
      const src = !ch1 ? ch0 : (r === 'c') === custLeft ? ch0 : ch1, i0 = Math.max(0, Math.floor(st * a.sampleRate)), i1 = Math.min(src.length, Math.ceil(en * a.sampleRate))
      if (i1 - i0 < a.sampleRate / 20) return 0; let sum = 0; for (let i = i0; i < i1; i++) sum += src[i] * src[i]; return 20 * Math.log10(Math.sqrt(sum / (i1 - i0)) + 1e-9)
    }
    ws.onopen = () => {
      const period = Math.max(10, Math.round(100 / Math.max(0.5, Math.min(4, speed || 1))))
      this.timer = window.setInterval(() => {
        if (this.stopped || ws.readyState !== 1) { clearInterval(this.timer); return }
        const i = this.idx
        if (i >= packets) { clearInterval(this.timer); this.end(); return }
        ws.send(TR.audioEvent(new Uint8Array(pk(i)))); this.sent[i] = performance.now(); this.idx = i + 1
        if (i % 10 === 0) this.h.push('recording', { state: 'streaming', seconds: this.seconds, position: (i + 1) / 10 })
      }, period)
    }
    ws.onmessage = (e) => {
      let m: { h: Record<string, string>; body: string }; try { m = TR.decode(e.data) } catch { return }
      const mt = m.h[':message-type']
      if (mt === 'exception' || mt === 'error') { this.h.push('notice', { level: 'warn', message: 'Amazon Transcribe ' + (m.h[':exception-type'] || m.h[':error-code'] || '오류') + ': ' + TR.errMsg(m.body) }); return }
      if (m.h[':event-type'] !== 'TranscriptEvent') return
      for (const r of JSON.parse(m.body)?.Transcript?.Results || []) {
        const alt = r.Alternatives?.[0], text = String(alt?.Transcript || '').trim(); if (!text) continue
        const role: 'a' | 'c' = (r.ChannelId !== 'ch_1') === custLeft ? 'c' : 'a'
        if (r.IsPartial) { this.h.push('partial', { r: role, t: maskText(text).text }); continue }
        const k = Math.min(packets - 1, Math.max(0, Math.ceil((r.EndTime ?? 0) * 10) - 1)), at = this.sent[k] || performance.now()
        const it = (alt.Items || []).filter((x: any) => x.Type === 'pronunciation' && typeof x.Confidence === 'number'), conf = it.length ? Math.round(it.reduce((q: number, x: any) => q + x.Confidence, 0) / it.length * 1000) / 1000 : undefined
        const lv = db(role, r.StartTime, r.EndTime); this.finals++
        if (lv < -50 && lv !== 0) { const mk = maskText(text); this.h.push('segment', { idx: -1 - s.segments.filter((x: any) => x.suspect).length, r: role, t: mk.text, maskCount: mk.count, terms: [], at: mmss(Date.now() - s.startedAt), src: LABEL, suspect: `무음 구간 인식 (${Math.round(lv)} dBFS)` }); continue }
        this.seg(role, text, LABEL, { sttMs: Math.round(performance.now() - at), audioMs: { start: Math.round(r.StartTime * 1000), end: Math.round(r.EndTime * 1000) }, ...(conf !== undefined ? { confidence: conf } : {}) })
      }
    }
    ws.onclose = (e) => { if (!this.done && !(this.ending0 && e.code === 1000)) this.h.push('notice', { level: 'warn', message: 'Amazon Transcribe 세션 종료: 코드 ' + e.code + (e.reason ? ' (' + e.reason + ')' : '') + (e.code === 1006 && !this.idx ? ' · 키·권한(transcribe:StartStreamTranscriptionWebSocket)·리전·네트워크(8443 포트) 확인' : '') }); this.finish() }
    ws.onerror = () => this.h.push('notice', { level: 'warn', message: 'Amazon Transcribe 연결 오류 (키·권한·리전·네트워크 확인)' })
    return { seconds: this.seconds, sourceRate: a.sampleRate, channels: a.numberOfChannels, stt: LABEL, sendRate: rate, payloadBytes: per * 4, chunkMs: 100, speed, protocol: 'StartStreamTranscription WebSocket (브라우저 직접 · ' + c.region + ')' }
  }
  tr = false; ending0 = false
  private end() {
    if (this.tr) { // 빈 AudioEvent 로 끝을 알리면 남은 결과를 보낸 뒤 AWS 가 닫는다 (15초 넘으면 직접 닫음)
      if (this.ending0) return; this.ending0 = true
      try { this.ws?.send(TR.audioEvent(new Uint8Array(0))) } catch { this.finish(); return }
      setTimeout(() => { if (!this.done) { this.h.push('notice', { level: 'warn', message: 'Amazon Transcribe 마지막 결과 대기 시간 초과 (15초)' }); this.finish() } }, 15000); return
    }
    try { this.ws?.send(JSON.stringify({ type: 'end' })) } catch { this.finish() }
  }
  stop() { this.stopped = true; clearInterval(this.timer); this.end() }
  private dots: () => void = () => {}
  private finish() {
    if (this.done) return; this.done = true; clearInterval(this.timer)
    this.dots()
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
    const s = this.h.snap, L: any[] = s.segments.filter((x: any) => !x.suspect)
    if (!L.length || s.ended || this.ending) return
    this.ending = true
    const t0 = performance.now(), cls = s.analysis?.classification, sel = cls?.selected
    const recs: any[] = s.analysis?.recommendations || []
    let sm: any = null, late: Promise<any> | null = null
    if (on.summarize()) {
      // 요약은 종료 후 3초 안에 보여야 하므로 2.5초까지만 기다리고, 늦으면 간단 요약을 먼저 보이고 도착하면 바꾼다 (백엔드 SUMMARY_DEADLINE_MS 와 같음)
      const req = call(poc(), '/v1/summarize', { utterances: L.map((x) => ({ speaker: x.r === 'c' ? 'customer' : 'agent', text: String(x.t).slice(0, 5000) })) }, poc().summarizeMs)
        .then((r: any) => ({ inquiry: r.customer_summary, action: r.agent_summary, result: r.overall_summary, by: 'poc' }))
      req.catch((e: any) => this.h.push('notice', { level: 'warn', message: 'POC 요약 서버 호출 실패, 간단 요약으로 대체: ' + e.message }))
      sm = await Promise.race([req.catch(() => null), new Promise((r) => setTimeout(() => r(null), 2500))])
      if (!sm) late = req.catch(() => null)
    }
    if (!sm) { const c = L.find((x) => x.r === 'c'), a = L.filter((x) => x.r === 'a').slice(-1)[0]; sm = { inquiry: c ? '고객: "' + c.t + '"' : '해당 발언 없음', action: a ? a.t : '해당 발언 없음', result: '(단독 HTML 간단 요약)', by: 'rule' } }
    const ct = sel ? { ...sel, by: 'agent' } : cls ? { code: cls.code, large: cls.large, middle: cls.middle, small: cls.small, by: 'ai' } : undefined
    if (ct) delete (ct as any).at
    const summary = { ...sm, ms: Math.round(performance.now() - t0), keywords: s.analysis?.keywords || [], recommendedKms: recs.map((d) => d.n), confirmed: false, edited: false, ...(ct ? { consultType: ct } : {}), followUps: [], durationSec: s.startedAt ? Math.round((Date.now() - s.startedAt) / 1000) : 0, kmsDocs: recs.map((d) => ({ n: d.n, title: d.title })) }
    s.ended = true
    this.h.push('status', { status: '통화 종료', playing: false, position: L.length, customer: s.customer, source: s.source })
    this.h.push('summary_draft', summary)
    late?.then((x) => { const cur = this.h.snap.summary; if (x && cur && !cur.edited && !cur.confirmed) this.h.push('summary_draft', { ...summary, ...x, ms: Math.round(performance.now() - t0), late: true }) })
    // AI QA: 상담사 팀의 평가기준으로 규칙 채점 → AutoQA 가 켜져 있으면 브라우저가 /qa/score 를 불러 그 결과로 바꾼다
    const rub = this.h.rubric()
    if (rub) {
      const t1 = performance.now(), c0: any = sel || cls
      // 채점 기준 지식: 통화 전체 고객 발화로 다시 찾고, 상담유형이 같은 지식을 먼저
      // 채점 기준 지식: 통화 동안 가장 많이·높게 추천된 업무지식 (상담유형이 정해졌으면 그 유형 우선)
      const code = c0?.code, ranked = [...this.seen.values()].sort((x, y) => y.v - x.v).map((x) => x.d)
      const top = (code && ranked.find((d) => d.code === code)) || ranked[0] || recs[0] || null
      const q: any = QA.score(L.map((x) => ({ r: x.r, t: String(x.t) })), rub, top, cls?.confidence ?? null, c0 ? { code: c0.code, large: c0.large, middle: c0.middle, small: c0.small } : null)
      q.ms = Math.round(performance.now() - t1); q.llm = qaOn() // llm=true 면 화면이 "AutoQA 채점 중"을 보이고 결과를 기다린다
      this.h.push('qa_result', q)
      if (qaOn()) {
        const LL = L.map((x) => ({ r: x.r, t: String(x.t) }))
        qaScore(this.h.id, LL, q, rub).then((r) => {
          if (r) this.h.push('qa_result', r)
          else { this.h.push('qa_result', { ...q, llm: false }); this.h.push('notice', { level: 'warn', message: 'AutoQA 가 채점하지 못해(fallback) 규칙 채점 결과를 씁니다' }) }
        }).catch((e) => { this.h.push('qa_result', { ...q, llm: false }); this.h.push('notice', { level: 'warn', message: 'AutoQA 채점 서버 호출 실패, 규칙 채점 결과를 씁니다: ' + e.message }) })
      }
    } else {
      this.h.push('qa_off', { reason: '평가기준(루브릭)을 찾지 못해 AI QA 를 채점하지 않았습니다' })
    }
    this.h.push('call_ended', { durationSec: summary.durationSec })
  }
}

const REP1 = /(\S+)(?:\s+\1){4,}/g, REPH = /([가-힣]{1,3}?)\1{4,}/g, REPN = /((?:\S+\s+){1,3}\S+)(?:\s+\1){3,}/g
/** 같은 말 5번 이상 / 2~4어절 묶음 4번 이상 / 붙여 쓴 반복을 한 번으로 줄인다. */
export function collapseRepeats(t: string) { return t.replace(REPH, '$1').replace(REP1, '$1').replace(REPN, '$1').replace(REP1, '$1').trim() }
