package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.*;
import com.gsn.wisen.ipcc.Model.Queue;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * 하루치 콜센터를 통째로 모의 실행한다. 고객 인입 → IVR → 상담그룹 대기 → 상담사 배정(스킬·가장 오래 쉰 순) → 통화 → 후처리.
 * 날짜가 같으면 결과가 늘 같아서, 어느 시각이든 그때의 대기·상태를 다시 계산할 수 있다. 숫자는 모두 가상이다.
 */
final class DaySimulator {
    static final List<Center> CENTERS = List.of(new Center("HQ", "본사센터"), new Center("PARTNER", "도급센터"));
    static final List<Queue> QUEUES = List.of(
        new Queue("Q01", "주문·배송", "PARTNER", "복지몰 대표", 80), new Queue("Q02", "취소·환불", "PARTNER", "복지몰 대표", 80),
        new Queue("Q03", "포인트·제도", "PARTNER", "복지몰 대표", 80), new Queue("Q04", "차감·환급", "HQ", "복지카드", 80),
        new Queue("Q05", "휴양소·여가", "PARTNER", "휴양·건강", 80), new Queue("Q06", "건강검진", "PARTNER", "휴양·건강", 75),
        new Queue("Q07", "로그인·시스템", "PARTNER", "복지몰 대표", 80), new Queue("Q08", "기업 고객 전담", "HQ", "기업 고객", 90));
    private static final double[] Q_WEIGHT = {.25, .17, .16, .11, .10, .08, .08, .05};
    private static final String[][] CTYPES = {
        {"배송 문의", "주문·결제", "교환 신청", "상품 문의"}, {"취소 신청", "환불", "반품 신청", "취소 수수료"}, {"포인트", "제도 일반", "적립금", "할인쿠폰"},
        {"차감 문의", "환급", "영수증"}, {"휴양소 예약", "예약 취소", "이용권"}, {"검진 예약", "검진 변경", "검진 결과"},
        {"로그인 오류", "결제 오류", "접속 장애"}, {"제도 변경", "정산 문의", "관리자 문의"}};
    private static final String[] IVR = {"인사말", "본인 확인", "메뉴 선택", "대기 안내"};
    private static final String[] TEAMS = {"본사 전담팀", "도급 복지몰 1팀", "도급 복지몰 2팀", "도급 여가·검진팀"};
    private static final int[] TEAM_SIZE = {18, 18, 18, 14};
    private static final int[][][] TEAM_SKILLS = {
        {{3, 7}, {3, 7, 2}, {7, 3}, {3, 0}}, {{0, 1}, {0, 6}, {0, 1, 2}, {1, 0}}, {{2, 1}, {2, 0}, {1, 2}, {0, 2, 6}}, {{4, 5}, {5, 4}, {4, 5, 0}, {4, 6}}};
    static final List<Agent> AGENTS = roster();
    private static final int[][] SKILLS = skills();
    private static final double[] HOUR = {1.12, 1.38, 1.16, .74, .98, 1.12, 1.04, .98, .72};   // 09~17시
    private static final int OPEN = 9 * 3600, CLOSE = 18 * 3600;

    private static List<Agent> roster() {
        String[] last = {"김", "이", "박", "최", "정", "강", "조", "윤", "장", "임", "한", "오", "서", "신", "권", "황", "안"};
        String[] first = {"하린", "도현", "서윤", "민재", "지우", "예준", "수아", "건우", "다은", "시온", "유나", "태오", "나연", "주원", "가온", "은서", "라온", "세아", "준서"};
        List<Agent> out = new ArrayList<>(); int n = 0;
        for (int t = 0; t < TEAMS.length; t++) for (int i = 0; i < TEAM_SIZE[t]; i++, n++)
            out.add(new Agent("A%03d".formatted(n + 1), last[n % last.length] + first[(n * 7 + t) % first.length], t == 0 ? "HQ" : "PARTNER", TEAMS[t]));
        return List.copyOf(out);
    }
    private static int[][] skills() {
        int[][] s = new int[AGENTS.size()][]; int n = 0;
        for (int t = 0; t < TEAMS.length; t++) for (int i = 0; i < TEAM_SIZE[t]; i++) s[n++] = TEAM_SKILLS[t][i % TEAM_SKILLS[t].length];
        return s;
    }

