import { useState } from 'react'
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
  const label = (x: any) => kind === 'kms' ? `${x.n ? '#' + x.n + ' ' : ''}${x.t}` : `${x.c} ${x.l}>${x.m}>${x.s}`
  return <>
    <label className="badge" style={{ cursor: 'pointer', padding: '8px 12px', borderRadius: 8, color: 'var(--acc)' }}>
      파일 추가·갱신<input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
    </label>
    {pv && <div className="pv"><b>{pv.fileName}</b> 반영 미리보기
      <div className="cnt"><span className="g">신규 {pv.add.length}</span><span className="w">변경 {pv.chg.length}</span><span className="mute">동일 {pv.same}</span></div>
      <ul>{[...pv.add.map((x: any) => <li key={'a' + label(x)} className="g">신규 {label(x)}</li>), ...pv.chg.map((x: any) => <li key={'c' + label(x)} className="w">변경 {label(x)}</li>)].slice(0, 200)}
        {!pv.add.length && !pv.chg.length && <li className="mute">바뀌는 내용이 없습니다.</li>}</ul>
      <div className="row"><button className="pri" disabled={busy || !(pv.add.length + pv.chg.length)} onClick={apply}>반영하고 학습</button><button onClick={() => setPv(null)}>취소</button></div></div>}
    {msg && <p className="note">{msg}</p>}
  </>
}
