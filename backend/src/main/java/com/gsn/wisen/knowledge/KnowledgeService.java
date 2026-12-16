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

    public KnowledgeService(KmsRepo kms, TypeRepo types, SettingRepo settings, FeedbackRepo feedback, SearchEngine engine, Audit audit, ObjectMapper json) {
        this.kms = kms; this.types = types; this.settings = settings; this.feedback = feedback; this.engine = engine; this.audit = audit; this.json = json;
    }

    /** 처음 기동 시 데모의 KMS 139건·상담유형 135개를 적재한다. */
    @Transactional
    public void seedIfEmpty() throws Exception {
        if (kms.count() > 0) return;
        try (InputStream in = new ClassPathResource("seed/kms-types.json").getInputStream()) {
            JsonNode root = json.readTree(in);
            for (JsonNode t : root.get("T")) {
                TypeEntity e = new TypeEntity(); e.code = t.get("c").asText(); e.large = t.get("l").asText(); e.middle = t.get("m").asText(); e.small = t.get("s").asText(); e.source = "원본";
                types.save(e);
            }
            for (JsonNode d : root.get("K")) {
                KmsEntity e = new KmsEntity(); e.n = d.get("n").asInt(); e.title = d.get("t").asText(); e.answer = d.get("a").asText(); e.path = d.get("p").asText();
                e.code = d.get("c").asText(); e.channel = d.get("ch").asText(); e.conflict = d.path("x").asText(""); e.source = "원본"; e.updatedAt = Instant.now();
                e.original = json.writeValueAsString(Map.of("t", e.title, "a", e.answer, "p", e.path, "c", e.code, "ch", e.channel, "x", e.conflict));
                kms.save(e);
            }
        }
        if (settings.count() == 0) settings.save(new SettingEntity());
    }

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
            out.add(new Doc(e.n, e.title, e.answer, p, c, nz(e.channel), nz(e.conflict), d, dup, nz(e.source)));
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
        return engine.rebuild(docs(), typeCodes(), new Settings(s.alpha, s.topk, s.minScore, s.synonyms, s.terms), feedbackMap());
    }

    // ---------- KMS ----------
    public record KmsInput(Integer n, String title, String answer, String code, String channel, String conflict) {}

    @Transactional
    public Doc saveKms(KmsInput in, String actor) {
        if (in.title() == null || in.title().isBlank()) throw ApiException.bad("제목을 입력하세요");
        KmsEntity e = in.n() == null ? null : kms.findById(in.n()).orElse(null);
        boolean isNew = e == null;
        if (isNew) { e = new KmsEntity(); e.n = in.n() != null ? in.n() : kms.findAll().stream().mapToInt(x -> x.n).max().orElse(0) + 1; e.source = "신규"; }
        else if ("원본".equals(e.source)) e.source = "수정";
        e.title = in.title().trim(); e.answer = nz(in.answer()); e.code = nz(in.code()); e.channel = nz(in.channel()); e.conflict = nz(in.conflict());
        TypeEntity t = e.code.isEmpty() ? null : types.findById(e.code).orElse(null);
        e.path = t == null ? nz(e.path) : t.large + " > " + t.middle + " > " + t.small; e.updatedAt = Instant.now();
        kms.save(e);
        audit.log(actor, "kms", (isNew ? "지식 추가" : "지식 수정") + ": #" + e.n + " " + e.title);
        reindex();
        final int n = e.n;
        return docs().stream().filter(d -> d.n() == n).findFirst().orElseThrow();
    }

    @Transactional
    public void deleteKms(int n, String actor) {
        KmsEntity e = kms.findById(n).orElseThrow(() -> ApiException.notFound("지식 #" + n));
        kms.delete(e); audit.log(actor, "kms", "지식 삭제: #" + n + " " + e.title); reindex();
    }

    @Transactional
    public Doc revertKms(int n, String actor) throws Exception {
        KmsEntity e = kms.findById(n).orElseThrow(() -> ApiException.notFound("지식 #" + n));
        if (e.original == null) throw ApiException.bad("원본이 없는 지식입니다");
        JsonNode o = json.readTree(e.original);
        e.title = o.get("t").asText(); e.answer = o.get("a").asText(); e.path = o.get("p").asText(); e.code = o.get("c").asText(); e.channel = o.get("ch").asText(); e.conflict = o.path("x").asText("");
        e.source = "원본"; kms.save(e); audit.log(actor, "kms", "원본으로 되돌림: #" + n); reindex();
        return docs().stream().filter(d -> d.n() == n).findFirst().orElseThrow();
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
        reindex();
        return new TypeCode(e.code, e.large, e.middle, e.small);
    }

    @Transactional
    public void deleteType(String code, String actor) {
        TypeEntity e = types.findById(code).orElseThrow(() -> ApiException.notFound("유형 " + code));
        types.delete(e); audit.log(actor, "types", "유형 삭제: " + code); reindex();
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
