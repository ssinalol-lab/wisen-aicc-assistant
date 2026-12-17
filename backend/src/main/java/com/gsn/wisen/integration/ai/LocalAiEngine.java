package com.gsn.wisen.integration.ai;

import com.gsn.wisen.call.Summarizer;
import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import com.gsn.wisen.integration.ai.AiApi.*;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 백엔드 내장 AI 엔진: 같은 계약을 규칙 엔진(BM25 + n-gram 벡터, 업무용어 사전, 정형 요약)으로 채운다.
 * sLLM 을 쓰지 않으므로 timing.llm_ms 는 0 이다. 원격 엔진이 실패할 때의 대체 경로이기도 하다.
 */
@Component
public class LocalAiEngine implements Engine {
    private final SearchEngine engine; private final Summarizer summarizer; private final com.gsn.wisen.qa.QaScorer scorer;
    private final Map<String, IndexJob> jobs = new ConcurrentHashMap<>();
    private static final Pattern NO = Pattern.compile("#(\\d{1,4})");

    public LocalAiEngine(SearchEngine engine, Summarizer summarizer, com.gsn.wisen.qa.QaScorer scorer) { this.engine = engine; this.summarizer = summarizer; this.scorer = scorer; }

    static List<Line> lines(List<Map<String, String>> h) {
        List<Line> out = new ArrayList<>();
        if (h != null) for (Map<String, String> m : h) {
            if (m == null) continue;
            if (m.get("customer") != null) out.add(new Line("c", m.get("customer")));
            else if (m.get("agent") != null) out.add(new Line("a", m.get("agent")));
        }
        return out;
    }

    private static long ms(long t0) { return Math.round((System.nanoTime() - t0) / 1e6); }
    private static String date(String d) { return d == null || d.isBlank() ? null : d.replace('.', '-'); }

    /** 중복 묶음의 대표 = 번호가 가장 작은 문서. */
    private int rep(Doc d) { int r = d.n(); for (int x : d.dup()) r = Math.min(r, x); return r; }

    private List<Related> related(Doc d) {
        List<Related> out = new ArrayList<>();
        for (int x : d.dup()) out.add(new Related(x, "중복", null));
        if (d.x() != null && !d.x().isBlank()) {
            Matcher m = NO.matcher(d.x()); boolean any = false;
            while (m.find()) { int n = Integer.parseInt(m.group(1)); if (n != d.n() && engine.doc(n) != null) { out.add(new Related(n, "상충", d.x())); any = true; } }
            if (!any) out.add(new Related(d.n(), "상충", d.x()));
        }
        return out;
    }

    private List<Hit> hits(List<Line> lines, String typeCode) {
        List<Hit> rs = new ArrayList<>(engine.search(engine.qOf(lines), engine.qTx(lines)));
        if (typeCode != null && !typeCode.isBlank() && !rs.isEmpty()) {
            double mx = rs.get(0).s();
            rs = new ArrayList<>(rs.stream().map(h -> h.d().c().equals(typeCode) ? new Hit(h.d(), h.s() + .1 * mx, h.bm(), h.cos(), h.ch()) : h).toList());
            rs.sort((a, b) -> Double.compare(b.s(), a.s()));
        }
        // 중복 묶음은 대표 문서 하나로
        List<Hit> out = new ArrayList<>(); Set<Integer> seen = new HashSet<>();
        for (Hit h : rs) { int r = rep(h.d()); if (seen.add(r)) { Doc d = engine.doc(r); out.add(d == null || d == h.d() ? h : new Hit(d, h.s(), h.bm(), h.cos(), h.ch())); } }
        return out;
    }

    private static void needText(String v, String field, int max, String cid) {
        if (v == null || v.isBlank()) throw EngineError.required(field, cid);
        if (v.length() > max) throw EngineError.tooLong(field, max, cid);
    }

