package com.gsn.wisen.dict;

import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.dict.DictRepos.KeywordRepo;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.knowledge.KnowledgeService;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;

/** 키워드 관리: 업무용어·제외어 등록, 지금 적용 중인 업무용어(출처 포함), STT 커스텀 어휘 내보내기. 저장하면 재색인. */
@Service
public class KeywordService {
    public static final Set<String> KINDS = Set.of("term", "stop");
    /** Amazon Connect(Contact Lens) 한국어 커스텀 어휘 Phrase: 한글·a-z·하이픈·마침표만 (숫자·공백 불가) */
    private static final Pattern STT_OK = Pattern.compile("^[가-힣a-zA-Z][가-힣a-zA-Z.\\-]*$");
    private final KeywordRepo repo; private final KnowledgeService ks; private final SearchEngine engine; private final Audit audit;

    public KeywordService(KeywordRepo repo, KnowledgeService ks, SearchEngine engine, Audit audit) { this.repo = repo; this.ks = ks; this.engine = engine; this.audit = audit; }

    public List<KeywordEntity> list() {
        List<KeywordEntity> l = new ArrayList<>(repo.findAll());
        l.sort(Comparator.comparing((KeywordEntity e) -> e.kind).reversed().thenComparing(e -> e.id));
        return l;
    }

    private void check(KeywordEntity in, Integer id) {
        if (in.word == null || in.word.isBlank()) throw ApiException.bad("키워드를 입력하세요");
        if (in.word.trim().length() > 60) throw ApiException.bad("키워드는 60자까지입니다");
        if (in.word.contains(",") || in.word.contains("\n")) throw ApiException.bad("키워드에 쉼표·줄바꿈은 쓸 수 없습니다 (하나씩 등록하거나 [여러 개 추가]를 쓰세요)");
        if (!KINDS.contains(in.kind)) throw ApiException.bad("구분은 term(업무용어) 또는 stop(제외어)입니다");
        String w = in.word.trim();
        for (KeywordEntity e : repo.findAll())
            if (e.kind.equals(in.kind) && e.word.equals(w) && !e.id.equals(id)) throw ApiException.bad("이미 등록된 " + ("term".equals(in.kind) ? "업무용어" : "제외어") + "입니다: " + w);
    }

    public KeywordEntity save(Integer id, KeywordEntity in, String actor) {
        check(in, id);
        KeywordEntity e = id == null ? new KeywordEntity() : repo.findById(id).orElseThrow(() -> ApiException.notFound("키워드 " + id));
        boolean isNew = id == null;
        if (isNew) e.id = nextId();
        fill(e, in, actor);
        repo.save(e); ks.reindex();
        audit.log(actor, "keyword", (isNew ? "키워드 추가" : "키워드 수정") + ": " + label(e) + " " + e.word + (e.active ? "" : " (사용 안 함)"));
        return e;
    }

    /** 여러 개 한 번에 추가 (쉼표·줄바꿈). 이미 있는 것은 건너뛴다. */
    public Map<String, Object> addMany(String kind, String words, String category, String actor) {
        if (!KINDS.contains(kind)) throw ApiException.bad("구분은 term(업무용어) 또는 stop(제외어)입니다");
        Set<String> have = new HashSet<>(); for (KeywordEntity e : repo.findAll()) if (e.kind.equals(kind)) have.add(e.word);
        List<String> added = new ArrayList<>(), skipped = new ArrayList<>();
        int id = nextId();
        for (String w : String.valueOf(words).split("[\\n,]")) {
            w = w.trim();
            if (w.isEmpty()) continue;
            if (w.length() > 60) { skipped.add(w); continue; }
            if (!have.add(w)) { skipped.add(w); continue; }
            KeywordEntity e = new KeywordEntity(); e.id = id++; e.word = w; e.kind = kind; e.category = cut(nz(category), 20); e.stt = "term".equals(kind);
            e.updatedAt = Instant.now(); e.updatedBy = actor; repo.save(e); added.add(w);
        }
        if (added.isEmpty() && skipped.isEmpty()) throw ApiException.bad("추가할 키워드를 입력하세요");
        if (!added.isEmpty()) { ks.reindex(); audit.log(actor, "keyword", label(kind) + " " + added.size() + "개 추가: " + String.join(", ", added.subList(0, Math.min(20, added.size())))); }
        return Map.of("added", added, "skipped", skipped);
    }

