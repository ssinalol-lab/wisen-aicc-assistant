import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** 페이지 머리글 오른쪽(App 의 #pha)에 버튼을 넣는다. 머리글이 없으면 그 자리에 그린다. */
export function HeadActions({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null), [none, setNone] = useState(false)
  useEffect(() => { const t = document.getElementById('pha'); if (t) setEl(t); else setNone(true) }, [])
  if (el) return createPortal(children, el)
  return none ? <div className="phead"><span className="sp" />{children}</div> : null
}

/** 숫자 타일 줄. [이름, 값, 보조 글, 색] */
export function Stats({ items }: { items: [string, ReactNode, ReactNode?, string?][] }) {
  return <div className="stat4">{items.map(([l, v, s, c]) => <div key={l}><i style={{ background: c || 'var(--co)' }} /><span>{l}</span><b>{v}{s ? <small>{s}</small> : null}</b></div>)}</div>
}

export function Av({ name, size }: { name?: string; size?: number }) {
  return <span className="pav" style={size ? { width: size, height: size } : undefined}>{(name || '·')[0]}</span>
}

/** 알약 모양 필터 */
export function Chips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return <div className="chips" role="group">{options.map(([k, n]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{n}</button>)}</div>
}
