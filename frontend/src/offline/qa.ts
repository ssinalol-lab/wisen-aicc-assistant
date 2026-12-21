/**
 * 단독 HTML 데모용 AI QA 규칙 채점. 백엔드 QaScorer(통화 종료 후 채점)를 옮겼다.
 * 녹취 STT·직접 입력 통화도 상담사 팀의 평가기준(루브릭)으로 바로 점수를 낸다.
 * KMS 일치(kms)는 서버의 벡터 유사도 대신 근거 문서 단어가 상담사 안내에 들어간 비율로 어림한다.
 */
type Line = { r: string; t: string }
type Item = { id: string; a: string; n: string; w: number; m: string; s: string; k: number; kw: string; tip: string; crit: boolean; on: boolean }
type Th = { pass: number; review: number; conf: number; S: number; A: number; B: number; C: number }
export type Rubric = { id: string; name: string; std: string; version: number; items: Item[]; th: Th }

const PII_RE = /01[016789]-?\d{3,4}-?\d{4}|(?<!\d)\d{6}(?!\d)|(?<![A-Za-z0-9_])[A-Z]\d{5}(?![A-Za-z0-9_])/
const COND_RE = /(\d+(?:\.\d+)?)\s*(영업일|개월|년|%|포인트|자리|원|회|시간|분|일)/g
const META = /무엇을 도와|성함|생년월일 말씀|좋은 하루|궁금하신 점|^네[.,!]?\s*$|^네 (알겠|감사)|감사합니다\.?$/
const META_ID = /^[가-힣]{2,3}(이고요|이요)?,?\s*\d{6}/
const isMeta = (t: string) => META.test(t) || META_ID.test(t)
const r5 = (x: number) => Math.round(x * 2) / 2
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const condToks = (t: string) => [...new Set([...String(t).matchAll(COND_RE)].map((m) => m[1] + m[2]))]
const words = (t: string) => new Set((t.match(/[가-힣A-Za-z0-9]{2,}/g) || []).filter((w) => !/^(그리고|고객님|있습니다|합니다|입니다|경우|해당|가능|부탁|드립니다)$/.test(w)))
/** 상담사 안내 단어 중 근거 지식에 있는 비율 (0~1): 지식대로 안내했는지 어림 */
function sim(agentText: string, doc: string) {
  const a = words(agentText), d = doc.replace(/\s/g, '')
  if (!a.size) return 0
  let hit = 0; a.forEach((w) => { if (d.includes(w) || (w.length > 2 && d.includes(w.slice(0, 2)))) hit++ })
  return hit / a.size
}
const fmt = (d: number) => (d === Math.floor(d) ? String(d) : String(d))

