import type { Server } from './types'

/** 서버 자원 표. 막대 하나가 사용률(%) 하나. 80% 이상 주의, 90% 이상 경고. GPU 메모리는 모델을 올려 두면 늘 높아 색을 바꾸지 않는다 */
export const COLS: [keyof Server, string][] = [['cpu', 'CPU'], ['mem', '메모리'], ['gpu', 'GPU'], ['gpuMem', 'GPU 메모리'], ['disk', '디스크']]
const lv = (k: keyof Server, v: number) => k === 'gpuMem' ? '' : v >= 90 ? 'crit' : v >= 80 ? 'warn' : ''
export const LVS: Record<string, string> = { OK: '정상', WARN: '주의', CRIT: '경고' }

export default function Servers({ list, cols = COLS.map(c => c[0]), role = true, fs }: { list: Server[]; cols?: (keyof Server)[]; role?: boolean; fs?: number }) {
  if (!list.length) return <p className="empty">서버 자원 값이 아직 없습니다.</p>
  const C = COLS.filter(c => cols.includes(c[0]))
  return <table className="srv" style={fs ? { fontSize: fs } : undefined}><thead><tr><th>서버</th>{C.map(([k, n]) => <th key={k}>{n}</th>)}</tr></thead>
    <tbody>{list.map(s => <tr key={s.id} className={s.status === 'OK' ? '' : s.status.toLowerCase()}><th><i className={'lv ' + s.status} /><b>{s.name}</b>{role && <small>{s.role}</small>}</th>
      {C.map(([k]) => { const v = s[k] as number | null; return <td key={k}>{v == null ? <span className="na">–</span> : <div className={'sb ' + lv(k, v)}><em><i style={{ width: v + '%' }} /></em><span>{Math.round(v)}%</span></div>}</td> })}</tr>)}</tbody></table>
}
