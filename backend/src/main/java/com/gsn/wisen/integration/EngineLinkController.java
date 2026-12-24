package com.gsn.wisen.integration;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.integration.ai.AiApi;
import com.gsn.wisen.integration.ai.LocalAiEngine;
import com.gsn.wisen.integration.ai.PocEngine;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;

/**
 * 통합 어드민 > 시스템 > 엔진 연동 설정. POC 연동 서버(상담 분석 API v1)의 주소·API Key·기능별 사용 여부를 저장하고 연결을 시험한다.
 * 권한: sys (관리자). 키는 응답에 끝 4자리만 돌려준다.
 */
@RestController
@Tag(name = "엔진 연동 설정")
public class EngineLinkController {
    private final LinkSettings link; private final Accounts acc; private final Audit audit; private final ObjectMapper json; private final LocalAiEngine local; private final SearchEngine engine; private final com.gsn.wisen.integration.ai.AiEngines ai;
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).proxy(java.net.ProxySelector.getDefault()).connectTimeout(Duration.ofSeconds(5)).build();

    public EngineLinkController(LinkSettings link, Accounts acc, Audit audit, ObjectMapper json, LocalAiEngine local, SearchEngine engine, com.gsn.wisen.integration.ai.AiEngines ai) {
        this.ai = ai; this.link = link; this.acc = acc; this.audit = audit; this.json = json; this.local = local; this.engine = engine;
    }

    @Operation(summary = "엔진 연동 설정 조회", description = "POC 연동 서버 주소, API Key 등록 여부(끝 4자리), STT·분류·요약 사용 여부, AI QA 채점 서버(AutoQA) 주소·사용·시간 제한. 권한: sys")
    @GetMapping("/api/v1/admin/engine-link")
    public Map<String, Object> get() {
        acc.require("sys");
        Map<String, Object> m = new LinkedHashMap<>(link.view());
        // WiseN AI 엔진(분류·추천·답변·요약·AI QA)이 연결돼 있으면 화면이 실제 경로를 보여 주도록 함께 내려준다
        Map<String, Object> a = new LinkedHashMap<>(); a.put("remote", ai.remote()); a.put("baseUrl", ai.remote() ? ai.config().baseUrl() : "");
        if (ai.remote()) { var h = ai.health(); a.put("llm", h.llm()); a.put("index", h.index()); a.put("model", h.model() == null ? "" : h.model()); a.put("kmsCount", h.kms_count()); }
        a.put("qaRemote", ai.qaRemote()); m.put("ai", a);
        return m;
    }

    @Operation(summary = "엔진 연동 설정 저장", description = "저장하면 바로 적용된다 (재시작 불필요). apiKey 를 빼면 기존 키 유지, 빈 문자열이면 삭제. qaBaseUrl·qa·qaMs 로 AutoQA 설정. 권한: sys")
    @PutMapping("/api/v1/admin/engine-link")
    public Map<String, Object> save(@RequestBody LinkSettings.Input in) {
        var me = acc.require("sys");
        List<String> ch;
        try { ch = link.save(in, me.id()); } catch (IllegalArgumentException e) { throw ApiException.bad(e.getMessage()); }
        if (!ch.isEmpty()) audit.log(me.id(), "sys", "엔진 연동 설정 변경: " + String.join(", ", ch));
        Map<String, Object> m = new LinkedHashMap<>(link.view()); m.put("changed", ch); return m;
    }

    public record TestInput(String baseUrl, String apiKey, Boolean summarize, Boolean stt) {}

    @Operation(summary = "POC 연동 서버 연결 시험", description = "저장 전 값으로도 시험할 수 있다 (apiKey 를 비우면 저장된 키). /health → /v1/types(인증·유형 코드 대조) → /v1/classify → /v1/summarize(선택) → WS /v1/stt start·ready·end·done(선택). 권한: sys")
    @PostMapping("/api/v1/admin/engine-link/test")
    public Map<String, Object> test(@RequestBody(required = false) TestInput in) {
        acc.require("sys");
        var saved = link.poc();
        String url = in != null && in.baseUrl() != null && !in.baseUrl().isBlank() ? in.baseUrl().trim() : saved.baseUrl();
        String key = in != null && in.apiKey() != null && !in.apiKey().isBlank() ? in.apiKey().trim() : saved.apiKey();
        var p = saved.withKey(url, key);
        List<Map<String, Object>> steps = new ArrayList<>();
        if (url == null || url.isBlank()) throw ApiException.bad("서버 주소를 넣으세요");
        PocEngine e = new PocEngine(p, json, local);

        step(steps, "서버 확인 GET /health", () -> { JsonNode h = e.health(); return "status=" + h.path("status").asText("?"); });
        if (key == null || key.isBlank()) { steps.add(Map.of("name", "인증 확인", "ok", false, "ms", 0, "detail", "API Key 가 없습니다")); return result(p, steps); }
        boolean auth = step(steps, "인증·유형표 GET /v1/types", () -> {
            JsonNode t = e.types(); int n = 0, same = 0; List<String> miss = new ArrayList<>();
            for (JsonNode x : t) { n++; String c = x.path("small").path("code").asText(); if (engine.type(c) != null) same++; else if (miss.size() < 5) miss.add(c + " " + x.path("small").path("name").asText()); }
            return n + "건 · 우리 상담유형표와 코드 일치 " + same + "건" + (miss.isEmpty() ? "" : " · 없는 코드 예: " + String.join(", ", miss));
        });
        if (!auth) return result(p, steps);
        step(steps, "분류 POST /v1/classify", () -> {
            JsonNode r = e.classify("주문한 상품이 아직도 안 왔어요", 2); JsonNode b = r.path("best");
            return "matched=" + r.path("matched").asBoolean() + " · 1순위 " + b.path("large").path("name").asText() + " > " + b.path("mid").path("name").asText() + " > " + b.path("small").path("name").asText()
                    + " (" + b.path("small").path("code").asText() + ", " + b.path("score").asDouble() + ") · 후보 " + r.path("candidates").size() + "개 · 기준 " + r.path("threshold").asDouble();
        });
        if (in == null || !Boolean.FALSE.equals(in.summarize())) step(steps, "요약 POST /v1/summarize", () -> {
            JsonNode r = e.summarize(List.of(
                    Map.of("speaker", "agent", "text", "안녕하세요 이지웰 고객센터입니다 무엇을 도와드릴까요"),
                    Map.of("speaker", "customer", "text", "지난주에 주문한 운동화가 아직도 안 와요"),
                    Map.of("speaker", "agent", "text", "확인해 보겠습니다. 택배사 사정으로 지연되고 있네요. 내일까지 도착하도록 하겠습니다"),
                    Map.of("speaker", "customer", "text", "내일도 안 오면 그냥 취소할게요")));
            return "전체: " + r.path("overall_summary").asText("(없음)");
        });
        if (in == null || !Boolean.FALSE.equals(in.stt())) step(steps, "실시간 STT WS /v1/stt", () -> wsProbe(p));
        return result(p, steps);
    }

    @Operation(summary = "Amazon Transcribe 연결 시험", description = "서버 환경 변수의 AWS 키로 SigV4 서명 주소를 만들어 실시간 인식(WebSocket)에 접속, 무음 1초를 보내고 닫힘까지 확인. 키는 화면·응답에 내보내지 않음. 권한: sys")
    @PostMapping("/api/v1/admin/engine-link/transcribe-test")
    public Map<String, Object> transcribeTest() {
        acc.require("sys");
        var c = link.aws();
        List<Map<String, Object>> steps = new ArrayList<>();
        step(steps, "AWS 키 확인 (서버 환경 변수)", () -> { if (!c.keys()) throw new IllegalStateException("AWS_ACCESS_KEY_ID · AWS_SECRET_ACCESS_KEY 가 없습니다. deploy/bmt/.env 에 넣고 app 을 다시 띄우세요"); return "키 " + c.keyHint() + (c.sessionToken() != null && !c.sessionToken().isBlank() ? " · 세션 토큰 있음" : ""); });
        if (c.keys()) step(steps, "실시간 인식 접속 " + c.region() + " · " + c.language(), () -> com.gsn.wisen.integration.stt.TranscribeSession.probe(c, http));
        Map<String, Object> m = new LinkedHashMap<>(); m.put("region", c.region()); m.put("ok", steps.stream().allMatch(x -> Boolean.TRUE.equals(x.get("ok")))); m.put("steps", steps);
        return m;
    }

    public record QaTestInput(String baseUrl) {}

    @Operation(summary = "AI QA 채점 서버(AutoQA) 연결 시험", description = "GET /health → POST /qa/score(짧은 예시 통화, 첫인사 항목 1개). baseUrl 을 비우면 저장된 주소. 사내망 http://호스트:36063 형식. 권한: sys")
    @PostMapping("/api/v1/admin/engine-link/qa-test")
    public Map<String, Object> qaTest(@RequestBody(required = false) QaTestInput in) {
        acc.require("sys");
        String url = in != null && in.baseUrl() != null && !in.baseUrl().isBlank() ? in.baseUrl().trim() : link.qa().base();
        if (url == null || url.isBlank()) throw ApiException.bad("AutoQA 주소를 넣으세요");
        String base = url.replaceAll("/+$", "");
        List<Map<String, Object>> steps = new ArrayList<>();
        boolean up = step(steps, "서버 확인 GET /health", () -> {
            var r = http.send(java.net.http.HttpRequest.newBuilder(URI.create(base + "/health")).timeout(Duration.ofSeconds(5)).GET().build(), java.net.http.HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() >= 400) throw new IllegalStateException("HTTP " + r.statusCode());
            JsonNode h = json.readTree(r.body()); return "status=" + h.path("status").asText("?") + (h.has("llm") ? " · llm=" + h.path("llm").asText() : "");
        });
        if (up) step(steps, "채점 POST /qa/score", () -> {
            Map<String, Object> body = Map.of("conversation_id", "wisen-link-test",
                    "history", List.of(Map.of("agent", "감사합니다. 이지웰 고객센터 상담사 김하늘입니다. 무엇을 도와드릴까요?"), Map.of("customer", "주문한 상품이 아직 안 왔어요"), Map.of("agent", "불편을 드려 죄송합니다. 바로 확인해 드리겠습니다.")),
                    "rubric", Map.of("id", "link-test", "version", 1, "items", List.of(Map.of("id", "greet", "area", "맞이인사", "name", "첫인사 (인사·소속·이름)", "weight", 10, "method", "kw_all", "scope", "first", "scope_count", 1,
                            "keywords", "감사합니다|안녕하세요\n이지웰|고객센터\n상담사", "tip", "밝은 인사와 소속·이름을 함께 전합니다.", "critical", false))),
                    "kms_refs", List.of(), "rule_scores", List.of());
            var r = http.send(java.net.http.HttpRequest.newBuilder(URI.create(base + "/qa/score")).timeout(Duration.ofSeconds(Math.max(5, link.qa().timeoutMs() / 1000)))
                    .header("Content-Type", "application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(), java.net.http.HttpResponse.BodyHandlers.ofString());
            if (r.statusCode() >= 400) throw new IllegalStateException("HTTP " + r.statusCode() + " · " + r.body().substring(0, Math.min(200, r.body().length())));
            JsonNode j = json.readTree(r.body()); JsonNode it = j.path("items").path(0);
            return "status=" + j.path("status").asText() + " · total " + j.path("total").asDouble() + " · 첫인사 " + it.path("score").asText("null") + "점 (" + it.path("reason").asText("") + ") · " + j.path("elapsed_ms").asLong() + "ms";
        });
        Map<String, Object> m = new LinkedHashMap<>(); m.put("baseUrl", base); m.put("ok", steps.stream().allMatch(x -> Boolean.TRUE.equals(x.get("ok")))); m.put("steps", steps);
        return m;
    }

    private Map<String, Object> result(LinkSettings.Poc p, List<Map<String, Object>> steps) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("baseUrl", p.base()); m.put("wsUrl", p.wsUrl()); m.put("ok", steps.stream().allMatch(x -> Boolean.TRUE.equals(x.get("ok")))); m.put("steps", steps);
        return m;
    }

    interface Probe { String run() throws Exception; }

    private static boolean step(List<Map<String, Object>> out, String name, Probe f) {
        long t0 = System.currentTimeMillis(); Map<String, Object> m = new LinkedHashMap<>(); m.put("name", name);
        try { m.put("detail", f.run()); m.put("ok", true); }
        catch (AiApi.EngineError e) { m.put("ok", false); m.put("detail", "HTTP " + e.http + " " + e.code + " · " + e.getMessage()); }
        catch (Exception e) { m.put("ok", false); m.put("detail", root(e)); }
        m.put("ms", System.currentTimeMillis() - t0); out.add(m);
        return Boolean.TRUE.equals(m.get("ok"));
    }

    /** start → ready → 무음 1초(100ms × 10) → end → done. */
    private String wsProbe(LinkSettings.Poc p) throws Exception {
        var ready = new CompletableFuture<Long>(); var done = new CompletableFuture<String>(); long t0 = System.currentTimeMillis();
        StringBuilder buf = new StringBuilder();
        WebSocket.Listener l = new WebSocket.Listener() {
            @Override public CompletionStage<?> onText(WebSocket w, CharSequence d, boolean last) {
                buf.append(d);
                if (last) {
                    try {
                        JsonNode m = json.readTree(buf.toString()); buf.setLength(0);
                        switch (m.path("type").asText()) {
                            case "ready" -> ready.complete(System.currentTimeMillis() - t0);
                            case "done" -> done.complete("done (구간 " + m.path("segments").size() + ", 길이 " + m.path("duration").asDouble() + "초)");
                            case "error" -> { String x = "error: " + m.path("message").asText(); ready.completeExceptionally(new IllegalStateException(x)); done.completeExceptionally(new IllegalStateException(x)); }
                            default -> {}
                        }
                    } catch (Exception ignored) { buf.setLength(0); }
                }
                w.request(1); return null;
            }
            @Override public CompletionStage<?> onClose(WebSocket w, int code, String reason) {
                var ex = new IllegalStateException("연결 닫힘 " + code + (code == 1008 ? " (인증 실패·잘못된 파라미터)" : code == 1013 ? " (동시 세션 한도)" : "") + (reason == null || reason.isBlank() ? "" : " " + reason));
                ready.completeExceptionally(ex); if (!done.isDone()) done.completeExceptionally(ex); return null;
            }
            @Override public void onError(WebSocket w, Throwable e) { ready.completeExceptionally(e); done.completeExceptionally(e); }
        };
        WebSocket ws = http.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(5)).header("X-API-Key", p.apiKey().trim()).buildAsync(URI.create(p.wsUrl()), l).get(8, TimeUnit.SECONDS);
        try {
            ws.sendText(json.writeValueAsString(Map.of("type", "start", "sample_rate", 8000, "channels", 2, "lang", "ko", "customer_channel", p.customerChannel(), "key", "wisen-link-test")), true);
            long rd = ready.get(5, TimeUnit.SECONDS);
            byte[] silent = new byte[8000 * 2 * 2 / 10];
            for (int i = 0; i < 10; i++) ws.sendBinary(ByteBuffer.wrap(silent), true).get(3, TimeUnit.SECONDS);
            ws.sendText("{\"type\":\"end\"}", true);
            String d = done.get(15, TimeUnit.SECONDS);
            return "ready " + rd + "ms · 무음 1초 전송 → " + d;
        } finally { try { if (!ws.isOutputClosed()) ws.sendClose(WebSocket.NORMAL_CLOSURE, ""); } catch (Exception ignored) {} }
    }

    private static String root(Throwable e) {
        Throwable t = e; while (t.getCause() != null && t.getCause() != t) t = t.getCause();
        String m = t.getMessage(); String n = t.getClass().getSimpleName();
        if (t instanceof java.util.concurrent.TimeoutException) return "응답 시간 초과";
        if (t instanceof java.net.UnknownHostException) return "주소를 찾지 못했습니다 (DNS·방화벽 확인): " + m;
        if (t instanceof java.net.ConnectException) return "연결 거부·차단 (방화벽·포트 확인): " + (m == null ? n : m);
        if (t instanceof javax.net.ssl.SSLException) return "TLS 오류: " + m;
        return n + (m == null ? "" : ": " + m);
    }
}
