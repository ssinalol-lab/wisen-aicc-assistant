package com.gsn.wisen.integration.ai;

import com.gsn.wisen.integration.Breaker;
import com.gsn.wisen.integration.EngineProps;
import com.gsn.wisen.integration.LinkSettings;
import com.gsn.wisen.integration.ai.AiApi.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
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
    private final LocalAiEngine local; private final Engine remote, qaRemote; private final EngineProps.Ai cfg;
    public final Breaker breaker = new Breaker("ai-engine", 3, 30_000);
    /** AI QA 채점 서버를 따로 둘 때의 차단기. 같은 서버면 breaker 와 같은 객체. */
    public final Breaker qaBreaker;

    /** POC 연동 서버(상담 분석 API v1)의 분류·요약. 엔진 연동 설정에서 켜면 바로 바뀐다. */
    public final Breaker pocBreaker = new Breaker("poc-v1", 3, 30_000);
    private final LinkSettings link; private final ObjectMapper json; private volatile PocEngine poc;

    public AiEngines(LocalAiEngine local, EngineProps props, ObjectMapper json, LinkSettings link) {
        this.local = local; this.cfg = props.ai(); this.remote = cfg.remote() ? new RemoteAiEngine(cfg, json) : null;
        this.qaRemote = cfg.qaSeparate() ? new RemoteAiEngine(cfg, cfg.qaBaseUrl(), json) : remote;
        this.qaBreaker = cfg.qaSeparate() ? new Breaker("ai-qa", 3, 30_000) : breaker;
        this.link = link; this.json = json;
        link.onChange(p -> { poc = null; pocBreaker.ok(0); });
    }

    /** 지금 설정의 POC 클라이언트 (설정이 바뀌면 새로 만든다). 주소·키가 비었으면 null. */
    public PocEngine poc() {
        PocEngine p = poc; var c = link.poc();
        if (p == null || p.config() != c) { p = c.ready() ? new PocEngine(c, json, local) : null; poc = p; }
        return p;
    }
    /** 고객 발화 분류를 POC /v1/classify 로 보내는지. */
    public boolean pocTa() { return link.poc().classifyOn(); }
    /** 통화 종료 요약을 POC /v1/summarize 로 보내는지. */
    public boolean pocSummary() { return link.poc().summarizeOn(); }

    private <T> T pocCall(String op, java.util.function.Function<PocEngine, T> f, Supplier<T> fb) {
        PocEngine p = poc(); if (p == null || !pocBreaker.allow()) return fb.get();
        long t0 = System.currentTimeMillis();
        try { T r = f.apply(p); pocBreaker.ok(System.currentTimeMillis() - t0); return r; }
        catch (EngineError e) { pocBreaker.fail(System.currentTimeMillis() - t0, e); log.warn("POC {} {} {}: {}", op, e.http, e.code, e.getMessage()); return fb.get(); }
        catch (RuntimeException e) { pocBreaker.fail(System.currentTimeMillis() - t0, e); log.warn("POC {} 실패 → 내장 엔진: {}", op, e.getMessage()); return fb.get(); }
    }

    public boolean remote() { return remote != null; }

    /** KMS 변경을 AI 엔진 서버 색인에 반영: 바뀐 문서는 /kms/index (force), 지운 문서는 DELETE /kms/{n}. 내장 엔진은 KnowledgeService.reindex 가 이미 반영. */
    public void syncAll() { if (remote instanceof RemoteAiEngine r) r.syncAll(); }

    /** 신규 지식 후보 초안을 sLLM 으로 만든다. 내장 모드이거나 실패하면 null (부르는 쪽이 규칙 초안을 쓴다). */
    public DraftResponse draft(DraftRequest q) {
        if (!(remote instanceof RemoteAiEngine r) || !breaker.allow()) return null;
        try { var x = r.draft(q); return x == null || !"ok".equals(x.status()) ? null : x; } catch (RuntimeException e) { return null; }
    }

    public IndexAccepted kmsChanged(List<Integer> changed, List<Integer> deleted) {
        if (remote == null) return null;
        if (remote instanceof RemoteAiEngine r) for (int n : deleted) r.deleteKms(n);
        return changed.isEmpty() ? null : remote.index(new IndexRequest(changed, true, null));
    }
    /** AI QA 채점(/qa/score)을 원격 서버로 보내는지 (AI 엔진 서버 또는 별도 AI QA 서버). */
    public boolean qaRemote() { return qaEngine() != null; }

    /** 엔진 연동 설정의 AutoQA 서버 (켜져 있으면 환경 변수 설정보다 우선). */
    public final Breaker linkQaBreaker = new Breaker("autoqa", 3, 30_000);
    private volatile Engine linkQa; private volatile LinkSettings.Qa linkQaCfg;
    private Engine qaEngine() {
        LinkSettings.Qa q = link.qa();
        if (!q.on()) return qaRemote;
        if (linkQa == null || !q.equals(linkQaCfg)) {
            var c = new EngineProps.Ai(cfg.mode(), q.base(), "", cfg.taMs(), cfg.recommendMs(), cfg.answerMs(), cfg.summaryMs(), q.timeoutMs(), cfg.searchMs(), cfg.indexMs(), q.base());
            linkQa = new RemoteAiEngine(c, q.base(), json); linkQaCfg = q; linkQaBreaker.ok(0);
        }
        return linkQa;
    }
    private Breaker qaBreakerNow() { return link.qa().on() ? linkQaBreaker : qaBreaker; }
    /** 지금 AI QA 채점을 보내는 주소 (없으면 ""). */
    public String qaUrlNow() { return link.qa().on() ? link.qa().base() : cfg.qaUrl(); }
    public Breaker qaBreakerView() { return qaBreakerNow(); }
    public EngineProps.Ai config() { return cfg; }
    public LocalAiEngine local() { return local; }

    private <T> T call(String op, Function<Engine, T> f, Supplier<T> fb) { return call(op, remote, breaker, f, fb); }

    private <T> T call(String op, Engine remote, Breaker breaker, Function<Engine, T> f, Supplier<T> fb) {
        if (remote == null) return f.apply(local);
        if (!breaker.allow()) return fb.get();
        long t0 = System.currentTimeMillis();
        try { T r = f.apply(remote); breaker.ok(System.currentTimeMillis() - t0); return r; }
        catch (EngineError e) { breaker.ok(System.currentTimeMillis() - t0); if (e.http >= 500) { log.warn("AI 엔진 {} {}: {}", op, e.code, e.getMessage()); return fb.get(); } throw e; }
        catch (RuntimeException e) { breaker.fail(System.currentTimeMillis() - t0, e); log.warn("AI 엔진 {} 실패 → 내장 엔진: {}", op, e.getMessage()); return fb.get(); }
    }

    private static <T> T sideEmotion(java.util.concurrent.CompletableFuture<T> f, int ms) {
        if (f == null) return null;
        try { return f.get(Math.max(500, ms), java.util.concurrent.TimeUnit.MILLISECONDS); } catch (Exception e) { return null; }
    }

    public TaResponse ta(TaRequest r) {
        if (pocTa()) {
            // POC 분류 서버는 감정을 주지 않으므로, AI 엔진이 있으면 감정만 같은 시각에 받아 붙인다 (분류 결과는 POC 그대로)
            // 키워드도 AI 엔진 것을 쓴다 (POC 분류 응답의 키워드는 비어 있을 수 있음)
            var side = remote == null || !breaker.allow() ? null : java.util.concurrent.CompletableFuture.supplyAsync(() -> remote.ta(new TaRequest(r.conversation_id(), r.history(), false, null)));
            var x = pocCall("classify", p -> p.ta(r), () -> { var y = local.ta(r); return new TaResponse(y.conversation_id(), y.category(), y.candidates(), y.keywords(), AiApi.FALLBACK, y.elapsed_ms()); });
            var e = sideEmotion(side, cfg.taMs());
            return new TaResponse(x.conversation_id(), x.category(), x.candidates(), e != null && e.keywords() != null && !e.keywords().isEmpty() ? e.keywords() : x.keywords(), x.status(), x.elapsed_ms(), e == null ? null : e.emotion());
        }
        return call("ta", e -> e.ta(r), () -> { var x = local.ta(r); return new TaResponse(x.conversation_id(), x.category(), x.candidates(), x.keywords(), AiApi.FALLBACK, x.elapsed_ms()); }); }
    public RecommendResponse recommend(RecommendRequest r) { return call("recommend", e -> e.recommend(r), () -> { var x = local.recommend(r); return new RecommendResponse(x.conversation_id(), x.sources(), x.steps(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public AnswerResponse answer(AnswerRequest r) { return call("answer", e -> e.answer(r), () -> { var x = local.answer(r); return new AnswerResponse(x.conversation_id(), x.rcmd_cntnt(), x.sources(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public SummaryResponse summary(SummaryRequest r) {
        if (pocSummary()) // 감정 흐름은 요약 뒤에 emotionOnly 로 따로 받는다 (요약을 기다리게 하지 않음)
            return pocCall("summarize", p -> p.summary(r), () -> { var y = local.summary(r); return new SummaryResponse(y.conversation_id(), y.inquiry(), y.action(), y.result(), AiApi.FALLBACK, y.elapsed_ms(), y.timing()); });
        return call("summary", e -> e.summary(r), () -> { var x = local.summary(r); return new SummaryResponse(x.conversation_id(), x.inquiry(), x.action(), x.result(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    /** 요약을 띄운 뒤 감정 흐름(발화별 감정 + Gemma 4 한 문장)만 AI 엔진에서 받는다. 실패하면 null. */
    public java.util.Map<String, Object> emotionOnly(SummaryRequest r) {
        if (remote == null || !breaker.allow()) return null;
        try { return remote.summary(r).emotion(); } catch (RuntimeException e) { return null; }
    }
    public QaScoreResponse qaScore(QaScoreRequest r) { return call("qa", qaEngine(), qaBreakerNow(), e -> e.qaScore(r), () -> { var x = local.qaScore(r); return new QaScoreResponse(x.conversation_id(), x.items(), x.total(), x.confidence(), x.comment(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public SearchResponse search(SearchRequest r) { return call("search", e -> e.search(r), () -> { var x = local.search(r); return new SearchResponse(x.items(), AiApi.FALLBACK, x.elapsed_ms(), x.timing()); }); }
    public KmsDoc kms(int n) { return call("kms", e -> e.kms(n), () -> local.kms(n)); }
    public IndexAccepted index(IndexRequest r) { return remote == null ? local.index(r) : remote.index(r); }
    public IndexJob indexJob(String id) { return remote == null ? local.indexJob(id) : remote.indexJob(id); }
    private volatile Health hCache; private volatile long hAt;
    /** 화면 머리글·시스템 상태용: 15초 동안 같은 결과를 쓴다 (엔진 /health 가 LLM 서버까지 확인해 1초 가까이 걸릴 수 있음). */
    public Health cachedHealth() {
        if (hCache == null || System.currentTimeMillis() - hAt > 15_000) { hCache = health(); hAt = System.currentTimeMillis(); }
        return hCache;
    }
    public Health health() {
        if (remote == null) return local.health();
        try { return remote.health(); } catch (RuntimeException e) { return new Health("down", "down", "not_ready", 0); }
    }

    /** AI QA 채점 서버 상태. 같은 서버면 health() 와 같다. */
    public Health qaHealth() {
        Engine q = qaEngine();
        if (q == null) return local.health();
        if (q == remote) return health();
        try { return q.health(); } catch (RuntimeException e) { return new Health("down", "down", "not_ready", 0); }
    }
}
