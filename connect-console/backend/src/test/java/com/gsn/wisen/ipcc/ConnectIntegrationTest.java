package com.gsn.wisen.ipcc;

import static org.junit.jupiter.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.sql.Date;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * AWS 문서의 응답 모양을 흉내 낸 서버에 붙여 실연동 경로 전체를 확인한다: 목록 → 실시간 값 → 상담 기록 → 통계·권한.
 * 실제 인스턴스의 값(흐름 속성, 아웃바운드 종료 사유)은 시험 통화로 따로 확인해야 한다.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestMethodOrder(MethodOrderer.MethodName.class)
class ConnectIntegrationTest {
    private static final String ARN = "arn:aws:connect:ap-northeast-2:1:instance/i-1/"; private static final Queue<String> STREAM = new ConcurrentLinkedQueue<>(); private static final List<String> MONITOR = new CopyOnWriteArrayList<>();
    private static HttpServer aws;

    @DynamicPropertySource static void props(DynamicPropertyRegistry r) throws Exception {
        System.setProperty("aws.cborEnabled", "false"); System.setProperty("aws.accessKeyId", "test"); System.setProperty("aws.secretAccessKey", "test");
        aws = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0); aws.createContext("/", x -> {
            String in = new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8), out; try { out = answer(x.getRequestURI().getPath(), Objects.toString(x.getRequestHeaders().getFirst("X-Amz-Target"), ""), in); } catch (Exception e) { System.out.println("흉내 서버: " + e); throw e; } byte[] b = out.getBytes(StandardCharsets.UTF_8);
            x.getResponseHeaders().add("Content-Type", x.getRequestHeaders().containsKey("X-Amz-Target") ? "application/x-amz-json-1.1" : "application/json"); x.sendResponseHeaders(200, b.length); x.getResponseBody().write(b); x.close(); });
        aws.start(); String url = "http://127.0.0.1:" + aws.getAddress().getPort();
        r.add("cc.source", () -> "connect"); r.add("cc.connect.instance-id", () -> "i-1"); r.add("cc.connect.endpoint", () -> url); r.add("cc.connect.kinesis-endpoint", () -> url); r.add("cc.connect.ctr-stream", () -> "ctr"); r.add("cc.connect.customer-salt", () -> "s");
        FakeLake.fill(); r.add("cc.wfm.database", () -> "lake"); r.add("cc.wfm.athena-endpoint", () -> url); r.add("cc.wfm.output", () -> "s3://x/"); r.add("cc.connect.access-url", () -> "https://sso.example/connect");
        r.add("cc.tick-ms", () -> "200"); r.add("cc.hook.key", () -> "hook"); r.add("spring.datasource.url", () -> "jdbc:h2:mem:t;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1");
    }
    @AfterAll static void stop() { aws.stop(0); }

    private static String answer(String path, String target, String in) {
        double ago = Instant.now().getEpochSecond() - 45; if (path.startsWith("/query-executions")) return FakeLake.answer(path, in); if (path.startsWith("/scheduling/")) return FakeLake.timeOff(path, in);
        if (path.startsWith("/instance/")) return "{\"Instance\":{\"Id\":\"i-1\",\"Arn\":\"arn:aws:connect:ap-northeast-2:1:instance/i-1\"}}";
        if (path.startsWith("/metrics/data")) return "{\"MetricResults\":[{\"Dimensions\":{\"AGENT\":\"u1\"},\"Collections\":[{\"Metric\":{\"Name\":\"AGENT_SCHEDULED_TIME\"},\"Value\":3600.0},{\"Metric\":{\"Name\":\"AGENT_ADHERENT_TIME\"},\"Value\":3000.0}]}]}";
        if (target.endsWith("ListShards")) return "{\"Shards\":[{\"ShardId\":\"s1\",\"HashKeyRange\":{\"StartingHashKey\":\"0\",\"EndingHashKey\":\"1\"},\"SequenceNumberRange\":{\"StartingSequenceNumber\":\"0\"}}]}";
        if (target.endsWith("GetShardIterator")) return "{\"ShardIterator\":\"it\"}";
        if (target.endsWith("GetRecords")) { List<String> l = new ArrayList<>(); for (String s; (s = STREAM.poll()) != null; ) l.add("{\"SequenceNumber\":\"" + System.nanoTime() + "\",\"PartitionKey\":\"p\",\"Data\":\"" + Base64.getEncoder().encodeToString(s.getBytes(StandardCharsets.UTF_8)) + "\"}"); return "{\"Records\":[" + String.join(",", l) + "],\"NextShardIterator\":\"it\",\"MillisBehindLatest\":0}"; }
        if (path.startsWith("/user-hierarchy-groups-summary/")) return "{\"UserHierarchyGroupSummaryList\":[{\"Id\":\"g1\",\"Name\":\"본사\"},{\"Id\":\"g2\",\"Name\":\"1팀\"},{\"Id\":\"g3\",\"Name\":\"도급\"}]}";
        if (path.startsWith("/user-hierarchy-groups/")) { String hq = "\"LevelOne\":{\"Id\":\"g1\",\"Name\":\"본사\"}"; return "{\"HierarchyGroup\":{\"HierarchyPath\":{" + (path.endsWith("g2") ? hq + ",\"LevelTwo\":{\"Id\":\"g2\",\"Name\":\"1팀\"}" : path.endsWith("g3") ? "\"LevelOne\":{\"Id\":\"g3\",\"Name\":\"도급\"}" : hq) + "}}}"; }
        if (path.startsWith("/search-queues")) return "{\"Queues\":[{\"QueueId\":\"q1\",\"Name\":\"주문\",\"Tags\":{\"center\":\"본사\",\"dnis\":\"대표\"}},{\"QueueId\":\"q2\",\"Name\":\"환불\",\"Tags\":{\"center\":\"도급\"}},{\"QueueId\":\"agent-queue\"}]}";
        if (path.startsWith("/search-users")) return "{\"Users\":[{\"Id\":\"u1\",\"Username\":\"kim\",\"HierarchyGroupId\":\"g2\",\"IdentityInfo\":{\"FirstName\":\"하린\",\"LastName\":\"김\"}},{\"Id\":\"u2\",\"Username\":\"lee\",\"HierarchyGroupId\":\"g3\"},{\"Id\":\"u3\",\"Username\":\"park\",\"HierarchyGroupId\":\"g2\"}]}";
        if (path.startsWith("/routing-profiles-summary/")) return "{\"RoutingProfileSummaryList\":[{\"Id\":\"r1\",\"Name\":\"기본\"}]}";
        if (path.startsWith("/metrics/current/")) return "{\"MetricResults\":[{\"Dimensions\":{\"Queue\":{\"Id\":\"q1\"}},\"Collections\":[{\"Metric\":{\"Name\":\"CONTACTS_IN_QUEUE\",\"Unit\":\"COUNT\"},\"Value\":3.0},{\"Metric\":{\"Name\":\"OLDEST_CONTACT_AGE\",\"Unit\":\"SECONDS\"},\"Value\":41.0},{\"Metric\":{\"Name\":\"AGENTS_AVAILABLE\",\"Unit\":\"COUNT\"},\"Value\":1.0}]}]}";
        if (path.startsWith("/metrics/userdata/")) return "{\"UserDataList\":[{\"User\":{\"Id\":\"u1\"},\"Status\":{\"StatusName\":\"Available\",\"StatusStartTimestamp\":" + ago + "},\"Contacts\":[{\"ContactId\":\"c-live\",\"Channel\":\"VOICE\",\"InitiationMethod\":\"INBOUND\",\"AgentContactState\":\"CONNECTED\",\"StateStartTimestamp\":" + ago + ",\"Queue\":{\"Id\":\"q1\"}}]},{\"User\":{\"Id\":\"u2\"},\"Status\":{\"StatusName\":\"휴식\",\"StatusStartTimestamp\":" + ago + "}}]}";
        if (path.startsWith("/contact/monitor")) { MONITOR.add(in); return "{\"ContactId\":\"c-live\"}"; }
        throw new IllegalStateException("모르는 호출: " + path + " " + target);
    }

    @Autowired ObjectMapper om; @Autowired JdbcTemplate db; @Autowired QueryService query; @LocalServerPort int port; private final java.net.http.HttpClient http = java.net.http.HttpClient.newBuilder().cookieHandler(new java.net.CookieManager()).build();
    private final LocalDateTime base = LocalDateTime.now(SimSource.KST).minusDays(1).toLocalDate().atTime(10, 0);
    private static String iso(LocalDateTime t) { return t.atZone(SimSource.KST).toInstant().toString(); }

    /** wait 초 기다린 인바운드. talk 가 -1 이면 대기 중 포기 */
    private void inbound(String id, int minute, String phone, String queue, String agent, int wait, int talk, String extra) {
        LocalDateTime in = base.plusMinutes(minute), enq = in.plusSeconds(20), end = enq.plusSeconds(wait + Math.max(talk, 0));
        STREAM.add("{\"ContactId\":\"" + id + "\",\"Channel\":\"VOICE\",\"InitiationMethod\":\"INBOUND\",\"InitiationTimestamp\":\"" + iso(in) + "\",\"ConnectedToSystemTimestamp\":\"" + iso(in) + "\",\"DisconnectTimestamp\":\"" + iso(end) + "\",\"LastUpdateTimestamp\":\"" + iso(end) + "\",\"DisconnectReason\":\"CUSTOMER_DISCONNECT\","
            + "\"CustomerEndpoint\":{\"Address\":\"" + phone + "\",\"Type\":\"TELEPHONE_NUMBER\"},\"SystemEndpoint\":{\"Address\":\"+8215880000\"},\"Attributes\":{\"consultType\":\"배송 문의\",\"ivrStage\":\"메뉴 선택\"},\"Queue\":{\"ARN\":\"" + ARN + "queue/" + queue + "\",\"EnqueueTimestamp\":\"" + iso(enq) + "\",\"DequeueTimestamp\":\"" + iso(enq.plusSeconds(wait)) + "\"},"
            + (talk < 0 ? "\"Agent\":null" : "\"Agent\":{\"ARN\":\"" + ARN + "agent/" + agent + "\",\"ConnectedToAgentTimestamp\":\"" + iso(enq.plusSeconds(wait)) + "\",\"AgentInteractionDuration\":" + talk + ",\"CustomerHoldDuration\":5,\"AfterContactWorkDuration\":30}") + extra + "}");
    }
    private JsonNode call(String m, String path, String body, int status) throws Exception {
        var r = http.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://localhost:" + port + "/api/cc" + path)).header("Content-Type", "application/json").method(m, body == null ? java.net.http.HttpRequest.BodyPublishers.noBody() : java.net.http.HttpRequest.BodyPublishers.ofString(body)).build(), java.net.http.HttpResponse.BodyHandlers.ofString());
        assertEquals(status, r.statusCode(), path + " " + r.body()); return om.readTree(r.body());
    }
    private void until(Callable<Boolean> c) throws Exception { long end = System.currentTimeMillis() + 15000; while (!c.call()) { if (System.currentTimeMillis() > end) fail("시간 안에 끝나지 않음"); Thread.sleep(50); } }

    @Test void a_목록과_실시간_값() throws Exception {
        until(() -> call("GET", "/boot", null, 200).get("ready").asBoolean()); JsonNode b = call("GET", "/boot", null, 200);
        assertEquals(2, b.get("queues").size(), "이름 없는 상담사 개인 큐는 뺀다"); assertEquals("김하린", b.at("/agents/0/name").asString()); assertEquals("1팀", b.at("/agents/0/team").asString());
        JsonNode l = call("GET", "/live", null, 200); assertFalse(l.at("/clock/simulated").asBoolean()); assertEquals(3, l.at("/queues/0/now/waiting").asInt()); assertEquals(41, l.at("/queues/0/now/oldestSec").asInt());
        Map<String, String> st = new HashMap<>(); l.get("agents").forEach(a -> st.put(a.get("id").asString(), a.at("/now/state").asString())); assertEquals(Map.of("u1", "ON_CONTACT", "u2", "BREAK", "u3", "OFFLINE"), st);
        until(() -> db.queryForObject("select coalesce(sum(seconds),0) from cc_agent_time where agent_id='u2' and state='BREAK'", Integer.class) > 0);
    }
    @Test void b_상담_기록이_고객사_산식으로_통계가_된다() throws Exception {
        inbound("c1", 0, "+821011112222", "q1", "u1", 10, 100, ",\"QualityMetrics\":{\"Agent\":{\"Audio\":{\"QualityScore\":3.2,\"PotentialQualityIssues\":[\"HighPacketLoss\"]}}}");
        inbound("c2", 5, "+821033334444", "q1", "u1", 45, 200, ""); inbound("c3", 10, "+821055556666", "q1", null, 20, -1, ""); inbound("c4", 15, "+821077778888", "q1", null, 50, -1, "");
        inbound("c5", 90, "+821011112222", "q2", "u2", 5, 60, "");                          // c1 고객이 90분 뒤 다시 전화
        inbound("c1", 0, "+821011112222", "q1", "u1", 10, 100, "");                           // 같은 기록이 한 번 더 옴
        STREAM.add("깨진 기록"); STREAM.add("{\"ContactId\":\"chat\",\"Channel\":\"CHAT\"}");
        LocalDateTime o = base.plusMinutes(30); STREAM.add("{\"ContactId\":\"o1\",\"Channel\":\"VOICE\",\"InitiationMethod\":\"OUTBOUND\",\"InitiationTimestamp\":\"" + iso(o) + "\",\"DisconnectTimestamp\":\"" + iso(o.plusSeconds(9)) + "\",\"DisconnectReason\":\"TELECOM_BUSY\",\"CustomerEndpoint\":{\"Address\":\"+821099990000\"}}");
        until(() -> db.queryForObject("select count(*) from cc_contact", Integer.class) == 6);
        String q = "{\"from\":\"" + base.toLocalDate() + "\",\"to\":\"" + base.toLocalDate() + "\",\"dims\":[%s],\"metrics\":[\"offered\",\"answered\",\"abandoned\",\"sl\",\"asa\",\"fcr\",\"aht\",\"waitMax\"],\"filters\":{}%s}";
        JsonNode t = call("POST", "/query", q.formatted("\"queue\"", ""), 200), v = t.at("/rows/0/values"); assertEquals("주문", t.at("/rows/0/labels/0").asString());
        // SL = 30초 안 응답 1 ÷ (응답 2 + 30초 넘긴 포기 1). 20초 만에 끊은 포기는 분모에서 빠진다
        assertEquals(4, v.get(0).asDouble()); assertEquals(100.0 / 3, v.get(3).asDouble(), 1e-6); assertEquals(27.5, v.get(4).asDouble()); assertEquals(50, v.get(5).asDouble()); assertEquals((100 + 200 + 10 + 60) / 2.0, v.get(6).asDouble()); assertEquals(50, v.get(7).asDouble());
        assertEquals(5, t.at("/totals/0").asDouble()); assertEquals(50, t.at("/totals/7").asDouble(), "최장 대기는 더하지 않고 큰 값");
        assertEquals(100, call("POST", "/query", q.formatted("\"queue\"", ",\"slSec\":60,\"reHours\":1"), 200).at("/rows/0/values/3").asDouble()); assertEquals(100, call("POST", "/query", q.formatted("\"queue\"", ",\"reHours\":1"), 200).at("/rows/0/values/5").asDouble());
        assertEquals("BUSY", db.queryForObject("select outcome from cc_contact where contact_id='o1'", String.class)); assertEquals("010-****-2222", db.queryForObject("select customer_disp from cc_contact where contact_id='c1'", String.class));
        assertEquals(0, db.queryForObject("select count(*) from cc_contact where customer_key like '%1111%' or customer_key like '+%'", Integer.class), "번호 원문은 남기지 않는다");
    }
    @Test void c_도급센터_계정은_자기_센터만_본다() throws Exception {
        db.update("update cc_account set center_id='g3' where id='partner'"); call("POST", "/login", "{\"id\":\"partner\"}", 200);
        String range = "\"from\":\"" + base.toLocalDate() + "\",\"to\":\"" + base.toLocalDate() + "\"";
        assertEquals(1, call("POST", "/query", "{" + range + ",\"dims\":[],\"metrics\":[\"offered\"],\"filters\":{\"center\":[\"g1\"]}}", 200).at("/totals/0").asDouble(), "화면이 다른 센터를 보내도 서버가 자기 센터로 바꾼다");
        assertEquals(1, call("POST", "/contacts", "{" + range + ",\"centers\":[\"g3\"]}", 200).get("total").asInt()); call("GET", "/contacts/c1", null, 404); call("GET", "/status", null, 403); call("PUT", "/rules/1", "{}", 403);
        assertEquals(1, call("GET", "/live", null, 200).get("queues").size()); call("POST", "/monitor", "{\"agentId\":\"u1\",\"contactId\":\"c-live\"}", 403);
        call("POST", "/login", "{\"id\":\"biz\"}", 200); call("GET", "/live", null, 403); call("GET", "/alarms?from=2026-01-01&to=2026-01-02", null, 403);
    }
    @Test void d_감청과_장애_경보() throws Exception {
        call("POST", "/login", "{\"id\":\"admin\"}", 200); assertFalse(call("POST", "/monitor", "{\"agentId\":\"u1\",\"contactId\":\"c-live\"}", 200).get("ok").asBoolean()); assertTrue(MONITOR.isEmpty());
        db.update("update cc_account set connect_user_id='mgr' where id='admin'"); call("POST", "/login", "{\"id\":\"admin\"}", 200); assertTrue(call("POST", "/monitor", "{\"agentId\":\"u1\",\"contactId\":\"c-live\"}", 200).get("ok").asBoolean());
        JsonNode sent = om.readTree(MONITOR.getFirst()); assertEquals("mgr", sent.get("UserId").asString()); assertEquals("c-live", sent.get("ContactId").asString());
        call("POST", "/hooks/health", "{\"component\":\"REC\",\"status\":\"CRIT\",\"note\":\"저장 실패\"}", 400 + 3);
        var r = http.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://localhost:" + port + "/api/cc/hooks/health")).header("Content-Type", "application/json").header("X-Hook-Key", "hook").POST(java.net.http.HttpRequest.BodyPublishers.ofString("{\"component\":\"REC\",\"status\":\"CRIT\",\"note\":\"저장 실패\"}")).build(), java.net.http.HttpResponse.BodyHandlers.ofString()); assertEquals(200, r.statusCode(), r.body());
        until(() -> { for (JsonNode h : call("GET", "/live", null, 200).get("health")) if (h.get("component").asString().equals("REC")) return h.get("status").asString().equals("CRIT"); return false; });
    }
    @Test void e_보고서는_만든_사람만_고친다() throws Exception {
        call("POST", "/login", "{\"id\":\"admin\"}", 200); int priv = call("POST", "/reports", "{\"name\":\"나만\",\"share\":\"PRIVATE\",\"spec\":{\"rows\":[]}}", 200).get("id").asInt(), all = call("POST", "/reports", "{\"name\":\"모두\",\"share\":\"ALL\",\"spec\":{\"rows\":[]}}", 200).get("id").asInt();
        call("POST", "/login", "{\"id\":\"biz\"}", 200); JsonNode l = call("GET", "/reports", null, 200); assertEquals(1, l.size()); assertEquals(all, l.at("/0/id").asInt());
        call("POST", "/reports", "{\"id\":" + all + ",\"name\":\"바꿈\",\"share\":\"ALL\",\"spec\":{}}", 403); call("DELETE", "/reports/" + priv, null, 403);
    }
    @Test void f_인력_운영은_데이터_레이크와_휴가_API로_나온다() throws Exception {
        call("POST", "/login", "{\"id\":\"admin\"}", 200); LocalDate d = LocalDate.now(SimSource.KST), m = d.plusDays(1); String day = "?from=" + d + "&to=" + d;
        JsonNode s = call("GET", "/wfm/setup", null, 200); assertEquals(2, s.get("demandGroups").size(), "지워진 묶음은 뺀다"); JsonNode g = s.at("/demandGroups/0"); assertEquals("d1", g.get("id").asString()); assertEquals("주문 묶음", g.get("name").asString(), "가장 새 버전의 이름"); assertEquals("q1", g.at("/queueIds/0").asString()); assertEquals(80, g.get("goalServiceLevelPercentage").asDouble()); assertEquals(30, g.get("goalServiceLevelSeconds").asInt());
        assertEquals("HIGH", s.at("/staff/0/demandGroups/0/priority").asString()); assertEquals("김하린", s.at("/staffingGroups/0/supervisors/0").asString()); assertEquals(List.of("1주", "2주"), List.of(s.at("/rotations/0/steps/0/duration").asString(), s.at("/rotations/0/steps/1/duration").asString()));
        JsonNode f = call("GET", "/wfm/forecast" + day, null, 200); assertEquals(1, f.size(), "게시한 예측만, 오늘 것만"); assertEquals(d + "T09:00:00", f.at("/0/at").asString(), "UTC 를 한국 시간으로"); assertEquals(12, f.at("/0/contactVolume").asDouble()); assertEquals(15, f.at("/0/contactVolumeOverride").asDouble());
        JsonNode x = call("GET", "/wfm/metrics" + day, null, 200); assertEquals(1, x.size()); assertEquals(5, x.at("/0/requiredWithShrinkage").asDouble()); assertEquals(4, x.at("/0/scheduled").asDouble()); assertEquals(71.5, x.at("/0/serviceLevel").asDouble(), "서비스레벨은 채널별 행에서");
        JsonNode w = call("GET", "/wfm/shifts" + day, null, 200); assertEquals(1, w.size()); assertEquals(d + "T18:00:00", w.at("/0/end").asString()); assertEquals(2, w.at("/0/activities").size(), "근무와 같은 버전의 활동만"); assertEquals("a-meal", w.at("/0/activities/1/activityId").asString());
        assertEquals(1, call("GET", "/wfm/intraday", null, 200).size()); assertEquals(1, call("GET", "/wfm/longterm", null, 200).size()); assertEquals(3000, call("GET", "/wfm/adherence", null, 200).at("/0/adherentSec").asInt());
        assertTrue(FakeLake.SQL.stream().allMatch(q -> q.contains("instance_id like '%i-1%'")));

        String off = "/wfm/timeoffs?from=" + d + "&to=" + m; JsonNode l = call("GET", off, null, 200); assertEquals(1, l.get("rows").size()); assertEquals("AWAITING_APPROVAL", l.at("/rows/0/status").asString()); assertEquals(40, l.at("/balances/0/remainingHours").asDouble());
        JsonNode stuck = call("POST", "/wfm/timeoffs/u1/t1/approve", "{\"description\":\"\",\"override\":false}", 200); assertEquals("AWAITING_APPROVAL", stuck.get("status").asString()); assertEquals("INSUFFICIENT_USER_TIME_OFF_BALANCE", stuck.at("/issues/0/code").asString(), "규칙에 걸리면 이유가 온다");
        assertEquals("APPROVED", call("POST", "/wfm/timeoffs/u1/t1/approve", "{\"description\":\"확인\",\"override\":true}", 200).get("status").asString()); assertTrue(FakeLake.BODY.getLast().contains("OVERRIDE"));
        l = call("GET", off, null, 200); assertEquals("APPROVED", l.at("/rows/0/status").asString(), "데이터 레이크보다 새로운 처리 결과를 먼저 보여 준다"); assertEquals(8, l.at("/rows/0/hours").asDouble());
        JsonNode n = call("POST", "/wfm/timeoffs", "{\"agentId\":\"u2\",\"activityId\":\"a-off\",\"start\":\"" + m + "T00:00:00\",\"end\":\"" + m.plusDays(1) + "T00:00:00\",\"description\":\"\",\"approve\":false,\"override\":false}", 200); assertEquals("t2", n.get("id").asString()); assertEquals(m + "T00:00:00", n.get("start").asString());
        call("POST", "/wfm/timeoffs", "{\"agentId\":\"없음\",\"activityId\":\"a-off\",\"start\":\"" + m + "T00:00:00\",\"end\":\"" + m.plusDays(1) + "T00:00:00\"}", 403);
        call("PUT", "/wfm/balances/u1/a-off", "{\"hours\":12.5}", 200); assertEquals(750, om.readTree(FakeLake.BODY.getLast()).at("/Balance/Value").asInt(), "분으로 보낸다");
        JsonNode feeds = call("GET", "/wfm/feeds", null, 200); assertFalse(feeds.get("simulated").asBoolean()); assertEquals("https://sso.example/connect", feeds.get("accessUrl").asString()); Map<String, String> st = new HashMap<>(); feeds.get("rows").forEach(r -> st.put(r.get("name").asString(), r.get("state").asString())); assertEquals("OK", st.get("short_term_forecasts")); assertEquals("OK", st.get("PutTimeOffBalance"));
        FakeLake.broken = true; call("POST", "/wfm/refresh", "{}", 200); assertTrue(call("GET", "/wfm/forecast" + day, null, 503).get("message").asString().length() > 5); FakeLake.broken = false;
        call("POST", "/login", "{\"id\":\"partner\"}", 200); assertEquals(1, call("GET", "/wfm/setup", null, 200).get("staff").size(), "센터 계정은 자기 상담사만"); call("POST", "/wfm/timeoffs/u1/t1/cancel", "{}", 403); call("POST", "/login", "{\"id\":\"biz\"}", 200); call("GET", "/wfm/setup", null, 403);
    }
}
