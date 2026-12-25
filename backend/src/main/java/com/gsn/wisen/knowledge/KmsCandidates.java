package com.gsn.wisen.knowledge;

import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.engine.Model.Doc;
import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import com.gsn.wisen.integration.ai.AiApi;
import com.gsn.wisen.integration.ai.AiEngines;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.*;

/**
 * 신규 지식 후보. 최근 통화에서 자주 들어오는데 맞는 FAQ 가 없는 문의를 묶어 FAQ 초안을 만든다 (매일 새벽 또는 [지금 찾기]).
 * 초안은 추천·검색에 쓰이지 않는다. 관리자가 고쳐서 승인할 때만 KnowledgeService.saveKms 로 등록하고 색인에 반영한다. 모델 재학습은 없다.
 */
@Service
public class KmsCandidates {
    private static final Logger log = LoggerFactory.getLogger(KmsCandidates.class);
    /** 최근 며칠 통화에서, 비슷한 문의가 몇 건 이상이면, 한 번에 몇 건까지 */
    static final int DAYS = 30, MIN_CALLS = 5, MAX_NEW = 5;
    /** 고객 발화 유사도: 같은 문의로 묶는 기준, 이미 있는 FAQ 가 답한다고 보는 기준 */
    static final double SAME = 0.35, COVERED = 0.22;
    private static final double GOOD_QA = 80;

    private final JdbcTemplate db; private final ObjectMapper json; private final SearchEngine engine; private final KnowledgeService ks; private final AiEngines ai; private final Audit audit;
    private volatile Map<String, Object> last = Map.of();

    public KmsCandidates(JdbcTemplate db, ObjectMapper json, SearchEngine engine, KnowledgeService ks, AiEngines ai, Audit audit) { this.db = db; this.json = json; this.engine = engine; this.ks = ks; this.ai = ai; this.audit = audit; }

    private record Call(String id, String date, String title, String code, Integer doc, double qa, List<Line> lines, String cust, Set<String> toks) {}

    @Scheduled(cron = "${wisen.kms-candidate.cron:0 0 3 * * *}", zone = "Asia/Seoul")
    public void nightly() { try { run("batch"); } catch (RuntimeException e) { log.warn("지식 후보 배치 실패: {}", e.getMessage()); } }

