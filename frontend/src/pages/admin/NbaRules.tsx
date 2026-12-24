import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import type { Me } from '../../lib/types'
import { Chips, HeadActions, Stats } from '../../components/Ui'
import { AssistPreview } from './AssistPreview'
import { HIc, Ic } from '../../components/Ic'

const COND: [string, string][] = [['always', '유형이 맞으면 항상'], ['keyword', '고객 발화 키워드'], ['neg', '고객 부정 감정']]
const CN = Object.fromEntries(COND)
const CATS = ['확인', '처리', '안내', '이관', '후속']
const CC: Record<string, string> = { 확인: 'c1', 처리: 'c2', 안내: 'c3', 이관: 'c4', 후속: 'c5' }

/**
 * 다음 할 일 (Next Best Action) 룰 관리. 지식 추천이 '무엇을 안내할지'라면 NBA 는 '다음에 무엇을 처리할지'.
 * 고객사 12/18 답변: 유형·상황별 사전 정의 액션을 룰 기반으로 제시하면 충족, 관리자가 등록·수정할 수 있어야 함 (sLLM 불필요).
 */
export default function NbaRules({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: list } = useQuery({ queryKey: ['assist-nba'], queryFn: () => api<any[]>('/assist/nba-rules') })
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types') })
  const [q, setQ] = useState(''), [cat, setCat] = useState(''), [edit, setEdit] = useState<any>(null), [msg, setMsg] = useState('')
  const all = list || []
  const rows = all.filter((r) => (!cat || r.category === cat) && (!q || (r.action + r.codes + r.keywords).includes(q)))
  const can = me.features.includes('km')
  const save = async () => { try { await api(edit.id ? `/assist/nba-rules/${edit.id}` : '/assist/nba-rules', { method: edit.id ? 'PUT' : 'POST', json: { ...edit, kmsNo: edit.kmsNo || null, priority: Number(edit.priority) || 50 } }); setMsg('저장했습니다. 다음 발화부터 바로 적용합니다'); setEdit(null); qc.invalidateQueries({ queryKey: ['assist-nba'] }) } catch (e: any) { setMsg(e.message) } }
  const del = async () => { try { await api(`/assist/nba-rules/${edit.id}`, { method: 'DELETE' }); setMsg('삭제했습니다'); setEdit(null); qc.invalidateQueries({ queryKey: ['assist-nba'] }) } catch (e: any) { setMsg(e.message) } }
  const tname = (codes: string) => !codes ? '모든 유형' : codes.split(',').map((c) => { const t = (types || []).find((x) => x.code === c); return t ? t.small : c + '*' }).join(', ')
  return (
    <>
      <HeadActions><span className="badge p">{all.length}개</span>{can && <button onClick={() => setEdit({ codes: '', cond: 'always', keywords: '', action: '', category: '확인', kmsNo: '', priority: 50, active: true })}><Ic n="plus" />룰 추가</button>}</HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['NBA 룰', all.length, '', '#08806d'], ['유형 룰 (항상)', all.filter((r) => r.cond === 'always').length, '', '#0196ff'], ['키워드 룰', all.filter((r) => r.cond === 'keyword').length, '', '#7a5af8'], ['감정 룰', all.filter((r) => r.cond === 'neg').length, '', '#f79009'], ['사용 안 함', all.filter((r) => !r.active).length, '', '#98a2b3']]} />
      </div>
      <Two id="nba2" def={1000} min={560} max={1400}>
        <div className="card">
          <h2 className="c-none"><HIc n="checks" />룰 목록 <span className="sub">우선순위 순 · 통화마다 최대 4건</span><span className="r"><Chips value={cat} onChange={setCat} options={[['', '전체'], ...CATS.map((c) => [c, c] as [string, string])]} /></span></h2>
          <input type="search" className="full" placeholder="액션·유형 코드·키워드 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="tw" style={{ marginTop: 10 }}><table className="lt tNba"><thead><tr><th style={{ width: 50 }}>#</th><th style={{ width: 64 }}>구분</th><th>다음 할 일</th><th style={{ width: 160 }}>적용 유형</th><th style={{ width: 170 }}>조건</th><th style={{ width: 56 }}>순위</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id} data-click className={(edit?.id === r.id ? 'sel ' : '') + (r.active ? '' : 'off')} onClick={() => setEdit({ ...r, kmsNo: r.kmsNo ?? '' })}>
              <td className="n">{r.id}</td><td><span className={'cat ' + (CC[r.category] || '')}>{r.category}</span></td>
              <td><b>{r.action}</b>{r.kmsNo ? <span className="mute" style={{ fontSize: 12 }}> · 근거 #{r.kmsNo}</span> : null}{!r.active && <span className="badge" style={{ marginLeft: 6 }}>사용 안 함</span>}</td>
              <td className="mute" style={{ fontSize: 12.5 }}>{tname(r.codes)}</td>
              <td className="mute" style={{ fontSize: 12.5 }}>{CN[r.cond]}{r.cond === 'keyword' && <div style={{ fontSize: 12 }}>{(r.keywords || '').split('|').join(' · ')}</div>}</td><td className="n">{r.priority}</td></tr>)}</tbody></table></div>
          <p className="note">지식 추천이 '무엇을 안내할지'라면, 다음 할 일은 '다음에 무엇을 처리할지'입니다. 상담유형(실시간 분류 또는 상담사 지정)과 고객 발화·감정으로 룰을 골라 상담 화면 [다음 할 일]에 보여 주고, 상담사가 처리 완료로 체크하면 추천 이력에 남습니다.</p>
        </div>
        <div className="rcol">
          <div className="card">
            <h2 className="c-vio"><HIc n="edit" />룰 편집 {edit?.id ? <span className="r">#{edit.id}</span> : null}</h2>
            {edit ? <div className="form">
              <label><span>다음 할 일</span><textarea rows={2} value={edit.action} onChange={(e) => setEdit({ ...edit, action: e.target.value })} /></label>
              <div className="g2">
                <label><span>구분</span><select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label><span>우선순위 <small className="mute">작을수록 먼저</small></span><input type="number" value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })} /></label>
              </div>
              <label><span>적용 상담유형 코드 <small className="mute">쉼표로 여러 개, 앞부분만 넣으면 그 아래 유형 전체. 비우면 모든 유형</small></span><input type="text" value={edit.codes} onChange={(e) => setEdit({ ...edit, codes: e.target.value })} placeholder="CT1700401, CT13" /></label>
              <div className="g2">
                <label><span>조건</span><select value={edit.cond} onChange={(e) => setEdit({ ...edit, cond: e.target.value })}>{COND.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                <label><span>근거 지식 No</span><input type="number" value={edit.kmsNo} onChange={(e) => setEdit({ ...edit, kmsNo: e.target.value ? Number(e.target.value) : '' })} /></label>
              </div>
              {edit.cond === 'keyword' && <label><span>고객 발화 키워드 <small className="mute">| 로 구분</small></span><input type="text" value={edit.keywords} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} placeholder="휴대폰|익월|지난달" /></label>}
              <label className="chk2"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> 사용</label>
              {can && <div className="row end">{edit.id && <button className="sm" onClick={del}>삭제</button>}<span style={{ flex: 1 }} /><button onClick={() => setEdit(null)}>취소</button><button className="pri" onClick={save}>저장</button></div>}
            </div> : <p className="empty">목록에서 룰을 고르거나 새로 추가하세요.</p>}
            {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
          </div>
          <AssistPreview types={types || []} />
        </div>
      </Two>
    </>
  )
}
