// 단독 HTML: 공지·위험 알림·팀장 채팅을 이 브라우저(localStorage)에 둔다. 한 브라우저 안에서 계정을 바꿔 가며 시연한다.
import CUST from './custHistory.json'
import { sentOf } from './live'
type Me = { id: string; name: string; team: string; role: string; features?: string[] }
const K = 'wisen-off-ops2'
type Store = { seq: number; notices: any[] }
const SEED: any[] = [
  { id: 1, title: '(예시) 연말 복지포인트 소멸 문의 증가', body: '12/31 복지포인트 소멸 안내 문의가 늘고 있습니다. 소멸 예정 포인트는 고객이 이용하는 복지몰의 포인트 메뉴에서 확인하도록 안내하고, 고객사별 정책은 추천 지식에서 확인해 주세요.', urgent: false, team: null, startsAt: '2026-12-01T00:00:00+09:00', endsAt: '2027-01-31T23:59:00+09:00', authorName: '박정우', createdAt: '2026-12-24T09:00:00+09:00' },
  { id: 2, title: '(예시) 택배사 배송 지연 (일부 지역)', body: '폭설로 강원·충북 일부 지역 배송이 1~2일 늦어지고 있습니다. 출고지연 보상과 다르니, 이미 출고된 주문은 택배사 지연으로 안내해 주세요.', urgent: true, team: null, startsAt: '2026-12-20T00:00:00+09:00', endsAt: '2027-01-10T23:59:00+09:00', authorName: '박정우', createdAt: '2026-12-25T08:30:00+09:00' },
  { id: 3, title: '(예시) 복지몰 1팀 오후 교육 안내', body: '평일 16:00~16:30 신규 FAQ 교육이 있습니다. 교육 시간에는 팀장이 콜을 대신 받습니다.', urgent: false, team: '복지몰 1팀', startsAt: '2026-12-01T00:00:00+09:00', endsAt: '2027-01-31T23:59:00+09:00', authorName: '김도윤', createdAt: '2026-12-25T09:10:00+09:00' },
]
export function load(): Store { try { const s = JSON.parse(localStorage.getItem(K) || 'null'); if (s && Array.isArray(s.notices)) return s } catch { /* 처음 */ } return { seq: 10, notices: structuredClone(SEED) } }
export function save(s: Store) { try { localStorage.setItem(K, JSON.stringify(s)) } catch { /* 무시 */ } }
const sortN = (a: any[]) => [...a].sort((x, y) => Number(y.urgent) - Number(x.urgent) || String(y.createdAt).localeCompare(String(x.createdAt)) || y.id - x.id)
const lead = (me: Me) => me.role === 'lead'
const coach = (me: Me) => (me.features || []).includes('coach')

/** 처리하면 [status, body], 아니면 null */
export function handle(method: string, p: string, body: any, me: Me): [number, any] | null {
  if (p === '/notices' && method === 'GET') {
    const now = Date.now()
    return [200, sortN(load().notices).filter((n) => (!n.team || n.team === me.team) && (!n.startsAt || Date.parse(n.startsAt) <= now) && (!n.endsAt || Date.parse(n.endsAt) > now))]
  }
  if (p === '/admin/notices' || p.startsWith('/admin/notices/')) {
    if (!coach(me)) return [403, { code: 'forbidden', message: '권한이 없습니다 (coach)' }]
    const s = load(), id = Number(p.split('/')[3] || 0), ed = (t: any) => !lead(me) || t === me.team
    if (method === 'GET') return [200, sortN(s.notices).filter((n) => !lead(me) || !n.team || n.team === me.team).map((n) => ({ ...n, editable: ed(n.team) }))]
    const cur = s.notices.find((n) => n.id === id)
    if (method === 'DELETE') { if (!cur) return [404, { message: '공지 없음' }]; if (!ed(cur.team)) return [400, { message: '다른 팀이나 전체 공지는 지울 수 없습니다' }]; s.notices = s.notices.filter((n) => n.id !== id); save(s); return [200, { ok: true }] }
    if (!body?.title?.trim()) return [400, { message: '제목을 입력하세요' }]
    const v = { title: String(body.title).trim().slice(0, 120), body: String(body.body || '').slice(0, 4000), urgent: !!body.urgent, team: lead(me) ? me.team : body.team || null, startsAt: body.startsAt || null, endsAt: body.endsAt || null }
    if (method === 'POST') { s.notices.push({ id: ++s.seq, ...v, authorName: me.name, createdAt: new Date().toISOString() }); save(s); return [200, { ok: true }] }
    if (method === 'PUT') { if (!cur) return [404, { message: '공지 없음' }]; if (!ed(cur.team)) return [400, { message: '다른 팀이나 전체 공지는 고칠 수 없습니다' }]; Object.assign(cur, v, { updatedAt: new Date().toISOString() }); save(s); return [200, { ok: true }] }
  }
  return null
}