    public synchronized Map<String, Object> run(String actor) {
        List<Call> calls = recent(); Map<String, List<Call>> byCode = new LinkedHashMap<>();
        for (Call c : calls) byCode.computeIfAbsent(c.code(), k -> new ArrayList<>()).add(c);
        List<List<Call>> groups = new ArrayList<>(); int covered = 0, known = 0;
        for (List<Call> l : byCode.values()) groups.addAll(cluster(l));
        groups.removeIf(g -> g.size() < MIN_CALLS);
        groups.sort(Comparator.comparingInt((List<Call> g) -> -g.size()));
        List<Doc> faqs = engine.docs().stream().filter(d -> "faq".equals(d.k())).toList();
        var prev = db.queryForList("SELECT code, inquiry FROM kms_candidate WHERE status <> 'rejected' OR reviewed_at > ?", OffsetDateTime.now().minusDays(DAYS));
        int made = 0;
        for (List<Call> g : groups) {
            if (made >= MAX_NEW) break;
            Call top = g.stream().max(Comparator.comparingDouble(Call::qa)).orElseThrow();
            if (faqs.stream().anyMatch(d -> top.code().equals(d.c()) && sim(top.toks(), new HashSet<>(engine.toks(d.t() + " " + d.a()))) >= COVERED)) { covered++; continue; }
            if (prev.stream().anyMatch(p -> top.code().equals(p.get("code")) && sim(top.toks(), new HashSet<>(engine.toks(String.valueOf(p.get("inquiry"))))) >= SAME)) { known++; continue; }
            save(top, g); made++;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("at", OffsetDateTime.now()); out.put("scanned", calls.size()); out.put("groups", groups.size()); out.put("covered", covered); out.put("known", known); out.put("created", made);
        last = out; audit.log(actor, "kms", "신규 지식 후보 찾기: 통화 " + calls.size() + "건에서 " + made + "건");
        return out;
    }

    private List<Call> recent() {
        String from = LocalDate.now(ZoneId.of("Asia/Seoul")).minusDays(DAYS).toString(); List<Call> out = new ArrayList<>();
        for (var r : db.queryForList("SELECT id, call_date, title, total, lines_json, qa_json FROM call_record WHERE call_date >= ? ORDER BY call_date DESC, call_time DESC", from)) {
            try {
                JsonNode q = json.readTree(String.valueOf(r.get("qa_json"))); String code = q.path("code").asText(""); if (code.isBlank()) continue;
                List<Line> lines = json.readValue(String.valueOf(r.get("lines_json")), new TypeReference<List<Line>>() {}).stream().filter(l -> !Text.isMeta(l.t())).map(l -> new Line(l.r(), Text.mask(l.t()).text())).toList();
                String cust = String.join(" ", lines.stream().filter(l -> "c".equals(l.r())).map(Line::t).toList()); if (cust.isBlank()) continue;
                out.add(new Call(String.valueOf(r.get("id")), String.valueOf(r.get("call_date")), String.valueOf(r.get("title")), code, q.path("doc").isNumber() ? q.path("doc").asInt() : null, ((Number) r.get("total")).doubleValue(), lines, cust, new HashSet<>(engine.toks(cust))));
            } catch (RuntimeException ignored) { /* 깨진 기록은 건너뜀 */ }
        }
        return out;
    }

    private static List<List<Call>> cluster(List<Call> l) {
        List<List<Call>> gs = new ArrayList<>();
        for (Call c : l) { var g = gs.stream().filter(x -> sim(x.get(0).toks(), c.toks()) >= SAME).findFirst(); if (g.isPresent()) g.get().add(c); else gs.add(new ArrayList<>(List.of(c))); }
        return gs;
    }
    /** 겹치는 조각 비율 (작은 쪽 기준) */
    static double sim(Set<String> a, Set<String> b) { if (a.isEmpty() || b.isEmpty()) return 0; int n = 0; for (String x : a) if (b.contains(x)) n++; return (double) n / Math.min(a.size(), b.size()); }

    private void save(Call top, List<Call> g) {
        List<Call> best = g.stream().filter(c -> c.qa() >= GOOD_QA).sorted(Comparator.comparingDouble((Call c) -> -c.qa())).limit(3).toList(); if (best.isEmpty()) best = List.of(top);
        Doc doc = top.doc() == null ? null : engine.doc(top.doc());
        var d = ai.draft(new AiApi.DraftRequest(best.stream().map(c -> c.lines().stream().map(l -> Map.of("c".equals(l.r()) ? "customer" : "agent", l.t())).toList()).toList(), top.code(), doc == null ? List.of() : List.of(doc.n()), null));
        String title = d == null ? ruleTitle(top) : d.title(), answer = d == null ? ruleAnswer(top, doc) : d.answer();
        String ev = json.writeValueAsString(g.stream().limit(5).map(c -> Map.of("id", c.id(), "date", c.date(), "title", c.title())).toList());
        db.update("INSERT INTO kms_candidate (status, kind, code, title, answer, reason, inquiry, calls_json, call_count, ref_kms, made_by, created_at) VALUES ('draft','faq',?,?,?,?,?,?,?,?,?,?)",
                top.code(), cut(Text.mask(title).text(), 300), cut(Text.mask(answer).text(), 20000), "최근 " + DAYS + "일 비슷한 문의 " + g.size() + "건 · 맞는 FAQ 없음", cut(top.cust(), 2000), ev, g.size(), doc == null ? null : doc.n(), d == null ? "rule" : "engine", OffsetDateTime.now());
    }

    static String ruleTitle(Call c) { String t = c.lines().stream().filter(l -> "c".equals(l.r())).map(Line::t).findFirst().orElse(c.title()); return cut(t.trim(), 120); }
    /** sLLM 을 쓸 수 없을 때: 품질이 가장 좋은 통화의 상담사 안내 문장과 상담에 쓰인 지식을 그대로 모은다 */
    static String ruleAnswer(Call c, Doc doc) {
        List<String> a = c.lines().stream().filter(l -> "a".equals(l.r())).map(l -> l.t().replaceFirst("^(불편을 드려 (정말 )?죄송합니다\\.|확인 감사합니다\\.|확인되었습니다\\.)\\s*", "")).filter(t -> t.length() >= 10).distinct().toList();
        StringBuilder b = new StringBuilder("[상담사 안내 내용]\n"); for (int i = 0; i < a.size(); i++) b.append(i + 1).append(". ").append(a.get(i)).append('\n');
        if (doc != null) b.append("\n[참고 지식] #").append(doc.n()).append(' ').append(doc.t());
        return b.toString().trim();
    }
    private static String cut(String s, int n) { return s == null ? null : s.length() > n ? s.substring(0, n) : s; }

    // ---------- 검토 ----------
    public Map<String, Object> list() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", db.queryForList("SELECT * FROM kms_candidate ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, id DESC").stream().map(this::row).toList());
        out.put("last", last); out.put("days", DAYS); out.put("minCalls", MIN_CALLS);
        return out;
    }
    private Map<String, Object> row(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>(); var t = r.get("code") == null ? null : engine.type(String.valueOf(r.get("code")));
        m.put("id", ((Number) r.get("id")).longValue()); m.put("status", r.get("status")); m.put("kind", r.get("kind")); m.put("code", r.get("code")); m.put("path", t == null ? "" : t.l() + " > " + t.m() + " > " + t.s());
        m.put("title", r.get("title")); m.put("answer", r.get("answer")); m.put("reason", r.get("reason")); m.put("inquiry", r.get("inquiry")); m.put("callCount", r.get("call_count")); m.put("refKms", r.get("ref_kms")); m.put("madeBy", r.get("made_by"));
        m.put("calls", r.get("calls_json") == null ? List.of() : json.readValue(String.valueOf(r.get("calls_json")), new TypeReference<List<Map<String, Object>>>() {}));
        m.put("createdAt", String.valueOf(r.get("created_at"))); m.put("reviewer", r.get("reviewer")); m.put("reviewedAt", r.get("reviewed_at") == null ? null : String.valueOf(r.get("reviewed_at"))); m.put("note", r.get("note")); m.put("kmsNo", r.get("kms_no"));
        return m;
    }

