package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Wfm.*;
import com.gsn.wisen.ipcc.Wfm.Shift;
import java.net.URI;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.connect.ConnectClient;
import software.amazon.awssdk.services.connect.model.*;
import software.amazon.awssdk.services.connectscheduling.ConnectSchedulingClient;
import software.amazon.awssdk.services.connectscheduling.model.*;
import tools.jackson.databind.ObjectMapper;

/**
 * 실제 Amazon Connect 의 인력 운영 데이터.
 * 예측·일정은 분석 데이터 레이크(Athena), 휴가 신청·승인·잔여는 ConnectScheduling API, 근무 준수는 GetMetricDataV2 로 받는다.
 * 데이터 레이크는 몇 분에서 몇 시간 늦으므로, 콘솔에서 처리한 휴가는 API 응답을 저장해 두었다가 더 새로운 쪽을 보여 준다.
 */
@Component
@ConditionalOnProperty(name = "cc.source", havingValue = "connect")
public class ConnectWfm implements Wfm.Source {
    /** 화면이 쓰는 값과 원천. 데이터 연결 화면의 목록이기도 하다 */
    static final List<Feed> FEEDS = List.of(
        feed("콜량 예측", "short_term_forecasts", "LAKE", "15분 단위 예측 콜량·처리시간과 사람이 고친 값"), feed("콜량 예측", "long_term_forecasts", "LAKE", "앞으로 석 달의 하루 단위 예측"), feed("콜량 예측", "intraday_forecasts", "LAKE", "오늘 들어온 콜로 다시 계산한 남은 시간 예측"),
        feed("필요 인원", "schedule_metrics", "LAKE", "구간별 필요·배치 인원과 예상 서비스레벨"), feed("필요 인원", "schedule_goals", "LAKE", "서비스레벨 목표"), feed("필요 인원", "demand_group", "LAKE", "상담그룹을 묶은 예측 단위"), feed("필요 인원", "demand_group_definitions", "LAKE", "예측 단위에 속한 상담그룹"),
        feed("근무표", "staff_shifts", "LAKE", "상담사별 근무 시작·종료"), feed("근무표", "staff_shift_activities", "LAKE", "근무 안의 휴식·점심·교육"), feed("근무표", "shift_activities", "LAKE", "근무 활동과 휴가 종류"), feed("근무표", "shift_profiles", "LAKE", "근무조"), feed("근무표", "shift_rotation_patterns", "LAKE", "근무조 순환"), feed("근무표", "shift_rotation_steps", "LAKE", "순환 순서와 기간"),
        feed("근무표", "staffing_groups", "LAKE", "함께 편성하는 상담사 묶음"), feed("근무표", "staff_scheduling_profile", "LAKE", "상담사별 근무조"), feed("겸임·스킬별 처리", "staff_demand_group", "LAKE", "상담사가 맡는 스킬과 우선순위"), feed("겸임·스킬별 처리", "Kinesis 상담 기록", "API", "상담사가 상담그룹마다 실제로 받은 콜"),
        feed("휴가", "staff_timeoffs", "LAKE", "휴가 신청과 승인 상태"), feed("휴가", "staff_timeoff_balance_changes", "LAKE", "남은 휴가"), feed("휴가", "CreateTimeOff · ApproveTimeOff · RejectTimeOff · CancelTimeOff", "API", "콘솔에서 바로 신청·승인·반려·취소"), feed("휴가", "PutTimeOffBalance", "API", "남은 휴가 넣기"),
        feed("인력 현황", "GetMetricDataV2", "API", "근무 준수율 (AGENT_SCHEDULED_TIME, AGENT_ADHERENT_TIME)"), feed("인력 현황", "GetCurrentUserData", "API", "상담사의 지금 상태"));
    private static Feed feed(String screen, String name, String kind, String note) { return new Feed(screen, name, kind, null, null, null, note); }

    private final Lake lake; private final ConnectSchedulingClient time; private final ConnectClient connect; private final String instance; private final Directory dir; private final JdbcTemplate db; private final ObjectMapper om;
    private final Map<String, Object[]> calls = new ConcurrentHashMap<>(); private volatile Setup setup; private volatile long setupUntil; private volatile List<Adherence> adh = List.of(); private volatile long adhUntil; private final long keep;

