import { useState } from 'react'
import { api } from '../../lib/api'
import type { Nba, Script } from '../../lib/types'
import { HIc, Ic } from '../../components/Ic'

/** 룰 미리보기: 상담유형·고객 발화를 넣으면 지금 등록된 스크립트·다음 할 일 룰로 무엇이 추천되는지 */
export function AssistPreview({ types }: { types: any[] }) {
  const [code, setCode] = useState('CT1700401'), [text, setText] = useState('주문한 지 일주일 됐는데 아직 출고가 안 됐어요. 보상 받을 수 있나요?'), [neg, setNeg] = useState(false)
  const [r, setR] = useState<{ scripts: Script[]; nba: Nba[] } | null>(null), [err, setErr] = useState('')
  const run = async () => { try { setErr(''); setR(await api('/assist/preview', { method: 'POST', json: { code, text, neg } })) } catch (e: any) { setErr(e.message) } }
  return (
    <div className="card apv">
      <h2 className="c-ok"><HIc n="spark" />룰 미리보기 <span className="sub">sLLM 없이 룰·키워드로 고릅니다</span></h2>
      <div className="form">
        <label><span>상담유형</span><select value={code} onChange={(e) => setCode(e.target.value)}><option value="">(유형 없음)</option>{types.map((t) => <option key={t.code} value={t.code}>{t.code} {t.large}&gt;{t.middle}&gt;{t.small}</option>)}</select></label>
        <label><span>고객 발화</span><textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="row"><label className="chk2"><input type="checkbox" checked={neg} onChange={(e) => setNeg(e.target.checked)} /> 고객 부정 감정</label><span style={{ flex: 1 }} /><button className="pri sm" onClick={run}><Ic n="search" />미리보기</button></div>
      </div>
      {err && <div className="flash">{err}</div>}
      {r && <div className="apvr">
        <b>스크립트 {r.scripts.length}건</b>
        <ul>{r.scripts.map((s) => <li key={s.id}><span className="stg">{s.stageName}</span> {s.title} <span className="mute">· {s.why}</span></li>)}{!r.scripts.length && <li className="mute">없음</li>}</ul>
        <b>다음 할 일 {r.nba.length}건</b>
        <ol>{r.nba.map((x) => <li key={x.id}><span className="cat">{x.category}</span> {x.action} <span className="mute">· {x.why}</span></li>)}{!r.nba.length && <li className="mute">없음</li>}</ol>
      </div>}
    </div>
  )
}
