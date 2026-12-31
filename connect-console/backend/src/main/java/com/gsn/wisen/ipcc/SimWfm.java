package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Wfm.*;
import com.gsn.wisen.ipcc.Wfm.Shift;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/**
 * 모의 인력 운영 데이터. 모의 콜센터(DaySimulator)와 이어져 있어 예측은 지난 4주 같은 요일의 콜에서, 근무표는 그날 실제 행동에서 나온다.
 * 돌려주는 모양은 Amazon Connect 데이터 레이크와 같다. 휴가 신청·승인만 DB 에 남긴다.
 */
@Component
@ConditionalOnProperty(name = "cc.source", havingValue = "sim", matchIfMissing = true)
public class SimWfm implements Wfm.Source {
    static final int OPEN = 9 * 60, SLOTS = 36, SPAN = 900; static final double SHRINK = 12;
    /** 근무표 한 칸(15분)이 무엇인지. 순서가 ACTIVITY 의 번호 */
    private static final String[] ACTIVITY = {null, "ac-break", "ac-meal", "ac-train", "ac-admin"};
    static final List<Activity> ACTIVITIES = List.of(new Activity("ac-break", "휴식", "NON_PRODUCTIVE", "BREAK_OR_MEAL", true, true), new Activity("ac-meal", "점심", "NON_PRODUCTIVE", "BREAK_OR_MEAL", true, false), new Activity("ac-train", "교육", "NON_PRODUCTIVE", "NONE", true, true),
        new Activity("ac-admin", "사무 처리", "NON_PRODUCTIVE", "NONE", true, true), new Activity("ac-annual", "연차", "LEAVE", "NONE", false, true), new Activity("ac-sick", "병가", "LEAVE", "NONE", false, true), new Activity("ac-event", "경조 휴가", "LEAVE", "NONE", false, true));
    private static final String[] MEALS = {"11:30", "12:00", "12:30", "13:00"};
    private static final Object[][] GROUPS = {{"dg-order", "주문·취소", List.of("Q01", "Q02"), 80.0}, {"dg-point", "포인트·시스템", List.of("Q03", "Q07"), 80.0}, {"dg-card", "복지카드", List.of("Q04"), 80.0}, {"dg-leisure", "휴양·검진", List.of("Q05", "Q06"), 80.0}, {"dg-corp", "기업 고객 전담", List.of("Q08"), 90.0}};
    private static final int ROTATING = 2;   // 점심조가 매주 바뀌는 팀 (도급 복지몰 2팀)
    private final TelephonySource src; private final Directory dir; private final JdbcTemplate db; private final ObjectMapper om;
    private final Map<LocalDate, Day> days = new LinkedHashMap<>(64, .75f, true) { @Override protected boolean removeEldestEntry(Map.Entry<LocalDate, Day> e) { return size() > 90; } };

    public SimWfm(TelephonySource src, Directory dir, JdbcTemplate db, ObjectMapper om) { this.src = src; this.dir = dir; this.db = db; this.om = om; }
    @Override public boolean simulated() { return true; }
    private LocalDate today() { return src.now().toLocalDate(); }
    private static LocalDate monday(LocalDate d) { return d.minusDays(d.getDayOfWeek().getValue() - 1); }

    /** 하루 모의 실행에서 인력 운영에 쓰는 것만 남긴 것 */
    private record Day(double[][] calls, double[][] work, List<DaySimulator.Aux> spans, boolean[] present) {}
    private synchronized Day day(LocalDate d) {
        return days.computeIfAbsent(d, k -> {
            DaySimulator s = new DaySimulator(k); double[][] c = new double[8][SLOTS], w = new double[8][2]; boolean[] p = new boolean[DaySimulator.AGENTS.size()];
            for (var x : s.calls) if (x.enq >= 0 && x.start >= OPEN * 60 && x.start < (OPEN + SLOTS * 15) * 60) { c[x.q][(x.start / 60 - OPEN) / 15]++; if (x.connect >= 0) { w[x.q][0]++; w[x.q][1] += x.done - x.connect; } }
            for (var a : s.spans) if (a.state().equals("LOGIN")) p[a.agent()] = true; return new Day(c, w, List.copyOf(s.spans), p); });
    }

