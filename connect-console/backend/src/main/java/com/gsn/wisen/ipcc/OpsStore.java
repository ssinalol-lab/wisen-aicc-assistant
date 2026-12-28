package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Session.Account;
import java.security.SecureRandom;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 운영 설정·배치·문자·전광판 저장소. 종류마다 어떤 항목이 있는지는 ops.json 한 곳에서 정하고, 화면과 검사가 그 정의를 함께 쓴다.
 * 모의 데이터일 때만 임시 내용으로 채운다. 실제 연결에서 Amazon Connect 가 원본인 항목(connect=true)은 아직 여기서 바꿀 수 없다.
 */
@Service
public class OpsStore {
    private final Map<String, JsonNode> kinds = new LinkedHashMap<>(); private final JsonNode schema;
    private static final Set<String> DAILY = Set.of("batchlog", "check", "msg"), VIEW = Set.of("wall", "notice"), WIDGET = Set.of("kpi", "gauge", "chart", "queues", "agents", "states", "centers", "alarms", "flow", "notice", "clock", "text", "image");
    private final JdbcTemplate db; private final ObjectMapper om; private final TelephonySource src; private final Directory dir; private final Session session; private final SecureRandom rnd = new SecureRandom();

    public OpsStore(JdbcTemplate db, ObjectMapper om, TelephonySource src, Directory dir, Session session) throws Exception {
        this.db = db; this.om = om; this.src = src; this.dir = dir; this.session = session; JsonNode all; try (var in = new ClassPathResource("ops.json").getInputStream()) { all = om.readTree(in); }
        for (JsonNode k : all) kinds.put(k.get("key").asString(), k);
        var a = om.createArrayNode(); for (JsonNode k : all) { ObjectNode c = (ObjectNode) k.deepCopy(); c.remove("seed"); a.add(c); } schema = a;
    }
    JsonNode schema() { return schema; }
    Set<String> kinds() { return kinds.keySet(); }
    /** 받침에 맞는 조사 */
    private static String j(String s, String with, String without) { char c = s.charAt(s.length() - 1); return s + (c >= '가' && c <= '힣' && (c - '가') % 28 > 0 ? with : without); }
    private boolean sim() { return src.status().simulated(); }
    private JsonNode kind(String k) { JsonNode x = kinds.get(k); if (x == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "없는 항목입니다."); return x; }
    String readPerm(String k) { return VIEW.contains(k) ? "live" : kind(k).get("perm").asString(); }
    private static boolean flag(JsonNode k, String f) { return k.path(f).asBoolean(false); }

    // ── 읽기 ──
    public synchronized List<ObjectNode> list(String k, Account a) {
        JsonNode def = kind(k); if (!sim() && Set.of("queue", "agent").contains(k)) return directory(k).stream().filter(d -> visible(k, d, a)).toList();
        seed(k, def); LocalDateTime now = src.now();
        return db.query("select id,data,updated_by,updated_at from cc_ops where kind=? order by id", (r, i) -> { ObjectNode d = (ObjectNode) om.readTree(r.getString(2)); d.put("id", r.getString(1)); d.put("_by", r.getString(3)); d.put("_at", r.getTimestamp(4).toLocalDateTime().toString()); return d; }, k)
            .stream().peek(d -> { if (k.equals("batchlog") && d.path("state").asString("").equals("실행 중") && !LocalDateTime.parse(d.get("at").asString()).plusSeconds(d.path("sec").asInt()).isAfter(now)) { d.put("state", "성공"); d.put("msg", "정상 완료"); } })
            .filter(d -> visible(k, d, a)).sorted(order(k)).toList();
    }
    private static Comparator<ObjectNode> order(String k) {
        return DAILY.contains(k) && !k.equals("check") ? Comparator.comparing((ObjectNode d) -> d.path("at").asString("")).reversed() : k.equals("route") ? Comparator.comparingInt(d -> d.path("order").asInt()) : k.equals("holiday") ? Comparator.comparing(d -> d.path("date").asString("")) : (x, y) -> 0; }
    private boolean visible(String k, JsonNode d, Account a) { if (a == null || a.centerId() == null) return true; String c = d.path("center").asString(""); return a.centerId().equals(c) || c.isEmpty() && !k.equals("wallkey") && !k.equals("account"); }
    private List<ObjectNode> directory(String k) {
        List<ObjectNode> out = new ArrayList<>();
        if (k.equals("queue")) for (var q : dir.queues().values()) { ObjectNode d = om.createObjectNode(); d.put("id", q.id()); d.put("name", q.name()); d.put("center", q.centerId()); d.put("dnis", q.dnis()); d.put("slTarget", q.slTarget()); d.put("slSec", 30); d.put("maxWait", 60); d.put("cbAfter", 60); d.put("strategy", "가장 오래 쉰 상담사"); d.put("priority", 5); out.add(d); }
        else { int n = 0; var skills = sim() ? DaySimulator.skillIds() : List.<List<String>>of(); for (var a : dir.agents().values()) { ObjectNode d = om.createObjectNode(); d.put("id", a.id()); d.put("name", a.name()); d.put("center", a.centerId()); d.put("team", a.team()); var s = d.putArray("skills"); if (n < skills.size()) { skills.get(n).forEach(s::add); d.put("main", skills.get(n).getFirst()); } d.put("limit", n % 5 == 0 ? 3 : 0); d.put("place", n % 7 == 3 ? "재택" : "센터"); n++; out.add(d); } }
        return out;
    }

