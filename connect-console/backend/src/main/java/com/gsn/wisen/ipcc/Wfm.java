package com.gsn.wisen.ipcc;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 인력 운영(WFM) 자료형. 항목 이름은 Amazon Connect 분석 데이터 레이크의 열 이름을 따르고, ARN 은 마지막 ID 만 남긴다.
 * 예측·일정은 조회만 되고(만드는 API 가 없다), 휴가는 ConnectScheduling API 로 신청·승인까지 된다.
 */
public final class Wfm {
    private Wfm() {}

    /** forecast_groups */
    public record Named(String id, String name) {}
    /** demand_group + demand_group_definitions + schedule_goals */
    public record DemandGroup(String id, String name, String forecastGroupId, List<String> queueIds, Double goalServiceLevelPercentage, Integer goalServiceLevelSeconds) {}
    /** staffing_groups + staffing_group_supervisors */
    public record StaffingGroup(String id, String name, List<String> supervisors) {}
    /** shift_rotation_patterns + shift_rotation_steps */
    public record Rotation(String id, String name, List<Step> steps) {}
    public record Step(String shiftProfileId, String duration) {}
    /** shift_activities. type: PRODUCTIVE NON_PRODUCTIVE LEAVE */
    public record Activity(String id, String name, String type, String subType, boolean adherenceTracked, boolean paid) {}
    /** staff_scheduling_profile + staff_demand_group. priority: HIGH MEDIUM LOW */
    public record Staff(String agentId, String staffingGroupId, String shiftProfileId, String rotationId, List<Skill> demandGroups) {}
    public record Skill(String demandGroupId, String priority) {}
    /** from·to 는 볼 수 있는 날짜 범위 */
    public record Setup(LocalDate from, LocalDate to, List<Named> forecastGroups, List<DemandGroup> demandGroups, List<StaffingGroup> staffingGroups, List<Named> shiftProfiles, List<Rotation> rotations, List<Activity> activities, List<Staff> staff) {}

    /** short_term_forecasts. 15분 구간 */
    public record Forecast(String queueId, String channel, LocalDateTime at, double contactVolume, double averageHandleTime, Double contactVolumeOverride, Double averageHandleTimeOverride) {
        double volume() { return contactVolumeOverride != null ? contactVolumeOverride : contactVolume; }
        double aht() { return averageHandleTimeOverride != null ? averageHandleTimeOverride : averageHandleTime; } }
    /** long_term_forecasts. 하루 단위 */
    public record Daily(String queueId, String channel, LocalDate day, double contactVolume, double averageHandleTime) {}
    /** intraday_forecasts */
    public record Intraday(String queueId, String channel, LocalDateTime at, LocalDateTime createdAt, double contactVolume, double averageHandleTime) {}
    /** schedule_metrics. 인원은 채널 ALL 행, 서비스레벨은 채널별 행의 값(예상하지 못한 빈자리를 뺀 값) */
    public record Metric(String demandGroupId, LocalDateTime at, double required, double scheduled, double requiredWithShrinkage, double scheduledWithShrinkage, Double shrinkage, Double occupancy, Double serviceLevel, Double asa) {}
    /** staff_shifts + staff_shift_activities. activityId 가 null 이면 근무(Work) */
    public record Shift(String shiftId, String agentId, LocalDateTime start, LocalDateTime end, List<Slot> activities) {}
    public record Slot(String activityId, LocalDateTime start, LocalDateTime end, boolean overtime) {}
    /** staff_timeoffs 와 GetTimeOff. status: PENDING AWAITING_APPROVAL APPROVED REJECTED CANCELLED */
    public record TimeOff(String id, String agentId, String activityId, LocalDateTime start, LocalDateTime end, String status, double hours, String description, LocalDateTime updatedAt, String updatedBy, List<Issue> issues) {
        TimeOff with(String status, String description, LocalDateTime at, String by) { return new TimeOff(id, agentId, activityId, start, end, status, hours, description == null || description.isBlank() ? this.description : description, at, by, issues); }
        TimeOff with(List<Issue> l) { return new TimeOff(id, agentId, activityId, start, end, status, hours, description, updatedAt, updatedBy, l); }
        boolean overlaps(LocalDateTime a, LocalDateTime b) { return start.isBefore(b) && a.isBefore(end); }
        boolean alive() { return !status.equals("REJECTED") && !status.equals("CANCELLED"); } }
    /** ValidationResults. severity: WARNING ERROR */
    public record Issue(String severity, String code) {}
    /** staff_timeoff_balance_changes 의 마지막 값 */
    public record Balance(String agentId, String activityId, double remainingHours) {}
    /** GetMetricDataV2 의 AGENT_SCHEDULED_TIME·AGENT_ADHERENT_TIME */
    public record Adherence(String agentId, int scheduledSec, int adherentSec) {}
    /** 화면이 쓰는 값이 어디서 오는지 */
    public record Feed(String screen, String name, String kind, String state, Integer rows, LocalDateTime at, String note) {}

    /** 원천. 모의 데이터와 실제 Amazon Connect 가 같은 모양을 돌려준다 */
    public interface Source {
        boolean simulated();
        Setup setup();
        List<Forecast> forecast(LocalDate from, LocalDate to);
        List<Daily> longTerm();
        /** 오늘 남은 구간의 가장 최근 재예측 */
        List<Intraday> intraday();
        List<Metric> metrics(LocalDate from, LocalDate to);
        List<Shift> shifts(LocalDate from, LocalDate to);
        List<TimeOff> timeOffs(LocalDate from, LocalDate to);
        List<Balance> balances();
        TimeOff create(String agentId, String activityId, LocalDateTime start, LocalDateTime end, String description, boolean approve, boolean override, String by);
        /** act: approve reject cancel */
        TimeOff act(String agentId, String timeOffId, String act, String description, boolean override, String by);
        void balance(String agentId, String activityId, double hours, String by);
        List<Adherence> adherence();
        List<Feed> feeds();
        /** 데이터 레이크를 다시 읽는다 */
        void refresh();
    }

    static String tail(String arn) { return arn == null || arn.isBlank() ? null : arn.substring(arn.lastIndexOf('/') + 1); }
    static final Map<String, String> ACT = Map.of("approve", "승인", "reject", "반려", "cancel", "취소");
}
