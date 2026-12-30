export type Dim = { key: string; name: string; group: string; state: boolean; time: boolean }
export type Metric = { key: string; name: string; cat: string; unit: '건' | '%' | '초' | '시간' | '점' | 'ms'; num: string[]; den: string[]; scale: number; dec: number; dir: number; agg: string; desc: string; src: string }
export type ChartKind = 'auto' | 'line' | 'bar' | 'stack' | 'hbar' | 'heat' | 'kpi' | 'table'
export type Spec = {
  rows: string[]; series: string | null; metrics: string[]; chart: ChartKind; preset?: string; from?: string; to?: string
  filters: Record<string, string[]>; compare?: 'prev' | 'year' | null; slSec?: number; reHours?: number; sort?: { by: string; desc: boolean } | null; top?: number | null
}
export type StdReport = { id: string; group: string; name: string; desc: string; spec: Spec }
export type Catalog = { dims: Dim[]; metrics: Metric[]; stateMeasures: string[]; standard: StdReport[]; labels: Record<string, Record<string, string>> }
export type Account = { id: string; name: string; title: string; centerId: string | null; perms: string[] }
export type Clock = { mode: string; simulated: boolean; demoClock: boolean; lastSnapshot: string | null; lastIngest: string | null; error: string | null }
export type Boot = {
  me: Account; accounts: Account[]; catalog: Catalog; status: Clock; today: string; ready: boolean; dataFrom: string | null; assistUrl: string
  centers: { id: string; name: string }[]; queues: { id: string; name: string; centerId: string; dnis: string; slTarget: number }[]; agents: { id: string; name: string; centerId: string; team: string }[]
  ops: Kind[]; trunkLines: number
}
export type Query = { from: string; to: string; dims: string[]; metrics: string[]; filters?: Record<string, string[]>; slSec?: number; reHours?: number; compare?: string | null }
export type Row = { keys: (string | null)[]; labels: string[]; values: (number | null)[] }
export type Result = { dims: string[]; metrics: string[]; rows: Row[]; totals: (number | null)[]; prevRows: Row[] | null; prevTotals: (number | null)[] | null; prevFrom: string | null; prevTo: string | null; truncated: boolean }
export type AgentNow = { id: string; state: string; since: string | null; queueId: string | null; contactId: string | null; method: string | null }
export type QueueNow = { id: string; waiting: number; oldestSec: number; staffed: number; available: number; onContact: number; acw: number; aux: number }
export type Alarm = { id: number; kind: string; level: 'WARN' | 'CRIT'; center_id: string; target_id: string; target: string; text: string; raised_at: string; cleared_at: string | null; ack_by: string | null; ack_at: string | null; channels: string; sent: string; rule_name?: string }
export type Ev = { id: number; at: string; kind: string; level: string; target: string; text: string }
export type Health = { component: string; name: string; status: string; note: string | null; updated_at: string | null }
export type LiveData = {
  at: string; clock: Clock; total: (number | null)[]; totalKeys: string[]; concurrent: number
  queues: { id: string; now: QueueNow; today: (number | null)[] }[]; queueKeys: string[]; agents: { id: string; now: AgentNow; today: (number | null)[] }[]; agentKeys: string[]
  hours: Record<string, (number | null)[]>; hourKeys: string[]; alarms: Alarm[]; events: Ev[]; health: Health[]; servers: Server[]; serversFrom: string
}
export type Saved = { id: number; name: string; spec: Spec; owner: string; ownerName: string; share: 'PRIVATE' | 'CENTER' | 'ALL'; updatedAt: string }
export type BoardItem = { id: string; name: string; spec: Spec; w: 1 | 2 }
export type Contact = Record<string, any> & { contact_id: string; initiated_at: string }
/** 운영 설정 한 종류의 정의(ops.json)와 저장된 한 건 */
export type Field = { key: string; name: string; type: 'text' | 'area' | 'bool' | 'number' | 'select' | 'multi' | 'ref' | 'date' | 'time' | 'at' | 'state' | 'sec' | 'phone' | 'key'; opts?: (string | [string, string])[]; ref?: string; req?: boolean; list?: boolean; unit?: string; min?: number; max?: number; help?: string; free?: boolean; bulk?: boolean; none?: string }
export type Kind = { key: string; group: string; name: string; perm: string; desc: string; fields: Field[]; connect?: boolean; center?: boolean; readonly?: boolean; custom?: boolean }
export type Doc = Record<string, any> & { id: string }
export type Widget = { id: string; type: string; x: number; y: number; w: number; h: number; title?: string; metric?: string; warn?: number | null; crit?: number | null; centers?: string[]; queues?: string[]; cols?: string[]; text?: string; size?: number; align?: string; src?: string; spec?: Spec; tone?: string; sort?: string; hideOff?: boolean }
export type Page = { id: string; name: string; sec: number; widgets: Widget[] }
export type Wall = Doc & { name: string; center: string; theme: string; ratio: string; rotate: boolean; notice: boolean; alert: boolean; from: string; to: string; on: boolean; pages: Page[] }

/** 서버 자원(CloudWatch 사용률 %). 없는 값은 null */
export type Server = { id: string; name: string; role: string; cpu: number | null; mem: number | null; gpu: number | null; gpuMem: number | null; disk: number | null; status: string; at: string }