    static List<List<String>> skillIds() { return Arrays.stream(SKILLS).map(x -> Arrays.stream(x).mapToObj(i -> QUEUES.get(i).id()).toList()).toList(); }

    /** 통화 1건의 진행. 시각은 하루 중 초 */
    static final class Call {
        String id, method, outcome, stage, ctype, issue, end; int cust, q, agent = -1, start, enq = -1, assign = -1, connect = -1, hangup, done, hold;
        boolean transfer, cbReq, risk, neg, summary; double quality; Model.Extra extra = Model.Extra.NONE;
        boolean text() { return method.equals("CHAT") || method.equals("MAIL"); }
        boolean waitingAt(int t) { return enq >= 0 && enq <= t && t < (assign >= 0 ? assign : hangup); }
    }
    record Aux(int agent, String state, int from, int to) {}

    final LocalDate day;
    final List<Call> calls = new ArrayList<>();
    final List<Aux> spans = new ArrayList<>();         // LOGIN 과 휴식·식사 등
    private final Random r;
    private final PriorityQueue<long[]> events = new PriorityQueue<>((a, b) -> a[0] != b[0] ? Long.compare(a[0], b[0]) : Long.compare(a[1], b[1])); // {초, 순번, 종류, 값}
    private final int n = AGENTS.size();
    private final int[] idleSince = new int[n]; private final boolean[] idle = new boolean[n], on = new boolean[n];
    @SuppressWarnings("unchecked") private final Deque<Aux>[] plan = new Deque[n];
    private final List<ArrayDeque<Call>> wait = new ArrayList<>();
    private final ArrayDeque<Call> dial = new ArrayDeque<>();
    private long seq;

    static boolean workday(LocalDate d) { return d.getDayOfWeek().getValue() <= 5 && !HOLIDAYS.contains(d.toString().substring(5)) && !MOVING.contains(d.toString()); }
    private static final Set<String> HOLIDAYS = Set.of("01-01", "03-01", "05-05", "06-06", "08-15", "10-03", "10-09", "12-25");
    private static final Set<String> MOVING = Set.of("2026-08-17", "2026-09-24", "2026-09-25", "2026-09-28", "2026-10-05", "2027-02-08", "2027-02-09", "2027-03-01");

    DaySimulator(LocalDate day) {
        this.day = day; r = new Random(day.toEpochDay() * 7919L + 17);
        for (int i = 0; i < 40; i++) r.nextInt();
        if (workday(day)) run();
    }

    private void at(int t, int kind, int v) { events.add(new long[]{t, seq++, kind, v}); }
    private double logn(double median, double sigma) { return median * Math.exp(sigma * r.nextGaussian()); }

