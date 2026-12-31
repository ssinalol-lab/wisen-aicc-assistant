package com.gsn.wisen.ipcc;

import java.time.LocalDateTime;
import java.util.List;

/** 수집기·저장소·화면이 함께 쓰는 자료형 */
public final class Model {
    private Model() {}

    public record Center(String id, String name) {}
    public record Queue(String id, String name, String centerId, String dnis, double slTarget) {}
    public record Agent(String id, String name, String centerId, String team) {}

    /** 상담 기록 1건. 시각은 한국 시간 */
    public record Contact(String id, LocalDateTime initiatedAt, String method, String outcome, String dnis, String ivrStage,
                          String queueId, String agentId, String ctype, String customerKey, String customerDisp,
                          int ivrSec, int queueSec, int talkSec, int holdSec, int acwSec, boolean transferred, boolean cbRequest,
                          Double quality, String qualityIssue, boolean aiSummary, boolean aiRisk, boolean aiNegative,
                          String endReason, LocalDateTime updatedAt, Extra extra) {
        /** 상담사 연결을 요청한 인바운드 */
        boolean offered() { return method.equals("INBOUND") && (outcome.equals("ANSWERED") || outcome.equals("QUEUE_ABANDON")); }
        boolean handled() { return outcome.equals("ANSWERED") || outcome.equals("CONNECTED"); }
    }

    /** 전환 받은 곳(상담그룹 ID 또는 EXT), 통화망 품질, 만족도 조사, 채팅·메일 시간. 원천이 연결되지 않으면 NONE */
    public record Extra(String xferTo, Integer latency, Integer jitter, Double loss, boolean csatSent, Integer csat, int txtWait, int txtSec) {
        static final Extra NONE = new Extra(null, null, null, null, false, null, 0, 0); }

    /** 상담사 상태 구간. LOGIN 은 로그인 전체 구간 */
    public record Span(String agentId, String state, LocalDateTime from, LocalDateTime to) {}

    /** 지금 상담사 상태. state: AVAILABLE ON_CONTACT ACW BREAK MEAL TRAINING AWAY WORK MISSED OFFLINE */
    public record AgentNow(String id, String state, LocalDateTime since, String queueId, String contactId, String method) {}
    /** 지금 상담그룹 상태. oldestSec 은 가장 오래 기다린 고객 */
    public record QueueNow(String id, int waiting, int oldestSec, int staffed, int available, int onContact, int acw, int aux) {}
    public record Snapshot(LocalDateTime at, List<AgentNow> agents, List<QueueNow> queues, int concurrent) {}
}
