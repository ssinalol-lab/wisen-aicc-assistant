package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Session.Account;
import com.gsn.wisen.ipcc.Wfm.*;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** 인력 운영 화면용 API. 센터 계정은 자기 센터의 상담그룹과 상담사만 본다. */
@RestController
@RequestMapping("/api/cc/wfm")
public class WfmApi {
    private final Wfm.Source src; private final TelephonySource tel; private final Directory dir; private final Session session; private final QueryService query; private final OpsStore ops; private final CcProps props;
    public WfmApi(Wfm.Source src, TelephonySource tel, Directory dir, Session session, QueryService query, OpsStore ops, CcProps props) { this.src = src; this.tel = tel; this.dir = dir; this.session = session; this.query = query; this.ops = ops; this.props = props; }

    private Account me(HttpServletRequest q) { return session.me(q, "wfm"); }
    private boolean queue(Account a, String id) { var x = dir.queues().get(id); return a.centerId() == null || x != null && a.centerId().equals(x.centerId()); }
    private boolean agent(Account a, String id) { var x = dir.agents().get(id); return x != null && (a.centerId() == null || a.centerId().equals(x.centerId())); }
    private String mine(Account a, String id) { if (!agent(a, id)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "조회 범위 밖의 상담사입니다."); return dir.agents().get(id).name(); }
    private Set<String> groups(Account a) { return src.setup().demandGroups().stream().filter(g -> a.centerId() == null || g.queueIds().stream().anyMatch(x -> queue(a, x))).map(DemandGroup::id).collect(Collectors.toSet()); }
    private static void span(LocalDate from, LocalDate to) { if (to.isBefore(from) || to.isAfter(from.plusDays(45))) throw new IllegalArgumentException("한 번에 45일까지 볼 수 있습니다."); }

    @GetMapping("/setup") public Object setup(HttpServletRequest q) {
        Account a = me(q); Setup s = src.setup(); if (a.centerId() == null) return s; Set<String> g = groups(a); List<Staff> st = s.staff().stream().filter(x -> agent(a, x.agentId())).toList(); Set<String> sg = st.stream().map(Staff::staffingGroupId).collect(Collectors.toSet());
        return new Setup(s.from(), s.to(), s.forecastGroups(), s.demandGroups().stream().filter(x -> g.contains(x.id())).toList(), s.staffingGroups().stream().filter(x -> sg.contains(x.id())).toList(), s.shiftProfiles(), s.rotations(), s.activities(), st);
    }
    @GetMapping("/forecast") public Object forecast(@RequestParam LocalDate from, @RequestParam LocalDate to, HttpServletRequest q) { Account a = me(q); span(from, to); return src.forecast(from, to).stream().filter(x -> queue(a, x.queueId())).toList(); }
    @GetMapping("/longterm") public Object longTerm(HttpServletRequest q) { Account a = me(q); return src.longTerm().stream().filter(x -> queue(a, x.queueId())).toList(); }
    @GetMapping("/intraday") public Object intraday(HttpServletRequest q) { Account a = me(q); return src.intraday().stream().filter(x -> queue(a, x.queueId())).toList(); }
    @GetMapping("/metrics") public Object metrics(@RequestParam LocalDate from, @RequestParam LocalDate to, HttpServletRequest q) { Account a = me(q); span(from, to); Set<String> g = groups(a); return src.metrics(from, to).stream().filter(x -> g.contains(x.demandGroupId())).toList(); }
    @GetMapping("/shifts") public Object shifts(@RequestParam LocalDate from, @RequestParam LocalDate to, HttpServletRequest q) { Account a = me(q); span(from, to); return src.shifts(from, to).stream().filter(x -> agent(a, x.agentId())).toList(); }
    @GetMapping("/timeoffs") public Object timeOffs(@RequestParam LocalDate from, @RequestParam LocalDate to, HttpServletRequest q) { Account a = me(q); span(from, to); return Map.of("rows", src.timeOffs(from, to).stream().filter(x -> agent(a, x.agentId())).toList(), "balances", src.balances().stream().filter(x -> agent(a, x.agentId())).toList()); }
    @GetMapping("/adherence") public Object adherence(HttpServletRequest q) { Account a = me(q); return src.adherence().stream().filter(x -> agent(a, x.agentId())).toList(); }
    @GetMapping("/feeds") public Object feeds(HttpServletRequest q) { me(q); return Map.of("simulated", src.simulated(), "lake", !props.wfm().database().isBlank(), "accessUrl", props.connect().accessUrl(), "cacheSec", props.wfm().cacheSec(), "rows", src.feeds()); }
    @PostMapping("/refresh") public Object refresh(HttpServletRequest q) { me(q); src.refresh(); return Map.of("ok", true); }