    public ConnectWfm(CcProps props, Directory dir, JdbcTemplate db, ObjectMapper om) {
        this.dir = dir; this.db = db; this.om = om; instance = props.connect().instanceId(); keep = props.wfm().cacheSec() * 1000L; lake = props.wfm().database().isBlank() ? null : new Lake(props); Region r = Region.of(props.connect().region());
        var c = ConnectClient.builder().region(r); var t = ConnectSchedulingClient.builder().region(r); if (!props.connect().endpoint().isBlank()) { c.endpointOverride(URI.create(props.connect().endpoint())); t.endpointOverride(URI.create(props.connect().endpoint())); } connect = c.build(); time = t.build();
    }
    @Override public boolean simulated() { return false; }
    private Lake lake() { if (lake == null) throw new Lake.Unavailable("예측과 일정을 보려면 Amazon Connect 분석 데이터 레이크 연결이 필요합니다. 데이터 연결 화면의 준비 순서를 확인해 주세요."); return lake; }
    private static LocalDateTime now() { return LocalDateTime.now(SimSource.KST).withNano(0); }
    private static LocalDateTime kst(Instant i) { return i == null ? null : LocalDateTime.ofInstant(i, SimSource.KST).withNano(0); }

    @Override public Setup setup() {
        Setup s = setup; if (s != null && setupUntil > System.currentTimeMillis()) return s; Lake l = lake();
        try (var ex = Executors.newVirtualThreadPerTaskExecutor()) {
            var fg = ex.submit(() -> l.latest("forecast_groups", "forecast_group_arn", "forecast_group_version desc", true, "")); var dg = ex.submit(() -> l.latest("demand_group", "demand_group_arn", "demand_group_version desc", true, ""));
            var def = ex.submit(() -> l.latest("demand_group_definitions", "demand_group_arn, queue_id, channel", "demand_group_version desc", true, "")); var goal = ex.submit(() -> l.latest("schedule_goals", "entity_arn, channel, start_date_timestamp", "last_updated_timestamp desc", true, "start_date_timestamp<=current_timestamp and (end_date_timestamp is null or end_date_timestamp>=current_timestamp)"));
            var sg = ex.submit(() -> l.latest("staffing_groups", "staffing_group_arn", "staffing_group_version desc", true, "")); var sup = ex.submit(() -> l.latest("staffing_group_supervisors", "staffing_group_arn, supervisor_arn", "staffing_group_version desc", true, ""));
            var sp = ex.submit(() -> l.latest("shift_profiles", "shift_profile_arn", "shift_profile_version desc", true, "")); var rp = ex.submit(() -> l.latest("shift_rotation_patterns", "shift_rotation_pattern_arn", "shift_rotation_pattern_version desc", true, "")); var rs = ex.submit(() -> l.latest("shift_rotation_steps", "shift_rotation_pattern_arn, step_id", "shift_rotation_pattern_version desc", true, ""));
            var ac = ex.submit(() -> l.latest("shift_activities", "shift_activity_arn", "shift_activity_version desc", true, "")); var st = ex.submit(() -> l.latest("staff_scheduling_profile", "agent_arn", "staff_scheduling_profile_version desc", true, "")); var sd = ex.submit(() -> l.latest("staff_demand_group", "agent_arn, demand_group_arn", "staff_demand_group_version desc", true, ""));
            Map<String, List<Skill>> skills = new HashMap<>(); for (var r : sd.get()) skills.computeIfAbsent(r.id("agent_arn"), k -> new ArrayList<>()).add(new Skill(r.id("demand_group_arn"), Objects.toString(r.s("priority"), "MEDIUM").toUpperCase(Locale.ROOT)));
            for (var v : skills.values()) v.sort(Comparator.comparingInt(x -> List.of("HIGH", "MEDIUM", "LOW").indexOf(x.priority())));
            Map<String, Lake.Row> goals = new HashMap<>(); for (var r : goal.get()) if (r.d("goal_service_level_percentage") != null) goals.merge(r.id("entity_arn"), r, (a, b) -> "VOICE".equalsIgnoreCase(a.s("channel")) ? a : b);
            List<DemandGroup> groups = new ArrayList<>(); for (var r : dg.get()) { String id = r.id("demand_group_arn"), f = r.id("forecast_group_arn"); var g = goals.getOrDefault(id, goals.get(f)); groups.add(new DemandGroup(id, r.s("demand_group_name"), f, def.get().stream().filter(x -> id.equals(x.id("demand_group_arn"))).map(x -> x.id("queue_id")).distinct().toList(), g == null ? null : g.d("goal_service_level_percentage"), g == null || g.d("goal_service_level_seconds") == null ? null : (Integer) g.d("goal_service_level_seconds").intValue())); }
            LocalDate m = LocalDate.now(SimSource.KST); m = m.minusDays(m.getDayOfWeek().getValue() - 1);
            s = new Setup(m.minusWeeks(8), m.plusWeeks(18).minusDays(1), named(fg.get(), "forecast_group"), groups, sg.get().stream().map(r -> { String id = r.id("staffing_group_arn"); try { return new StaffingGroup(id, r.s("staffing_group_name"), sup.get().stream().filter(x -> id.equals(x.id("staffing_group_arn"))).map(x -> name(x.id("supervisor_arn"))).toList()); } catch (Exception e) { throw new CompletionException(e); } }).toList(),
                named(sp.get(), "shift_profile"), rp.get().stream().map(r -> { String id = r.id("shift_rotation_pattern_arn"); try { return new Rotation(id, r.s("shift_rotation_pattern_name"), rs.get().stream().filter(x -> id.equals(x.id("shift_rotation_pattern_arn"))).sorted(Comparator.comparing(x -> Objects.toString(x.s("step_id"), ""))).map(x -> new Wfm.Step(x.id("shift_profile_arn"), Objects.toString(x.s("duration"), ""))).toList()); } catch (Exception e) { throw new CompletionException(e); } }).toList(),
                ac.get().stream().map(r -> new Activity(r.id("shift_activity_arn"), r.s("shift_activity_name"), r.s("type"), r.s("sub_type"), r.b("is_adherence_tracked"), r.b("is_paid"))).toList(), st.get().stream().map(r -> new Staff(r.id("agent_arn"), r.id("staffing_group_arn"), r.id("shift_profile_arn"), r.id("shift_rotation_pattern_arn"), skills.getOrDefault(r.id("agent_arn"), List.of()))).toList());
        } catch (ExecutionException e) { if (e.getCause() instanceof RuntimeException r) throw r; throw new IllegalStateException(e.getCause()); } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IllegalStateException(e); }
        setup = s; setupUntil = System.currentTimeMillis() + keep; return s;
    }
    private static List<Named> named(List<Lake.Row> l, String p) { return l.stream().map(r -> new Named(r.id(p + "_arn"), r.s(p + "_name"))).toList(); }
    private String name(String agent) { var a = dir.agents().get(agent); return a == null ? agent : a.name(); }

    @Override public List<Wfm.Forecast> forecast(LocalDate from, LocalDate to) {
        return lake().latest("short_term_forecasts", "queue_id, channel, forecast_interval_start_time", "forecast_group_version desc, computed_time desc", false, "is_published=true and channel='VOICE' and " + Lake.between("forecast_interval_start_time", from, to)).stream()
            .map(r -> new Wfm.Forecast(r.id("queue_id"), r.s("channel"), r.t("forecast_interval_start_time"), r.n("contact_volume"), r.n("average_handle_time"), r.d("contact_volume_override"), r.d("average_handle_time_override"))).sorted(Comparator.comparing(Wfm.Forecast::at)).toList();
    }
    @Override public List<Daily> longTerm() {
        LocalDate d = LocalDate.now(SimSource.KST); return lake().latest("long_term_forecasts", "queue_id, channel, forecast_interval_start_time", "forecast_group_version desc, computed_time desc", false, "is_published=true and channel='VOICE' and " + Lake.between("forecast_interval_start_time", d, d.plusWeeks(14))).stream()
            .map(r -> new Daily(r.id("queue_id"), r.s("channel"), r.t("forecast_interval_start_time").toLocalDate(), Objects.requireNonNullElse(r.d("contact_volume_override"), r.n("contact_volume")), Objects.requireNonNullElse(r.d("average_handle_time_override"), r.n("average_handle_time")))).sorted(Comparator.comparing(Daily::day)).toList();
    }
    @Override public List<Intraday> intraday() {
        LocalDate d = LocalDate.now(SimSource.KST); return lake().latest("intraday_forecasts", "queue_arn, channel, forecast_interval_start_timestamp", "creation_timestamp desc", false, "channel='VOICE' and " + Lake.between("forecast_interval_start_timestamp", d, d)).stream()
            .map(r -> new Intraday(r.id("queue_arn"), r.s("channel"), r.t("forecast_interval_start_timestamp"), r.t("creation_timestamp"), r.n("contact_volume"), r.n("average_handle_time"))).sorted(Comparator.comparing(Intraday::at)).toList();
    }
    /** 인원은 채널 ALL 행에, 서비스레벨과 평균 대기는 채널별 행에 들어 있어 한 구간으로 합친다 */
    @Override public List<Metric> metrics(LocalDate from, LocalDate to) {
        Set<String> groups = setup().demandGroups().stream().map(DemandGroup::id).collect(Collectors.toSet()); Map<List<Object>, Lake.Row[]> m = new LinkedHashMap<>();
        for (var r : lake().latest("schedule_metrics", "entity_arn, channel, interval_start_timestamp", "last_updated_timestamp desc", true, "channel in('ALL','VOICE') and " + Lake.between("interval_start_timestamp", from, to))) if (groups.contains(r.id("entity_arn"))) m.computeIfAbsent(List.of(r.id("entity_arn"), r.t("interval_start_timestamp")), k -> new Lake.Row[2])["ALL".equals(r.s("channel")) ? 0 : 1] = r;
        return m.entrySet().stream().map(e -> { Lake.Row a = e.getValue()[0], v = e.getValue()[1], b = a == null ? v : a, c = v == null ? a : v; double need = b.n("required_agent_count"), have = b.n("scheduled_agent_count");
            return new Metric((String) e.getKey().get(0), (LocalDateTime) e.getKey().get(1), need, have, Objects.requireNonNullElse(b.d("required_agent_count_with_shrinkage"), need), Objects.requireNonNullElse(b.d("scheduled_agent_count_with_shrinkage"), have), b.d("unplanned_shrinkage_percentage"), first(b.d("scheduled_occupancy_with_shrinkage"), b.d("scheduled_occupancy")),
                first(c.d("projected_service_level_percentage_with_shrinkage"), c.d("scheduled_service_level_percentage")), first(c.d("projected_average_speed_of_answer_with_shrinkage"), c.d("scheduled_average_speed_of_answer"))); }).sorted(Comparator.comparing(Metric::at)).toList();
    }
    private static Double first(Double a, Double b) { return a != null ? a : b; }
    @Override public List<Shift> shifts(LocalDate from, LocalDate to) {
        Map<String, List<Slot>> slots = new HashMap<>(); Map<String, String> ver = new HashMap<>(); var shifts = lake().latest("staff_shifts", "shift_id", "shift_version desc", true, Lake.between("shift_start_timestamp", from, to)); for (var r : shifts) ver.put(r.s("shift_id"), r.s("shift_version"));
        // 활동은 근무와 같은 버전만 쓴다. 근무를 고치면 활동 ID 도 새로 생긴다
        for (var r : lake().latest("staff_shift_activities", "shift_id, activity_id", "shift_version desc", true, Lake.between("activity_start_timestamp", from, to.plusDays(1)))) if (Objects.equals(ver.get(r.s("shift_id")), r.s("shift_version"))) slots.computeIfAbsent(r.s("shift_id"), k -> new ArrayList<>()).add(new Slot(r.id("shift_activity_arn"), r.t("activity_start_timestamp"), r.t("activity_end_timestamp"), r.b("is_overtime")));
        return shifts.stream().map(r -> { List<Slot> l = slots.getOrDefault(r.s("shift_id"), new ArrayList<>()); l.sort(Comparator.comparing(Slot::start).thenComparing(Slot::end, Comparator.reverseOrder())); return new Shift(r.s("shift_id"), r.id("agent_arn"), r.t("shift_start_timestamp"), r.t("shift_end_timestamp"), l); }).toList();
    }

    // ── 휴가 ──
    private static final Map<String, String> STATUS = Map.of("WAITING_APPROVE", "AWAITING_APPROVAL", "WAITING_APPROVAL", "AWAITING_APPROVAL", "APPROVE", "APPROVED", "REJECT", "REJECTED", "CANCEL", "CANCELLED", "CANCELED", "CANCELLED");
    private List<TimeOff> saved() { return db.query("select data from cc_ops where kind='wfm_timeoff'", (r, i) -> om.readValue(r.getString(1), TimeOff.class)); }
    @Override public List<TimeOff> timeOffs(LocalDate from, LocalDate to) {
        Map<String, TimeOff> m = new LinkedHashMap<>(); if (lake != null) for (var r : lake.latest("staff_timeoffs", "timeoff_id", "timeoff_version desc", false, "timeoff_start_timestamp<" + Lake.ts(to.plusDays(1)) + " and timeoff_end_timestamp>" + Lake.ts(from))) { String s = Objects.toString(r.s("timeoff_status"), "PENDING").toUpperCase(Locale.ROOT); m.put(r.s("timeoff_id"), new TimeOff(r.s("timeoff_id"), r.id("agent_arn"), r.id("shift_activity_arn"), r.t("timeoff_start_timestamp"), r.t("timeoff_end_timestamp"), STATUS.getOrDefault(s, s), r.n("effective_timeoff_hours"), "", r.t("last_updated_timestamp"), "", List.of())); }
        for (TimeOff t : saved()) if (t.overlaps(from.atStartOfDay(), to.plusDays(1).atStartOfDay())) m.merge(t.id(), t, (a, b) -> a.updatedAt() != null && b.updatedAt() != null && a.updatedAt().isAfter(b.updatedAt()) ? a : b.hours() > 0 ? b : new TimeOff(b.id(), b.agentId(), b.activityId(), b.start(), b.end(), b.status(), a.hours(), b.description(), b.updatedAt(), b.updatedBy(), b.issues()));
        return m.values().stream().sorted(Comparator.comparing(TimeOff::start).thenComparing(TimeOff::id)).toList();
    }
    @Override public List<Balance> balances() { return lake == null ? List.of() : lake.latest("staff_timeoff_balance_changes", "agent_arn, shift_activity_arn", "timeoff_balance_version desc", false, "").stream().map(r -> new Balance(r.id("agent_arn"), r.id("shift_activity_arn"), r.n("remaining_balance_in_hours"))).toList(); }
    private <T> T api(String feed, Supplier<T> f) {
        try { T r = f.get(); calls.put(feed, new Object[]{now(), null}); return r; }
        catch (ConnectSchedulingException e) { String m = Objects.toString(e.awsErrorDetails() == null ? e.getMessage() : e.awsErrorDetails().errorMessage(), e.getClass().getSimpleName()); calls.put(feed, new Object[]{now(), m}); throw new IllegalArgumentException("Amazon Connect가 처리하지 않았습니다: " + m); }
    }
    private static final String WRITE = "CreateTimeOff · ApproveTimeOff · RejectTimeOff · CancelTimeOff";
    private static RuleFailureAction rule(boolean override) { return override ? RuleFailureAction.OVERRIDE : RuleFailureAction.REJECT; }
    /** 처리 뒤 상태를 다시 읽는다. 승인이 규칙에 걸리면 상태가 그대로이고 이유가 함께 온다 */
    private TimeOff reread(String agent, String id, String by) {
        GetTimeOffResponse r = null; for (int i = 0; i < 6; i++) { r = time.getTimeOff(b -> b.instanceId(instance).userId(agent).timeOffId(id)); if (r.status() != TimeOffStatus.PENDING) break; try { Thread.sleep(400); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; } }
        List<Issue> l = r.validationResults().stream().map(v -> new Issue(v.severityAsString(), v.codeAsString())).toList(); TimeOff t = new TimeOff(id, agent, r.shiftActivityId(), kst(r.startAt()), kst(r.endAt()), r.statusAsString(), 0, Objects.toString(r.description(), ""), r.updatedAt() == null ? now() : kst(r.updatedAt()), by, l);
        String data = om.writeValueAsString(t); Timestamp at = Timestamp.valueOf(now()); if (db.update("update cc_ops set data=?, updated_by=?, updated_at=? where kind='wfm_timeoff' and id=?", data, by, at, id) == 0) db.update("insert into cc_ops(kind,id,data,updated_by,updated_at) values('wfm_timeoff',?,?,?,?)", id, data, by, at); return t;
    }
    @Override public TimeOff create(String agentId, String activityId, LocalDateTime start, LocalDateTime end, String description, boolean approve, boolean override, String by) {
        return api(WRITE, () -> { var r = time.createTimeOff(b -> b.instanceId(instance).userId(agentId).shiftActivityId(activityId).startAt(start.atZone(SimSource.KST).toInstant()).endAt(end.atZone(SimSource.KST).toInstant()).description(description.isBlank() ? null : description).approvalType(approve ? ApprovalType.AUTOMATIC : ApprovalType.AWAIT_APPROVAL).ruleFailureAction(rule(override)).clientToken(UUID.randomUUID().toString())); return reread(agentId, r.timeOffId(), by); });
    }
    @Override public TimeOff act(String agentId, String id, String act, String description, boolean override, String by) {
        String d = description == null || description.isBlank() ? null : description;
        return api(WRITE, () -> { switch (act) { case "approve" -> time.approveTimeOff(b -> b.instanceId(instance).userId(agentId).timeOffId(id).description(d).ruleFailureAction(rule(override))); case "reject" -> time.rejectTimeOff(b -> b.instanceId(instance).userId(agentId).timeOffId(id).description(d)); case "cancel" -> time.cancelTimeOff(b -> b.instanceId(instance).userId(agentId).timeOffId(id).description(d)); default -> throw new IllegalArgumentException("모르는 처리입니다."); } return reread(agentId, id, by); });
    }
    @Override public void balance(String agentId, String activityId, double hours, String by) { api("PutTimeOffBalance", () -> time.putTimeOffBalance(b -> b.instanceId(instance).userId(agentId).shiftActivityId(activityId).balance(x -> x.value(value(hours)).unit(DurationUnit.MINUTES)))); if (lake != null) lake.clear(); }
    private static int value(double hours) { return (int) Math.round(hours * 60); }

    /** 1분에 한 번만 부른다 (GetMetricDataV2 호출 한도) */
    @Override public synchronized List<Adherence> adherence() {
        if (adhUntil > System.currentTimeMillis()) return adh; List<String> ids = List.copyOf(dir.agents().keySet()); Map<String, int[]> m = new LinkedHashMap<>(); Instant end = Instant.now(), start = LocalDate.now(SimSource.KST).atStartOfDay(SimSource.KST).toInstant(); String arn = instanceArn();
        try {
            for (int i = 0; i < ids.size(); i += 100) { List<String> part = ids.subList(i, Math.min(i + 100, ids.size()));
                for (var r : connect.getMetricDataV2Paginator(b -> b.resourceArn(arn).startTime(start).endTime(end).interval(x -> x.timeZone("Asia/Seoul").intervalPeriod(IntervalPeriod.TOTAL)).filters(FilterV2.builder().filterKey("AGENT").filterValues(part).build()).groupings("AGENT").metrics(MetricV2.builder().name("AGENT_SCHEDULED_TIME").build(), MetricV2.builder().name("AGENT_ADHERENT_TIME").build()))) for (var x : r.metricResults()) { int[] v = m.computeIfAbsent(Wfm.tail(x.dimensions().get("AGENT")), k -> new int[2]); for (var c : x.collections()) if (c.value() != null) v[c.metric().name().equals("AGENT_SCHEDULED_TIME") ? 0 : 1] = c.value().intValue(); } }
            calls.put("GetMetricDataV2", new Object[]{now(), null}); adh = m.entrySet().stream().map(e -> new Adherence(e.getKey(), e.getValue()[0], e.getValue()[1])).toList();
        } catch (ConnectException e) { calls.put("GetMetricDataV2", new Object[]{now(), e.getMessage()}); throw new Lake.Unavailable("근무 준수 값을 받지 못했습니다. 데이터 연결 화면에서 원인을 확인해 주세요."); }
        adhUntil = System.currentTimeMillis() + 60_000; return adh;
    }
    private String arn; private String instanceArn() { if (arn == null) arn = connect.describeInstance(b -> b.instanceId(instance)).instance().arn(); return arn; }

    @Override public List<Feed> feeds() {
        return FEEDS.stream().map(f -> { if (f.kind().equals("LAKE")) { Object[] x = lake == null ? null : lake.seen.get(f.name()); return new Feed(f.screen(), f.name(), f.kind(), lake == null ? "OFF" : x == null ? "READY" : x[2] == null ? "OK" : "ERROR", x == null ? null : (Integer) x[0], x == null ? null : (LocalDateTime) x[1], x == null || x[2] == null ? f.note() : (String) x[2]); }
            Object[] x = calls.get(f.name()); return new Feed(f.screen(), f.name(), f.kind(), x == null ? "READY" : x[1] == null ? "OK" : "ERROR", null, x == null ? null : (LocalDateTime) x[0], x == null || x[1] == null ? f.note() : (String) x[1]); }).toList();
    }
    @Override public void refresh() { if (lake != null) lake.clear(); setupUntil = adhUntil = 0; }
}
