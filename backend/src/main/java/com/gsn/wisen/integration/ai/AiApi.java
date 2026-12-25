package com.gsn.wisen.integration.ai;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;
import java.util.Map;

/**
 * WiseN AI 엔진 API 계약 (현대이지웰 BMT Mock API 명세서 1차안과 같은 경로·필드).
 * 필드 이름은 계약 그대로 snake_case 로 둔다. history 항목은 {"customer": "…"} 또는 {"agent": "…"} 하나.
 * status: ok · fallback(sLLM 실패로 대체 결과, HTTP 200) · partial(일부 필드가 비었거나 잘림).
 */
public final class AiApi {
    private AiApi() {}

    public static final String OK = "ok", FALLBACK = "fallback", PARTIAL = "partial";

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Timing(Long retrieval_ms, Long llm_ms) {}

    // POST /ta/analyze
    public record TaRequest(String conversation_id, List<Map<String, String>> history, Boolean with_candidates, String model) {}
    public record Category(String code, String large, String middle, String small) {}
    public record Candidate(int rank, String code, String path, int confidence) {}
    @JsonInclude(JsonInclude.Include.NON_NULL)
    /** emotion (WiseN 추가, 선택): 마지막 고객·상담사 발화의 감정. 없으면 응용이 규칙으로 판단한다. */
    public record TaResponse(String conversation_id, Category category, List<Candidate> candidates, List<String> keywords, String status, long elapsed_ms, Emotion emotion) {
        public TaResponse(String conversation_id, Category category, List<Candidate> candidates, List<String> keywords, String status, long elapsed_ms) { this(conversation_id, category, candidates, keywords, status, elapsed_ms, null); }
    }
    /** 고객 label: anger·dissatisfied·anxious·confused·neutral·satisfied / 상담사: warm·neutral·curt·irritated. polarity: neg·neu·pos, intensity 0~3, confidence 0~100. */
    public record Emo(String label, String name, String polarity, int intensity, int confidence, String text) {}
    public record Emotion(Emo customer, Emo agent) {}

    // POST /assist/recommend
    public record RecommendRequest(String conversation_id, String cntnt, List<Map<String, String>> history, String type_code, Integer top_k, String model) {}
    public record Source(int kms_no, String title) {}
    public record RecommendResponse(String conversation_id, List<Source> sources, List<String> steps, String status, long elapsed_ms, Timing timing) {}

    // POST /assist/answer
    public record AnswerRequest(String conversation_id, String cntnt, List<Map<String, String>> history, List<Integer> kms_nos, String model) {}
    public record AnswerResponse(String conversation_id, String rcmd_cntnt, List<Source> sources, String status, long elapsed_ms, Timing timing) {}

    // POST /summary/consult
    public record SummaryRequest(String conversation_id, List<Map<String, String>> history, List<Integer> kms_refs, String model) {}
    /** follow_ups: 상담사가 고객에게 약속한 후속 조치 문장 (선택, 없으면 null · 응용은 규칙 추출로 보완). */
    /** emotion (WiseN 추가, 선택): 통화 전체 감정 흐름 {trend, start, end, peak, peak_intensity, neg_ratio, neg, summary(Gemma 4 한 문장), agent}. */
    public record SummaryResponse(String conversation_id, String inquiry, String action, String result, String status, long elapsed_ms, Timing timing, List<String> follow_ups, Map<String, Object> emotion) {
        public SummaryResponse(String conversation_id, String inquiry, String action, String result, String status, long elapsed_ms, Timing timing) { this(conversation_id, inquiry, action, result, status, elapsed_ms, timing, null, null); }
        public SummaryResponse(String conversation_id, String inquiry, String action, String result, String status, long elapsed_ms, Timing timing, List<String> follow_ups) { this(conversation_id, inquiry, action, result, status, elapsed_ms, timing, follow_ups, null); }
    }

