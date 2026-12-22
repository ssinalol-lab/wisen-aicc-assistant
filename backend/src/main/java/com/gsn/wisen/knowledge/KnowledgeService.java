package com.gsn.wisen.knowledge;

import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.knowledge.KnowledgeRepos.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.InputStream;
import java.time.Instant;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 상담지식·상담유형·검색 설정·피드백 관리와 재색인(데모 merge + buildIndex). */
@Service
public class KnowledgeService {
    private final KmsRepo kms; private final TypeRepo types; private final SettingRepo settings; private final FeedbackRepo feedback;
    private final SearchEngine engine; private final Audit audit; private final ObjectMapper json;
    private final com.gsn.wisen.dict.DictRepos.KeywordRepo keywords;
    @org.springframework.beans.factory.annotation.Autowired(required = false) private org.springframework.context.ApplicationEventPublisher events;
    @org.springframework.beans.factory.annotation.Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;

    /** KMS 한 건이 바뀌거나(deleted=false) 지워졌을 때. AI 엔진 서버 색인 반영용 (integration.ai.KmsEngineSync). */
    public record KmsChanged(int n, boolean deleted) {}

    private void changed(int n, boolean deleted) { if (events != null) events.publishEvent(new KmsChanged(n, deleted)); }

    /** 상담유형이 바뀌었을 때 (AI 엔진 서버 분류 사전 갱신용). */
    public record TypesChanged() {}

    private void typesChanged() { if (events != null) events.publishEvent(new TypesChanged()); }

    public KnowledgeService(KmsRepo kms, TypeRepo types, SettingRepo settings, FeedbackRepo feedback, SearchEngine engine, Audit audit, ObjectMapper json, com.gsn.wisen.dict.DictRepos.KeywordRepo keywords) {
        this.keywords = keywords; this.kms = kms; this.types = types; this.settings = settings; this.feedback = feedback; this.engine = engine; this.audit = audit; this.json = json;
    }

    /** 검색 설정 행이 없으면 만든다. KMS 139건·상담유형 135개는 db/migration 시드 SQL로 들어간다. */
    @Transactional
    public void ensureSetting() { if (settings.count() == 0) settings.save(new SettingEntity()); }

    public SettingEntity setting() { return settings.findById(1).orElseGet(() -> settings.save(new SettingEntity())); }

    /** 데모 merge(): 유형 코드로 경로를 맞추고, 기준일·제목 중복을 계산한다. */
    public List<Doc> docs() {
        Map<String, TypeEntity> byC = new HashMap<>(); Map<String, String> byPath = new HashMap<>();
        for (TypeEntity t : types.findAll()) { byC.put(t.code, t); byPath.put(t.large + ">" + t.middle + ">" + t.small, t.code); }
        List<KmsEntity> list = new ArrayList<>(kms.findAll()); list.sort(Comparator.comparing(e -> e.n));
        Pattern dt = Pattern.compile("(20\\d\\d)[.\\-/](\\d{1,2})[.\\-/](\\d{1,2})");
        Map<String, List<Integer>> g = new HashMap<>();
        for (KmsEntity e : list) g.computeIfAbsent(e.title.replaceAll("\\s", ""), k -> new ArrayList<>()).add(e.n);
        List<Doc> out = new ArrayList<>();
        for (KmsEntity e : list) {
            String c = e.code == null ? "" : e.code, p = e.path == null ? "" : e.path;
            if (c.isEmpty() || !byC.containsKey(c)) {
                String key = String.join(">", Arrays.stream(p.split(">")).map(String::trim).toList());
                c = byPath.getOrDefault(key, "");
            } else { TypeEntity t = byC.get(c); p = t.large + " > " + t.middle + " > " + t.small; }
            Matcher m = dt.matcher(e.answer); String d = m.find() ? m.group(1) + "." + pad(m.group(2)) + "." + pad(m.group(3)) : "";
            List<Integer> dup = g.get(e.title.replaceAll("\\s", "")).stream().filter(x -> !x.equals(e.n)).toList();
            out.add(new Doc(e.n, e.title, e.answer, p, c, nz(e.channel), nz(e.conflict), d, dup, nz(e.source), e.kind == null ? "doc" : e.kind));
        }
        return out;
    }

