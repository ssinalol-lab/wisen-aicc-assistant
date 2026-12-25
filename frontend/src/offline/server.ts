/**
 * 단독 HTML 데모(서버 없음)용 가짜 백엔드.
 * - GET: 실제 서버에서 녹화한 응답(계정별)을 돌려준다. KMS 검색·필터는 녹화한 목록으로 브라우저에서 계산한다.
 * - 통화: 시나리오 × 응대 품질마다 녹화한 STOMP 이벤트를 재생 속도에 맞춰 다시 흘려보낸다.
 * - 변경(저장·확정 등): 이 브라우저 메모리에만 반영한다. 새로고침하면 처음 상태로 돌아간다.
 */
import * as live from './live'
import * as TR from './transcribe'
import * as AS from './assist'
import * as DICT from './dict'
import * as OPS from './ops'
import * as SIM from './similar'
type Ev = { type: string; callId: string; seq: number; data: any }
type Rec = { scenarioId: string; variant: string; speed: number; snap0: any; events: [number, Ev][]; ccap: any }
type Data = { gets: { bodies: Record<string, [number, string]>; keys: Record<string, string> }; calls: Rec[] }

let D: Data
const listeners = new Map<string, Set<(e: Ev) => void>>()
const mirrors = new Set<Window>() // 이 화면의 통화를 따라가는 AI Assist 새 창들
export const bus = {
  on(id: string, f: (e: Ev) => void) { if (!listeners.has(id)) listeners.set(id, new Set()); listeners.get(id)!.add(f); return () => listeners.get(id)?.delete(f) },
  emit(e: Ev) { listeners.get(e.callId)?.forEach((f) => f(e)); mirrors.forEach((w) => { try { w.postMessage({ type: 'wisen:bus', ev: e }, '*') } catch { mirrors.delete(w) } }) },
}

const user = () => localStorage.getItem('wisen-user') || 'A1021'
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
function rawGet(path: string, u = user()): [number, any] | null {
  const k = D.gets.keys[u + ' ' + path] ?? D.gets.keys['M0101 ' + path] ?? D.gets.keys['S0001 ' + path] ?? D.gets.keys['A1021 ' + path]
    ?? Object.entries(D.gets.keys).find(([kk]) => kk.endsWith(' ' + path))?.[1]
  if (!k) return null
  const [st, b] = D.gets.bodies[k]
  try { return [st, JSON.parse(b)] } catch { return [st, b] }
}
const local = new Map<string, any>() // 이 브라우저에서 바꾼 GET 결과 (user path)
function get(path: string): [number, any] | null {
  const l = local.get(user() + ' ' + path) ?? local.get('* ' + path)
  if (l !== undefined) return [200, clone(l)]
  const r = rawGet(path); return r ? [r[0], clone(r[1])] : null
}