    public record EditInput(String title, String answer, String code, String kind) {}
    private Map<String, Object> draft(long id) {
        var l = db.queryForList("SELECT * FROM kms_candidate WHERE id = ?", id); if (l.isEmpty()) throw ApiException.notFound("지식 후보 " + id);
        if (!"draft".equals(l.get(0).get("status"))) throw ApiException.bad("이미 처리한 후보입니다"); return l.get(0);
    }
    @Transactional
    public Map<String, Object> edit(long id, EditInput in) {
        draft(id);
        if (in.title() == null || in.title().isBlank() || in.answer() == null || in.answer().isBlank()) throw ApiException.bad("질문과 답변을 입력하세요");
        if (in.kind() != null && !Set.of("faq", "doc").contains(in.kind())) throw ApiException.bad("구분은 faq 또는 doc 입니다");
        db.update("UPDATE kms_candidate SET title = ?, answer = ?, code = ?, kind = ? WHERE id = ?", cut(in.title().trim(), 300), cut(in.answer(), 20000), in.code(), in.kind() == null ? "faq" : in.kind(), id);
        return Map.of("ok", true);
    }
    /** 승인: 지식으로 등록하고 검색·추천 색인에 바로 반영한다 */
    @Transactional
    public Map<String, Object> approve(long id, EditInput in, String actorId, String actorName) {
        if (in != null && in.title() != null) edit(id, in);
        var r = draft(id);
        // 같은 후보를 두 사람이 동시에 승인해도 한 번만 등록
        if (db.update("UPDATE kms_candidate SET status = 'approved', reviewer = ?, reviewed_at = ? WHERE id = ? AND status = 'draft'", actorName, OffsetDateTime.now(), id) == 0) throw ApiException.bad("이미 처리한 후보입니다");
        Doc d = ks.saveKms(new KnowledgeService.KmsInput(null, String.valueOf(r.get("title")), String.valueOf(r.get("answer")), (String) r.get("code"), "", "", String.valueOf(r.get("kind"))), actorId);
        db.update("UPDATE kms_candidate SET kms_no = ? WHERE id = ?", d.n(), id);
        return Map.of("ok", true, "kmsNo", d.n());
    }
    public Map<String, Object> reject(long id, String note, String actorId, String actorName) {
        var r = draft(id);
        db.update("UPDATE kms_candidate SET status = 'rejected', reviewer = ?, reviewed_at = ?, note = ? WHERE id = ? AND status = 'draft'", actorName, OffsetDateTime.now(), cut(note == null ? "" : note.trim(), 300), id);
        audit.log(actorId, "kms", "지식 후보 반려: " + r.get("title"));
        return Map.of("ok", true);
    }
}