    // ── 휴가 ──
    public record NewTimeOff(String agentId, String activityId, LocalDateTime start, LocalDateTime end, String description, Boolean approve, Boolean override) {}
    @PostMapping("/timeoffs") public Object create(@RequestBody NewTimeOff b, HttpServletRequest q) {
        Account a = me(q); String who = mine(a, b.agentId()), d = text(b.description()); if (b.start() == null || b.end() == null || !b.start().isBefore(b.end())) throw new IllegalArgumentException("휴가 시작과 끝을 확인해 주세요."); if (!b.start().isAfter(tel.now())) throw new IllegalArgumentException("지난 시각에는 휴가를 넣을 수 없습니다."); if (b.end().isAfter(b.start().plusDays(60))) throw new IllegalArgumentException("한 번에 60일까지 넣을 수 있습니다.");
        TimeOff t = src.create(b.agentId(), b.activityId(), b.start(), b.end(), d, yes(b.approve()), yes(b.override()), a.name()); session.audit(a, "휴가 신청", who + " · " + when(t) + (yes(b.override()) ? " · 규칙 무시" : "")); return t;
    }
    public record Act(String description, Boolean override) {}
    @PostMapping("/timeoffs/{agentId}/{id}/{act}") public Object act(@PathVariable String agentId, @PathVariable String id, @PathVariable String act, @RequestBody Act b, HttpServletRequest q) {
        Account a = me(q); String who = mine(a, agentId), name = Wfm.ACT.get(act); if (name == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND); TimeOff t = src.act(agentId, id, act, text(b.description()), yes(b.override()), a.name()); session.audit(a, "휴가 " + name, who + " · " + when(t) + (yes(b.override()) ? " · 규칙 무시" : "")); return t;
    }
    public record NewBalance(double hours) {}
    @PutMapping("/balances/{agentId}/{activityId}") public Object balance(@PathVariable String agentId, @PathVariable String activityId, @RequestBody NewBalance b, HttpServletRequest q) {
        Account a = me(q); String who = mine(a, agentId); if (!(b.hours() >= 0 && b.hours() <= 1000)) throw new IllegalArgumentException("남은 휴가는 0~1000시간으로 넣어 주세요."); src.balance(agentId, activityId, b.hours(), a.name()); session.audit(a, "남은 휴가 변경", who + " · " + b.hours() + "시간"); return Map.of("ok", true);
    }
    private static boolean yes(Boolean b) { return Boolean.TRUE.equals(b); }
    private static String text(String s) { String t = Objects.toString(s, "").trim(); if (t.length() > 200) throw new IllegalArgumentException("사유는 200자까지 넣을 수 있습니다."); return t; }
    private static String when(TimeOff t) { DateTimeFormatter f = DateTimeFormatter.ofPattern("MM-dd HH:mm"); return t.start().format(f) + "~" + t.end().format(f); }

