import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, currentUserId } from '../lib/api'
import type { Snapshot } from '../lib/types'

/** 녹취 파일 넣기: 파일 열기·끌어다 놓기·URL → 파형·재생 → 백엔드가 STT WebSocket 으로 실시간 송출 (IF-06). */
type Clip = { name: string; dur: number; ch: number; rate: number; peaks: number[][]; blob?: Blob; url?: string; src?: string }

const BARS = 160
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** WAV 머리글의 원래 샘플레이트 (decodeAudioData 는 브라우저 샘플레이트로 바꿔 버린다). */
async function wavRate(b: Blob) { const h = new DataView(await b.slice(0, 64).arrayBuffer()); return h.byteLength > 28 && h.getUint32(0) === 0x52494646 ? h.getUint32(24, true) : 0 }
async function decode(buf: ArrayBuffer) {
  const ctx = new AudioContext()
  try { return await ctx.decodeAudioData(buf) } finally { ctx.close() }
}
function peaksOf(a: AudioBuffer) {
  return Array.from({ length: Math.min(2, a.numberOfChannels) }, (_, c) => {
    const d = a.getChannelData(c), step = Math.max(1, Math.floor(d.length / BARS)), out: number[] = []
    for (let i = 0; i < BARS; i++) { let m = 0; for (let j = i * step; j < Math.min(d.length, (i + 1) * step); j += 8) m = Math.max(m, Math.abs(d[j])); out.push(m) }
    const mx = Math.max(0.01, ...out); return out.map((v) => v / mx)
  })
}
/** WAV 가 아니면(MP3·M4A 등) 16kHz 16-bit WAV 로 바꿔 보낸다. 서버가 STT 샘플레이트(8kHz)로 다시 맞춘다. */
async function toWav(a: AudioBuffer): Promise<Blob> {
  const rate = 16000, ch = Math.min(2, a.numberOfChannels)
  const off = new OfflineAudioContext(ch, Math.ceil(a.duration * rate), rate)
  const src = off.createBufferSource(); src.buffer = a; src.connect(off.destination); src.start()
  const r = await off.startRendering(), n = r.length, dv = new DataView(new ArrayBuffer(44 + n * ch * 2))
  const w = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true)
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n * ch * 2, true)
  const data = Array.from({ length: ch }, (_, c) => r.getChannelData(c))
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) dv.setInt16(o, Math.max(-1, Math.min(1, data[c][i])) * 0x7fff, true)
  return new Blob([dv], { type: 'audio/wav' })
}