    // ── 임시 내용 채우기 ──
    private String meta(String k) { return db.query("select v from cc_meta where k=?", (r, i) -> r.getString(1), k).stream().findFirst().orElse(null); }
    private void meta(String k, String v) { if (db.update("update cc_meta set v=? where k=?", v, k) == 0) db.update("insert into cc_meta values(?,?)", k, v); }
    private void seed(String k, JsonNode def) {
        String day = src.now().toLocalDate().toString(), had = meta("ops:" + k); if (had != null && (!DAILY.contains(k) || !sim() || had.equals(day))) return; meta("ops:" + k, day);
        if (had != null) db.update("delete from cc_ops where kind=? and id like 'D%'", k);
        List<ObjectNode> l = new ArrayList<>();
        if (k.equals("account")) for (var a : session.accounts()) { ObjectNode d = om.createObjectNode(); d.put("id", a.id()); d.put("name", a.name()); d.put("title", a.title()); d.put("dept", !sim() ? "" : a.id().equals("partner") ? "t3" : a.id().equals("biz") ? "t4" : "t1"); d.put("center", a.centerId() == null ? "" : a.centerId()); var p = d.putArray("perms"); a.perms().forEach(p::add); d.put("on", true); l.add(d); }
        else if (!sim()) { if (k.equals("wall")) for (JsonNode s : def.get("seed")) if (s.get("center").asString().isEmpty()) l.add((ObjectNode) s.deepCopy()); }
        else if (k.equals("queue") || k.equals("agent")) l.addAll(directory(k));
        else if (k.equals("ext")) { int n = 0; for (var a : dir.agents().values()) { ObjectNode d = om.createObjectNode(); d.put("id", "e%03d".formatted(n + 1)); d.put("no", "" + (7001 + n)); d.put("type", "상담사"); d.put("agent", a.id()); d.put("center", a.centerId()); d.put("device", "소프트폰"); d.put("state", n == 23 ? "끊김" : "정상"); d.put("on", true); l.add(d); n++; } }
        else if (DAILY.contains(k)) l.addAll(daily(k));
        else for (JsonNode s : def.get("seed")) l.add((ObjectNode) s.deepCopy());
        Timestamp now = Timestamp.valueOf(LocalDateTime.now(SimSource.KST));
        db.batchUpdate("insert into cc_ops(kind,id,center_id,data,updated_by,updated_at) values(?,?,?,?,?,?)", l.stream().map(d -> { String id = d.get("id").asString(); d.remove("id"); return new Object[]{k, id, blank(d.path("center").asString("")), d.toString(), "임시 데이터", now}; }).toList());
    }
    private static String blank(String s) { return s.isEmpty() ? null : s; }
    private static final String[][] CHECK = {{"전화 수·발신", "시험 전화 연결 1.2초"}, {"IVR 안내 멘트", "대표번호 4개 정상"}, {"상담사 로그인", "소프트폰 등록 67/68, 내선 7024 끊김"}, {"녹취 저장", "시험 녹취 저장과 재생 정상"}, {"AI 요약·분석", "시험 요약 2.1초"}, {"통계 적재", "전일 통계 마감 확인"}, {"배치·인터페이스", "야간 배치 6건 중 1건 실패"}, {"회선 여유", "사용 0/120"}};
    /** 오늘 날짜로 보이는 임시 이력 */
    private List<ObjectNode> daily(String k) {
        LocalDateTime now = src.now(); LocalDate day = now.toLocalDate(); Random r = new Random(day.toEpochDay() * 31 + k.length()); for (int i = 0; i < 30; i++) r.nextInt(); List<ObjectNode> out = new ArrayList<>();
        if (k.equals("check")) { int n = 0; for (String[] c : CHECK) { boolean warn = n == 2 || n == 6; out.add(doc("D" + ++n, "at", day.atTime(8, 30, n * 4).toString(), "item", c[0], "state", warn ? "주의" : "정상", "msg", c[1])); } return out; }
        if (k.equals("msg")) {
            String[][] t = {{"k1", "SMS", "IVR"}, {"k2", "알림톡", "콜백"}, {"k3", "알림톡", "만족도 조사"}, {"k3", "알림톡", "만족도 조사"}, {"k4", "LMS", "상담사"}}; int end = now.toLocalTime().toSecondOfDay();
            for (int i = 0; i < 260; i++) { int s = 9 * 3600 + r.nextInt(Math.max(60, end - 9 * 3600)); String[] x = t[r.nextInt(t.length)]; double p = r.nextDouble(); boolean ok = p > .035; out.add(doc("D%03d".formatted(i), "at", day.atStartOfDay().plusSeconds(s).toString(), "via", x[1], "tmpl", x[0], "phone", "010-****-%04d".formatted(r.nextInt(10000)), "from", x[2], "state", ok ? "성공" : "실패", "msg", ok ? "" : p < .015 ? "받는 번호 없음" : p < .028 ? "수신 거부" : "시간 초과, 문자로 대신 발송")); }
            return out; }
        int n = 0; record Job(String id, int sec, int[] at) {}
        List<Job> jobs = List.of(new Job("j2", 95, new int[]{1800}), new Job("j5", 340, new int[]{3600}), new Job("j7", 620, new int[]{7200}), new Job("j6", 42, new int[]{16200}), new Job("j4", 18, new int[]{18000}));
        for (int back = 0; back < 3; back++) for (Job j : jobs) for (int at : j.at) { LocalDateTime t = day.minusDays(back).atStartOfDay().plusSeconds(at); if (t.isAfter(now)) continue; boolean fail = back == 0 && j.id.equals("j6"); out.add(doc("D%03d".formatted(n++), "at", t.toString(), "job", j.id, "state", fail ? "실패" : "성공", "sec", fail ? 30 : (int) (j.sec * (.85 + r.nextDouble() * .3)), "rows", fail ? 0 : 200 + r.nextInt(5200), "how", "예약", "msg", fail ? "CRM 응답 시간 초과(30초)" : "정상 완료")); }
        for (LocalDateTime t = day.atStartOfDay(); t.isBefore(now.minusMinutes(5)); t = t.plusHours(1)) out.add(doc("D%03d".formatted(n++), "at", t.toString(), "job", "j3", "state", "성공", "sec", 160 + r.nextInt(90), "rows", t.getHour() >= 9 && t.getHour() < 19 ? 220 + r.nextInt(90) : 0, "how", "예약", "msg", "정상 완료"));
        return out;
    }
    private ObjectNode doc(String id, Object... kv) { ObjectNode d = om.createObjectNode(); d.put("id", id); for (int i = 0; i < kv.length; i += 2) if (kv[i + 1] instanceof Integer n) d.put((String) kv[i], n); else d.put((String) kv[i], (String) kv[i + 1]); return d; }