    // ── 과거 콜량 파일 ──
    static final String HEAD = "QueueName,QueueId,ChannelType,TimeStamp,IntervalDuration,IncomingContactVolume,AverageHandleTime,ContactsHandled";
    public record History(LocalDate from, LocalDate to, String interval, Map<String, String> map) {}
    /** Amazon Connect 예측의 과거 데이터 가져오기 양식. interval: 15mins 30mins daily, legacy 는 예전 CTI 의 하루 단위 통계 */
    @PostMapping("/history") public ResponseEntity<byte[]> history(@RequestBody History b, HttpServletRequest q) {
        Account a = session.me(q, "export"); me(q); if (b.from() == null || b.to() == null || b.to().isBefore(b.from())) throw new IllegalArgumentException("기간을 확인해 주세요."); StringBuilder s = new StringBuilder(HEAD).append("\r\n"); int n = 0;
        if ("legacy".equals(b.interval())) {
            if (a.centerId() != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "기존 통계는 센터 구분이 없어 본사 계정만 볼 수 있습니다."); if (b.map() == null || b.map().isEmpty()) throw new IllegalArgumentException("예전 상담그룹을 새 상담그룹에 하나 이상 이어 주세요."); Map<List<String>, long[]> m = new TreeMap<>(Comparator.comparing((List<String> k) -> k.get(0)).thenComparing(k -> k.get(1)));
            for (var e : b.map().entrySet()) { if (e.getValue() == null || e.getValue().isBlank()) continue; if (!dir.queues().containsKey(e.getValue())) throw new IllegalArgumentException("없는 상담그룹입니다."); for (var r : ops.legacy(b.from(), b.to(), "day", List.of(e.getKey())).rows()) { long[] v = m.computeIfAbsent(List.of((String) r.get(0), e.getValue()), k -> new long[3]); v[0] += (Long) r.get(1); v[1] += (Long) r.get(2); v[2] += (Long) r.get(6); } }
            for (var e : m.entrySet()) { long[] v = e.getValue(); line(s, e.getKey().get(1), LocalDate.parse(e.getKey().get(0)).atStartOfDay(), "daily", v[0], v[1] == 0 ? 0 : Math.round((double) v[2] / v[1]), v[1]); n++; }
        } else {
            if (!Set.of("15mins", "30mins", "daily").contains(Objects.toString(b.interval(), ""))) throw new IllegalArgumentException("간격을 골라 주세요."); String min = b.interval().equals("daily") ? null : b.interval().equals("15mins") ? "min15" : "min30"; Map<String, List<String>> f = new HashMap<>(Map.of("method", List.of("INBOUND"))); if (a.centerId() != null) f.put("center", List.of(a.centerId()));
            for (LocalDate d = b.from(); !d.isAfter(b.to()); d = d.plusDays(28)) { LocalDate e = d.plusDays(27).isBefore(b.to()) ? d.plusDays(27) : b.to(); var r = query.run(new QueryService.Query(d, e, min == null ? List.of("day", "queue") : List.of("day", min, "queue"), List.of("offered", "aht", "answered"), f, null, null, null, null, null)); if (r.truncated()) throw new IllegalArgumentException("상담그룹이 너무 많습니다. 간격을 넓혀 주세요.");
                for (var x : r.rows()) { String id = x.keys().getLast(); if (id == null || x.values()[0] == null || x.values()[0] == 0) continue; line(s, id, LocalDate.parse(x.keys().get(0)).atStartOfDay().plusMinutes(min == null ? 0 : Integer.parseInt(x.keys().get(1))), b.interval(), Math.round(x.values()[0]), x.values()[1] == null ? 0 : Math.round(x.values()[1]), Math.round(x.values()[2] == null ? 0 : x.values()[2])); n++; } }
        }
        session.audit(a, "과거 콜량 내려받기", b.from() + "~" + b.to() + " · " + b.interval() + " · " + n + "행");
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename("connect-history-" + b.interval() + ".csv").build().toString()).contentType(MediaType.parseMediaType("text/csv;charset=UTF-8")).body(s.toString().getBytes(StandardCharsets.UTF_8));
    }
    private void line(StringBuilder s, String queue, LocalDateTime at, String interval, long in, long aht, long done) {
        String name = dir.queues().get(queue).name(); if (name.matches("(?s).*[\",\n].*")) name = '"' + name.replace("\"", "\"\"") + '"';
        s.append(name).append(',').append(queue).append(",VOICE,").append(DateTimeFormatter.ISO_INSTANT.format(at.atZone(SimSource.KST).toInstant())).append(',').append(interval).append(',').append(in).append(',').append(aht).append(',').append(done).append("\r\n");
    }
    @ExceptionHandler(Lake.Unavailable.class) ResponseEntity<?> off(Lake.Unavailable e) { return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of("message", e.getMessage())); }
    @ExceptionHandler(IllegalArgumentException.class) ResponseEntity<?> bad(IllegalArgumentException e) { return ResponseEntity.badRequest().body(Map.of("message", Objects.toString(e.getMessage(), "잘못된 요청입니다."))); }
    @ExceptionHandler(ResponseStatusException.class) ResponseEntity<?> status(ResponseStatusException e) { return ResponseEntity.status(e.getStatusCode()).body(Map.of("message", Objects.toString(e.getReason(), "요청을 처리하지 못했습니다."))); }
}