// ---------------- 통화 재생 ----------------
class Sim {
  id: string; rec: Rec; snap: any; i = 0; seq = 0; timer = 0; factor = 1; playing = false; chosen: any = null; live: live.LiveCall | null = null
  constructor(rec: Rec) {
    this.rec = rec; this.id = rec.snap0.callId
    this.snap = clone(rec.snap0); this.snap.seq = 0; this.snap.ops = rec.variant ? rec.variant.split(',') : []
    // 녹화는 상담사 김하늘(A1021) 계정으로 했으므로, 통화의 상담사는 지금 로그인한 계정으로 바꾼다
    const me: any = ([] as any[]).concat(get('/accounts')?.[1] || []).find((x: any) => x.id === user())
    if (me) { this.snap.agentId = me.id; this.snap.agentName = me.name }
  }
  /** POC 실연동(LiveCall)이 이벤트를 넣는 입구. */
  liveCall() {
    if (!this.live) this.live = new live.LiveCall({ id: this.id, snap: this.snap, push: (t, d) => this.send(t, d), kms: (q, k) => kmsSearch(q, k).items, types: () => get('/consult-types')?.[1] || [], assist: (c, L, neg) => ({ scripts: AS.scripts(actx(), c, L, meName(), neg), nba: AS.nba(actx(), c, L, neg) }), terms: termList, rubric: () => (get('/rubrics/mine?agentId=' + user())?.[1] || get('/rubrics/mine?agentId=A1021')?.[1])?.rubric || null })
    return this.live
  }
  private send(type: string, data: any) {
    const e: Ev = { type, callId: this.id, seq: ++this.seq, data: clone(data) }
    if (type === 'analysis' && e.data?.ta) e.data.ta.risk = OPS.riskOf(this.snap.segments) // 녹화에 없는 민원 위험도는 여기서 계산
    if (type === 'summary_draft' && e.data) e.data.risk = OPS.riskOf(this.snap.segments)
    this.reduce(e); bus.emit(e)
  }
  private reduce(e: Ev) {
    const s = this.snap; s.seq = e.seq
    switch (e.type) {
      case 'status': Object.assign(s, { status: e.data.status, playing: e.data.playing, position: e.data.position, customer: e.data.customer, source: e.data.source }); break
      case 'segment': s.segments = [...s.segments, e.data]; if (!s.startedAt) s.startedAt = Date.now(); break
      case 'analysis': s.analysis = e.data; logShown(this.id, e.data); break
      case 'summary_draft': s.summary = e.data; break
      case 'qa_result': s.qa = e.data; break
      case 'qa_off': s.qaOff = e.data?.reason || '채점 엔진 없음'; break
      case 'call_ended': s.ended = true; s.playing = false; s.status = '통화 종료'; break
      case 'recording': s.recording = e.data; break
    }
  }
  private fire(e: Ev) {
    let d = e.data
    if (e.type === 'analysis' && this.chosen && d?.classification) d = { ...d, classification: { ...d.classification, selected: this.chosen } }
    if (e.type === 'summary_draft' && this.chosen && d) { const ct = { ...this.chosen, by: 'agent' }; delete ct.at; d = { ...d, consultType: ct } }
    if (e.type === 'status' && this.i < this.rec.events.length - 1) d = { ...d, playing: this.playing }
    this.send(e.type, d)
  }
  private next() {
    const ev = this.rec.events
    if (this.i >= ev.length) { this.playing = false; return }
    this.fire(ev[this.i][1]); this.i++
    if (this.i >= ev.length) { this.playing = false; return }
    const gap = Math.max(0, ev[this.i][0] - ev[this.i - 1][0]) * this.factor
    this.timer = window.setTimeout(() => this.next(), this.factor === 0 ? 4 : gap)
  }
  play(speed: number) {
    if (this.snap.ended) return
    clearTimeout(this.timer); this.playing = true
    this.factor = speed ? this.rec.speed / speed : 0
    if (this.i === 0) this.next()
    else { this.send('status', { ...this.statusOf(), status: '통화 중', playing: true }); this.timer = window.setTimeout(() => this.next(), 50) }
  }
  private statusOf() { const s = this.snap; return { status: s.status, playing: s.playing, position: s.segments.length, customer: s.customer, source: s.source } }
  pause() { clearTimeout(this.timer); this.playing = false; this.send('status', { ...this.statusOf(), status: '일시정지', playing: false }) }
  step() {
    clearTimeout(this.timer); const ev = this.rec.events
    let seen = false
    while (this.i < ev.length) {
      const e = ev[this.i][1]
      if (e.type === 'segment') { if (seen) break; seen = true }
      if (e.type === 'call_ended' && !seen) { /* 대본 끝: 종료까지 흘려보냄 */ }
      this.fire(e); this.i++
    }
    this.playing = false
  }
  end() { clearTimeout(this.timer); const ev = this.rec.events; while (this.i < ev.length) { this.fire(ev[this.i][1]); this.i++ } this.playing = false }
  choose(code: string | null) {
    if (!code) this.chosen = null
    else {
      const t = (get('/consult-types')?.[1] || []).find((x: any) => x.code === code)
      if (!t) throw new Error('상담유형 코드가 없습니다: ' + code)
      this.chosen = { code: t.code, large: t.large, middle: t.middle, small: t.small, by: 'agent', at: new Date().toTimeString().slice(0, 8) }
    }
    const a = this.snap.analysis
    if (a?.classification) { const c = { ...a.classification }; if (this.chosen) c.selected = this.chosen; else delete c.selected; this.send('analysis', { ...a, classification: c }) }
    if (this.snap.ended && this.snap.summary && this.chosen) { const ct = { ...this.chosen }; delete ct.at; this.send('summary_draft', { ...this.snap.summary, consultType: ct }) }
    return this.chosen || { selected: 'auto' }
  }
}
const sims = new Map<string, Sim>()
let pastC: ReturnType<typeof SIM.past> | null = null
const pastCases = () => (pastC ??= SIM.past(D.calls, rawGet('/qa/results?full=true', 'M0101')?.[1] || rawGet('/qa/results', 'M0101')?.[1] || []))

// ---------------- 추천 이력 (이 브라우저 메모리) ----------------
const KINDS: Record<string, string> = { doc: '업무지식', faq: 'FAQ', script: '스크립트', nba: '다음 할 일' }
const recLogs: any[] = []; let recId = 900000
const meName = () => (get('/me')?.[1] || {}).name || '상담사'
const kmsDoc = (n: number) => (get('/kms')?.[1] || []).find((x: any) => x.n === n)
const actx = (): AS.Ctx => ({ scripts: get('/assist/scripts')?.[1] || [], rules: get('/assist/nba-rules')?.[1] || [], types: get('/consult-types')?.[1] || [], kms: kmsDoc })
const typeName = (code: string | null) => { const t = code ? (get('/consult-types')?.[1] || []).find((x: any) => x.code === code) : null; return t ? t.middle + ' > ' + t.small : '' }
function logShown(callId: string, a: any) {
  if (!a) return
  const code = a.classification?.selected?.code || a.classification?.code || null, now = new Date()
  const at = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
  const put = (kind: string, items: any[]) => (items || []).forEach((it, i) => {
    const ref = String(kind === 'doc' || kind === 'faq' ? it.n : it.id)
    if (recLogs.some((r) => r.callId === callId && r.kind === kind && r.ref === ref)) return
    const d = kind === 'doc' || kind === 'faq'
    recLogs.push({ id: ++recId, callId, agentId: user(), date: at.slice(0, 10), shownAt: at, kind, kindName: KINDS[kind], ref,
      title: d ? it.title : kind === 'nba' ? it.action : it.title, docNo: d ? it.n : it.kmsNo ?? null, docTitle: d ? it.title : it.kmsTitle ?? null,
      evidence: d ? it.evidence ?? it.lead ?? null : it.why, typeCode: code, typeName: typeName(code), rank: i + 1, score: d ? it.score ?? null : null,
      clicked: false, adopted: false, vote: 0, seed: false })
  })
  put('doc', a.recommendations); put('faq', a.faq); put('script', a.scripts); put('nba', a.nba)
}
function recEvent(callId: string, b: any) {
  const e = recLogs.find((r) => r.callId === callId && r.kind === b?.kind && r.ref === String(b?.ref))
  if (!e) return { callId, kind: b?.kind, ref: b?.ref, logged: false }
  if (b.action === 'open') e.clicked = true
  if (b.action === 'adopt') { e.clicked = true; e.adopted = true }
  if (b.action === 'unadopt') e.adopted = false
  if (b.action === 'vote') e.vote = Math.sign(Number(b.value || 0))
  return e
}
// 업무용어 사전 (백엔드 SearchEngine.buildTerms 와 같은 규칙, 키워드 관리의 등록 업무용어·제외어 반영) — STT 대화록 밑줄·키워드에 쓴다
let termCache: { src: Map<string, string>; excluded: string[] } | null = null
const keywords = (): any[] | null => { const r = get('/keywords'); return r && r[0] === 200 && Array.isArray(r[1]) ? r[1] : null }
function termInfo() { return termCache ??= DICT.buildTerms(get('/consult-types')?.[1] || [], get('/kms')?.[1] || [], keywords(), get('/search/settings')?.[1]?.terms || '') }
function termList() { return [...termInfo().src.keys()] }
// 마스킹 규칙: 녹화한 서버 규칙으로 시작
const maskList = (): any[] => { const r = get('/admin/mask-rules'); return r && r[0] === 200 && Array.isArray(r[1]) ? r[1] : [] }
// SSO 티켓 (단독 HTML: 서명 없이 1회용·60초만 흉내)
const usedTickets = new Set<string>()

