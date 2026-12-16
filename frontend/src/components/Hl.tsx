// 업무용어 밑줄, 마스킹 표시, 검색어 강조
export function Utter({ t, terms }: { t: string; terms?: string[] }) {
  const parts: (string | JSX.Element)[] = []
  const words = (terms || []).filter(Boolean).sort((a, b) => b.length - a.length)
  const re = new RegExp(`(\\d{2}\\*{4}|01\\d-\\*{4}-\\d{4}|[A-Z]\\d{2}\\*{3}${words.length ? '|' + words.map(esc).join('|') : ''})`, 'gi')
  let last = 0, k = 0
  for (const m of t.matchAll(re)) {
    if (m.index! > last) parts.push(t.slice(last, m.index))
    const w = m[0]
    parts.push(/\*/.test(w) ? <span key={k++} className="pii">{w}</span> : <u key={k++}>{w}</u>)
    last = m.index! + w.length
  }
  parts.push(t.slice(last))
  return <>{parts}</>
}

export function Mark({ s, words }: { s: string; words: string[] }) {
  const ws = words.filter((w) => w.length > 1).sort((a, b) => b.length - a.length).slice(0, 40)
  if (!ws.length) return <>{s}</>
  const re = new RegExp(`(${ws.map(esc).join('|')})`, 'gi')
  return <>{s.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
import type { JSX } from 'react'