    private void run() {
        for (int i = 0; i < QUEUES.size(); i++) wait.add(new ArrayDeque<>());
        for (int a = 0; a < n; a++) planAgent(a);
        double[] dow = {1.24, 1.06, .97, .93, .9};
        double volume = 2350 * dow[day.getDayOfWeek().getValue() - 1] * (.93 + r.nextDouble() * .14) * (day.getDayOfMonth() >= 25 ? 1.08 : 1)
            * (day.getMonthValue() == 12 || day.getMonthValue() == 7 ? 1.07 : 1);
        for (int i = 0, m = (int) volume; i < m; i++) arrival(r.nextInt(260_000), pickQueue(r.nextDouble()), OPEN + pickTime());
        // 특정 시각에 몰리는 인입 (알림·대기 화면이 비어 보이지 않게)
        surge(Q("Q06"), 14 * 3600 + 120, 34 * 60, 62); surge(Q("Q02"), 14 * 3600 + 420, 26 * 60, 54); surge(Q("Q01"), 10 * 3600 + 300, 25 * 60, 60);
        for (int i = 0, m = (int) (volume * .5); i < m; i++) {
            Call c = new Call(); c.method = "OUTBOUND"; c.cust = r.nextInt(260_000); c.q = pickQueue(r.nextDouble()); c.start = OPEN + 600 + (int) (r.nextDouble() * (CLOSE - OPEN - 1800));
            calls.add(c); at(c.start, 4, calls.size() - 1);
        }
        while (!events.isEmpty()) {
            long[] e = events.poll(); int t = (int) e[0], v = (int) e[3];
            switch ((int) e[2]) {
                case 0 -> enqueue(calls.get(v), v, t);
                case 1 -> { Call c = calls.get(v); if (c.assign < 0 && c.outcome == null) abandon(c, t); }
                case 2 -> free(v, t);
                case 4 -> { dial.add(calls.get(v)); for (int a = 0; a < n; a++) if (idle[a] && tryDial(a, t)) break; }
                default -> throw new IllegalStateException();
            }
        }
        calls.removeIf(c -> c.outcome == null);     // 업무가 끝날 때까지 걸지 못한 아웃바운드
        extras((int) volume);
        calls.sort(Comparator.comparingInt(c -> c.start));
        for (int i = 0; i < calls.size(); i++) calls.get(i).id = "SIM-%s-%05d".formatted(day.toString().replace("-", ""), i + 1);
    }
    /** 전환 받은 곳, 통화망 품질, 만족도, 채팅·메일. 전화 흐름의 난수와 섞이지 않게 따로 뽑는다 */
    private void extras(int volume) {
        Random x = new Random(day.toEpochDay() * 104729L + 5); for (int i = 0; i < 40; i++) x.nextInt();
        for (Call c : calls) {
            if (c.connect < 0) continue; String to = null;
            if (c.transfer) { int q = x.nextDouble() < .16 ? -1 : pickQueue(x.nextDouble()); if (q == c.q) q = (q + 1) % QUEUES.size(); to = q < 0 ? "EXT" : QUEUES.get(q).id(); }
            double bad = Math.max(0, 4.5 - c.quality); boolean loss = "패킷 손실".equals(c.issue);
            int lat = (int) (45 + Math.abs(x.nextGaussian()) * 18 + bad * (c.issue == null ? 20 : loss ? 45 : 150)), jit = (int) (4 + Math.abs(x.nextGaussian()) * 4 + bad * (c.issue == null ? 4 : loss ? 8 : 26));
            double pl = Math.round((Math.abs(x.nextGaussian()) * .15 + bad * (c.issue == null ? .2 : loss ? 2.6 : .5)) * 100) / 100.0;
            boolean sent = c.method.equals("INBOUND") && !c.transfer && x.nextDouble() < .7; Integer score = null;
            if (sent && x.nextDouble() < .34) { double s = 4.55 - (c.neg ? 1.7 : 0) - (c.connect - c.enq > 60 ? .5 : 0) - (c.agent * 53 % 10) / 22.0 + x.nextGaussian() * .8; score = (int) Math.clamp(Math.round(s), 1, 5); }
            c.extra = new Model.Extra(to, lat, jit, pl, sent, score, 0, 0);
        }
        for (int i = 0, m = (int) (volume * .13); i < m; i++) {
            Call c = new Call(); boolean chat = x.nextDouble() < .72; c.method = chat ? "CHAT" : "MAIL"; c.cust = x.nextInt(260_000); c.q = pickQueue(x.nextDouble()); c.start = OPEN + (int) (x.nextDouble() * (CLOSE - OPEN - 1200));
            int wait = (int) Math.min(chat ? 900 : 14400, Math.exp((chat ? 3.6 : 7.6) + x.nextGaussian() * .8)), sec = (int) Math.min(5400, Math.exp((chat ? 6.0 : 5.6) + x.nextGaussian() * .5));
            if (chat && x.nextDouble() < .06) { c.outcome = "TXT_LEFT"; c.end = "고객 종료"; c.hangup = c.done = c.start + Math.min(wait, 400); calls.add(c); continue; }
            List<Integer> can = new ArrayList<>(); for (int a = 0; a < n; a++) if (has(a, c.q)) can.add(a);
            if (c.start + wait + sec > CLOSE) continue;                   // 다음 날 답하는 문의는 세지 않는다
            c.agent = can.get(x.nextInt(can.size())); c.outcome = "DONE"; c.end = "상담 완료"; c.hangup = c.done = c.start + wait + sec; String[] ct = CTYPES[c.q]; c.ctype = ct[(int) (ct.length * Math.pow(x.nextDouble(), 1.5))];
            boolean sent = chat && x.nextDouble() < .8; c.extra = new Model.Extra(null, null, null, null, sent, sent && x.nextDouble() < .4 ? Integer.valueOf((int) Math.clamp(Math.round(4.3 + x.nextGaussian() * .8), 1, 5)) : null, wait, sec); calls.add(c);
        }
    }
    private static int Q(String id) { return Integer.parseInt(id.substring(1)) - 1; }
    private int pickQueue(double x) { for (int i = 0; i < Q_WEIGHT.length; i++) if ((x -= Q_WEIGHT[i]) < 0) return i; return 0; }
    private int pickTime() { double sum = Arrays.stream(HOUR).sum(), x = r.nextDouble() * sum; for (int h = 0; h < 9; h++) { if (x < HOUR[h]) return (int) ((h + x / HOUR[h]) * 3600); x -= HOUR[h]; } return 0; }
    private void surge(int q, int from, int len, int count) { for (int i = 0; i < count; i++) arrival(r.nextInt(260_000), q, from + (int) (len * Math.pow(r.nextDouble(), .8))); }

