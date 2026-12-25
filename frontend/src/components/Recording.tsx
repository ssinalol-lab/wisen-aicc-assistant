import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { useThemeValue } from '../lib/theme'
import { useQuery } from '@tanstack/react-query'
import { api, currentUserId } from '../lib/api'
import type { Snapshot } from '../lib/types'
import { follow, usePlayer } from '../lib/player'

/** 녹취 파일 넣기: 파일 열기·끌어다 놓기·URL → 파형·재생 → 백엔드가 STT WebSocket 으로 실시간 송출 (IF-06). */
type Clip = { name: string; dur: number; ch: number; rate: number; peaks: number[][]; blob?: Blob; url?: string; src?: string; pair?: { tx: File; rx: File } }

const BARS = 80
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

/** 화자별 분리 녹취 파일 이름: 년월일시분초_내선번호_tx.pcm / _rx.pcm (wav 도 허용). tx = 상담사, rx = 고객. */
const PAIR = /^(.*)[_-](tx|rx)\.(pcm|wav|raw)$/i
/** 한 화자 파일 → 8kHz 모노 Float32. raw PCM 은 signed 16-bit LE 8kHz 로 읽는다. */
async function monoOf(f: File): Promise<Float32Array> {
  if (/\.wav$/i.test(f.name)) { const a = await decode(await f.arrayBuffer()); const off = new OfflineAudioContext(1, Math.ceil(a.duration * 8000), 8000); const s = off.createBufferSource(); s.buffer = a; s.connect(off.destination); s.start(); return (await off.startRendering()).getChannelData(0) }
  const b = await f.arrayBuffer(); if (b.byteLength < 2) throw new Error('빈 파일'); const v = new DataView(b), n = b.byteLength >> 1, out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = v.getInt16(i * 2, true) / 32768
  return out
}

