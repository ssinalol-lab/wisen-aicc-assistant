/**
 * 단독 HTML 데모의 Amazon Transcribe 실시간 스트리밍 (StartStreamTranscription, WebSocket).
 * 백엔드 TranscribeSession.java 를 브라우저로 옮긴 것: SigV4 쿼리 서명 주소 → AWS 이벤트 스트림(CRC32) 프레임으로 PCM16 2채널 송출.
 * - 설정(리전·샘플레이트·고객 채널·안정화·어휘)은 이 브라우저 localStorage 에 저장한다.
 * - AWS 키는 HTML 파일·저장소·로그에 넣지 않는다. 사용자가 화면에서 직접 넣고, 이 브라우저 탭(sessionStorage)에만 둔다. 탭을 닫으면 지워진다.
 */
export type TrCfg = { provider: 'wisen' | 'transcribe'; region: string; language: string; sampleRate: number; customerChannel: 'left' | 'right'; stability: string; vocabulary: string }
type Keys = { accessKeyId: string; secretKey: string; sessionToken?: string }
const CFG = 'wisen-aws', KEYS = 'wisen-aws-keys'
const DEF: TrCfg = { provider: 'wisen', region: 'ap-northeast-2', language: 'ko-KR', sampleRate: 8000, customerChannel: 'left', stability: 'high', vocabulary: '' }

export function cfg(): TrCfg { try { return { ...DEF, ...JSON.parse(localStorage.getItem(CFG) || '{}') } } catch { return { ...DEF } } }
function keys(): Keys | null { try { const k = JSON.parse(sessionStorage.getItem(KEYS) || 'null'); return k?.accessKeyId && k?.secretKey ? k : null } catch { return null } }
export const active = () => cfg().provider === 'transcribe' && !!keys()
export const chosen = () => cfg().provider === 'transcribe'

export function view() {
  const c = cfg(), k = keys()
  return { ...c, keySet: !!k, keyHint: k ? k.accessKeyId.slice(0, 4) + '••••' + k.accessKeyId.slice(-4) : '', sessionToken: !!k?.sessionToken, active: active(), browserKeys: true }
}
/** 엔진 연동 설정 PUT 본문 중 STT 항목. 바뀐 항목 이름을 돌려준다 (키 값은 남기지 않음). */
export function save(b: any): string[] {
  const o = cfg(), n: TrCfg = { ...o }, ch: string[] = []
  const map: [string, keyof TrCfg][] = [['sttProvider', 'provider'], ['awsRegion', 'region'], ['awsSampleRate', 'sampleRate'], ['awsCustomerChannel', 'customerChannel'], ['awsStability', 'stability'], ['awsVocabulary', 'vocabulary']]
  for (const [bk, k] of map) if (b?.[bk] !== undefined && b[bk] !== o[k]) { (n as any)[k] = typeof b[bk] === 'string' ? b[bk].trim() : b[bk]; ch.push('stt.' + k + '=' + (n as any)[k]) }
  if (n.provider !== 'wisen' && n.provider !== 'transcribe') throw new Error('STT 엔진은 wisen 또는 transcribe')
  if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(n.region)) throw new Error('리전 형식이 아닙니다 (예: ap-northeast-2)')
  if (ch.length) localStorage.setItem(CFG, JSON.stringify(n))
  if (b?.awsClearKeys) { sessionStorage.removeItem(KEYS); ch.push('AWS 키 삭제') }
  else if (typeof b?.awsAccessKeyId === 'string' && b.awsAccessKeyId.trim()) {
    const id = b.awsAccessKeyId.trim(), sec = String(b.awsSecretKey || '').trim(), tok = String(b.awsSessionToken || '').trim()
    if (!/^(AKIA|ASIA)[A-Z0-9]{12,}$/.test(id)) throw new Error('Access Key ID 형식이 아닙니다 (AKIA… 또는 ASIA…)')
    if (sec.length < 30) throw new Error('Secret Access Key 를 넣으세요')
    sessionStorage.setItem(KEYS, JSON.stringify({ accessKeyId: id, secretKey: sec, ...(tok ? { sessionToken: tok } : {}) })); ch.push('AWS 키 입력 (이 탭에만)')
  }
  return ch
}

