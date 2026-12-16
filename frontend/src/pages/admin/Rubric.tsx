import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Two } from '../../components/Split'
import { api } from '../../lib/api'
import type { Me } from '../../lib/types'
import { HeadActions } from '../../components/Ui'

const METHOD: Record<string, string> = { kw_all: '키워드 그룹 모두', kw_any: '키워드 하나 이상', kw_ban: '금지어 없음', order: '순서 (먼저 확인)', kms: 'KMS 근거 일치', cond: '조건 숫자 안내', pii: '개인정보 복창 없음', ipcc: 'IPCC 통계 (전사 외)' }
const SCOPE: Record<string, string> = { all: '통화 전체', first: '앞부분', last: '끝부분' }
const TH: [string, string, number, number, number][] = [['pass', '합격 점수', 50, 100, 1], ['review', '2차 검수 기준', 50, 100, 1], ['conf', 'AI 판단 신뢰도', 0, 100, 5], ['S', 'S 이상', 80, 100, 1], ['A', 'A 이상', 70, 100, 1], ['B', 'B 이상', 60, 100, 1], ['C', 'C 이상', 50, 100, 1]]

/** 통합 어드민 · 평가기준(루브릭) 편집. 저장하면 새 판이 되고, 재채점은 따로 누른다. */
export default function Rubric({ me }: { me: Me }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['rubric'], queryFn: () => api('/rubrics/default') })
  const { data: vers } = useQuery({ queryKey: ['rubric-versions'], queryFn: () => api<any[]>('/rubrics/default/versions') })
  const [r, setR] = useState<any>(null), [sel, setSel] = useState<string | null>(null), [memo, setMemo] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (data && !r) setR(structuredClone(data.rubric)) }, [data, r])
  if (!r) return <div className="page"><p className="empty">불러오는 중…</p></div>
  const can = me.features.includes('rubric')
  const sum = r.items.filter((i: any) => i.on).reduce((s: number, i: any) => s + (+i.w || 0), 0)
  const dirty = JSON.stringify(r) !== JSON.stringify(data.rubric)
  const item = r.items.find((i: any) => i.id === sel)
  const setItem = (k: string, v: any) => setR({ ...r, items: r.items.map((i: any) => i.id === sel ? { ...i, [k]: v } : i) })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['rubric'] }); qc.invalidateQueries({ queryKey: ['rubric-versions'] }); qc.invalidateQueries({ queryKey: ['qa'] }); qc.invalidateQueries({ queryKey: ['dash'] }) }
  const save = async () => {
    try { const nr = await api('/rubrics/default', { method: 'PUT', json: { rubric: r, memo } }); setR(structuredClone(nr)); setMemo(''); setMsg(`${nr.version}판으로 저장했습니다. 새 통화부터 적용되며, 지난 통화는 [재채점]으로 다시 매길 수 있습니다.`); refresh() } catch (e: any) { setMsg(e.message) }
  }
  const rescore = async () => {
    setBusy(true)
    try { const x = await api('/rubrics/default:rescore', { method: 'POST' }); setMsg(`${x.version}판 기준으로 ${x.rescored}건을 다시 채점했습니다 (검수 완료·이의제기 ${x.kept}건은 그대로).`); refresh() } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }
  const load = async (v: number) => { try { const old = await api(`/rubrics/default/versions/${v}`); setR({ ...old, version: data.rubric.version }); setMemo(`${v}판으로 되돌림`); setMsg(`${v}판 내용을 불러왔습니다. 저장하면 새 판으로 적용됩니다.`) } catch (e: any) { setMsg(e.message) } }
  const addItem = () => { const id = 'item' + (r.items.length + 1); setR({ ...r, items: [...r.items, { id, a: '업무처리', n: '새 항목', w: 0, m: 'kw_any', s: 'all', k: 0, kw: '', tip: '', crit: false, on: true }] }); setSel(id) }
  const delItem = () => { setR({ ...r, items: r.items.filter((i: any) => i.id !== sel) }); setSel(null) }
  const areas = [...new Set(r.items.map((i: any) => i.a))] as string[]
  const areaCls = (a: string) => ['v', 'p', 'c', 'g', 'w'][Math.max(0, areas.indexOf(a)) % 5]
  const maxW = Math.max(20, ...r.items.map((i: any) => +i.w || 0))
  const groups = (item?.kw || '').split('\n').map((g: string) => g.split('|').map((x) => x.trim()).filter(Boolean)).filter((g: string[]) => g.length)
  return (
    <>
      <HeadActions>
        <span className="badge g dot">{data.rubric.version}판 적용 중</span>
        <span className="badge">엔진 {data.engine === 'llm' ? `WiseN sLLM (${data.model})` : '규칙'}</span>
        {can && <>
          <input type="text" className="memo" placeholder="변경 사유 (이력에 남습니다)" value={memo} onChange={(e) => setMemo(e.target.value)} />
          <button disabled={!dirty} onClick={() => { setR(structuredClone(data.rubric)); setMsg('') }}>변경 취소</button>
          <button disabled={busy || dirty} onClick={rescore}>{busy ? '재채점 중…' : '지난 통화 재채점'}</button>
          <button className="pri" disabled={!dirty} onClick={save}>새 판으로 저장</button>
        </>}
      </HeadActions>
      {msg && <div className="page" style={{ paddingBottom: 0 }}><div className="flash">{msg}</div></div>}
      <Two id="rubric" def={1000} min={640} max={1400}>
        <div className="stack">
          <div className="card">
            <h2>평가 항목 <span className="sub">{r.name} · {r.items.length}개 항목</span><span className="r"><span className={'badge dot ' + (sum === 100 ? 'g' : 'b')}>배점 합 {sum} / 100</span>{can && <button className="ghost sm" onClick={addItem}>+ 항목 추가</button>}</span></h2>
            <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th style={{ width: 64 }}>사용</th><th style={{ width: 120 }}>영역</th><th>항목</th><th>평가 방식</th><th style={{ width: 220 }}>배점</th></tr></thead>
              <tbody>{r.items.map((i: any) => <tr key={i.id} data-click className={(sel === i.id ? 'sel ' : '') + (i.on ? '' : 'off')} onClick={() => setSel(i.id)}>
                <td><input type="checkbox" aria-label={`${i.n} 사용`} checked={i.on} disabled={!can} onClick={(e) => e.stopPropagation()} onChange={(e) => setR({ ...r, items: r.items.map((x: any) => x.id === i.id ? { ...x, on: e.target.checked } : x) })} /></td>
                <td><span className={'badge ' + areaCls(i.a)}>{i.a}</span></td>
                <td><b>{i.n}</b>{i.crit && <span className="badge b" style={{ marginLeft: 6 }}>중대</span>}</td>
                <td className="mute">{METHOD[i.m] || i.m}</td>
                <td><div className="wtb"><div className="bar6"><i style={{ width: `${100 * (+i.w || 0) / maxW}%` }} /></div><b>{i.w}점</b></div></td></tr>)}</tbody></table></div>
          </div>
          <div className="card">
            <h2 className="c-warn">판정 기준 <span className="sub">합격 기준 미만이면 불합격, 검수 기준 미만·중대 항목 감점·AI 신뢰도 하한 미만이면 2차 검수</span></h2>
            <div className="ths">{TH.map(([k, n, lo, hi, st], ix) => <label className="th" key={k}>
              <span><i style={{ background: ['#2f5bff', '#f79009', '#7a5af8', '#12b76a', '#12b76a', '#0ba5ec', '#98a2b3'][ix] }} />{n}</span>
              <b>{r.th[k]}<small>{k === 'conf' ? '%' : '점'}</small></b>
              <input type="range" min={lo} max={hi} step={st} disabled={!can} value={r.th[k]} onChange={(e) => setR({ ...r, th: { ...r.th, [k]: +e.target.value } })} aria-label={n} /></label>)}</div>
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h2 className="c-vio">항목 편집 <span className="r">{item ? `${item.id} · ${item.n}` : ''}</span></h2>
            {item ? <div className="form">
              <div className="g3">
                <label><span>영역</span><input type="text" value={item.a} disabled={!can} onChange={(e) => setItem('a', e.target.value)} /></label>
                <label><span>항목 이름</span><input type="text" value={item.n} disabled={!can} onChange={(e) => setItem('n', e.target.value)} /></label>
                <label className="w110"><span>배점</span><input type="number" min={0} max={100} value={item.w} disabled={!can} onChange={(e) => setItem('w', +e.target.value)} /></label>
              </div>
              <div className="g2">
                <label><span>평가 방식</span><select value={item.m} disabled={!can} onChange={(e) => setItem('m', e.target.value)}>{Object.entries(METHOD).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                <label><span>평가 범위 · 발화 수</span><div className="g2i"><select value={item.s} disabled={!can} onChange={(e) => setItem('s', e.target.value)}>{Object.entries(SCOPE).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                  <input type="number" min={0} max={20} value={item.k} disabled={!can} onChange={(e) => setItem('k', +e.target.value)} aria-label="범위 발화 수" /></div></label>
              </div>
              <label><span>키워드 그룹 <em>| 같은 뜻 · 줄바꿈 그룹</em></span><textarea rows={3} value={item.kw} disabled={!can} onChange={(e) => setItem('kw', e.target.value)} placeholder={'예: 감사합니다|안녕하세요\n이지웰|고객센터'} /></label>
              {groups.length > 0 && <div className="kwg">{groups.map((g: string[], gi: number) => <div key={gi}><em>그룹 {gi + 1}</em>{g.map((k) => <span key={k} className="chip">{k}</span>)}</div>)}</div>}
              <label><span>코칭 문구</span><textarea rows={3} value={item.tip} disabled={!can} onChange={(e) => setItem('tip', e.target.value)} /></label>
              <label className="crit"><div><b>중대 항목</b><small>감점되면 점수와 관계없이 2차 검수로 보냅니다</small></div><input type="checkbox" className="sw" checked={item.crit} disabled={!can} onChange={(e) => setItem('crit', e.target.checked)} /></label>
              {can && <div className="row end"><button className="sm" onClick={delItem}>항목 삭제</button></div>}
            </div> : <p className="empty">왼쪽에서 항목을 고르면 키워드·범위·코칭 문구를 고칠 수 있습니다.</p>}
          </div>
          <div className="card">
            <h2 className="c-none">변경 이력 <span className="r">{vers?.length ?? 0}판</span></h2>
            <ol className="rail">{(vers || []).map((v) => <li key={v.version} className={v.current ? 'cur' : ''}>
              <div className="h"><b>v{v.version}</b>{v.current && <span className="badge g">현재</span>}<span className="mute">{new Date(v.at).toLocaleString('ko-KR')} · {v.byName}</span>{can && !v.current && <button className="ghost sm" onClick={() => load(v.version)}>불러오기</button>}</div>
              <p>{v.memo || '-'}</p></li>)}</ol>
          </div>
        </div>
      </Two>
    </>
  )
}
