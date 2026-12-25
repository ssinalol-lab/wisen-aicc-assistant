import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { HeadActions } from '../../components/Ui'
import { HIc, Ic } from '../../components/Ic'
import { RiskGauge } from '../../components/RiskGauge'

/** 위험 상담 감지 단어: 고객 확정 발화(마스킹 후)에 들어 있으면 팀장에게 알린다. 같은 통화·같은 이유는 2분 안이면 한 건으로 묶는다 */
export default function RiskRules({ me }: { me: { role: string } }) {
  const ro = me.role === 'lead' // 모든 팀에 같이 적용되므로 팀장은 보기만
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['risk-rules'], queryFn: () => api<any[]>('/admin/risk-rules') })
  const [edit, setEdit] = useState<any>(null), [msg, setMsg] = useState(''), [sure, setSure] = useState(false)
  const done = (m: string) => { setMsg(m); setEdit(null); setSure(false); qc.invalidateQueries({ queryKey: ['risk-rules'] }) }
  const save = async () => { try { await api(`/admin/risk-rules/${edit.id || 0}`, { method: 'PUT', json: { name: edit.name, keywords: edit.keywords, excludes: edit.excludes || '', active: edit.active, sortNo: Number(edit.sort_no) || 0, weight: Number(edit.weight) || 0 } }); done('저장했습니다. 다음 고객 발화부터 바로 적용됩니다') } catch (e: any) { setMsg(e.message) } }
  const del = async () => { try { await api(`/admin/risk-rules/${edit.id}`, { method: 'DELETE' }); done('삭제했습니다') } catch (e: any) { setMsg(e.message) } }
  const rows = data || []
  return <>
    <HeadActions><span className="badge p">{rows.length}개 이유</span>{!ro && <button onClick={() => { setEdit({ name: '', keywords: '', excludes: '', active: true, weight: 30, sort_no: rows.length + 1 }); setMsg(''); setSure(false) }}><Ic n="plus" />이유 추가</button>}</HeadActions>
    <div className="page ntcP rrP">
      <div className="card">
        <p className="note" style={{ marginTop: 0 }}>고객이 말한 문장(개인정보 마스킹 뒤, STT 인식 의심 문장 제외)에 단어가 들어 있으면 그 상담사의 팀장과 QA·관리자에게 바로 알립니다. 고객 부정 감정이 정한 횟수만큼 이어지는 경우(심한 불만)는 단어와 관계없이 알립니다. 외부 메일·문자로는 보내지 않습니다. 단어 일부만 같아도 걸리므로(예: '업데이트' 안의 '데이트') 짧은 단어보다 구체적인 표현을 쓰고, 걸리면 안 되는 말은 제외 표현에 넣으세요.{ro && ' 감지 단어는 모든 팀에 같이 적용되어 QA 담당·관리자만 고칠 수 있습니다.'}</p>
        {msg && <p className="note">{msg}</p>}
        <div className="tw"><table className="lt"><thead><tr><th style={{ width: 70 }}>사용</th><th style={{ width: 140 }}>알림 이유</th><th style={{ width: 70 }}>점수</th><th>감지 단어</th><th style={{ width: 200 }}>제외 표현</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id} className={ro ? '' : 'clk'} onClick={ro ? undefined : () => { setEdit({ ...r }); setMsg(''); setSure(false) }}>
            <td>{r.active ? <span className="badge g">사용</span> : <span className="badge">끔</span>}</td><td><b>{r.name}</b></td><td className="n">+{r.weight}</td><td className="mute" style={{ overflowWrap: 'anywhere' }}>{String(r.keywords).split('|').join(' · ')}</td><td className="mute" style={{ overflowWrap: 'anywhere' }}>{String(r.excludes || '').split('|').filter(Boolean).join(' · ') || '-'}</td></tr>)}</tbody></table></div>
      </div>
      {edit && <div className="card ntcE"><div className="ntcF">
        <h2>{edit.id ? '감지 단어 수정' : '이유 추가'}</h2>
        <label>알림 이유</label><input type="text" value={edit.name} maxLength={40} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
        <label>감지 단어 (한 줄에 하나, 또는 | 로 구분)</label><textarea rows={6} value={String(edit.keywords).split('|').join('\n')} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} />
        <label>제외 표현 (이 말 안에 든 단어는 감지하지 않음, 한 줄에 하나)</label><textarea rows={3} value={String(edit.excludes || '').split('|').join('\n')} onChange={(e) => setEdit({ ...edit, excludes: e.target.value })} />
        <label>위험도 점수 (감지되면 더하는 점수, 0~100)</label><input type="number" min={0} max={100} value={edit.weight} onChange={(e) => setEdit({ ...edit, weight: e.target.value })} />
        <label className="ck"><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> 사용</label>
        <div className="row"><button className="pri" onClick={save}>저장</button>
          {edit.id && (sure ? <><span className="mute" style={{ alignSelf: 'center' }}>이 이유를 지울까요?</span><button className="bad" onClick={del}>삭제 확인</button><button onClick={() => setSure(false)}>취소</button></> : <button className="bad" onClick={() => setSure(true)}>삭제</button>)}
          <button onClick={() => setEdit(null)}>닫기</button></div>
      </div></div>}
      <RiskSetting ro={ro} />
    </div>
  </>
}