// ---------------- SigV4 (쿼리 서명) ----------------
const te = new TextEncoder()
const hexOf = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const subtle = (globalThis.crypto as any)?.subtle as SubtleCrypto | undefined
async function sha256(d: Uint8Array): Promise<Uint8Array> { return subtle ? new Uint8Array(await subtle.digest('SHA-256', d as BufferSource)) : sha256js(d) }
async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const m = te.encode(data)
  if (subtle) { const k = await subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return new Uint8Array(await subtle.sign('HMAC', k, m as BufferSource)) }
  let k = key.length > 64 ? sha256js(key) : key; const kp = new Uint8Array(64); kp.set(k)
  const ip = kp.map((x) => x ^ 0x36), op = kp.map((x) => x ^ 0x5c)
  const inner = sha256js(cat(ip, m)); return sha256js(cat(op, inner))
}
const cat = (a: Uint8Array, b: Uint8Array) => { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o }
/** crypto.subtle 이 없는 환경(일부 file:// 등)을 위한 SHA-256 */
function sha256js(d: Uint8Array): Uint8Array {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const l = d.length, n = ((l + 9 + 63) >> 6) << 6, p = new Uint8Array(n); p.set(d); p[l] = 0x80
  const dv = new DataView(p.buffer); dv.setUint32(n - 4, l * 8); dv.setUint32(n - 8, Math.floor(l / 0x20000000))
  const w = new Uint32Array(64), r = (x: number, k: number) => (x >>> k) | (x << (32 - k))
  for (let o = 0; o < n; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4)
    for (let i = 16; i < 64; i++) { const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0 }
    let [a, b, c, e0, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      h = g; g = f; f = e; e = (e0 + t1) | 0; e0 = c; c = b; b = a; a = (t1 + t2) | 0
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + e0) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0
  }
  const out = new Uint8Array(32), ov = new DataView(out.buffer); H.forEach((x, i) => ov.setUint32(i * 4, x >>> 0)); return out
}
/** RFC 3986 (AWS SigV4): 영숫자와 - _ . ~ 만 그대로 */
const enc = (v: string) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())

