import { create } from 'zustand'
import type { Segment } from './types'

/**
 * 문장 구간 듣기: 녹취 바의 오디오를 대화록과 함께 쓴다. 녹취는 이 브라우저 메모리에만 있고 서버에 저장하지 않는다.
 * 개인정보가 마스킹된 문장은 그 구간의 소리를 끈다 (운영에서는 녹취 시스템이 같은 시각 정보로 묵음 처리).
 */
type P = { callId: string; el: HTMLAudioElement | null; ready: boolean; cur: number | null; only: number | null; base: boolean }
export const usePlayer = create<P>(() => ({ callId: '', el: null, ready: false, cur: null, only: null, base: false }))

const PAD = 0.12
export const span = (s: Segment): [number, number] | null => { const a = s.audioMs; return a && a.start >= 0 && a.end > a.start ? [a.start / 1000, a.end / 1000] : null }

/** 한 문장만 듣는다. 듣는 중인 문장을 다시 누르면 멈춘다 */
export function playSeg(s: Segment) {
  const { el, ready, only } = usePlayer.getState(), r = span(s)
  if (!el || !ready || !r) return
  if (!el.paused && only === s.idx) { el.pause(); return }
  el.playbackRate = 1; el.currentTime = Math.max(0, r[0] - PAD); el.muted = usePlayer.getState().base || s.maskCount > 0
  usePlayer.setState({ only: s.idx, cur: s.idx }); el.play().catch(() => usePlayer.setState({ only: null, cur: null }))
}

/** 재생 위치에 맞춰 지금 문장 표시·개인정보 묵음·문장 끝에서 멈춤 (RecordingBar 가 재생 중 매 프레임 부른다) */
export function follow(segs: Segment[]) {
  const { el, cur, only, base } = usePlayer.getState(); if (!el) return
  const t = el.currentTime, one = only == null ? null : segs.find((x) => x.idx === only)
  if (one) {
    const r = span(one); if (r && t >= r[1] + PAD) { el.pause(); return }
    el.muted = base || one.maskCount > 0; return
  }
  let now: number | null = null, mute = false
  for (const s of segs) { const r = span(s); if (r && t >= r[0] - PAD && t < r[1] + PAD) { if (s.maskCount > 0) mute = true; if (t >= r[0] && t < r[1]) now = s.idx } }
  el.muted = base || mute
  if (now !== cur) usePlayer.setState({ cur: now })
}
