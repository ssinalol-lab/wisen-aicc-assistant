import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { addToBoard, ExportMenu, FilterBar } from '../controls'
import { useApp } from '../lib'
import ReportView from '../ReportView'
import type { Spec } from '../types'

export default function Stats() {
  const { boot, can, toast } = useApp(), { id = 'call-day' } = useParams(), nav = useNavigate(), r = boot.catalog.standard.find(s => s.id === id) ?? boot.catalog.standard[0], [spec, set] = useState<Spec>(r.spec)
  useEffect(() => { set(s => ({ ...r.spec, filters: { ...r.spec.filters, center: s.filters.center ?? [] } })) }, [r.id])
  const cur = spec.metrics.join() === r.spec.metrics.join() ? spec : r.spec, time = boot.catalog.dims.find(d => d.key === cur.rows[0])?.time && ['day', 'week', 'month', 'quarter', 'year'].includes(cur.rows[0])
  return <section className="card"><div className="phead"><div><h2 className="big">{r.name}</h2><p className="note">{r.desc}</p></div><div className="acts"><ExportMenu spec={cur} title={r.name} />{can('stats') && <button type="button" onClick={() => addToBoard(r.name, cur).then(() => toast('내 대시보드에 담았습니다.'), e => toast(e.message, true))}>내 대시보드에 담기</button>}{can('report') && <button type="button" className="pri" onClick={() => nav('/report', { state: { name: r.name + ' 복사본', spec: cur } })}>복사해서 고치기</button>}</div></div>
    <FilterBar spec={cur} onChange={p => set({ ...cur, ...p })}>{time && <div className="seg">{[['day', '일'], ['week', '주'], ['month', '월'], ['quarter', '분기'], ['dow', '요일']].map(d => <button key={d[0]} type="button" aria-pressed={cur.rows[0] === d[0]} onClick={() => set({ ...cur, rows: [d[0]] })}>{d[1]}</button>)}</div>}</FilterBar>
    <ReportView key={r.id} spec={cur} /></section>
}
