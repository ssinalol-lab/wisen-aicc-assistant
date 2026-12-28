import { useState } from 'react'
import { useApp } from '../lib'
export default function Metrics() {
  const { boot } = useApp(), [q, set] = useState(''), l = boot.catalog.metrics.filter(m => (m.name + m.desc + m.cat).includes(q))
  return <section className="card"><h2>지표 정의서<span className="sub">{boot.catalog.metrics.length}개</span><span className="r"><input type="search" placeholder="지표 찾기" value={q} onChange={e => set(e.target.value)} /></span></h2><p className="note">대시보드, 콜 통계, 보고서가 모두 이 산식으로 계산해 숫자가 서로 어긋나지 않습니다.</p>
    <div className="tw"><table className="lt"><thead><tr><th>구분</th><th>지표</th><th>단위</th><th>정의</th><th>원천</th></tr></thead><tbody>{l.map((m, i) => <tr key={m.key}><td className="nw mute">{l[i - 1]?.cat === m.cat ? '' : m.cat}</td><td className="nw"><b>{m.name}</b></td><td>{m.unit}</td><td>{m.desc}</td><td className="mute">{m.src}</td></tr>)}</tbody></table></div></section>
}
