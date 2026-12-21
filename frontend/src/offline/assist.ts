/**
 * 단독 HTML 데모용 스크립트·다음 할 일(NBA) 추천. 백엔드 AssistService 의 규칙을 그대로 옮겼다.
 * 등록 스크립트·룰은 녹화한 GET(/assist/scripts, /assist/nba-rules) 또는 이 브라우저에서 고친 목록을 쓴다.
 */
export type Line = { r: string; t: string }
export type Ctx = { scripts: any[]; rules: any[]; types: any[]; kms: (n: number) => any }

export const STAGES: Record<string, string> = { open: '첫인사', verify: '본인확인', empathy: '공감·사과', guide: '안내', hold: '대기', close: '마무리' }
const VERIFIED = /본인 ?확인|성함|생년월일|확인되었|확인됐/
const CLOSING = /감사합니다|고맙습니다|알겠습니다|그렇게 할게|됐어요|될 것 같|수고하세요/
const META = /무엇을 도와|성함|생년월일 말씀|좋은 하루|궁금하신 점|^네[.,!]?\s*$|^네 (알겠|감사)|감사합니다\.?$/
const META_ID = /^[가-힣]{2,3}(이고요|이요)?,?\s*\d{6}/
const isMeta = (t: string) => META.test(t) || META_ID.test(t)

/** 코드 접두어 목록과 상담유형 코드가 맞는 가장 긴 접두어 길이. 목록이 비면 0(모든 유형), 맞는 게 없으면 -1. */
export function spec(codes: string | null | undefined, code: string | null | undefined) {
  if (!codes || !codes.trim()) return 0
  if (!code) return -1
  let best = -1
  for (const p of codes.split(',')) { const x = p.trim(); if (x && code.startsWith(x)) best = Math.max(best, x.length) }
  return best
}
export function hit(keywords: string | null | undefined, text: string) {
  if (!keywords || !keywords.trim() || !text) return null
  for (const k of keywords.split('|')) { const x = k.trim(); if (x && text.includes(x)) return x }
  return null
}
const cust = (L: Line[]) => L.filter((l) => l.r === 'c' && !isMeta(l.t)).map((l) => l.t).join(' ')
const lastCust = (L: Line[]) => { for (let i = L.length - 1; i >= 0; i--) if (L[i].r === 'c' && !isMeta(L[i].t)) return L[i].t; return '' }
const tname = (c: Ctx, code: string | null) => (code && c.types.find((t) => t.code === code)?.small) || code || ''
function doc(m: any, c: Ctx, n?: number | null) { if (n == null) return; const d = c.kms(n); if (d) { m.kmsNo = d.n; m.kmsTitle = d.title } }

/** 스크립트 추천 (최대 3건) */
export function scripts(c: Ctx, code: string | null, L: Line[], agentName: string, neg: boolean) {
  const ct = cust(L), last = lastCust(L)
  const agentSpoke = L.some((l) => l.r === 'a'), verified = L.some((l) => l.r === 'a' && VERIFIED.test(l.t)), closing = CLOSING.test(last)
  const cs: { e: any; score: number; why: string }[] = []; let verifyPicked = false
  const list = [...c.scripts].sort((a, b) => (a.sortNo ?? 0) - (b.sortNo ?? 0) || a.id - b.id)
  for (const e of list) {
    if (!e.active) continue
    const sp = spec(e.codes, code); if (sp < 0) continue
    const kw = hit(e.keywords, e.stage === 'guide' ? ct : last)
    let score: number, why: string
    switch (e.stage) {
      case 'open': if (agentSpoke) continue; score = 100; why = '단계: 첫인사'; break
      case 'verify': if (verified || verifyPicked || L.length > 10 || !agentSpoke) continue; verifyPicked = true; score = 60; why = '단계: 본인확인 전'; break
      case 'empathy': if (!neg && !kw) continue; score = 75; why = neg ? '고객 불만 감지' : `키워드 '${kw}'`; break
      case 'hold': if (!kw) continue; score = 25; why = `키워드 '${kw}'`; break
      case 'close': if (!closing || L.length < 6) continue; score = 80; why = '단계: 마무리'; break
      default:
        if (sp <= 0 || (!kw && e.keywords && e.keywords.trim() && sp < 9)) continue
        score = 50 + sp * 2 + (kw ? 20 : 0); why = '유형 ' + tname(c, code) + (kw ? ` · '${kw}'` : '')
    }
    cs.push({ e, score, why })
  }
  cs.sort((a, b) => b.score - a.score || (a.e.sortNo ?? 0) - (b.e.sortNo ?? 0))
  return cs.slice(0, 3).map(({ e, why }) => {
    const m: any = { id: e.id, stage: e.stage, stageName: STAGES[e.stage] || e.stage, title: e.title, body: String(e.body || '').split('{상담사}').join(agentName || '상담사'), why }
    doc(m, c, e.kmsNo); return m
  })
}

/** 다음 할 일 (최대 4건): 유형이 맞는 룰과 키워드·부정 감정 룰을 우선순위대로 */
export function nba(c: Ctx, code: string | null, L: Line[], neg: boolean) {
  const ct = cust(L), out: any[] = []
  const list = [...c.rules].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0) || a.id - b.id)
  for (const r of list) {
    if (!r.active || out.length >= 4) continue
    const sp = spec(r.codes, code); if (sp < 0) continue
    let why: string
    if (r.cond === 'always') { if (sp <= 0) continue; why = '유형 ' + tname(c, code) }
    else if (r.cond === 'keyword') { const k = hit(r.keywords, ct); if (!k) continue; why = (sp > 0 ? '유형 ' + tname(c, code) + ' · ' : '') + `키워드 '${k}'` }
    else if (r.cond === 'neg') { if (!neg) continue; why = '고객 부정 감정' }
    else continue
    const m: any = { id: r.id, action: r.action, category: r.category, why }
    doc(m, c, r.kmsNo); out.push(m)
  }
  return out
}

export function preview(c: Ctx, code: string | null, text: string, neg: boolean) {
  const L: Line[] = [{ r: 'a', t: '감사합니다. 고객센터입니다.' }]; if (text?.trim()) L.push({ r: 'c', t: text })
  return { scripts: scripts(c, code, L, '김하늘', neg), nba: nba(c, code, L, neg) }
}
