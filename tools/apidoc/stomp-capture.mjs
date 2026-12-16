// 시나리오 한 통화를 즉시 재생·종료하며 /topic/call/{id} 이벤트를 type 별 첫 예시로 모은다. node stomp-capture.mjs [base] > events.json
import { Client } from '../../frontend/node_modules/@stomp/stompjs/esm6/index.js'
const base = process.argv[2] || 'http://localhost:8080', H = { 'Content-Type': 'application/json', 'X-User-Id': 'A1021' }
const post = (p, b) => fetch(base + '/api/v1' + p, { method: 'POST', headers: H, body: JSON.stringify(b ?? {}) }).then((r) => r.json())
const snap = await post('/calls', { scenarioId: 'S03' }), id = snap.callId, seen = {}
const c = new Client({ brokerURL: base.replace('http', 'ws') + '/ws', reconnectDelay: 0 })
await new Promise((ok) => { c.onConnect = ok; c.activate() })
c.subscribe('/topic/call/' + id, (m) => { const e = JSON.parse(m.body); if (!seen[e.type] || (e.type === 'analysis' && m.body.length > JSON.stringify(seen.analysis).length)) seen[e.type] = e })
await post(`/calls/${id}:play`, { speed: 0 })
for (let i = 0; i < 40 && !seen.summary_draft; i++) await new Promise((r) => setTimeout(r, 500))
if (!seen.call_ended) await post(`/calls/${id}:end`)
await new Promise((r) => setTimeout(r, 3000))
const fd = new FormData(); fd.append('file', new Blob([(await import('fs')).readFileSync(process.argv[3] || '/tmp/rec/call_stereo.wav')]), 'call.wav'); fd.append('speed', '4')
const s2 = await post('/calls', { scenarioId: 'S01' })
c.subscribe('/topic/call/' + s2.callId, (m) => { const e = JSON.parse(m.body); if (['recording', 'partial', 'notice'].includes(e.type) && !seen[e.type]) seen[e.type] = e })
await fetch(`${base}/api/v1/calls/${s2.callId}/recording`, { method: 'POST', headers: { 'X-User-Id': 'A1021' }, body: fd })
await new Promise((r) => setTimeout(r, 4000))
console.log(JSON.stringify({ callId: id, events: seen }, null, 1)); c.deactivate(); process.exit(0)
