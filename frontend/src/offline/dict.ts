// 단독 HTML: 키워드 사전·개인정보 마스킹 규칙 (백엔드 dict 패키지·Text.mask 와 같은 규칙)
// 마스킹 규칙은 서버 DB(mask_rule)를 녹화한 값으로 시작하고, 이 브라우저에서 고치면 바로 바뀐다.

export type MaskRule = { id: number; name: string; pattern: string; replacement: string; sample?: string; sortNo: number; qaPii: boolean; active: boolean; memo?: string }
type Compiled = { id: number; name: string; re: RegExp; tpl: string; qaPii: boolean }

/** 녹화가 없을 때의 기본값 (V6 이전 규칙: 휴대폰 · 생년월일 6자리 · 사번) */
const BUILTIN: Compiled[] = [
  { id: 5, name: '휴대폰 번호', re: /(01[016789])[- ]?(\d{3,4})[- ]?(\d{4})/g, tpl: '$1-****-$3', qaPii: true },
  { id: 9, name: '생년월일 6자리', re: /(?<![A-Za-z0-9_])(\d{2})(\d{4})(?![A-Za-z0-9_])/g, tpl: '$1****', qaPii: true },
  { id: 10, name: '사번', re: /(?<![A-Za-z0-9_])([A-Z])(\d{2})(\d{3})(?![A-Za-z0-9_])/g, tpl: '$1$2***', qaPii: true },
]
let rules: Compiled[] = BUILTIN

export function compile(r: MaskRule): Compiled { return { id: r.id, name: r.name, re: new RegExp(r.pattern, 'g'), tpl: r.replacement, qaPii: r.qaPii } }

export function setMaskRules(list: MaskRule[] | null | undefined) {
  if (!Array.isArray(list)) return
  const out: Compiled[] = []
  for (const r of [...list].sort((a, b) => a.sortNo - b.sortNo || a.id - b.id)) { if (!r.active) continue; try { out.push(compile(r)) } catch { /* 잘못된 규칙은 건너뜀 */ } }
  rules = out
}
export const maskRules = () => rules

const expand = (tpl: string, g: (string | undefined)[]) => tpl.replace(/\$([1-9])/g, (_m, n) => g[Number(n)] ?? '')

export function maskWith(t: string, list: Compiled[]) {
  let c = 0
  for (const r of list) { r.re.lastIndex = 0; t = t.replace(r.re, (...a: any[]) => { c++; if (typeof a[a.length - 1] === 'object') a.pop(); return expand(r.tpl, a.slice(0, -2)) }) }
  return { text: t, count: c }
}
export const mask = (t: string) => maskWith(String(t ?? ''), rules)
export const hasPii = (t: string) => rules.some((r) => { r.re.lastIndex = 0; return r.qaPii && r.re.test(t) })

/** 서버 MaskService.validate 와 같은 검사 (단독 HTML 에서 고칠 때) */
export function validate(r: MaskRule): string | null {
  if (!r.name?.trim()) return '이름을 입력하세요'
  if (!r.pattern?.trim()) return '정규식을 입력하세요'
  if (!r.replacement) return '마스킹 형식을 입력하세요 (예: $1-****-$3)'
  if (!/^(?:[^$\\]|\$[1-9])*$/.test(r.replacement)) return '마스킹 형식에는 $1~$9 와 일반 글자만 쓸 수 있습니다'
  let re: RegExp; try { re = new RegExp(r.pattern) } catch (e: any) { return '정규식 오류: ' + e.message }
  const groups = (new RegExp(r.pattern + '|')).exec('')!.length - 1
  for (const m of r.replacement.matchAll(/\$([1-9])/g)) if (Number(m[1]) > groups) return `마스킹 형식의 $${m[1]} 에 해당하는 괄호 그룹이 정규식에 없습니다 (그룹 ${groups}개)`
  if (re.test('')) return '빈 문자열에도 맞는 정규식은 쓸 수 없습니다'
  if (r.sample?.trim() && maskWith(r.sample, [compile(r)]).count === 0) return '예시 문장에서 가릴 부분을 찾지 못했습니다. 정규식이나 예시를 확인하세요'
  return null
}

