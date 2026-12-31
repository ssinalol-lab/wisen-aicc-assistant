import type { Widget } from '../types'

/** 새 화면의 시작 모양. 칸은 [종류, 가로, 세로, 너비, 높이]이고 화면 전체를 1로 본다. 'm:'은 지표, 's:'는 표준 보고서 */
export type Layout = { name: string; hint: string; boxes: [string, number, number, number, number][] }
const HEAD: Layout['boxes'] = [['text', 0, 0, .6, .11], ['clock', .6, 0, .4, .11]]
export const LAYOUTS: Layout[] = [
  { name: '종합', hint: '숫자 4개와 표', boxes: [...HEAD, ...['m:waiting', 'm:available', 'm:sl', 'm:ansRate'].map((k, i) => [k, i * .25, .11, .25, .28] as Layout['boxes'][0]), ['queues', 0, .39, .62, .61], ['states', .62, .39, .38, .26], ['alarms', .62, .65, .38, .35]] },
  { name: '추이', hint: '그래프 중심', boxes: [...HEAD, ['chart', 0, .11, .62, .5], ['gauge', .62, .11, .38, .5], ['s:call-hour', 0, .61, .5, .39], ['s:sl-queue', .5, .61, .5, .39]] },
  { name: '상담사', hint: '상담사마다 한 칸', boxes: [...HEAD, ['states', 0, .11, 1, .22], ['agents', 0, .33, 1, .67]] },
  { name: '크게 보기', hint: '멀리서도 보이는 숫자', boxes: [['m:waiting', 0, 0, .5, .5], ['m:available', .5, 0, .5, .5], ['m:sl', 0, .5, .5, .5], ['m:abdRate', .5, .5, .5, .5]] },
]
export function layout(l: Layout, cols: number, rows: number, make: (d: { t: string; k: string }) => Omit<Widget, 'x' | 'y'>): Widget[] {
  return l.boxes.map(([k, x, y, w, h]) => { const X = Math.round(x * cols), Y = Math.round(y * rows), [t, key] = k.includes(':') ? k.split(':') : ['w', k]; return { ...make({ t, k: key }), ...(k === 'text' ? { text: '고객센터 현황' } : {}), x: X, y: Y, w: Math.round((x + w) * cols) - X, h: Math.round((y + h) * rows) - Y } })
}
const hit = (a: Widget, b: Widget) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** 겹친 위젯을 떼어 위로 당긴 뒤, 남은 빈칸은 옆과 아래로 늘려 채운다. 자리가 모자라면 모두 같은 비율로 낮춘다 */
export function tidy(list: Widget[], cols: number, rows: number): Widget[] {
  const sort = [...list].sort((a, b) => a.y - b.y || a.x - b.x)
  for (let k = 1; k > .1; k -= .1) {
    const done: Widget[] = []
    for (const s of sort) { const h = Math.max(1, Math.round(s.h * k)); let best: Widget | null = null; for (let y = 0; !best && y <= rows - h; y++) { const w = { ...s, h, y }; if (!done.some(o => hit(w, o))) best = w } if (!best) for (let y = 0; !best && y <= rows - h; y++) for (let x = 0; !best && x <= cols - s.w; x++) { const w = { ...s, h, x, y }; if (!done.some(o => hit(w, o))) best = w } if (!best) break; done.push(best) }
    if (done.length < sort.length) continue
    const grow = (key: 'w' | 'h' | 'x', skip: string[]) => { for (const w of done) { if (skip.includes(w.type)) continue; for (;;) { const n = key === 'x' ? { ...w, x: w.x - 1, w: w.w + 1 } : { ...w, [key]: w[key] + 1 }; if (n.x < 0 || n.x + n.w > cols || n.y + n.h > rows || done.some(o => o !== w && hit(n, o))) break; Object.assign(w, n) } } }
    grow('w', []); grow('x', []); grow('h', ['text', 'clock']); return list.map(w => done.find(d => d.id === w.id)!)
  }
  return list
}
