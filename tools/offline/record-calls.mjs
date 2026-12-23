// 단독 HTML 데모용: 시나리오 × 응대 품질마다 통화를 4배속으로 재생해 STOMP 이벤트를 시각과 함께 녹화한다.
// node tools/offline/record-calls.mjs [base] > calls.json
import { Client } from '../../frontend/node_modules/@stomp/stompjs/esm6/index.js'
const base = process.argv[2] || 'http://localhost:8080', H = { 'Content-Type': 'application/json', 'X-User-Id': 'A1021' }
const req = (m, p, b) => fetch(base + '/api/v1' + p, { method: m, headers: H, body: b === undefined ? undefined : JSON.stringify(b) }).then((r) => r.json())
const VR = ['', 'noVerify', 'noGreet,noClose', 'noEmpathy', 'ban', 'pii', 'dropCond,vague', 'noGreet,noVerify,noEmpathy,ban,pii,dropCond,noClose']
const SPEED = 4, CONC = Number(process.env.CONC || 13) // 실제 AI 엔진으로 녹화할 때는 CONC=2 (동시 통화가 많으면 엔진 차단기가 열려 규칙 결과로 녹화된다)
const scenarios = await req('GET', '/scenarios')
const c = new Client({ brokerURL: base.replace('http', 'ws') + '/ws', reconnectDelay: 0 })
await new Promise((ok) => { c.onConnect = ok; c.activate() })
async function one(sc, vr) {
  const snap0 = await req('POST', '/calls', { scenarioId: sc, variants: vr ? vr.split(',') : [] }), id = snap0.callId, ev = []
  let t0 = 0, done = false, q1 = 0 // 규칙 QA 다음에 AI QA·감정 보완이 오므로 AI QA(또는 실패 표시)까지, 길어도 규칙 QA 뒤 8초까지 녹화
  const sub = c.subscribe('/topic/call/' + id, (m) => { const e = JSON.parse(m.body); ev.push([Date.now() - t0, e]); if (e.type === 'qa_result') { q1 = q1 || Date.now(); if (e.data?.engine === 'llm' || e.data?.aiFailed) done = true } })
  await new Promise((r) => setTimeout(r, 300)); t0 = Date.now()
  await req('POST', `/calls/${id}:play`, { speed: SPEED })
  for (let i = 0; i < 480 && !done && !(q1 && Date.now() - q1 > 8000); i++) await new Promise((r) => setTimeout(r, 250))
  await new Promise((r) => setTimeout(r, 1500)) // 종료 뒤 감정 흐름 보완(summary_draft) 까지
  await new Promise((r) => setTimeout(r, 800)); sub.unsubscribe()
  const ccap = await req('GET', `/calls/${id}/ccap-preview`)
  return { scenarioId: sc, variant: vr, speed: SPEED, snap0, events: ev, ccap }
}
const out = []
const jobs = scenarios.flatMap((s) => VR.map((v) => [s.id, v]))
for (let i = 0; i < jobs.length; i += CONC) {
  const r = await Promise.all(jobs.slice(i, i + CONC).map(([s, v]) => one(s, v)))
  out.push(...r); console.error('recorded', out.length, '/', jobs.length)
}
c.deactivate()
process.stdout.write(JSON.stringify(out))