// ---------------- KMS 검색 (녹화한 목록으로 간단 계산) ----------------
const toks = (s: string) => (s.toLowerCase().match(/[가-힣a-z0-9]{2,}/g) || [])
function kmsSearch(q: string, topK: number) {
  const list: any[] = get('/kms')?.[1] || []
  const qt = toks(q)
  const scored = list.map((d) => {
    const hay = (d.title + ' ' + d.answer + ' ' + d.path).toLowerCase()
    let hit = 0; for (const t of qt) { if (hay.includes(t)) hit++; else if (t.length > 2 && hay.includes(t.slice(0, 2))) hit += 0.4 }
    const raw = qt.length ? hit / qt.length : 0
    const lead = (d.answer || '').split('\n')[0]
    return { ...d, score: Math.round(raw * 100), raw, keywordScore: raw, vectorScore: 0, evidence: lead, lead, related: [], representative: true }
  }).filter((d) => d.raw > 0).sort((a, b) => b.raw - a.raw).slice(0, topK)
  return { items: scored, ms: 3, engine: { ms: 0, status: 'offline' }, tokens: qt }
}

// ---------------- BMT 원본 비교 (녹화본 = 원본) ----------------
const canKm = () => ((rawGet('/me')?.[1] || {}).features || []).includes('km')
function setKms(list: any[]) { local.set('* /kms', list); termCache = null }
function setTypes(list: any[]) { local.set('* /consult-types', list); termCache = null }
function diffPart(base: any[], cur: any[], key: string, fields: string[]) {
  const b = new Map(base.map((x) => [String(x[key]), x])), c = new Map(cur.map((x) => [String(x[key]), x]))
  const added = [...c.keys()].filter((k) => !b.has(k)), removed = [...b.keys()].filter((k) => !c.has(k))
  const changed = [...c.keys()].filter((k) => b.has(k) && fields.some((f) => String(b.get(k)[f] ?? '') !== String(c.get(k)[f] ?? '')))
  return { baseline: base.length, current: cur.length, added, changed, removed, same: !added.length && !changed.length && !removed.length }
}
function baselineDiff() {
  const kms = diffPart(rawGet('/kms')?.[1] || [], get('/kms')?.[1] || [], 'n', ['title', 'answer', 'path', 'code', 'channel', 'conflict', 'kind'])
  const types = diffPart(rawGet('/consult-types')?.[1] || [], get('/consult-types')?.[1] || [], 'code', ['large', 'middle', 'small'])
  return { kms, types, same: kms.same && types.same, capturedAt: '녹화본' }
}

// ---------------- 라우팅 ----------------
function ok(v: any, st = 200) { return new Response(typeof v === 'string' ? v : JSON.stringify(v), { status: st, headers: { 'content-type': typeof v === 'string' ? 'text/plain; charset=utf-8' : 'application/json' } }) }
function err(st: number, msg: string) { return ok({ code: st === 403 ? 'forbidden' : st === 404 ? 'not_found' : 'bad_request', message: msg, traceId: 'offline' }, st) }