// ---------- 위험 상담 알림 (서버 RiskService 와 같은 규칙) ----------
const KR = 'wisen-off-risk4'
const RULES0 = [
  ['폭언', '씨발|시발|씨8|개새끼|병신|미친놈|미친년|꺼져|닥쳐|죽을래|또라이|지랄', '시발점|시발역'],
  ['성희롱', '목소리 섹시|목소리가 섹시|애인 있어요|남자친구 있어요|여자친구 있어요|저랑 만나|나랑 만나|따로 만나|데이트 하자|데이트 할래|사귀자|사귈래', '업데이트'],
  ['협박', '죽여버|죽여 버|찾아가서 가만|가만 안 둬|가만두지 않|두고 보자|불 질러|불 지를|칼 들고', ''],
  ['민원·소송', '소송 걸|소송할|고소할|고소하겠|변호사 선임|소비자원에|소비자보호원|금감원에|금융감독원에|공정위에|공정거래위원회에|언론에 제보|기사 내겠|기사 낼 거|민원 넣|민원 제기|국민신문고', '고소한|분실 신고'],
  ['책임자 요구', '책임자 바꿔|책임자 좀|책임자랑|책임자와|책임자 연결|책임자 나오|책임자 불러|윗사람 바꿔|윗사람 좀|윗사람 나오|상급자 연결|상급자 바꿔|상급자랑|팀장 바꿔|팀장 좀 바꿔|팀장님 바꿔|팀장 연결|팀장님 연결|팀장 나오|팀장님 나오|담당자 바꿔', ''],
].map(([name, keywords, excludes], i) => ({ id: i + 1, name, keywords, excludes, active: true, sort_no: i + 1, weight: [40, 50, 60, 35, 20][i] }))
const SET0 = { negPoint: 8, negCap: 30, streakN: 3, streakPoint: 15, repeatPoint: 10, warnAt: 30, highAt: 60, alertLevel: 'high' }
/** 서버 RiskService.hit 과 같게: 제외 표현을 지운 뒤 띄어쓰기 무시하고 맞춘다 */
function hit(text: string, keywords: string, excludes: string) {
  let t = String(text || ''); for (const e of String(excludes || '').split('|').map((x) => x.trim()).filter(Boolean)) t = t.split(e).join(' ')
  const flat = t.replace(/\s+/g, '')
  return String(keywords).split('|').map((x) => x.trim()).find((w) => w && (t.includes(w) || flat.includes(w.replace(/\s+/g, '')))) || null
}
/** 민원 위험도 점수 (서버 RiskScore.compute 와 같은 규칙). u = 고객 발화 {idx, t, sent, lv} */
function score(u: any[], rules: any[], st: typeof SET0) {
  const out: any[] = []
  for (const r of rules) {
    if (!r.active) continue
    const hs = u.map((x) => [hit(x.t, r.keywords, r.excludes), x.idx]).filter((x) => x[0]), w = Number(r.weight ?? 30)
    if (hs.length && w > 0) out.push({ name: r.name, points: w + Math.min(3, hs.length - 1) * st.repeatPoint, detail: `'${hs[0][0]}'` + (hs.length > 1 ? ` 외 ${hs.length - 1}회 더` : ''), segIdx: hs[0][1] })
  }
  let neg = 0, n = 0, run = 0, mx = 0, at = null
  for (const x of u) { if (!x.sent) continue; if (x.sent !== 'neg') { run = 0; continue } n++; mx = Math.max(mx, ++run); at = x.idx; neg += st.negPoint * (x.lv >= 1 ? Math.min(3, x.lv) : 2) / 2 }
  const np = Math.min(st.negCap, Math.round(neg))
  if (np > 0) out.push({ name: '부정 감정', points: np, detail: `고객 발화 ${n}회`, segIdx: at })
  if (mx >= st.streakN && st.streakPoint > 0) out.push({ name: '심한 불만', points: st.streakPoint, detail: `부정 감정 ${mx}회 연속`, segIdx: at })
  out.sort((a, b) => b.points - a.points)
  const sc = Math.min(100, out.reduce((t, x) => t + x.points, 0))
  return { score: sc, level: sc >= st.highAt ? 'high' : sc >= st.warnAt ? 'warn' : 'ok', reasons: out, warnAt: st.warnAt, highAt: st.highAt }
}
const RANK: Record<string, number> = { ok: 0, warn: 1, high: 2 }
const utts = (seg: any[]) => seg.filter((g) => g.r === 'c' && !g.suspect).map((g) => ({ idx: g.idx, t: g.t, sent: g.sent, lv: g.emoLv }))
/** 통화 화면의 analysis.ta.risk */
export function riskOf(seg: any[]) { const s = rload(); return score(utts(seg || []), s.rules, s.set) }
type RStore = { seq: number; alerts: any[]; rules: any[]; scan: Record<string, number>; set: typeof SET0; lvl: Record<string, number> }
function rload(): RStore { try { const s = JSON.parse(localStorage.getItem(KR) || 'null'); if (s && Array.isArray(s.alerts)) return s } catch { /* 처음 */ } return { seq: 0, alerts: [], rules: structuredClone(RULES0), scan: {}, set: { ...SET0 }, lvl: {} } }
function rsave(s: RStore) { try { localStorage.setItem(KR, JSON.stringify(s)) } catch { /* 무시 */ } }
type SimLike = { id: string; snap: any }
function raise(s: RStore, sim: SimLike, team: string, kind: string, reason: string, key: string, text: string | null, idx: number | null) {
  const now = Date.now()
  if (kind === 'auto') {
    const old = [...s.alerts].reverse().find((a) => a.callId === sim.id && a.kind === 'auto' && !a.ackAt && String(a.reason).startsWith(key))
    if (old && now - Date.parse(old.lastAt) < 120_000) { old.hits++; old.lastAt = new Date(now).toISOString(); old.text = text; old.segIdx = idx; old.reason = reason; return }
  }
  const t = new Date(now).toISOString()
  s.alerts.push({ id: ++s.seq, callId: sim.id, agentId: sim.snap.agentId, agentName: sim.snap.agentName, team, kind, reason, text, segIdx: idx, hits: 1, createdAt: t, lastAt: t, ackBy: null, ackAt: null })
}
/** 재생된 고객 발화를 새로 들어온 것만 훑는다 (확정·마스킹 뒤, 인식 의심 제외) */
function scan(s: RStore, sims: SimLike[], teamOf: (id: string) => string) {
  for (const sim of sims) {
    const seg = sim.snap.segments || []
    if (seg.length < (s.scan[sim.id] || 0)) { s.scan[sim.id] = 0; s.lvl[sim.id] = 0 } // 같은 통화를 처음부터 다시 재생
    const from = s.scan[sim.id] || 0
    for (let i = from; i < seg.length; i++) {
      const g = seg[i]; if (g.r !== 'c' || g.suspect) continue
      for (const r of s.rules) { if (!r.active) continue; const w = hit(g.t, r.keywords, r.excludes); if (w) raise(s, sim, teamOf(sim.snap.agentId), 'auto', `${r.name} 감지 · '${w}'`, r.name, g.t, g.idx) }
      const sents = seg.slice(0, i + 1).filter((x: any) => x.r === 'c' && !x.suspect && x.sent).map((x: any) => x.sent)
      const k = s.set.streakN
      if (sents.length >= k && sents.slice(-k).every((x: string) => x === 'neg') && g.sent === 'neg') raise(s, sim, teamOf(sim.snap.agentId), 'auto', `심한 불만 · 부정 감정 ${k}회 연속`, '심한 불만', g.t, g.idx)
      const rk = score(utts(seg.slice(0, i + 1)), s.rules, s.set), lv = RANK[rk.level]
      if (lv > (s.lvl[sim.id] || 0)) { s.lvl[sim.id] = lv; if (s.set.alertLevel !== 'off' && lv >= RANK[s.set.alertLevel]) raise(s, sim, teamOf(sim.snap.agentId), 'auto', `민원 위험도 ${lv === 2 ? '위험' : '주의'} · ${rk.score}점`, '민원 위험도', g.t, rk.reasons[0]?.segIdx ?? null) }
    }
    s.scan[sim.id] = seg.length
  }
}
const mask = (t: string) => t.replace(/\d{2,3}-?\d{3,4}-?\d{4}/g, (m) => m.slice(0, 3) + '-****-' + m.slice(-4)).replace(/\d{6}-?\d{7}/g, '******-*******')
export function handleRisk(method: string, p: string, body: any, me: Me, sims: SimLike[], teamOf: (id: string) => string): [number, any] | null {
  const isR = p.startsWith('/risk-alerts') || p.startsWith('/monitor/') || p.startsWith('/admin/risk-rules') || p.startsWith('/admin/risk-setting') || /^\/calls\/[^/]+\/risk$/.test(p)
  if (!isR) return null
  const s = rload(); scan(s, sims, teamOf)
  const out = (v: [number, any]) => { rsave(s); return v }
  const no: [number, any] = [403, { message: '권한이 없습니다 (coach)' }]
  const scoped = () => [...s.alerts].reverse().filter((a) => !lead(me) || a.team === me.team)
  let m: RegExpMatchArray | null
  if ((m = p.match(/^\/calls\/([^/]+)\/risk$/))) {
    const sim = sims.find((x) => x.id === m![1]); if (!sim) return out([404, { message: '통화가 없습니다' }])
    if (method === 'POST') { const why = String(body?.reason || '').trim(); raise(s, sim, teamOf(sim.snap.agentId), 'call', '상담사 호출' + (why ? ' · ' + why : ''), '상담사 호출', body?.note ? mask(String(body.note)) : null, null); return out([200, { ok: true }]) }
    return out([200, [...s.alerts].reverse().filter((a) => a.callId === sim.id)])
  }
  if (!coach(me)) return out(no)
  if (p === '/risk-alerts') return out([200, scoped().filter((a) => !/open=true/.test(String(body?.__q || '')) || !a.ackAt)])
  if ((m = p.match(/^\/risk-alerts\/(\d+)\/ack$/))) { const a = s.alerts.find((x) => x.id === Number(m![1])); if (!a) return out([404, { message: '알림 없음' }]); if (lead(me) && a.team !== me.team) return out([400, { message: '다른 팀 알림입니다' }]); if (!a.ackAt) { a.ackAt = new Date().toISOString(); a.ackBy = me.name } return out([200, { ok: true }]) }
  if (p === '/monitor/calls') {
    const open: Record<string, number> = {}; scoped().filter((a) => !a.ackAt).forEach((a) => { open[a.callId] = (open[a.callId] || 0) + 1 })
    const asks: Record<string, number> = {}; for (const x of cload().msgs) if (x.side === 'agent' && !x.readAt) asks[x.callId] = (asks[x.callId] || 0) + 1
    return out([200, sims.filter((x) => (x.snap.startedAt || asks[x.id]) && (!lead(me) || teamOf(x.snap.agentId) === me.team)).map((x) => ({ callId: x.id, agentId: x.snap.agentId, agentName: x.snap.agentName, team: teamOf(x.snap.agentId), status: x.snap.status, ended: x.snap.ended, startedAt: x.snap.startedAt, customer: x.snap.customer, title: x.snap.title, lines: (x.snap.segments || []).length, type: x.snap.analysis?.classification?.small || null, emotion: x.snap.analysis?.ta?.emotion || null, risk: x.snap.startedAt ? riskOf(x.snap.segments) : null, openAlerts: open[x.id] || 0, asks: asks[x.id] || 0 })).sort((a, b) => Number(!b.asks) - Number(!a.asks) || Number(!!a.ended) - Number(!!b.ended) || b.openAlerts - a.openAlerts || b.startedAt - a.startedAt)])
  }
  if ((m = p.match(/^\/monitor\/calls\/([^/]+)(\/view)?$/))) { const sim = sims.find((x) => x.id === m![1]); if (!sim) return out([404, { message: '통화가 없습니다' }]); if (lead(me) && teamOf(sim.snap.agentId) !== me.team) return out([400, { message: '다른 팀 통화는 볼 수 없습니다' }]); return out([200, structuredClone(sim.snap)]) }
  if (p === '/admin/risk-setting' && method === 'GET') return out([200, s.set])
  if (p === '/admin/risk-setting' && method === 'PUT') {
    if (lead(me)) return out([400, { message: '감지 단어는 모든 팀에 적용되어 QA 담당·관리자만 고칠 수 있습니다' }])
    const b: any = {}; for (const k of ['negPoint', 'negCap', 'streakN', 'streakPoint', 'repeatPoint', 'warnAt', 'highAt']) { b[k] = Number(body?.[k]); if (!Number.isInteger(b[k]) || b[k] < 0 || b[k] > 100) return out([400, { message: '점수는 0~100 사이로 입력하세요' }]) }
    if (b.streakN < 2 || b.streakN > 10) return out([400, { message: '연속 횟수은(는) 2~10 사이로 입력하세요' }])
    if (b.warnAt < 1 || b.warnAt >= b.highAt) return out([400, { message: '주의 기준은 위험 기준보다 낮아야 합니다' }])
    s.set = { ...b, alertLevel: ['warn', 'high', 'off'].includes(body?.alertLevel) ? body.alertLevel : 'high' }; return out([200, s.set])
  }
  if (p === '/admin/risk-setting/test') {
    const ts: string[] = (body?.texts || []).filter((x: string) => x?.trim()); if (!ts.length) return out([400, { message: '고객 발화를 입력하세요' }])
    return out([200, score(ts.map((t, idx) => ({ idx, t, sent: sentOf(t) })), s.rules, s.set)])
  }
  if (p === '/admin/risk-rules' && method === 'GET') return out([200, [...s.rules].sort((a, b) => a.sort_no - b.sort_no || a.id - b.id)])
  if ((m = p.match(/^\/admin\/risk-rules\/(\d+)$/))) {
    const id = Number(m[1])
    if (lead(me)) return out([400, { message: '감지 단어는 모든 팀에 적용되어 QA 담당·관리자만 고칠 수 있습니다' }])
    if (method === 'DELETE') { s.rules = s.rules.filter((r) => r.id !== id); return out([200, { ok: true }]) }
    if (!String(body?.name || '').trim() || !String(body?.keywords || '').trim()) return out([400, { message: '이유와 단어를 입력하세요' }])
    const kw = [...new Set(String(body.keywords).split(/[|\n,]/).map((x) => x.trim()).filter(Boolean))].join('|')
    const ex = [...new Set(String(body.excludes || '').split(/[|\n,]/).map((x) => x.trim()).filter(Boolean))].join('|')
    const v = { name: String(body.name).trim(), keywords: kw, excludes: ex, active: body.active !== false, sort_no: Number(body.sortNo) || 0, weight: Math.min(100, Math.max(0, Number(body.weight ?? 30))) }
    const cur = s.rules.find((r) => r.id === id)
    if (cur) Object.assign(cur, v); else s.rules.push({ id: Math.max(0, ...s.rules.map((r) => r.id)) + 1, ...v })
    return out([200, { ok: true }])
  }
  return out([404, { message: '없는 주소' }])
}