    private void planAgent(int a) {
        plan[a] = new ArrayDeque<>();
        if (r.nextDouble() < .09) return;                          // 휴가
        int in = OPEN - 60 - r.nextInt(840), out = CLOSE + r.nextInt(300);
        spans.add(new Aux(a, "LOGIN", in, out));
        List<Aux> p = new ArrayList<>();
        int meal = (11 * 60 + 30 + 30 * (a % 4)) * 60 + r.nextInt(240);
        p.add(new Aux(a, "MEAL", meal, meal + 3400 + r.nextInt(260)));
        for (int s : new int[]{10 * 3600, 15 * 3600}) { int t = s + r.nextInt(4200); p.add(new Aux(a, "BREAK", t, t + 480 + r.nextInt(420))); }
        for (int s : new int[]{9 * 3600 + 900, 13 * 3600 + 2400, 16 * 3600}) if (r.nextDouble() < .45) { int t = s + r.nextInt(4500); p.add(new Aux(a, "WORK", t, t + 1500 + r.nextInt(1800))); }
        for (int i = r.nextInt(3); i > 0; i--) { int t = OPEN + 1800 + r.nextInt(27000); p.add(new Aux(a, "AWAY", t, t + 150 + r.nextInt(r.nextDouble() < .12 ? 1800 : 420))); }
        if (r.nextDouble() < .07) { int t = 15 * 3600 + r.nextInt(5400); p.add(new Aux(a, "TRAINING", t, t + 1800)); }
        if (r.nextDouble() < .16) { int t = OPEN + 1800 + r.nextInt(27000); p.add(new Aux(a, "MISSED", t, t + 25 + r.nextInt(60))); }
        p.sort(Comparator.comparingInt(Aux::from)); plan[a].addAll(p);
        for (Aux x : p) at(x.from, 2, a);
        on[a] = true; at(Math.max(in, OPEN - 30), 2, a); logout[a] = out;
        at(out, 2, a);
    }
    private final int[] logout = new int[n], busyUntil = new int[n];

