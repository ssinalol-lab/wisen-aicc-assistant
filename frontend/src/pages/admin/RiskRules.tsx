import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { HeadActions } from '../../components/Ui'
import { Ic } from '../../components/Ic'

/** 위험 상담 감지 단어: 고객 확정 발화(마스킹 후)에 들어 있으면 팀장에게 알린다. 같은 통화·같은 이유는 2분 안이면 한 건으로 묶는다 */
export default function RiskRules({ me }: { me: { role: string } }) {
  const ro = me.role === 'lead' // 모든 팀에 같이 적용되므로 팀장은 보기만
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['risk-rules'], queryFn: () => api<any[]>('/admin/risk-rules') })
  const [edit, setEdit] = useState<any>(null), [msg, setMsg] = useState(''), [sure, setSure] = useState(false)
  const done = (m: string) => { setMsg(m); setEdit(null); setSure(false); qc.invalidateQueries({ queryKey: ['risk-rules'] }) }
  const save = async () => { try { await api(`/admin/risk-rules/${edit.id || 0}`, { method: 'PUT', json: { name: edit.name, keywords: edit.keywords, excludes: edit.excludes || '', active: edit.active, sortNo: Number(edit.sort_no) || 0 } }); done('저장했습니다. 다음 고객 발화부터 바로 적용됩니다') } catch (e: any) { setMsg(e.message) } }
  const del = async () => { try { await api(`/admin/risk-rules/${edit.id}`, { method: 'DELETE' }); done('삭제했습니다') } catch (e: any) { setMsg(e.message) } }
  const rows = data || []
  return <>
    <HeadActions><span className="badge p">{rows.length}개 이유</span>{!ro && <button onClick={() => { setEdit({ name: '', keywords: '', excludes: '', active: true, sort_no: rows.length + 1 }); setMsg(''); setSure(false) }}><Ic n="plus" />이유 추가</button>}</HeadActions>
    <div className="page ntcP rrP">
      <div className="card">
        <p className="note" style={{ marginTop: 0 }}>고객이 말한 문장(개인정보 마스킹 뒤, STT 인식 의심 문장 제외)에 단어가 들어 있으면 그 상담사의 팀장과 QA·관리자에게 바로 알립니다. 고객 부정 감정이 3번 이어지는 경우(심한 불만)는 단어와 관계없이 알립니다. 외부 메일·문자로는 보내지 않습니다. 단어 일부만 같아도 걸리므로(예: '업데이트' 안의 '데이트') 짧은 단어보다 구체적인 표현을 쓰고, 걸리면 안 되는 말은 제외 표현에 넣으세요.{ro && ' 감지 단어는 모든 팀에 같이 적용되어 QA 담당·관리자만 고칠 수 있습니다.'}</p>
        {msg && <p className="note">{msg}</p>}
        <div className="tw"><table className="lt"><thead><tr><th style={{ width: 70 }}>사용</th><th style={{ width: 140 }}>알림 이유</th><th>감지 단어</th><th style={{ width: 200 }}>제외 표현</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id} className={ro ? '' : 'clk'} onClick={ro ? undefined : () => { setEdit({ ...r }); setMsg(''); setSure(false) }}>
            <td>{r.active ? <span className="badge g">사용</span> : <span className="badge">끔</span>}</td><td><b>{r.name}</b></td><td className="mute" style={{ overflowWrap: 'anywhere' }}>{String(r.keywords).split('|').join(' · ')}</td><td className="mute" style={{ overflowWrap: 'anywhere' }}>{String(r.excludes || '').split('|').filter(Boolean).join(' · ') || '-'}</td></tr>)}</tbody></table></div>
      </div>
      {edit && <div className="card ntcE"><div className="ntcF">
        <h2>{edit.id ? '감지 단어 수정' : '이유 추가'}</h2>
        <label>알림 이유</label><input type="text" value={edit.name} maxLength={40} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
        <label>감지 단어 (한 줄에 하나, 또는 | 로 구분)</label><textarea rows={6} value={String(edit.keywords).split('|').join('\n')} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} />
        <label>제외 표현 (이 말 안에 든 단어는 감지하지 않음, 한 줄에 하나)</label><textarea rows={3} value={String(edit.excludes || '').split('|').join('\n')} onChange={(e) => setEdit({ ...edit, excludes: e.target.value })} />
        <label className="ck"><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> 사용</label>
        <div className="row"><button className="pri" onClick={save}>저장</button>
          {edit.id && (sure ? <><span className="mute" style={{ alignSelf: 'center' }}>이 이유를 지울까요?</span><button className="bad" onClick={del}>삭제 확인</button><button onClick={() => setSure(false)}>취소</button></> : <button className="bad" onClick={() => setSure(true)}>삭제</button>)}
          <button onClick={() => setEdit(null)}>닫기</button></div>
      </div></div>}
    </div>
  </>
}
