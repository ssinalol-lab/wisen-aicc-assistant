import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import type { Me } from '../../lib/types'
import { Splitter } from '../../components/Split'
import { StatusBadge } from '../../components/Badges'
import { grade, type RItem, type Rub } from '../../lib/qa'
import { useRubrics } from '../../lib/useQa'
import { HIc, Ic } from '../../components/Ic'

const MN: Record<string, string> = { kw_all: '키워드 모두 포함', kw_any: '키워드 하나 이상', kw_ban: '금지어 (감지 시 0점)', order: '순서 (앞쪽 N번째 발화 안)', kms: 'KMS 일치 (의미 유사도)', cond: '핵심 조건 (기간·금액·횟수)', pii: '개인정보 복창 (감지 시 0점)', ipcc: 'IPCC 통계 (전사 외)' }
const SN: Record<string, string> = { all: '통화 전체', first: '처음', last: '마지막' }
const MODE_NOTE: Record<string, string> = {
  kw_all: '줄마다 한 묶음입니다. 모든 묶음이 나와야 만점, 일부만 나오면 비율만큼 점수를 줍니다.', kw_any: '키워드 중 하나라도 나오면 만점입니다.',
  kw_ban: '하나라도 나오면 0점이고 근거 발화를 표시합니다. 중대 항목이면 2차 검수로 보냅니다.', order: 'N번째 상담사 발화 안에 나오면 만점, 늦게 나오면 절반입니다. N은 오른쪽 칸에 적습니다.',
  kms: '상담사 안내와 추천 1순위 지식의 근거 문단을 벡터 유사도로 비교합니다.', cond: '추천 지식 근거 문단의 기간·금액·횟수 중 N개 이상을 숫자로 안내하면 만점입니다.',
  pii: '상담사가 전화번호·생년월일·사번 전체를 말하면 0점입니다.', ipcc: '통화 전사가 아니라 IPCC 통계로 따로 산출합니다.',
}
const STD_NOTE: Record<string, React.ReactNode> = {
  KSQI: <><b>KSQI 콜센터 부문</b>의 5개 차원(수신여건·맞이인사·상담태도·업무처리·종료태도)과 공감 영역을 통화 전사로 평가할 수 있게 옮긴 기준입니다. 수신여건은 IPCC 통계로 따로 산출하고, 기본안의 합격 점수는 KSQI 우수 콜센터 기준인 91점입니다.</>,
  'KS-CQI': <><b>KS-CQI</b> 평가 체계를 따르는 루브릭입니다. 항목·배점·합격 점수는 발주사 평가표에 맞춰 직접 정합니다.</>,
}
const SL: [keyof Rub['th'], string, number, number, number][] = [['pass', '합격 점수', 50, 100, 1], ['review', '2차 검수 기준', 50, 100, 1], ['conf', 'AI 판단 신뢰도', 0, 100, 5]]
const GR: [keyof Rub['th'], string, number][] = [['S', 'S 이상', 80], ['A', 'A 이상', 70], ['B', 'B 이상', 60], ['C', 'C 이상', 40]]
const csvQ = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }

