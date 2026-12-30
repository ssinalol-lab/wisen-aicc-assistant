// 단독 HTML 의 계산과 서버의 계산이 같은지 비교한다.
// 사용: node tools/check-parity.mjs 데이터.json.gz [서버 주소]   (서버는 모의 데이터로 켜져 있어야 한다)
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const root = fileURLToPath(new URL('../frontend/', import.meta.url)), { transformSync } = createRequire(createRequire(root).resolve('vite'))('esbuild')
const js = transformSync(readFileSync(root + 'src/offline/server.ts', 'utf8'), { loader: 'ts', format: 'esm' }).code
const { create } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
const base = (process.argv[3] ?? 'http://localhost:8090') + '/api/cc', data = JSON.parse(gunzipSync(readFileSync(process.argv[2]))); let t = 0, cookie = '', bad = 0, n = 0
const off = create(data, () => t)
const srv = async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', cookie }, body: b && JSON.stringify(b) }); cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie; return r.json() }
const diff = (a, b, path = '') => { if (a == null && b == null) return []; if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)) ? [] : [`${path}: 서버 ${a} / 단독 ${b}`]; if (typeof a === 'object' && a && typeof b === 'object' && b) return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => diff(a[k], b[k], path + '.' + k)); return a === b ? [] : [`${path}: 서버 ${JSON.stringify(a)} / 단독 ${JSON.stringify(b)}`] }
const check = (name, a, b) => { n++; const d = diff(a, b); if (d.length) { bad++; console.log(`✗ ${name} (${d.length}곳)\n   ` + d.slice(0, 4).join('\n   ')) } }
const day = k => { const d = new Date(data.today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10) }, sec = s => +s.slice(11, 13) * 3600 + +s.slice(14, 16) * 60 + +(s.slice(17, 19) || 0)
const extra = [['year', 'quarter', 'month'], ['week'], ['min30'], ['min15'], ['center', 'team'], ['dnis', 'method']].map((rows, i) => ({ id: 'dim-' + rows, spec: { rows, series: null, metrics: ['offered', 'sl', 'waitMax', 'fcr', ...(i < 3 || i === 4 ? ['occupancy'] : [])], filters: i % 2 ? { queue: ['Q01', 'Q06'] } : {} } }))
for (const who of ['admin', 'partner']) {
  await srv('POST', '/login', { id: who }); await off.handle('POST', '/login', { id: who })
  for (const r of [...data.catalog.standard, ...extra]) { const s = r.spec, q = { from: day(-14), to: day(-1), dims: [...s.rows, ...(s.series ? [s.series] : [])], metrics: s.metrics, filters: s.filters, compare: 'prev', slSec: 20, reHours: 48 }; check(`${who} ${r.id}`, await srv('POST', '/query', q), await off.handle('POST', '/query', q)) }
  const live = await srv('GET', '/live'); t = sec(live.at); const mine = await off.handle('GET', '/live')
  for (const k of ['total', 'queues', 'agents', 'hours', 'health', 'concurrent', 'servers']) check(`${who} live.${k}`, k === 'health' ? live[k].map(h => h.status) : k === 'servers' ? live[k].map(({ at, ...x }) => x) : live[k], k === 'health' ? mine[k].map(h => h.status) : k === 'servers' ? mine[k].map(({ at, ...x }) => x) : mine[k])
  const s = { from: day(-7), to: day(-1), page: 1, size: 50, sort: 'time', queues: ['Q04', 'Q06'], outcomes: ['QUEUE_ABANDON'], minWait: 20 }, a = await srv('POST', '/contacts', s), b = await off.handle('POST', '/contacts', s); check(`${who} 통화이력 건수`, a.total, b.total)
  for (const k of data.opsSchema.filter(k => !['batchlog', 'check', 'msg', 'wallkey'].includes(k.key))) { const strip = l => Array.isArray(l) ? l.map(({ _by, _at, ...d }) => d) : 'x', o = await off.handle('GET', '/ops/' + k.key).catch(() => null); check(`${who} 운영 ${k.key}`, strip(await srv('GET', '/ops/' + k.key)), strip(o)) }
  if (who === 'admin') for (const by of ['day', 'month', 'quarter', 'year', 'dow', 'queue']) { const p = `/legacy?from=2024-03-05&to=2026-08-20&by=${by}&queues=${encodeURIComponent(data.legacy.queues[1])}`; check(`기존 통계 ${by}`, await srv('GET', p), await off.handle('GET', p)) }
  const pick = x => x.rows.map(({ contact_id, initiated_at, customer_disp, queue_sec }) => ({ contact_id, initiated_at: initiated_at.slice(0, 16), customer_disp, queue_sec })).sort((x, y) => x.contact_id < y.contact_id ? -1 : 1); check(`${who} 통화이력 내용`, pick(a), pick(b))
}
console.log(bad ? `${n}개 중 ${bad}개가 다릅니다` : `${n}개 모두 같습니다`); process.exit(bad ? 1 : 0)