async function handle(method: string, url: URL, body: any): Promise<Response> {
  const p = url.pathname.replace(/^.*\/api\/v1/, ''), q = url.searchParams, full = p + url.search
  let m: RegExpMatchArray | null
  // 통화
  if (method === 'POST' && p === '/calls') {
    const vr = (body?.variants || []).join(','), sc = body?.scenarioId || 'S01'
    const rec = D.calls.find((r) => r.scenarioId === sc && r.variant === vr) || D.calls.find((r) => r.scenarioId === sc) || D.calls[0]
    const old = sims.get(rec.snap0.callId); if (old) old.pause()
    const s = new Sim(rec); sims.set(s.id, s); return ok(clone(s.snap))
  }
  // 위험 상담 알림 · 실시간 모니터링 (이 브라우저에, 재생 중인 통화를 훑어 감지)
  { const me: any = ([] as any[]).concat(get('/accounts')?.[1] || []).find((x: any) => x.id === user()) || rawGet('/me')?.[1] || {}
    const accs: any[] = ([] as any[]).concat(get('/accounts')?.[1] || [])
    const r = OPS.handleRisk(method, p, { ...(body || {}), __q: url.search }, { id: me.id || user(), name: me.name || '', team: me.team || '', role: me.role || '', features: me.features || [] }, [...sims.values()], (id) => accs.find((x) => x.id === id)?.team || '')
    if (r) return r[0] === 200 ? ok(r[1]) : err(r[0], r[1].message)
    const c = OPS.handleChat(method, p, body, { id: me.id || user(), name: me.name || '', team: me.team || '', role: me.role || '', features: me.features || [] }, [...sims.values()], (id) => accs.find((x) => x.id === id)?.team || '')
    if (c) return c[0] === 200 ? ok(c[1]) : err(c[0], c[1].message)
    const h = OPS.handleHist(p, [...sims.values()])
    if (h) return h[0] === 200 ? ok(h[1]) : err(h[0], h[1].message) }
  if ((m = p.match(/^\/calls\/([^/:]+)(.*)$/))) {
    const s = sims.get(m[1]), rest = m[2]
    if (!s) return err(404, '통화가 없습니다 (단독 HTML 데모는 새로고침하면 통화가 초기화됩니다)')
    if (rest === '/snapshot') return ok(clone(s.snap))
    if (rest === '/similar-cases') return ok(SIM.find(s.snap.segments, s.chosen || s.snap.analysis?.classification, pastCases(), termList()))
    if (rest === ':play') { s.play(body?.speed ?? 2); return ok({ ok: true }) }
    if (rest === ':pause') { s.pause(); return ok({ ok: true }) }
    if (rest === ':step') { s.step(); return ok({ ok: true }) }
    if (rest === ':end') { if (s.live) await s.live.endCall(); else s.end(); return ok({ ok: true }) }
    if (rest === '/utterance' && method === 'POST') { s.liveCall().utterance(body?.r === 'a' ? 'a' : 'c', String(body?.t || '')); return ok({ ok: true }) }
    if (rest === '/recording:stop') { s.live?.stop(); return ok({ ok: true }) }
    if (rest === '/memo' && method === 'PUT') { const m = DICT.mask(String(body?.text ?? '').slice(0, 4000)); (s.snap as any).memo = m.text; if (s.snap.summary?.confirmed) (s.snap.summary as any).memo = m.text; return ok({ memo: m.text, masked: m.count }) }
    if (rest === '/classification') { try { return ok(s.choose(body?.code ?? null)) } catch (e: any) { return err(400, e.message) } }
    if (rest === '/ccap-preview') { const c = clone(s.rec.ccap); if (s.snap.summary) { c.summary = { inquiry: s.snap.summary.inquiry, action: s.snap.summary.action, result: s.snap.summary.result }; if (s.snap.summary.consultType) c.consultType = s.snap.summary.consultType } return ok(c) }
    if (rest === '/summary') { const sm: any = { ...s.snap.summary, ...body, confirmed: true, edited: true }; if ((s.snap as any).memo) sm.memo = (s.snap as any).memo; s.snap.summary = sm; bus.emit({ type: 'summary_draft', callId: s.id, seq: ++s.seq, data: sm }); s.snap.seq = s.seq; return s.rec.ccap ? handle('GET', new URL(url.origin + '/api/v1/calls/' + s.id + '/ccap-preview'), null) : ok({ ok: true }) }
    if (rest === '/feedback') { if (body?.kmsNo != null) for (const k of ['doc', 'faq']) recEvent(s.id, { kind: k, ref: body.kmsNo, action: 'vote', value: body.vote ?? body.value ?? 1 }); return ok({ [body?.kmsNo]: 1 }) }
    if (rest === '/recommend-events' && method === 'POST') return ok(clone(recEvent(s.id, body)))
    if (rest === '/recommend-logs') return ok(clone(recLogs.filter((r) => r.callId === s.id)))
    if (rest === '/recording' && method === 'POST') {
      const trOn = TR.chosen()
      if (trOn && !TR.active()) return err(400, 'Amazon Transcribe 를 쓰려면 통합 어드민 > 시스템 > 엔진 연동 설정에서 이 탭에 AWS 키를 넣으세요 (키는 파일에 저장되지 않습니다)')
      if (!trOn && !live.on.stt()) return err(400, '녹취 STT 는 통합 어드민 > 시스템 > 엔진 연동 설정에서 POC 서버 주소·웹 전용 API Key 를 넣고 실시간 STT 를 켜면 쓸 수 있습니다')
      const fd = body instanceof FormData ? body : null, tx = fd?.get('tx'), rx = fd?.get('rx')
      if ((tx instanceof Blob) !== (rx instanceof Blob)) return err(400, 'tx(상담사)와 rx(고객) 파일을 둘 다 주세요')
      let f: any = fd?.get('file')
      if (tx instanceof Blob && rx instanceof Blob) { try { f = await pairWav(tx, rx, (trOn ? TR.cfg().customerChannel : live.poc().customerChannel) !== 'right') } catch (e: any) { return err(400, '오디오를 읽지 못했습니다: ' + e.message) } }
      if (!(f instanceof Blob)) return err(400, '단독 HTML 데모에서는 녹취 파일만 쓸 수 있습니다 (URL 은 서버 필요)')
      try { return ok(await s.liveCall().start(f, Number((body as FormData).get('speed') || 1))) } catch (e: any) { return err(400, /AWS|Transcribe|서명/.test(e.message) ? e.message : '오디오를 읽지 못했습니다: ' + e.message) }
    }
    return ok({ ok: true })
  }
  // SSO: 통합 어드민에서 받은 1회용 티켓으로 AI Assist 새 창이 같은 계정으로 들어온다
  if (p === '/auth/sso-ticket' && method === 'POST') { const exp = Date.now() + 60000; return ok({ ticket: btoa(encodeURIComponent([user(), exp, Math.random().toString(36).slice(2)].join('|'))), expiresInSec: 60, userId: user() }) }
  if (p === '/auth/sso' && method === 'POST') {
    let u = '', exp = 0; try { [u, exp] = decodeURIComponent(atob(String(body?.ticket || ''))).split('|') as any; exp = Number(exp) } catch { return err(400, 'SSO 티켓이 올바르지 않습니다') }
    if (!u || Date.now() > exp) return err(400, 'SSO 티켓이 만료되었습니다'); if (usedTickets.has(body.ticket)) return err(400, '이미 사용한 SSO 티켓입니다')
    usedTickets.add(body.ticket); localStorage.setItem('wisen-user', u)
    const me: any = ([] as any[]).concat(get('/accounts')?.[1] || []).find((x: any) => x.id === u) || {}
    return ok({ userId: u, name: me.name || u, team: me.team || '', role: me.role || '' })
  }
  // 키워드 관리 (이 브라우저에서만 반영)
  if (p === '/keywords/effective' && method === 'GET') {
    const ti = termInfo(), reg = new Map((keywords() || []).filter((k) => k.kind === 'term' && k.active).map((k) => [k.word, k.id]))
    const terms = [...ti.src].map(([word, source]) => ({ word, source, ...(reg.has(word) ? { id: reg.get(word) } : {}) }))
    const by = { type: 0, kms: 0, user: 0 } as any; terms.forEach((t) => by[t.source]++)
    return ok({ total: terms.length, bySource: by, terms, excluded: ti.excluded })
  }
  if (p === '/keywords/stt-vocabulary' && method === 'GET') return ok(DICT.vocabulary(keywords() || []))
  if (p === '/keywords:bulk' && method === 'POST') {
    const list: any[] = keywords() || [], kind = body?.kind, have = new Set(list.filter((k) => k.kind === kind).map((k) => k.word)), added: string[] = [], skipped: string[] = []
    if (!['term', 'stop'].includes(kind)) return err(400, '구분은 term(업무용어) 또는 stop(제외어)입니다')
    let id = list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1
    for (const w0 of String(body?.words || '').split(/[\n,]/)) { const w = w0.trim(); if (!w) continue; if (w.length > 60 || have.has(w)) { skipped.push(w); continue } have.add(w); list.push({ id: id++, word: w, kind, category: body?.category || '', display: '', stt: kind === 'term', active: true, memo: '', updatedAt: new Date().toISOString(), updatedBy: user() }); added.push(w) }
    if (!added.length && !skipped.length) return err(400, '추가할 키워드를 입력하세요')
    local.set('* /keywords', list); termCache = null; return ok({ added, skipped })
  }
  if ((m = p.match(/^\/keywords(?:\/(\d+))?$/)) && method !== 'GET') {
    const list: any[] = keywords() || [], id = m[1] ? Number(m[1]) : null
    if (method === 'DELETE') { local.set('* /keywords', list.filter((x) => x.id !== id)); termCache = null; return ok({ ok: true }) }
    const w = String(body?.word || '').trim()
    if (!w) return err(400, '키워드를 입력하세요'); if (!['term', 'stop'].includes(body?.kind)) return err(400, '구분은 term(업무용어) 또는 stop(제외어)입니다')
    if (list.some((x) => x.kind === body.kind && x.word === w && x.id !== id)) return err(400, `이미 등록된 ${body.kind === 'term' ? '업무용어' : '제외어'}입니다: ${w}`)
    const e = { ...(id ? list.find((x) => x.id === id) : {}), ...body, word: w, stt: body.kind === 'term' && !!body.stt, id: id ?? list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1, updatedAt: new Date().toISOString(), updatedBy: user() }
    local.set('* /keywords', id ? list.map((x) => (x.id === id ? e : x)) : [...list, e]); termCache = null; return ok(e)
  }
  // 개인정보 마스킹 규칙 (이 브라우저에서만 반영)
  if (p === '/admin/mask-rules/test' && method === 'POST') {
    if (!String(body?.text || '').trim()) return err(400, '시험할 문장을 입력하세요')
    if (body?.rule) { const v = DICT.validate({ ...body.rule, sample: '' }); if (v) return err(400, v) }
    return ok(DICT.testMask(String(body.text), body?.rule || null))
  }
  if ((m = p.match(/^\/admin\/mask-rules(?:\/(\d+))?$/)) && method !== 'GET') {
    const list: any[] = maskList(), id = m[1] ? Number(m[1]) : null
    let next = list
    if (method === 'DELETE') next = list.filter((x) => x.id !== id)
    else { const v = DICT.validate(body || {}); if (v) return err(400, v); const e = { ...(id ? list.find((x) => x.id === id) : {}), ...body, sortNo: Number(body.sortNo) || 0, id: id ?? list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1, updatedAt: new Date().toISOString(), updatedBy: user() }; next = id ? list.map((x) => (x.id === id ? e : x)) : [...list, e] }
    next = [...next].sort((a, b) => a.sortNo - b.sortNo || a.id - b.id)
    local.set('* /admin/mask-rules', next); DICT.setMaskRules(next); return ok(method === 'DELETE' ? { ok: true } : next.find((x) => x.id === (id ?? Math.max(...next.map((y) => y.id)))))
  }
  // Agent Assist 추천 관리: 등록 스크립트·NBA 룰 (이 브라우저에서만 반영)
  if ((m = p.match(/^\/assist\/(scripts|nba-rules)(?:\/(\d+))?$/)) && method !== 'GET') {
    const key = '/assist/' + m[1], list: any[] = get(key)?.[1] || [], id = m[2] ? Number(m[2]) : null
    if (method === 'DELETE') { local.set('* ' + key, list.filter((x) => x.id !== id)); return ok({ ok: true }) }
    const e = { ...(id ? list.find((x) => x.id === id) : {}), ...body, id: id ?? list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1, updatedAt: new Date().toISOString(), updatedBy: user() }
    local.set('* ' + key, id ? list.map((x) => (x.id === id ? e : x)) : [...list, e]); return ok(e)
  }
  if (p === '/assist/preview' && method === 'POST') return ok(AS.preview(actx(), body?.code || null, body?.text || '', !!body?.neg))
  if (p === '/assist/recommend-logs' && method === 'GET') {
    const ag = q.get('agentId') || '', kd = q.get('kind') || '', cd = q.get('code') || '', ad = q.get('adopted'), lim = Math.max(1, Math.min(300, Number(q.get('limit') || 100)))
    const rows = [...recLogs].reverse().concat(([] as any[]).concat(Array.isArray(get('/assist/recommend-logs?limit=300')?.[1]) ? get('/assist/recommend-logs?limit=300')![1] : []))
    return ok(rows.filter((e: any) => (!ag || e.agentId === ag) && (!kd || e.kind === kd) && (!cd || String(e.typeCode || '').startsWith(cd)) && (ad == null || ad === '' || String(e.adopted) === ad)).slice(0, lim))
  }
  // 공지·위험 알림·팀장 채팅 (이 브라우저에)
  { const me: any = ([] as any[]).concat(get('/accounts')?.[1] || []).find((x: any) => x.id === user()) || rawGet('/me')?.[1] || {}
    const r = OPS.handle(method, p, body, { id: me.id || user(), name: me.name || '', team: me.team || '', role: me.role || '', features: me.features || [] })
    if (r) return r[0] === 200 ? ok(r[1]) : err(r[0], r[1].message) }
  // 사용자별 화면 설정 (상담 화면 블록 배치): 단독 HTML 은 이 브라우저에 사용자별로
  { const m = p.match(/^\/me\/prefs\/([a-z-]+)$/); if (m) { const k = 'wisen-pref:' + user() + ':' + m[1]
    if (method === 'GET') { try { return ok(JSON.parse(localStorage.getItem(k) || 'null')) } catch { return ok(null) } }
    if (method === 'PUT') { localStorage.setItem(k, JSON.stringify(body)); return ok(body) }
    if (method === 'DELETE') { localStorage.removeItem(k); return ok({ ok: true }) } } }
  // 엔진 연동 설정: 이 브라우저에만 저장, 브라우저가 POC 서버를 직접 부른다
  if (p === '/admin/engine-link' && method === 'GET') return ok({ ...live.view(), transcribe: TR.view() })
  if (p === '/admin/engine-link' && method === 'PUT') { try { const ch = TR.save(body); const r = live.save(body, user()); return ok({ ...r, transcribe: TR.view(), changed: [...ch, ...(r.changed || [])] }) } catch (e: any) { return err(400, e.message) } }
  if (p === '/admin/engine-link/transcribe-test' && method === 'POST') return ok(await TR.probe())
  if (p === '/admin/engine-link/qa-test' && method === 'POST') { try { return ok(await live.qaTest(body)) } catch (e: any) { return err(400, e.message) } }
  if (p === '/admin/engine-link/test' && method === 'POST') return ok(await live.test(body, get('/consult-types')?.[1] || []))
  if (p === '/system/engines' && method === 'GET' && TR.chosen()) { const r = get(p), j = { ...(r?.[1] || {}) }, c = TR.cfg(); j.stt = { mode: 'transcribe', label: 'Amazon Transcribe', region: c.region, sampleRate: c.sampleRate, customerChannel: c.customerChannel, agentChannel: c.customerChannel === 'right' ? 0 : 1, keySet: TR.active() }; return ok(j) }
  if (p === '/system/status' && method === 'GET') { const r = get(p); return ok({ ...(r?.[1] || {}), sttEngine: TR.chosen() ? 'transcribe' : 'wisen', sttKey: TR.chosen() ? TR.active() : undefined, poc: { stt: !TR.chosen() && live.on.stt(), classify: live.on.classify(), summarize: live.on.summarize() } }) }
  // 신규 지식 후보: 녹화한 초안을 이 브라우저에서 고치고 승인·반려 (승인하면 이 브라우저의 지식에 등록)
  if (p.startsWith('/admin/kms-candidates') && method !== 'GET') {
    if (!canKm()) return err(403, '지식 관리 권한이 없습니다')
    const c = get('/admin/kms-candidates')?.[1]; if (!c?.items) return err(404, '녹화한 지식 후보가 없습니다')
    const put = () => local.set('* /admin/kms-candidates', c)
    if (p.endsWith('/run')) return ok({ scanned: c.last?.scanned ?? 0, created: 0, known: c.items.length })
    const mm = p.match(/^\/admin\/kms-candidates\/(\d+)(?:\/(approve|reject))?$/), e = mm && c.items.find((x: any) => x.id === Number(mm[1]))
    if (!e) return err(404, '지식 후보가 없습니다'); if (e.status !== 'draft') return err(400, '이미 처리한 후보입니다')
    if (mm![2] !== 'reject') { if (body?.title !== undefined) { if (!String(body.title).trim() || !String(body.answer || '').trim()) return err(400, '질문과 답변을 입력하세요'); Object.assign(e, { title: String(body.title).trim(), answer: body.answer, code: body.code, kind: body.kind || 'faq' }) } }
    const done = (st: string) => Object.assign(e, { status: st, reviewer: meName(), reviewedAt: new Date().toISOString() })
    if (mm![2] === 'approve') { const r = await handle('POST', new URL(url.origin + '/api/v1/kms'), { title: e.title, answer: e.answer, code: e.code, kind: e.kind }); if (!r.ok) return r; e.kmsNo = (await r.json()).n; done('approved'); put(); return ok({ ok: true, kmsNo: e.kmsNo }) }
    if (mm![2] === 'reject') { done('rejected'); e.note = String(body?.note || '') }
    put(); return ok({ ok: true })
  }
  // 지식·상담유형 추가·수정·삭제와 BMT 원본 복구 (이 브라우저에서만 반영, 원본은 녹화본)
  if (p === '/kms/baseline' && method === 'GET') return ok(baselineDiff())
  if (p === '/kms:restore-baseline' && method === 'POST') { const d = baselineDiff(); local.delete('* /kms'); local.delete('* /consult-types'); termCache = null; return ok({ ok: true, restored: d }) }
  if ((p === '/kms' && method === 'POST') || ((m = p.match(/^\/kms\/(\d+)$/)) && (method === 'PUT' || method === 'DELETE'))) {
    if (!canKm()) return err(403, '지식 관리 권한이 없습니다')
    const list: any[] = get('/kms')?.[1] || [], n = m ? Number(m[1]) : null, i = n == null ? -1 : list.findIndex((x) => x.n === n)
    if (n != null && i < 0) return err(404, '지식 #' + n + ' 이 없습니다')
    if (method === 'DELETE') { list.splice(i, 1); setKms(list); return ok({ ok: true }) }
    if (!String(body?.title || '').trim()) return err(400, '제목을 입력하세요')
    const old = i >= 0 ? list[i] : null, code = String(body?.code ?? old?.code ?? ''), t = (get('/consult-types')?.[1] || []).find((x: any) => x.code === code)
    const d = { ...(old || {}), n: old ? old.n : Math.max(0, ...list.map((x) => x.n)) + 1, title: String(body.title).trim(), answer: String(body.answer ?? ''), code, channel: String(body.channel ?? old?.channel ?? ''), conflict: String(body.conflict ?? old?.conflict ?? ''),
      date: old?.date || '', dup: old?.dup || [], kind: body.kind || old?.kind || 'doc', path: t ? `${t.large} > ${t.middle} > ${t.small}` : old?.path || '', source: !old ? '신규' : old.source === '원본' ? '수정' : old.source }
    if (old) list[i] = d; else list.push(d)
    setKms(list); return ok(d)
  }
  if ((m = p.match(/^\/kms\/(\d+):revert$/)) && method === 'POST') {
    const list: any[] = get('/kms')?.[1] || [], o = (rawGet('/kms')?.[1] || []).find((x: any) => String(x.n) === m![1]), i = list.findIndex((x) => String(x.n) === m![1])
    if (!o || i < 0) return err(400, '원본이 없는 지식입니다')
    list[i] = clone(o); setKms(list); return ok(list[i])
  }
  if ((p === '/consult-types' && method === 'POST') || ((m = p.match(/^\/consult-types\/([^/]+)$/)) && (method === 'PUT' || method === 'DELETE'))) {
    if (!canKm()) return err(403, '상담유형 관리 권한이 없습니다')
    const list: any[] = get('/consult-types')?.[1] || [], code = m ? decodeURIComponent(m[1]) : String(body?.code || ''), i = list.findIndex((x) => x.code === code)
    if (method === 'DELETE') { if (i < 0) return err(404, '유형 ' + code + ' 이 없습니다'); list.splice(i, 1); setTypes(list); return ok({ ok: true }) }
    if (!/^[A-Za-z0-9]{4,20}$/.test(code)) return err(400, '소분류 코드를 확인하세요')
    const old = i >= 0 ? list[i] : null
    const t = { ...(old || { kmsCount: 0 }), code, large: String(body?.large ?? ''), middle: String(body?.middle ?? ''), small: String(body?.small ?? ''), source: !old ? '신규' : old.source === '원본' ? '수정' : old.source }
    if (old) list[i] = t; else list.push(t)
    setTypes(list); return ok({ c: t.code, l: t.large, m: t.middle, s: t.small })
  }
  if (method === 'GET') {
    if ((m = p.match(/^\/kms\/(\d+)$/))) { const d = (get('/kms')?.[1] || []).find((x: any) => String(x.n) === m![1]); return d ? ok(d) : err(404, 'KMS 문서가 없습니다') }
    if (p === '/kms' && q.get('kind') && !q.get('code') && !q.get('q')) return ok((get('/kms')?.[1] || []).filter((x: any) => (x.kind || 'doc') === q.get('kind')))
    if (p === '/kms' && q.get('code')) return ok((get('/kms')?.[1] || []).filter((x: any) => x.code === q.get('code')))
    if (p === '/kms' && q.get('q')) { const t = q.get('q')!.toLowerCase(); return ok((get('/kms')?.[1] || []).filter((x: any) => (x.title + x.answer).toLowerCase().includes(t))) }
    if (p === '/kms/search') return ok(kmsSearch(q.get('q') || '', Number(q.get('topK') || 5)))
    if (p === '/coachings' && url.search) {
      const st = q.get('status') || '', ag = q.get('agentId') || ''
      return ok((get('/coachings')?.[1] || []).filter((x: any) => (!st || x.status === st) && (!ag || x.agentId === ag)))
    }
    if (p === '/audit-logs' && q.get('target')) { const r = get(full); if (r) return ok(r[1], r[0]); const t = q.get('target'); return ok((get('/audit-logs')?.[1] || []).filter((x: any) => x.target === t)) }
    const r = get(full) || get(p)
    if (r) return ok(r[1], r[0])
    return ok([])
  }
  // 그 밖의 변경: 이 브라우저에서만 반영
  if (p === '/coachings/acks' && method === 'POST') {
    const cur = get('/coachings/acks')?.[1] || {}; cur[user() + '_' + body?.day] = new Date().toISOString().slice(0, 16).replace('T', ' ')
    local.set('* /coachings/acks', cur); return ok(cur)
  }
  if (p === '/search/settings' && method === 'PUT') { termCache = null; const cur = { ...(get('/search/settings')?.[1] || {}), ...body }; local.set('* /search/settings', cur); return ok(cur) }
  if ((m = p.match(/^\/qa\/results\/([^/]+)\/(review|appeal|review:undo)$/))) {
    const r = get('/qa/results/' + m[1])?.[1]; if (!r) return err(404, '결과가 없습니다')
    if (m[2] === 'review') { r.status = 'confirmed'; r.rv = { ...(r.rv || {}), adj: body?.adjust || {}, cm: body?.memo || '', ok: { at: new Date().toISOString().slice(0, 16).replace('T', ' '), by: user(), byName: '' } } }
    if (m[2] === 'appeal') { r.status = 'appeal'; r.rv = { ...(r.rv || {}), ap: { msg: body?.reason || '', by: user(), at: new Date().toISOString().slice(0, 16).replace('T', ' ') } } }
    if (m[2] === 'review:undo') { r.status = r.aiStatus || 'review'; r.rv = {} }
    local.set('* /qa/results/' + m[1], r); return ok(r)
  }
  if (p.startsWith('/qa/results/') && p.endsWith('/llm')) return err(400, '단독 HTML 데모에는 AI 채점 엔진이 없어 규칙 채점 결과를 유지합니다')
  if (p.startsWith('/qa/results/') && p.endsWith('/alt-score')) { const r = get('/qa/results/' + p.split('/')[3])?.[1]; return ok({ result: r?.qa || r, version: 1, name: '현재 평가기준' }) }
  if (p.startsWith('/rubrics')) { const r = get('/rubrics'); return ok(r ? r[1] : { ok: true }) }
  return ok({ ok: true, offline: true, message: '단독 HTML 데모: 이 브라우저에서만 반영됩니다' })
}