const NUM: [string, string, string][] = [
  ['negPoint', '부정 발화 1건 점수', '감정 강도 1단계는 절반, 3단계는 1.5배'], ['negCap', '부정 감정 점수 상한', '아무리 많아도 이 점수까지만'],
  ['streakN', '심한 불만 연속 횟수', '이만큼 이어지면 팀장 알림'], ['streakPoint', '연속일 때 더하는 점수', ''],
  ['repeatPoint', '같은 이유 반복 점수', '다른 발화에서 또 나올 때마다, 최대 3번'], ['warnAt', '주의 기준', '이 점수부터 주의'], ['highAt', '위험 기준', '이 점수부터 위험'],
]
const EX = '배송완료라고 떴는데 택배를 아직 못 받았어요\n이번에도 안 되면 소비자원에 신고할 거예요. 책임자 바꿔 주세요\n짜증 나네요. 오늘 안에 꼭 연락 주세요'

/** 민원 위험도 가중치·임계값과 예시 계산 */
function RiskSetting({ ro }: { ro: boolean }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['risk-setting'], queryFn: () => api<any>('/admin/risk-setting') })
  const [v, setV] = useState<any>(null), [msg, setMsg] = useState(''), [tx, setTx] = useState(EX), [res, setRes] = useState<any>(null)
  const f = v || data; if (!f) return null
  const test = async () => { try { setRes(await api('/admin/risk-setting/test', { method: 'POST', json: { texts: tx.split('\n') } })) } catch (e: any) { setMsg(e.message) } }
  const save = async () => {
    const o: any = { alertLevel: f.alertLevel }; for (const [k] of NUM) o[k] = Number(f[k])
    try { await api('/admin/risk-setting', { method: 'PUT', json: o }); setV(null); setMsg('저장했습니다. 다음 고객 발화부터 바로 적용됩니다'); qc.invalidateQueries({ queryKey: ['risk-setting'] }); if (res) test() } catch (e: any) { setMsg(e.message) }
  }
  return <div className="card rkS">
    <h2><HIc n="alert" />민원 위험도 점수 <span className="sub">0~100점 · 감지 이유 점수 + 부정 감정 + 연속</span></h2>
    <p className="note" style={{ marginTop: 0 }}>고객 발화마다 통화 전체를 다시 계산해 상담사의 위험 상담 알림 카드와 실시간 모니터링에 보여 줍니다. 감지 이유별 점수는 위 표에서 정합니다.</p>
    <div className="rk2">
      <div>
        <div className="rkF">{NUM.map(([k, n, h]) => <label key={k}><span>{n}{h && <small className="mute"> {h}</small>}</span><input type="number" min={0} max={100} disabled={ro} value={f[k]} onChange={(e) => setV({ ...f, [k]: e.target.value })} /></label>)}
          <label><span>팀장에게 알릴 단계</span><select disabled={ro} value={f.alertLevel} onChange={(e) => setV({ ...f, alertLevel: e.target.value })}><option value="warn">주의부터</option><option value="high">위험만</option><option value="off">알리지 않음</option></select></label></div>
        {!ro && <div className="row"><button className="pri" disabled={!v} onClick={save}>저장</button>{v && <button onClick={() => setV(null)}>되돌리기</button>}</div>}
        {msg && <p className="note">{msg}</p>}
      </div>
      <div>
        <label htmlFor="rkT"><b>예시로 계산해 보기</b> <span className="mute">고객 발화를 한 줄에 하나씩 · 저장한 설정으로 계산</span></label>
        <textarea id="rkT" rows={5} style={{ width: '100%', marginTop: 6 }} value={tx} onChange={(e) => setTx(e.target.value)} />
        <div className="row"><button onClick={test}>계산</button></div>
        {res && <RiskGauge r={res} />}
      </div>
    </div>
  </div>
}