// ---------- 팀장 문의 채팅 (서버 ChatController 와 같은 규칙) ----------
const KC = 'wisen-off-chat'
type CStore = { seq: number; msgs: any[] }
function cload(): CStore { try { const s = JSON.parse(localStorage.getItem(KC) || 'null'); if (s && Array.isArray(s.msgs)) return s } catch { /* 처음 */ } return { seq: 0, msgs: [] } }
export function handleChat(method: string, p: string, body: any, me: Me, sims: SimLike[], teamOf: (id: string) => string): [number, any] | null {
  let m: RegExpMatchArray | null
  const s = cload(), sv = (v: [number, any]) => { try { localStorage.setItem(KC, JSON.stringify(s)) } catch { /* 무시 */ } return v }
  if (p === '/chat/inbox') {
    if (!coach(me)) return [403, { message: '권한이 없습니다 (coach)' }]
    const by = new Map<string, any>()
    for (const x of [...s.msgs].reverse()) { if (x.side !== 'agent' || x.readAt || (lead(me) && x.team !== me.team)) continue; const g = by.get(x.callId); if (g) g.unread++; else by.set(x.callId, { ...x, agentName: x.fromName, unread: 1 }) }
    return [200, [...by.values()]]
  }
  if (!(m = p.match(/^\/calls\/([^/]+)\/chat(:read|\/unread)?$/))) return null
  const sim = sims.find((x) => x.id === m![1]); if (!sim) return [404, { message: '통화가 없습니다' }]
  const team = teamOf(sim.snap.agentId)
  const side = me.id === sim.snap.agentId ? 'agent' : coach(me) && (!lead(me) || team === me.team) ? 'coach' : ''
  if (!side) return [403, { message: '권한이 없습니다' }]
  const mine = s.msgs.filter((x) => x.callId === sim.id), now = new Date().toISOString()
  if (m[2] === ':read') { let n = 0; mine.forEach((x) => { if (x.side !== side && !x.readAt) { x.readAt = now; n++ } }); return sv([200, { read: n }]) }
  if (m[2] === '/unread') return [200, { unread: mine.filter((x) => x.side !== side && !x.readAt).length }]
  if (method === 'POST') {
    const t = mask(String(body?.text || '').trim()).slice(0, 1000); if (!t) return [400, { message: '내용을 입력하세요' }]
    mine.forEach((x) => { if (x.side !== side && !x.readAt) x.readAt = now })
    s.msgs.push({ id: ++s.seq, callId: sim.id, agentId: sim.snap.agentId, team, fromId: me.id, fromName: me.name, side, text: t, at: now, readAt: null })
    return sv([200, { ok: true }])
  }
  return [200, mine]
}

// ---------- 고객 이전 상담 (시연 예시 데이터, 서버 V15 와 같은 내용) ----------
export function handleHist(p: string, sims: SimLike[]): [number, any] | null {
  const m = p.match(/^\/calls\/([^/]+)\/history$/); if (!m) return null
  const sim = sims.find((x) => x.id === m[1]); if (!sim) return [404, { message: '통화가 없습니다' }]
  if (!String(sim.snap.customer || '').includes('본인확인')) return [200, { verified: false, items: [] }]
  const items = ((CUST as any)[sim.snap.scenarioId] || []).map((x: any, i: number) => ({ id: i + 1, ...x }))
  return [200, { verified: true, customer: sim.snap.customer, items, source: '단독 HTML 데모 (운영은 고객사 CRM 연동)' }]
}
