package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.QueryService.*;
import com.gsn.wisen.ipcc.Session.Account;
import jakarta.servlet.http.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.xssf.streaming.SXSSFWorkbook;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 화면용 API. 조회 범위는 화면 값이 아니라 로그인 계정으로 서버가 정한다. */
@RestController
@RequestMapping("/api/cc")
public class Api {
    private final JdbcTemplate db; private final Directory dir; private final QueryService query; private final LiveService live; private final TelephonySource src; private final Catalog cat; private final CcProps props; private final ObjectMapper om; private final Session session; private final OpsStore ops; private final JsonNode talks;
    public Api(JdbcTemplate db, Directory dir, QueryService query, LiveService live, TelephonySource src, Catalog cat, CcProps props, ObjectMapper om, Session session, OpsStore ops) throws IOException { this.session = session; this.ops = ops; try (var in = new org.springframework.core.io.ClassPathResource("talks.json").getInputStream()) { talks = om.readTree(in); } this.db = db; this.dir = dir; this.query = query; this.live = live; this.src = src; this.cat = cat; this.props = props; this.om = om; }

    // ── 로그인 ──
    private Account me(HttpServletRequest q, String perm) { return session.me(q, perm); }
    @PostMapping("/login") public Object login(@RequestBody Map<String, String> b, HttpServletRequest q) {
        if (!props.demoLogin()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "SSO 로 로그인해 주세요.");
        Account a = session.accounts().stream().filter(x -> x.id().equals(b.get("id"))).findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "없는 계정입니다."));
        session.set(q, a); return a;
    }
    /** TV 전광판: 연결 키로 조회만 되는 화면을 연다 */
    @PostMapping("/tv") public Object tv(@RequestBody Map<String, String> b, HttpServletRequest q) { Account a = session.byKey(b.get("key")); if (a == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "연결 키가 맞지 않거나 꺼져 있습니다."); session.set(q, a); return a; }
    @GetMapping("/boot") public Object boot(HttpServletRequest q) {
        Account a = me(q, null); Map<String, Object> o = new LinkedHashMap<>(); String c = a.centerId();
        o.put("me", a); o.put("accounts", props.demoLogin() && !a.can("tv") ? session.accounts() : List.of(a)); o.put("catalog", cat.json); o.put("status", src.status()); o.put("today", src.now().toLocalDate()); o.put("ready", live.ready());
        o.put("centers", dir.centers().values().stream().filter(x -> c == null || x.id().equals(c)).toList()); o.put("queues", dir.queues().values().stream().filter(x -> c == null || c.equals(x.centerId())).toList()); o.put("agents", dir.agents().values().stream().filter(x -> c == null || c.equals(x.centerId())).toList());
        o.put("dataFrom", db.queryForObject("select min(ymd) from cc_contact", LocalDate.class)); o.put("assistUrl", props.assist().url()); o.put("ops", ops.schema()); o.put("trunkLines", props.trunkLines()); return o;
    }

    // ── 실시간 ──
    @GetMapping("/live") public Object live(HttpServletRequest q) { Object p = live.latest(me(q, "live").centerId()); return p == null ? Map.of("ready", false) : p; }
    @GetMapping(value = "/live/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE) public SseEmitter stream(HttpServletRequest q) { return live.subscribe(me(q, "live").centerId()); }
    @PostMapping("/monitor") public Object monitor(@RequestBody Map<String, String> b, HttpServletRequest q) {
        Account a = me(q, "monitor"); String agent = b.get("agentId"), cap = "BARGE".equals(b.get("capability")) ? "BARGE" : "SILENT_MONITOR"; var d = mine(a, agent);
        audit(a, cap.equals("BARGE") ? "통화 개입" : "통화 감청", d.name() + " · " + b.get("contactId")); return src.monitor(b.get("contactId"), a.connectUserId(), cap);
    }

    /** 상담 글 보기. 모의 데이터는 정해 둔 대화를 보여 준다. 실제 연결은 Contact Lens 실시간 분석을 붙인 뒤 이 자리에서 돌려준다 */
    @GetMapping("/talk/{contactId}") public Object talk(@PathVariable String contactId, @RequestParam(defaultValue = "") String queue, @RequestParam(required = false) String agent, HttpServletRequest q) {
        Account a = me(q, agent == null ? "contact" : "monitor"); if (agent != null) mine(a, agent); else if (a.centerId() != null && db.queryForObject("select count(*) from cc_contact where contact_id=? and center_id=?", Integer.class, contactId, a.centerId()) == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "통화를 찾을 수 없습니다.");
        if (!src.status().simulated()) return Map.of("lines", List.of(), "note", "Contact Lens 실시간 분석을 연결하면 상담 내용이 글로 보입니다."); return Map.of("lines", talks.has(queue) ? talks.get(queue) : talks.get("Q01"), "note", "");
    }
    /** 상담사 화면에 관리자 메시지를 띄운다. 받는 화면(Agent Assist)과 합친 뒤 실제로 전달된다 */
    @PostMapping("/coach") public Object coach(@RequestBody Map<String, String> b, HttpServletRequest q) {
        Account a = me(q, "monitor"); var d = mine(a, b.get("agentId")); String t = Objects.toString(b.get("text"), "").trim(); if (t.isEmpty() || t.length() > 200) throw new IllegalArgumentException("메시지를 1~200자로 넣어 주세요.");
        audit(a, "코칭 메시지", d.name() + " · " + t); return Map.of("ok", true, "message", src.status().simulated() ? "코칭 메시지를 남겼습니다. 시연 모드라 상담사 화면에는 뜨지 않습니다." : "코칭 메시지를 기록했습니다. 상담사 화면 전달은 Agent Assist와 합친 뒤 됩니다.");
    }
    private Model.Agent mine(Account a, String agent) { var d = dir.agents().get(agent); if (d == null || a.centerId() != null && !a.centerId().equals(d.centerId())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "조회 범위 밖의 상담사입니다."); return d; }
    /** 외부 시스템용 전광판 값. X-Wall-Key 헤더로 부른다 */
    @GetMapping("/wall-api/metrics") public Object wallApi(@RequestHeader(value = "X-Wall-Key", defaultValue = "") String key) {
        Account a = session.byKey(key); if (a == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "연결 키가 맞지 않거나 꺼져 있습니다."); JsonNode p = om.valueToTree(live.latest(a.centerId())); if (p.isNull()) return Map.of("ready", false);
        Map<String, Object> o = new LinkedHashMap<>(), t = new LinkedHashMap<>(); for (int i = 0; i < p.get("totalKeys").size(); i++) t.put(p.at("/totalKeys/" + i).asString(), p.at("/total/" + i)); Map<String, Integer> st = new TreeMap<>(); p.get("agents").forEach(x -> st.merge(x.at("/now/state").asString(), 1, Integer::sum));
        List<Object> qs = new ArrayList<>(); for (JsonNode x : p.get("queues")) { Map<String, Object> m = new LinkedHashMap<>(); m.put("id", x.get("id")); m.put("name", dir.queues().get(x.get("id").asString()).name()); x.get("now").properties().forEach(e -> m.put(e.getKey(), e.getValue())); for (int i = 0; i < p.get("queueKeys").size(); i++) m.put(p.at("/queueKeys/" + i).asString(), x.at("/today/" + i)); qs.add(m); }
        o.put("at", p.get("at")); o.put("concurrent", p.get("concurrent")); o.put("trunkLines", props.trunkLines()); o.put("total", t); o.put("agentStates", st); o.put("queues", qs); return o;
    }

    // ── 운영 설정·배치·문자·전광판 ──
    @GetMapping("/ops/{kind}") public Object opsList(@PathVariable String kind, HttpServletRequest q) { Account a = me(q, ops.readPerm(kind)); return ops.list(kind, a); }
    @PostMapping("/ops/{kind}") public Object opsSave(@PathVariable String kind, @RequestBody JsonNode b, HttpServletRequest q) { return ops.save(kind, b, me(q, null)); }
    @DeleteMapping("/ops/{kind}/{id}") public Object opsDelete(@PathVariable String kind, @PathVariable String id, HttpServletRequest q) { ops.delete(kind, id, me(q, null)); return Map.of("ok", true); }
    @PostMapping("/ops/{kind}/{id}/{act}") public Object opsAction(@PathVariable String kind, @PathVariable String id, @PathVariable String act, HttpServletRequest q) { return ops.action(kind, id, act, me(q, null)); }

    // ── 기존 CTI 통계 ──
    @GetMapping("/legacy") public Object legacy(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam String by, @RequestParam(required = false) List<String> queues, HttpServletRequest q) { all(me(q, "stats")); return ops.legacy(from, to, by, queues); }
    @PostMapping("/legacy/export") public ResponseEntity<byte[]> legacyExport(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam String by, @RequestParam(required = false) List<String> queues, @RequestParam String format, HttpServletRequest q) throws IOException {
        Account a = me(q, "export"); all(a); var rows = ops.legacy(from, to, by, queues).rows(); audit(a, "기존 통계 내려받기", from + "~" + to + " · " + rows.size() + "행");
        return file("기존 CTI 통계 " + from + "~" + to, "csv".equals(format), List.of("기존 CTI 통계", from + " ~ " + to, src.status().simulated() ? "모의 데이터" : ""), List.of("구분", "인입호", "응답호", "포기호", "기준시간 안 응답", "총 대기(초)", "총 통화(초)"), rows, 1, null);
    }
    /** 이관 통계에는 센터 구분이 없어 본사 계정만 본다 */
    private static void all(Account a) { if (a.centerId() != null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "기존 통계는 센터 구분이 없어 본사 계정만 볼 수 있습니다."); }

    // ── 통계 ──
    private Query scoped(Account a, Query q) {
        Map<String, List<String>> f = new LinkedHashMap<>(); if (q.filters() != null) f.putAll(q.filters()); if (a.centerId() != null) f.put("center", List.of(a.centerId()));
        return new Query(q.from(), q.to(), q.dims(), q.metrics(), f, q.minuteFrom(), q.minuteTo(), q.slSec(), q.reHours(), q.compare());
    }
    @PostMapping("/query") public Result query(@RequestBody Query q, HttpServletRequest r) { return query.run(scoped(me(r, "stats"), q)); }
    /** 필터 선택 목록. 새 상담유형·IVR 단계도 데이터에 있으면 바로 나온다 */
    @GetMapping("/values/{dim}") public Object values(@PathVariable String dim, HttpServletRequest r) {
        Account a = me(r, "stats"); String col = Map.of("team", "team", "ctype", "ctype", "ivrStage", "ivr_stage", "dnis", "dnis").get(dim); if (col == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return a.centerId() == null ? db.queryForList("select distinct " + col + " from cc_contact where " + col + " is not null order by 1", String.class) : db.queryForList("select distinct " + col + " from cc_contact where " + col + " is not null and center_id=? order by 1", String.class, a.centerId());
    }
    /** 화면에 보이는 표를 그대로 파일로 만든다. 엑셀 DRM 은 고객사 API 규격을 받은 뒤 이 자리에서 적용한다 */
    @PostMapping("/export") public ResponseEntity<byte[]> export(@RequestBody Query q, @RequestParam String title, @RequestParam String format, @RequestParam(required = false) String sort, @RequestParam(defaultValue = "true") boolean desc, @RequestParam(required = false) Integer top, HttpServletRequest r) throws IOException {
        Account a = me(r, "export"); Result t = query.run(scoped(a, q)); List<QueryService.Row> rows = new ArrayList<>(t.rows()); int si = t.metrics().indexOf(sort);
        if (si >= 0) { Comparator<QueryService.Row> by = Comparator.comparingDouble(x -> x.values()[si] == null ? -1 : x.values()[si]); rows.sort(desc ? by.reversed() : by); } if (top != null && top > 0 && top < rows.size()) rows = rows.subList(0, top);
        boolean csv = "csv".equals(format); List<String> head = new ArrayList<>(); t.dims().forEach(d -> head.add(cat.dims.get(d).name())); t.metrics().forEach(m -> { var x = cat.metrics.get(m); head.add(x.name() + "(" + x.unit() + ")"); });
        audit(a, "통계 내려받기", "%s · %s~%s · %s %d행".formatted(title, q.from(), q.to(), csv ? "CSV" : "Excel", rows.size()));
        return file(title, csv, List.of(title, q.from() + " ~ " + q.to(), src.status().simulated() ? "모의 데이터" : ""), head, rows.stream().map(x -> { List<Object> l = new ArrayList<>(x.labels()); for (int i = 0; i < x.values().length; i++) l.add(x.values()[i] == null ? null : round(x.values()[i], cat.metrics.get(t.metrics().get(i)).dec())); return l; }).toList(), t.dims().size(), t.totals());
    }
    private static Number round(double v, int d) { double p = Math.pow(10, Math.max(d, 0)), r = Math.round(v * p) / p; if (r == Math.rint(r)) return (long) r; return r; }
    private ResponseEntity<byte[]> file(String title, boolean csv, List<String> top, List<String> head, List<List<Object>> rows, int labels, Double[] totals) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(); List<Object> sum = totals == null ? null : new ArrayList<>(); if (sum != null) { for (int i = 0; i < labels; i++) sum.add(i == 0 ? "전체" : ""); for (Double t : totals) sum.add(t == null ? null : round(t, 2)); }
        if (csv) { StringBuilder s = new StringBuilder("\uFEFF"); csv(s, head); rows.forEach(x -> csv(s, x)); if (sum != null) csv(s, sum); out.write(s.toString().getBytes(StandardCharsets.UTF_8)); }
        else try (SXSSFWorkbook wb = new SXSSFWorkbook(200)) {
            Sheet sh = wb.createSheet("통계"); CellStyle h = wb.createCellStyle(), b = wb.createCellStyle(); Font f = wb.createFont(); f.setBold(true); b.setFont(f); h.setFont(f); h.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex()); h.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            int n = 0; for (String t : top) if (!t.isEmpty()) { Cell c = sh.createRow(n++).createCell(0); c.setCellValue(t); if (n == 1) c.setCellStyle(b); } n++;
            Row hr = sh.createRow(n++); for (int i = 0; i < head.size(); i++) { Cell c = hr.createCell(i); c.setCellValue(head.get(i)); c.setCellStyle(h); sh.setColumnWidth(i, i < labels ? 5200 : 4400); } sh.createFreezePane(0, n);
            for (List<Object> x : rows) cells(sh.createRow(n++), x, null); if (sum != null) cells(sh.createRow(n), sum, b); wb.write(out);
        }
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(title.replaceAll("[\\\\/:*?\"<>|]", " ") + (csv ? ".csv" : ".xlsx"), StandardCharsets.UTF_8).build().toString())
            .contentType(MediaType.parseMediaType(csv ? "text/csv;charset=UTF-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).body(out.toByteArray());
    }
    private static void cells(Row r, List<Object> x, CellStyle st) { for (int i = 0; i < x.size(); i++) { Cell c = r.createCell(i); if (x.get(i) instanceof Number v) c.setCellValue(v.doubleValue()); else if (x.get(i) != null) c.setCellValue(x.get(i).toString()); if (st != null) c.setCellStyle(st); } }
    /** 엑셀이 수식으로 읽는 글자로 시작하면 작은따옴표를 붙인다 */
    private static void csv(StringBuilder s, List<?> x) { StringJoiner j = new StringJoiner(","); for (Object o : x) { String v = o == null ? "" : o.toString(); if (!(o instanceof Number) && !v.isEmpty() && "=+-@".indexOf(v.charAt(0)) >= 0) v = "'" + v; j.add(v.matches("(?s).*[\",\n].*") ? '"' + v.replace("\"", "\"\"") + '"' : v); } s.append(j).append("\r\n"); }

    // ── 통화이력 ──
    public record Search(LocalDate from, LocalDate to, String text, String phone, List<String> centers, List<String> queues, List<String> agents, List<String> methods, List<String> outcomes, List<String> ctypes, List<String> stages, List<String> dnis, List<String> dows, List<String> hours, Integer minTalk, Integer minWait, Boolean reentry, Boolean risk, Boolean lowQuality, Boolean transferred, Boolean lowCsat, List<String> channels, List<String> xferTos, List<String> xferCenters, String sort, Integer page, Integer size) {}
    private static final Map<String, String> SORT = Map.of("time", "initiated_at", "wait", "queue_sec", "talk", "talk_sec", "acw", "acw_sec", "quality", "quality");
    private String where(Search s, Account a, List<Object> args) {
        StringBuilder w = new StringBuilder(" where c.ymd between ? and ?"); args.add(java.sql.Date.valueOf(s.from())); args.add(java.sql.Date.valueOf(s.to()));
        if (a.centerId() != null) { w.append(" and c.center_id=?"); args.add(a.centerId()); }
        in(w, args, "center_id", s.centers()); in(w, args, "queue_id", s.queues()); in(w, args, "agent_id", s.agents()); in(w, args, "method", s.methods()); in(w, args, "outcome", s.outcomes()); in(w, args, "ctype", s.ctypes()); in(w, args, "ivr_stage", s.stages()); in(w, args, "dnis", s.dnis()); in(w, args, "xfer_to", s.xferTos()); in(w, args, "xfer_center", s.xferCenters());
        if (s.channels() != null && !s.channels().isEmpty()) { w.append(" and case when c.method in('CHAT','MAIL') then c.method else 'VOICE' end in(" + "?,".repeat(s.channels().size() - 1) + "?)"); args.addAll(s.channels()); }
        if (s.hours() != null && !s.hours().isEmpty()) { w.append(" and c.tmin/60 in(" + "?,".repeat(s.hours().size() - 1) + "?)"); s.hours().forEach(h -> args.add(Integer.parseInt(h))); }
        if (s.dows() != null && !s.dows().isEmpty()) { w.append(" and c.ymd in(select ymd from cc_date where dow in(" + "?,".repeat(s.dows().size() - 1) + "?))"); s.dows().forEach(h -> args.add(Integer.parseInt(h))); }
        if (s.text() != null && !s.text().isBlank()) { w.append(" and c.contact_id like ?"); args.add("%" + s.text().trim() + "%"); }
        if (s.phone() != null && !s.phone().isBlank()) { w.append(" and c.customer_disp like ?"); args.add("%" + s.phone().trim()); }
        if (s.minTalk() != null) { w.append(" and c.talk_sec>=?"); args.add(s.minTalk()); } if (s.minWait() != null) { w.append(" and c.queue_sec>=?"); args.add(s.minWait()); }
        if (Boolean.TRUE.equals(s.reentry())) w.append(" and c.gap_prev_min<=1440"); if (Boolean.TRUE.equals(s.risk())) w.append(" and c.ai_risk"); if (Boolean.TRUE.equals(s.lowQuality())) w.append(" and c.quality<3.5"); if (Boolean.TRUE.equals(s.lowCsat())) w.append(" and c.csat<=2"); if (Boolean.TRUE.equals(s.transferred())) w.append(" and c.transferred");
        return w.toString();
    }
    private static void in(StringBuilder w, List<Object> args, String col, List<String> v) { if (v == null || v.isEmpty()) return; w.append(" and c.").append(col).append(" in(").append("?,".repeat(v.size() - 1)).append("?)"); args.addAll(v); }
    @PostMapping("/contacts") public Object contacts(@RequestBody Search s, HttpServletRequest q) {
        Account a = me(q, "contact"); List<Object> args = new ArrayList<>(); String w = where(s, a, args); int size = Math.clamp(s.size() == null ? 50 : s.size(), 1, 200), page = Math.max(0, s.page() == null ? 0 : s.page());
        Long total = db.queryForObject("select count(*) from cc_contact c" + w, Long.class, args.toArray());
        return Map.of("total", total, "rows", Rows.list(db, "select c.* from cc_contact c" + w + order(s) + " offset " + (long) page * size + " rows fetch first " + size + " rows only", args.toArray()).stream().map(Api::hideKey).toList());
    }
    private static Map<String, Object> hideKey(Map<String, Object> m) { m.remove("customer_key"); return m; }
    private static String order(Search s) { String k = s.sort() == null ? "time" : s.sort(); boolean asc = k.startsWith("+"); return " order by c." + SORT.getOrDefault(k.replace("+", ""), "initiated_at") + (asc ? " asc" : " desc") + " nulls last, c.contact_id desc"; }
    /** 상담 1건과 같은 고객의 최근 통화 */
    @GetMapping("/contacts/{id}") public Object contact(@PathVariable String id, HttpServletRequest q) {
        Account a = me(q, "contact"); var l = Rows.list(db, "select * from cc_contact where contact_id=?" + (a.centerId() == null ? "" : " and center_id=?"), a.centerId() == null ? new Object[]{id} : new Object[]{id, a.centerId()});
        if (l.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "통화를 찾을 수 없습니다."); Object key = l.getFirst().get("customer_key"); Object at = l.getFirst().get("initiated_at");
        List<Object> args = new ArrayList<>(Arrays.asList(key, id, at)); if (a.centerId() != null) args.add(a.centerId());
        var others = key == null ? List.of() : Rows.list(db, "select contact_id,initiated_at,method,outcome,queue_id,agent_id,ctype,talk_sec from cc_contact where customer_key=? and contact_id<>? and initiated_at>=cast(? as timestamp) - interval '30' day" + (a.centerId() == null ? "" : " and center_id=?") + " order by initiated_at desc fetch first 8 rows only", args.toArray());
        return Map.of("contact", hideKey(l.getFirst()), "others", others);
    }
    @PostMapping("/contacts/export") public ResponseEntity<byte[]> exportContacts(@RequestBody Search s, @RequestParam String format, HttpServletRequest q) throws IOException {
        Account a = me(q, "export"); List<Object> args = new ArrayList<>(); String w = where(s, a, args); List<List<Object>> rows = new ArrayList<>();
        db.query("select c.* from cc_contact c" + w + order(s) + " fetch first 50000 rows only", r -> { rows.add(Arrays.asList(r.getString("contact_id"), r.getTimestamp("initiated_at").toLocalDateTime().toString().replace('T', ' '), cat.label("method", r.getString("method")), cat.label("outcome", r.getString("outcome")), r.getString("customer_disp"), r.getString("dnis"),
            r.getString("queue_id") == null ? "" : query.label("queue", r.getString("queue_id")), r.getString("agent_id") == null ? "" : query.label("agent", r.getString("agent_id")), r.getString("ctype"), r.getInt("queue_sec"), r.getInt("talk_sec"), r.getInt("hold_sec"), r.getInt("acw_sec"), r.getObject("quality") == null ? null : r.getDouble("quality"), r.getObject("csat"), r.getString("xfer_to") == null ? "" : query.label("xferTo", r.getString("xfer_to")), r.getString("end_reason"))); }, args.toArray());
        audit(a, "통화이력 내려받기", "%s~%s · %d건".formatted(s.from(), s.to(), rows.size()));
        return file("통화이력 " + s.from() + "~" + s.to(), "csv".equals(format), List.of("통화이력", s.from() + " ~ " + s.to()), List.of("상담 ID", "시작 시각", "호 유형", "처리 결과", "고객 번호", "대표번호", "상담그룹", "상담사", "상담유형", "대기(초)", "통화(초)", "보류(초)", "후처리(초)", "품질", "만족도", "전환 받은 곳", "종료"), rows, 9, null);
    }

    // ── 이벤트·알림 ──
    @GetMapping("/events") public Object events(@RequestParam LocalDate day, @RequestParam(required = false) String kind, @RequestParam(required = false) String text, @RequestParam(defaultValue = "0") int page, HttpServletRequest q) {
        Account a = me(q, "event"); List<Object> args = new ArrayList<>(List.of(Timestamp.valueOf(day.atStartOfDay()), Timestamp.valueOf(day.plusDays(1).atStartOfDay()))); String w = " where at>=? and at<?";
        if (a.centerId() != null) { w += " and (center_id is null or center_id=?)"; args.add(a.centerId()); } if (kind != null && !kind.isBlank()) { w += " and kind=?"; args.add(kind); }
        if (text != null && !text.isBlank()) { w += " and (target like ? or text like ?)"; args.add("%" + text + "%"); args.add("%" + text + "%"); }
        return Map.of("total", db.queryForObject("select count(*) from cc_event" + w, Long.class, args.toArray()), "rows", Rows.list(db, "select * from cc_event" + w + " order by at desc, id desc offset " + Math.max(0, page) * 100L + " rows fetch first 100 rows only", args.toArray()));
    }
    @GetMapping("/alarms") public Object alarms(@RequestParam LocalDate from, @RequestParam LocalDate to, HttpServletRequest q) {
        Account a = me(q, "event"); List<Object> args = new ArrayList<>(List.of(Timestamp.valueOf(from.atStartOfDay()), Timestamp.valueOf(to.plusDays(1).atStartOfDay()))); if (a.centerId() != null) args.add(a.centerId());
        return Rows.list(db, "select a.*, r.name rule_name from cc_alarm a join cc_alarm_rule r on r.id=a.rule_id where raised_at>=? and raised_at<?" + (a.centerId() == null ? "" : " and center_id=?") + " order by raised_at desc fetch first 500 rows only", args.toArray());
    }
    @PostMapping("/alarms/{id}/ack") public Object ack(@PathVariable long id, HttpServletRequest q) {
        Account a = me(q, "event"); List<Object> args = new ArrayList<>(List.of(a.name(), Timestamp.valueOf(src.now()), id)); if (a.centerId() != null) args.add(a.centerId());
        return Map.of("updated", db.update("update cc_alarm set ack_by=?, ack_at=? where id=? and ack_by is null" + (a.centerId() == null ? "" : " and center_id=?"), args.toArray()));
    }
    @GetMapping("/rules") public Object rules(HttpServletRequest q) { me(q, "event"); return Rows.list(db, "select * from cc_alarm_rule order by id"); }
    @PutMapping("/rules/{id}") public Object rule(@PathVariable long id, @RequestBody Map<String, Object> b, HttpServletRequest q) {
        Account a = me(q, "rule"); Double warn = num(b.get("warn")), crit = num(b.get("crit")); int hold = b.get("hold_sec") instanceof Number n ? n.intValue() : 0;
        if (warn == null && crit == null) throw new IllegalArgumentException("주의나 경고 기준 중 하나는 있어야 합니다."); if (warn != null && crit != null && crit < warn) throw new IllegalArgumentException("경고 기준은 주의 기준보다 커야 합니다."); if (hold < 0 || hold > 3600) throw new IllegalArgumentException("지속 시간은 0~3600초로 넣어 주세요.");
        db.update("update cc_alarm_rule set warn=?, crit=?, hold_sec=?, channels=?, receivers=?, enabled=?, updated_by=?, updated_at=? where id=?", warn, crit, hold, Objects.toString(b.get("channels"), "대시보드"), Objects.toString(b.get("receivers"), ""), Boolean.TRUE.equals(b.get("enabled")), a.name(), Timestamp.valueOf(LocalDateTime.now(SimSource.KST)), id);
        audit(a, "알림 규칙 변경", b.get("name") + " · 주의 " + warn + " · 경고 " + crit + " · 지속 " + hold + "초"); return Map.of("ok", true);
    }
    private static Double num(Object o) { return o instanceof Number n ? Double.valueOf(n.doubleValue()) : null; }
    @PutMapping("/queues/{id}/target") public Object target(@PathVariable String id, @RequestBody Map<String, Double> b, HttpServletRequest q) {
        Account a = me(q, "rule"); double v = b.get("slTarget"); if (v < 0 || v > 100) throw new IllegalArgumentException("목표는 0~100%로 넣어 주세요."); db.update("update cc_queue set sl_target=? where id=?", v, id); dir.reload(); ops.target(id, v); audit(a, "SL 목표 변경", id + " · " + v + "%"); return Map.of("ok", true);
    }
    /** CloudWatch 경보·와탭 이벤트 수신. {"component":"REC","status":"WARN","note":"..."} */
    @PostMapping("/hooks/health") public Object hook(@RequestHeader(value = "X-Hook-Key", defaultValue = "") String key, @RequestBody Map<String, String> b) {
        String want = props.hook().key(); if (want.isBlank() || !java.security.MessageDigest.isEqual(want.getBytes(StandardCharsets.UTF_8), key.getBytes(StandardCharsets.UTF_8))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (!Set.of("OK", "WARN", "CRIT").contains(Objects.toString(b.get("status")))) throw new IllegalArgumentException("status 는 OK, WARN, CRIT 중 하나입니다.");
        live.health(b.get("component"), b.get("status"), Objects.toString(b.get("note"), ""), src.now(), null); return Map.of("ok", true);
    }

    // ── 보고서·내 대시보드 ──
    private static final String VISIBLE = "(owner_id=? or share='ALL' or (share='CENTER' and (center_id=? or cast(? as varchar) is null)))";
    @GetMapping("/reports") public Object reports(HttpServletRequest q) { Account a = me(q, "stats"); return db.query("select * from cc_report where " + VISIBLE + " order by updated_at desc", (r, i) -> report(r), a.id(), a.centerId(), a.centerId()); }
    private Map<String, Object> report(java.sql.ResultSet r) throws java.sql.SQLException { Map<String, Object> m = new LinkedHashMap<>(); m.put("id", r.getLong("id")); m.put("name", r.getString("name")); m.put("spec", om.readTree(r.getString("spec"))); m.put("owner", r.getString("owner_id")); m.put("ownerName", r.getString("owner_name")); m.put("share", r.getString("share")); m.put("updatedAt", r.getTimestamp("updated_at").toLocalDateTime()); return m; }
    @PostMapping("/reports") public Object save(@RequestBody JsonNode b, HttpServletRequest q) {
        Account a = me(q, "report"); String name = b.path("name").asString("").trim(), share = b.path("share").asString("PRIVATE"), spec = b.path("spec").toString(); if (name.isEmpty() || name.length() > 100) throw new IllegalArgumentException("보고서 이름을 1~100자로 넣어 주세요."); if (!Set.of("PRIVATE", "CENTER", "ALL").contains(share) || spec.length() > 20000) throw new IllegalArgumentException("보고서 내용을 확인해 주세요.");
        Timestamp now = Timestamp.valueOf(LocalDateTime.now(SimSource.KST)); long id = b.path("id").asLong(0);
        if (id > 0) { if (db.update("update cc_report set name=?, spec=?, share=?, updated_at=? where id=? and owner_id=?", name, spec, share, now, id, a.id()) == 0) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내가 만든 보고서만 고칠 수 있습니다. 복사해서 저장해 주세요."); }
        else { var k = new org.springframework.jdbc.support.GeneratedKeyHolder(); db.update(c -> { var ps = c.prepareStatement("insert into cc_report(name,spec,owner_id,owner_name,center_id,share,updated_at) values(?,?,?,?,?,?,?)", new String[]{"id"}); ps.setString(1, name); ps.setString(2, spec); ps.setString(3, a.id()); ps.setString(4, a.name()); ps.setString(5, a.centerId()); ps.setString(6, share); ps.setTimestamp(7, now); return ps; }, k); id = k.getKey().longValue(); }
        return Map.of("id", id);
    }
    @DeleteMapping("/reports/{id}") public Object delete(@PathVariable long id, HttpServletRequest q) { Account a = me(q, "report"); if (db.update("delete from cc_report where id=? and owner_id=?", id, a.id()) == 0) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "내가 만든 보고서만 지울 수 있습니다."); return Map.of("ok", true); }
    @GetMapping("/board") public Object board(HttpServletRequest q) { var l = db.queryForList("select items from cc_board where account_id=?", String.class, me(q, "stats").id()); return l.isEmpty() ? List.of() : om.readTree(l.getFirst()); }
    @PutMapping("/board") public Object board(@RequestBody JsonNode items, HttpServletRequest q) {
        Account a = me(q, "stats"); String s = items.toString(); if (!items.isArray() || s.length() > 60000) throw new IllegalArgumentException("대시보드 내용을 확인해 주세요."); Timestamp now = Timestamp.valueOf(LocalDateTime.now(SimSource.KST));
        if (db.update("update cc_board set items=?, updated_at=? where account_id=?", s, now, a.id()) == 0) db.update("insert into cc_board values(?,?,?)", a.id(), s, now); return Map.of("ok", true);
    }

    // ── 연동 상태 ──
    @GetMapping("/status") public Object status(HttpServletRequest q) {
        me(q, "setting"); Map<String, Object> o = new LinkedHashMap<>(); o.put("source", src.status()); o.put("error", live.error()); o.put("clients", live.clients()); o.put("tickMs", props.tickMs());
        o.put("contacts", db.queryForObject("select count(*) from cc_contact", Long.class)); o.put("from", db.queryForObject("select min(initiated_at) from cc_contact", LocalDateTime.class)); o.put("to", db.queryForObject("select max(initiated_at) from cc_contact", LocalDateTime.class));
        o.put("teams", !props.alert().teamsWebhook().isBlank()); o.put("hook", !props.hook().key().isBlank()); o.put("ctr", !props.connect().ctrStream().isBlank()); o.put("instance", !props.connect().instanceId().isBlank());
        o.put("audit", Rows.list(db, "select * from cc_audit order by id desc fetch first 50 rows only")); return o;
    }
    private void audit(Account a, String action, String detail) { session.audit(a, action, detail); }

    @ExceptionHandler(IllegalArgumentException.class) ResponseEntity<?> bad(IllegalArgumentException e) { return ResponseEntity.badRequest().body(Map.of("message", Objects.toString(e.getMessage(), "잘못된 요청입니다."))); }
    @ExceptionHandler(ResponseStatusException.class) ResponseEntity<?> status(ResponseStatusException e) { return ResponseEntity.status(e.getStatusCode()).body(Map.of("message", Objects.toString(e.getReason(), "요청을 처리할 수 없습니다."))); }
}
