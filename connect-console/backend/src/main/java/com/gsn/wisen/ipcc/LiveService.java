package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.*;
import com.gsn.wisen.ipcc.Model.Queue;
import com.gsn.wisen.ipcc.QueryService.*;
import jakarta.annotation.PostConstruct;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.ObjectMapper;

/**
 * 수집기. 서버에서 하나만 돌며 콜 인프라를 부르고, 결과를 접속한 모든 화면에 밀어 준다.
 * 화면이 늘어도 Amazon Connect 호출 수는 그대로다.
 */
@Service
public class LiveService {
    private static final Logger log = LoggerFactory.getLogger(LiveService.class);
    static final List<String> TOTAL = List.of("ivrIn", "offered", "answered", "abandoned", "ansRate", "abdRate", "sl", "asa", "waitMax", "aht", "acwAvg", "transferred", "obTry", "obConn", "cbReq", "cbDone", "aiSum", "aiSumRate", "aiRisk", "aiNegRate", "fcr", "quality", "handled", "selfDone", "ivrAbd", "allIn", "allDone", "txtIn", "txtDone", "csat", "csatCnt", "latency", "jitter", "loss", "qualLow", "obRate", "cbRate");
    static final List<String> QUEUE = List.of("offered", "answered", "abandoned", "ansRate", "abdRate", "sl", "asa"), AGENT = List.of("handled", "att", "acwAvg", "talk"), HOUR = List.of("offered", "answered", "abandoned", "sl");
    private static final Map<String, String> STATE = Map.of("AVAILABLE", "대기", "ON_CONTACT", "통화 시작", "ACW", "후처리", "BREAK", "휴식", "MEAL", "식사", "TRAINING", "교육", "AWAY", "이석", "WORK", "업무", "MISSED", "미응답", "OFFLINE", "로그아웃");

    public record Client(SseEmitter out, String center) {}
    private final TelephonySource src; private final Directory dir; private final QueryService query; private final JdbcTemplate db; private final CcProps props; private final ObjectMapper om; private final ResourceSource res;
    private final List<Client> clients = new CopyOnWriteArrayList<>();
    private final Map<String, Object> payload = new ConcurrentHashMap<>();   // 조회 범위(센터) → 마지막 화면 값
    private final Map<String, AgentNow> prev = new HashMap<>();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private AlarmEngine alarms = new AlarmEngine(); private LocalDateTime last; private volatile String error; private volatile boolean ready;

    public LiveService(TelephonySource src, Directory dir, QueryService query, JdbcTemplate db, CcProps props, ObjectMapper om, ResourceSource res) { this.res = res; this.src = src; this.dir = dir; this.query = query; this.db = db; this.props = props; this.om = om; }

    @PostConstruct void start() {
        try { src.syncDirectory(); } catch (RuntimeException e) { error = "목록 동기화 실패: " + e.getMessage(); log.error(error, e); }
        dir.reload();
    }
    @Scheduled(fixedDelay = 3_600_000, initialDelay = 3_600_000) void resync() { try { src.syncDirectory(); } catch (RuntimeException e) { log.warn("목록 동기화 실패", e); } }
    @Scheduled(cron = "0 30 3 * * *") void purge() { db.update("delete from cc_event where at<?", Timestamp.valueOf(LocalDateTime.now().minusDays(90))); }

    @Scheduled(fixedDelayString = "${cc.tick-ms:5000}")
    synchronized void tick() {
        try {
            src.ingest(); LocalDateTime now = src.now();
            if (last == null || now.isBefore(last) || !now.toLocalDate().equals(last.toLocalDate())) replay(now);
            Snapshot s = src.snapshot(); step(s, true); error = null; publish(s); ready = true;
        } catch (RuntimeException e) { error = e.getClass().getSimpleName() + ": " + e.getMessage(); log.warn("수집 실패, 다음 주기에 다시 시도: {}", error, e); }
    }
    /** 서버를 켜기 전 오늘 있었던 이벤트·알림을 다시 계산한다 (모의 데이터만) */
    private void replay(LocalDateTime now) {
        alarms = new AlarmEngine(); prev.clear(); last = null; LocalDateTime open = now.toLocalDate().atTime(8, 45);
        if (now.isBefore(open) || src.snapshotAt(open) == null) return;
        Timestamp from = Timestamp.valueOf(now.toLocalDate().atStartOfDay());
        db.update("delete from cc_event where at>=?", from); db.update("delete from cc_alarm where raised_at>=?", from);
        for (LocalDateTime t = open; t.isBefore(now); t = t.plusSeconds(10)) step(src.snapshotAt(t), false);
    }