    public List<TypeCode> typeCodes() {
        return types.findAll().stream().sorted(Comparator.comparing(t -> t.code)).map(t -> new TypeCode(t.code, t.large, t.middle, t.small)).toList();
    }

    public Map<Integer, Integer> feedbackMap() {
        Map<Integer, Integer> m = new HashMap<>(); for (FeedbackEntity f : feedback.findAll()) if (f.score != 0) m.put(f.kmsNo, f.score); return m;
    }

    public SearchEngine.Stats reindex() {
        SettingEntity s = setting();
        // 업무용어 = 키워드 관리(keyword, term) + 이전 방식 검색 설정 terms. 제외어 = keyword(stop). 키워드 사전이 비어 있으면 코드 기본값
        var kw = keywords.findAll().stream().filter(k -> k.active).sorted(Comparator.comparing(k -> k.id)).toList();
        String terms = String.join("\n", kw.stream().filter(k -> "term".equals(k.kind)).map(k -> k.word).toList()) + (s.terms == null || s.terms.isBlank() ? "" : "\n" + s.terms);
        String stops = keywords.count() == 0 ? null : String.join("\n", kw.stream().filter(k -> "stop".equals(k.kind)).map(k -> k.word).toList());
        return engine.rebuild(docs(), typeCodes(), new Settings(s.alpha, s.topk, s.minScore, s.synonyms, terms, stops), feedbackMap());
    }

    // ---------- KMS ----------
    /** kind: faq · doc (null 이면 기존 값 유지, 신규는 doc) */
    public record KmsInput(Integer n, String title, String answer, String code, String channel, String conflict, String kind) {}

    @Transactional
    public Doc saveKms(KmsInput in, String actor) {
        if (in.title() == null || in.title().isBlank()) throw ApiException.bad("제목을 입력하세요");
        KmsEntity e = in.n() == null ? null : kms.findById(in.n()).orElse(null);
        boolean isNew = e == null;
        if (isNew) { e = new KmsEntity(); e.n = in.n() != null ? in.n() : kms.findAll().stream().mapToInt(x -> x.n).max().orElse(0) + 1; e.source = "신규"; }
        else if ("원본".equals(e.source)) e.source = "수정";
        e.title = in.title().trim(); e.answer = nz(in.answer()); e.code = nz(in.code()); e.channel = nz(in.channel()); e.conflict = nz(in.conflict());
        if (in.kind() != null && !in.kind().isBlank()) { if (!Set.of("faq", "doc").contains(in.kind())) throw ApiException.bad("구분은 faq 또는 doc 입니다"); e.kind = in.kind(); } else if (e.kind == null) e.kind = "doc";
        TypeEntity t = e.code.isEmpty() ? null : types.findById(e.code).orElse(null);
        e.path = t == null ? nz(e.path) : t.large + " > " + t.middle + " > " + t.small; e.updatedAt = Instant.now();
        kms.save(e);
        audit.log(actor, "kms", (isNew ? "지식 추가" : "지식 수정") + ": #" + e.n + " " + e.title);
        reindex(); changed(e.n, false);
        final int n = e.n;
        return docs().stream().filter(d -> d.n() == n).findFirst().orElseThrow();
    }

    @Transactional
    public void deleteKms(int n, String actor) {
        KmsEntity e = kms.findById(n).orElseThrow(() -> ApiException.notFound("지식 #" + n));
        kms.delete(e); audit.log(actor, "kms", "지식 삭제: #" + n + " " + e.title); reindex(); changed(n, true);
    }

    @Transactional
    public Doc revertKms(int n, String actor) throws Exception {
        KmsEntity e = kms.findById(n).orElseThrow(() -> ApiException.notFound("지식 #" + n));
        if (e.original == null) throw ApiException.bad("원본이 없는 지식입니다");
        JsonNode o = json.readTree(e.original);
        e.title = o.get("t").asText(); e.answer = o.get("a").asText(); e.path = o.get("p").asText(); e.code = o.get("c").asText(); e.channel = o.get("ch").asText(); e.conflict = o.path("x").asText("");
        e.source = "원본"; kms.save(e); audit.log(actor, "kms", "원본으로 되돌림: #" + n); reindex(); changed(n, false);
        return docs().stream().filter(d -> d.n() == n).findFirst().orElseThrow();
    }

