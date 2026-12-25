import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Me } from '../../lib/types'
import { HeadActions } from '../../components/Ui'
import { HIc, Ic } from '../../components/Ic'

/** 공지·뉴스 관리: 상담 화면의 공지 바에 흐른다. 팀장은 자기 팀 공지만, 관리자는 전체 공지도. */
const toLocal = (v?: string | null) => { if (!v) return ''; const d = new Date(v); const z = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}` }
const toIso = (v: string) => (v ? new Date(v).toISOString() : null)
const fmt = (v?: string | null) => (v ? new Date(v).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
export function noticeState(n: any) { const now = Date.now(); return n.startsAt && Date.parse(n.startsAt) > now ? ['w', '예정'] : n.endsAt && Date.parse(n.endsAt) <= now ? ['', '종료'] : ['g', '게시 중'] }

export default function Notices({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: list } = useQuery({ queryKey: ['admin-notices'], queryFn: () => api<any[]>('/admin/notices') })
  const { data: accounts } = useQuery({ queryKey: ['accounts'], queryFn: () => api<Me[]>('/accounts') })
  const [edit, setEdit] = useState<any>(null), [msg, setMsg] = useState('')
  const lead = me.role === 'lead'
  const teams = [...new Set((accounts || []).filter((a) => a.role === 'agent' || a.role === 'lead').map((a) => a.team))]
  const blank = () => ({ title: '', body: '', urgent: false, team: lead ? me.team : '', startsAt: toLocal(new Date().toISOString()), endsAt: toLocal(new Date(Date.now() + 7 * 864e5).toISOString()) })
  const save = async () => {
    try {
      await api(edit.id ? `/admin/notices/${edit.id}` : '/admin/notices', { method: edit.id ? 'PUT' : 'POST', json: { title: edit.title, body: edit.body, urgent: edit.urgent, team: edit.team || null, startsAt: toIso(edit.startsAt), endsAt: toIso(edit.endsAt) } })
      setMsg('저장했습니다. 상담 화면 공지 바에 바로 보입니다'); setEdit(null); qc.invalidateQueries({ queryKey: ['admin-notices'] }); qc.invalidateQueries({ queryKey: ['notices'] })
    } catch (e: any) { setMsg(e.message) }
  }
  const [sure, setSure] = useState(false)
  const del = async () => { setSure(false); try { await api(`/admin/notices/${edit.id}`, { method: 'DELETE' }); setMsg('삭제했습니다'); setEdit(null); qc.invalidateQueries({ queryKey: ['admin-notices'] }); qc.invalidateQueries({ queryKey: ['notices'] }) } catch (e: any) { setMsg(e.message) } }
  const rows = list || []
  return <>
    <HeadActions><span className="badge p">{rows.length}건</span><button onClick={() => { setEdit(blank()); setMsg('') }}><Ic n="plus" />공지 등록</button></HeadActions>
    <div className="page ntcP">
      <div className="card">
        <h2 className="c-none"><HIc n="msg" />공지 · 뉴스 <span className="sub">상담 화면의 "공지 · 뉴스" 카드에 한 줄로 흐릅니다{lead ? ' · 팀장은 우리 팀 공지만 등록합니다' : ''}</span></h2>
        <div className="tw"><table className="lt"><thead><tr><th style={{ width: 70 }}>상태</th><th>제목 · 내용</th><th style={{ width: 120 }}>대상</th><th style={{ width: 190 }}>기간</th><th style={{ width: 90 }}>등록</th></tr></thead>
          <tbody>{rows.map((n) => { const [c, t] = noticeState(n); return <tr key={n.id} data-click className={edit?.id === n.id ? 'sel' : ''} onClick={() => { setEdit({ ...n, team: n.team || '', startsAt: toLocal(n.startsAt), endsAt: toLocal(n.endsAt) }); setMsg('') }}>
            <td><span className={'badge ' + c}>{t}</span></td>
            <td>{n.urgent && <span className="badge b" style={{ marginRight: 6 }}>긴급</span>}<b>{n.title}</b><div className="mute" style={{ fontSize: 12.5, whiteSpace: 'pre-line' }}>{n.body}</div></td>
            <td>{n.team || '전체'}</td><td className="mute" style={{ fontSize: 12.5 }}>{fmt(n.startsAt)} ~ {fmt(n.endsAt)}</td><td className="mute" style={{ fontSize: 12.5 }}>{n.authorName}</td></tr> })}
            {!rows.length && <tr><td colSpan={5} className="empty">등록된 공지가 없습니다</td></tr>}</tbody></table></div>
        {msg && <p className="note">{msg}</p>}
      </div>
      {edit && <div className="card ntcE">
        <h2><HIc n="file" />{edit.id ? '공지 수정' : '공지 등록'}{edit.id && edit.editable === false && <span className="sub">다른 팀이나 전체 공지는 볼 수만 있습니다</span>}</h2>
        <fieldset disabled={edit.id && edit.editable === false} className="ntcF">
          <label>제목</label><input type="text" value={edit.title} maxLength={120} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
          <label>내용</label><textarea rows={5} value={edit.body} maxLength={4000} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          <label className="ck"><input type="checkbox" checked={!!edit.urgent} onChange={(e) => setEdit({ ...edit, urgent: e.target.checked })} /> 긴급 공지 (빨간색으로 맨 앞에, 숨긴 카드에도 알림)</label>
          <label>대상 팀</label>
          <select value={edit.team || ''} disabled={lead} onChange={(e) => setEdit({ ...edit, team: e.target.value })}><option value="">전체</option>{teams.map((t) => <option key={t} value={t}>{t}</option>)}</select>
          <div className="row2"><div><label>시작</label><input type="datetime-local" value={edit.startsAt} onChange={(e) => setEdit({ ...edit, startsAt: e.target.value })} /></div>
            <div><label>끝</label><input type="datetime-local" value={edit.endsAt} onChange={(e) => setEdit({ ...edit, endsAt: e.target.value })} /></div></div>
        </fieldset>
        <div className="row">{(!edit.id || edit.editable !== false) && <button className="pri" onClick={save}>저장</button>}{edit.id && edit.editable !== false && (sure ? <><span className="mute" style={{ alignSelf: 'center' }}>이 공지를 지울까요?</span><button className="bad" onClick={del}>삭제 확인</button><button onClick={() => setSure(false)}>취소</button></> : <button className="bad" onClick={() => setSure(true)}>삭제</button>)}<button onClick={() => setEdit(null)}>닫기</button></div>
      </div>}
    </div>
  </>
}
