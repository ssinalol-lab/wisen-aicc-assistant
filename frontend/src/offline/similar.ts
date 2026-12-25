// 단독 HTML: 유사 상담 사례 (서버 SimilarCases 와 같은 방식을 녹화한 통화로 계산)
type Past = { key: string; callId: string; date: string; title: string; code: string; path: string; type: string; cust: string; inquiry: string; action: string; result: string }
const META = /무엇을 도와|성함|생년월일 말씀|좋은 하루|궁금하신 점|^네[.,!]?\s*$|^네 (알겠|감사)|감사합니다\.?$|^[가-힣]{2,3}(이고요|이요)?,?\s*\d{2}/
const grams = (t: string) => { const m = new Map<string, number>(); for (const w of t.toLowerCase().match(/[가-힣]+|[a-z0-9]+/g) || []) for (let i = 0; i < Math.max(1, w.length - 1); i++) { const g = w.slice(i, i + 2); if (g.length > 1) m.set(g, (m.get(g) || 0) + 1) } return m }
export const custText = (seg: any[]) => (seg || []).filter((g) => g.r === 'c' && !g.suspect && !META.test(g.t)).map((g) => g.t).join(' ')

/** 시나리오마다 녹화한 기본 응대 통화 한 건 = 지난 통화. rows = 녹화한 AI QA 목록 (통화일·Call ID) */
export function past(calls: any[], rows: any[]): Past[] {
  const out: Past[] = []
  for (const r of calls) {
    if (r.variant || !r.events?.length || out.some((x) => x.key === r.scenarioId)) continue
    const seg = r.events.filter((e: any) => e[1].type === 'segment').map((e: any) => e[1].data), sm = r.events.filter((e: any) => e[1].type === 'summary_draft').pop()?.[1].data
    const row = rows.filter((x) => x.scenarioId === r.scenarioId && x.total >= 80).sort((a, b) => b.total - a.total)[0]
    const cust = custText(seg); if (!sm || !row || !cust) continue
    const ct = sm.consultType || {}
    out.push({ key: r.scenarioId, callId: row.id, date: row.date, title: r.snap0.title, code: ct.code || '', path: (ct.large || '') + (ct.middle || ''), type: ct.small || '', cust, inquiry: sm.inquiry, action: sm.action, result: sm.result })
  }
  return out
}

export function find(seg: any[], cls: any, ps: Past[], terms: string[]) {
  const tx = custText(seg); if (!tx) return []
  const q = grams(tx), all = ps.map((p) => grams(p.cust)), idf = (g: string) => Math.log(1 + ps.length / (1 + all.filter((m) => m.has(g)).length))
  const w = (m: Map<string, number>) => { const o = new Map<string, number>(); let n = 0; m.forEach((v, k) => { const x = (1 + Math.log(v)) * idf(k); o.set(k, x); n += x * x }); return { o, n: Math.sqrt(n) || 1 } }
  const a = w(q), tl = tx.toLowerCase()
  return ps.map((p, i) => {
    const b = w(all[i]); let s = 0; a.o.forEach((v, k) => { s += v * (b.o.get(k) || 0) })
    const cos = s / (a.n * b.n), t = !cls?.code ? 0 : cls.code === p.code ? 1 : (cls.large || '') + (cls.middle || '') === p.path ? .5 : 0
    const sh = terms.filter((x) => tl.includes(x.toLowerCase()) && p.cust.toLowerCase().includes(x.toLowerCase())).slice(0, 3).join('·')
    const why = [...(t === 1 ? ['같은 상담유형'] : []), ...(sh ? ['같은 용어 ' + sh] : [])]
    return { cos, s: .75 * cos + .25 * t, callId: p.callId, date: p.date, title: p.title, type: p.type, why: why.length ? why : ['비슷한 표현'], inquiry: p.inquiry, action: p.action, result: p.result }
  }).filter((x) => x.cos > 0 && x.s >= .18).sort((x, y) => y.s - x.s).slice(0, 3).map(({ cos: _c, s, ...x }) => ({ ...x, similarity: Math.round(Math.min(1, s) * 100) }))
}
