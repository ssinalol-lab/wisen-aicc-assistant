package com.gsn.wisen.ipcc;

import static org.junit.jupiter.api.Assertions.*;

import java.net.*;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 임시 데이터로 도는 인력 운영: 권한, 센터 범위, 휴가 규칙, 과거 콜량 파일, 인원 계산 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {"cc.sim.months=0", "spring.datasource.url=jdbc:h2:mem:wfm;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"})
class WfmTest {
    @Autowired ObjectMapper om; @LocalServerPort int port; private int code;
    private HttpClient as(String id) throws Exception { var h = HttpClient.newBuilder().cookieHandler(new CookieManager()).build(); raw(h, "POST", "/login", "{\"id\":\"" + id + "\"}"); assertEquals(200, code); return h; }
    private String raw(HttpClient h, String m, String p, String body) throws Exception {
        var r = h.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/cc" + p)).header("Content-Type", "application/json").method(m, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString()); code = r.statusCode(); return r.body();
    }
    private JsonNode call(HttpClient h, String m, String p, String body) throws Exception { return om.readTree(raw(h, m, "/wfm" + p, body)); }
    private static List<JsonNode> list(JsonNode n) { return StreamSupport.stream(n.spliterator(), false).toList(); }

    @Test void erlangMatchesKnownValues() {
        // 30분 100건, 180초, 20초 안 80% → 부하 10얼랑, 14명 (널리 쓰는 Erlang C 표의 값)
        assertEquals(14, Erlang.required(100, 180, 1800, 80, 20)); Double[] s = Erlang.service(100, 180, 1800, 14, 20); assertEquals(88.8, s[0], .1); assertEquals(7.8, s[1], .1);
        assertEquals(0, Erlang.required(0, 180, 900, 80, 20)); assertNull(Erlang.service(100, 180, 1800, 9, 20)[1], "부하보다 적으면 대기가 끝없이 는다"); double mid = Erlang.service(100, 180, 1800, 14.5, 20)[0]; assertTrue(mid > s[0] && mid < Erlang.service(100, 180, 1800, 15, 20)[0]);
    }
    @Test void centerAccountSeesOnlyItsPeople() throws Exception {
        var a = as("admin"); var p = as("partner"); JsonNode all = call(a, "GET", "/setup", null), mine = call(p, "GET", "/setup", null); assertTrue(mine.get("staff").size() > 0 && mine.get("staff").size() < all.get("staff").size());
        Set<String> ids = new HashSet<>(); list(mine.get("staff")).forEach(x -> ids.add(x.get("agentId").asString())); String day = "?from=" + mine.get("from").asString() + "&to=" + mine.get("from").asString(); assertTrue(list(call(p, "GET", "/shifts" + day, null)).stream().allMatch(x -> ids.contains(x.get("agentId").asString())));
        String other = list(all.get("staff")).stream().map(x -> x.get("agentId").asString()).filter(x -> !ids.contains(x)).findFirst().orElseThrow(); call(p, "PUT", "/balances/" + other + "/ac-annual", "{\"hours\":1}"); assertEquals(403, code);
        call(as("biz"), "GET", "/setup", null); assertEquals(403, code); call(a, "GET", "/shifts?from=2026-01-01&to=2026-12-31", null); assertEquals(400, code);
    }
    @Test void timeOffFollowsRulesUnlessOverridden() throws Exception {
        var a = as("admin"); JsonNode s = call(a, "GET", "/setup", null); String who = s.at("/staff/5/agentId").asString(); LocalDate d = LocalDate.parse(om.readTree(raw(a, "GET", "/boot", null)).get("today").asString()).plusDays(7); while (!DaySimulator.workday(d)) d = d.plusDays(1);
        String q = "/timeoffs?from=" + d + "&to=" + d; for (JsonNode t : list(call(a, "GET", q, null).get("rows"))) if (t.get("agentId").asString().equals(who)) { call(a, "POST", "/timeoffs/" + who + "/" + t.get("id").asString() + "/" + (t.get("status").asString().equals("APPROVED") ? "cancel" : "reject"), "{}"); assertEquals(200, code); }
        call(a, "PUT", "/balances/" + who + "/ac-annual", "{\"hours\":0}"); assertEquals(200, code); String body = "{\"agentId\":\"" + who + "\",\"activityId\":\"ac-annual\",\"start\":\"" + d + "T00:00:00\",\"end\":\"" + d.plusDays(1) + "T00:00:00\",\"description\":\"\",\"approve\":%s,\"override\":%s}";
        call(a, "POST", "/timeoffs", body.formatted("true", "false")); assertEquals(400, code); JsonNode ok = call(a, "POST", "/timeoffs", body.formatted("true", "true")); assertEquals(200, code); assertEquals("APPROVED", ok.get("status").asString()); assertEquals(8, ok.get("hours").asDouble());
        String id = ok.get("id").asString(); call(a, "POST", "/timeoffs/" + who + "/" + id + "/approve", "{}"); assertEquals(400, code); assertEquals("CANCELLED", call(a, "POST", "/timeoffs/" + who + "/" + id + "/cancel", "{}").get("status").asString()); assertTrue(raw(a, "GET", "/status", null).contains("휴가 취소"));
        call(a, "POST", "/timeoffs", body.formatted("false", "false").replace(d + "T00", "2020-01-02T00")); assertEquals(400, code);
    }
    @Test void historyFileHasTheImportHeader() throws Exception {
        var a = as("admin"); LocalDate t = LocalDate.parse(om.readTree(raw(a, "GET", "/boot", null)).get("today").asString()), y = t.minusDays(1); while (!DaySimulator.workday(y)) y = y.minusDays(1);
        String[] l = raw(a, "POST", "/wfm/history", "{\"from\":\"" + y + "\",\"to\":\"" + y + "\",\"interval\":\"15mins\"}").split("\r\n"); assertEquals(200, code); assertEquals("QueueName,QueueId,ChannelType,TimeStamp,IntervalDuration,IncomingContactVolume,AverageHandleTime,ContactsHandled", l[0]);
        if (l.length > 1) assertTrue(l[1].matches("[^,]+,Q\\d\\d,VOICE,\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:00Z,15mins,\\d+,\\d+,\\d+"), l[1]); raw(a, "POST", "/wfm/history", "{\"from\":\"" + y + "\",\"to\":\"" + y + "\",\"interval\":\"x\"}"); assertEquals(400, code);
    }
}