    // POST /qa/score (WiseN 추가: AI QA 채점)
    /** 평가 항목. method: kw_all·kw_any·kw_ban·order·kms·cond, scope: all·first·last (+ scope_count 개 상담사 발화). */
    public record RubricItem(String id, String area, String name, int weight, String method, String scope, Integer scope_count, String keywords, String tip, Boolean critical) {}
    public record RubricSpec(String id, Integer version, List<RubricItem> items) {}
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ItemScore(String id, Double score, String reason, List<Integer> evidence) {}
    public record QaScoreRequest(String conversation_id, List<Map<String, String>> history, RubricSpec rubric, List<Integer> kms_refs, List<ItemScore> rule_scores, String model) {}
    public record QaScoreResponse(String conversation_id, List<ItemScore> items, double total, int confidence, String comment, String status, long elapsed_ms, Timing timing) {}

    // POST /kms/search
    /** 신규 지식 후보 초안 (배치). conversations = 비슷한 문의 상담 최대 3건 */
    public record DraftRequest(List<List<Map<String, String>>> conversations, String type_code, List<Integer> kms_refs, String model) {}
    public record DraftResponse(String title, String answer, String status, Long elapsed_ms) {}

    public record SearchRequest(String query, Integer top_k, String model) {}
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Related(int kms_no, String relation, String note) {}
    public record SearchItem(int kms_no, String title, double score, String base_date, boolean representative, List<Related> related) {}
    public record SearchResponse(List<SearchItem> items, String status, long elapsed_ms, Timing timing) {}

    // GET /kms/{kms_no}
    public record KmsDoc(int kms_no, String title, String body) {}

    // POST /kms/index, GET /kms/index/{job_id}
    public record IndexRequest(List<Integer> kms_nos, Boolean force, String model) {}
    public record IndexAccepted(String job_id, int total, String status) {}
    public record IndexResult(int kms_no, List<String> steps, String base_date, boolean representative, List<Related> related, String status) {}
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record IndexJob(String job_id, String status, int total, int done, List<IndexResult> results, Long elapsed_ms) {}

    // GET /health
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Health(String status, String llm, String index, int kms_count, String model) {
        public Health(String status, String llm, String index, int kms_count) { this(status, llm, index, kms_count, null); }
    }

    /** 오류 본문: {"detail": {"error_code", "message", "conversation_id"}}. */
    public record ErrorDetail(String error_code, String message, String conversation_id) {}
    public record ErrorBody(ErrorDetail detail) {}

    /** 계약의 오류. http 상태와 error_code 를 함께 갖는다. */
    public static class EngineError extends RuntimeException {
        public final int http; public final String code; public final String conversationId;
        public EngineError(int http, String code, String message, String conversationId) { super(message); this.http = http; this.code = code; this.conversationId = conversationId; }
        public static EngineError required(String field, String cid) { return new EngineError(400, "CONTENT_REQUIRED", field + "는 필수 항목입니다.", cid); }
        public static EngineError tooLong(String field, int max, String cid) { return new EngineError(400, "CONTENT_TOO_LONG", field + "가 " + String.format("%,d", max) + "자를 넘습니다.", cid); }
        public static EngineError kms(int n, String cid) { return new EngineError(404, "KMS_NOT_FOUND", "KMS " + n + "번이 없습니다.", cid); }
        public static EngineError invalid(String msg, String cid) { return new EngineError(422, "VALIDATION_ERROR", msg, cid); }
    }

    /** 엔진 인터페이스. 내장(LocalAiEngine)과 원격(RemoteAiEngine)이 같은 계약을 구현한다. */
    public interface Engine {
        TaResponse ta(TaRequest r);
        RecommendResponse recommend(RecommendRequest r);
        AnswerResponse answer(AnswerRequest r);
        SummaryResponse summary(SummaryRequest r);
        QaScoreResponse qaScore(QaScoreRequest r);
        SearchResponse search(SearchRequest r);
        KmsDoc kms(int n);
        IndexAccepted index(IndexRequest r);
        IndexJob indexJob(String jobId);
        Health health();
    }
}
