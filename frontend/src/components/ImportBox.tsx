import { Ic } from './Ic'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { currentUserId, api } from '../lib/api'

// IF-14 파일 반영: 미리보기(신규·변경·동일) → 반영하고 학습
export default function ImportBox({ kind }: { kind: 'kms' | 'types' }) {
  const qc = useQueryClient()
  const [pv, setPv] = useState<any>(null), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const pick = async (f?: File) => {
    if (!f) return
    const fd = new FormData(); fd.append('kind', kind); fd.append('file', f)
    const res = await fetch('/api/v1/import:preview', { method: 'POST', body: fd, headers: { 'X-User-Id': currentUserId() } })
    const j = await res.json(); if (!res.ok) { setMsg(j.message); return }
    setPv(j); setMsg('')
  }
  const apply = async () => {
    setBusy(true)
    try { const r = await api(`/import/${pv.id}:apply`, { method: 'POST' }); setMsg(`${r.applied}건 반영 · 조각 ${r.index.chunks}개로 재학습`); setPv(null); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => { setSlot(document.getElementById('pv-slot')) }, [])
  const label = (x: any) => kind === 'kms' ? `${x.n ? '#' + x.n + ' ' : ''}${x.t}` : `${x.c} ${x.l}>${x.m}>${x.s}`
  const wrap = (n: React.ReactNode) => (slot ? createPortal(n, slot) : n)
  return <>
    <label className="filebtn">
      <Ic n="upload" />파일 추가·갱신<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
    </label>
    {(pv || msg) && wrap(<>{pv && <div className="pv2"><span className="fi">{(pv.fileName.split('.').pop() || '').toUpperCase()}</span>
      <div className="pt"><b>{pv.fileName} 미리보기</b><div className="cnt"><span className="badge g">신규 {pv.add.length}</span><span className="badge p">변경 {pv.chg.length}</span><span className="badge">동일 {pv.same}</span></div>
        <details><summary>바뀌는 항목 보기</summary><ul>{[...pv.add.map((x: any) => <li key={'a' + label(x)} className="g">신규 {label(x)}</li>), ...pv.chg.map((x: any) => <li key={'c' + label(x)} className="w">변경 {label(x)}</li>)].slice(0, 200)}
          {!pv.add.length && !pv.chg.length && <li className="mute">바뀌는 내용이 없습니다.</li>}</ul></details></div>
      <button onClick={() => setPv(null)}>취소</button><button className="pri" disabled={busy || !(pv.add.length + pv.chg.length)} onClick={apply}>신규 + 변경 반영</button></div>}
      {msg && <div className="flash">{msg}</div>}</>)}
  </>
}