export async function presign(c: TrCfg, k: Keys, stereo: boolean, now = new Date()): Promise<string> {
  const host = `transcribestreaming.${c.region}.amazonaws.com:8443`, path = '/stream-transcription-websocket'
  const amz = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), date = amz.slice(0, 8), scope = `${date}/${c.region}/transcribe/aws4_request`
  const q: Record<string, string> = { 'language-code': c.language, 'media-encoding': 'pcm', 'sample-rate': String(c.sampleRate) }
  if (stereo) { q['enable-channel-identification'] = 'true'; q['number-of-channels'] = '2' }
  if (c.stability) { q['enable-partial-results-stabilization'] = 'true'; q['partial-results-stability'] = c.stability }
  if (c.vocabulary?.trim()) q['vocabulary-name'] = c.vocabulary.trim()
  Object.assign(q, { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${k.accessKeyId}/${scope}`, 'X-Amz-Date': amz, 'X-Amz-Expires': '300', 'X-Amz-SignedHeaders': 'host' })
  if (k.sessionToken) q['X-Amz-Security-Token'] = k.sessionToken
  const cq = Object.keys(q).sort().map((x) => enc(x) + '=' + enc(q[x])).join('&')
  const canonical = `GET\n${path}\n${cq}\nhost:${host}\n\nhost\n${hexOf(await sha256(new Uint8Array(0)))}`
  const toSign = `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${hexOf(await sha256(te.encode(canonical)))}`
  let s = await hmac(te.encode('AWS4' + k.secretKey), date); s = await hmac(s, c.region); s = await hmac(s, 'transcribe'); s = await hmac(s, 'aws4_request')
  return `wss://${host}${path}?${cq}&X-Amz-Signature=${hexOf(await hmac(s, toSign))}`
}

// ---------------- AWS 이벤트 스트림 ----------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crc32 = (b: Uint8Array, a = 0, e = b.length) => { let c = 0xffffffff; for (let i = a; i < e; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
/** [전체 길이 4][헤더 길이 4][프렐류드 CRC 4][헤더…][본문…][메시지 CRC 4] (빅 엔디언) */
export function audioEvent(pcm: Uint8Array): ArrayBuffer {
  const hs: number[] = []
  for (const [k, v] of [[':content-type', 'application/octet-stream'], [':event-type', 'AudioEvent'], [':message-type', 'event']]) {
    const n = te.encode(k), x = te.encode(v); hs.push(n.length, ...n, 7, (x.length >> 8) & 0xff, x.length & 0xff, ...x)
  }
  const total = 12 + hs.length + pcm.length + 4, b = new Uint8Array(total), dv = new DataView(b.buffer)
  dv.setUint32(0, total); dv.setUint32(4, hs.length); dv.setUint32(8, crc32(b, 0, 8)); b.set(hs, 12); b.set(pcm, 12 + hs.length); dv.setUint32(total - 4, crc32(b, 0, total - 4))
  return b.buffer
}
export function decode(buf: ArrayBuffer): { h: Record<string, string>; body: string } {
  const b = new Uint8Array(buf), dv = new DataView(buf), total = dv.getUint32(0), hl = dv.getUint32(4), end = 12 + hl, h: Record<string, string> = {}
  let p = 12; const td = new TextDecoder()
  while (p < end) {
    const nl = b[p++], name = td.decode(b.subarray(p, p + nl)); p += nl; const t = b[p++]
    if (t === 0 || t === 1) h[name] = String(t === 0)
    else if (t === 2) { h[name] = String(dv.getInt8(p)); p += 1 } else if (t === 3) { h[name] = String(dv.getInt16(p)); p += 2 } else if (t === 4) { h[name] = String(dv.getInt32(p)); p += 4 }
    else if (t === 5 || t === 8) { p += 8; h[name] = '(long)' } else if (t === 6 || t === 7) { const vl = dv.getUint16(p); p += 2; h[name] = t === 7 ? td.decode(b.subarray(p, p + vl)) : '(bytes)'; p += vl }
    else if (t === 9) { p += 16; h[name] = '(uuid)' } else throw new Error('헤더 형식 ' + t)
  }
  return { h, body: td.decode(b.subarray(end, total - 4)) }
}
export const errMsg = (body: string) => { try { const j = JSON.parse(body); return j.Message || j.message || body } catch { return body } }

/** 연결을 연다. 키가 없으면 오류. */
export async function open(stereo: boolean): Promise<{ ws: WebSocket; c: TrCfg }> {
  const c = cfg(), k = keys(); if (!k) throw new Error('AWS 키가 없습니다. 통합 어드민 > 시스템 > 엔진 연동 설정에서 이 탭에 키를 넣으세요')
  const ws = new WebSocket(await presign(c, k, stereo)); ws.binaryType = 'arraybuffer'
  return { ws, c }
}

/** 연결 시험: 서명 주소로 접속 → 무음 1초(2채널 · 100ms × 10) → 끝 신호 → 닫힘까지. */
export async function probe() {
  const steps: any[] = [], t0 = performance.now()
  try {
    const { ws, c } = await open(true); let events = 0, err = ''
    const opened = await new Promise<boolean>((res) => { ws.onopen = () => res(true); ws.onerror = () => res(false); setTimeout(() => res(false), 8000) })
    const tOpen = Math.round(performance.now() - t0)
    if (!opened) { steps.push({ name: 'Transcribe 접속 (' + c.region + ')', ok: false, detail: '접속 실패 (키·권한·리전·네트워크 확인)', ms: tOpen }); return { ok: false, steps } }
    steps.push({ name: 'Transcribe 접속 (' + c.region + ')', ok: true, detail: 'wss://transcribestreaming.' + c.region + '.amazonaws.com:8443 (SigV4 서명 주소)', ms: tOpen })
    const t1 = performance.now()
    const closed = new Promise<string>((res) => {
      ws.onmessage = (e) => { const m = decode(e.data); if (m.h[':message-type'] === 'exception') err = (m.h[':exception-type'] || '오류') + ' · ' + errMsg(m.body); else events++ }
      ws.onclose = (e) => res('닫힘 ' + e.code); setTimeout(() => res('응답 대기 시간 초과'), 15000)
    })
    const silent = new Uint8Array(c.sampleRate * 2 * 2 / 10)
    for (let i = 0; i < 10; i++) ws.send(audioEvent(silent))
    ws.send(audioEvent(new Uint8Array(0)))
    const d = await closed
    steps.push({ name: '무음 1초 전송 → 응답', ok: !err, detail: err || `2채널 ${c.sampleRate}Hz · 응답 이벤트 ${events}개 · ${d}`, ms: Math.round(performance.now() - t1) })
    return { ok: !err, steps }
  } catch (e: any) { steps.push({ name: 'Transcribe 서명·접속', ok: false, detail: e.message, ms: Math.round(performance.now() - t0) }); return { ok: false, steps } }
}