    // ── 바꾸기 ──
    private JsonNode writable(String k, Account a) {
        JsonNode def = kind(k); if (!a.can(def.get("perm").asString())) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "이 기능을 쓸 권한이 없습니다.");
        if (a.centerId() != null && !flag(def, "center")) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "모든 센터가 함께 쓰는 설정이라 본사 계정만 바꿀 수 있습니다.");
        if (!sim() && flag(def, "connect")) throw new ResponseStatusException(HttpStatus.CONFLICT, "실제 연결에서는 아직 여기서 바꿀 수 없습니다. Amazon Connect 관리 화면에서 바꿔 주세요."); return def;
    }
    private ObjectNode one(String k, String id, Account a) {
        ObjectNode d = list(k, a).stream().filter(x -> x.get("id").asString().equals(id)).findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "없거나 볼 권한이 없는 항목입니다."));
        if (a.centerId() != null && !a.centerId().equals(d.path("center").asString(""))) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "우리 센터 것만 바꿀 수 있습니다."); return d;
    }
    @Transactional
    public synchronized ObjectNode save(String k, JsonNode in, Account a) {
        JsonNode def = writable(k, a); if (flag(def, "readonly")) throw new IllegalArgumentException("이력은 고칠 수 없습니다."); String given = in.path("id").asString(""), id = given; boolean fresh = id.isEmpty(); ObjectNode old = fresh ? null : one(k, id, a), d = k.equals("wall") ? wall(in) : clean(def, in, old);
        if (a.centerId() != null && !a.centerId().equals(d.path("center").asString(""))) throw new IllegalArgumentException("센터를 우리 센터로 골라 주세요.");
        if (!d.path("center").asString("").isEmpty() && !dir.centers().containsKey(d.get("center").asString())) throw new IllegalArgumentException("없는 센터입니다.");
        if (k.equals("account")) { if (id.equals(a.id()) && (!d.path("on").asBoolean() || d.get("perms").valueStream().noneMatch(p -> p.asString().equals("setting")))) throw new IllegalArgumentException("지금 쓰는 계정의 관리 권한은 뺄 수 없습니다."); }
        if (k.equals("reason") || k.equals("ext")) { String f = k.equals("ext") ? "no" : "code"; if (list(k, null).stream().anyMatch(x -> !x.get("id").asString().equals(given) && x.path(f).asString("").equals(d.path(f).asString("")))) throw new IllegalArgumentException("이미 쓰고 있는 " + (k.equals("ext") ? "내선번호" : "코드") + "입니다."); }
        if (fresh) id = k.equals("queue") ? next(k, "Q", "%02d") : k.equals("agent") ? next(k, "A", "%03d") : "u" + Long.toString(System.currentTimeMillis(), 36) + Integer.toString(rnd.nextInt(1296), 36);
        Timestamp now = Timestamp.valueOf(LocalDateTime.now(SimSource.KST)); String c = blank(d.path("center").asString("")), json = d.toString();
        if (fresh) db.update("insert into cc_ops(kind,id,center_id,data,updated_by,updated_at) values(?,?,?,?,?,?)", k, id, c, json, a.name(), now); else db.update("update cc_ops set center_id=?, data=?, updated_by=?, updated_at=? where kind=? and id=?", c, json, a.name(), now, k, id);
        sync(k, id, d); session.audit(a, def.get("name").asString() + (fresh ? " 추가" : " 변경"), title(def, d) + (fresh || k.equals("wall") ? "" : changes(def, old, d))); d.put("id", id); return d;
    }
    private String next(String k, String p, String f) { int n = list(k, null).stream().mapToInt(d -> { try { return Integer.parseInt(d.get("id").asString().substring(1)); } catch (NumberFormatException e) { return 0; } }).max().orElse(0); return p + f.formatted(n + 1); }
    private static String title(JsonNode def, JsonNode d) { for (String f : List.of("name", "title", "no", "phone")) if (!d.path(f).asString("").isEmpty()) return d.get(f).asString(); return def.get("name").asString(); }
    private static String changes(JsonNode def, JsonNode o, JsonNode d) { List<String> l = new ArrayList<>(); for (JsonNode f : def.get("fields")) { String key = f.get("key").asString(); if (!key.equals("key") && !show(o.path(key)).equals(show(d.path(key)))) l.add(f.get("name").asString() + " " + show(o.path(key)) + " → " + show(d.path(key))); } return l.isEmpty() ? "" : " · " + String.join(", ", l); }
    private static String show(JsonNode v) { String s = v.isMissingNode() || v.isNull() ? "" : v.isArray() ? v.valueStream().map(JsonNode::asString).collect(Collectors.joining("/")) : v.isBoolean() ? (v.asBoolean() ? "사용" : "사용 안 함") : v.asString(); return s.isEmpty() ? "없음" : s.length() > 60 ? s.substring(0, 60) + "…" : s; }

    /** 정의에 있는 항목만 남기고 값을 검사한다 */
    private ObjectNode clean(JsonNode def, JsonNode in, JsonNode old) {
        ObjectNode d = om.createObjectNode();
        for (JsonNode f : def.get("fields")) {
            String key = f.get("key").asString(), name = f.get("name").asString(), type = f.get("type").asString(); JsonNode v = in.path(key);
            switch (type) {
                case "bool" -> d.put(key, v.asBoolean(false));
                case "number" -> { if (v.isMissingNode() || v.isNull() || v.asString("").isEmpty()) { if (flag(f, "req")) throw new IllegalArgumentException(j(name, "을", "를") + " 넣어 주세요."); } else { double n = v.asDouble(Double.NaN); if (Double.isNaN(n) || n < f.path("min").asDouble(-1e9) || n > f.path("max").asDouble(1e9)) throw new IllegalArgumentException("%s %s~%s 사이로 넣어 주세요.".formatted(j(name, "은", "는"), f.path("min").asString("0"), f.path("max").asString(""))); if (n == Math.rint(n)) d.put(key, (long) n); else d.put(key, n); } }
                case "multi" -> { var a = d.putArray(key); int n = 0; for (JsonNode x : v) { if (n++ > 200) break; choose(f, x.asString(), name); a.add(x.asString()); } if (flag(f, "req") && a.isEmpty()) throw new IllegalArgumentException(j(name, "을", "를") + " 하나 이상 골라 주세요."); }
                case "key" -> { String k = old == null ? "" : old.path(key).asString(""); if (k.isEmpty() || in.path("newKey").asBoolean(false)) { byte[] b = new byte[24]; rnd.nextBytes(b); k = HexFormat.of().formatHex(b); } d.put(key, k); }
                default -> { String s = v.isNull() || v.isMissingNode() ? "" : v.asString("").trim(); if (s.isEmpty() && flag(f, "req")) throw new IllegalArgumentException(j(name, "을", "를") + " 넣어 주세요."); int max = f.path("max").asInt(200); if (s.length() > max) throw new IllegalArgumentException(j(name, "은", "는") + " " + max + "자까지 넣을 수 있습니다.");
                    if (!s.isEmpty()) { if (type.equals("select") && !flag(f, "free")) choose(f, s, name); if (type.equals("date")) try { LocalDate.parse(s); } catch (DateTimeException e) { throw new IllegalArgumentException(j(name, "을", "를") + " 확인해 주세요."); } if (type.equals("time") && !s.matches("([01]\\d|2[0-3]):[0-5]\\d")) throw new IllegalArgumentException(j(name, "을", "를") + " 확인해 주세요."); if (type.equals("phone")) s = phone(s, name); }
                    d.put(key, s); }
            }
        }
        String a = d.path("from").asString(""), b = d.path("to").asString(""); if (!a.isEmpty() && !b.isEmpty() && b.compareTo(a) < 0) throw new IllegalArgumentException("종료일이 시작일보다 빠릅니다.");
        if (d.has("open") && d.get("close").asString().compareTo(d.get("open").asString()) <= 0) throw new IllegalArgumentException("종료 시각이 시작 시각보다 빠릅니다."); return d;
    }
    private static void choose(JsonNode f, String v, String name) { if (f.has("opts") && !flag(f, "free") && f.get("opts").valueStream().noneMatch(o -> (o.isArray() ? o.get(0) : o).asString().equals(v))) throw new IllegalArgumentException(name + "에 없는 값입니다: " + v); }
    /** 전화번호는 가려서만 저장한다. 실제 차단·VIP 판정에 쓰려면 단방향 값도 함께 저장해야 한다 */
    private static String phone(String s, String name) { String n = s.replaceAll("[^0-9*]", ""); if (!n.matches("\\d{2,3}[\\d*]{3,4}\\d{4}")) throw new IllegalArgumentException(j(name, "을", "를") + " 확인해 주세요."); return n.replaceFirst("^(\\d{2,3}?)[\\d*]{3,4}(\\d{4})$", "$1-****-$2"); }
    /** 전광판 화면: 틀과 크기만 검사하고 위젯 내용은 그대로 둔다 */
    private ObjectNode wall(JsonNode in) {
        ObjectNode d = (ObjectNode) in.deepCopy(); d.remove(List.of("id", "_by", "_at")); String name = d.path("name").asString("").trim(); if (name.isEmpty() || name.length() > 60) throw new IllegalArgumentException("전광판 이름을 1~60자로 넣어 주세요."); JsonNode pages = d.path("pages");
        if (!pages.isArray() || pages.isEmpty() || pages.size() > 20) throw new IllegalArgumentException("페이지는 1~20개까지 만들 수 있습니다."); for (JsonNode p : pages) { if (p.path("widgets").size() > 60) throw new IllegalArgumentException("한 페이지에 위젯은 60개까지 놓을 수 있습니다."); for (JsonNode w : p.path("widgets")) if (!WIDGET.contains(w.path("type").asString(""))) throw new IllegalArgumentException("모르는 위젯이 있습니다."); }
        if (d.toString().length() > 1_500_000) throw new IllegalArgumentException("전광판이 너무 큽니다. 그림 크기를 줄여 주세요."); if (d.path("center").isNull()) d.put("center", ""); return d;
    }
    /** 통계·필터·로그인이 쓰는 원래 표에도 바로 반영한다 */
    private void sync(String k, String id, JsonNode d) {
        String c = blank(d.path("center").asString(""));
        switch (k) {
            case "queue" -> { if (db.update("update cc_queue set name=?, center_id=?, dnis=?, sl_target=?, active=true where id=?", d.get("name").asString(), c, blank(d.path("dnis").asString("")), d.get("slTarget").asDouble(), id) == 0) db.update("insert into cc_queue(id,name,center_id,dnis,sl_target,sort_no,first_seen) values(?,?,?,?,?,?,current_timestamp)", id, d.get("name").asString(), c, blank(d.path("dnis").asString("")), d.get("slTarget").asDouble(), dir.queues().size()); dir.reload(); }
            case "agent" -> { if (db.update("update cc_agent set name=?, center_id=?, team=?, active=true where id=?", d.get("name").asString(), c, d.get("team").asString(), id) == 0) db.update("insert into cc_agent(id,name,center_id,team,sort_no,first_seen) values(?,?,?,?,?,current_timestamp)", id, d.get("name").asString(), c, d.get("team").asString(), dir.agents().size()); dir.reload(); }
            case "account" -> { String perms = d.get("perms").valueStream().map(JsonNode::asString).collect(Collectors.joining(",")); if (!d.path("on").asBoolean()) db.update("update cc_account set perms='' where id=?", id); else if (db.update("update cc_account set name=?, title=?, center_id=?, perms=? where id=?", d.get("name").asString(), d.get("title").asString(), c, perms, id) == 0) db.update("insert into cc_account(id,name,title,center_id,perms,sort_no) values(?,?,?,?,?,?)", id, d.get("name").asString(), d.get("title").asString(), c, perms, 50); }
            default -> { }
        }
    }
    /** 알림 기준 화면에서 목표를 바꾸면 상담그룹 설정에도 맞춘다 */
    synchronized void target(String queue, double v) { for (ObjectNode d : list("queue", null)) if (d.get("id").asString().equals(queue)) { d.remove(List.of("id", "_by", "_at")); d.put("slTarget", v); db.update("update cc_ops set data=? where kind='queue' and id=?", d.toString(), queue); } }
    @Transactional
    public synchronized void delete(String k, String id, Account a) {
        JsonNode def = writable(k, a); if (flag(def, "readonly")) throw new IllegalArgumentException("이력은 지울 수 없습니다."); ObjectNode d = one(k, id, a); if (k.equals("account") && id.equals(a.id())) throw new IllegalArgumentException("지금 쓰는 계정은 지울 수 없습니다.");
        if (k.equals("queue") || k.equals("agent")) { String col = k + "_id"; if (db.queryForObject("select count(*) from cc_contact where " + col + "=?", Long.class, id) > 0) throw new IllegalArgumentException("상담 기록이 있어 지울 수 없습니다. 과거 통계가 사라지지 않게 남겨 둡니다."); db.update("delete from cc_" + k + " where id=?", id); dir.reload(); }
        if (k.equals("account")) db.update("delete from cc_account where id=?", id); db.update("delete from cc_ops where kind=? and id=?", k, id); session.audit(a, def.get("name").asString() + " 삭제", title(def, d));
    }
    /** 배치 실행·중지·재처리, 일일 점검 다시 하기. 모의 데이터에서만 흉내 낸다 */
    @Transactional
    public synchronized Object action(String k, String id, String act, Account a) {
        writable(k, a); if (!sim()) throw new ResponseStatusException(HttpStatus.CONFLICT, "배치 서버가 아직 연결되지 않았습니다."); String at = src.now().withNano(0).toString(); Timestamp now = Timestamp.valueOf(LocalDateTime.now(SimSource.KST));
        if (k.equals("check")) { list(k, a); for (ObjectNode d : list(k, a)) { String i = d.get("id").asString(); d.remove(List.of("id", "_by", "_at")); d.put("at", at); if (d.get("item").asString().startsWith("배치")) { boolean bad = list("batchlog", null).stream().anyMatch(x -> x.get("state").asString().equals("실패") && !x.path("again").asBoolean(false)); d.put("state", bad ? "주의" : "정상"); d.put("msg", bad ? "실패한 배치가 남아 있음" : "실패한 배치 없음"); } db.update("update cc_ops set data=?, updated_by=?, updated_at=? where kind='check' and id=?", d.toString(), a.name(), now, i); } session.audit(a, "일일 점검 실행", at.replace('T', ' ')); return Map.of("ok", true); }
        if (k.equals("batch") && act.equals("run")) return run(id, "직접 실행", a, at, now);
        if (!k.equals("batchlog")) throw new ResponseStatusException(HttpStatus.NOT_FOUND); ObjectNode d = one(k, id, a); String job = d.get("job").asString(), state = d.get("state").asString();
        if (act.equals("retry")) { if (!state.equals("실패") && !state.equals("중지")) throw new IllegalArgumentException("실패하거나 멈춘 작업만 다시 실행할 수 있습니다."); Object r = run(job, "재처리", a, at, now); mark(d, "again", null, now, a); return r; }
        if (act.equals("stop")) { if (!state.equals("실행 중")) throw new IllegalArgumentException("이미 끝난 작업입니다."); d.put("sec", (int) Duration.between(LocalDateTime.parse(d.get("at").asString()), src.now()).toSeconds()); d.put("msg", a.name() + " 님이 멈춤"); mark(d, null, "중지", now, a); session.audit(a, "배치 중지", name(job)); return Map.of("ok", true); }
        throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
    private void mark(ObjectNode d, String flag, String state, Timestamp now, Account a) { String id = d.get("id").asString(); d.remove(List.of("id", "_by", "_at")); if (flag != null) d.put(flag, true); if (state != null) d.put("state", state); db.update("update cc_ops set data=?, updated_by=?, updated_at=? where kind='batchlog' and id=?", d.toString(), a.name(), now, id); }
    private String name(String job) { return list("batch", null).stream().filter(x -> x.get("id").asString().equals(job)).map(x -> x.get("name").asString()).findFirst().orElse(job); }
    private Object run(String job, String how, Account a, String at, Timestamp now) {
        ObjectNode j = one("batch", job, a); if (list("batchlog", null).stream().anyMatch(x -> x.get("job").asString().equals(job) && x.get("state").asString().equals("실행 중"))) throw new IllegalArgumentException("이미 실행 중입니다."); String id = "D" + Long.toString(System.currentTimeMillis(), 36);
        ObjectNode d = doc(id, "at", at, "job", job, "state", "실행 중", "sec", Math.min(20, j.path("sec").asInt(10)), "rows", 200 + rnd.nextInt(3000), "how", how, "msg", "처리 중"); d.remove("id");
        db.update("insert into cc_ops(kind,id,center_id,data,updated_by,updated_at) values('batchlog',?,null,?,?,?)", id, d.toString(), a.name(), now); session.audit(a, "배치 " + how, j.get("name").asString()); return Map.of("id", id);
    }

    // ── 기존 CTI 통계 ──
    static final String[] OLD = {"주문상담", "취소환불", "복지포인트", "여가검진", "시스템문의", "기업담당"}; private static final double[] OLD_W = {.29, .19, .2, .16, .1, .06};
    /** 이관한 것처럼 3년치를 만든다 */
    synchronized void legacy() {
        if (!sim() || meta("legacy") != null) return; LocalDate end = src.now().toLocalDate().withDayOfMonth(1).minusDays(1); List<Object[]> l = new ArrayList<>();
        for (LocalDate d = end.minusYears(3).plusDays(1); !d.isAfter(end); d = d.plusDays(1)) { if (!DaySimulator.workday(d)) continue; Random r = new Random(d.toEpochDay() * 613 + 9); for (int i = 0; i < 20; i++) r.nextInt(); double v = 1500 + (d.toEpochDay() - 19000) * .42, k = new double[]{1.22, 1.05, .98, .94, .92}[d.getDayOfWeek().getValue() - 1] * (d.getMonthValue() == 12 || d.getMonthValue() == 7 ? 1.12 : 1);
            for (int i = 0; i < OLD.length; i++) { int in = (int) (v * k * OLD_W[i] * (.9 + r.nextDouble() * .2)); int ab = (int) (in * (.07 + r.nextDouble() * .07)), an = in - ab; l.add(new Object[]{Date.valueOf(d), OLD[i], in, an, ab, (int) (an * (.72 + r.nextDouble() * .18)), (long) an * (18 + r.nextInt(16)), (long) an * (175 + r.nextInt(45))}); } }
        db.batchUpdate("insert into cc_legacy values(?,?,?,?,?,?,?,?)", l); meta("legacy", end.toString());
    }
    private static final Map<String, String> BY = Map.of("day", "l.ymd", "month", "d.mon", "quarter", "d.qtr", "year", "d.yr", "dow", "d.dow", "queue", "l.queue");
    record Legacy(LocalDate from, LocalDate to, List<String> queues, List<List<Object>> rows) {}
    Legacy legacy(LocalDate from, LocalDate to, String by, List<String> queues) {
        legacy(); LocalDate a = db.queryForObject("select min(ymd) from cc_legacy", LocalDate.class), b = db.queryForObject("select max(ymd) from cc_legacy", LocalDate.class); if (a == null) return new Legacy(null, null, List.of(), List.of()); String c = BY.get(by); if (c == null) throw new IllegalArgumentException("모르는 묶음입니다.");
        new ContactDates(db).ensure(a, b); List<Object> args = new ArrayList<>(List.of(Date.valueOf(from), Date.valueOf(to))); String w = ""; if (queues != null && !queues.isEmpty()) { w = " and l.queue in(" + "?,".repeat(queues.size() - 1) + "?)"; args.addAll(queues); }
        List<List<Object>> rows = db.query("select cast(k as varchar), sum(inbound), sum(answered), sum(abandoned), sum(in_sl), sum(wait_sec), sum(talk_sec) from (select l.*, " + c + " k from cc_legacy l join cc_date d on d.ymd=l.ymd where l.ymd between ? and ?" + w + ") x group by k order by k", (r, i) -> { List<Object> x = new ArrayList<>(); x.add(r.getString(1)); for (int n = 2; n <= 7; n++) x.add(r.getLong(n)); return x; }, args.toArray());
        return new Legacy(a, b, List.of(OLD), rows);
    }
    private record ContactDates(JdbcTemplate db) { void ensure(LocalDate a, LocalDate b) { if (db.queryForObject("select count(*) from cc_date where ymd between ? and ?", Long.class, Date.valueOf(a), Date.valueOf(b)) < b.toEpochDay() - a.toEpochDay() + 1) new ContactStore(db, null).ensureDates(a, b); } }
}