/** top: 추천 1순위 지식 {n, title, answer, evidence}, intentConf: 상담유형 신뢰도(0~100) */
export function score(lines: Line[], rub: Rubric, top: any | null, intentConf: number | null, cls: any | null) {
  const A = lines.map((l, i) => ({ t: l.t, i, r: l.r })).filter((l) => l.r === 'a')
  const items: any[] = []; let conf = 92; const notes: string[] = []
  for (const I of rub.items) {
    if (!I.on) continue
    const w = I.w; let sc = w, why = ''; const ev: number[] = []; let flag = false
    const k = I.k > 0 ? I.k : 1
    const pool = I.s === 'first' ? A.slice(0, k) : I.s === 'last' ? A.slice(Math.max(0, A.length - k)) : A
    const groups = String(I.kw || '').split('\n').map((x) => x.trim()).filter(Boolean)
    const gs = groups.map((g) => new RegExp(g.split('|').map((x) => x.trim()).filter(Boolean).map(esc).join('|')))
    switch (I.m) {
      case 'ipcc': why = 'IPCC 통계로 별도 산출'; break
      case 'kw_all': {
        if (!pool.length) { sc = 0; why = '상담사 발화 없음'; break }
        const miss: string[] = []; let m = 0
        gs.forEach((g, gi) => { const h = pool.find((l) => g.test(l.t)); if (h) { m++; ev.push(h.i) } else miss.push(groups[gi].split('|')[0]) })
        sc = gs.length ? r5((w * m) / gs.length) : w; why = miss.length ? '빠진 표현: ' + miss.join(', ') : '모두 이행'; break
      }
      case 'kw_any': { const h = pool.find((l) => gs.some((g) => g.test(l.t))); if (h) { ev.push(h.i); why = '이행' } else { sc = 0; why = '해당 표현 없음' } break }
      case 'kw_ban': {
        const h = pool.filter((l) => gs.some((g) => g.test(l.t)))
        if (h.length) { sc = 0; flag = true; h.forEach((x) => ev.push(x.i)); let hit = ''; for (const g of gs) { const mm = h[0].t.match(g); if (mm) { hit = mm[0]; break } } why = '“' + hit + '” 감지' } else why = '감지 없음'
        break
      }
      case 'order': {
        const kk = I.k > 0 ? I.k : 3, j = A.findIndex((l) => gs.some((g) => g.test(l.t)))
        if (j < 0) { sc = 0; why = '미이행' } else { ev.push(A[j].i); if (j < kk) why = j + 1 + '번째 상담사 발화에서 이행'; else { sc = r5(w / 2); why = '늦게 확인 (' + (j + 1) + '번째 발화)' } }
        break
      }
      case 'pii': { const h = A.filter((l) => PII_RE.test(l.t)); if (h.length) { sc = 0; flag = true; h.forEach((x) => ev.push(x.i)); why = '상담사가 개인정보 전체를 말함' } else why = '복창 없음'; break }
      case 'kms': {
        if (!top) { why = '추천 지식 없음 · 판단 보류'; conf -= 25; break }
        const at = A.filter((l) => !isMeta(l.t) && !l.t.includes('본인 확인') && !l.t.includes('성함')).map((l) => l.t).join(' ')
        const lo = 0.2, hi = 0.5, sm = sim(at, top.title + ' ' + (top.answer || ''))
        const x = Math.max(0, Math.min(1, (sm - lo) / (hi - lo))), s2 = sm.toFixed(2)
        sc = r5(w * x); why = x >= 1 ? `KMS #${top.n} 내용대로 안내함 (일치도 ${s2})` : x <= 0 ? `상담사 안내에 KMS #${top.n} 핵심 내용이 없음 (일치도 ${s2})` : `KMS #${top.n} 내용 중 일부만 안내함 (일치도 ${s2})`
        if (sm > lo && sm < lo + (hi - lo) * 0.55) { conf -= 30; notes.push('KMS 일치 판단 근거가 약함') }
        A.filter((l) => !isMeta(l.t) && l.t.length > 25).slice(0, 2).forEach((l) => ev.push(l.i))
        break
      }
      case 'cond': {
        if (!top) { why = '추천 지식 없음'; break }
        const req = condToks(top.evidence || top.lead || '').slice(0, 6), atx = A.map((l) => l.t).join(' ')
        const at = atx.replace(/\s/g, ''), said = condToks(atx), all = condToks(top.answer || '').map((x) => x.replace(/\s/g, ''))
        if (!req.length) why = '근거 문단에 숫자 조건 없음 · 해당 없음'
        else {
          const hit = req.filter((x) => at.includes(x)), need = Math.min(I.k > 0 ? I.k : 2, req.length)
          sc = r5(w * Math.min(1, hit.length / need))
          why = hit.length ? '안내함: ' + hit.join(', ') + (hit.length < need ? ' · 빠짐: ' + req.filter((x) => !hit.includes(x)).slice(0, 2).join(', ') : '') : '빠진 조건: ' + req.slice(0, 3).join(', ')
          A.filter((l) => condToks(l.t).length).forEach((l) => ev.push(l.i))
        }
        const odd = said.filter((x) => !all.includes(x)); if (odd.length && req.length) { notes.push('지식에 없는 조건 언급: ' + odd.join(', ')); conf -= 20 }
        break
      }
      default: why = '알 수 없는 평가 방식'
    }
    items.push({ id: I.id, n: I.n, a: I.a, w, sc, why, ev, flag, crit: I.crit, pend: false })
  }
  const tw = Math.max(1, items.reduce((s, x) => s + x.w, 0))
  const total = Math.round((10 * items.reduce((s, x) => s + (x.sc ?? 0), 0) * 100) / tw) / 10
  if (intentConf != null && intentConf < 45) { conf -= 15; notes.push('상담유형 판단 확신도 낮음') }
  const th = rub.th, reasons: string[] = []
  if (total < th.review) reasons.push(`총점 ${fmt(total)}점 < 검수 기준 ${fmt(th.review)}점`)
  for (const x of items) if (x.crit && (x.sc ?? 0) < x.w) reasons.push('중대 항목 감점: ' + x.n)
  conf = Math.max(5, Math.min(99, conf))
  if (conf < th.conf) reasons.push(`AI 판단 신뢰도 ${conf}% < ${th.conf}%`)
  const grade = total >= th.S ? 'S' : total >= th.A ? 'A' : total >= th.B ? 'B' : total >= th.C ? 'C' : 'D'
  const ru: any = { id: rub.id, name: rub.name, version: rub.version, std: rub.std, th: { pass: th.pass, review: th.review, conf: th.conf }, items: Object.fromEntries(rub.items.map((it) => [it.id, { m: it.m, tip: it.tip, kw: it.kw }])) }
  return {
    items, total, conf, notes, reasons, status: reasons.length ? 'review' : 'auto',
    doc: top ? top.n : null, docTitle: top ? top.title : '', code: cls?.code || '', type: cls?.small || '', path: cls ? `${cls.large} › ${cls.middle} › ${cls.small}` : '',
    grade, pass: total >= th.pass, engine: 'rule', rubric: ru, llm: false,
  }
}
