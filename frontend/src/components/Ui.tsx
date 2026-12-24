import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Ic, type IcName } from './Ic'

/** 페이지 머리글 오른쪽(App 의 #pha)에 버튼을 넣는다. 머리글이 없으면 그 자리에 그린다. */
export function HeadActions({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null), [none, setNone] = useState(false)
  useEffect(() => { const t = document.getElementById('pha'); if (t) setEl(t); else setNone(true) }, [])
  if (el) return createPortal(children, el)
  return none ? <div className="phead"><span className="sp" />{children}</div> : null
}

/** 숫자 타일 이름 → 아이콘 */
const STAT_IC: Record<string, IcName> = {
  '지식 문서': 'file', '업무지식 · FAQ': 'book', '유형 연결': 'link', '중복 의심': 'copy', '내용 상충': 'alert', '유형 미연결': 'tag',
  '상담유형': 'tag', '대분류': 'layers', '지식 연결': 'link', '연결 지식 없음': 'alert',
  'NBA 룰': 'checks', '유형 룰 (항상)': 'tag', '키워드 룰': 'layers', '감정 룰': 'sad', '사용 안 함': 'lock',
  '시나리오': 'screen', '대본 줄': 'file', '평균 줄 수': 'checks',
  '적용 중 업무용어': 'checks', '상담유형에서 자동': 'tag', 'KMS 말머리에서 자동': 'book', '등록 업무용어': 'plus', '제외어': 'copy', 'STT 사전 내보내기': 'download',
  '전체 사용자': 'users', '상담사': 'headset', '팀장·QA·관리자': 'shield', '비활성': 'lock',
  '스크립트': 'file', '유형 안내': 'tag', '공통 (인사·확인·마무리 등)': 'msg',
  '마스킹 규칙': 'shield', '사용 중': 'checks', 'AI QA 개인정보 판정': 'clip', '시험 문장 마스킹': 'msg',
}
/** 화면에서 넘기는 타일 색 → 테마 색 (다크 모드에서도 맞게) */
const TONE: Record<string, string> = { '#08806d': 'co', '#0196ff': 'vio', '#2f5bff': 'vio', '#0ba5ec': 'ok', '#12b76a': 'ok', '#7a5af8': 'pur', '#f79009': 'warn', '#f04438': 'bad', '#98a2b3': 'mute' }

/** 숫자 타일 줄. [이름, 값, 보조 글, 색] */
export function Stats({ items }: { items: [string, ReactNode, ReactNode?, string?][] }) {
  return <div className="stat4">{items.map(([l, v, s, c]) => <div key={l}><i className={'ti ' + (TONE[c || ''] || 'co')}><Ic n={STAT_IC[l] || 'grid'} s={20} /></i><span>{l}</span><b>{v}{s ? <small>{s}</small> : null}</b></div>)}</div>
}

export function Av({ name, size }: { name?: string; size?: number }) {
  return <span className="pav" style={size ? { width: size, height: size } : undefined}>{(name || '·')[0]}</span>
}

/** 알약 모양 필터 */
export function Chips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return <div className="chips" role="group">{options.map(([k, n]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{n}</button>)}</div>
}
