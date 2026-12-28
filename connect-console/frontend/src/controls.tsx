import { useEffect, useRef, useState } from 'react'
import { FRAMED, get, OFFLINE, post, download } from './api'
import { PRESETS, presetName, range, toQuery, useApp } from './lib'
import type { Spec } from './types'

export function Period({ spec, onChange }: { spec: Spec; onChange(p: Partial<Spec>): void }) {
  const { boot } = useApp(), [a, b] = range(spec, boot.today), custom = !!(spec.from && spec.to)
  return <div className="period"><select aria-label="기간" value={custom ? 'custom' : spec.preset ?? 'today'} onChange={e => onChange(e.target.value === 'custom' ? { from: a, to: b, preset: undefined } : { preset: e.target.value, from: undefined, to: undefined })}>{PRESETS.map(p => <option key={p[0]} value={p[0]}>{p[1]}</option>)}<option value="custom">직접 고르기</option></select>
    {custom ? <><input type="date" aria-label="시작일" value={a} max={b} onChange={e => e.target.value && onChange({ from: e.target.value, to: b })} />~<input type="date" aria-label="종료일" value={b} min={a} onChange={e => e.target.value && onChange({ from: a, to: e.target.value })} /></> : <span className="rangeT">{a === b ? a : `${a} ~ ${b}`}</span>}</div>
}
export type Opt = { value: string; label: string; group?: string }
export function useOptions(dim: string): Opt[] {
  const { boot } = useApp(), [ext, set] = useState<string[]>([]), L = boot.catalog.labels, remote = ['team', 'ctype', 'ivrStage', 'dnis'].includes(dim)
  useEffect(() => { if (remote) get<string[]>('/values/' + dim).then(set, () => set([])) }, [dim])
  if (dim === 'center') return boot.centers.map(c => ({ value: c.id, label: c.name }))
  if (dim === 'queue') return boot.queues.map(c => ({ value: c.id, label: c.name }))
  if (dim === 'xferTo' || dim === 'xferCenter') return [...(dim === 'xferTo' ? boot.queues : boot.centers).map(c => ({ value: c.id, label: c.name })), { value: 'EXT', label: L[dim].EXT }]
  if (dim === 'agent') return boot.agents.map(c => ({ value: c.id, label: c.name, group: c.team }))
  if (dim === 'hour') return Array.from({ length: 24 }, (_, i) => ({ value: String(i), label: `${String(i).padStart(2, '0')}시` }))
  return remote ? ext.map(v => ({ value: v, label: v })) : Object.entries(L[dim] ?? {}).map(([value, label]) => ({ value, label }))
}
/** 여러 개 고르는 필터. 아무것도 안 고르면 전체 */
export function Multi({ name, dim, value, onChange, onRemove }: { name: string; dim: string; value: string[]; onChange(v: string[]): void; onRemove?(): void }) {
  const opts = useOptions(dim), [open, set] = useState(false), [q, setQ] = useState(''), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const f = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) set(false) }; addEventListener('mousedown', f); return () => removeEventListener('mousedown', f) }, [])
  const label = (v: string) => opts.find(o => o.value === v)?.label ?? v, text = !value.length ? '전체' : value.length === 1 ? label(value[0]) : `${label(value[0])} 외 ${value.length - 1}`
  return <div className="multi" ref={ref} onKeyDown={e => e.key === 'Escape' && set(false)}><button type="button" className={value.length ? 'on' : ''} aria-expanded={open} onClick={() => set(!open)}>{name}<b>{text}</b></button>{onRemove && <button type="button" className="x" aria-label={name + ' 필터 빼기'} onClick={onRemove}>×</button>}
    {open && <div className="mpop">{opts.length > 10 && <input type="search" autoFocus placeholder="찾기" value={q} onChange={e => setQ(e.target.value)} />}<div className="mlist">{opts.filter(o => (o.label + (o.group ?? '')).includes(q)).map(o => <label key={o.value}><input type="checkbox" checked={value.includes(o.value)} onChange={() => onChange(value.includes(o.value) ? value.filter(v => v !== o.value) : [...value, o.value])} />{o.label}{o.group && <small>{o.group}</small>}</label>)}</div>{value.length > 0 && <button type="button" className="ghost sm" onClick={() => onChange([])}>모두 풀기</button>}</div>}</div>
}
/** 통계 화면 위 한 줄: 기간 → 센터 → 상담그룹 → 비교 → 산식 기준 */
export function FilterBar({ spec, onChange, dims = ['center', 'queue'], children }: { spec: Spec; onChange(p: Partial<Spec>): void; dims?: string[]; children?: React.ReactNode }) {
  const { boot } = useApp()
  return <div className="filters"><Period spec={spec} onChange={onChange} />{dims.filter(d => d !== 'center' || boot.centers.length > 1).map(d => <Multi key={d} dim={d} name={boot.catalog.dims.find(x => x.key === d)!.name} value={spec.filters[d] ?? []} onChange={v => onChange({ filters: { ...spec.filters, [d]: v } })} />)}
    <select aria-label="비교" value={spec.compare ?? ''} onChange={e => onChange({ compare: (e.target.value || null) as Spec['compare'] })}><option value="">비교 안 함</option><option value="prev">직전 기간과 비교</option><option value="year">작년 같은 기간과 비교</option></select>
    {spec.metrics.some(m => ['sl', 'ansInSl'].includes(m)) && <label className="inl">SL 기준<input type="number" min={5} max={600} value={spec.slSec ?? 30} onChange={e => onChange({ slSec: Math.max(1, +e.target.value || 30) })} />초</label>}
    {spec.metrics.some(m => ['fcr', 'reIn', 'reInRate'].includes(m)) && <label className="inl">재인입 기준<input type="number" min={1} max={720} value={spec.reHours ?? 24} onChange={e => onChange({ reHours: Math.max(1, +e.target.value || 24) })} />시간</label>}{children}</div>
}
export function ExportMenu({ spec, title }: { spec: Spec; title: string }) {
  const { boot, can, toast } = useApp(); if (!can('export')) return null
  const go = async (format: string) => { try { if (OFFLINE && format === 'xlsx') return toast('Excel 파일은 서버판에서 만들 수 있습니다. 여기서는 CSV를 써 주세요.'); await download(`/export?title=${encodeURIComponent(title)}&format=${format}${spec.sort ? `&sort=${spec.sort.by}&desc=${spec.sort.desc}` : ''}${spec.top ? `&top=${spec.top}` : ''}`, toQuery(spec, boot.today), `${title} ${presetName(spec)}.${format}`); toast(`${title} 파일을 내려받았습니다.`) } catch (e) { toast((e as Error).message, true) } }
  return <div className="exp"><button type="button" onClick={() => go('xlsx')}>Excel</button><button type="button" onClick={() => go('csv')}>CSV</button><button type="button" onClick={() => FRAMED ? toast('웹 미리보기에서는 인쇄할 수 없습니다. 받은 HTML 파일이나 서버판에서 써 주세요.', true) : print()}>PDF·인쇄</button></div>
}
export function Modal({ title, onClose, children, foot }: { title: string; onClose(): void; children: React.ReactNode; foot?: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null); useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className="modal" onCancel={e => { e.preventDefault(); onClose() }}><h2>{title}<button type="button" className="ghost" aria-label="닫기" onClick={onClose}>×</button></h2><div className="mbody">{children}</div>{foot && <footer>{foot}</footer>}</dialog>
}
export async function addToBoard(name: string, spec: Spec) { const b = await get<unknown[]>('/board'); await (await import('./api')).call('PUT', '/board', [...b, { id: 'w' + Date.now().toString(36), name, spec, w: 1 }]) }
export { post }