    // ── 설정 ──
    @Override public Setup setup() {
        LocalDate m = monday(today()); List<StaffingGroup> sg = new ArrayList<>(); List<Staff> staff = new ArrayList<>(); List<String> teams = DaySimulator.AGENTS.stream().map(Model.Agent::team).distinct().toList(); String[] boss = {"박정우", "김도윤", "김도윤", "김도윤"};
        for (int i = 0; i < teams.size(); i++) sg.add(new StaffingGroup("sg-" + (i + 1), teams.get(i), List.of(boss[i])));
        for (int a = 0; a < DaySimulator.AGENTS.size(); a++) { int t = teams.indexOf(DaySimulator.AGENTS.get(a).team()); staff.add(new Staff(DaySimulator.AGENTS.get(a).id(), "sg-" + (t + 1), t == ROTATING ? null : "sp-" + (a % 4 + 1), t == ROTATING ? "rp-1" : null, skills(a))); }
        List<Named> sp = new ArrayList<>(); List<Step> steps = new ArrayList<>(); for (int i = 0; i < 4; i++) { sp.add(new Named("sp-" + (i + 1), "주간 " + (char) ('A' + i) + "조 (점심 " + MEALS[i] + ")")); steps.add(new Step("sp-" + (i + 1), "1주")); }
        return new Setup(m.minusDays(7), m.plusDays(20), List.of(new Named("fg-1", "고객센터 전체")), Arrays.stream(GROUPS).map(g -> new DemandGroup((String) g[0], (String) g[1], "fg-1", queues(g), (Double) g[3], 30)).toList(), sg, sp, List.of(new Rotation("rp-1", "점심조 4주 순환", steps)), ACTIVITIES, staff);
    }
    @SuppressWarnings("unchecked") private static List<String> queues(Object[] g) { return (List<String>) g[2]; }
    private static int group(int q) { String id = "Q%02d".formatted(q + 1); for (int i = 0; i < GROUPS.length; i++) if (queues(GROUPS[i]).contains(id)) return i; throw new IllegalStateException(id); }
    private static List<Skill> skills(int agent) {
        List<Skill> l = new ArrayList<>(); String[] pr = {"HIGH", "MEDIUM", "LOW"};
        for (String q : DaySimulator.skillIds().get(agent)) { String g = (String) GROUPS[group(Integer.parseInt(q.substring(1)) - 1)][0]; if (l.stream().noneMatch(x -> x.demandGroupId().equals(g))) l.add(new Skill(g, pr[Math.min(l.size(), 2)])); } return l;
    }
    /** 겸임 상담사의 한 시간을 우선순위대로 나눈다 */
    static final Map<String, Double> WEIGHT = Map.of("HIGH", 6.0, "MEDIUM", 3.0, "LOW", 1.0);

