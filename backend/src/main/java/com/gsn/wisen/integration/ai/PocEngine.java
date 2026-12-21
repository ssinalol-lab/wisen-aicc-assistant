package com.gsn.wisen.integration.ai;

import com.gsn.wisen.integration.Http;
import com.gsn.wisen.integration.LinkSettings;
import com.gsn.wisen.integration.ai.AiApi.*;
import org.springframework.http.HttpStatusCode;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.*;

/**
 * POC 연동 서버(상담 분석 API v1) 어댑터. WiseN 엔진 계약(TaRequest·SummaryRequest)을 v1 요청으로 바꾸고, 응답을 계약 형식으로 돌려준다.
 * <pre>
 *  /ta/analyze      ← POST /v1/classify {utterance, top_k}
 *     utterance     마지막 고객 발화. matched=false 면 고객 발화를 이어 붙여(끝에서 2,000자) 한 번 더 묻는다.
 *     category      best.small.code + 대·중·소 이름. 그래도 matched=false 면 category 를 비워 직전 분류를 유지한다.
 *     candidates    {rank, code=small.code, path="대 > 중 > 소", confidence=round(score×100)}
 *     keywords      v1 에 없어 내장 엔진이 뽑는다 → status=partial
 *  /summary/consult ← POST /v1/summarize {utterances:[{speaker, text}]}
 *     inquiry ← customer_summary, action ← agent_summary, result ← overall_summary
 * </pre>
 * 인증 헤더 X-API-Key. 4xx 본문 {"detail": "…" | [..]} 은 EngineError 로 올린다.
 */
public class PocEngine {
    private final RestClient cls, sum, quick; private final ObjectMapper json; private final LocalAiEngine local; private final LinkSettings.Poc cfg;

    public PocEngine(LinkSettings.Poc p, ObjectMapper json, LocalAiEngine local) {
        this.cfg = p; this.json = json; this.local = local;
        String key = p.apiKey() == null || p.apiKey().isBlank() ? null : p.apiKey().trim();
        cls = Http.client(p.base(), "X-API-Key", key, p.classifyMs());
        sum = Http.client(p.base(), "X-API-Key", key, p.summarizeMs());
        quick = Http.client(p.base(), "X-API-Key", key, 5000);
    }

    public LinkSettings.Poc config() { return cfg; }

    private JsonNode post(RestClient c, String path, Object body, String cid) {
        String s = c.post().uri(path).body(body).retrieve().onStatus(HttpStatusCode::is4xxClientError, (req, res) -> { throw error(res.getStatusCode().value(), res.getBody().readAllBytes(), cid); }).body(String.class);
        return json.readTree(s == null ? "{}" : s);
    }

    private JsonNode get(String path, boolean auth) {
        String s = quick.get().uri(path).retrieve().onStatus(HttpStatusCode::is4xxClientError, (req, res) -> { throw error(res.getStatusCode().value(), res.getBody().readAllBytes(), null); }).body(String.class);
        return json.readTree(s == null ? "{}" : s);
    }

    private EngineError error(int http, byte[] body, String cid) {
        String code = switch (http) { case 401 -> "UNAUTHORIZED"; case 403 -> "FORBIDDEN"; case 413 -> "FILE_TOO_LARGE"; case 422 -> "VALIDATION_ERROR"; default -> "HTTP_" + http; };
        String msg;
        try {
            JsonNode d = json.readTree(body).path("detail");
            if (d.isArray()) { List<String> xs = new ArrayList<>(); for (JsonNode x : d) xs.add(x.path("loc").toString() + " " + x.path("msg").asText()); msg = String.join("; ", xs); }
            else if (d.isObject()) { code = d.path("error_code").asText(code); msg = d.path("message").asText(d.toString()); }
            else msg = d.asText(new String(body));
        } catch (Exception e) { msg = new String(body); }
        return new EngineError(http, code, msg, cid);
    }

    // ---------- 원시 호출 (연결 테스트에서도 씀) ----------
    public JsonNode health() { return get("/health", false); }
    public JsonNode types() { return get("/v1/types", true); }
    public JsonNode classify(String utterance, int topK) { return post(cls, "/v1/classify", Map.of("utterance", utterance, "top_k", topK), null); }
    public JsonNode summarize(List<Map<String, Object>> utterances) { return post(sum, "/v1/summarize", Map.of("utterances", utterances), null); }

    // ---------- 계약 변환 ----------
    public TaResponse ta(TaRequest r) {
        long t0 = System.currentTimeMillis();
        List<String> cust = new ArrayList<>();
        if (r.history() != null) for (var h : r.history()) { String c = h.get("customer"); if (c != null && !c.isBlank()) cust.add(c.trim()); }
        if (cust.isEmpty()) throw EngineError.required("history(고객 발화)", r.conversation_id());
        int k = Math.max(2, Math.min(20, cfg.topK()));
        String last = clip(cust.get(cust.size() - 1));
        JsonNode res = classify(last, k);
        if (!res.path("matched").asBoolean(false) && cust.size() > 1) {
            String joined = String.join(" ", cust); if (joined.length() > 2000) joined = joined.substring(joined.length() - 2000);
            JsonNode r2 = classify(joined, k);
            if (r2.path("matched").asBoolean(false)) res = r2;
        }
        boolean matched = res.path("matched").asBoolean(false);
        List<Candidate> cs = new ArrayList<>(); Set<String> seen = new HashSet<>();
        for (JsonNode c : res.path("candidates")) {
            String code = c.path("small").path("code").asText(""); if (code.isEmpty() || !seen.add(code)) continue;
            cs.add(new Candidate(cs.size() + 1, code, c.path("large").path("name").asText("") + " > " + c.path("mid").path("name").asText("") + " > " + c.path("small").path("name").asText(""), conf(c.path("score").asDouble(0))));
        }
        JsonNode b = res.path("best");
        Category cat = matched && b.isObject() ? new Category(b.path("small").path("code").asText(), b.path("large").path("name").asText(), b.path("mid").path("name").asText(), b.path("small").path("name").asText()) : null;
        List<String> kw = local.ta(r).keywords();
        return new TaResponse(r.conversation_id(), cat, cs, kw, AiApi.PARTIAL, System.currentTimeMillis() - t0);
    }

    public SummaryResponse summary(SummaryRequest r) {
        long t0 = System.currentTimeMillis();
        List<Map<String, Object>> us = new ArrayList<>();
        if (r.history() != null) for (var h : r.history()) for (var e : h.entrySet()) {
            String t = e.getValue() == null ? "" : e.getValue().trim(); if (t.isEmpty()) continue;
            us.add(Map.of("speaker", "customer".equals(e.getKey()) ? "customer" : "agent", "text", t.length() > 5000 ? t.substring(0, 5000) : t));
        }
        if (us.isEmpty()) throw EngineError.required("history", r.conversation_id());
        if (us.size() > 2000) us = us.subList(us.size() - 2000, us.size());
        JsonNode s = summarize(us);
        long ms = System.currentTimeMillis() - t0;
        return new SummaryResponse(r.conversation_id(), s.path("customer_summary").asText(""), s.path("agent_summary").asText(""), s.path("overall_summary").asText(""), AiApi.OK, ms, new Timing(null, ms));
    }

    /** 유사도(대체로 0.80~0.95) → 0~100. */
    static int conf(double score) { return (int) Math.round(Math.max(0, Math.min(1, score)) * 100); }
    private static String clip(String s) { return s.length() > 2000 ? s.substring(s.length() - 2000) : s; }
}
