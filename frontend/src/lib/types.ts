export interface Me { id: string; name: string; team: string; role: string; roleName: string; features: string[] }
export interface Segment { idx: number; r: 'c' | 'a'; t: string; maskCount: number; terms: string[]; at: string; src: string; sent?: string | null
  /** 녹취 안에서 이 문장의 시작·끝 (ms). 대본·직접 입력에는 없다 */
  audioMs?: { start: number; end: number } }
export interface TypeRef { code: string; large: string; middle: string; small: string; confidence?: number }
export interface Rec {
  n: number; title: string; answer: string; path: string; code: string; channel: string; conflict: string; date: string
  dup: number[]; source: string; score: number; raw: number; keywordScore: number; vectorScore: number; evidence: string; lead: string
  /** faq: 질문·답변 쌍 · doc: 문서형 업무지식 */
  kind?: 'faq' | 'doc'
}
/** 추천 스크립트 (등록 문구, 상담유형·대화 단계) */
export interface Script { id: number; stage: string; stageName: string; title: string; body: string; why: string; kmsNo?: number; kmsTitle?: string }
/** 다음 할 일 (Next Best Action, 룰 기반) */
export interface Nba { id: number; action: string; category: string; why: string; kmsNo?: number; kmsTitle?: string }
/** 통화 중 필수 안내 점검 (점수 없이 상태만) */
export interface LiveCheck { id: string; n: string; a: string; st: 'done' | 'part' | 'miss' | 'now' | 'bad'; why: string; ev: number[]; crit: boolean; pend: boolean; post: boolean; ban: boolean }
export interface Check { id: string; n: string; a: string; w: number; sc: number | null; why: string; ev: number[]; flag: boolean; crit: boolean; pend: boolean }
export interface Analysis {
  classification?: TypeRef & { alt?: TypeRef; candidates?: TypeRef[]; selected?: TypeRef & { by: string; at: string } }
  keywords?: string[]; recommendations?: Rec[]; faq?: Rec[]; scripts?: Script[]; nba?: Nba[]
  nextAction?: { text: string; steps: string[]; sourceKmsNo: number }
  similar?: { n: number; title: string }[]; checks?: LiveCheck[]; maskTotal?: number
  timing?: { taMs: number; assistMs: number }
  ta?: { emotion: 'neg' | 'pos' | 'neu'; trend: ('neg' | 'pos' | 'neu')[]; negCount: number; fromStt: boolean; intents: string[]
    /** AI 엔진 세부 감정 (분노·불만·불안·당황·중립·만족), 강도 1~3, 상담사 태도 */
    emo?: string; emoLv?: number; emoConf?: number; trendNames?: string[]; agentEmo?: string; byEngine?: boolean; risk?: Risk | null } | null
}
/** 민원 위험도 0~100 (가중치·임계값은 관리자 설정) */
export interface Risk { score: number; level: 'ok' | 'warn' | 'high'; reasons: { name: string; points: number; detail: string; segIdx?: number | null }[]; warnAt: number; highAt: number }
export interface Summary {
  inquiry: string; action: string; result: string; keywords: string[]; recommendedKms: number[]
  consultType?: { code: string; large: string; middle: string; small: string; by?: string }; by: string; ms: number; confirmed: boolean; edited: boolean
  followUps?: { text: string; src: string; idx?: number }[]; durationSec?: number; kmsDocs?: { n: number; title: string }[]
}
export interface QaResult {
  items: Check[]; total: number; conf: number; notes: string[]; reasons: string[]; status: string
  doc: number | null; docTitle: string; code: string; type: string; path: string; grade: string; pass: boolean; engine: string; ms?: number; llm?: boolean
  rubric?: { id: string; name: string; version: number; std?: string; th?: { pass: number; review: number; conf: number }; items: Record<string, { m: string; tip?: string; kw?: string }> }
}
export interface Timing { k: string; v: number; g: number }
export interface Snapshot {
  callId: string; agentName: string; scenarioId: string; title: string; status: string; playing: boolean; ended: boolean
  customer: string; source: string; speed: number; seq: number; scriptLength: number; position: number; startedAt: number
  segments: Segment[]; analysis: Analysis | null; summary: Summary | null; qa: QaResult | null; timings: Timing[]
  /** 채점 엔진이 없어 AI QA 를 하지 않는 통화 (단독 HTML 녹취 STT 등): 이유 */
  qaOff?: string
  /** 상담 메모 (마스킹 후) */
  memo?: string
}
export interface CallEvent { type: string; callId: string; seq: number; at: string; data: any }

export const STN: Record<string, string> = { auto: '자동 확정', review: '2차 검수 대상', confirmed: '검수 완료', appeal: '이의제기' }