    // ── 예측 ──
    private static double season(LocalDate d) { return (d.getDayOfMonth() >= 25 ? 1.08 : 1) * (d.getMonthValue() == 12 || d.getMonthValue() == 7 ? 1.07 : 1); }
    /** 지난 4주 같은 요일(모두 어제까지)의 평균을 다듬고 월말·성수기 비율을 곱한다 */
    private record Base(double[][] calls, double[] aht) {}
    private Base base(LocalDate d) {
        double[][] c = new double[8][SLOTS]; double[] n = new double[8], w = new double[8]; int used = 0; LocalDate last = today();
        for (LocalDate p = d.minusDays(7); used < 4; p = p.minusDays(7)) { if (!p.isBefore(last) || !DaySimulator.workday(p)) continue; used++; Day x = day(p); for (int q = 0; q < 8; q++) { n[q] += x.work[q][0]; w[q] += x.work[q][1]; for (int s = 0; s < SLOTS; s++) c[q][s] += x.calls[q][s] / season(p) / 4; } }
        double[][] o = new double[8][SLOTS]; double[] aht = new double[8];
        for (int q = 0; q < 8; q++) { aht[q] = Math.round(w[q] / n[q]); for (int s = 0; s < SLOTS; s++) o[q][s] = Math.round((.5 * c[q][s] + .25 * c[q][Math.max(0, s - 1)] + .25 * c[q][Math.min(SLOTS - 1, s + 1)]) * season(d) * 10) / 10.0; }
        return new Base(o, aht);
    }
    /** 사람이 예측을 고쳐 둔 날 하나. 다음 주 이후 첫 월요일(쉬면 그다음 근무일) 오전의 취소·환불 */
    private LocalDate edited() { LocalDate d = monday(today()).plusDays(7); while (!DaySimulator.workday(d)) d = d.plusDays(1); return d; }
    @Override public List<Forecast> forecast(LocalDate from, LocalDate to) {
        List<Forecast> out = new ArrayList<>(); LocalDate ed = edited();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) { if (!DaySimulator.workday(d)) continue; Base b = base(d);
            for (int q = 0; q < 8; q++) for (int s = 0; s < SLOTS; s++) { boolean e = d.equals(ed) && q == 1 && s >= 4 && s < 12; out.add(new Forecast("Q%02d".formatted(q + 1), "VOICE", at(d, s), b.calls[q][s], b.aht[q], e ? (Double) (Math.round(b.calls[q][s] * 13) / 10.0) : null, e ? (Double) (b.aht[q] + 20) : null)); } }
        return out;
    }
    private static LocalDateTime at(LocalDate d, int slot) { return d.atStartOfDay().plusMinutes(OPEN + slot * 15L); }
    @Override public List<Daily> longTerm() {
        List<Daily> out = new ArrayList<>(); LocalDate a = monday(today()).plusDays(7); Map<DayOfWeek, Base> m = new HashMap<>(); Map<DayOfWeek, LocalDate> ref = new HashMap<>();
        for (LocalDate d = a; d.isBefore(a.plusWeeks(13)); d = d.plusDays(1)) { if (!DaySimulator.workday(d)) continue; LocalDate day = d; Base b = m.computeIfAbsent(d.getDayOfWeek(), k -> { ref.put(k, day); return base(day); });
            double f = season(d) / season(ref.get(d.getDayOfWeek())) * (1 + (d.toEpochDay() - a.toEpochDay()) * .0004); for (int q = 0; q < 8; q++) out.add(new Daily("Q%02d".formatted(q + 1), "VOICE", d, Math.round(Arrays.stream(b.calls[q]).sum() * f * 10) / 10.0, b.aht[q])); }
        return out;
    }
    /** 한 시간마다, 그때까지 실제로 들어온 콜과 예측의 비율로 남은 구간을 고친다 */
    List<Intraday> intradayAll() {
        LocalDate d = today(); List<Intraday> out = new ArrayList<>(); if (!DaySimulator.workday(d)) return out; Base b = base(d); Day x = day(d);
        for (int cut = 4; cut < SLOTS; cut += 4) for (int q = 0; q < 8; q++) { double a = 0, f = 0; for (int s = 0; s < cut; s++) { a += x.calls[q][s]; f += b.calls[q][s]; } double k = Math.clamp(f == 0 ? 1 : (a + 20) / (f + 20), .7, 1.5);
            for (int s = cut; s < SLOTS; s++) out.add(new Intraday("Q%02d".formatted(q + 1), "VOICE", at(d, s), at(d, cut), Math.round(b.calls[q][s] * k * 10) / 10.0, b.aht[q])); }
        return out;
    }
    @Override public List<Intraday> intraday() { LocalDateTime now = src.now(); LocalDateTime last = intradayAll().stream().map(Intraday::createdAt).filter(t -> !t.isAfter(now)).max(Comparator.naturalOrder()).orElse(null); return intradayAll().stream().filter(x -> x.createdAt().equals(last)).toList(); }

    // ── 근무표 ──
    private int profile(int agent, LocalDate d) { boolean turn = DaySimulator.AGENTS.get(agent).team().equals(DaySimulator.AGENTS.stream().map(Model.Agent::team).distinct().toList().get(ROTATING)); long w = (monday(d).toEpochDay() - monday(today()).toEpochDay()) / 7; return Math.floorMod(agent + (turn ? (int) w : 0), 4); }
    /** 15분 칸마다 무엇을 할지. 휴식·교육은 그날 모의 행동과 가까운 시각에 둔다 */
    private int[] plan(int agent, LocalDate d) {
        int[] p = new int[SLOTS]; int meal = 10 + 2 * profile(agent, d); for (int s = meal; s < meal + 4; s++) p[s] = 2; int breaks = 0;
        for (String st : List.of("BREAK", "TRAINING", "WORK")) for (var x : day(d).spans) { if (x.agent() != agent || !x.state().equals(st)) continue;
            int from = Math.round((x.from() / 60f - OPEN) / 15), len = st.equals("BREAK") ? 1 : Math.max(1, Math.round((x.to() - x.from()) / 900f)); boolean free = from > 0 && from + len <= SLOTS; for (int s = from; free && s < from + len; s++) free = p[s] == 0; if (!free) continue;
            for (int s = from; s < from + len; s++) p[s] = st.equals("BREAK") ? 1 : st.equals("TRAINING") ? 3 : 4; if (st.equals("BREAK")) breaks++; }
        for (int s : new int[]{5 + agent % 4, 25 + agent % 4}) if (breaks < 2 && p[s] == 0) { p[s] = 1; breaks++; } return p;
    }
    @Override public List<Shift> shifts(LocalDate from, LocalDate to) {
        List<Shift> out = new ArrayList<>();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) { if (!DaySimulator.workday(d)) continue;
            for (int a = 0; a < DaySimulator.AGENTS.size(); a++) { int[] p = plan(a, d); List<Slot> l = new ArrayList<>(); for (int s = 0, e; s < SLOTS; s = e) { e = s; while (e < SLOTS && p[e] == p[s]) e++; l.add(new Slot(ACTIVITY[p[s]], at(d, s), at(d, e), false)); }
                boolean late = d.getDayOfWeek() == DayOfWeek.MONDAY && a % 17 == 3; if (late) l.add(new Slot(null, at(d, SLOTS), at(d, SLOTS + 2), true));
                out.add(new Shift("sh-" + d.toString().replace("-", "") + "-" + DaySimulator.AGENTS.get(a).id(), DaySimulator.AGENTS.get(a).id(), at(d, 0), at(d, late ? SLOTS + 2 : SLOTS), l)); } }
        return out;
    }

    // ── 휴가 ──
    private static final String[] LEAVE = {"ac-annual", "ac-annual", "ac-annual", "ac-annual", "ac-annual", "ac-sick", "ac-event"};
    /** 모의 콜센터에서 쉬는 상담사는 이미 승인된 휴가이고, 앞날의 신청 몇 건은 승인을 기다린다 */
    List<TimeOff> seeds(LocalDate from, LocalDate to) {
        List<TimeOff> out = new ArrayList<>(); LocalDate now = today();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) { if (!DaySimulator.workday(d)) continue; boolean[] p = day(d).present;
            for (int a = 0; a < p.length; a++) if (!p[a]) { String type = LEAVE[(int) ((d.toEpochDay() * 31 + a * 17) % LEAVE.length)]; out.add(new TimeOff("to-" + d.toString().replace("-", "") + "-" + DaySimulator.AGENTS.get(a).id(), DaySimulator.AGENTS.get(a).id(), type, at(d, 0), at(d, SLOTS), "APPROVED", 8, "", d.minusDays(6).isAfter(now) ? now.atTime(8, 40) : d.minusDays(6).atTime(16, 10), "팀장", List.of())); } }
        LocalDate d = now; int n = 0; int[] who = {20, 23, 26, 41, 55, 60, 7}; String[] why = {"가족 행사", "병원 진료", "개인 사정", "이사", "자녀 학교 행사", "", "건강검진"};
        while (n < who.length) { d = d.plusDays(1); if (!DaySimulator.workday(d)) continue; for (int k = 0; k < (n == 0 ? 3 : 1) && n < who.length; k++, n++) { int a = who[n]; while (!day(d).present[a]) a++; boolean half = n % 3 == 1; if (d.isBefore(from) || d.isAfter(to)) continue;
            out.add(new TimeOff("rq-" + d.toString().replace("-", "") + "-" + DaySimulator.AGENTS.get(a).id(), DaySimulator.AGENTS.get(a).id(), "ac-annual", at(d, half ? 20 : 0), at(d, SLOTS), "AWAITING_APPROVAL", half ? 4 : 8, why[n], now.minusDays(1).atTime(10 + n, 12), "상담사", List.of())); } }
        return out;
    }
    private List<TimeOff> saved() { return db.query("select data from cc_ops where kind='wfm_timeoff' order by id", (r, i) -> om.readValue(r.getString(1), TimeOff.class)); }
    private List<TimeOff> merged(LocalDate from, LocalDate to) {
        Map<String, TimeOff> m = new LinkedHashMap<>(); for (TimeOff t : seeds(from, to)) m.put(t.id(), t); for (TimeOff t : saved()) if (t.overlaps(from.atStartOfDay(), to.plusDays(1).atStartOfDay())) m.put(t.id(), t); return new ArrayList<>(m.values());
    }
    @Override public List<TimeOff> timeOffs(LocalDate from, LocalDate to) { List<TimeOff> l = merged(from, to); return l.stream().map(t -> t.status().equals("AWAITING_APPROVAL") ? t.with(check(t)) : t).sorted(Comparator.comparing(TimeOff::start).thenComparing(TimeOff::id)).toList(); }
    /** 근무조마다 하루에 함께 쉴 수 있는 인원 */
    static int allowance(int members) { return (int) Math.ceil(members * .15); }
    private List<Issue> check(TimeOff t) {
        List<Issue> l = new ArrayList<>(); List<TimeOff> near = merged(t.start().toLocalDate(), t.end().toLocalDate()).stream().filter(x -> !x.id().equals(t.id()) && x.alive() && x.overlaps(t.start(), t.end())).toList(); var team = dir.agents().get(t.agentId()).team();
        if (near.stream().anyMatch(x -> x.agentId().equals(t.agentId()))) l.add(new Issue("ERROR", "CONFLICTING_TIME_OFF_REQUEST"));
        if (balances().stream().anyMatch(b -> b.agentId().equals(t.agentId()) && b.activityId().equals(t.activityId()) && b.remainingHours() < t.hours())) l.add(new Issue("ERROR", "INSUFFICIENT_USER_TIME_OFF_BALANCE"));
        if (near.stream().filter(x -> x.status().equals("APPROVED") && Objects.equals(dir.agents().get(x.agentId()).team(), team)).map(TimeOff::agentId).distinct().count() >= allowance((int) dir.agents().values().stream().filter(a -> Objects.equals(a.team(), team)).count())) l.add(new Issue("ERROR", "INSUFFICIENT_STAFFING_GROUP_TIME_OFF_ALLOWANCE"));
        return l;
    }
    static double seedBalance(int agent) { return agent == 23 || agent == 24 ? 0 : 8 * (3 + agent * 7 % 11); }
    /** 연차 잔여. 콘솔에서 승인한 만큼 줄고, 직접 고치면 그 값에서 다시 센다 */
    @Override public List<Balance> balances() {
        Map<String, Double> set = new HashMap<>(), used = new HashMap<>(); db.query("select id,data from cc_ops where kind='wfm_balance'", r -> { set.put(r.getString(1), Double.parseDouble(r.getString(2))); });
        for (TimeOff t : saved()) if (t.status().equals("APPROVED") && t.activityId().equals("ac-annual")) used.merge(t.agentId(), t.hours(), Double::sum);
        List<Balance> l = new ArrayList<>(); for (int a = 0; a < DaySimulator.AGENTS.size(); a++) { String id = DaySimulator.AGENTS.get(a).id(); l.add(new Balance(id, "ac-annual", set.getOrDefault(id, seedBalance(a)) - used.getOrDefault(id, 0.0))); } return l;
    }
    @Override public synchronized void balance(String agentId, String activityId, double hours, String by) {
        if (!activityId.equals("ac-annual")) throw new IllegalArgumentException("잔여 시간을 관리하는 휴가 종류가 아닙니다."); double used = saved().stream().filter(t -> t.agentId().equals(agentId) && t.status().equals("APPROVED") && t.activityId().equals("ac-annual")).mapToDouble(TimeOff::hours).sum(); put("wfm_balance", agentId, String.valueOf(hours + used), by);
    }
    private void put(String kind, String id, String data, String by) { Timestamp now = Timestamp.valueOf(LocalDateTime.now(SimSource.KST)); if (db.update("update cc_ops set data=?, updated_by=?, updated_at=? where kind=? and id=?", data, by, now, kind, id) == 0) db.update("insert into cc_ops(kind,id,data,updated_by,updated_at) values(?,?,?,?,?)", kind, id, data, by, now); }
    private static void enforce(List<Issue> l, boolean override) { if (!l.isEmpty() && !override) throw new IllegalArgumentException(l.stream().map(i -> MESSAGE.get(i.code())).reduce((a, b) -> a + " " + b).orElseThrow() + " 그래도 진행하려면 '규칙 무시'를 골라 주세요."); }
    static final Map<String, String> MESSAGE = Map.of("CONFLICTING_TIME_OFF_REQUEST", "같은 시간에 다른 휴가가 있습니다.", "INSUFFICIENT_USER_TIME_OFF_BALANCE", "남은 휴가가 모자랍니다.", "INSUFFICIENT_GROUP_TIME_OFF_ALLOWANCE", "그룹이 함께 쉴 수 있는 한도를 넘습니다.", "INSUFFICIENT_STAFFING_GROUP_TIME_OFF_ALLOWANCE", "근무조가 함께 쉴 수 있는 인원을 넘습니다.");
    @Override public synchronized TimeOff create(String agentId, String activityId, LocalDateTime start, LocalDateTime end, String description, boolean approve, boolean override, String by) {
        if (ACTIVITIES.stream().noneMatch(a -> a.id().equals(activityId) && a.type().equals("LEAVE"))) throw new IllegalArgumentException("휴가 종류를 골라 주세요."); double h = hours(start, end); if (h == 0) throw new IllegalArgumentException("근무일과 근무 시간을 골라 주세요.");
        TimeOff t = new TimeOff("u" + Long.toString(System.currentTimeMillis(), 36), agentId, activityId, start, end, approve ? "APPROVED" : "AWAITING_APPROVAL", h, description, src.now(), by, List.of()); enforce(check(t), override); put("wfm_timeoff", t.id(), om.writeValueAsString(t), by); return t;
    }
    /** 근무 시간(점심 제외, 하루 8시간)과 겹치는 만큼 */
    static double hours(LocalDateTime a, LocalDateTime b) { double h = 0; for (LocalDate d = a.toLocalDate(); !d.isAfter(b.toLocalDate()); d = d.plusDays(1)) { if (!DaySimulator.workday(d)) continue; LocalDateTime s = at(d, 0).isAfter(a) ? at(d, 0) : a, e = at(d, SLOTS).isBefore(b) ? at(d, SLOTS) : b; if (s.isBefore(e)) { double x = Duration.between(s, e).toMinutes() / 60.0; h += x > 5 ? x - 1 : x; } } return h; }
    @Override public synchronized TimeOff act(String agentId, String id, String act, String description, boolean override, String by) {
        LocalDate t0 = today(); TimeOff t = merged(t0.minusDays(40), t0.plusDays(200)).stream().filter(x -> x.id().equals(id) && x.agentId().equals(agentId)).findFirst().orElseThrow(() -> new IllegalArgumentException("없는 휴가입니다.")); boolean wait = t.status().equals("AWAITING_APPROVAL");
        if (!t.start().isAfter(src.now())) throw new IllegalArgumentException("이미 시작된 휴가는 여기서 바꿀 수 없습니다."); if (!(wait || act.equals("cancel") && t.status().equals("APPROVED"))) throw new IllegalArgumentException("이미 처리된 신청입니다."); if (act.equals("approve")) enforce(check(t), override);
        TimeOff n = t.with(Map.of("approve", "APPROVED", "reject", "REJECTED", "cancel", "CANCELLED").get(act), description, src.now(), by); put("wfm_timeoff", id, om.writeValueAsString(n), by); return n;
    }

    // ── 필요 인원과 배치 인원 ──
    /** 휴가를 뺀 뒤 전화를 받을 수 있는 칸마다 상담사의 몫을 상담 묶음에 나눠 더한다 */
    @Override public List<Metric> metrics(LocalDate from, LocalDate to) {
        List<Metric> out = new ArrayList<>(); List<TimeOff> off = merged(from, to).stream().filter(t -> t.status().equals("APPROVED")).toList(); Map<String, List<TimeOff>> by = new HashMap<>(); for (TimeOff t : off) by.computeIfAbsent(t.agentId(), k -> new ArrayList<>()).add(t); int n = DaySimulator.AGENTS.size(), g = GROUPS.length;
        double[][] share = new double[n][g]; for (int a = 0; a < n; a++) { List<Skill> l = skills(a); double sum = l.stream().mapToDouble(x -> WEIGHT.get(x.priority())).sum(); for (Skill k : l) for (int i = 0; i < g; i++) if (GROUPS[i][0].equals(k.demandGroupId())) share[a][i] = WEIGHT.get(k.priority()) / sum; }
        Map<LocalDate, List<Forecast>> fc = new HashMap<>(); for (Forecast f : forecast(from, to)) fc.computeIfAbsent(f.at().toLocalDate(), k -> new ArrayList<>()).add(f);
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) { if (!fc.containsKey(d)) continue; double[][] have = new double[SLOTS][g], vol = new double[SLOTS][g], load = new double[SLOTS][g];
            for (int a = 0; a < n; a++) { int[] p = plan(a, d); List<TimeOff> mine = by.getOrDefault(DaySimulator.AGENTS.get(a).id(), List.of()); for (int s = 0; s < SLOTS; s++) { LocalDateTime x = at(d, s); if (p[s] == 0 && mine.stream().noneMatch(t -> t.overlaps(x, x.plusMinutes(15)))) for (int i = 0; i < g; i++) have[s][i] += share[a][i]; } }
            for (Forecast f : fc.get(d)) { int s = (f.at().getHour() * 60 + f.at().getMinute() - OPEN) / 15, i = group(Integer.parseInt(f.queueId().substring(1)) - 1); vol[s][i] += f.volume(); load[s][i] += f.volume() * f.aht(); }
            for (int i = 0; i < g; i++) for (int s = 0; s < SLOTS; s++) out.add(metric((String) GROUPS[i][0], at(d, s), vol[s][i], vol[s][i] == 0 ? 0 : load[s][i] / vol[s][i], have[s][i], (Double) GROUPS[i][3], 30)); }
        return out;
    }
    private static Metric metric(String g, LocalDateTime at, double vol, double aht, double have, double goal, int sec) {
        double k = 1 - SHRINK / 100, eff = have * k; int need = Erlang.required(vol, aht, SPAN, goal, sec); Double[] sl = Erlang.service(vol, aht, SPAN, eff, sec);
        return new Metric(g, at, need, r1(have), r1(need / k), r1(eff), SHRINK, eff == 0 ? null : (Double) r1(Math.min(100, 100 * vol * aht / SPAN / eff)), r1(sl[0]), sl[1] == null ? null : (Double) r1(sl[1]));
    }
    private static double r1(double v) { return Math.round(v * 10) / 10.0; }

    // ── 근무 준수 ──
    /** 1분마다 근무표와 실제 상태가 맞는지 본다. 쉬는 시간의 휴가 칸은 세지 않는다 */
    @Override public List<Adherence> adherence() {
        LocalDateTime now = src.now(); LocalDate d = now.toLocalDate(); if (!DaySimulator.workday(d)) return List.of(); int n = DaySimulator.AGENTS.size(), end = Math.min(now.getHour() * 60 + now.getMinute(), OPEN + SLOTS * 15); int[][] real = new int[n][1440]; for (int[] x : real) Arrays.fill(x, -1);
        List<DaySimulator.Aux> spans = new ArrayList<>(day(d).spans); spans.sort(Comparator.comparingInt(x -> x.state().equals("LOGIN") ? 0 : 1)); Map<String, Integer> code = Map.of("LOGIN", 0, "BREAK", 1, "MEAL", 2, "TRAINING", 3, "WORK", 4);
        for (var x : spans) for (int m = (x.from() + 59) / 60; m * 60 < x.to() && m < 1440; m++) real[x.agent()][m] = code.getOrDefault(x.state(), 9);
        List<TimeOff> off = merged(d, d).stream().filter(t -> t.status().equals("APPROVED")).toList(); List<Adherence> out = new ArrayList<>();
        for (int a = 0; a < n; a++) { String id = DaySimulator.AGENTS.get(a).id(); int[] p = plan(a, d); int all = 0, ok = 0; List<TimeOff> mine = off.stream().filter(t -> t.agentId().equals(id)).toList();
            for (int m = OPEN; m < end; m++) { LocalDateTime x = d.atStartOfDay().plusMinutes(m); if (mine.stream().anyMatch(t -> t.overlaps(x, x.plusMinutes(1)))) continue; all += 60; if (real[a][m] == p[(m - OPEN) / 15]) ok += 60; } out.add(new Adherence(id, all, ok)); }
        return out;
    }

    /** 단독 HTML 용. 화면 쪽 server.ts 가 같은 모양으로 되돌린다 */
    Map<String, Object> export() {
        Setup s = setup(); Map<String, Object> o = new LinkedHashMap<>(); o.put("setup", s); o.put("longterm", longTerm()); o.put("timeoffs", seeds(s.from(), s.to())); List<List<Object>> f = new ArrayList<>(), in = new ArrayList<>(), sh = new ArrayList<>();
        for (Forecast x : forecast(s.from(), s.to())) f.add(Arrays.asList(x.queueId(), x.at().toString(), x.contactVolume(), x.averageHandleTime(), x.contactVolumeOverride(), x.averageHandleTimeOverride())); for (Intraday x : intradayAll()) in.add(List.of(x.queueId(), x.at().toString(), x.createdAt().toString(), x.contactVolume(), x.averageHandleTime()));
        for (Shift x : shifts(s.from(), s.to())) { StringBuilder b = new StringBuilder(); for (Slot k : x.activities()) for (LocalDateTime t = k.start(); t.isBefore(k.end()); t = t.plusMinutes(15)) b.append(Arrays.asList(ACTIVITY).indexOf(k.activityId())); sh.add(List.of(x.agentId(), x.start().toLocalDate().toString(), b.toString())); }
        o.put("forecast", f); o.put("intraday", in); o.put("shifts", sh); List<Double> bal = new ArrayList<>(); for (int a = 0; a < DaySimulator.AGENTS.size(); a++) bal.add(seedBalance(a)); o.put("balances", bal); o.put("feeds", feeds()); return o;
    }

    @Override public List<Feed> feeds() { return ConnectWfm.FEEDS.stream().map(f -> new Feed(f.screen(), f.name(), f.kind(), "SIM", null, null, f.note())).toList(); }
    @Override public void refresh() { }
}
