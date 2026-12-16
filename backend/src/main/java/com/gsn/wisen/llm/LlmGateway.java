package com.gsn.wisen.llm;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;

/**
 * WiseN sLLM 게이트웨이 (IF-18). vLLM 등 OpenAI 호환 서버의 /v1/chat/completions 를 JSON 응답 형식으로 호출한다.
 * wisen.llm.base-url 이 비어 있으면 꺼진 상태이고, 호출부는 규칙 엔진 결과를 그대로 쓴다.
 */
@Component
public class LlmGateway {
    private static final Logger log = LoggerFactory.getLogger(LlmGateway.class);
    private final RestClient http; private final String model; private final boolean on; private final ObjectMapper json;

    public LlmGateway(@Value("${wisen.llm.base-url:}") String baseUrl, @Value("${wisen.llm.model:}") String model,
                      @Value("${wisen.llm.api-key:}") String apiKey, ObjectMapper json) {
        this.on = baseUrl != null && !baseUrl.isBlank(); this.model = model; this.json = json;
        RestClient.Builder b = RestClient.builder().baseUrl(on ? baseUrl : "http://localhost");
        if (apiKey != null && !apiKey.isBlank()) b.defaultHeader("Authorization", "Bearer " + apiKey);
        this.http = b.build();
    }

    public boolean enabled() { return on; }
    public String model() { return on ? model : ""; }

    /** task 이름은 로그용. 실패하면 null 을 돌려준다 (호출부가 규칙 엔진으로 대체). */
    public JsonNode chatJson(String task, String system, String prompt) {
        if (!on) return null;
        try {
            Map<String, Object> body = Map.of("model", model, "temperature", 0,
                    "response_format", Map.of("type", "json_object"),
                    "messages", List.of(Map.of("role", "system", "content", system), Map.of("role", "user", "content", prompt)));
            long t0 = System.currentTimeMillis();
            JsonNode res = http.post().uri("/v1/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(JsonNode.class);
            String content = res.path("choices").path(0).path("message").path("content").asText("");
            int s = content.indexOf('{'), e = content.lastIndexOf('}');
            JsonNode out = s >= 0 && e > s ? json.readTree(content.substring(s, e + 1)) : null;
            log.info("sLLM {} {}ms ok={}", task, System.currentTimeMillis() - t0, out != null);
            return out;
        } catch (Exception ex) {
            log.warn("sLLM {} 실패: {}", task, ex.getMessage());
            return null;
        }
    }
}
