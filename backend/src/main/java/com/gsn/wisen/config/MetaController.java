package com.gsn.wisen.config;

import com.gsn.wisen.call.Scenarios;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.llm.LlmGateway;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/** 시나리오 목록, 연동 인터페이스 현황(IF-01~21), 시스템 상태. */
@io.swagger.v3.oas.annotations.tags.Tag(name = "상담 지원")
@RestController
@RequestMapping("/api/v1")
public class MetaController {
    private final Scenarios scenarios; private final SearchEngine engine; private final LlmGateway llm; private final com.gsn.wisen.integration.LinkSettings link; private final com.gsn.wisen.integration.ai.AiEngines ai;
    public MetaController(Scenarios scenarios, SearchEngine engine, LlmGateway llm, com.gsn.wisen.integration.LinkSettings link, com.gsn.wisen.integration.ai.AiEngines ai) { this.ai = ai; this.scenarios = scenarios; this.engine = engine; this.llm = llm; this.link = link; }

    @io.swagger.v3.oas.annotations.Operation(summary = "시연 시나리오 목록 (상담 화면 선택용)", description = "권한: 로그인")
    @GetMapping("/scenarios")
    public List<Map<String, Object>> scenarios() {
        List<Map<String, Object>> out = new ArrayList<>(scenarios.all().stream().map(s -> Map.<String, Object>of("id", s.id(), "title", s.title(), "lines", s.lines().size())).toList());
        out.add(Map.of("id", "NEW", "title", "새 통화 (직접 입력)", "lines", 0));
        return out;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "구성 요소 상태 (KMS·색인·sLLM)", description = "권한: 로그인")
    @GetMapping("/system/status")
    public Map<String, Object> status() {
        var st = engine.stats();
        Map<String, Object> kms = new LinkedHashMap<>();
        if (st != null) {
            var docs = engine.docs();
            kms.put("docs", docs.size()); kms.put("types", engine.typeCount());
            kms.put("dup", docs.stream().filter(d -> d.dup() != null && !d.dup().isEmpty()).count());
            kms.put("conflict", docs.stream().filter(d -> d.x() != null && !d.x().isBlank()).count());
            kms.put("noType", docs.stream().filter(d -> d.c() == null || d.c().isBlank()).count());
        }
        var p = link.poc(); boolean aws = "transcribe".equals(link.aws().provider());
        boolean re = ai.remote(); var h = re ? ai.cachedHealth() : null; boolean llmOk = re && "ok".equals(h.llm());
        String model = re && h.model() != null ? h.model() : llm.model();
        Map<String, Object> aiInfo = new LinkedHashMap<>(); aiInfo.put("remote", re);
        if (re) { aiInfo.put("status", h.status()); aiInfo.put("llm", h.llm()); aiInfo.put("model", h.model() == null ? "" : h.model()); aiInfo.put("index", h.index()); aiInfo.put("kms", h.kms_count()); }
        String eng = "WiseN AI 엔진";
        List<List<String>> comps = List.of(
                List.of("콜 인프라 (Amazon Connect)", "plan", "시나리오 재생으로 통화 대체 · IF-01~05"),
                aws ? List.of("STT (Amazon Transcribe)", link.aws().keys() ? "ok" : "warn", link.aws().keys() ? "실시간 스트리밍 " + link.aws().region() + " · ko-KR · 2채널 화자 분리 · IF-06~08" : "AWS 키 없음 (.env) · IF-06~08")
                    : List.of("STT (WiseN STT 서버)", p.sttOn() ? "ok" : "plan", p.sttOn() ? "POC STT 서버 (WS /v1/stt) · IF-06~08" : "시연 대본 · 전사 붙여넣기 · IF-06~08"),
                List.of("TA · 상담유형 분류", "ok", p.classifyOn() ? "POC 분류 서버 · IF-10" : re ? eng + " (BGE-M3 벡터 + 지식 투표, 감정 6종) · IF-10" : "WiseN 서버 엔진 (키워드+벡터) · IF-10"),
                List.of("Agent Assist · KMS 검색", "ok", re ? eng + " (BGE-M3 + Qdrant " + h.kms_count() + "건, 답변 " + model + ") · IF-11·19" : "BM25 + 해시 벡터 " + (st == null ? 0 : st.chunks()) + "조각 · IF-11·19"),
                List.of("AI Summary", "ok", p.summarizeOn() ? "POC 요약 서버 · IF-12" : re ? eng + " (" + model + ") · IF-12" : llm.enabled() ? "sLLM 요약" : "규칙 기반 정형 요약 · IF-12"),
                List.of("AI QA · 코칭", "ok", re ? eng + " 채점 (" + model + ") · 코칭은 규칙 · IF-15·16" : llm.enabled() ? "sLLM 채점 (" + llm.model() + ")" : "규칙 엔진 채점 · IF-15·16"),
                List.of("WiseN sLLM", re ? (llmOk ? "ok" : "warn") : llm.enabled() ? "ok" : "warn", re ? (llmOk ? "연결됨 · " + model + " (AI 엔진 경유)" : "AI 엔진에서 LLM 응답 없음") : llm.enabled() ? "연결됨 · " + llm.model() : "설정 안 됨 (WISEN_LLM_BASE_URL)"),
                List.of("CCAP 상담이력 저장", "plan", "요약 확정 → 전송 미리보기 · IF-20"),
                List.of("SSO · 인사 연동", "plan", "시연 계정 전환 · IF-21"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sttEngine", aws ? "transcribe" : "wisen"); if (aws) out.put("sttKey", link.aws().keys()); out.put("poc", Map.of("stt", !aws && p.sttOn(), "classify", p.classifyOn(), "summarize", p.summarizeOn())); out.put("index", st == null ? Map.of() : st);
        out.put("llm", Map.of("enabled", llm.enabled() || llmOk, "model", model == null ? "" : model)); out.put("ai", aiInfo);
        out.put("stt", aws ? "Amazon Transcribe 실시간 스트리밍 (" + link.aws().region() + " · ko-KR · 2채널 화자 분리)" : p.sttOn() ? "WiseN STT (POC 서버 WS /v1/stt · 녹취 스트리밍)" : "시연 대본 재생 · 전사 붙여넣기 · 녹취 파일 스트리밍"); out.put("time", new Date()); out.put("kms", kms); out.put("components", comps);
        return out;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "연동 인터페이스 목록 (IF-01~21)", description = "권한: 로그인")
    @GetMapping("/system/interfaces")
    public List<Map<String, String>> interfaces() {
        String[][] r = {
                {"IF-01", "콜 이벤트", "Amazon Connect → WiseN", "EventBridge → SQS", "구축 예정"},
                {"IF-02", "실시간 통화 음성", "Amazon Connect → STT 게이트웨이", "Kinesis Video Streams", "구축 예정"},
                {"IF-03", "상담사 데스크톱", "CCP ↔ 상담 화면", "Amazon Connect Streams API", "구축 예정"},
                {"IF-04", "통화 기록(CTR)", "Amazon Connect → WiseN", "Kinesis Data Streams", "구축 예정"},
                {"IF-05", "녹취 파일", "Amazon Connect(S3) → WiseN", "S3 이벤트", "구축 예정"},
                {"IF-06", "실시간 전사", "자체 STT → WiseN", "WebSocket", "연동 예정"},
                {"IF-07", "STT 사전 배포", "WiseN → 자체 STT", "REST", "연동 예정"},
                {"IF-08", "녹취 재전사", "WiseN → 자체 STT", "REST 비동기", "연동 예정"},
                {"IF-09", "Contact Lens 세그먼트 (2단계)", "Amazon Connect → WiseN", "Kinesis Data Streams", "붙여넣기로 형식 확인"},
                {"IF-10", "상담 화면 실시간 이벤트", "WiseN → 상담 화면", "WebSocket (STOMP)", "동작"},
                {"IF-11", "KMS 검색", "상담 화면 → WiseN", "REST", "동작"},
                {"IF-12", "요약 확정", "상담 화면 → WiseN", "REST", "동작"},
                {"IF-13", "추천 피드백", "상담 화면 → WiseN", "REST", "동작"},
                {"IF-14", "지식·유형 관리", "관리 화면 ↔ WiseN", "REST · 파일", "동작"},
                {"IF-15", "AI QA 결과·검수·이의", "화면 ↔ WiseN", "REST", "동작"},
                {"IF-16", "평가기준·코칭", "관리 화면 ↔ WiseN", "REST · 배치", "조회만"},
                {"IF-17", "대시보드·계정·권한", "화면 ↔ WiseN", "REST", "동작 (시연 계정)"},
                {"IF-18", "sLLM 추론", "WiseN → 자체 sLLM", "OpenAI 호환 Chat Completions", llm.enabled() ? "연결됨" : "설정 시 동작"},
                {"IF-19", "임베딩", "WiseN → 임베딩 서버", "OpenAI 호환 Embeddings", "n-gram 해시 벡터로 대체"},
                {"IF-20", "상담 이력 저장", "WiseN → CCAP", "협의", "저장 미리보기"},
                {"IF-21", "로그인·조직 동기화", "SSO·인사 → WiseN", "OIDC 또는 SAML", "구축 예정"}};
        return Arrays.stream(r).map(x -> Map.of("id", x[0], "name", x[1], "flow", x[2], "method", x[3], "status", x[4])).toList();
    }
}