/** 녹화 데이터를 풀고 fetch 를 가로챈다. */
export async function bootOffline() {
  const el = document.getElementById('wisen-data')
  const b64 = el?.textContent?.trim() || ''
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const txt = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
  D = JSON.parse(txt)
  DICT.setMaskRules(maskList().length ? maskList() : null) // 녹화한 서버 마스킹 규칙으로 시작
  // 통합웹(연 창) 쪽: AI Assist 새 창이 보낸 통화 요청을 대신 처리하고, 이후 통화 이벤트를 그 창에도 보낸다
  window.addEventListener('message', async (e) => {
    const d = e.data || {}
    if (d.type !== 'wisen:rpc' || !e.source) return
    const src = e.source as Window; mirrors.add(src)
    const r = await handle(d.method, new URL(d.url, 'http://offline.local'), d.body)
    src.postMessage({ type: 'wisen:rpc:res', id: d.id, status: r.status, ct: r.headers.get('content-type'), body: await r.text() }, '*')
  })
  // AI Assist 새 창 쪽(?mirror=1): 통화는 연 화면의 것을 따라간다 (파일로 열면 창끼리 저장소를 나눌 수 없어 메시지로 잇는다)
  const host: Window | null = window.parent !== window ? window.parent : window.opener // 새 창(자석)이면 연 창
  const mirror = !!host && new URLSearchParams(location.search).get('mirror') === '1'
  const pending = new Map<number, (r: Response) => void>(); let rid = 0
  if (mirror) window.addEventListener('message', (e) => {
    const d = e.data || {}
    if (d.type === 'wisen:bus' && d.ev) listeners.get(d.ev.callId)?.forEach((f) => f(d.ev))
    if (d.type === 'wisen:rpc:res' && pending.has(d.id)) { pending.get(d.id)!(new Response(d.body, { status: d.status, headers: { 'content-type': d.ct || 'application/json' } })); pending.delete(d.id) }
  })
  const real = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!u.includes('/api/v1')) return real(input as any, init)
    const url = new URL(u, 'http://offline.local')
    const method = (init?.method || 'GET').toUpperCase()
    let body: any = null
    if (typeof init?.body === 'string') { try { body = JSON.parse(init.body) } catch { body = init.body } }
    else if (init?.body instanceof FormData) body = init.body
    if (mirror && /\/api\/v1\/calls\/[^/]/.test(url.pathname)) {
      const id = ++rid
      return new Promise<Response>((ok) => { pending.set(id, ok); host!.postMessage({ type: 'wisen:rpc', id, method, url: url.pathname + url.search, body }, '*') })
    }
    await new Promise((r) => setTimeout(r, 20))
    return handle(method, url, body)
  }
}

