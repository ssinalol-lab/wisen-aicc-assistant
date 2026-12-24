package com.gsn.wisen.integration;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.integration.ai.AiApi;
import com.gsn.wisen.integration.ai.AiEngines;
import com.gsn.wisen.integration.stt.SttStreamer;
import com.gsn.wisen.llm.LlmGateway;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

/** 엔진별 연결 방식·상태·최근 지연을 한눈에 (시연 전 점검), KMS 사전 처리 시작·확인. */
@RestController
@Tag(name = "엔진 상태")
public class EngineStatusController {
    private final AiEngines ai; private final SttStreamer stt; private final LlmGateway llm; private final Accounts acc; private final LinkSettings link; private final com.gsn.wisen.integration.ai.KmsEngineSync kmsSync;
    public EngineStatusController(AiEngines ai, SttStreamer stt, LlmGateway llm, Accounts acc, LinkSettings link, com.gsn.wisen.integration.ai.KmsEngineSync kmsSync) { this.kmsSync = kmsSync; this.ai = ai; this.stt = stt; this.llm = llm; this.acc = acc; this.link = link; }

    @Operation(summary = "엔진 연결 상태")
    @GetMapping("/api/v1/system/engines")
    public Map<String, Object> engines() {
        Map<String, Object> m = new LinkedHashMap<>();
        var a = ai.config();
        m.put("aiQa", Map.of("mode", ai.qaRemote() ? "remote" : "local", "baseUrl", ai.qaUrlNow(), "separate", a.qaSeparate() || !ai.qaUrlNow().isEmpty(), "health", ai.qaHealth(), "breaker", ai.qaBreakerView().view(), "timeoutMs", a.qaMs()));
        m.put("ai", Map.of("mode", ai.remote() ? "remote" : "local", "baseUrl", ai.remote() ? a.baseUrl() : "", "health", ai.health(), "breaker", ai.breaker.view(), "kmsSync", kmsSync.last(),
                "timeoutsMs", Map.of("ta", a.taMs(), "recommend", a.recommendMs(), "answer", a.answerMs(), "summary", a.summaryMs(), "search", a.searchMs(), "qa", a.qaMs())));
        var s = stt.config();
        var p = link.poc();
        var aw = link.aws();
        if (stt.transcribe()) m.put("stt", Map.of("mode", "transcribe", "wsUrl", stt.url(), "sampleRate", aw.sampleRate(), "chunkMs", 100, "customerChannel", aw.customerChannel(), "keySet", aw.keys(), "breaker", stt.breaker.view()));
        else m.put("stt", stt.poc()
                ? Map.of("mode", "poc", "wsUrl", stt.url(), "sampleRate", p.sampleRate(), "chunkMs", 100, "customerChannel", p.customerChannel(), "breaker", stt.breaker.view())
                : Map.of("mode", stt.simulated() ? "sim" : "wisen", "wsUrl", stt.url(), "sampleRate", s.sampleRate(), "chunkMs", s.chunkMs(), "agentChannel", s.agentChannel(), "breaker", stt.breaker.view()));
        m.put("poc", Map.of("baseUrl", p.base(), "keySet", p.ready(), "stt", p.sttOn(), "classify", p.classifyOn(), "summarize", p.summarizeOn(), "breaker", ai.pocBreaker.view()));
        m.put("llm", Map.of("mode", llm.enabled() ? "vllm" : "off", "model", llm.model(), "use", "AI QA 채점(qa_score)·요약 대체 경로"));
        return m;
    }

    @Operation(summary = "KMS 사전 처리 시작 (엔진 /kms/index)")
    @PostMapping("/api/v1/admin/kms-index")
    public AiApi.IndexAccepted index(@RequestBody(required = false) AiApi.IndexRequest r) { acc.require("km"); return ai.index(r); }

    @Operation(summary = "KMS 사전 처리 진행 확인")
    @GetMapping("/api/v1/admin/kms-index/{jobId}")
    public AiApi.IndexJob job(@PathVariable String jobId) { acc.require("km"); return ai.indexJob(jobId); }
}
