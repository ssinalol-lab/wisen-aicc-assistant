// 단독 HTML: 공지·위험 알림·팀장 채팅을 이 브라우저(localStorage)에 둔다. 한 브라우저 안에서 계정을 바꿔 가며 시연한다.
type Me = { id: string; name: string; team: string; role: string; features?: string[] }
const K = 'wisen-off-ops2'
type Store = { seq: number; notices: any[] }
const SEED: any[] = [
  { id: 1, title: '(예시) 연말 복지포인트 소멸 문의 증가', body: '12/31 복지포인트 소멸 안내 문의가 늘고 있습니다. 소멸 예정 포인트는 고객이 이용하는 복지몰의 포인트 메뉴에서 확인하도록 안내하고, 고객사별 정책은 추천 지식에서 확인해 주세요.', urgent: false, team: null, startsAt: '2026-12-01T00:00:00+09:00', endsAt: '2027-01-31T23:59:00+09:00', authorName: '박정우', createdAt: '2026-12-24T09:00:00+09:00' },
  { id: 2, title: '(예시) 택배사 배송 지연 (일부 지역)', body: '폭설로 강원·충북 일부 지역 배송이 1~2일 늦어지고 있습니다. 출고지연 보상과 다르니, 이미 출고된 주문은 택배사 지연으로 안내해 주세요.', urgent: true, team: null, startsAt: '2026-12-20T00:00:00+09:00', endsAt: '2027-01-10T23:59:00+09:00', authorName: '박정우', createdAt: '2026-12-25T08:30:00+09:00' },
  { id: 3, title: '(예시) 복지몰 1팀 오후 교육 안내', body: '평일 16:00~16:30 신규 FAQ 교육이 있습니다. 교육 시간에는 팀장이 콜을 대신 받습니다.', urgent: false, team: '복지몰 1팀', startsAt: '2026-12-01T00:00:00+09:00', endsAt: '2027-01-31T23:59:00+09:00', authorName: '김도윤', createdAt: '2026-12-25T09:10:00+09:00' },
]
export function load(): Store { try { const s = JSON.parse(localStorage.getItem(K) || 'null'); if (s && Array.isArray(s.notices)) return s } catch { /* 처음 */ } return { seq: 10, notices: structuredClone(SEED) } }
export function save(s: Store) { try { localStorage.setItem(K, JSON.stringify(s)) } catch { /* 무시 */ } }
const sortN = (a: any[]) => [...a].sort((x, y) => Number(y.urgent) - Number(x.urgent) || String(y.createdAt).localeCompare(String(x.createdAt)) || y.id - x.id)
const lead = (me: Me) => me.role === 'lead'
const coach = (me: Me) => (me.features || []).includes('coach')

/** 처리하면 [status, body], 아니면 null */
export function handle(method: string, p: string, body: any, me: Me): [number, any] | null {
  if (p === '/notices' && method === 'GET') {
    const now = Date.now()
    return [200, sortN(load().notices).filter((n) => (!n.team || n.team === me.team) && (!n.startsAt || Date.parse(n.startsAt) <= now) && (!n.endsAt || Date.parse(n.endsAt) > now))]
  }
  if (p === '/admin/notices' || p.startsWith('/admin/notices/')) {
    if (!coach(me)) return [403, { code: 'forbidden', message: '권한이 없습니다 (coach)' }]
    const s = load(), id = Number(p.split('/')[3] || 0), ed = (t: any) => !lead(me) || t === me.team
    if (method === 'GET') return [200, sortN(s.notices).filter((n) => !lead(me) || !n.team || n.team === me.team).map((n) => ({ ...n, editable: ed(n.team) }))]
    const cur = s.notices.find((n) => n.id === id)
    if (method === 'DELETE') { if (!cur) return [404, { message: '공지 없음' }]; if (!ed(cur.team)) return [400, { message: '다른 팀이나 전체 공지는 지울 수 없습니다' }]; s.notices = s.notices.filter((n) => n.id !== id); save(s); return [200, { ok: true }] }
    if (!body?.title?.trim()) return [400, { message: '제목을 입력하세요' }]
    const v = { title: String(body.title).trim().slice(0, 120), body: String(body.body || '').slice(0, 4000), urgent: !!body.urgent, team: lead(me) ? me.team : body.team || null, startsAt: body.startsAt || null, endsAt: body.endsAt || null }
    if (method === 'POST') { s.notices.push({ id: ++s.seq, ...v, authorName: me.name, createdAt: new Date().toISOString() }); save(s); return [200, { ok: true }] }
    if (method === 'PUT') { if (!cur) return [404, { message: '공지 없음' }]; if (!ed(cur.team)) return [400, { message: '다른 팀이나 전체 공지는 고칠 수 없습니다' }]; Object.assign(cur, v, { updatedAt: new Date().toISOString() }); save(s); return [200, { ok: true }] }
  }
  return null
}