    public void delete(int id, String actor) {
        KeywordEntity e = repo.findById(id).orElseThrow(() -> ApiException.notFound("키워드 " + id));
        repo.delete(e); ks.reindex();
        audit.log(actor, "keyword", "키워드 삭제: " + label(e) + " " + e.word);
    }

    /** 지금 적용 중인 업무용어 (상담유형·KMS 말머리 자동 + 등록), 제외어 때문에 빠진 자동 후보. */
    public Map<String, Object> effective() {
        Map<String, String> src = engine.termSources();
        Map<String, Integer> regId = new HashMap<>();
        for (KeywordEntity e : repo.findAll()) if ("term".equals(e.kind) && e.active) regId.put(e.word, e.id);
        List<Map<String, Object>> terms = new ArrayList<>();
        int[] c = new int[3];
        for (var en : src.entrySet()) {
            String s = en.getValue(); c["type".equals(s) ? 0 : "kms".equals(s) ? 1 : 2]++;
            Map<String, Object> m = new LinkedHashMap<>(); m.put("word", en.getKey()); m.put("source", s);
            if (regId.containsKey(en.getKey())) m.put("id", regId.get(en.getKey()));
            terms.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("total", terms.size()); out.put("bySource", Map.of("type", c[0], "kms", c[1], "user", c[2]));
        out.put("terms", terms); out.put("excluded", engine.excludedTerms());
        return out;
    }

    /** Contact Lens(Amazon Connect) 커스텀 어휘 파일: Phrase\tIPA\tSoundsLike\tDisplayAs. 쓸 수 없는 표기는 skipped 로. */
    public Map<String, Object> vocabulary() {
        StringBuilder b = new StringBuilder("Phrase\tIPA\tSoundsLike\tDisplayAs\n");
        List<Map<String, Object>> skipped = new ArrayList<>(); int n = 0;
        for (KeywordEntity e : list()) {
            if (!"term".equals(e.kind) || !e.active || !e.stt) continue;
            String phrase = e.word.replace(' ', '-');
            if (!STT_OK.matcher(phrase).matches() || phrase.endsWith(".") || phrase.contains("..")) { skipped.add(Map.of("id", e.id, "word", e.word, "why", "한글·영문·하이픈·마침표만 쓸 수 있음 (숫자·공백·기호 불가)")); continue; }
            String low = phrase.toLowerCase(Locale.ROOT);
            String disp = e.display == null || e.display.isBlank() ? (low.equals(e.word) ? "" : e.word) : e.display.trim();
            b.append(low).append("\t\t\t").append(disp).append('\n'); n++;
        }
        byte[] bytes = b.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("count", n); out.put("bytes", bytes.length); out.put("limitBytes", 50 * 1024); out.put("skipped", skipped); out.put("text", b.toString());
        return out;
    }

    private void fill(KeywordEntity e, KeywordEntity in, String actor) {
        e.word = in.word.trim(); e.kind = in.kind; e.category = cut(nz(in.category).trim(), 20); e.display = cut(nz(in.display).trim(), 60);
        e.stt = "term".equals(in.kind) && in.stt; e.active = in.active; e.memo = cut(nz(in.memo), 200); e.updatedAt = Instant.now(); e.updatedBy = actor;
    }
    private int nextId() { return repo.findAll().stream().mapToInt(x -> x.id).max().orElse(0) + 1; }
    private static String label(KeywordEntity e) { return label(e.kind); }
    private static String label(String kind) { return "term".equals(kind) ? "업무용어" : "제외어"; }
    private static String nz(String s) { return s == null ? "" : s; }
    private static String cut(String s, int n) { return s.length() > n ? s.substring(0, n) : s; }
}