    private void arrival(int cust, int q, int t) {
        Call c = new Call(); c.method = "INBOUND"; c.cust = cust; c.q = q; c.start = t; calls.add(c);
        double x = r.nextDouble(); int ivr = 22 + r.nextInt(38);
        if (x < .115) { c.outcome = "SELF"; c.stage = "자체 완결"; c.hangup = c.done = t + ivr + 40 + r.nextInt(60); c.end = "IVR 완료"; return; }
        if (x < .172) { double s = r.nextDouble(); int k = s < .22 ? 0 : s < .5 ? 1 : 2; c.outcome = "IVR_ABANDON"; c.stage = IVR[k]; c.hangup = c.done = t + 5 + k * 14 + r.nextInt(14); c.end = "고객 종료"; return; }
        at(t + ivr, 0, calls.size() - 1);
    }
    private void enqueue(Call c, int index, int t) {
        c.enq = t; c.stage = "상담사 연결 대기"; int best = -1;
        for (int a = 0; a < n; a++) if (idle[a] && has(a, c.q) && (best < 0 || idleSince[a] < idleSince[best])) best = a;
        if (best >= 0) { assign(best, c, t); return; }
        int patience = 9 + (int) (-Math.log(1 - r.nextDouble()) * 165);
        wait.get(c.q).add(c); at(t + patience, 1, index);
    }
    private static boolean has(int a, int q) { for (int s : SKILLS[a]) if (s == q) return true; return false; }
    private void abandon(Call c, int t) {
        wait.get(c.q).remove(c); c.outcome = "QUEUE_ABANDON"; c.hangup = c.done = t; c.end = "고객 종료";
        if (t - c.enq > 25 && r.nextDouble() < .3) {
            c.cbReq = true; c.end = "콜백 요청"; int at = t + 600 + r.nextInt(2700);
            if (at < CLOSE - 300) { Call b = new Call(); b.method = "CALLBACK"; b.cust = c.cust; b.q = c.q; b.start = at; calls.add(b); at(at, 4, calls.size() - 1); }
        }
    }
    private void free(int a, int t) {
        if (!on[a] || t < busyUntil[a]) return;
        if (t >= logout[a]) { on[a] = idle[a] = false; return; }
        Aux next = plan[a].peek();
        if (next != null && next.from <= t) { plan[a].poll(); int len = next.to - next.from; int end = Math.min(t + len, logout[a]); idle[a] = false; if (end > t) { spans.add(new Aux(a, next.state, t, end)); busyUntil[a] = end; at(end, 2, a); return; } }
        Call pick = null;
        for (int q : SKILLS[a]) { Call c = wait.get(q).peek(); if (c != null && (pick == null || c.enq < pick.enq)) pick = c; }
        if (pick != null) { wait.get(pick.q).poll(); assign(a, pick, t); return; }
        if (!idle[a]) { idle[a] = true; idleSince[a] = t; }
        tryDial(a, t);
    }
    /** 여유가 있을 때만 아웃바운드를 건다 */
    private boolean tryDial(int a, int t) {
        Call c = dial.peek(); if (c == null) return false;
        int free = 0; for (int i = 0; i < n; i++) if (idle[i]) free++;
        if (free < 5) return false;
        dial.poll(); idle[a] = false; c.agent = a; c.start = t; c.assign = t; c.q = has(a, c.q) ? c.q : SKILLS[a][0];
        double x = r.nextDouble(), ok = c.method.equals("CALLBACK") ? .86 : .63; int ring = 6 + r.nextInt(16);
        if (x < ok) { c.connect = t + ring; talk(c, 105); c.outcome = "CONNECTED"; }
        else { double y = r.nextDouble(); c.outcome = y < .62 ? "NO_ANSWER" : y < .82 ? "BUSY" : y < .93 ? "REJECTED" : "INVALID"; c.hangup = t + ring + 8; c.done = c.hangup + 10 + r.nextInt(20); c.end = "연결 안 됨"; }
        busyUntil[a] = c.done; at(c.done, 2, a); return true;
    }
    private void assign(int a, Call c, int t) {
        idle[a] = false; c.agent = a; c.assign = t; c.connect = t + 1 + r.nextInt(4); talk(c, 150); c.outcome = "ANSWERED";
        c.transfer = r.nextDouble() < .045; if (c.transfer) c.end = "호전환";
        busyUntil[a] = c.done; at(c.done, 2, a);
        // 같은 날 다시 거는 고객
        double again = switch (c.q) { case 1, 3 -> .13; case 6 -> .11; default -> .07; };
        if (r.nextDouble() < again) { int t2 = c.hangup + 900 + r.nextInt(14400); if (t2 < CLOSE) arrival(c.cust, c.q, t2); }
    }
    private void talk(Call c, double median) {
        double skill = .85 + (c.agent * 37 % 30) / 100.0;                      // 상담사마다 다른 처리 속도
        int talk = (int) Math.max(18, Math.min(1500, logn(median * skill, .55)));
        c.hold = r.nextDouble() < .16 ? 15 + r.nextInt(80) : 0;
        c.hangup = c.connect + talk + c.hold; c.done = c.hangup + (int) Math.max(5, Math.min(900, logn(48 * skill, .7)));
        String[] ct = CTYPES[c.q]; c.ctype = ct[(int) (ct.length * Math.pow(r.nextDouble(), 1.5))]; c.end = r.nextDouble() < .72 ? "고객 종료" : "상담사 종료";
        boolean home = r.nextDouble() < .04; c.quality = Math.max(1, Math.min(5, Math.round((home ? 3.1 : 4.45) * 100 + r.nextGaussian() * 28) / 100.0));
        if (c.quality < 3.5) c.issue = r.nextBoolean() ? "패킷 손실" : "지연·지터";
        c.summary = r.nextDouble() < .985; c.neg = r.nextDouble() < (c.q == 1 || c.q == 6 ? .19 : .09); c.risk = c.neg && r.nextDouble() < .07;
    }