    @Override public TaResponse ta(TaRequest r) {
        long t0 = System.nanoTime(); List<Line> L = lines(r.history());
        if (L.stream().noneMatch(l -> "c".equals(l.r()))) throw EngineError.required("history(고객 발화)", r.conversation_id());
        List<Hit> rs = engine.search(engine.qOf(L), engine.qTx(L)); List<Intent> it = engine.intent(rs, L);
        Category cat = it.isEmpty() ? null : new Category(it.get(0).t().c(), it.get(0).t().l(), it.get(0).t().m(), it.get(0).t().s());
        List<Candidate> cands = null;
        if (Boolean.TRUE.equals(r.with_candidates())) {
            cands = new ArrayList<>(); int k = 0;
            for (Intent i : it) cands.add(new Candidate(++k, i.t().c(), i.t().l() + " > " + i.t().m() + " > " + i.t().s(), Math.min(95, i.p())));
        }
        List<String> kw = engine.terms(String.join(" ", L.stream().filter(l -> !Text.isMeta(l.t())).map(Line::t).toList()));
        return new TaResponse(r.conversation_id(), cat, cands, kw.subList(0, Math.min(6, kw.size())), AiApi.OK, ms(t0));
    }

    @Override public RecommendResponse recommend(RecommendRequest r) {
        long t0 = System.nanoTime(); String cid = r.conversation_id();
        needText(r.cntnt(), "cntnt", 2000, cid);
        if (r.history() == null) throw EngineError.invalid("history 필드가 없습니다 (없으면 [])", cid);
        int k = r.top_k() == null ? 3 : r.top_k(); if (k < 1 || k > 10) throw EngineError.invalid("top_k는 1~10입니다", cid);
        List<Line> L = new ArrayList<>(lines(r.history()));
        if (L.isEmpty() || !L.get(L.size() - 1).t().equals(r.cntnt())) L.add(new Line("c", r.cntnt()));
        List<Hit> rs = hits(L, r.type_code()); long tr = ms(t0);
        List<Source> src = rs.stream().limit(k).map(h -> new Source(h.d().n(), h.d().t())).toList();
        List<String> steps = rs.isEmpty() ? List.of() : Text.steps(rs.get(0).d().a());
        return new RecommendResponse(cid, src, steps, AiApi.OK, ms(t0), new Timing(tr, 0L));
    }

    @Override public AnswerResponse answer(AnswerRequest r) {
        long t0 = System.nanoTime(); String cid = r.conversation_id();
        needText(r.cntnt(), "cntnt", 2000, cid);
        if (r.history() == null) throw EngineError.invalid("history 필드가 없습니다 (없으면 [])", cid);
        if (r.kms_nos() == null || r.kms_nos().isEmpty()) throw EngineError.required("kms_nos", cid);
        if (r.kms_nos().size() > 5) throw EngineError.invalid("kms_nos는 1~5개입니다", cid);
        List<Doc> ds = new ArrayList<>(); for (int n : r.kms_nos()) { Doc d = engine.doc(n); if (d == null) throw EngineError.kms(n, cid); ds.add(d); }
        String lead = Text.lead(ds.get(0).a()).replaceAll("\\s+", " ").trim();
        if (lead.length() > 400) lead = lead.substring(0, 400);
        return new AnswerResponse(cid, lead, lead.isEmpty() ? List.of() : List.of(new Source(ds.get(0).n(), ds.get(0).t())), lead.isEmpty() ? AiApi.PARTIAL : AiApi.OK, ms(t0), new Timing(null, 0L));
    }

    @Override public SummaryResponse summary(SummaryRequest r) {
        long t0 = System.nanoTime(); String cid = r.conversation_id(); List<Line> L = lines(r.history());
        if (L.stream().noneMatch(l -> "c".equals(l.r())) || L.stream().noneMatch(l -> "a".equals(l.r()))) throw EngineError.required("history(고객·상담사 발화)", cid);
        if (String.join("", L.stream().map(Line::t).toList()).length() > 20_000) throw EngineError.tooLong("history", 20_000, cid);
        if (r.kms_refs() != null) { if (r.kms_refs().size() > 10) throw EngineError.invalid("kms_refs는 최대 10개입니다", cid); for (int n : r.kms_refs()) if (engine.doc(n) == null) throw EngineError.kms(n, cid); }
        List<Hit> rs = engine.search(engine.qOf(L), engine.qTx(L)); List<Intent> it = engine.intent(rs, L);
        Summarizer.Summary s = summarizer.summarize(L, rs, it, false);
        String st = s.inquiry().isBlank() || s.action().isBlank() || s.result().isBlank() ? AiApi.PARTIAL : AiApi.OK;
        return new SummaryResponse(cid, cut(s.inquiry(), 300), cut(s.action(), 500), cut(s.result(), 300), st, ms(t0), new Timing(null, 0L));
    }

