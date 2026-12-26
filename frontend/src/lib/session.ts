import { create } from 'zustand'
import type { Analysis, CallEvent, QaResult, Segment, Snapshot, Summary, Timing } from './types'

// 통화 세션 스토어: STOMP 이벤트가 오면 해당 조각만 갱신한다.
interface CallState {
  snap: Snapshot | null
  /** 화자별 인식 중(partial) 자막. 스테레오는 두 화자가 동시에 말할 수 있어 화자마다 따로 둔다. 최근 것이 뒤. */
  partial: { r: string; t: string }[]
  log: string[]
  load: (s: Snapshot) => void
  apply: (e: CallEvent) => void
  addLog: (m: string) => void
}

const now = () => new Date().toTimeString().slice(0, 8)

export const useCall = create<CallState>((set, get) => ({
  snap: null, partial: [], log: [],
  load: (s) => set({ snap: s, partial: [] }),
  addLog: (m) => set({ log: [`${now()}  ${m}`, ...get().log].slice(0, 200) }),
  apply: (e) => {
    const s = get().snap
    if (!s || e.callId !== s.callId) return
    if (e.seq <= s.seq) return
    const next: Snapshot = { ...s, seq: e.seq }
    const lg = get().addLog
    switch (e.type) {
      case 'status': Object.assign(next, { status: e.data.status, playing: e.data.playing, position: e.data.position, customer: e.data.customer, source: e.data.source }); break
      case 'partial': {
        // 글자 없는 "말하는 중" 표시(v)는 이미 글자가 있는 자막을 덮지 않는다
        const cur = get().partial.find((p) => p.r === e.data.r)
        if (e.data.v && cur?.t) { set({ snap: next }); return }
        set({ partial: [...get().partial.filter((p) => p.r !== e.data.r), { r: e.data.r, t: e.data.t || '' }], snap: next }); return
      }
      case 'partial_end': set({ partial: get().partial.filter((p) => p.r !== e.data.r || !!p.t), snap: next }); return
      case 'segment': {
        const sg = e.data as Segment
        next.segments = [...s.segments, sg]
        if (sg.maskCount) lg(`개인정보 ${sg.maskCount}건 마스킹 (발화 #${sg.idx + 1})`)
        if ((sg as any).sttMs != null) next.timings = [...s.timings, { k: `STT 확정 #${sg.idx + 1}`, v: (sg as any).sttMs, g: 1500 }] as Timing[]
        set({ partial: get().partial.filter((p) => p.r !== sg.r), snap: next }); return
      }
      case 'analysis': {
        const a = e.data as Analysis
        const prev = s.analysis?.classification?.code
        if (a.classification && a.classification.code !== prev) lg(`분류 갱신: ${a.classification.code} ${a.classification.large}>${a.classification.middle}>${a.classification.small} (${a.classification.confidence}%)`)
        const pTop = s.analysis?.recommendations?.[0]?.n, top = a.recommendations?.[0]
        if (top && top.n !== pTop) lg(`추천 1순위: KMS #${top.n} ${top.title}`)
        next.analysis = a
        if (a.timing) next.timings = [...s.timings, { k: `발화 #${s.segments.length} 분류`, v: a.timing.taMs, g: 3000 }, { k: `발화 #${s.segments.length} 지식 추천`, v: a.timing.assistMs, g: 3000 }] as Timing[]
        break
      }
      case 'summary_draft': next.summary = e.data as Summary; next.timings = [...s.timings, { k: '통화 종료 → 요약', v: e.data.ms, g: 3000 }]; lg('AI Summary 생성'); break
      case 'qa_ready': { // 서버는 채점이 끝났다는 것만 알린다. 점수는 권한에 맞춰 snapshot 으로 (상담사에게는 없음)
        const d = e.data as any
        next.timings = [...s.timings, { k: d.engine === 'llm' ? 'AI QA LLM 채점' : '통화 종료 → AI QA 채점', v: d.ms || 0, g: d.engine === 'llm' ? 30000 : 3000 }]
        import('./api').then(({ api }) => api<Snapshot>(`/calls/${s.callId}/snapshot`)).then((x) => { const c = get().snap; if (c && c.callId === x.callId) set({ snap: { ...c, qa: x.qa } }); if (x.qa) get().addLog(`AI QA ${x.qa.engine === 'llm' ? 'LLM ' : ''}채점 ${x.qa.total}점 · ${x.qa.status === 'auto' ? '자동 확정' : '2차 검수 대상'}`) }).catch(() => {})
        break
      }
      case 'qa_result': {
        const q = e.data as QaResult
        next.qa = q; next.timings = [...s.timings, { k: q.engine === 'llm' ? 'AI QA LLM 채점' : '통화 종료 → AI QA 채점', v: q.ms || 0, g: q.engine === 'llm' ? 30000 : 3000 }]
        lg(`AI QA ${q.engine === 'llm' ? 'LLM ' : ''}채점 ${q.total}점 · ${q.status === 'auto' ? '자동 확정' : '2차 검수 대상'}`); break
      }
      case 'qa_off': next.qaOff = (e.data as any)?.reason || '채점 엔진 없음'; lg('AI QA 채점 안 함 (채점 엔진 미연결)'); break
      case 'recording': {
        const d = e.data as any
        if (d.state === 'done') lg(d.stopped ? `녹취 송출 정지: ${Math.round(d.position)}/${Math.round(d.seconds)}초 · 확정 ${d.finals}건` : `녹취 전사 완료: 확정 ${d.finals}건 · ${(d.elapsedMs / 1000).toFixed(1)}초`)
        else if (d.position === 0) lg(`녹취 ${d.seconds}초 · ${d.sourceRate}Hz ${d.channels}채널 → STT 스트리밍 시작`)
        if (d.state === 'streaming' && !next.startedAt) next.startedAt = Date.now()
        ;(next as any).recording = d; break
      }
      case 'notice': lg(`⚠ ${e.data.message}`); break
      case 'call_ended': next.ended = true; next.playing = false; lg('통화 종료'); set({ partial: [] }); break
    }
    set({ snap: next })
  },
}))