    // ── 바깥에서 쓰는 모양으로 바꾸기 ──
    LocalDateTime time(int sec) { return day.atStartOfDay().plusSeconds(sec); }
    static int sec(LocalDateTime t) { return t.toLocalTime().toSecondOfDay(); }

    Contact contact(Call c) {
        boolean talked = c.connect >= 0; int tail = c.cust * 7 % 10000;
        Queue q = c.enq >= 0 || c.agent >= 0 || c.text() ? QUEUES.get(c.q) : null;
        return new Contact(c.id, time(c.start), c.method, c.outcome, c.text() ? null : QUEUES.get(c.q).dnis(), c.method.equals("INBOUND") ? c.stage : null,
            q == null ? null : q.id(), c.agent < 0 ? null : AGENTS.get(c.agent).id(), c.ctype, "C" + c.cust, "010-****-%04d".formatted(tail),
            c.method.equals("INBOUND") ? (c.enq >= 0 ? c.enq : c.hangup) - c.start : 0,
            c.enq < 0 ? 0 : (talked ? c.connect : c.hangup) - c.enq, talked ? c.hangup - c.connect - c.hold : 0, c.hold, talked ? c.done - c.hangup : 0,
            c.transfer, c.cbReq, talked ? c.quality : null, c.issue, talked && c.summary, c.risk, c.neg, c.end, time(c.done), c.extra);
    }
    List<Span> spansUntil(int t) {
        List<Span> out = new ArrayList<>();
        for (Aux x : spans) if (x.from < t) out.add(new Span(AGENTS.get(x.agent).id(), x.state, time(x.from), time(Math.min(x.to, t))));
        return out;
    }

