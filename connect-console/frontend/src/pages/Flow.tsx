import { useApp } from '../lib'
import { Flow } from './Dash'
import { Ic } from '../Ic'
export default function FlowPage() {
  const { live } = useApp(); if (!live) return <p className="empty">실시간 값을 기다리는 중입니다.</p>
  return <><Flow live={live} full /><section className="card"><h2><Ic n="book" s={17} />판정 기준</h2><dl className="kv wide"><dt>상담그룹 대기</dt><dd>서비스레벨 미달, 최장 대기, 대기 고객 수 알림이 켜져 있으면 경고</dd><dt>상담사 연결</dt><dd>기다리는 고객이 있는데 수신 가능한 상담사가 없으면 경고</dd><dt>회선·IVR·녹취·AICC</dt><dd>각 시스템과 AWS CloudWatch·와탭이 보내는 경보를 그대로 표시</dd></dl></section></>
}