export function RecordingBar({ snap, fresh, say }: { snap: Snapshot; fresh: () => Promise<Snapshot>; say: (m: string) => void }) {
  const { data: eng } = useQuery({ queryKey: ['engines'], queryFn: () => api<any>('/system/engines'), staleTime: 60_000 })
  const [clip, setClip] = useState<Clip | null>(null), [busy, setBusy] = useState(''), [speed, setSpeed] = useState(1)
  const [t, setT] = useState(0), [playing, setPlaying] = useState(false), [muted, setMuted] = useState(false), [urlOpen, setUrlOpen] = useState(false), [url, setUrl] = useState('')
  const [over, setOver] = useState(false)
  const audio = useRef<HTMLAudioElement>(null), cv = useRef<HTMLCanvasElement>(null), fileIn = useRef<HTMLInputElement>(null)
  const rec = (snap as any).recording as undefined | { state: string; seconds: number; position: number; finals?: number }
  const sim = eng?.stt?.mode === 'sim', agentCh = eng?.stt?.agentChannel ?? 1
  const streaming = rec?.state === 'streaming'

  const open = async (f: File) => {
    setBusy('파형 읽는 중…')
    try {
      const a = await decode(await f.arrayBuffer())
      const wav = /\.wav$/i.test(f.name) || f.type === 'audio/wav' || f.type === 'audio/x-wav'
      const blob = wav ? f : await toWav(a)
      if (clip?.url) URL.revokeObjectURL(clip.url)
      setClip({ name: f.name, dur: a.duration, ch: a.numberOfChannels, rate: await wavRate(f), peaks: peaksOf(a), blob, url: URL.createObjectURL(f) }); setT(0)
    } catch { say('오디오를 읽지 못했습니다. WAV·MP3·M4A 파일을 넣어 주세요') } finally { setBusy('') }
  }
  const openUrl = async () => {
    const u = url.trim(); if (!/^https?:\/\//i.test(u)) { say('http 또는 https 주소를 넣어 주세요'); return }
    setBusy('녹취 받는 중…')
    try {
      const r = await fetch(u); if (!r.ok) throw new Error()
      const b = await r.blob(), a = await decode(await b.arrayBuffer())
      setClip({ name: u.split('/').pop() || u, dur: a.duration, ch: a.numberOfChannels, rate: await wavRate(b), peaks: peaksOf(a), blob: /wav/i.test(b.type) || /\.wav$/i.test(u) ? b : await toWav(a), url: URL.createObjectURL(b) })
    } catch {
      // 브라우저가 직접 못 받는 주소(CORS)는 서버가 받아 송출한다. 파형·소리는 없다.
      setClip({ name: u.split('/').pop() || u, dur: 0, ch: 0, rate: 0, peaks: [], src: u })
    } finally { setBusy(''); setUrlOpen(false) }
  }

  const start = async () => {
    if (!clip) return
    setBusy('STT 연결 중…')
    try {
      const s = await fresh()
      const fd = new FormData(); fd.append('speed', String(speed))
      if (clip.blob) fd.append('file', clip.blob, clip.name.replace(/\.[^.]+$/, '') + '.wav'); else fd.append('url', clip.src!)
      const r = await fetch(`/api/v1/calls/${s.callId}/recording`, { method: 'POST', body: fd, headers: { 'X-User-Id': currentUserId() } })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || r.statusText)
      const info = await r.json()
      if (!clip.dur && info.seconds) setClip({ ...clip, dur: info.seconds })
      const el = audio.current; if (el && clip.url) { el.currentTime = 0; el.playbackRate = speed; el.muted = muted; el.play().catch(() => {}) }
      setPlaying(true)
    } catch (e: any) { say(e.message) } finally { setBusy('') }
  }
  const stop = async () => {
    audio.current?.pause(); setPlaying(false)
    try { await api(`/calls/${snap.callId}/recording:stop`, { method: 'POST' }) } catch { /* 이미 끝남 */ }
  }

  // 진행: 소리가 있으면 오디오 시각, 없으면 서버 송출 위치
  useEffect(() => {
    if (!playing) return
    let raf = 0; const tick = () => { const el = audio.current; setT(el && clip?.url && !el.paused ? el.currentTime : rec?.position ?? 0); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf)
  }, [playing, clip, rec?.position])
  useEffect(() => { if (rec?.state === 'done') { setPlaying(false); setT(rec.seconds) } }, [rec?.state]) // eslint-disable-line
  useEffect(() => { if (audio.current) audio.current.muted = muted }, [muted])

  useEffect(() => {
    const c = cv.current; if (!c || !clip) return
    const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight; c.width = W * dpr; c.height = H * dpr
    const g = c.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, W, H)
    const rows = clip.peaks.length || 1, rh = H / rows, bw = W / BARS, p = clip.dur ? t / clip.dur : 0
    const css = getComputedStyle(c), acc = css.getPropertyValue('--acc').trim() || '#e5484d', mute = css.getPropertyValue('--line').trim() || '#ddd', ag = css.getPropertyValue('--mute').trim() || '#888'
    clip.peaks.forEach((pk, r) => pk.forEach((v, i) => {
      const h = Math.max(1.5, v * (rh - 4)), isAgent = clip.peaks.length > 1 && r === agentCh
      g.fillStyle = i / BARS <= p ? (isAgent ? ag : acc) : mute
      g.fillRect(i * bw + 0.5, r * rh + (rh - h) / 2, Math.max(1, bw - 1.5), h)
    }))
    if (!clip.peaks.length) { g.fillStyle = mute; g.fillRect(0, H / 2 - 1, W, 2); g.fillStyle = acc; g.fillRect(0, H / 2 - 1, W * p, 2) }
  }, [clip, t, agentCh])

  const seekable = !!clip?.url && !playing
  const drop = (e: React.DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) open(f) }

  return (
    <section className={'wrec' + (over ? ' over' : '')} aria-label="녹취 파일 넣기"
      onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <b className="ttl">녹취 파일</b>
      <input ref={fileIn} type="file" accept="audio/*,.wav,.mp3,.m4a" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) open(f); e.target.value = '' }} />
      <button className="soft sm" onClick={() => fileIn.current?.click()} disabled={playing}>파일 열기</button>
      <button className="lnk" onClick={() => setUrlOpen(!urlOpen)} disabled={playing}>URL</button>
      {urlOpen && <form className="url" onSubmit={(e) => { e.preventDefault(); openUrl() }}><input type="url" placeholder="https://… 녹취 주소" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus /><button className="soft sm">받기</button></form>}
      {!clip && !urlOpen && <span className="hint">WAV·MP3·M4A 파일을 여기로 끌어다 놓거나 [파일 열기]를 누르세요. 스테레오 녹취는 채널별로 상담사·고객을 나눕니다.</span>}
      {clip && <>
        <span className="nm" title={clip.name}>{clip.name}<em>{clip.dur ? fmt(clip.dur) : '길이 미확인'}{clip.ch ? ` · ${clip.ch === 1 ? '모노' : '스테레오'}${clip.rate ? ` ${Math.round(clip.rate / 100) / 10}kHz` : ''}` : ' · 서버가 받음'}</em></span>
        <div className="wv">
          {clip.peaks.length > 1 && <span className="lab">{agentCh === 0 ? <>상담사<br />고객</> : <>고객<br />상담사</>}</span>}
          <canvas ref={cv} onClick={(e) => { if (!seekable || !audio.current) return; const r = e.currentTarget.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * clip.dur; audio.current.currentTime = x; setT(x); audio.current.play() }}
            title={seekable ? '눌러서 미리 듣기' : undefined} />
          <span className="tm">{fmt(t)} / {clip.dur ? fmt(clip.dur) : '–'}</span>
        </div>
        {playing || streaming
          ? <button className="bad sm" onClick={stop}>정지</button>
          : <button className="pri sm" onClick={start} disabled={!!busy}>STT 송출 시작</button>}
        <select value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-label="송출 속도" disabled={playing}>{[1, 1.5, 2, 4].map((v) => <option key={v} value={v}>{v}배속</option>)}</select>
        {clip.url && <button className="lnk" onClick={() => setMuted(!muted)} aria-pressed={!muted}>{muted ? '소리 켜기' : '소리 끄기'}</button>}
      </>}
      {busy && <span className="badge p">{busy}</span>}
      {rec && <span className={'badge ' + (streaming ? 'live' : 'g')}>{streaming ? `송출 ${Math.round(rec.position)}/${Math.round(rec.seconds)}초` : `전사 완료 · 확정 ${rec.finals ?? 0}건`}</span>}
      <span className="mute src">{sim ? '내장 STT 시뮬레이터 (선택한 시나리오 대본을 음성 구간에 맞춰 돌려줌)' : eng?.stt ? 'WiseN STT 서버' : ''}</span>
      {over && <div className="drop">여기에 놓으면 녹취를 엽니다</div>}
      {clip?.url && <audio ref={audio} src={clip.url} preload="auto" onEnded={() => { /* 송출 완료는 서버 이벤트로 */ }} />}
    </section>
  )
}