    Map<String, int[]> recentSl(int t, int sl) {
        Map<String, int[]> out = new HashMap<>();
        for (Call c : calls) {
            if (c.enq < 0) continue; int end = c.connect >= 0 ? c.connect : c.hangup; if (end > t || end <= t - 900) continue;
            int[] v = out.computeIfAbsent(QUEUES.get(c.q).id(), k -> new int[3]);
            if (c.connect >= 0) { v[1]++; if (end - c.enq <= sl) v[0]++; } else if (end - c.enq > sl) v[2]++;
        }
        return out;
    }
    /** 최근 30분 상담그룹별 [저품질 통화, 품질을 잰 통화] */
    Map<String, int[]> recentQuality(int t) {
        Map<String, int[]> out = new HashMap<>();
        for (Call c : calls) if (c.connect >= 0 && c.done <= t && c.done > t - 1800) { int[] v = out.computeIfAbsent(QUEUES.get(c.q).id(), k -> new int[2]); v[1]++; if (c.quality < 3.5) v[0]++; }
        return out;
    }
    /** 녹취 저장이 잠시 늦어지는 상황을 하나 넣어 단계별 상태 화면을 보여준다 */
    static Map<String, String[]> health(int t) {
        boolean late = t >= 14 * 3600 + 1140 && t < 14 * 3600 + 2700;
        return Map.of("TRUNK", new String[]{"OK", "정상"}, "IVR", new String[]{"OK", "정상"}, "AICC", new String[]{"OK", "정상"},
            "REC", late ? new String[]{"WARN", "녹취 파일 저장이 평소보다 늦습니다 (약 4분)"} : new String[]{"OK", "정상"});
    }

    Snapshot snapshot(int t) {
        AgentNow[] now = new AgentNow[n]; int[] last = new int[n], in = new int[n]; Arrays.fill(in, -1);
        for (Aux x : spans) {
            if (x.state.equals("LOGIN")) { if (x.from <= t && t < x.to) { in[x.agent] = x.from; last[x.agent] = Math.max(last[x.agent], x.from); } }
            else if (x.from <= t && t < x.to) now[x.agent] = new AgentNow(AGENTS.get(x.agent).id(), x.state, time(x.from), null, null, null);
            else if (x.to <= t) last[x.agent] = Math.max(last[x.agent], x.to);
        }
        int[] waiting = new int[QUEUES.size()], oldest = new int[QUEUES.size()]; int concurrent = 0;
        for (Call c : calls) {
            if (c.start > t) break;                              // 시작 시각 순
            if (c.text()) continue;
            if (c.waitingAt(t)) { waiting[c.q]++; oldest[c.q] = Math.max(oldest[c.q], t - c.enq); }
            if (t < c.hangup) concurrent++;
            if (c.agent < 0 || c.assign > t) continue;
            if (t < c.done) { boolean acw = t >= c.hangup; now[c.agent] = new AgentNow(AGENTS.get(c.agent).id(), acw ? "ACW" : "ON_CONTACT", time(acw ? c.hangup : c.assign), QUEUES.get(c.q).id(), c.id, c.method); }
            else last[c.agent] = Math.max(last[c.agent], c.done);
        }
        List<AgentNow> agents = new ArrayList<>();
        for (int a = 0; a < n; a++) agents.add(now[a] != null ? now[a] : new AgentNow(AGENTS.get(a).id(), in[a] >= 0 ? "AVAILABLE" : "OFFLINE", in[a] >= 0 ? time(last[a]) : null, null, null, null));
        List<QueueNow> qs = new ArrayList<>();
        for (int q = 0; q < QUEUES.size(); q++) {
            int staffed = 0, avail = 0, talk = 0, acw = 0, aux = 0;
            for (int a = 0; a < n; a++) if (has(a, q)) switch (agents.get(a).state()) {
                case "OFFLINE" -> {} case "AVAILABLE" -> { staffed++; avail++; } case "ON_CONTACT" -> { staffed++; talk++; } case "ACW" -> { staffed++; acw++; } default -> { staffed++; aux++; } }
            qs.add(new QueueNow(QUEUES.get(q).id(), waiting[q], oldest[q], staffed, avail, talk, acw, aux));
        }
        return new Snapshot(time(t), agents, qs, concurrent);
    }
}