    // ---------- BMT 원본 복구 (kms_baseline·consult_type_baseline, V7) ----------
    private static final String COLS = "n, title, answer, path, code, channel, conflict, source, original, kind";

    /** 현재 KMS·상담유형이 BMT 원본과 얼마나 다른지: 추가(원본에 없음)·수정·삭제(원본에만 있음) 번호/코드. */
    public Map<String, Object> baselineDiff() {
        Map<String, Object> k = diff(sig("SELECT n, title, answer, code, channel, conflict, kind FROM kms_baseline"), sig("SELECT n, title, answer, code, channel, conflict, kind FROM kms_doc"));
        Map<String, Object> t = diff(sig("SELECT code, large, middle, small FROM consult_type_baseline"), sig("SELECT code, large, middle, small FROM consult_type"));
        Object at = jdbc.queryForList("SELECT MIN(captured_at) AS at FROM kms_baseline").get(0).get("at");
        return Map.of("kms", k, "types", t, "same", Boolean.TRUE.equals(k.get("same")) && Boolean.TRUE.equals(t.get("same")), "capturedAt", String.valueOf(at));
    }

    private static Map<String, Object> diff(Map<String, String> base, Map<String, String> cur) {
        Comparator<String> c = Comparator.comparing((String x) -> x.length()).thenComparing(x -> x);
        List<String> added = cur.keySet().stream().filter(n -> !base.containsKey(n)).sorted(c).toList();
        List<String> removed = base.keySet().stream().filter(n -> !cur.containsKey(n)).sorted(c).toList();
        List<String> changed = base.keySet().stream().filter(n -> cur.containsKey(n) && !cur.get(n).equals(base.get(n))).sorted(c).toList();
        return Map.of("baseline", base.size(), "current", cur.size(), "added", added, "changed", changed, "removed", removed, "same", added.isEmpty() && changed.isEmpty() && removed.isEmpty());
    }

    private Map<String, String> sig(String sql) {
        Map<String, String> m = new HashMap<>();
        jdbc.query(sql, rs -> {
            int cols = rs.getMetaData().getColumnCount(); StringBuilder b = new StringBuilder();
            for (int i = 2; i <= cols; i++) b.append(nz(rs.getString(i))).append('\u0001');
            m.put(rs.getString(1), b.toString());
        });
        return m;
    }

    /**
     * KMS·상담유형 전체를 BMT 원본으로: 추가한 것은 지우고, 바뀌거나 지운 것은 원본으로 다시 넣는다.
     * AI 엔진 서버에는 바뀐 KMS 번호만 알리고(색인·임베딩), 상담유형이 바뀌었으면 전체 동기화를 요청한다.
     */
    @Transactional
    @SuppressWarnings("unchecked")
    public Map<String, Object> restoreBaseline(String actor) {
        Map<String, Object> d = baselineDiff();
        Map<String, Object> k = (Map<String, Object>) d.get("kms"), t = (Map<String, Object>) d.get("types");
        List<String> ka = (List<String>) k.get("added"), kc = (List<String>) k.get("changed"), kr = (List<String>) k.get("removed");
        boolean kDiff = !Boolean.TRUE.equals(k.get("same")), tDiff = !Boolean.TRUE.equals(t.get("same"));
        if (tDiff) {
            jdbc.update("DELETE FROM consult_type");
            jdbc.update("INSERT INTO consult_type (code, large, middle, small, source) SELECT code, large, middle, small, source FROM consult_type_baseline");
        }
        if (kDiff) {
            jdbc.update("DELETE FROM kms_doc");
            jdbc.update("INSERT INTO kms_doc (" + COLS + ", updated_at) SELECT " + COLS + ", CURRENT_TIMESTAMP FROM kms_baseline");
        }
        if (kDiff || tDiff) {
            audit.log(actor, "kms", "BMT 원본으로 전체 복구: 지식 추가분 삭제 " + ka.size() + "·수정분 복구 " + kc.size() + "·삭제분 복구 " + kr.size()
                    + "건, 상담유형 추가분 삭제 " + ((List<?>) t.get("added")).size() + "·수정분 복구 " + ((List<?>) t.get("changed")).size() + "·삭제분 복구 " + ((List<?>) t.get("removed")).size() + "건");
            reindex();
            for (String n : ka) changed(Integer.parseInt(n), true);
            for (String n : kc) changed(Integer.parseInt(n), false);
            for (String n : kr) changed(Integer.parseInt(n), false);
            if (tDiff) typesChanged();
        }
        return Map.of("restored", kDiff || tDiff, "kms", k, "types", t);
    }

