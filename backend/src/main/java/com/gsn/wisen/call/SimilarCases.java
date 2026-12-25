package com.gsn.wisen.call;

import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.*;
import java.util.stream.Collectors;

/**
 * 유사 상담 사례: 지금 고객 문의와 비슷한 지난 통화를 찾아 문의·처리·결과를 보여 준다.
 * 고객 발화의 TF-IDF 코사인(75%)과 상담유형 일치(25%)로 고르고, AI QA 점수가 낮은 통화는 처리 본보기로 쓰지 않는다.
 * 임베딩 서버를 쓰지 않고 메모리에서 계산하므로 통화 중 분석(분류·추천)을 늦추지 않는다. 내용은 모두 마스킹한 글이다.
 */
@Service
public class SimilarCases {
    /** 이 점수보다 낮은 통화는 사례로 보여 주지 않는다 */
    static final double MIN_QA = 80;
    static final double MIN_SIM = 0.18;
    private static final long REFRESH_MS = 600_000;

    /** 색인한 지난 통화. key 가 같으면(같은 대본·같은 문의) 한 건만 보여 준다 */
    record Case(String id, String key, String date, String title, String code, String type, double qa, String inquiry, String action, String result, Map<String, Double> tf, List<String> terms) {}
    public record Item(String callId, String date, String title, String type, int similarity, List<String> why, String inquiry, String action, String result) {}

    private final JdbcTemplate db; private final ObjectMapper json; private final SearchEngine engine; private final Summarizer summarizer;
    private volatile List<Case> cases = List.of(); private volatile Map<String, Integer> df = Map.of();
    private volatile long builtAt, builtCount = -1;

    public SimilarCases(JdbcTemplate db, ObjectMapper json, SearchEngine engine, Summarizer summarizer) { this.db = db; this.json = json; this.engine = engine; this.summarizer = summarizer; }

    private void refresh() {
        Long n = db.queryForObject("SELECT COUNT(*) FROM call_record", Long.class); long now = System.currentTimeMillis();
        if (n != null && n == builtCount && now - builtAt < REFRESH_MS) return;
        synchronized (this) {
            if (n != null && n == builtCount && System.currentTimeMillis() - builtAt < REFRESH_MS) return;
            List<Case> out = new ArrayList<>(); Map<String, Integer> d = new HashMap<>();
            for (var r : db.queryForList("SELECT id, call_date, scenario_id, title, total, lines_json, summary_json, qa_json FROM call_record WHERE total >= ? ORDER BY call_date DESC, call_time DESC", MIN_QA)) {
                try { Case c = toCase(r); if (c != null) { out.add(c); c.tf().keySet().forEach(t -> d.merge(t, 1, Integer::sum)); } } catch (RuntimeException ignored) { /* 깨진 기록은 건너뜀 */ }
            }
            cases = out; df = d; builtAt = now; builtCount = n == null ? 0 : n;
        }
    }

    private Case toCase(Map<String, Object> r) {
        List<Line> lines = json.readValue(String.valueOf(r.get("lines_json")), new TypeReference<List<Line>>() {});
        List<String> cust = customer(lines); if (cust.isEmpty()) return null;
        var sm = summarizer.summarize(lines, List.of(), List.of(), false);
        String inq = Text.mask(Summarizer.cut(cust.get(0))).text(), act = sm.action(), res = sm.result();
        if (r.get("summary_json") != null) { // 이 시스템에서 처리한 통화는 확정한 요약을 쓴다
            JsonNode s = json.readTree(String.valueOf(r.get("summary_json")));
            if (!s.path("action").asText("").isBlank()) { inq = mk(s.path("inquiry").asText(inq)); act = mk(s.path("action").asText()); res = mk(s.path("result").asText(res)); }
        }
        JsonNode q = r.get("qa_json") == null ? null : json.readTree(String.valueOf(r.get("qa_json")));
        String sc = r.get("scenario_id") == null ? "" : String.valueOf(r.get("scenario_id")), id = String.valueOf(r.get("id"));
        String all = String.join(" ", cust);
        return new Case(id, sc.isBlank() || "NEW".equals(sc) ? id : sc, String.valueOf(r.get("call_date")), String.valueOf(r.get("title")),
                q == null ? "" : q.path("code").asText(""), q == null ? "" : q.path("type").asText(""), ((Number) r.get("total")).doubleValue(), inq, act, res, tf(all), engine.terms(all));
    }

    private static String mk(String t) { return Text.mask(t).text(); }
    private static List<String> customer(List<Line> lines) { return lines.stream().filter(l -> "c".equals(l.r()) && !Text.isMeta(l.t())).map(Line::t).toList(); }
    private Map<String, Double> tf(String t) { Map<String, Double> m = new HashMap<>(); for (String k : engine.toks(t)) m.merge(k, 1.0, Double::sum); m.replaceAll((k, v) -> 1 + Math.log(v)); return m; }

    /** @param code 지금 통화의 상담유형 코드 (아직 없으면 null) */
    public List<Item> find(String callId, List<Line> lines, String code, int limit) {
        List<String> cust = customer(lines); if (cust.isEmpty()) return List.of();
        refresh();
        String tx = String.join(" ", cust); Map<String, Double> q = tf(tx); List<String> qTerms = engine.terms(tx);
        var type = code == null || code.isBlank() ? null : engine.type(code);
        record Hit(Case c, double s) {}
        Map<String, Hit> best = new HashMap<>();
        for (Case c : cases) {
            if (c.id().equals(callId)) continue;
            var ct = c.code().isBlank() ? null : engine.type(c.code());
            double t = type == null || ct == null ? 0 : code.equals(c.code()) ? 1 : type.l().equals(ct.l()) && type.m().equals(ct.m()) ? .5 : 0;
            double cos = cos(q, c.tf()), s = .75 * cos + .25 * t;
            if (s < MIN_SIM || cos <= 0) continue;
            Hit h = best.get(c.key());
            if (h == null || c.qa() > h.c().qa() || (c.qa() == h.c().qa() && s > h.s())) best.put(c.key(), new Hit(c, s)); // 같은 문의는 가장 잘 처리한 통화로
        }
        return best.values().stream().sorted(Comparator.comparingDouble((Hit h) -> -h.s())).limit(limit).map(h -> {
            Case c = h.c(); List<String> why = new ArrayList<>();
            if (type != null && code.equals(c.code())) why.add("같은 상담유형");
            String shared = qTerms.stream().filter(c.terms()::contains).limit(3).collect(Collectors.joining("·"));
            if (!shared.isEmpty()) why.add("같은 용어 " + shared);
            if (why.isEmpty()) why.add("비슷한 표현");
            return new Item(c.id(), c.date(), c.title(), c.type(), (int) Math.round(Math.min(1, h.s()) * 100), why, c.inquiry(), c.action(), c.result()); // AI QA 점수는 상담사에게 보이지 않으므로 넣지 않는다
        }).toList();
    }

    private double cos(Map<String, Double> a, Map<String, Double> b) {
        double ab = 0, aa = 0, bb = 0; int n = Math.max(1, cases.size());
        for (var e : a.entrySet()) { double w = e.getValue() * idf(e.getKey(), n); aa += w * w; Double v = b.get(e.getKey()); if (v != null) ab += w * v * idf(e.getKey(), n); }
        for (var e : b.entrySet()) { double w = e.getValue() * idf(e.getKey(), n); bb += w * w; }
        return aa == 0 || bb == 0 ? 0 : ab / Math.sqrt(aa * bb);
    }
    private double idf(String t, int n) { return Math.log(1 + (double) n / (1 + df.getOrDefault(t, 0))); }
}
