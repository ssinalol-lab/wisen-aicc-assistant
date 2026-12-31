import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { call, get, OFFLINE, post } from '../api'
import { Modal } from '../controls'
import { useApp } from '../lib'
import type { Doc, Wall } from '../types'
import Stage from '../wall/Stage'
import { THEMES } from '../wall/widgets'

export default function Walls() {
  const { boot, can, toast } = useApp(), nav = useNavigate(), [l, set] = useState<Wall[] | null>(null), [del, setDel] = useState<Wall | null>(null), [tv, setTv] = useState<Wall | null>(null), own = boot.me.centerId, load = () => get<Wall[]>('/ops/wall').then(set, e => toast(e.message, true)); useEffect(() => { load() }, [])
  const mine = (w: Wall) => can('wall') && (!own || own === w.center), cn = (c: string) => boot.centers.find(x => x.id === c)?.name
  const copy = async (w: Wall) => { try { const { id: _, ...r } = w, n = await post<Wall>('/ops/wall', { ...r, name: w.name + ' 복사본', center: own ?? w.center }); nav(`/wall/${n.id}/edit`) } catch (e) { toast((e as Error).message, true) } }
  const add = async () => { try { const n = await post<Wall>('/ops/wall', { name: '새 전광판', center: own ?? '', theme: 'dark', ratio: '16:9', rotate: true, notice: true, alert: true, from: '', to: '', on: true, pages: [{ id: 'p1', name: '화면 1', sec: 20, widgets: [] }] }); nav(`/wall/${n.id}/edit`) } catch (e) { toast((e as Error).message, true) } }
  return <section className="card"><div className="phead"><div><h2 className="big">전광판</h2><p className="note">사무실 TV에 띄우는 화면입니다. 위젯을 끌어다 놓아 만들고, 저장하면 켜져 있는 TV에도 30초 안에 반영됩니다.</p></div>{can('wall') && <div className="acts"><button type="button" onClick={() => nav('/ops/wallkey')}>TV 연결 키</button><button type="button" className="pri" onClick={add}>새 전광판</button></div>}</div>
    {!l ? <p className="empty">불러오는 중</p> : !l.length ? <p className="empty">만든 전광판이 없습니다.</p> : <div className="walls">{l.map(w => <article key={w.id} className={w.on ? '' : 'off'}><button type="button" className="thumb" aria-label={w.name + ' 보기'} onClick={() => nav('/wall/' + w.id)}><Stage wall={w} page={w.pages[0]} /></button>
      <div><b>{w.name}</b><small>{[cn(w.center) ?? '모든 센터', `화면 ${w.pages.length}개`, w.ratio, THEMES.find(t => t[0] === w.theme)?.[1], !w.on && '사용 안 함'].filter(Boolean).join(' · ')}</small></div>
      <footer><button type="button" className="sm pri" onClick={() => nav('/wall/' + w.id)}>보기</button>{mine(w) && <button type="button" className="sm" onClick={() => nav(`/wall/${w.id}/edit`)}>편집</button>}{can('wall') && <><button type="button" className="sm" onClick={() => copy(w)}>복사</button><button type="button" className="sm" onClick={() => setTv(w)}>TV 주소</button></>}{mine(w) && <button type="button" className="sm ghost bad" onClick={() => setDel(w)}>삭제</button>}</footer></article>)}</div>}
    {tv && <TvLink wall={tv} onClose={() => setTv(null)} />}
    {del && <Modal title="전광판 삭제" onClose={() => setDel(null)} foot={<><button type="button" onClick={() => setDel(null)}>취소</button><button type="button" className="bad" onClick={async () => { try { await call('DELETE', '/ops/wall/' + del.id); setDel(null); toast('삭제했습니다.'); load() } catch (e) { toast((e as Error).message, true) } }}>삭제</button></>}><p>"{del.name}"을 지웁니다. 되돌릴 수 없고, 이 화면을 띄운 TV는 빈 화면이 됩니다.</p></Modal>}</section>
}
function TvLink({ wall, onClose }: { wall: Wall; onClose(): void }) {
  const { boot, toast } = useApp(), [keys, set] = useState<Doc[] | null>(null), [k, setK] = useState(''), load = () => get<Doc[]>('/ops/wallkey').then(l => { const on = l.filter(x => x.on); set(on); setK(on[0]?.id ?? '') }, e => toast(e.message, true)); useEffect(() => { load() }, [])
  const key = keys?.find(x => x.id === k), url = key ? `${location.origin}${location.pathname}?tv=${key.key}#/wall/${wall.id}` : '', make = async () => { try { await post('/ops/wallkey', { name: wall.name + ' TV', center: wall.center || boot.me.centerId || '', on: true }); load() } catch (e) { toast((e as Error).message, true) } }
  return <Modal title={`${wall.name} TV 주소`} onClose={onClose} foot={key && !OFFLINE ? <button type="button" className="pri" onClick={() => navigator.clipboard.writeText(url).then(() => toast('주소를 복사했습니다.'), () => toast('복사하지 못했습니다. 주소를 직접 골라 복사해 주세요.', true))}>주소 복사</button> : undefined}>
    {OFFLINE ? <p>TV 주소는 서버판에서 씁니다. 이 파일에서는 [보기]를 누른 뒤 전체 화면으로 띄워 주세요.</p> : !keys ? null : !keys.length ? <><p>TV가 로그인 없이 이 화면을 열 수 있게 연결 키를 만듭니다. 조회만 할 수 있고 언제든 끌 수 있습니다.</p><p><button type="button" className="pri" onClick={make}>연결 키 만들기</button></p></> : <><label className="fl">연결 키<select value={k} onChange={e => setK(e.target.value)}>{keys.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><p className="note">TV 브라우저에서 아래 주소를 여세요. 주소를 아는 사람은 이 키의 센터 현황을 볼 수 있습니다.</p><p className="mono">{url}</p></>}</Modal>
}
