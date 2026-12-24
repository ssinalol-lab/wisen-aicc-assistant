import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import type { Me } from '../../lib/types'
import { HeadActions, Stats } from '../../components/Ui'
import { Utter } from '../../components/Hl'
import { HIc, Ic } from '../../components/Ic'

const SAMPLE = '네 주민번호 900101-1234567 이고요, 연락처는 010 1234 5678 입니다. 환불은 국민은행 110-123-456789 로 해 주시고 카드는 1234-5678-9012-3456 이에요.'

/**
 * 개인정보 마스킹 규칙 (통합 어드민 > 시스템).
 * STT 전사·직접 입력·전사 가져오기를 화면에 보이기 전, 저장하기 전, AI 엔진(요약·분류·QA)에 보내기 전에 순서대로 적용한다.
 * 고객사 1차 질의답변 Q23 Mute 대상(주민·여권·운전면허·외국인등록·카드·계좌번호)을 기본 규칙으로 둔다.
 */
export default function MaskRules({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: list } = useQuery({ queryKey: ['mask-rules'], queryFn: () => api<any[]>('/admin/mask-rules') })
  const [edit, setEdit] = useState<any>(null), [msg, setMsg] = useState(''), [one, setOne] = useState<any>(null)
  const [tq, setTq] = useState(SAMPLE), [tr, setTr] = useState<any>(null)
  const can = me.features.includes('sys')
  const all = list || []
  const refresh = () => qc.invalidateQueries({ queryKey: ['mask-rules'] })
  const runTest = (t: string) => { if (!t.trim()) { setTr(null); return } api('/admin/mask-rules/test', { method: 'POST', json: { text: t } }).then(setTr).catch(() => setTr(null)) }
  useEffect(() => { const t = setTimeout(() => runTest(tq), 250); return () => clearTimeout(t) }, [tq, list])
  const save = async () => { try { await api(edit.id ? `/admin/mask-rules/${edit.id}` : '/admin/mask-rules', { method: edit.id ? 'PUT' : 'POST', json: { ...edit, sortNo: Number(edit.sortNo) || 0 } }); setMsg('저장했습니다. 다음 발화부터 바로 적용합니다'); setEdit(null); setOne(null); refresh() } catch (e: any) { setMsg(e.message) } }
  const del = async () => { try { await api(`/admin/mask-rules/${edit.id}`, { method: 'DELETE' }); setMsg('삭제했습니다'); setEdit(null); setOne(null); refresh() } catch (e: any) { setMsg(e.message) } }
  const tryOne = async () => { try { setOne(await api('/admin/mask-rules/test', { method: 'POST', json: { text: edit.sample || tq, rule: edit } })); setMsg('') } catch (e: any) { setOne(null); setMsg(e.message) } }
  const blank = () => ({ name: '', pattern: '', replacement: '', sample: '', sortNo: (all.at(-1)?.sortNo || 0) + 10, qaPii: true, active: true, memo: '' })
  const hitOf = (id: number) => tr?.hits?.find((h: any) => h.id === id)?.count
  return (
    <>
      <HeadActions><span className="badge p">{all.filter((r) => r.active).length}개 사용 중</span>{can && <button onClick={() => { setEdit(blank()); setOne(null) }}><Ic n="plus" />규칙 추가</button>}</HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['마스킹 규칙', all.length, '', '#08806d'], ['사용 중', all.filter((r) => r.active).length, '', '#0196ff'], ['AI QA 개인정보 판정', all.filter((r) => r.active && r.qaPii).length, '', '#7a5af8'], ['시험 문장 마스킹', tr?.count ?? 0, '건', '#f79009'], ['사용 안 함', all.filter((r) => !r.active).length, '', '#98a2b3']]} />
      </div>
      <Two id="mask2" def={1000} min={560} max={1400}>
        <div className="card">
          <h2 className="c-none"><HIc n="shield" />마스킹 규칙 <span className="sub">위에서부터 순서대로 적용 · 긴 번호를 먼저</span></h2>
          <div className="tw"><table className="lt tMask"><thead><tr><th style={{ width: 54 }}>순서</th><th style={{ width: 150 }}>이름</th><th>예시 → 결과</th><th style={{ width: 150 }}>마스킹 형식</th><th style={{ width: 70 }}>QA 판정</th><th style={{ width: 64 }}>시험</th></tr></thead>
            <tbody>{all.map((r) => <tr key={r.id} data-click className={(edit?.id === r.id ? 'sel ' : '') + (r.active ? '' : 'off')} onClick={() => { setEdit({ ...r }); setOne(null) }}>
              <td className="n">{r.sortNo}</td><td><b>{r.name}</b>{!r.active && <div><span className="badge">사용 안 함</span></div>}</td>
              <td style={{ fontSize: 12.5 }}><span className="mute">{r.sample}</span>{r.sample && <div><MaskedSample rule={r} /></div>}</td>
              <td><code style={{ fontSize: 12 }}>{r.replacement}</code></td><td>{r.qaPii ? '✓' : <span className="mute">—</span>}</td><td className="n">{hitOf(r.id) ? <b className="g">{hitOf(r.id)}건</b> : <span className="mute">0</span>}</td></tr>)}</tbody></table></div>
          <p className="note">STT 전사·직접 입력·전사 가져오기 모두 화면에 보이기 전, DB 에 저장하기 전, AI 엔진(요약·분류·AI QA)에 보내기 전에 이 규칙으로 마스킹합니다. "QA 판정"이 켜진 규칙에 상담사 발화가 걸리면 AI QA 의 개인정보 노출 항목이 감점됩니다. 기본 규칙에는 고객사 질의답변 Q23 의 대상(주민·여권·운전면허·외국인등록·카드·계좌번호)이 들어 있습니다. STT 가 숫자를 한글(공일공 등)로 적는 경우는 STT 설정에서 숫자 표기로 받는 것을 전제로 합니다.</p>
        </div>
        <div className="rcol">
          <div className="card">
            <h2 className="c-vio"><HIc n="edit" />{edit ? (edit.id ? '규칙 편집' : '규칙 추가') : '규칙 편집'} {edit?.id ? <span className="r">#{edit.id}</span> : null}</h2>
            {edit ? <div className="form">
              <div className="g2">
                <label><span>이름</span><input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="예: 카드번호" /></label>
                <label><span>순서 <small className="mute">작을수록 먼저</small></span><input type="number" value={edit.sortNo} onChange={(e) => setEdit({ ...edit, sortNo: e.target.value })} /></label>
              </div>
              <label><span>정규식 <small className="mute">괄호 ( ) 로 남길 부분을 묶음 · \d [ ] (?&lt;! ) (?! ) {'{n,m}'} 같은 공통 문법</small></span><textarea rows={2} className="mono" value={edit.pattern} onChange={(e) => setEdit({ ...edit, pattern: e.target.value })} placeholder={'(?<!\\d)(\\d{4})[- ]?(\\d{4})[- ]?(\\d{4})[- ]?(\\d{4})(?!\\d)'} /></label>
              <label><span>마스킹 형식 <small className="mute">$1 = 첫째 괄호 그대로, * 등은 그대로 표시</small></span><input type="text" className="mono" value={edit.replacement} onChange={(e) => setEdit({ ...edit, replacement: e.target.value })} placeholder="$1-****-****-$4" /></label>
              <label><span>예시 문장 <small className="mute">저장할 때 이 문장이 실제로 가려지는지 검사</small></span><input type="text" value={edit.sample || ''} onChange={(e) => setEdit({ ...edit, sample: e.target.value })} /></label>
              <label><span>메모</span><input type="text" value={edit.memo || ''} onChange={(e) => setEdit({ ...edit, memo: e.target.value })} /></label>
              <div className="row" style={{ gap: 16 }}>
                <label className="chk2"><input type="checkbox" checked={edit.qaPii} onChange={(e) => setEdit({ ...edit, qaPii: e.target.checked })} /> AI QA 개인정보 노출 판정에 사용</label>
                <label className="chk2"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> 사용</label>
              </div>
              {one && <div className="kwtest"><span className="mute" style={{ fontSize: 12 }}>이 규칙만 적용 · {one.count}건</span><div><Utter t={one.masked} /></div></div>}
              {can && <div className="row end">{edit.id && <button className="sm" onClick={del}>삭제</button>}<span style={{ flex: 1 }} /><button onClick={tryOne}>이 규칙 시험</button><button onClick={() => { setEdit(null); setOne(null) }}>취소</button><button className="pri" onClick={save}>저장</button></div>}
            </div> : <p className="empty">목록에서 규칙을 고르거나 새로 추가하세요.</p>}
            {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
          </div>
          <div className="card">
            <h2 className="c-ok"><HIc n="msg" />마스킹 시험 <span className="sub">저장된 규칙 전체를 순서대로</span></h2>
            <textarea rows={4} style={{ width: '100%' }} value={tq} onChange={(e) => setTq(e.target.value)} />
            {tr && <><div className="kwtest"><Utter t={tr.masked} /></div>
              <p className="note" style={{ marginTop: 6 }}>마스킹 {tr.count}건{tr.hits.length ? ` · ${tr.hits.map((h: any) => h.name + ' ' + h.count).join(', ')}` : ''}{tr.qaPii ? ' · 상담사가 이렇게 말하면 AI QA 개인정보 노출로 감점' : ''}</p></>}
          </div>
        </div>
      </Two>
    </>
  )
}

/** 표의 예시 결과: 저장된 규칙 하나를 예시 문장에 적용해 보여 준다 (서버 시험 API). */
function MaskedSample({ rule }: { rule: any }) {
  const { data } = useQuery({ queryKey: ['mask-sample', rule.id, rule.pattern, rule.replacement, rule.sample], queryFn: () => api<any>('/admin/mask-rules/test', { method: 'POST', json: { text: rule.sample, rule } }), staleTime: 60_000 })
  return data ? <Utter t={data.masked} /> : null
}