    private void step(Snapshot s, boolean live) {
        List<Object[]> ev = new ArrayList<>();
        for (AgentNow a : s.agents()) {
            AgentNow p = prev.put(a.id(), a); if (p == null && !a.state().equals("AVAILABLE") || p != null && p.state().equals(a.state()) && Objects.equals(p.contactId(), a.contactId())) continue;
            if (p == null && last == null) continue;
            Agent d = dir.agents().get(a.id()); if (d == null) continue;
            boolean login = p != null && p.state().equals("OFFLINE"); Queue q = a.queueId() == null ? null : dir.queues().get(a.queueId());
            String text = (login ? "로그인" : STATE.getOrDefault(a.state(), a.state())) + (a.state().equals("ON_CONTACT") && q != null ? " · " + q.name() + ("OUTBOUND".equals(a.method()) ? " 아웃바운드" : "CALLBACK".equals(a.method()) ? " 콜백" : "") : "");
            ev.add(event(a.since() != null && !login ? a.since() : s.at(), "AGENT", a.state().equals("MISSED") ? "WARN" : "INFO", d.centerId(), d.name(), text));
        }
        if (last != null) db.query("select contact_id,queue_id,center_id,outcome,transferred,cb_request,ai_risk,queue_sec,updated_at from cc_contact where ymd=? and updated_at>? and updated_at<=? and (outcome='QUEUE_ABANDON' or transferred or ai_risk)", r -> {
            Queue q = dir.queues().get(r.getString(2)); String name = q == null ? "상담그룹" : q.name();
            String text = r.getBoolean(7) ? "위험 상담 감지" : r.getBoolean(5) ? "호전환" : r.getBoolean(6) ? r.getInt(8) + "초 기다린 뒤 콜백 요청" : r.getInt(8) + "초 기다린 뒤 포기";
            ev.add(event(r.getTimestamp(9).toLocalDateTime(), "CALL", r.getBoolean(7) ? "WARN" : "INFO", r.getString(3), name, text + " · " + r.getString(1)));
        }, java.sql.Date.valueOf(s.at().toLocalDate()), Timestamp.valueOf(last), Timestamp.valueOf(s.at()));
        src.health(s.at()).forEach((c, v) -> health(c, v[0], v[1], s.at(), ev));
        for (var c : alarms.evaluate(rules(), s, src.recentSl(s.at(), 30), src.recentQuality(s.at()), props.trunkLines(), dir.queues(), dir.agents())) { save(c, live); if (!c.type().equals("CLEAR") || c.alarm().level.equals("CRIT"))
            ev.add(event(s.at(), "ALARM", c.type().equals("CLEAR") ? "INFO" : c.alarm().level, c.alarm().centerId, c.alarm().target, c.alarm().rule.name() + (c.type().equals("CLEAR") ? " 해제" : " · " + c.alarm().text))); }
        if (!ev.isEmpty()) db.batchUpdate("insert into cc_event(at,kind,level,center_id,target,text) values(?,?,?,?,?,?)", ev);
        last = s.at();
    }
    private static Object[] event(LocalDateTime at, String kind, String level, String center, String target, String text) { return new Object[]{Timestamp.valueOf(at), kind, level, center, target, text}; }

