import { Link } from 'react-router-dom'
import { Ic } from '../Ic'
import { useApp } from '../lib'
import { areas, setGroups } from '../menu'

/** 설정 첫 화면. 하려는 일로 묶어 보여 준다 */
export default function Settings() {
  const { boot } = useApp(), items = areas(boot).find(a => a.key === 'set')?.items ?? []
  return <>{boot.status.simulated && <p className="callout solo">지금은 임시 데이터입니다. 여기서 바꾼 내용은 이 콘솔에만 저장되고 실제 Amazon Connect 설정은 바뀌지 않습니다.</p>}<div className="setG">{setGroups.map(g => { const l = items.filter(i => i.group === g.name); return l.length > 0 && <section className="card" key={g.name}><h2><Ic n={g.icon} s={17} />{g.name}<span className="sub">{g.desc}</span></h2><ul>{l.map(i => <li key={i.to}><Link to={i.to}><b>{i.name}</b><small>{i.desc}</small><Ic n="right" /></Link></li>)}</ul></section> })}</div></>
}
