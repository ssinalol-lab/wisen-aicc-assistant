// 시험용 가짜 STT (STT 서버 WebSocket 가이드 v2.0.3 형식): CALLSTART → 음성 패킷 → TEXT → CALLEND
import { WebSocketServer } from 'ws'
const wss = new WebSocketServer({ port: 18800, path: '/stt/stream' })
const SCRIPT = { TX: ['감사합니다 이지웰 고객센터 상담사 김하늘입니다', '확인해 드리겠습니다 본인 확인을 위해 성함과 생년월일 말씀 부탁드립니다', '주문완료 후 2영업일이 지나셨으니 14일 이내에 출고지연 보상 신청이 가능합니다'],
  RX: ['주문한 지 4일 됐는데 아직 출고가 안 됐어요 보상 받을 수 있나요', '홍길동이고요 850312입니다', '네 그럼 제가 직접 신청할게요'] }
wss.on('connection', (ws) => {
  let st = null, bytes = 0, seq = 0, last = 0, pk = 0, bad = 0
  const text = (t, end, s, e) => ws.send(JSON.stringify({ uid: st.uid, direction: st.direction, responseType: 'TEXT', transcripts: [{ text: t, endPoint: end, startTime: s, endTime: e, ...(end ? { words: t.split(' ').map((w) => ({ word: w, startTime: s, endTime: e, confidence: '0.92' })) } : {}) }] }))
  ws.on('message', (m, bin) => {
    if (!bin) { const j = JSON.parse(m.toString())
      if (j.requestType === 'CALLSTART') { st = j; console.log('CALLSTART', JSON.stringify(j)); ws.send(JSON.stringify({ responseType: 'CALLSTART', ...j, requestType: undefined, result: true })) }
      if (j.requestType === 'CALLEND') { console.log('CALLEND', j.direction, 'packets', pk, 'bad', bad); setTimeout(() => { if (bytes / 16000 - last > 0.5) text(SCRIPT[st.direction][seq % 3], true, last, +(bytes / 16000).toFixed(2)); ws.send(JSON.stringify({ responseType: 'CALLEND', uid: j.uid, direction: j.direction, result: true })) }, 200) }
      return }
    if (m.subarray(0, 3).toString() !== 'PVO') bad++
    const n = parseInt(m.subarray(3, 7).toString(), 10); const meta = JSON.parse(m.subarray(7, 7 + n).toString()); const pcm = m.length - 7 - n
    if (pcm !== meta.payloadSize) bad++
    pk++; bytes += pcm; const sec = bytes / 16000 // 8kHz 16-bit
    const off = st.direction === 'RX' ? 1 : 0
    if (sec - last >= 2 && sec > off) { const t = SCRIPT[st.direction][seq % 3]; const s0 = last, e0 = +sec.toFixed(2); setTimeout(() => text(t, true, s0, e0), 120); seq++; last = sec }
    else if (pk % 3 === 0) text(SCRIPT[st.direction][seq % 3].split(' ').slice(0, 2).join(' '), false, last, +sec.toFixed(2))
  })
})
console.log('mock stt on 18800')
