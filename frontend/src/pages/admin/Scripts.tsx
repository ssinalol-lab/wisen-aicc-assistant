import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import type { Me } from '../../lib/types'
import { Chips, HeadActions, Stats } from '../../components/Ui'
import { AssistPreview } from './AssistPreview'
import { HIc, Ic } from '../../components/Ic'

export const STAGES: [string, string][] = [['open', '첫인사'], ['verify', '본인확인'], ['empathy', '공감·사과'], ['guide', '안내'], ['hold', '대기'], ['close', '마무리']]
const SN = Object.fromEntries(STAGES)

/** 상담 스크립트 관리: 등록된 문구를 상담유형·대화 단계·키워드로 추천한다 (고객사 12/18 답변: AI 생성 필수 아님). */
export default function Scripts({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: list } = useQuery({ queryKey: ['assist-scripts'], queryFn: () => api<any[]>('/assist/scripts') })
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api<any[]>('/consult-types') })
  const [q, setQ] = useState(''), [st, setSt] = useState(''), [edit, setEdit] = useState<any>(null), [msg, setMsg] = useState('')
  const all = list || []
  const rows = all.filter((s) => (!st || s.stage === st) && (!q || (s.title + s.body + s.codes + s.keywords).includes(q)))
  const can = me.features.includes('km')
  const save = async () => { try { await api(edit.id ? `/assist/scripts/${edit.id}` : '/assist/scripts', { method: edit.id ? 'PUT' : 'POST', json: { ...edit, kmsNo: edit.kmsNo || null, sortNo: Number(edit.sortNo) || 0 } }); setMsg('저장했습니다. 다음 발화부터 바로 추천에 씁니다'); setEdit(null); qc.invalidateQueries({ queryKey: ['assist-scripts'] }) } catch (e: any) { setMsg(e.message) } }
  const del = async () => { try { await api(`/assist/scripts/${edit.id}`, { method: 'DELETE' }); setMsg('삭제했습니다'); setEdit(null); qc.invalidateQueries({ queryKey: ['assist-scripts'] }) } catch (e: any) { setMsg(e.message) } }
  const tname = (codes: string) => !codes ? '모든 유형' : codes.split(',').map((c) => { const t = (types || []).find((x) => x.code === c); return t ? t.small : (types || []).find((x) => x.code.startsWith(c)) ? `${c}*` : c }).join(', ')
  return (
    <>
      <HeadActions><span className="badge p">{all.length}개</span>{can && <button onClick={() => setEdit({ codes: '', stage: 'guide', title: '', body: '', keywords: '', kmsNo: '', sortNo: 50, active: true })}><Ic n="plus" />스크립트 추가</button>}</HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['스크립트', all.length, '', '#08806d'], ['유형 안내', all.filter((s) => s.stage === 'guide').length, '', '#0196ff'], ['공통 (인사·확인·마무리 등)', all.filter((s) => !s.codes).length, '', '#12b76a'], ['사용 안 함', all.filter((s) => !s.active).length, '', '#98a2b3']]} />
      </div>
      <Two id="scr2" def={1000} min={560} max={1400}>
        <div className="card">
          <h2 className="c-none"><HIc n="file" />스크립트 목록 <span className="sub">{rows.length} / {all.length}개</span><span className="r"><Chips value={st} onChange={setSt} options={[['', '전체'], ...STAGES]} /></span></h2>
          <input type="search" className="full" placeholder="제목·문구·유형 코드·키워드 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="tw" style={{ marginTop: 10 }}><table className="lt tScr"><thead><tr><th style={{ width: 50 }}>#</th><th style={{ width: 84 }}>단계</th><th>제목 · 문구</th><th style={{ width: 170 }}>적용 유형</th><th style={{ width: 150 }}>키워드</th><th style={{ width: 60 }}>근거</th></tr></thead>
            <tbody>{rows.map((s) => <tr key={s.id} data-click className={(edit?.id === s.id ? 'sel ' : '') + (s.active ? '' : 'off')} onClick={() => setEdit({ ...s, kmsNo: s.kmsNo ?? '' })}>
              <td className="n">{s.id}</td><td><span className={'stg s' + (STAGES.findIndex((x) => x[0] === s.stage) + 1)}>{SN[s.stage]}</span></td>
              <td><b>{s.title}</b>{!s.active && <span className="badge" style={{ marginLeft: 6 }}>사용 안 함</span>}<div className="mute" style={{ fontSize: 12.5 }}>{s.body}</div></td>
              <td className="mute" style={{ fontSize: 12.5 }}>{tname(s.codes)}</td><td className="mute" style={{ fontSize: 12 }}>{(s.keywords || '').split('|').filter(Boolean).join(' · ')}</td><td>{s.kmsNo ? '#' + s.kmsNo : ''}</td></tr>)}</tbody></table></div>
          <p className="note">추천 순서: 상담유형이 맞는 안내 스크립트(코드가 길게 맞을수록, 키워드가 나오면 먼저) → 대화 단계(통화 시작 첫인사, 본인확인 전, 고객이 마무리할 때) → 고객 불만이면 공감 문구. 한 번에 3건까지 보여 줍니다.</p>
        </div>
        <div className="rcol">
          <div className="card">
            <h2 className="c-vio"><HIc n="edit" />스크립트 편집 {edit?.id ? <span className="r">#{edit.id}</span> : null}</h2>
            {edit ? <div className="form">
              <div className="g2">
                <label><span>단계</span><select value={edit.stage} onChange={(e) => setEdit({ ...edit, stage: e.target.value })}>{STAGES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                <label><span>정렬 순번</span><input type="number" value={edit.sortNo} onChange={(e) => setEdit({ ...edit, sortNo: e.target.value })} /></label>
              </div>
              <label><span>제목</span><input type="text" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
              <label><span>문구 <small className="mute">{'{상담사}'} 는 상담사 이름으로 바뀝니다</small></span><textarea rows={4} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></label>
              <label><span>적용 상담유형 코드 <small className="mute">쉼표로 여러 개, 앞부분만 넣으면 그 아래 유형 전체 (예: CT13 = 취소/환불). 비우면 모든 유형</small></span><input type="text" value={edit.codes} onChange={(e) => setEdit({ ...edit, codes: e.target.value })} placeholder="CT1700401, CT11001" /></label>
              <label><span>고객 발화 키워드 <small className="mute">| 로 구분. 대·중분류로만 맞을 때는 키워드가 나와야 추천</small></span><input type="text" value={edit.keywords} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} placeholder="출고|보상|늦" /></label>
              <div className="g2">
                <label><span>근거 지식 No</span><input type="number" value={edit.kmsNo} onChange={(e) => setEdit({ ...edit, kmsNo: e.target.value ? Number(e.target.value) : '' })} /></label>
                <label className="chk2" style={{ alignSelf: 'end' }}><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> 사용</label>
              </div>
              {can && <div className="row end">{edit.id && <button className="sm" onClick={del}>삭제</button>}<span style={{ flex: 1 }} /><button onClick={() => setEdit(null)}>취소</button><button className="pri" onClick={save}>저장</button></div>}
            </div> : <p className="empty">목록에서 스크립트를 고르거나 새로 추가하세요.</p>}
            {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
          </div>
          <AssistPreview types={types || []} />
        </div>
      </Two>
    </>
  )
}
