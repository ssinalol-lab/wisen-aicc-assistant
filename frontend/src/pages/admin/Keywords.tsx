import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import type { Me } from '../../lib/types'
import { Chips, HeadActions, Stats } from '../../components/Ui'
import { Utter } from '../../components/Hl'
import { HIc, Ic } from '../../components/Ic'

const SRC: Record<string, string> = { type: '상담유형', kms: 'KMS 말머리', user: '등록' }
const CATS = ['상품·주문', '결제·포인트', '배송', '회원·로그인', '복지 서비스', '기본']
type View = 'term' | 'stop' | 'all'

/**
 * 키워드 관리 (통합 어드민 > 지식 관리).
 * 업무용어: 상담 대화록 밑줄·TA 키워드·추천 근거 강조에 쓰고, STT 커스텀 어휘(Contact Lens) 파일로 내보낸다.
 * 상담유형 이름과 KMS 제목 [말머리]는 자동으로 업무용어가 되고, 제외어는 그 자동 추출에서 뺄 말이다.
 */
export default function Keywords({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: list } = useQuery({ queryKey: ['keywords'], queryFn: () => api<any[]>('/keywords') })
  const { data: eff } = useQuery({ queryKey: ['keywords-eff'], queryFn: () => api<any>('/keywords/effective') })
  const { data: voc } = useQuery({ queryKey: ['keywords-voc'], queryFn: () => api<any>('/keywords/stt-vocabulary') })
  const [view, setView] = useState<View>('term'), [q, setQ] = useState(''), [cat, setCat] = useState('')
  const [edit, setEdit] = useState<any>(null), [bulk, setBulk] = useState(''), [msg, setMsg] = useState('')
  const [tq, setTq] = useState('고객님 휴대폰결제로 복합결제 하신 건 환불대기 상태라 적립금으로 먼저 지급됩니다. 연락처 010-1234-5678 맞으시죠?'), [tr, setTr] = useState<any>(null)
  const can = me.features.includes('km')
  const all = list || []
  const terms = all.filter((k) => k.kind === 'term'), stops = all.filter((k) => k.kind === 'stop')
  const refresh = () => { qc.invalidateQueries({ queryKey: ['keywords'] }); qc.invalidateQueries({ queryKey: ['keywords-eff'] }); qc.invalidateQueries({ queryKey: ['keywords-voc'] }) }
  const save = async () => { try { await api(edit.id ? `/keywords/${edit.id}` : '/keywords', { method: edit.id ? 'PUT' : 'POST', json: edit }); setMsg('저장했습니다. 다음 발화부터 바로 적용합니다'); setEdit(null); refresh() } catch (e: any) { setMsg(e.message) } }
  const del = async () => { try { await api(`/keywords/${edit.id}`, { method: 'DELETE' }); setMsg('삭제했습니다'); setEdit(null); refresh() } catch (e: any) { setMsg(e.message) } }
  const addMany = async (kind: string) => {
    try { const r = await api<any>('/keywords:bulk', { method: 'POST', json: { kind, words: bulk, category: kind === 'term' ? (cat || '') : '자동 추출 제외' } }); setMsg(`${r.added.length}개 추가${r.skipped.length ? ` · 이미 있거나 너무 긴 ${r.skipped.length}개 건너뜀 (${r.skipped.slice(0, 5).join(', ')})` : ''}`); setBulk(''); refresh() } catch (e: any) { setMsg(e.message) }
  }
  const exclude = async (word: string) => { try { await api('/keywords', { method: 'POST', json: { word, kind: 'stop', category: '자동 추출 제외', stt: false, active: true } }); setMsg(`"${word}" 를 제외어로 등록했습니다`); refresh() } catch (e: any) { setMsg(e.message) } }
  const download = () => { if (!voc) return; const b = new Blob([voc.text], { type: 'text/plain;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'wisen_ko-KR_custom_vocabulary.txt'; a.click(); URL.revokeObjectURL(a.href) }
  const effTerms: string[] = useMemo(() => (eff?.terms || []).map((t: any) => t.word), [eff])
  useEffect(() => { if (!tq.trim()) { setTr(null); return } const t = setTimeout(() => api('/admin/mask-rules/test', { method: 'POST', json: { text: tq } }).then(setTr).catch(() => setTr(null)), 250); return () => clearTimeout(t) }, [tq])
  const hit = (w: string) => !q || w.includes(q)
  const rows = view === 'term' ? terms.filter((k) => hit(k.word) && (!cat || k.category === cat)) : view === 'stop' ? stops.filter((k) => hit(k.word)) : (eff?.terms || []).filter((t: any) => hit(t.word))
  const blank = (kind: string) => ({ word: '', kind, category: kind === 'term' ? (cat || '') : '자동 추출 제외', display: '', stt: kind === 'term', active: true, memo: '' })
  const testTerms = effTerms.filter((w) => tr?.masked?.includes(w))
  return (
    <>
      <HeadActions><span className="badge p">업무용어 {eff?.total ?? '…'}개 적용 중</span>{can && <><button onClick={() => setEdit(blank('term'))}><Ic n="plus" />업무용어 추가</button><button onClick={() => setEdit(blank('stop'))}><Ic n="plus" />제외어 추가</button></>}</HeadActions>
      <div className="page" style={{ paddingBottom: 0 }}>
        <Stats items={[['적용 중 업무용어', eff?.total ?? '…', '', '#08806d'], ['상담유형에서 자동', eff?.bySource?.type ?? '…', '', '#0196ff'], ['KMS 말머리에서 자동', eff?.bySource?.kms ?? '…', '', '#7a5af8'], ['등록 업무용어', terms.length, '', '#2f5bff'], ['제외어', stops.length, '', '#98a2b3'], ['STT 사전 내보내기', voc?.count ?? '…', voc ? `${(voc.bytes / 1024).toFixed(1)}KB / 50KB` : '', '#f79009']]} />
      </div>
      <Two id="kw2" def={1000} min={560} max={1400}>
        <div className="card">
          <h2 className="c-none"><HIc n="layers" />키워드 <span className="r"><Chips value={view} onChange={(v) => { setView(v); setEdit(null) }} options={[['term', `등록 업무용어 ${terms.length}`], ['stop', `제외어 ${stops.length}`], ['all', `적용 중 전체 ${eff?.total ?? ''}`]]} /></span></h2>
          <div className="row" style={{ gap: 8 }}>
            <input type="search" className="full" style={{ flex: 1 }} placeholder="키워드 검색" value={q} onChange={(e) => setQ(e.target.value)} />
            {view === 'term' && <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">모든 분류</option>{CATS.map((c) => <option key={c}>{c}</option>)}</select>}
          </div>
          {view !== 'all' ? <div className="tw" style={{ marginTop: 10 }}><table className="lt"><thead><tr><th style={{ width: 54 }}>#</th><th>키워드</th>{view === 'term' && <><th style={{ width: 120 }}>분류</th><th style={{ width: 120 }}>STT 사전</th></>}<th>메모</th></tr></thead>
            <tbody>{rows.map((k: any) => <tr key={k.id} data-click className={(edit?.id === k.id ? 'sel ' : '') + (k.active ? '' : 'off')} onClick={() => setEdit({ ...k })}>
              <td className="n">{k.id}</td><td><b>{k.word}</b>{k.display && k.display !== k.word ? <span className="mute" style={{ fontSize: 12 }}> → {k.display}</span> : null}{!k.active && <span className="badge" style={{ marginLeft: 6 }}>사용 안 함</span>}</td>
              {view === 'term' && <><td className="mute" style={{ fontSize: 12.5 }}>{k.category}</td><td style={{ fontSize: 12.5 }}>{k.stt ? (voc?.skipped?.some((s: any) => s.id === k.id) ? <span className="b">표기 불가</span> : '내보냄') : <span className="mute">안 함</span>}</td></>}
              <td className="mute" style={{ fontSize: 12.5 }}>{k.memo}</td></tr>)}</tbody></table></div>
            : <div style={{ marginTop: 10 }}>
              <div className="kwall">{rows.map((t: any) => <span key={t.word} className={'kw ' + t.source} title={SRC[t.source]}>{t.word}<small>{SRC[t.source]}</small>{can && t.source !== 'user' && <button className="x" title="제외어로 등록" onClick={() => exclude(t.word)}>×</button>}</span>)}</div>
              {eff?.excluded?.length ? <><h3 className="mute" style={{ fontSize: 13, margin: '14px 0 6px' }}>제외어 때문에 빠진 자동 추출 후보 {eff.excluded.length}개</h3><div className="kwall">{eff.excluded.filter(hit).map((w: string) => <span key={w} className="kw off">{w}</span>)}</div></> : null}
            </div>}
          <p className="note">업무용어는 상담 대화록 밑줄, TA 키워드, 추천 근거 강조에 쓰고 STT 커스텀 어휘 파일로 내보냅니다. 상담유형 이름과 KMS 제목의 [말머리]는 자동으로 업무용어가 되고, 너무 흔한 말은 제외어로 뺍니다. 고객 표현을 표준 용어로 바꾸는 동의어는 검색·학습 설정에서 관리합니다.</p>
        </div>
        <div className="rcol">
          <div className="card">
            <h2 className="c-vio"><HIc n="edit" />{edit ? (edit.kind === 'term' ? '업무용어' : '제외어') + (edit.id ? ' 편집' : ' 추가') : '키워드 편집'} {edit?.id ? <span className="r">#{edit.id}</span> : null}</h2>
            {edit ? <div className="form">
              <label><span>키워드</span><input type="text" value={edit.word} onChange={(e) => setEdit({ ...edit, word: e.target.value })} placeholder={edit.kind === 'term' ? '예: 선택적복지' : '예: 문의'} /></label>
              {edit.kind === 'term' && <div className="g2">
                <label><span>분류</span><input type="text" list="kwcats" value={edit.category || ''} onChange={(e) => setEdit({ ...edit, category: e.target.value })} /><datalist id="kwcats">{CATS.map((c) => <option key={c} value={c} />)}</datalist></label>
                <label><span>STT 사전 표기 <small className="mute">비우면 키워드 그대로</small></span><input type="text" value={edit.display || ''} onChange={(e) => setEdit({ ...edit, display: e.target.value })} placeholder="예: H.Point" /></label>
              </div>}
              <label><span>메모</span><input type="text" value={edit.memo || ''} onChange={(e) => setEdit({ ...edit, memo: e.target.value })} /></label>
              <div className="row" style={{ gap: 16 }}>
                {edit.kind === 'term' && <label className="chk2"><input type="checkbox" checked={edit.stt} onChange={(e) => setEdit({ ...edit, stt: e.target.checked })} /> STT 사전에 넣기</label>}
                <label className="chk2"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> 사용</label>
              </div>
              {can && <div className="row end">{edit.id && <button className="sm" onClick={del}>삭제</button>}<span style={{ flex: 1 }} /><button onClick={() => setEdit(null)}>취소</button><button className="pri" onClick={save}>저장</button></div>}
            </div> : <>
              <p className="empty" style={{ marginBottom: 10 }}>목록에서 키워드를 고르거나 새로 추가하세요.</p>
              {can && view !== 'all' && <div className="form"><label><span>{view === 'term' ? '업무용어' : '제외어'} 여러 개 추가 <small className="mute">쉼표나 줄바꿈으로 구분{view === 'term' && cat ? ` · 분류 ${cat}` : ''}</small></span><textarea rows={3} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={view === 'term' ? '선택적복지, 복지카드, 이지체크' : '문의, 방법'} /></label><div className="row end"><button className="pri" disabled={!bulk.trim()} onClick={() => addMany(view)}>추가</button></div></div>}
            </>}
            {msg && <div className="flash" style={{ marginTop: 12 }}>{msg}</div>}
          </div>
          <div className="card">
            <h2 className="c-ok"><HIc n="msg" />대화록 표시 시험 <span className="sub">업무용어 밑줄 · 개인정보 마스킹</span></h2>
            <textarea rows={3} style={{ width: '100%' }} value={tq} onChange={(e) => setTq(e.target.value)} />
            {tr && <div className="kwtest"><Utter t={tr.masked} terms={effTerms} /></div>}
            {tr && <p className="note" style={{ marginTop: 6 }}>업무용어 {testTerms.length}개{testTerms.length ? ` (${testTerms.slice(0, 8).join(', ')})` : ''} · 마스킹 {tr.count}건{tr.hits.length ? ` (${tr.hits.map((h: any) => h.name + ' ' + h.count).join(', ')})` : ''}</p>}
          </div>
          <div className="card">
            <h2 className="c-warn"><HIc n="download" />STT 사전 내보내기 <span className="sub">Amazon Connect · Contact Lens 커스텀 어휘</span></h2>
            {voc && <>
              <p style={{ margin: '0 0 8px' }}>업무용어 <b>{voc.count}</b>개 · {(voc.bytes / 1024).toFixed(1)}KB {voc.bytes > voc.limitBytes ? <span className="b">(50KB 초과, 나눠서 등록)</span> : <span className="mute">/ 50KB</span>}</p>
              {voc.skipped.length > 0 && <p className="note b" style={{ marginTop: 0 }}>표기 때문에 뺀 {voc.skipped.length}개: {voc.skipped.map((s: any) => s.word).join(', ')} · {voc.skipped[0].why}</p>}
              <div className="row end"><button className="pri" onClick={download} disabled={!voc.count}><Ic n="download" />txt 받기</button></div>
            </>}
            <p className="note">탭으로 나눈 Phrase · IPA · SoundsLike · DisplayAs 형식입니다. 한국어는 Phrase 만 쓰고(IPA·SoundsLike 는 무시됨), 한글·영문 소문자·하이픈·마침표만 쓸 수 있어 숫자·공백이 든 용어는 뺍니다. Amazon Connect 콘솔의 어휘(Vocabularies)에 ko-KR 기본 어휘로 올리면 Contact Lens 실시간·통화 후 분석에 함께 적용됩니다.</p>
          </div>
        </div>
      </Two>
    </>
  )
}
