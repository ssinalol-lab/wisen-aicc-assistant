package com.gsn.wisen.ipcc;

import java.time.LocalDateTime;
import java.util.Map;

/** 콜 인프라 어댑터. 모의 데이터(SimSource)와 실제 Amazon Connect(ConnectApiSource)가 같은 모양으로 값을 준다. */
public interface TelephonySource {
    /** 화면이 쓰는 현재 시각. 모의 데이터는 업무시간 밖에서 시연 시계를 쓴다 */
    LocalDateTime now();
    /** 상담그룹·상담사 목록을 DB에 맞춘다. 신규 항목은 통계·보고서에 바로 나타난다 */
    void syncDirectory();
    /** 지금 상태. 이 메서드는 LiveService 한 곳에서만 부른다 (호출 한도 보호) */
    Model.Snapshot snapshot();
    /** 끝난 상담 기록을 통계 DB에 넣는다. 넣은 건수를 돌려준다 */
    int ingest();
    /** 최근 15분 상담그룹별 [기준시간 안 응답, 응답, 기준시간 넘겨 포기]. 서비스레벨 알림에 쓴다 */
    Map<String, int[]> recentSl(LocalDateTime at, int slSec);
    /** 최근 30분 상담그룹별 [저품질 통화, 품질을 잰 통화]. 통화 품질 알림에 쓴다 */
    Map<String, int[]> recentQuality(LocalDateTime at);
    /** 지난 시각의 상태를 다시 계산할 수 있으면 돌려준다 (모의 데이터만) */
    default Model.Snapshot snapshotAt(LocalDateTime at) { return null; }
    /** 구성요소 상태를 이 어댑터가 직접 알 때 {구성요소: [상태, 설명]} */
    default Map<String, String[]> health(LocalDateTime at) { return Map.of(); }
    /** 감청(SILENT_MONITOR)·개입(BARGE) 시작 */
    MonitorResult monitor(String contactId, String userId, String capability);
    /** 연동 상태 화면에 보이는 값 */
    Status status();

    record MonitorResult(boolean ok, boolean simulated, String message, String ccpUrl) {}
    record Status(String mode, boolean simulated, boolean demoClock, LocalDateTime lastSnapshot, LocalDateTime lastIngest, String error) {}
}
