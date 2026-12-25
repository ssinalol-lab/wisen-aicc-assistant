import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import { Chips, HeadActions, Stats } from '../../components/Ui'
import { HIc, Ic } from '../../components/Ic'

const ST: Record<string, [string, string]> = { draft: ['w', '검토 대기'], approved: ['g', '승인'], rejected: ['', '반려'] }
const day = (v?: string | null) => (v ? String(v).slice(0, 10) : '-')

/** 신규 지식 후보: 자주 들어오는데 맞는 FAQ 가 없는 문의를 배치가 묶어 초안을 만들고, 관리자가 고쳐서 승인하면 지식으로 등록된다 */
export default function KmsCandidates() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['kms-cand'], queryFn: () => api<any>('/admin/kms-candidates') })
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types') })
  const [f, setF] = useState(''), [e, setE] = useState<any>(null), [msg, setMsg] = useState<any>(''), [busy, setBusy] = useState(false), [note, setNote] = useState<string | null>(null)
  const all: any[] = data?.items || [], rows = all.filter((x) => !f || x.status === f), n = (s: string) => all.filter((x) => x.status === s).length
  const refresh = () => { qc.invalidateQueries({ queryKey: ['kms-cand'] }); qc.invalidateQueries({ queryKey: ['kms'] }) }
  const act = async (fn: () => Promise<any>) => { setBusy(true); setMsg(''); try { await fn(); refresh() } catch (x: any) { setMsg(x.message) } finally { setBusy(false) } }
  const body = () => ({ title: e.title, answer: e.answer, code: e.code, kind: e.kind })
  const run = () => act(async () => { const r = await api<any>('/admin/kms-candidates/run', { method: 'POST', json: {} }); setMsg(`최근 통화 ${r.scanned}건에서 새 후보 ${r.created}건을 찾았습니다${r.known ? ` (이미 후보에 있는 문의 ${r.known}건 제외)` : ''}`) })
  const save = () => act(async () => { await api(`/admin/kms-candidates/${e.id}`, { method: 'PUT', json: body() }); setMsg('초안을 저장했습니다. 승인 전에는 추천에 쓰이지 않습니다') })
  const approve = () => act(async () => { const r = await api<any>(`/admin/kms-candidates/${e.id}/approve`, { method: 'POST', json: body() }); setE(null); setMsg(<>지식 #{r.kmsNo}으로 등록했습니다. 다음 상담부터 검색·추천에 쓰입니다. <Link to="/admin/kms">상담지식에서 보기 ›</Link></>) })
  const reject = () => act(async () => { await api(`/admin/kms-candidates/${e.id}/reject`, { method: 'POST', json: { note } }); setE(null); setNote(null); setMsg('반려했습니다. 같은 문의는 30일 동안 다시 뽑지 않습니다') })
  const pick = (x: any) => { setE({ ...x }); setNote(null); setMsg('') }
  const ro = e && e.status !== 'draft'
  return <>
    <HeadActions><span className="badge p">검토 대기 {n('draft')}건</span><button disabled={busy} onClick={run}><Ic n="search" />{busy ? '처리 중…' : '지금 찾기'}</button></HeadActions>
    <div className="page" style={{ paddingBottom: 0 }}><Stats items={[['검토 대기', n('draft'), '', '#f79009'], ['승인', n('approved'), '', '#08806d'], ['반려', n('rejected'), '', '#98a2b3']]} /></div>
    <Two id="kcand" def={860} min={480} max={1300}>
      <div className="card">
        <h2 className="c-none"><HIc n="book" />신규 지식 후보 <span className="sub">매일 새벽 3시 자동 · 최근 {data?.days ?? 30}일 비슷한 문의 {data?.minCalls ?? 5}건 이상</span><span className="r"><Chips value={f} onChange={setF} options={[['', '전체'], ['draft', '검토 대기'], ['approved', '승인'], ['rejected', '반려']]} /></span></h2>
        <div className="tw"><table className="lt"><thead><tr><th style={{ width: 84 }}>상태</th><th>질문 초안</th><th style={{ width: 170 }}>상담유형</th><th style={{ width: 64 }}>문의</th><th style={{ width: 92 }}>만든 날</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id} data-click className={e?.id === x.id ? 'sel' : ''} onClick={() => pick(x)}>
            <td><span className={'badge ' + ST[x.status][0]}>{ST[x.status][1]}</span></td><td><b>{x.title}</b>{x.kmsNo && <span className="mute"> · 지식 #{x.kmsNo}</span>}</td>
            <td className="mute" style={{ fontSize: 12.5 }}>{x.path || '-'}</td><td className="n">{x.callCount}건</td><td className="n">{day(x.createdAt)}</td></tr>)}
            {!rows.length && <tr><td colSpan={5} className="mute">후보가 없습니다. [지금 찾기]를 누르면 최근 통화에서 바로 찾습니다.</td></tr>}</tbody></table></div>
        <p className="note">자주 들어오는데 맞는 FAQ가 없는 문의를 묶어 초안을 만듭니다. 초안은 상담 화면에 나오지 않고, 관리자가 확인해 승인해야 지식으로 등록됩니다. AI 모델을 다시 학습하지 않습니다.</p>
      </div>
      <div className="rcol"><div className="card">
        <h2 className="c-vio"><HIc n="edit" />{ro ? '처리한 후보' : '검토'} {e && <span className="r">{e.madeBy === 'engine' ? 'sLLM 초안' : '규칙 초안'}</span>}</h2>
        {e ? <div className="form">
          <p className="note" style={{ marginTop: 0 }}>{e.reason}{e.refKms ? ` · 상담에 쓰인 지식 #${e.refKms}` : ''}</p>
          <label><span>질문</span><input type="text" disabled={ro} value={e.title} maxLength={300} onChange={(v) => setE({ ...e, title: v.target.value })} /></label>
          <label><span>답변</span><textarea rows={11} disabled={ro} value={e.answer} onChange={(v) => setE({ ...e, answer: v.target.value })} /></label>
          <div className="g2">
            <label><span>상담유형</span><select disabled={ro} value={e.code || ''} onChange={(v) => setE({ ...e, code: v.target.value })}>{(types || []).map((t) => <option key={t.code} value={t.code}>{t.large} › {t.middle} › {t.small}</option>)}</select></label>
            <label><span>구분</span><select disabled={ro} value={e.kind} onChange={(v) => setE({ ...e, kind: v.target.value })}><option value="faq">FAQ</option><option value="doc">업무지식</option></select></label>
          </div>
          <div><b style={{ fontSize: 13 }}>근거 통화</b> <span className="mute" style={{ fontSize: 12.5 }}>{e.callCount}건 중 최근 {e.calls.length}건</span>
            <ul className="kcL">{e.calls.map((c: any) => <li key={c.id}><Link to={`/qa/${c.id}`}>{c.title}</Link> <span className="mute">{c.date}</span></li>)}</ul></div>
          {!ro && (note === null ? <div className="row end"><button className="sm" disabled={busy} onClick={() => setNote('')}>반려</button><span style={{ flex: 1 }} /><button disabled={busy} onClick={save}>초안 저장</button><button className="pri" disabled={busy} onClick={approve}>승인하고 등록</button></div>
            : <><label><span>반려 사유</span><input type="text" autoFocus value={note} maxLength={300} onChange={(v) => setNote(v.target.value)} placeholder="예: 기존 지식 #67로 안내 가능" /></label><div className="row end"><button onClick={() => setNote(null)}>취소</button><button className="bad" disabled={busy} onClick={reject}>반려 확정</button></div></>)}
          {ro && <p className="note">{ST[e.status][1]} · {e.reviewer} · {day(e.reviewedAt)}{e.note ? ` · ${e.note}` : ''}</p>}
        </div> : <p className="empty">목록에서 후보를 고르면 초안과 근거 통화를 보고 고칠 수 있습니다.</p>}
        {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
      </div></div>
    </Two>
  </>
}