export type RecState = { live: boolean; p: number; stop: () => void }
export function RecordingBar({ snap, fresh, say, onRec, onDropped }: { snap: Snapshot; fresh: () => Promise<Snapshot>; say: (m: string) => void; onRec?: (r: RecState) => void; onDropped?: () => void }) {
  const { data: eng } = useQuery({ queryKey: ['engines'], queryFn: () => api<any>('/system/engines'), staleTime: 60_000 })
  const [clip, setClip] = useState<Clip | null>(null), [busy, setBusy] = useState(''), [speed, setSpeed] = useState(1)
  const [t, setT] = useState(0), [playing, setPlaying] = useState(false), [muted, setMuted] = useState(false), [urlOpen, setUrlOpen] = useState(false), [url, setUrl] = useState('')
  const [over, setOver] = useState(false)
  const stopping = useRef(false)
  const theme = useThemeValue() // 모드가 바뀌면 파형을 새 색으로 다시 그린다
  const audio = useRef<HTMLAudioElement>(null), cv = useRef<HTMLCanvasElement>(null), fileIn = useRef<HTMLInputElement>(null), pairIn = useRef<HTMLInputElement>(null)
  const [pickOpen, setPickOpen] = useState(false)
  useEffect(() => { if (!pickOpen) return; const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.('.pop.pick, .rec .ib')) setPickOpen(false) }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h) }, [pickOpen])
  const rec = (snap as any).recording as undefined | { state: string; seconds: number; position: number; finals?: number; stopped?: boolean }
  const sim = eng?.stt?.mode === 'sim', agentCh = eng?.stt?.agentChannel ?? (eng?.stt?.customerChannel === 'right' ? 0 : 1)
  const streaming = rec?.state === 'streaming'

  const pending = useRef<File | null>(null)
  /** tx·rx 두 파일(화자별 분리 녹취) 열기: 미리 듣기용 스테레오를 만들고, 송출할 때는 두 파일을 그대로 보내 서버가 합친다. */
  const openPair = async (tx: File, rx: File, key: string) => {
    setBusy('파형 읽는 중…')
    try {
      const [t, r] = await Promise.all([monoOf(tx), monoOf(rx)]), n = Math.max(t.length, r.length)
      const a = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: 8000 })
      a.copyToChannel(t, agentCh === 0 ? 0 : 1); a.copyToChannel(r, agentCh === 0 ? 1 : 0) // 파형 위·아래 표시를 스테레오와 같은 규칙으로
      if (clip?.url) URL.revokeObjectURL(clip.url)
      const prev = await toWav(a)
      setClip({ name: key + ' (tx·rx)', dur: n / 8000, ch: 2, rate: 8000, peaks: peaksOf(a), url: URL.createObjectURL(prev), pair: { tx, rx } }); setT(0)
      say(`화자별 녹취: ${tx.name} = 상담사, ${rx.name} = 고객`)
    } catch { say('tx·rx 파일을 읽지 못했습니다. signed 16-bit LE 8kHz raw PCM 또는 WAV 인지 확인해 주세요') } finally { setBusy('') }
  }
  /** 파일 고르기·끌어다 놓기: WAV·MP3 1개 = 스테레오(또는 모노) 녹취, _tx·_rx 2개 = 화자별 분리 녹취 (자동 구분). */
  const openFiles = (fs: File[]) => {
    const m = fs.map((f) => ({ f, x: PAIR.exec(f.name) })).filter((v) => v.x)
    if (m.length || fs.some((f) => /\.(pcm|raw)$/i.test(f.name))) {
      if (clip?.url) URL.revokeObjectURL(clip.url); setClip(null) // 짝이 안 맞거나 이름이 틀려도 이전 녹취가 남아 송출되지 않게
      const all = pending.current ? [...m, { f: pending.current, x: PAIR.exec(pending.current.name) }] : m
      const isTx = (v: { x: RegExpExecArray | null }) => v.x![2].toLowerCase() === 'tx'
      // 여러 통화 파일을 한꺼번에 골라도 일시·내선번호가 같은 짝부터 찾는다
      const tx0 = all.find((v) => isTx(v) && all.some((w) => !isTx(w) && w.x![1] === v.x![1]))
      const tx = tx0 || all.find(isTx), rx = (tx0 && all.find((w) => !isTx(w) && w.x![1] === tx0.x![1])) || all.find((v) => !isTx(v))
      if (tx && rx) {
        if (tx.x![1] !== rx.x![1]) { say(`tx·rx 파일의 일시·내선번호가 다릅니다: ${tx.f.name} / ${rx.f.name}`); pending.current = null; return }
        pending.current = null; openPair(tx.f, rx.f, tx.x![1]); return
      }
      const one = tx || rx
      if (!one) { say('PCM 파일 이름은 …_tx.pcm(상담사)·…_rx.pcm(고객) 형식이어야 합니다'); return }
      pending.current = one.f; say(`${one.f.name} 를 열었습니다. 짝이 되는 ${one.x![2].toLowerCase() === 'tx' ? 'rx(고객)' : 'tx(상담사)'} 파일도 열어 주세요`); return
    }
    pending.current = null; if (fs[0]) open(fs[0])
  }
  const swapPair = async () => {
    if (!clip) return
    if (clip.pair) { openPair(clip.pair.rx, clip.pair.tx, clip.name.replace(/ \(tx·rx\)$/, '')); return }
    if (!clip.blob || clip.ch < 2) return
    setBusy('채널 바꾸는 중…') // 스테레오 WAV: 왼쪽·오른쪽 채널을 맞바꿔 보낸다 (설정은 그대로)
    try {
      const a = await decode(await clip.blob.arrayBuffer()), b = new AudioBuffer({ length: a.length, numberOfChannels: 2, sampleRate: a.sampleRate })
      b.copyToChannel(a.getChannelData(1), 0); b.copyToChannel(a.getChannelData(0), 1)
      const w = await toWav(b); if (clip.url) URL.revokeObjectURL(clip.url)
      const sw = !/ \(바꿈\)$/.test(clip.name)
      setClip({ ...clip, name: sw ? clip.name + ' (바꿈)' : clip.name.replace(/ \(바꿈\)$/, ''), blob: w, url: URL.createObjectURL(w), peaks: peaksOf(b), rate: 16000 })
      say('상담사·고객 채널을 맞바꿨습니다')
    } catch { say('채널을 바꾸지 못했습니다') } finally { setBusy('') }
  }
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
      stopping.current = false; setT(0)
      const s = await fresh()
      const fd = new FormData(); fd.append('speed', String(speed))
      if (clip.pair) { fd.append('tx', clip.pair.tx, clip.pair.tx.name); fd.append('rx', clip.pair.rx, clip.pair.rx.name) }
      else if (clip.blob) fd.append('file', clip.blob, clip.name.replace(/\.[^.]+$/, '') + '.wav'); else fd.append('url', clip.src!)
      const r = await fetch(`/api/v1/calls/${s.callId}/recording`, { method: 'POST', body: fd, headers: { 'X-User-Id': currentUserId() } })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || r.statusText)
      const info = await r.json()
      usePlayer.setState({ callId: s.callId, el: clip.url ? audio.current : null, ready: false, cur: null, only: null })
      if (!clip.dur && info.seconds) setClip({ ...clip, dur: info.seconds })
      const el = audio.current; if (el && clip.url) { el.currentTime = 0; el.playbackRate = speed; el.muted = muted; el.play().catch(() => {}) }
      setPlaying(true)
    } catch (e: any) { say(e.message) } finally { setBusy('') }
  }
  const stop = async () => {
    const el = audio.current; if (el && clip?.url) { el.pause(); setT(el.currentTime) } else setT(rec?.position ?? 0)
    stopping.current = true; setPlaying(false)
    try { await api(`/calls/${snap.callId}/recording:stop`, { method: 'POST' }) } catch { /* 이미 끝남 */ }
  }

  // 진행: 소리가 있으면 오디오 시각, 없으면 서버 송출 위치
  useEffect(() => {
    if (!playing) return
    let raf = 0; const tick = () => { const el = audio.current; setT(el && clip?.url && !el.paused ? el.currentTime : rec?.position ?? 0); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf)
  }, [playing, clip, rec?.position])
  // 송출이 끝나면(끝까지·정지·통화 종료) 소리도 멈춘다. 정지면 멈춘 시점의 파형·시간을 그대로 둔다.
  useEffect(() => {
    if (rec?.state !== 'done') return
    const el = audio.current; const wasStop = rec.stopped || stopping.current
    if (el && !el.paused) { if (wasStop) el.pause(); }
    setPlaying(false)
    if (wasStop) { if (!(el && clip?.url)) setT(rec.position) } else if (!(el && clip?.url && !el.paused)) setT(rec.seconds)
  }, [rec?.state]) // eslint-disable-line
  // 송출은 끝났는데 소리가 남아 있으면(버퍼 차이) 소리 끝까지 시간을 따라간다
  useEffect(() => { const el = audio.current; if (!el) return; const tu = () => { if (!playing && !el.paused) setT(el.currentTime) }; el.addEventListener('timeupdate', tu); return () => el.removeEventListener('timeupdate', tu) }, [playing, clip])
  useEffect(() => { if (audio.current) audio.current.muted = muted; usePlayer.setState({ base: muted }) }, [muted])
  // 송출이 끝난 뒤에는 대화록 문장을 눌러 그 구간을 듣는다. 다른 녹취를 열면 연결을 끊는다
  const segs = useRef(snap.segments); segs.current = snap.segments
  useEffect(() => { usePlayer.setState({ ready: rec?.state === 'done' && !playing && !!clip?.url, ...(playing ? { cur: null, only: null } : {}) }) }, [rec?.state, playing, clip?.url])
  useEffect(() => () => usePlayer.setState({ callId: '', el: null, ready: false, cur: null, only: null }), [clip?.url])
  useEffect(() => {
    const el = audio.current; if (!el) return
    let raf = 0
    const run = () => { if (usePlayer.getState().ready && usePlayer.getState().el === el) follow(segs.current); if (!el.paused) raf = requestAnimationFrame(run) }
    const on = () => { cancelAnimationFrame(raf); run() }
    const off = () => { cancelAnimationFrame(raf); if (usePlayer.getState().el === el) usePlayer.setState({ cur: null, only: null }); el.muted = usePlayer.getState().base }
    el.addEventListener('play', on); el.addEventListener('pause', off); el.addEventListener('ended', off)
    return () => { cancelAnimationFrame(raf); el.removeEventListener('play', on); el.removeEventListener('pause', off); el.removeEventListener('ended', off) }
  }, [clip?.url])

  useEffect(() => {
    const c = cv.current; if (!c || !clip) return
    const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight; c.width = W * dpr; c.height = H * dpr
    const g = c.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, W, H)
    const bw = W / BARS, p = clip.dur ? t / clip.dur : 0, mid = H / 2
    const css = getComputedStyle(c), acc = css.getPropertyValue('--acc').trim() || '#e5484d', line = css.getPropertyValue('--wave').trim() || '#bbb', ag = css.getPropertyValue('--mute').trim() || '#888'
    // 스테레오: 위쪽 = 첫 채널, 아래쪽 = 둘째 채널 (가운데 선 기준 대칭). 모노: 가운데 기준 위아래
    const two = clip.peaks.length > 1
    clip.peaks.forEach((pk, r) => pk.forEach((v, i) => {
      const h = Math.max(1, v * (two ? mid - 1 : H - 2)), isAgent = two && r === agentCh
      g.fillStyle = i / BARS <= p ? (isAgent ? ag : acc) : line
      const y = two ? (r === 0 ? mid - h : mid) : mid - h / 2
      g.fillRect(i * bw + 0.5, y, Math.max(1, bw - 1), h)
    }))
    if (!clip.peaks.length) { g.fillStyle = line; g.fillRect(0, mid - 1, W, 2); g.fillStyle = acc; g.fillRect(0, mid - 1, W * p, 2) }
  }, [clip, t, agentCh, theme])

  const seekable = !!clip?.url && !playing
  // 파일을 화면 어디로 끌어 와도 STT 줄 전체가 드롭존이 된다
  useEffect(() => {
    const has = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')
    const enter = (e: DragEvent) => { if (has(e) && !playing) setOver(true) }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const end = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(false) } }
    const over_ = (e: DragEvent) => { if (has(e)) e.preventDefault() }
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave); window.addEventListener('drop', end); window.addEventListener('dragover', over_)
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', end); window.removeEventListener('dragover', over_) }
  }, [playing])
  const drop = (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); openFiles(Array.from(e.dataTransfer.files || [])); onDropped?.() }
  const live = playing || streaming
  // 통화 바(옆 재생 버튼·파형)가 녹취 송출 상태를 알 수 있게 알려 준다
  const stopRef = useRef<() => void>(() => {})
  const prog = streaming && rec?.seconds ? Math.min(1, rec.position / rec.seconds) : clip?.dur && playing ? Math.min(1, t / clip.dur) : 0
  useEffect(() => { onRec?.({ live, p: prog, stop: () => stopRef.current() }) }, [live, prog]) // eslint-disable-line react-hooks/exhaustive-deps

  stopRef.current = stop
  return (
    <div className="rec" aria-label="녹취 파일">
      <input ref={fileIn} type="file" accept="audio/*,.wav,.mp3,.m4a" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { pending.current = null; open(f) } e.target.value = '' }} />
      <input ref={pairIn} type="file" multiple accept=".pcm,.raw,.wav" hidden onChange={(e) => { const fs = Array.from(e.target.files || []); if (fs.length) openFiles(fs); e.target.value = '' }} />
      <div className="urlw">
      {pickOpen && <div className="pop pick" role="menu" onKeyDown={(e) => { if (e.key === 'Escape') setPickOpen(false) }}>
        <button role="menuitem" className="soft sm" autoFocus onClick={() => { setPickOpen(false); fileIn.current?.click() }}>스테레오 · 파일 1개<small>WAV·MP3·M4A</small></button>
        <button role="menuitem" className="soft sm" onClick={() => { setPickOpen(false); pairIn.current?.click() }}>모노 2개 · 상담사 tx + 고객 rx<small>Ctrl을 누른 채 …_tx·…_rx 두 파일을 함께 선택</small></button>
      </div>}
      <button className="ib" onClick={() => setPickOpen(!pickOpen)} aria-haspopup="menu" aria-expanded={pickOpen} disabled={live} title="녹취 파일 열기: 스테레오 1개 또는 모노 2개(상담사 tx·고객 rx)를 골라 엽니다. 끌어다 놓으면 자동으로 구분합니다" aria-label="녹취 파일 열기">
        <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M10 2.5a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0V5A2.5 2.5 0 0 0 10 2.5Zm-5 7.3a.75.75 0 0 1 1.5 0 3.5 3.5 0 0 0 7 0 .75.75 0 0 1 1.5 0 5 5 0 0 1-4.25 4.94v1.76h2a.75.75 0 0 1 0 1.5h-5.5a.75.75 0 0 1 0-1.5h2v-1.76A5 5 0 0 1 5 9.8Z" fill="currentColor" /></svg>
        {!clip && <span>녹취</span>}
      </button>
      </div>
      <div className="urlw">
        <button className="ib" onClick={() => setUrlOpen(!urlOpen)} disabled={live} title="녹취 주소(URL)로 받기" aria-label="녹취 URL" aria-expanded={urlOpen}>URL</button>
        {urlOpen && <form className="pop" onSubmit={(e) => { e.preventDefault(); openUrl() }}><input type="url" placeholder="https://… 녹취 주소" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus /><button className="soft sm">받기</button></form>}
      </div>
      {clip && <>
        <span className="nm" title={`${clip.name} · ${clip.dur ? fmt(clip.dur) : '길이 미확인'}${clip.ch ? ` · ${clip.ch === 1 ? '모노' : '스테레오'}${clip.rate ? ` ${Math.round(clip.rate / 100) / 10}kHz` : ''}` : ''}`}>{clip.name}</span>
        {clip.pair && <span className="badge g" title={`tx = 상담사 (${clip.pair.tx.name}), rx = 고객 (${clip.pair.rx.name}) · 8kHz 16-bit raw PCM`}>화자별 tx·rx</span>}
        {(clip.pair || (clip.blob && clip.ch >= 2)) && <button className="lnk" onClick={swapPair} disabled={live || !!busy} title="상담사·고객이 반대로 나오면 두 채널을 맞바꿉니다">상담사↔고객</button>}
        {clip.ch === 1 && <span className="badge w" title="모노 녹취는 고객·상담사를 나눌 수 없어 모두 고객 발화로 처리합니다. 상담사 발화가 없으면 AI QA 채점을 할 수 없습니다. 좌우 채널이 나뉜 스테레오 녹취를 쓰세요.">모노 · 화자 구분 불가</span>}
        <canvas ref={cv} className="mw" onClick={(e) => { if (!seekable || !audio.current) return; const r = e.currentTarget.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * clip.dur; usePlayer.setState({ only: null }); audio.current.playbackRate = 1; audio.current.currentTime = x; setT(x); audio.current.play() }}
          title={clip.peaks.length > 1 ? `위: ${agentCh === 0 ? '상담사' : '고객'} · 아래: ${agentCh === 0 ? '고객' : '상담사'}${seekable ? ' · 눌러서 미리 듣기' : ''}` : seekable ? '눌러서 미리 듣기' : undefined} />
        <span className="tm">{fmt(t)}/{clip.dur ? fmt(clip.dur) : '–'}</span>
        {live
          ? <button className="ib bad" onClick={stop} title="송출 정지" aria-label="송출 정지"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" /></svg></button>
          : <button className="ib pri" onClick={start} disabled={!!busy} title={rec?.stopped ? "처음부터 다시 송출 (STT 는 이어 보내기가 없어 새 통화로 시작합니다)" : "STT 송출 시작 (새 통화로 시작)"} aria-label="STT 송출 시작"><svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true"><path d="M6 3.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2A.8.8 0 0 0 6 3.8Z" fill="currentColor" /></svg></button>}
        <select className="sp" value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-label="송출 속도" disabled={live}>{[1, 1.5, 2, 4].map((v) => <option key={v} value={v}>{v}x</option>)}</select>
        {clip.url && <button className="ib" onClick={() => setMuted(!muted)} aria-pressed={!muted} title={muted ? '소리 켜기' : '소리 끄기'} aria-label={muted ? '소리 켜기' : '소리 끄기'}>
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor" />{muted ? <path d="m13 7.5 4 5m0-5-4 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /> : <path d="M13 7a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />}</svg></button>}
      </>}
      {busy && <span className="badge p">{busy}</span>}
      {rec && <span className={'badge ' + (streaming ? 'live' : 'g')} title={sim ? '내장 STT 시뮬레이터: 선택한 시나리오 대본을 음성 구간에 맞춰 돌려줍니다' : eng?.stt?.mode === 'transcribe' ? 'Amazon Transcribe (실시간 스트리밍)' : 'WiseN STT 서버'}>{eng?.stt?.mode === 'transcribe' ? 'Transcribe · ' : ''}{streaming ? `송출 ${Math.round(rec.position)}/${Math.round(rec.seconds)}초` : rec.stopped ? `정지 ${Math.floor(rec.position)}초 · 확정 ${rec.finals ?? 0}건` : `확정 ${rec.finals ?? 0}건`}</span>}
      {over && createPortal(<div className="recDrop" onDragOver={(e) => e.preventDefault()} onDrop={drop}><span>여기에 놓으면 녹취를 엽니다 · 스테레오 WAV·MP3·M4A 또는 tx·rx 두 파일{sim ? ' · 내장 STT 시뮬레이터로 전사' : ''}</span></div>, document.body)}
      {clip?.url && <audio ref={audio} src={clip.url} preload="auto" />}
    </div>
  )
}