    /** 구성요소 상태를 바꾼다. 바뀔 때만 이벤트를 남긴다. CloudWatch·와탭 경보도 이 길로 들어온다 */
    synchronized void health(String component, String status, String note, LocalDateTime at, List<Object[]> ev) {
        var old = Rows.list(db, "select name,status,note from cc_health where component=?", component); if (old.isEmpty()) throw new IllegalArgumentException("모르는 구성요소: " + component);
        if (status.equals(old.getFirst().get("status")) && Objects.equals(note, old.getFirst().get("note"))) return;
        db.update("update cc_health set status=?, note=?, updated_at=? where component=?", status, note, Timestamp.valueOf(at), component);
        if ("UNKNOWN".equals(old.getFirst().get("status")) && status.equals("OK")) return;
        Object[] e = event(at, "SYSTEM", status.equals("OK") ? "INFO" : status.equals("WARN") ? "WARN" : "CRIT", null, (String) old.getFirst().get("name"), status.equals("OK") ? "정상으로 돌아옴" : note);
        if (ev != null) ev.add(e); else db.update("insert into cc_event(at,kind,level,center_id,target,text) values(?,?,?,?,?,?)", e);
    }

    List<AlarmEngine.Rule> rules() {
        return db.query("select id,kind,name,warn,crit,hold_sec,channels,receivers,enabled from cc_alarm_rule order by id", (r, i) -> new AlarmEngine.Rule(r.getLong(1), r.getString(2), r.getString(3),
            r.getObject(4) == null ? null : r.getDouble(4), r.getObject(5) == null ? null : r.getDouble(5), r.getInt(6), r.getString(7), r.getString(8), r.getBoolean(9)));
    }
    private void save(AlarmEngine.Change c, boolean live) {
        var a = c.alarm();
        switch (c.type()) {
            case "RAISE" -> { String sent = live ? send(a) : "지난 알림";
                db.update("insert into cc_alarm(rule_id,kind,level,center_id,target_id,target,text,raised_at,channels,sent) values(?,?,?,?,?,?,?,?,?,?)", a.rule.id(), a.rule.kind(), a.level, a.centerId, a.targetId, a.target, a.text, Timestamp.valueOf(a.raisedAt), a.rule.channels(), sent);
                a.dbId = db.queryForObject("select max(id) from cc_alarm where rule_id=? and target_id=?", Long.class, a.rule.id(), a.targetId); }
            case "UPGRADE" -> db.update("update cc_alarm set level='CRIT', text=?, sent=? where id=?", a.text, live ? send(a) : "지난 알림", a.dbId);
            default -> db.update("update cc_alarm set cleared_at=? where id=?", Timestamp.valueOf(a.clearedAt), a.dbId);
        }
    }
    /** Teams 로 보낸다. 주소가 없으면 보내지 않고 그대로 기록한다 */
    private String send(AlarmEngine.Alarm a) {
        // 문자·메일은 고객사 발송 서버 규격을 받은 뒤 이 자리에서 보낸다. 지금은 모의 데이터에서 보낸 것으로만 적는다
        String to = "대시보드" + java.util.stream.Stream.of("문자", "메일").filter(a.rule.channels()::contains).map(x -> ", " + x + (src.status().simulated() ? "(모의)" : "(발송 서버 미설정)")).collect(java.util.stream.Collectors.joining());
        if (!a.rule.channels().contains("Teams")) return to;
        if (props.alert().teamsWebhook().isBlank()) return to + ", Teams(주소 미설정)";
        String body = om.writeValueAsString(Map.of("text", "[%s] %s · %s: %s".formatted(a.level.equals("CRIT") ? "경고" : "주의", a.target, a.rule.name(), a.text)));
        http.sendAsync(HttpRequest.newBuilder(URI.create(props.alert().teamsWebhook())).timeout(Duration.ofSeconds(10)).header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.discarding())
            .whenComplete((r, e) -> { if (e != null || r.statusCode() >= 300) { log.warn("Teams 발송 실패: {}", e != null ? e.toString() : r.statusCode()); db.update("update cc_alarm set sent=? where id=?", to + ", Teams 발송 실패", a.dbId); } });
        return to + ", Teams";
    }