    /** 규칙 엔진 채점: 요청의 평가기준으로 Rubric 을 만들어 QaScorer 로 채점한다. */
    /**
     * 규칙 엔진 채점: 요청의 평가기준으로 Rubric 을 만들어 QaScorer 로 채점한다.
     * 검사 순서는 AI QA 채점 API v1.0.0 과 같다: 형식(422) → 발화 유무(400) → 길이(400) → 평가 항목 유무(422) → KMS(404).
     */
    @Override public QaScoreResponse qaScore(QaScoreRequest r) {
        long t0 = System.nanoTime(); String cid = r.conversation_id();
        // 1. 형식 (422)
        if (cid == null || cid.isBlank()) throw EngineError.invalid("conversation_id는 필수 항목입니다.", null);
        if (cid.length() > 100) throw EngineError.invalid("conversation_id는 100자 이하입니다.", cid);
        if (r.history() == null) throw EngineError.invalid("history는 필수 항목입니다.", cid);
        if (r.rubric() == null) throw EngineError.invalid("rubric은 필수 항목입니다.", cid);
        Set<String> methods = Set.of("kw_all", "kw_any", "kw_ban", "order", "kms", "cond"), scopes = Set.of("all", "first", "last");
        List<RubricItem> ri = r.rubric().items() == null ? List.of() : r.rubric().items();
        for (int k = 0; k < ri.size(); k++) {
            RubricItem i = ri.get(k); String at = "rubric.items." + k + ".";
            if (i.id() == null || !i.id().matches("[A-Za-z0-9_-]{1,50}")) throw EngineError.invalid(at + "id: [A-Za-z0-9_-] 1~50자", cid);
            if (i.weight() < 0 || i.weight() > 100) throw EngineError.invalid(at + "weight: 0~100", cid);
            if (i.method() != null && !methods.contains(i.method())) throw EngineError.invalid(at + "method: Input should be 'kw_all', 'kw_any', 'kw_ban', 'order', 'kms' or 'cond'", cid);
            if (i.scope() != null && !scopes.contains(i.scope())) throw EngineError.invalid(at + "scope: Input should be 'all', 'first' or 'last'", cid);
            if (i.scope_count() != null && i.scope_count() < 0) throw EngineError.invalid(at + "scope_count: 0 이상", cid);
        }
        // 2~3. 발화 유무·길이 (400)
        List<Line> L = lines(r.history());
        if (L.stream().noneMatch(l -> "c".equals(l.r())) || L.stream().noneMatch(l -> "a".equals(l.r()))) throw EngineError.required("history(고객·상담사 발화)", cid);
        if (String.join("", L.stream().map(Line::t).toList()).length() > 20_000) throw EngineError.tooLong("history", 20_000, cid);
        // 4. 평가 항목 유무 (422)
        if (ri.isEmpty()) throw EngineError.invalid("rubric.items는 필수 항목입니다.", cid);
        // 5. KMS (404)
        if (r.kms_refs() != null) for (int n : r.kms_refs()) if (engine.doc(n) == null) throw EngineError.kms(n, cid);
        List<com.gsn.wisen.qa.Rubric.Item> items = new ArrayList<>();
        for (RubricItem i : ri)
            items.add(new com.gsn.wisen.qa.Rubric.Item(i.id(), nz(i.area()), nz(i.name()), i.weight(), i.method() == null ? "kw_any" : i.method(), i.scope() == null ? "all" : i.scope(),
                    i.scope_count() == null ? 0 : i.scope_count(), nz(i.keywords()), nz(i.tip()), Boolean.TRUE.equals(i.critical()), true));
        var def = com.gsn.wisen.qa.Rubric.defaults();
        var rub = new com.gsn.wisen.qa.Rubric(nz(r.rubric().id()), "", def.std(), r.rubric().version() == null ? 1 : r.rubric().version(), items, def.th());
        var res = scorer.score(L, rub, null, null);
        // 3.4 점수 보정: 0.5점 단위·0~배점, 근거는 범위 안·중복 제거·오름차순·최대 8개, 사유·총평 200자
        Map<String, Integer> w = new HashMap<>(); for (var i : items) w.put(i.id(), i.w());
        List<ItemScore> out = res.items().stream().map(x -> {
            Double sc = x.sc() == null ? null : Math.max(0, Math.min(w.getOrDefault(x.id(), 0), Math.round(x.sc() * 2) / 2.0));
            List<Integer> ev = x.ev() == null ? List.of() : x.ev().stream().filter(v -> v != null && v >= 0 && v < L.size()).distinct().sorted().limit(8).toList();
            return new ItemScore(x.id(), sc, cut(x.why(), 200), ev);
        }).toList();
        double tw = Math.max(1, items.stream().mapToInt(com.gsn.wisen.qa.Rubric.Item::w).sum());
        double total = Math.round(10 * out.stream().mapToDouble(x -> x.score() == null ? 0 : x.score()).sum() * 100 / tw) / 10.0;
        boolean pend = out.stream().anyMatch(x -> x.score() == null);
        return new QaScoreResponse(cid, out, total, Math.max(0, Math.min(100, res.conf())), cut(String.join(" ", res.notes()), 200), pend ? AiApi.PARTIAL : AiApi.OK, ms(t0), new Timing(null, 0L));
    }