export function testMask(text: string, rule?: MaskRule | null) {
  const list = rule ? [compile({ ...rule, name: rule.name || '시험' })] : rules
  const hits: any[] = []; let t = text, total = 0
  for (const r of list) { const m = maskWith(t, [r]); if (m.count) { hits.push({ id: r.id, name: r.name, count: m.count }); total += m.count; t = m.text } }
  return { masked: t, count: total, hits, qaPii: !rule && hasPii(text) }
}

// ---------------- 키워드 ----------------
const STOP0 = '문의 방법 관련 가이드 처리 기준 확인 안내 가능 여부 어떻게 있나요 하나요 되나요 언제 무엇 경우 고객 기타 상담 내역 서비스 변경 수단 이용 지연 신청 현황 알림 상담사 시스템 불만 사이트 이미지 제휴 수량 정보 컨텐츠'.split(' ')
const EXTRA0 = '오류 소멸 연동 유효기간 패널티 경찰청 기본배송지 재입고 장바구니 상품평 적립 지급 배송완료 비밀번호 로그인 본인인증 잠김 오류횟수 초기화 출고지연 적립금 제도마감 포인트 환불 취소 반품 교환 배송비 미수령 분실 택배 할인쿠폰 쿠폰 수련원 이용정지 이지웰페이 결제비밀번호 휴대폰결제 환불대기 계좌 H.Point 복합결제 브랜드몰 복지몰 복지SHOP 앱 사번 불량 주문제작 계정'.split(' ')

/** 백엔드 SearchEngine.buildTerms 와 같은 규칙: 상담유형 이름 + KMS [말머리] (제외어 빼고) + 등록 업무용어. */
export function buildTerms(types: any[], kms: any[], keywords: any[] | null, legacyTerms: string) {
  const kw = Array.isArray(keywords) ? keywords.filter((k) => k.active).sort((a, b) => a.id - b.id) : null
  const stop = new Set(kw ? kw.filter((k) => k.kind === 'stop').map((k) => k.word) : STOP0)
  const src = new Map<string, string>(), ex = new Set<string>()
  const put = (w: string, s: string) => { if (!src.has(w)) src.set(w, s) }
  for (const t of types) for (const x of [t.large, t.middle, t.small]) for (const w of String(x || '').split(/[/ ()]/)) if (w.length >= 2) { if (stop.has(w) || w.endsWith('문의')) ex.add(w); else put(w, 'type') }
  for (const d of kms) for (const m of String(d.title || '').matchAll(/\[([^\]]+)\]/g)) for (const w of m[1].split(/[/ ,]/)) if (w.length >= 2) { if (stop.has(w)) ex.add(w); else put(w, 'kms') }
  for (const w of kw ? kw.filter((k) => k.kind === 'term').map((k) => k.word) : EXTRA0) put(w, 'user')
  for (const w of String(legacyTerms || '').split(/[\n,]/)) { const x = w.trim(); if (x) put(x, 'user') }
  for (const w of src.keys()) ex.delete(w)
  return { src, excluded: [...ex] }
}

/** KeywordService.vocabulary 와 같은 형식 */
export function vocabulary(keywords: any[]) {
  const ok = /^[가-힣a-zA-Z][가-힣a-zA-Z.\-]*$/
  let text = 'Phrase\tIPA\tSoundsLike\tDisplayAs\n', count = 0; const skipped: any[] = []
  for (const e of [...keywords].sort((a, b) => a.id - b.id)) {
    if (e.kind !== 'term' || !e.active || !e.stt) continue
    const phrase = String(e.word).replace(/ /g, '-')
    if (!ok.test(phrase) || phrase.endsWith('.') || phrase.includes('..')) { skipped.push({ id: e.id, word: e.word, why: '한글·영문·하이픈·마침표만 쓸 수 있음 (숫자·공백·기호 불가)' }); continue }
    const low = phrase.toLowerCase(), disp = e.display?.trim() ? e.display.trim() : low === e.word ? '' : e.word
    text += `${low}\t\t\t${disp}\n`; count++
  }
  return { count, bytes: new TextEncoder().encode(text).length, limitBytes: 50 * 1024, skipped, text }
}