    // ── 화면으로 보내기 ──
    private void publish(Snapshot s) {
        payload.put("", build(s, null)); for (String c : dir.centers().keySet()) payload.put(c, build(s, c));
        for (Client c : clients) push(c);
    }
    private void push(Client c) { Object p = payload.get(c.center() == null ? "" : c.center()); if (p != null) try { c.out().send(SseEmitter.event().name("live").data(p)); } catch (IOException | IllegalStateException e) { clients.remove(c); } }
    public SseEmitter subscribe(String center) {
        SseEmitter out = new SseEmitter(0L); Client c = new Client(out, center); out.onCompletion(() -> clients.remove(c)); out.onTimeout(() -> clients.remove(c)); out.onError(e -> clients.remove(c)); clients.add(c); push(c); return out;
    }
    public Object latest(String center) { return payload.get(center == null ? "" : center); }
    int lines() { return props.trunkLines(); }
    public boolean ready() { return ready; }
    public String error() { return error; }
    public int clients() { return clients.size(); }

    private Map<String, Object> build(Snapshot s, String center) {
        LocalDate d = s.at().toLocalDate(); Map<String, List<String>> f = center == null ? Map.of() : Map.of("center", List.of(center));
        Map<String, Object> o = new LinkedHashMap<>(); o.put("at", s.at()); o.put("clock", src.status());
        o.put("total", query.run(new Query(d, d, List.of(), TOTAL, f, null, null, null, null, null)).totals()); o.put("totalKeys", TOTAL);
        Map<String, Double[]> qv = byKey(d, "queue", QUEUE, f), av = byKey(d, "agent", AGENT, f), hv = byKey(d, "hour", HOUR, f);
        List<Object> qs = new ArrayList<>(); Set<String> shown = new HashSet<>();
        for (QueueNow q : s.queues()) { Queue m = dir.queues().get(q.id()); if (m == null || center != null && !center.equals(m.centerId())) continue; shown.add(q.id());
            qs.add(Map.of("id", q.id(), "now", q, "today", qv.getOrDefault(q.id(), new Double[QUEUE.size()]))); }
        List<Object> as = new ArrayList<>(); int concurrent = 0;
        for (AgentNow a : s.agents()) { Agent m = dir.agents().get(a.id()); if (m == null || center != null && !center.equals(m.centerId())) continue; if (a.state().equals("ON_CONTACT")) concurrent++;
            as.add(Map.of("id", a.id(), "now", a, "today", av.getOrDefault(a.id(), new Double[AGENT.size()]))); }
        o.put("queues", qs); o.put("queueKeys", QUEUE); o.put("agents", as); o.put("agentKeys", AGENT); o.put("hours", hv); o.put("hourKeys", HOUR); o.put("concurrent", center == null ? s.concurrent() : concurrent);
        String scope = center == null ? "" : " and (center_id is null or center_id=?)"; Object[] arg = center == null ? new Object[0] : new Object[]{center};
        o.put("alarms", Rows.list(db, "select * from cc_alarm where cleared_at is null" + scope + " order by case when level='CRIT' then 0 else 1 end, raised_at desc fetch first 60 rows only", arg));
        o.put("events", Rows.list(db, "select * from cc_event where 1=1" + scope + " order by at desc, id desc fetch first 40 rows only", arg));
        o.put("health", Rows.list(db, "select * from cc_health order by sort_no"));
        o.put("servers", res.servers(s.at(), s.concurrent())); o.put("serversFrom", res.mode());   // 서버 자원은 센터와 상관없이 같은 값
        return o;
    }
    private Map<String, Double[]> byKey(LocalDate d, String dim, List<String> m, Map<String, List<String>> f) {
        Map<String, Double[]> o = new LinkedHashMap<>(); for (Row r : query.run(new Query(d, d, List.of(dim), m, f, null, null, null, null, null)).rows()) if (r.keys().getFirst() != null) o.put(r.keys().getFirst(), r.values()); return o;
    }
}
