import type { Risk } from '../lib/types'

const LV: Record<Risk['level'], [string, string]> = { ok: ['g', '보통'], warn: ['w', '주의'], high: ['b', '위험'] }
export const RiskBadge = ({ r }: { r: Risk }) => <span className={'badge ' + LV[r.level][0]} title={r.reasons.map((x) => `${x.name} +${x.points}`).join(' · ')}>{LV[r.level][1]} {r.score}</span>

/** 민원 위험도 0~100: 점수 막대(주의·위험 기준선)와 점수에 더해진 이유 */
export function RiskGauge({ r }: { r?: Risk | null }) {
  if (!r) return <p className="mute rkE">고객 발화가 들어오면 민원 위험도를 계산합니다.</p>
  return <div className={'rkG ' + r.level}>
    <div className="rkH"><b>민원 위험도</b><span className="rkN">{r.score}</span><span className={'badge ' + LV[r.level][0]}>{LV[r.level][1]}</span></div>
    <div className="rkB" role="meter" aria-label="민원 위험도" aria-valuemin={0} aria-valuemax={100} aria-valuenow={r.score}>
      <i style={{ width: r.score + '%' }} /><u style={{ left: r.warnAt + '%' }} title={`주의 ${r.warnAt}점부터`} /><u style={{ left: r.highAt + '%' }} title={`위험 ${r.highAt}점부터`} />
    </div>
    {r.reasons.length > 0 && <ul className="rkR">{r.reasons.map((x) => <li key={x.name}><span>{x.name} <span className="mute">{x.detail}</span></span><b>+{x.points}</b></li>)}</ul>}
  </div>
}
