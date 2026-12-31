import type { IcName } from './Ic'
import type { Boot } from './types'

/** 메뉴는 관리자가 하는 일 순서로 나눈다: 지금 보기 → 이력 찾기 → 통계 → 인력 → 보고서 → 전광판 → 설정 */
export type Item = { to: string; name: string; icon: IcName; desc: string; group?: string; own?: boolean }
export type Area = { key: string; name: string; icon: IcName; items: Item[] }
const SET: [string, IcName, string, string[]][] = [
  ['상담 운영', 'headset', '누가, 언제, 어떤 전화를 받을지', ['queue', 'agent', 'route', 'hours', 'holiday']], ['안내·발송', 'msg', '고객과 상담사에게 보이는 글', ['ment', 'notice', 'survey', 'tmpl']], ['전화·코드', 'phone', '내선, 거는 방법, 이석 사유', ['ext', 'dial', 'reason']],
  ['고객 관리', 'user', '먼저 받거나 막을 고객', ['vip', 'block']], ['알림', 'bell', '언제, 누구에게 알릴지', ['@rule', 'recv']], ['계정·권한', 'shield', '콘솔을 쓰는 사람', ['account', 'dept']], ['시스템', 'cpu', '배치, 점검, 연동', ['check', 'batch', 'batchlog', '@status']]]
export const setGroups = SET.map(([name, icon, desc]) => ({ name, icon, desc }))
const STAT_IC: Record<string, IcName> = { '콜 처리': 'phone', 서비스레벨: 'gauge', '스킬·라우팅': 'swap', 상담사: 'users', 포기호: 'alert', 'IVR·대표번호': 'flow', '아웃바운드·콜백': 'out', '재인입·품질': 'check', '고객 만족도': 'star', AICC: 'spark' }

export function areas(boot: Boot): Area[] {
  const can = (p: string) => boot.me.perms.includes(p), own = !boot.me.centerId, op = (k: string) => boot.ops.find(o => o.key === k && can(o.perm))
  const kind = (k: string, icon: IcName, group?: string): Item[] => { const o = op(k); return o ? [{ to: '/ops/' + k, name: o.name, icon, desc: o.desc, group, own: true }] : [] }, when = (b: boolean, ...i: Item[]) => b ? i : []
  const set = SET.flatMap(([g, icon, , keys]) => keys.flatMap(k => k === '@rule' ? when(can('event') && can('rule'), { to: '/rules', name: '알림 기준', icon, desc: '어떤 값이 얼마를 넘으면 알릴지, 상담그룹마다 서비스레벨 목표를 얼마로 둘지 정합니다.', group: g }) : k === '@status' ? when(can('setting'), { to: '/status', name: '연동 상태', icon, desc: 'Amazon Connect와 다른 시스템의 연결, 수집 현황, 사용 기록을 봅니다.', group: g }) : kind(k, icon, g)))
  return ([
    { key: 'now', name: '현황', icon: 'grid', items: when(can('live'), { to: '/dash', name: '통합 대시보드', icon: 'home', desc: '지금 센터 상황과 오늘 실적을 한눈에 봅니다.' }, { to: '/live', name: '실시간 모니터링', icon: 'live', desc: '상담그룹과 상담사의 지금 상태를 보고, 감청하거나 코칭합니다.' }, { to: '/flow', name: '업무 단계별 상태', icon: 'flow', desc: '전화가 지나가는 단계마다 막힌 곳이 있는지 봅니다.' }, ...when(can('event'), { to: '/events', name: '이벤트·알림', icon: 'bell', desc: '켜진 알림을 확인하고 지난 이벤트를 찾습니다.' })) },
    { key: 'hist', name: '이력', icon: 'phone', items: [...when(can('contact'), { to: '/contacts', name: '통화이력', icon: 'phone', desc: '전화·채팅·메일 상담을 조건으로 찾고 한 건씩 자세히 봅니다.' }), ...kind('msg', 'msg')] },
    { key: 'stats', name: '통계', icon: 'pie', items: [...boot.catalog.standard.map(s => ({ to: '/stats/' + s.id, name: s.name, icon: STAT_IC[s.group] ?? 'pie', desc: s.desc, group: s.group, own: true } as Item)), ...when(own, { to: '/legacy', name: '기존 CTI 통계', icon: 'db', desc: '예전 상담 시스템에서 옮겨 온 3년치 통계입니다.', group: '지난 시스템', own: true })] },
    { key: 'wfm', name: '인력', icon: 'users', items: when(can('wfm'), ...when(can('live'), { to: '/wfm/now', name: '인력 현황', icon: 'gauge', desc: '지금 필요한 인원과 배치한 인원, 근무표를 지키는지 봅니다.' }), ...when(can('stats'), { to: '/wfm/forecast', name: '콜량 예측', icon: 'trend', desc: '앞으로 들어올 콜과 처리시간을 보고, 지난 예측이 맞았는지 견줍니다.' }), { to: '/wfm/staffing', name: '필요 인원', icon: 'user', desc: '서비스레벨 목표를 지키려면 언제 몇 명이 필요한지 봅니다.' }, { to: '/wfm/schedule', name: '근무표', icon: 'cal', desc: '상담사별 근무, 점심, 휴식, 교육과 근무조 순환을 봅니다.' }, ...when(can('stats'), { to: '/wfm/skills', name: '겸임·스킬별 처리', icon: 'swap', desc: '여러 상담을 맡는 상담사가 상담그룹마다 콜을 얼마나 받았는지 봅니다.' }), { to: '/wfm/timeoff', name: '휴가', icon: 'clip', desc: '휴가를 신청하고 승인합니다. 승인하면 인원이 모자라지는지도 함께 봅니다.' }, { to: '/wfm/data', name: '데이터 연결', icon: 'link', desc: '화면마다 Amazon Connect의 어떤 데이터를 쓰는지, 무엇을 준비해야 하는지 봅니다.' }) },
    { key: 'report', name: '리포트', icon: 'trend', items: [{ to: '/board', name: '내 대시보드', icon: 'layers', desc: '자주 보는 보고서를 모아 한 화면에서 봅니다.' }, { to: '/reports', name: '저장한 보고서', icon: 'file', desc: '내가 만들었거나 공유받은 보고서입니다.' }, ...when(can('report'), { to: '/report', name: '보고서 만들기', icon: 'edit', desc: '지표와 기준을 골라 그래프와 표를 만듭니다.', own: true }), { to: '/metrics', name: '지표 정의서', icon: 'book', desc: '모든 화면이 함께 쓰는 산식입니다. 그래서 숫자가 서로 어긋나지 않습니다.' }] },
    { key: 'wall', name: '전광판', icon: 'screen', items: [...when(can('live'), { to: '/walls', name: '전광판 화면', icon: 'screen', desc: '사무실 TV에 띄우는 화면을 만들고 봅니다.', own: true }), ...kind('wallkey', 'link')] },
    { key: 'set', name: '설정', icon: 'sliders', items: set.length ? [{ to: '/set', name: '설정 한눈에', icon: 'grid', desc: '바꾸고 싶은 항목을 골라 바로 들어갑니다.' }, ...set] : [] },
  ] as Area[]).filter(a => a.items.length)
}
export const findItem = (l: Area[], path: string) => { for (const a of l) for (const i of a.items) if (path === i.to || path.startsWith(i.to + '/')) return { area: a, item: i }; return null }