    // ---------- 상담유형 ----------
    public record TypeInput(String code, String large, String middle, String small) {}

    @Transactional
    public TypeCode saveType(TypeInput in, String actor) {
        if (in.code() == null || !in.code().matches("[A-Za-z0-9]{4,20}")) throw ApiException.bad("소분류 코드를 확인하세요");
        TypeEntity e = types.findById(in.code()).orElse(null); boolean isNew = e == null;
        if (isNew) { e = new TypeEntity(); e.code = in.code(); e.source = "신규"; } else if ("원본".equals(e.source)) e.source = "수정";
        e.large = nz(in.large()); e.middle = nz(in.middle()); e.small = nz(in.small()); types.save(e);
        audit.log(actor, "types", (isNew ? "유형 추가" : "유형 수정") + ": " + e.code + " " + e.large + ">" + e.middle + ">" + e.small);
        reindex(); typesChanged();
        return new TypeCode(e.code, e.large, e.middle, e.small);
    }

    @Transactional
    public void deleteType(String code, String actor) {
        TypeEntity e = types.findById(code).orElseThrow(() -> ApiException.notFound("유형 " + code));
        types.delete(e); audit.log(actor, "types", "유형 삭제: " + code); reindex(); typesChanged();
    }

    public List<Map<String, Object>> typeRows() {
        Map<String, Long> cnt = new HashMap<>(); for (Doc d : docs()) if (!d.c().isEmpty()) cnt.merge(d.c(), 1L, Long::sum);
        return types.findAll().stream().sorted(Comparator.comparing(t -> t.code)).map(t -> Map.<String, Object>of(
                "code", t.code, "large", t.large, "middle", t.middle, "small", t.small, "source", nz(t.source), "kmsCount", cnt.getOrDefault(t.code, 0L))).toList();
    }

    // ---------- 설정·사전·피드백 ----------
    @Transactional
    public SettingEntity saveSettings(Double alpha, Integer topk, Double minScore, String syn, String terms, String actor) {
        SettingEntity s = setting(); List<String> ch = new ArrayList<>();
        if (alpha != null) { s.alpha = Math.max(0, Math.min(1, alpha)); ch.add("키워드↔의미 " + s.alpha); }
        if (topk != null) { s.topk = Math.max(1, Math.min(10, topk)); ch.add("추천 개수 " + s.topk); }
        if (minScore != null) { s.minScore = Math.max(0, Math.min(1, minScore)); ch.add("최소 적합도 " + s.minScore); }
        if (syn != null) { s.synonyms = syn; ch.add("동의어 " + syn.lines().filter(l -> l.contains("=")).count() + "줄"); }
        if (terms != null) { s.terms = terms; ch.add("업무용어 " + Arrays.stream(terms.split("[\\n,]")).filter(x -> x.trim().length() > 1).count() + "개"); }
        settings.save(s); audit.log(actor, "search", "검색 설정 저장: " + String.join(", ", ch)); reindex();
        return s;
    }

    @Transactional
    public Map<Integer, Integer> vote(int n, int v, String actor) {
        FeedbackEntity f = feedback.findById(n).orElseGet(() -> { FeedbackEntity x = new FeedbackEntity(); x.kmsNo = n; return x; });
        f.score += v > 0 ? 1 : -1; feedback.save(f);
        audit.log(actor, "feedback", "피드백: KMS #" + n + " " + (v > 0 ? "적합" : "부적합"));
        reindex(); return feedbackMap();
    }

    @Transactional
    public void resetFeedback(String actor) { feedback.deleteAll(); audit.log(actor, "feedback", "피드백 초기화"); reindex(); }


    private static String pad(String s) { return s.length() == 1 ? "0" + s : s; }
    private static String nz(String s) { return s == null ? "" : s; }
}
