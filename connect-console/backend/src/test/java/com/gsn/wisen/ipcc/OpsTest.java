package com.gsn.wisen.ipcc;

import static org.junit.jupiter.api.Assertions.*;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.*;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 운영 설정·배치·전광판 연결 키의 권한과 값 검사 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {"cc.sim.months=0", "spring.datasource.url=jdbc:h2:mem:ops;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1"})
class OpsTest {
    @Autowired ObjectMapper om; @LocalServerPort int port; private int code;
    private HttpClient client() { return HttpClient.newBuilder().cookieHandler(new CookieManager()).build(); }
    private JsonNode call(HttpClient h, String m, String p, String body, String... head) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/cc" + p)).header("Content-Type", "application/json").method(m, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)); if (head.length > 0) b.headers(head);
        var r = h.send(b.build(), HttpResponse.BodyHandlers.ofString()); code = r.statusCode(); return om.readTree(r.body().isEmpty() ? "{}" : r.body());
    }
    private HttpClient as(String id) throws Exception { var h = client(); call(h, "POST", "/login", "{\"id\":\"" + id + "\"}"); assertEquals(200, code); return h; }

    @Test void queueChangeReachesStatsAndIsAudited() throws Exception {
        var a = as("admin"); var q = call(a, "GET", "/ops/queue", null).get(0); String id = q.get("id").asString(), body = q.toString().replace(q.get("name").asString(), "바뀐 그룹");
        call(a, "POST", "/ops/queue", body); assertEquals(200, code); assertEquals("바뀐 그룹", StreamSupport.stream(call(a, "GET", "/boot", null).get("queues").spliterator(), false).filter(x -> x.get("id").asString().equals(id)).findFirst().orElseThrow().get("name").asString());
        assertTrue(call(a, "GET", "/status", null).get("audit").toString().contains("바뀐 그룹")); call(a, "DELETE", "/ops/queue/" + id, null); assertEquals(400, code);
    }
    @Test void valuesAreChecked() throws Exception {
        var a = as("admin"); call(a, "POST", "/ops/notice", "{\"title\":\"\",\"level\":\"일반\",\"where\":[\"전광판\"]}"); assertEquals(400, code);
        call(a, "POST", "/ops/notice", "{\"title\":\"x\",\"level\":\"없음\",\"where\":[\"전광판\"]}"); assertEquals(400, code); call(a, "POST", "/ops/notice", "{\"title\":\"x\",\"level\":\"일반\",\"where\":[\"전광판\"],\"from\":\"2027-02-01\",\"to\":\"2027-01-01\"}"); assertEquals(400, code);
        var v = call(a, "POST", "/ops/vip", "{\"phone\":\"010-1234-5678\",\"name\":\"홍\",\"grade\":\"기업 담당자\",\"hack\":1}"); assertEquals("010-****-5678", v.get("phone").asString()); assertFalse(v.has("hack"));
        call(a, "POST", "/ops/wall", "{\"name\":\"x\",\"center\":\"\",\"pages\":[{\"id\":\"p\",\"widgets\":[{\"type\":\"script\"}]}]}"); assertEquals(400, code);
    }
    @Test void partnerStaysInItsCenter() throws Exception {
        var p = as("partner"); for (JsonNode d : call(p, "GET", "/ops/agent", null)) assertEquals("PARTNER", d.get("center").asString());
        call(p, "POST", "/ops/route", "{\"name\":\"x\",\"order\":1,\"type\":\"x\"}"); assertEquals(403, code); call(p, "POST", "/ops/notice", "{\"title\":\"x\",\"level\":\"일반\",\"where\":[\"전광판\"],\"center\":\"HQ\"}"); assertEquals(400, code);
        call(p, "DELETE", "/ops/wall/w1", null); assertEquals(403, code); call(p, "GET", "/ops/account", null); assertEquals(403, code); call(p, "GET", "/legacy?from=2024-01-01&to=2024-02-01&by=day", null); assertEquals(403, code);
    }
    @Test void ownAccountCannotLoseAccess() throws Exception {
        var a = as("admin"); var me = StreamSupport.stream(call(a, "GET", "/ops/account", null).spliterator(), false).filter(x -> x.get("id").asString().equals("admin")).findFirst().orElseThrow(); call(a, "POST", "/ops/account", me.toString().replace("\"on\":true", "\"on\":false")); assertEquals(400, code); call(a, "DELETE", "/ops/account/admin", null); assertEquals(400, code);
    }
    @Test void failedBatchCanBeRetriedOnce() throws Exception {
        var a = as("admin"); String id = null; for (JsonNode d : call(a, "GET", "/ops/batchlog", null)) if (d.get("state").asString().equals("실패")) id = d.get("id").asString(); assertNotNull(id);
        call(a, "POST", "/ops/batchlog/" + id + "/retry", "{}"); assertEquals(200, code); call(a, "POST", "/ops/batchlog/" + id + "/retry", "{}"); assertEquals(400, code);
    }
    @Test void wallKeyReadsOnlyItsCenterUntilTurnedOff() throws Exception {
        var a = as("admin"); var k = call(a, "POST", "/ops/wallkey", "{\"name\":\"TV\",\"center\":\"PARTNER\",\"on\":true}"); String key = k.get("key").asString(); assertEquals(48, key.length());
        for (int i = 0; i < 100 && !call(a, "GET", "/boot", null).get("ready").asBoolean(); i++) Thread.sleep(100);
        var api = call(client(), "GET", "/wall-api/metrics", null, "X-Wall-Key", key); assertEquals(200, code); assertTrue(api.toString().contains("waiting")); call(client(), "GET", "/wall-api/metrics", null, "X-Wall-Key", key.replace(key.charAt(0), 'x')); assertEquals(401, code);
        var tv = client(); call(tv, "POST", "/tv", "{\"key\":\"" + key + "\"}"); assertEquals(200, code); for (JsonNode w : call(tv, "GET", "/ops/wall", null)) assertNotEquals("HQ", w.get("center").asString());
        assertEquals(1, call(tv, "GET", "/boot", null).get("accounts").size()); call(tv, "GET", "/ops/wallkey", null); assertEquals(403, code); call(tv, "POST", "/ops/notice", "{\"title\":\"x\"}"); assertEquals(403, code); call(tv, "POST", "/contacts", "{}"); assertEquals(403, code);
        call(a, "POST", "/ops/wallkey", k.toString().replace("\"on\":true", "\"on\":false")); call(tv, "GET", "/ops/wall", null); assertEquals(401, code);
    }
}