/** 데모 "품질 관리 · 평가기준 (루브릭)": 루브릭 목록·적용 팀·버전 이력 | 평가 표준·채점 엔진·판정 기준 | 평가 항목 | 시험 채점·변경 이력. */
export default function Rubric({ me }: { me: Me }) {
  const qc = useQueryClient()
  const ref = useRef<HTMLElement>(null)
  const { data: S } = useRubrics()
  const [sel, setSel] = useState<string | null>(null), [D, setD] = useState<Rub | null>(null), [note, setNote] = useState('')
  const [mode, setMode] = useState<null | 'new' | 'ren'>(null), [nm, setNm] = useState(''), [ds, setDs] = useState(''), [delArm, setDelArm] = useState(false)
  const [edit, setEdit] = useState<{ i: number | null; I: RItem } | null>(null)
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [prompt, setPrompt] = useState<string | null>(null)
  const [scn, setScn] = useState('S01'), [vr, setVr] = useState('')
  const cur = S?.list.find((x) => x.id === sel) || S?.list.find((x) => x.id === S.def)
  const { data: vers = [] } = useQuery({ enabled: !!cur, queryKey: ['rub-vers', cur?.id, cur?.version], queryFn: () => api<any[]>(`/rubrics/${cur!.id}/versions`) })
  const { data: scns = [] } = useQuery({ queryKey: ['scenarios'], queryFn: () => api<{ id: string; title: string }[]>('/scenarios') })
  const { data: logs = [] } = useQuery({ queryKey: ['audit', 'rubric'], queryFn: () => api<any[]>('/audit-logs?target=rubric').catch(() => []) })
  useEffect(() => { if (cur && (!D || D.id !== cur.rubric.id || D.version !== cur.rubric.version) && !dirtyRef.current) setD(structuredClone(cur.rubric)) }, [cur?.id, cur?.version]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirtyRef = useRef(false)
  const dirty = !!(D && cur && JSON.stringify([D.std, D.items, D.th]) !== JSON.stringify([cur.rubric.std, cur.rubric.items, cur.rubric.th]))
  dirtyRef.current = dirty
  const { data: test } = useQuery({ enabled: !!D, queryKey: ['rub-test', JSON.stringify(D), scn, vr], queryFn: () => api<any>('/rubrics/test', { method: 'POST', json: { rubric: D, scenarioId: scn, variants: vr ? [vr] : [] } }), placeholderData: (p) => p })
  if (!S || !cur || !D) return <div className="page"><p className="empty">불러오는 중…</p></div>
  const can = me.features.includes('rubric')
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg((x) => (x === m ? '' : x)), 6000) }
  const refresh = () => { for (const k of ['rubrics', 'rub-vers', 'qa', 'audit', 'dash']) qc.invalidateQueries({ queryKey: [k] }) }
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f() } catch (e: any) { flash(e.message) } finally { setBusy(false) } }
  const pick = (id: string, list = S.list) => { dirtyRef.current = false; setSel(id); const x = list.find((y) => y.id === id); if (x) setD(structuredClone(x.rubric)); setMode(null); setDelArm(false); setNote('') }

  const save = (memo: string, r: Rub = D) => run(async () => {
    const o = await api<any>(`/rubrics/${cur.id}`, { method: 'PUT', json: { rubric: r, memo: note.trim() || memo } })
    dirtyRef.current = false; setNote(''); const x = o.list.find((y: any) => y.id === cur.id); if (x) setD(structuredClone(x.rubric))
    qc.setQueryData(['rubrics'], o); refresh(); flash(`${cur.name} v${x?.version}으로 저장했습니다. 이 루브릭을 쓰는 팀의 통화 ${o.rescored}건을 다시 채점했습니다.`)
  })
  const setTeam = (t: string, on: boolean) => run(async () => {
    const teams = on ? [...cur.teams, t] : cur.teams.filter((x) => x !== t)
    await api(`/rubrics/${cur.id}/teams`, { method: 'PUT', json: { teams } }); refresh()
    flash(`${t}은(는) 이제 ${on ? cur.name : S.list.find((y) => y.id === S.def)!.name}으로 평가합니다. 다시 채점했습니다.`)
  })
  const okSet = () => run(async () => {
    if (!nm.trim()) throw new Error('루브릭 이름을 적어 주세요')
    if (mode === 'new') { const o = await api<any>('/rubrics', { method: 'POST', json: { name: nm.trim(), desc: ds.trim(), copyFrom: cur.id } }); qc.setQueryData(['rubrics'], o); const nx = o.list.find((y: any) => y.name === nm.trim()); if (nx) pick(nx.id, o.list); flash(`${nm}을 만들었습니다. 적용 팀을 고르면 그 팀 통화를 이 기준으로 평가합니다.`) }
    else { await api(`/rubrics/${cur.id}/meta`, { method: 'PUT', json: { name: nm.trim(), desc: ds.trim() } }); flash('이름·설명을 바꿨습니다.') }
    setMode(null); refresh()
  })
  const mkDef = () => run(async () => { await api(`/rubrics/${cur.id}/default`, { method: 'POST' }); refresh(); flash(`${cur.name}을 기본 루브릭으로 지정했습니다.`) })
  const del = () => {
    if (!delArm) { setDelArm(true); setTimeout(() => setDelArm(false), 4000); return }
    run(async () => { await api(`/rubrics/${cur.id}`, { method: 'DELETE' }); setDelArm(false); pick(S.def); refresh(); flash(`${cur.name}을 삭제했습니다. 적용 팀은 기본 루브릭으로 평가합니다.`) })
  }
  const loadVer = (v: number) => run(async () => { const o = await api<Rub>(`/rubrics/${cur.id}/versions/${v}`); setD({ ...o, id: D.id, version: D.version }); setNote(`v${v} 기준으로 되돌림`); flash(`v${v} 기준을 불러왔습니다. 저장하면 v${cur.version + 1}로 남습니다.`) })
  const restore = () => run(async () => { const o = await api<Rub>('/rubrics/defaults'); const r = { ...D, std: o.std, items: o.items, th: o.th }; setD(r); await save('평가기준 기본값(KSQI 5개 차원) 복원', r) })
  const exp = () => {
    const rows = [['영역', '항목', '배점', '평가방식', '범위', 'N', '키워드', '권장화법', '중대', '사용'], ...D.items.map((i) => [i.a, i.n, i.w, MN[i.m] || i.m, SN[i.s] || '', i.k, i.kw, i.tip, i.crit ? 'Y' : '', i.on ? 'Y' : 'N'])]
    const b = new Blob(['﻿' + rows.map((r) => r.map(csvQ).join(',')).join('\n')], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `QA_평가기준_${cur.name}_v${cur.version}.csv`; a.click(); URL.revokeObjectURL(a.href)
  }
  const okItem = (I: RItem, i: number | null) => { if (!I.n.trim() || !(I.w >= 0)) { flash('항목명과 배점을 확인하세요'); return } const items = [...D.items]; if (i == null) items.push(I); else items[i] = I; const r = { ...D, items }; setD(r); setEdit(null); save(`평가 항목 ${i != null ? '수정' : '추가'}: ${I.n} (${I.w}점)`, r) }
  const delItem = (i: number) => { const n = D.items[i].n; const r = { ...D, items: D.items.filter((_, j) => j !== i) }; setD(r); setEdit(null); save(`평가 항목 삭제: ${n}`, r) }

  const on = D.items.filter((i) => i.on), sum = on.reduce((s, i) => s + (+i.w || 0), 0)
  const free = S.teams.filter((t) => !S.list.some((y) => y.teams.includes(t)))
  const ap = cur.id === S.def ? [...cur.teams, ...free] : cur.teams
  const stds = ['KSQI', 'KS-CQI', '자체 기준', ...(D.std && !['KSQI', 'KS-CQI', '자체 기준'].includes(D.std) ? [D.std] : [])]
  const r = test?.result, g = r ? grade(r.total, D.th) : ''
  return (
    <main id="rub" ref={ref}>
      {msg && <div className="flash" style={{ gridColumn: '1/-1' }}>{msg}</div>}
      <div className="card" id="rsCard">
        <h2><HIc n="clip" />루브릭 목록 · 적용 팀 <span className="r">{S.list.length}개</span></h2>
        <div className="rsG">
          <div>
            <div className="fld2" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}><label htmlFor="rsSel">편집할 루브릭</label>
              <select id="rsSel" value={cur.id} onChange={(e) => pick(e.target.value)}>{S.list.map((y) => <option key={y.id} value={y.id}>{y.name} · v{y.version}{y.id === S.def ? ' (기본)' : ''}</option>)}</select></div>
            <p className="cl" style={{ margin: '8px 0 4px', fontSize: 13.5 }}>{cur.desc ? cur.desc + ' · ' : ''}표준 {cur.rubric.std || '사용자 정의'} · 항목 {cur.rubric.items.filter((i) => i.on).length}개 · 버전 v{cur.version}</p>
            <p className="note" style={{ margin: 0 }}>평가 대상 팀: <b>{ap.length ? ap.join(', ') : '없음'}</b>{cur.id === S.def ? ' · 다른 루브릭에 지정되지 않은 팀은 이 기본 루브릭으로 평가합니다' : ''}</p>
            {can && <div className="tb">
              <button onClick={() => { setMode('new'); setNm(cur.name + ' 복사본'); setDs('') }}>새 루브릭 (현재 기준 복사)</button>
              <button onClick={() => { setMode('ren'); setNm(cur.name); setDs(cur.desc || '') }}>이름·설명 변경</button>
              <button disabled={cur.id === S.def || busy} onClick={mkDef}>기본 루브릭으로 지정</button>
              <button disabled={cur.id === S.def || busy} className={delArm ? 'bad' : ''} onClick={del}>{delArm ? '한 번 더 누르면 삭제' : '삭제'}</button></div>}
            {mode && <div style={{ margin: '6px 0' }}>
              <div className="fld2" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}><label htmlFor="rsNm">루브릭 이름</label><input id="rsNm" value={nm} onChange={(e) => setNm(e.target.value)} placeholder="예: 브랜드몰팀 기준" /></div>
              <div className="fld2" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}><label htmlFor="rsDs">설명</label><input id="rsDs" value={ds} onChange={(e) => setDs(e.target.value)} placeholder="예: 배송·교환 문의 비중이 높은 팀용" /></div>
              <div className="row"><button className="pri" disabled={busy} onClick={okSet}>{mode === 'new' ? '만들기' : '변경'}</button><button onClick={() => setMode(null)}>취소</button></div></div>}
          </div>
          <div>
            <h2><HIc n="users" />적용 팀</h2>
            {S.teams.length ? S.teams.map((t) => { const o = S.list.find((y) => y.teams.includes(t)); return <label key={t} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', margin: '3px 16px 3px 0', fontSize: 14 }}>
              <input type="checkbox" disabled={!can || busy} checked={cur.teams.includes(t)} onChange={(e) => setTeam(t, e.target.checked)} /> <b>{t}</b> <span className="mute" style={{ fontSize: 12 }}>{S.teamAgents[t] || 0}명 · 현재 {o ? o.name : S.list.find((y) => y.id === S.def)?.name}</span></label> })
              : <p className="empty">상담사가 속한 팀이 없습니다.</p>}
            <p className="note">팀마다 루브릭 하나만 적용됩니다. 체크하면 그 팀이 이 루브릭으로 옮겨 오고, 어느 루브릭에도 지정되지 않은 팀은 기본 루브릭으로 평가합니다. 바꾸면 바로 다시 채점합니다.</p>
          </div>
          <div>
            <h2><HIc n="clock" />버전 이력</h2>
            {vers.length ? vers.map((h) => <div key={h.version} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '5px 0', borderBottom: '1px dashed var(--line)', fontSize: 12.5, flexWrap: 'wrap' }}>
              <b>v{h.version}</b><span>{new Date(h.at).toLocaleString('ko-KR')}</span><span>{h.byName}</span><span style={{ flex: 1, minWidth: 140 }}>{h.memo}</span>
              {h.current ? <b className="g">현재</b> : can && <button className="sm" onClick={() => loadVer(h.version)}>이 버전 불러오기</button>}</div>) : <p className="empty">아직 없음</p>}
            <p className="note">저장할 때마다 버전이 하나씩 올라가고, 채점 결과에는 어떤 루브릭의 몇 번째 버전으로 채점했는지 남습니다. 지난 버전을 불러와 저장하면 새 버전으로 되돌릴 수 있습니다.</p>
          </div>
        </div>
      </div>

      <section className="col" id="rbL">
        <div className="card">
          <h2><HIc n="checks" />평가 표준 · {cur.name} v{cur.version}</h2>
          <div className="fld2" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}><label htmlFor="rStd">평가 표준</label>
            <select id="rStd" disabled={!can} value={D.std || '자체 기준'} onChange={(e) => setD({ ...D, std: e.target.value })}>{stds.map((s) => <option key={s} value={s}>{s === 'KSQI' ? 'KSQI 콜센터 부문' : s}</option>)}</select></div>
          <p className="cl" style={{ margin: '8px 0 0', fontSize: 13.5 }}>{STD_NOTE[D.std] || <><b>자체 기준</b>: 팀 업무에 맞춰 항목·배점·합격 점수를 직접 정한 루브릭입니다.</>}</p>
          <p className="note">평가 표준과 아래 판정 기준·평가 항목은 지금 고른 루브릭에만 적용되고, 저장하면 그 루브릭의 새 버전이 됩니다.</p>
          <h2 style={{ marginTop: 12 }}><HIc n="cpu" />채점 엔진 · 모든 루브릭 공통</h2>
          <div className="fld2" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}><label htmlFor="rEng">채점 엔진</label>
            <select id="rEng" value={S.engine} disabled><option value="llm">LLM (평가기준 → 프롬프트){S.model ? ` · ${S.model}` : ''}</option><option value="rule">규칙 엔진</option></select></div>
          <p className="note">{S.engine === 'llm' ? `WiseN sLLM(${S.model})이 평가기준 전체와 전사, 기준 지식을 받아 채점합니다. 응답 실패·형식 오류 시 규칙 엔진 결과로 대체합니다.` : 'sLLM 이 연결되지 않아 규칙 엔진으로 채점합니다. 서버 설정(LLM_BASE_URL)에서 sLLM 을 연결하면 LLM 채점으로 바뀌고, 프롬프트와 응답 형식은 그대로입니다.'}</p>
        </div>
        <div className="card">
          <h2><HIc n="sliders" />판정 기준</h2>
          {SL.map(([k, n, lo, hi, st]) => <div className="fld2" key={k}><label htmlFor={'th_' + k}>{n}</label><input type="range" id={'th_' + k} min={lo} max={hi} step={st} disabled={!can} value={D.th[k]} onChange={(e) => setD({ ...D, th: { ...D.th, [k]: +e.target.value } })} /><b>{D.th[k]}{k === 'conf' ? '%' : '점'}</b></div>)}
          <p className="note">총점이 2차 검수 기준보다 낮거나, “중대 항목”이 감점되거나, AI 판단 신뢰도가 기준보다 낮은 통화는 QA 담당자 검수로 보냅니다.</p>
          <h2 style={{ marginTop: 12 }}><HIc n="trend" />등급 구간</h2>
          {GR.map(([k, n, lo]) => <div className="fld2" key={k}><label htmlFor={'g_' + k}>{n}</label><input type="range" id={'g_' + k} min={lo} max={100} step={1} disabled={!can} value={D.th[k]} onChange={(e) => setD({ ...D, th: { ...D.th, [k]: +e.target.value } })} /><b>{D.th[k]}점</b></div>)}
          {can && <><label className="fld" htmlFor="rNote" style={{ marginTop: 8, display: 'block' }}>변경 메모 (버전 이력에 남김)</label><input id="rNote" style={{ width: '100%' }} placeholder="예: 공감 표현 배점 10 → 15" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="row"><button className="pri" disabled={busy} onClick={() => save(`판정 기준 저장 (합격 ${D.th.pass} · 검수 ${D.th.review} · 신뢰도 ${D.th.conf}%)`)}>{busy ? '저장·재채점 중…' : '새 버전으로 저장 후 재채점'}</button>{dirty && <button onClick={() => setD(structuredClone(cur.rubric))}>변경 취소</button>}</div></>}
          <p className="note">저장 위치: WiseN 서버 DB (QA 담당자 모두에게 같은 기준이 적용됩니다).{dirty ? ' · 저장하지 않은 변경이 있습니다.' : ''}</p>
        </div>
      </section>

      <Splitter target={ref} cssVar="--rL" side="l" def={420} min={320} max={700} storageKey="wisen-cols-rub" label="평가기준 왼쪽 열 너비 조절" />

      <section className="col" id="rbR">
        <div className="card">
          <h2><HIc n="clip" />평가 항목 · {cur.name} v{cur.version} <span className="r">{on.length}개 항목 · 배점 합 {sum}</span></h2>
          <div className="tb">{can && <><button onClick={() => setEdit({ i: null, I: { id: 'i' + Date.now().toString(36), a: '상담태도', n: '', w: 5, m: 'kw_any', s: 'all', k: 1, kw: '', tip: '', crit: false, on: true } })}><Ic n="plus" />항목 추가</button><button disabled={busy} onClick={restore}><Ic n="clock" />기본값 복원</button></>}<button onClick={exp}><Ic n="download" />내보내기</button></div>
          {sum !== 100 && <div className="sumw bad">배점 합이 {sum}점입니다. 100점 기준으로 환산해 채점합니다.</div>}
          <div className="tw" style={{ maxHeight: 'none' }}><table className="lt"><thead><tr><th>영역</th><th>평가 항목</th><th>배점</th><th>평가 방식</th><th>판정 조건</th><th>중대</th><th>사용</th><th></th></tr></thead>
            <tbody>{D.items.map((I, i) => <tr key={I.id}>
              <td>{I.a}</td><td><b>{I.n}</b><div className="mute" style={{ fontSize: 12 }}>{(I.tip || '').slice(0, 60)}{(I.tip || '').length > 60 ? '…' : ''}</div></td><td className="n">{I.w}</td>
              <td>{MN[I.m] || I.m}{/kw_|order/.test(I.m) && <div className="mute" style={{ fontSize: 12 }}>{SN[I.s] || ''}{I.s !== 'all' || I.m === 'order' ? ' ' + I.k + '개' : ''}</div>}</td>
              <td style={{ fontSize: 12.5, maxWidth: 260 }}>{I.kw ? I.kw.replace(/\n/g, ' + ') : I.m === 'kms' ? '추천 지식과 의미 유사도' : I.m === 'cond' ? `근거 문단의 숫자 조건 ${I.k}개 이상` : I.m === 'pii' ? '전화·생년월일·사번 전체 발화' : I.m === 'ipcc' ? 'IPCC 통계' : ''}</td>
              <td>{I.crit && <b className="b">중대</b>}</td><td>{I.on ? <b className="g">사용</b> : <span className="mute">중지</span>}</td>
              <td>{can && <button className="sm" onClick={() => setEdit({ i, I: { ...I } })}>편집</button>}</td></tr>)}</tbody></table></div>
          <p className="note">평가 방식: 키워드 모두 포함(줄마다 한 묶음, | 는 “또는”), 키워드 하나 이상, 금지어(감지 시 0점), 순서(앞쪽 N번째 상담사 발화 안에 이행), KMS 일치(상담사 안내와 추천 지식의 의미 유사도), 핵심 조건(추천 지식 속 기간·금액·횟수를 안내했는지), 개인정보 복창(전화번호·생년월일·사번 전체를 말하면 0점). 운영에서는 같은 기준을 WiseN sLLM 평가 프롬프트와 규칙 엔진에 함께 적용합니다.</p>
        </div>
      </section>

      <div className="rbBot">
        <div className="card">
          <h2><HIc n="spark" />시험 채점</h2>
          <p className="note" style={{ marginTop: 0 }}>시나리오 대본으로 지금 기준을 바로 시험합니다. 저장 전 변경 내용도 반영됩니다.</p>
          <div className="tb" style={{ marginTop: 8 }}><button className="pri" disabled={S.engine !== 'llm'} title={S.engine !== 'llm' ? 'sLLM 이 연결되면 쓸 수 있습니다' : ''}><Ic n="spark" />LLM으로 시험 채점</button><button onClick={() => setPrompt(test?.prompt || '')}><Ic n="file" />평가 프롬프트 보기</button></div>
          <div className="tb"><select aria-label="시나리오" value={scn} onChange={(e) => setScn(e.target.value)}>{scns.filter((s) => s.id !== 'NEW').map((s) => <option key={s.id} value={s.id}>{s.id} · {s.title}</option>)}</select>
            <select aria-label="응대 변형" value={vr} onChange={(e) => setVr(e.target.value)}><option value="">표준 응대</option>{Object.entries(S.variants).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>
          {r && <><div className="qsc" style={{ marginTop: 6 }}><span className="big">{r.total}</span><span className={'gr ' + g}>{g}</span><StatusBadge s={r.status} /><span className="mute" style={{ fontSize: 12.5 }}>신뢰도 {r.conf}% · 규칙 엔진</span></div>
            <div className="rtG">{r.items.map((x: any) => <div key={x.id} className={'qit ' + (x.sc >= x.w ? '' : x.sc ? 'lo' : 'zero')}><span>{x.n}</span><span className="s">{x.sc}/{x.w}</span><span className="why">{x.why}</span></div>)}</div>
            {r.reasons.length > 0 && <p className="note w">검수 사유: {r.reasons.join(' · ')}</p>}</>}
        </div>
        <div className="card">
          <h2><HIc n="clock" />변경 이력</h2>
          {logs.length ? logs.slice(0, 30).map((x) => <div key={x.id} style={{ padding: '4px 0', borderBottom: '1px dashed var(--line)', fontSize: 12.5 }}><b>{new Date(x.at).toLocaleString('ko-KR')}</b> {x.actorName || x.actor} · {x.message}</div>) : <p className="empty">아직 없음</p>}
        </div>
      </div>

      {edit && <ItemDialog e={edit} areas={[...new Set(D.items.map((i) => i.a))]} onOk={okItem} onDel={delItem} onClose={() => setEdit(null)} />}
      {prompt != null && <dialog open style={{ position: 'fixed', inset: 0, margin: 'auto', zIndex: 50, width: 'min(860px,94vw)' }}><h2>LLM 평가 프롬프트 (현재 기준 · 시험 채점 대본)</h2><pre className="json" style={{ maxHeight: '64vh' }}>{prompt}</pre><div className="row"><button onClick={() => navigator.clipboard?.writeText(prompt)}>복사</button><button className="pri" onClick={() => setPrompt(null)}>닫기</button></div></dialog>}
    </main>
  )
}

