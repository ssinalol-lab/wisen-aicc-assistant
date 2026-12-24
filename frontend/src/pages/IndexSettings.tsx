import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, ms } from '../lib/api'
import type { Me, Rec } from '../lib/types'
import { Mark } from '../components/Hl'
import { HIc, Ic } from '../components/Ic'

export default function IndexSettings({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data: st } = useQuery({ queryKey: ['index'], queryFn: () => api('/search/index') })
  const { data: s } = useQuery({ queryKey: ['settings'], queryFn: () => api('/search/settings') })
  const { data: fb } = useQuery({ queryKey: ['feedback'], queryFn: () => api<any[]>('/search/feedback') })
  const { data: logs } = useQuery({ queryKey: ['audit'], queryFn: () => api<any[]>('/audit-logs') })
  const [v, setV] = useState<any>(null), [msg, setMsg] = useState(''), [tq, setTq] = useState(''), [tr, setTr] = useState<any>(null)
  useEffect(() => { if (s) setV(s) }, [s])
  useEffect(() => { if (!tq.trim()) { setTr(null); return } const t = setTimeout(() => api(`/search/settings`).then(() => api(`/kms/search?q=${encodeURIComponent(tq)}&topK=5`).then(setTr)), 250); return () => clearTimeout(t) }, [tq, s])
  const save = async (part: any, done: string) => { try { await api('/search/settings', { method: 'PUT', json: part }); setMsg(done); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) } }
  const rebuild = async () => { try { const r = await api('/search/index:rebuild', { method: 'POST' }); setMsg(`재색인 완료 · ${ms(r.buildMs)}`); qc.invalidateQueries() } catch (e: any) { setMsg(e.message) } }
  const can = me.features.includes('km')
  if (!v) return null
  return (
    <div className="page iset">
      <section className="stack">
        <div className="card"><h2 className="ai"><HIc n="search" />검색 색인 (벡터 + 키워드) <span className="r"><span className="badge g dot">학습 완료</span> {st ? new Date(st.builtAtMillis).toLocaleString('ko-KR') : ''}</span></h2>
          <div className="stats"><div><b>{st?.docs}</b><span>지식 문서</span></div><div><b>{st?.chunks}</b><span>검색 조각(청크)</span></div><div><b>{st?.used?.toLocaleString()}</b><span>벡터 사용 차원 / 4,096</span></div><div><b>{st?.vocab?.toLocaleString()}</b><span>키워드 어휘</span></div><div><b>{ms(st?.buildMs)}</b><span>마지막 학습 소요</span></div></div>
          <div className="bar6" style={{ height: 8, margin: "14px 0 4px" }}><i style={{ width: "100%" }} /></div><div className="row end"><button className="pri" disabled={!can} onClick={rebuild}><Ic n="spark" />다시 학습 (재색인)</button></div>
          <p className="note">지식을 추가·수정하면 서버가 자동으로 다시 학습합니다. 지금은 문자 2·3글자 해시 벡터(4,096차원)와 BM25 키워드 색인을 서버 메모리에 만들고, 운영에서는 임베딩 서버(IF-19)와 PostgreSQL pgvector 가 같은 자리를 맡습니다.</p></div>
        <div className="card"><h2 className="c-vio"><HIc n="sliders" />검색·추천 설정</h2>
          <div className="fld2"><label>키워드 ↔ 의미</label><input type="range" min={0} max={1} step={0.05} value={v.alpha} onChange={(e) => setV({ ...v, alpha: +e.target.value })} /><b>{v.alpha}</b></div>
          <div className="fld2"><label>추천 개수</label><input type="range" min={1} max={6} step={1} value={v.topk} onChange={(e) => setV({ ...v, topk: +e.target.value })} /><b>{v.topk}</b></div>
          <div className="fld2"><label>최소 적합도</label><input type="range" min={0} max={0.5} step={0.01} value={v.minScore} onChange={(e) => setV({ ...v, minScore: +e.target.value })} /><b>{v.minScore}</b></div>
          <p className="note">키워드 쪽으로 갈수록 BM25, 의미 쪽으로 갈수록 벡터 유사도를 더 반영합니다.</p>
          <div className="row"><button className="pri" disabled={!can} onClick={() => save({ alpha: v.alpha, topk: v.topk, minScore: v.minScore }, '설정을 저장했습니다')}>설정 저장</button></div>
          <h2 className="c-none" style={{ marginTop: 18 }}><HIc n="search" />검색 시험</h2>
          <input type="text" placeholder="예: 휴대폰 결제 취소했는데 환불이 안 돼요" style={{ width: '100%' }} value={tq} onChange={(e) => setTq(e.target.value)} />
          {tr && <table className="lt" style={{ marginTop: 8 }}><thead><tr><th>지식</th><th>키워드</th><th>벡터</th><th>최종</th></tr></thead>
            <tbody>{tr.items.map((r: Rec) => <tr key={r.n}><td><b>#{r.n}</b> {r.title}<div className="mute" style={{ fontSize: 12 }}><Mark s={r.evidence} words={tr.tokens} /></div></td><td>{r.keywordScore.toFixed(2)}</td><td>{r.vectorScore.toFixed(2)}</td><td className="wt">{r.raw.toFixed(3)}</td></tr>)}</tbody></table>}
        </div>
        <div className="card dict"><h2 className="c-ok"><HIc n="book" />동의어 사전</h2>
          <label className="fld">동의어 (고객 표현=표준 용어, 한 줄에 하나)</label>
          <textarea placeholder={'비번=비밀번호\n포인트몰=복지몰'} value={v.synonyms} onChange={(e) => setV({ ...v, synonyms: e.target.value })} />
          <div className="row"><button className="pri" disabled={!can} onClick={() => save({ synonyms: v.synonyms }, '동의어를 저장하고 재학습했습니다')}>동의어 저장 후 재학습</button></div>
          <p className="note">업무용어(대화록 밑줄·TA 키워드·STT 사전)와 자동 추출 제외어는 <Link to="/admin/keywords">지식 관리 &gt; 키워드 관리</Link>에서 관리합니다.{v.terms?.trim() ? ` 예전에 여기서 넣은 업무용어 ${v.terms.split(/[\n,]/).filter((x: string) => x.trim()).length}개도 계속 적용됩니다.` : ''}</p>
        </div>
        {msg && <div className="flash">{msg}</div>}
      </section>
      <section className="stack">
        <div className="card"><h2 className="c-warn"><HIc n="star" />관리자 피드백 반영</h2>
          {fb?.length ? <><ul className="hist">{fb.map((x) => <li key={x.n}>KMS #{x.n} {x.title} <b className={x.score > 0 ? 'g' : 'b'}>{x.score > 0 ? '+' : ''}{x.score}</b></li>)}</ul>
            <div className="row"><button disabled={!can} onClick={async () => { await api('/search/feedback', { method: 'DELETE' }); qc.invalidateQueries() }}>피드백 초기화</button></div></>
            : <p className="empty">추천 카드의 적합·부적합 평가가 다음 추천 순위에 반영됩니다.</p>}</div>
        <div className="card"><h2 className="c-none"><HIc n="clock" />변경 이력</h2>
          <div id="alog">{logs?.length ? <ul className="hist">{logs.slice(0, 100).map((l) => <li key={l.id}><span className="mute">{new Date(l.at).toLocaleString('ko-KR')} · {l.actor}</span> {l.message}</li>)}</ul> : <p className="empty">아직 없음</p>}</div></div>
      </section>
    </div>
  )
}