    private static String nz(String s) { return s == null ? "" : s; }

    private static String cut(String s, int n) { return s == null ? "" : s.length() > n ? s.substring(0, n) : s; }

    @Override public SearchResponse search(SearchRequest r) {
        long t0 = System.nanoTime();
        needText(r.query(), "query", 500, null);
        int k = r.top_k() == null ? 3 : r.top_k(); if (k < 1 || k > 20) throw EngineError.invalid("top_k는 1~20입니다", null);
        var q = engine.qOfText(r.query()); List<Hit> rs = new ArrayList<>(engine.search(q, r.query()));
        List<SearchItem> items = new ArrayList<>(); Set<Integer> seen = new HashSet<>();
        for (Hit h : rs) {
            int rp = rep(h.d()); if (!seen.add(rp)) continue; Doc d = engine.doc(rp); if (d == null) d = h.d();
            items.add(new SearchItem(d.n(), d.t(), Math.round(Math.min(1, h.s()) * 100) / 100.0, date(d.d()), true, related(d)));
            if (items.size() >= k) break;
        }
        long tr = ms(t0);
        return new SearchResponse(items, AiApi.OK, tr, new Timing(tr, 0L));
    }

    @Override public KmsDoc kms(int n) { Doc d = engine.doc(n); if (d == null) throw EngineError.kms(n, null); return new KmsDoc(d.n(), d.t(), d.a()); }

    @Override public IndexAccepted index(IndexRequest r) {
        long t0 = System.nanoTime();
        List<Doc> ds = new ArrayList<>();
        if (r == null || r.kms_nos() == null || r.kms_nos().isEmpty()) ds.addAll(engine.docs());
        else for (int n : r.kms_nos()) { Doc d = engine.doc(n); if (d == null) throw EngineError.kms(n, null); ds.add(d); }
        List<IndexResult> res = ds.stream().map(d -> {
            List<String> st = Text.steps(d.a());
            return new IndexResult(d.n(), st, date(d.d()), rep(d) == d.n(), related(d), d.a().contains("[답변가이드]") ? AiApi.OK : AiApi.PARTIAL);
        }).toList();
        String id = "idx_" + LocalDate.now().toString().replace("-", "") + "_" + String.format("%02d", jobs.size() + 1);
        jobs.put(id, new IndexJob(id, "done", res.size(), res.size(), res, ms(t0)));
        return new IndexAccepted(id, res.size(), "queued");
    }

    @Override public IndexJob indexJob(String jobId) { IndexJob j = jobs.get(jobId); if (j == null) throw new EngineError(404, "JOB_NOT_FOUND", "작업 " + jobId + "이 없습니다.", null); return j; }

    @Override public Health health() { var st = engine.stats(); return new Health("ok", "down", st == null ? "not_ready" : "ready", st == null ? 0 : st.docs(), "local-rule"); }
}
