import { useMemo, useState } from 'react'
import { Legend, XYChart } from '../../charts'
import { Ic } from '../../Ic'
import { num, useApp } from '../../lib'
import { demand, metric } from '../../wfm/engine'
import type { Forecast, Metric, Setup } from '../../wfm/types'
import { bucket, DayPick, EditThere, hhmm, Tile, useSetup, useWfm, Wait } from './common'

const one = (v: number) => num(Math.round(v * 10) / 10, 1), ZERO = { vol: 0, aht: 0, goal: 0, shrink: 0 }
export default function Staffing() { const s = useSetup(); return <Wait of={[s]}>{() => <Body setup={s.data!} />}</Wait> }
function Body({ setup }: { setup: Setup }) {
  const { boot } = useApp(), [day, setDay] = useState(boot.today), [g, setG] = useState(''), q = `?from=${day}&to=${day}`, m = useWfm<Metric[]>('metrics' + q), f = useWfm<Forecast[]>('forecast' + q)
  return <><section className="card"><div className="filters"><DayPick day={day} setup={setup} onChange={setDay} /><select aria-label="상담 묶음" value={g} onChange={e => setG(e.target.value)}><option value="">상담 묶음 전체</option>{setup.demandGroups.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select><span className="sp" /><EditThere what="일정" /></div></section>
    <Wait of={[m, f]}>{() => m.data!.length ? <Day setup={setup} all={m.data!} fc={f.data!} g={g} setG={setG} /> : <section className="card"><p className="empty">이날은 짜 둔 일정이 없습니다.</p></section>}</Wait></>
}
function Day({ setup, all, fc, g, setG }: { setup: Setup; all: Metric[]; fc: Forecast[]; g: string; setG(g: string): void }) {
  const { boot } = useApp(), [w, setW] = useState(ZERO), l = all.filter(x => !g || x.demandGroupId === g), times = [...new Set(all.map(x => x.at))].sort(), half = [...new Set(times.map(t => bucket(t, 30)))], sum = (a: Metric[], t: string, k: 'requiredWithShrinkage' | 'scheduled') => Math.round(a.filter(x => x.at === t).reduce((p, x) => p + x[k], 0) * 10) / 10
  const short = l.filter(x => x.scheduled < x.requiredWithShrinkage), hrs = l.reduce((a, x) => a + x.requiredWithShrinkage, 0) / 4, got = l.reduce((a, x) => a + x.scheduled, 0) / 4, worst = short.reduce<Metric | null>((a, x) => !a || x.requiredWithShrinkage - x.scheduled > a.requiredWithShrinkage - a.scheduled ? x : a, null), G = (id: string) => setup.demandGroups.find(x => x.id === id)!, dm = useMemo(() => demand(setup.demandGroups, fc), [setup, fc])
  // 콜로 가중한 하루 예상 서비스레벨
  const sl = (a: Metric[]) => { let n = 0, s = 0; for (const x of a) { const c = dm.get(x.demandGroupId + '|' + x.at)?.calls ?? 0; if (x.serviceLevel != null) { n += c; s += c * x.serviceLevel } } return n ? s / n : null }
  const changed = JSON.stringify(w) !== JSON.stringify(ZERO), what = useMemo(() => l.map(x => { const d = dm.get(x.demandGroupId + '|' + x.at) ?? { calls: 0, load: 0 }, r = G(x.demandGroupId); return metric(x.demandGroupId, x.at, d.calls * (1 + w.vol / 100), d.calls ? Math.max(20, d.load / d.calls + w.aht) : 0, x.scheduled, Math.max(1, Math.min(99, (r.goalServiceLevelPercentage ?? 80) + w.goal)), r.goalServiceLevelSeconds ?? 30, Math.max(0, Math.min(60, (x.shrinkage ?? 0) + w.shrink))) }), [all, g, w, dm]), ws = what.filter(x => x.scheduled < x.requiredWithShrinkage)
  const gap = (id: string, t: string) => { const a = all.filter(x => x.demandGroupId === id && bucket(x.at, 30) === t); return a.length ? Math.min(...a.map(x => x.scheduled - x.requiredWithShrinkage)) : null }
  const S = (k: keyof typeof ZERO, name: string, min: number, max: number, step: number, unit: string) => <label className="sld"><span>{name}<b>{w[k] > 0 ? '+' : ''}{w[k]}{unit}</b></span><input type="range" min={min} max={max} step={step} value={w[k]} onChange={e => setW({ ...w, [k]: +e.target.value })} /></label>
  return <>
    <div className="tiles t5">
      <Tile name="필요한 근무 시간" value={num(hrs) + '시간'} sub="15분 구간의 필요 인원을 더한 값" />
      <Tile name="배치한 근무 시간" value={num(got) + '시간'} sub={`필요의 ${num(got / hrs * 100)}%`} tone={got < hrs ? 'crit' : ''} />
      <Tile name="모자란 구간" value={`${short.length}개`} sub={`15분 구간 ${l.length}개 가운데`} tone={short.length ? 'warn' : ''} />
      <Tile name="가장 모자란 때" value={worst ? hhmm(worst.at) : '없음'} sub={worst ? `${G(worst.demandGroupId).name} ${one(worst.requiredWithShrinkage - worst.scheduled)}명` : '모든 구간을 채웠습니다'} tone={worst ? 'crit' : ''} />
      <Tile name="예상 서비스레벨" value={sl(l) == null ? '–' : num(sl(l)!, 1) + '%'} sub={g ? `목표 ${G(g).goalServiceLevelPercentage ?? '–'}% · ${G(g).goalServiceLevelSeconds ?? '–'}초` : '콜 수로 가중한 하루 평균'} />
    </div>
    <section className="card"><h2><Ic n="gauge" s={17} />필요 인원과 배치 인원<span className="sub">{g ? G(g).name : '전체'}</span></h2><Legend items={[{ name: '배치', color: 'var(--c1)' }, { name: '필요 (빈자리 여유 포함)', color: 'var(--c2)' }]} /><XYChart kind="line" height={260} unit="건" labels={times.map(hhmm)} series={[{ name: '배치', values: times.map(t => sum(l, t, 'scheduled')) }, { name: '필요', values: times.map(t => sum(l, t, 'requiredWithShrinkage')) }]} format={v => v == null ? '–' : one(v) + '명'} label="필요 인원과 배치 인원" />
      <p className="note">여러 스킬을 맡는 상담사는 우선순위에 따라 나눠 셉니다. 그래서 배치 인원에 소수점이 있습니다.</p></section>
    <section className="card"><h2><Ic n="heat" s={17} />어느 묶음이 언제 모자란가<span className="r">배치에서 필요를 뺀 인원, 30분 가운데 적은 쪽</span></h2><div className="heatw"><table className="heat gapT"><thead><tr><th />{half.map(t => <th key={t}>{hhmm(t)}</th>)}</tr></thead><tbody>{setup.demandGroups.map(x => <tr key={x.id}><th><button type="button" className={'lnk' + (g === x.id ? ' on' : '')} onClick={() => setG(g === x.id ? '' : x.id)}>{x.name}</button></th>{half.map(t => { const v = gap(x.id, t); return <td key={t} className={v == null ? '' : v < -.05 ? v < -3 ? 'n2' : 'n1' : v >= 3 ? 'p2' : 'p1'} title={`${x.name} ${hhmm(t)}`}>{v == null ? '' : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), Math.abs(v) < 9.95 ? 1 : 0)}</td> })}</tr>)}</tbody></table></div></section>
    <section className="card"><h2><Ic n="sliders" s={17} />가정해 보기<span className="sub">{g ? G(g).name : '전체'}</span><span className="r">{changed && <button type="button" onClick={() => setW(ZERO)}>처음으로</button>}</span></h2>
      <div className="whatif"><div>{S('vol', '콜', -50, 100, 5, '%')}{S('aht', '평균 처리시간', -60, 120, 5, '초')}{S('goal', '서비스레벨 목표', -30, 19, 1, '%p')}{S('shrink', '갑작스러운 빈자리', -20, 30, 1, '%p')}
        <dl className="kv"><dt>모자란 구간</dt><dd>{short.length}개 → <b className={ws.length > short.length ? 'bad' : ''}>{ws.length}개</b></dd><dt>필요 시간</dt><dd>{num(hrs)} → <b>{num(what.reduce((a, x) => a + x.requiredWithShrinkage, 0) / 4)}시간</b></dd><dt>예상 서비스레벨</dt><dd>{one(sl(l) ?? 0)}% → <b>{one(sl(what) ?? 0)}%</b></dd></dl></div>
        <div><Legend items={[{ name: '배치', color: 'var(--c1)' }, { name: '가정한 필요', color: 'var(--c2)' }, { name: '지금 필요', color: 'var(--c0)' }]} /><XYChart kind="line" height={250} unit="건" labels={times.map(hhmm)} series={[{ name: '배치', values: times.map(t => sum(l, t, 'scheduled')) }, { name: '지금 필요', values: times.map(t => sum(l, t, 'requiredWithShrinkage')), color: 'var(--c0)' }, { name: '가정한 필요', values: times.map(t => sum(what, t, 'requiredWithShrinkage')), color: 'var(--c2)' }]} format={v => v == null ? '–' : one(v) + '명'} label="가정한 필요 인원" /></div></div>
      <p className="note">가정한 값은 이 콘솔이 Erlang C로 계산합니다. {boot.status.simulated ? '' : 'Amazon Connect의 계산과 조금 다를 수 있습니다. '}실제 일정에는 반영되지 않습니다.</p></section></>
}
