package com.gsn.wisen.integration.ai;

import com.gsn.wisen.integration.EngineProps;
import com.gsn.wisen.integration.Http;
import com.gsn.wisen.integration.ai.AiApi.*;
import org.springframework.http.HttpStatusCode;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

/**
 * 원격 WiseN AI 엔진 서버 호출 (wisen.engine.ai.base-url). 엔드포인트마다 시간 제한을 따로 둔다.
 * 4xx 는 계약의 오류 본문({"detail": …})을 읽어 EngineError 로, 연결 실패·시간 초과·5xx 는 그대로 예외로 올린다.
 */
public class RemoteAiEngine implements Engine {
    private final RestClient ta, rec, ans, sum, qa, search, index, quick; private final ObjectMapper json;

    public RemoteAiEngine(EngineProps.Ai c, ObjectMapper json) { this(c, c.baseUrl(), json); }

    /** baseUrl 을 따로 주면 같은 계약의 다른 서버(예: AI QA 채점 서버)를 부른다. */
    public RemoteAiEngine(EngineProps.Ai c0, String baseUrl, ObjectMapper json) {
        var c = new EngineProps.Ai(c0.mode(), baseUrl, c0.apiKey(), c0.taMs(), c0.recommendMs(), c0.answerMs(), c0.summaryMs(), c0.qaMs(), c0.searchMs(), c0.indexMs(), c0.qaBaseUrl());
        this.json = json;
        ta = Http.client(c.baseUrl(), c.apiKey(), c.taMs()); rec = Http.client(c.baseUrl(), c.apiKey(), c.recommendMs());
        ans = Http.client(c.baseUrl(), c.apiKey(), c.answerMs()); sum = Http.client(c.baseUrl(), c.apiKey(), c.summaryMs());
        search = Http.client(c.baseUrl(), c.apiKey(), c.searchMs()); qa = Http.client(c.baseUrl(), c.apiKey(), c.qaMs()); index = Http.client(c.baseUrl(), c.apiKey(), c.indexMs());
        quick = Http.client(c.baseUrl(), c.apiKey(), 2000);
    }

    private <T> T post(RestClient c, String path, Object body, Class<T> type, String cid) {
        return c.post().uri(path).body(body).retrieve().onStatus(HttpStatusCode::is4xxClientError, (req, res) -> { throw error(res.getStatusCode().value(), res.getBody().readAllBytes(), cid); }).body(type);
    }

    private <T> T get(RestClient c, String path, Class<T> type) {
        return c.get().uri(path).retrieve().onStatus(HttpStatusCode::is4xxClientError, (req, res) -> { throw error(res.getStatusCode().value(), res.getBody().readAllBytes(), null); }).body(type);
    }

    private EngineError error(int http, byte[] body, String cid) {
        try {
            var d = json.readTree(body).path("detail");
            if (d.isObject()) return new EngineError(http, d.path("error_code").asText("HTTP_" + http), d.path("message").asText(""), d.path("conversation_id").asText(cid));
            return new EngineError(http, "HTTP_" + http, d.asText(new String(body)), cid);
        } catch (Exception e) { return new EngineError(http, "HTTP_" + http, new String(body), cid); }
    }

    @Override public TaResponse ta(TaRequest r) { return post(ta, "/ta/analyze", r, TaResponse.class, r.conversation_id()); }
    @Override public RecommendResponse recommend(RecommendRequest r) { return post(rec, "/assist/recommend", r, RecommendResponse.class, r.conversation_id()); }
    @Override public AnswerResponse answer(AnswerRequest r) { return post(ans, "/assist/answer", r, AnswerResponse.class, r.conversation_id()); }
    @Override public SummaryResponse summary(SummaryRequest r) { return post(sum, "/summary/consult", r, SummaryResponse.class, r.conversation_id()); }
    @Override public QaScoreResponse qaScore(QaScoreRequest r) { return post(qa, "/qa/score", r, QaScoreResponse.class, r.conversation_id()); }
    @Override public SearchResponse search(SearchRequest r) { return post(search, "/kms/search", r, SearchResponse.class, null); }
    @Override public KmsDoc kms(int n) { return get(quick, "/kms/" + n, KmsDoc.class); }
    @Override public IndexAccepted index(IndexRequest r) { return post(index, "/kms/index", r, IndexAccepted.class, null); }
    @Override public IndexJob indexJob(String jobId) { return get(quick, "/kms/index/" + jobId, IndexJob.class); }
    @Override public Health health() { return get(quick, "/health", Health.class); }

    /** 엔진이 백엔드 KMS·상담유형·업무용어 전체를 다시 읽게 한다 (바뀐 청크만 재임베딩). */
    public void syncAll() { index.post().uri("/kms/sync").retrieve().toBodilessEntity(); }

    /** 신규 지식 후보 초안. 배치에서만 부르므로 QA 채점과 같은 긴 시간 제한을 쓴다. */
    public DraftResponse draft(DraftRequest r) { return post(qa, "/kms/draft", r, DraftResponse.class, null); }

    /** 엔진 색인에서 KMS 한 건 삭제 (엔진에 없으면 404 → 무시). */
    public void deleteKms(int n) {
        index.delete().uri("/kms/" + n).retrieve().onStatus(s -> s.value() == 404, (req, res) -> {}).onStatus(HttpStatusCode::is4xxClientError, (req, res) -> { throw error(res.getStatusCode().value(), res.getBody().readAllBytes(), null); }).toBodilessEntity();
    }
}