/** BMT 화자별 녹취(tx=상담사, rx=고객, raw s16le 8kHz 또는 WAV) 두 개를 고객 채널에 맞춘 스테레오 WAV 로 합친다 (서버 WavAudio.pair 와 같은 규칙). */
async function pairWav(tx: Blob, rx: Blob, custLeft: boolean): Promise<Blob> {
  const RATE = 8000
  const mono = async (b: Blob): Promise<Float32Array> => {
    const buf = await b.arrayBuffer(), h = new Uint8Array(buf, 0, Math.min(4, buf.byteLength))
    if (String.fromCharCode(...h) === 'RIFF') { const a = await new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: RATE }).decodeAudioData(buf); return a.getChannelData(0) }
    const v = new Int16Array(buf, 0, buf.byteLength >> 1), o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) o[i] = v[i] / 32768; return o
  }
  const [a, c] = await Promise.all([mono(tx), mono(rx)]), n = Math.max(a.length, c.length)
  if (!n) throw new Error('빈 파일')
  const L = custLeft ? c : a, R = custLeft ? a : c, out = new DataView(new ArrayBuffer(44 + n * 4))
  const w = (o: number, t: string) => { for (let i = 0; i < 4; i++) out.setUint8(o + i, t.charCodeAt(i)) }
  w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true)
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true)
  const q = (x: number | undefined) => Math.max(-32768, Math.min(32767, Math.round((x || 0) * 32767)))
  for (let i = 0; i < n; i++) { out.setInt16(44 + i * 4, q(L[i]), true); out.setInt16(46 + i * 4, q(R[i]), true) }
  return new Blob([out.buffer], { type: 'audio/wav' })
}
