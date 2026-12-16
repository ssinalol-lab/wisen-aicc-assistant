package com.gsn.wisen.integration.ai;

import com.gsn.wisen.integration.Breaker;
import com.gsn.wisen.integration.EngineProps;
import com.gsn.wisen.integration.ai.AiApi.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.util.function.Function;
import java.util.function.Supplier;

/**
 * 백엔드가 쓰는 AI 엔진 진입점 (교체 지점). wisen.engine.ai.mode=remote 면 원격 엔진 서버를 부르고,
 * 연결 실패·시간 초과·5xx·차단기 열림이면 내장 엔진 결과를 status=fallback 으로 돌려준다.
 * 입력이 잘못된 4xx(CONTENT_REQUIRED 등)는 대체하지 않고 그대로 올린다.
 */
@Component
public class AiEngines {
    private static final Logger log = LoggerFactory.getLogger(AiEngines.class);
    private final LocalAiEngine local; private final Engine remote; private final EngineProps.Ai cfg;
    public final Breaker breaker = new Breaker("ai-engine", 3, 30_000);

    public AiEngines(LocalAiEngine local, EngineProps props, ObjectMapper json) {
        this.local = local; this.cfg = props.ai(); this.remote = cfg.remote() ? new RemoteAiEngine(cfg, json) : null;
    }

    public boolean remote() { return remote != null; }
    public EngineProps.Ai config() { return cfg; }
    public LocalAiEngine local() { return local; }

    private <T> T call(String op, Function<Engine, T> f, Supplier<T> fb) {
        if (remote == null) return f.apply(local);
        if (!breaker.allow()) return fb.get();
        long t0 = System.currentTimeMillis();
        try { T r = f.apply(remote); breaker.ok(System.currentTimeMillis() - t0); return r; }
        catch (EngineError e) { breaker.ok(System.currentTimeMillis() - t0); if (e.http >= 500) { log.warn("AI 엔진 {} {}: {}", op, e.code, e.getMessage()); return fb.get(); } throw e; }
        catch (RuntimeException e) { breaker.fail(System.currentTimeMillis() - t0, e); log.warn("AI 엔진 {} 실패 → 내장 엔진: {}", op, e.getMessage()); return fb.get(); }
    }

    public TaResponse ta(TaRequest r) { return call("ta", e -> e.ta(r), () -> { var x = local.ta(r); return new TaResponse(x.conversation_id(), x.category(), x.candidates(), x.keywords(), AiApi.FALLBACK, x.elapsed_ms()); }); }
    public RecommendResponse recommend(RecommendRequest r) { return call("recommend", e -> e.recommend(r), () -> { var x = local.recommend(r); return new RecommendResponse(x.conversation_id(), x.sources(), x.steps(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public AnswerResponse answer(AnswerRequest r) { return call("answer", e -> e.answer(r), () -> { var x = local.answer(r); return new AnswerResponse(x.conversation_id(), x.rcmd_cntnt(), x.sources(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public SummaryResponse summary(SummaryRequest r) { return call("summary", e -> e.summary(r), () -> { var x = local.summary(r); return new SummaryResponse(x.conversation_id(), x.inquiry(), x.action(), x.result(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public QaScoreResponse qaScore(QaScoreRequest r) { return call("qa", e -> e.qaScore(r), () -> { var x = local.qaScore(r); return new QaScoreResponse(x.conversation_id(), x.items(), x.total(), x.confidence(), x.comment(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public SearchResponse search(SearchRequest r) { return call("search", e -> e.search(r), () -> { var x = local.search(r); return new SearchResponse(x.items(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public KmsDoc kms(int n) { return call("kms", e -> e.kms(n), () -> local.kms(n)); }
    public IndexAccepted index(IndexRequest r) { return remote == null ? local.index(r) : remote.index(r); }
    public IndexJob indexJob(String id) { return remote == null ? local.indexJob(id) : remote.indexJob(id); }
    public Health health() {
        if (remote == null) return local.health();
        try { return remote.health(); } catch (RuntimeException e) { return new Health("down", "down", "not_ready", 0); }
    }
}