function ItemDialog({ e, areas, onOk, onDel, onClose }: { e: { i: number | null; I: RItem }; areas: string[]; onOk: (I: RItem, i: number | null) => void; onDel: (i: number) => void; onClose: () => void }) {
  const [I, setI] = useState<RItem>(e.I)
  const set = (k: keyof RItem, v: unknown) => setI({ ...I, [k]: v })
  const kw = /kw_|order/.test(I.m)
  return (
    <dialog open style={{ position: 'fixed', inset: 0, margin: 'auto', zIndex: 50 }}>
      <h2>{e.i == null ? '평가 항목 추가' : '평가 항목 편집'}</h2>
      <div className="grid2">
        <label htmlFor="erA">영역</label><input type="text" id="erA" list="ras" value={I.a} onChange={(x) => set('a', x.target.value)} /><datalist id="ras">{areas.map((a) => <option key={a} value={a} />)}</datalist>
        <label htmlFor="erN">항목명</label><input type="text" id="erN" value={I.n} onChange={(x) => set('n', x.target.value)} />
        <label htmlFor="erW">배점</label><input type="text" id="erW" inputMode="numeric" value={I.w} onChange={(x) => set('w', parseFloat(x.target.value) || 0)} />
        <label htmlFor="erM">평가 방식</label><select id="erM" value={I.m} onChange={(x) => set('m', x.target.value)}>{Object.entries(MN).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <label htmlFor="erS">범위</label><div style={{ display: 'flex', gap: 6 }}><select id="erS" style={{ flex: 1 }} disabled={!/kw_/.test(I.m)} value={I.s} onChange={(x) => set('s', x.target.value)}><option value="all">통화 전체</option><option value="first">처음 N개 상담사 발화</option><option value="last">마지막 N개 상담사 발화</option></select>
          <input type="text" inputMode="numeric" style={{ width: 70 }} aria-label="N" value={I.k || ''} onChange={(x) => set('k', parseInt(x.target.value) || 0)} /></div>
        <label htmlFor="erK">키워드</label><textarea id="erK" disabled={!kw} value={I.kw} onChange={(x) => set('kw', x.target.value)} placeholder={'줄마다 한 묶음, | 는 또는\n감사합니다|안녕하세요\n이지웰|고객센터'} />
        <label htmlFor="erT">권장 화법</label><textarea id="erT" value={I.tip} onChange={(x) => set('tip', x.target.value)} placeholder="코칭에 쓰일 모범 표현" />
        <label>옵션</label><div><label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginRight: 14 }}><input type="checkbox" checked={I.crit} onChange={(x) => set('crit', x.target.checked)} /> 중대 항목 (감점 시 2차 검수)</label>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={I.on} onChange={(x) => set('on', x.target.checked)} /> 사용</label></div>
      </div>
      <p className="note">{MODE_NOTE[I.m]}</p>
      <div className="row"><button className="pri" onClick={() => onOk({ ...I, n: I.n.trim(), a: I.a.trim() || '기타', kw: I.kw.trim(), tip: I.tip.trim() }, e.i)}>저장 후 재채점</button>{e.i != null && <button onClick={() => onDel(e.i!)}>삭제</button>}<button onClick={onClose}>닫기</button></div>
    </dialog>
  )
}
