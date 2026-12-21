package com.gsn.wisen.dict;

import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.dict.DictRepos.MaskRuleRepo;
import com.gsn.wisen.engine.Text;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/** 개인정보 마스킹 규칙 관리. 저장하면 바로 Text.mask(화면·저장·엔진 전송·AI QA 판정)에 반영한다. */
@Service
public class MaskService {
    /** replacement: $1~$9 와 일반 글자만 (\ 와 그 밖의 $ 금지) */
    private static final Pattern TPL = Pattern.compile("^(?:[^$\\\\]|\\$[1-9])*$");
    /** JavaScript 와 다르게 동작하는 Java 전용 문법은 막는다 (단독 HTML 데모가 같은 규칙을 브라우저에서 돌림) */
    private static final Pattern JAVA_ONLY = Pattern.compile("\\\\[AZzGhHvVR]|\\(\\?[imsux-]+[):]|\\\\p\\{|\\[\\[|&&|\\(\\?<[A-Za-z]|\\(\\?>|\\*\\+|\\+\\+|\\?\\+");
    private final MaskRuleRepo repo; private final Audit audit;

    public MaskService(MaskRuleRepo repo, Audit audit) { this.repo = repo; this.audit = audit; }

    public List<MaskRuleEntity> list() {
        List<MaskRuleEntity> l = new ArrayList<>(repo.findAll());
        l.sort(Comparator.comparingInt((MaskRuleEntity e) -> e.sortNo).thenComparing(e -> e.id));
        return l;
    }

    /** DB 규칙을 읽어 Text 에 넣는다. 잘못된 규칙은 건너뛴다. */
    public int reload() {
        List<Text.MaskRule> out = new ArrayList<>();
        for (MaskRuleEntity e : list()) {
            if (!e.active) continue;
            try { out.add(compile(e)); } catch (RuntimeException ignored) { }
        }
        Text.setMaskRules(out);
        return out.size();
    }

    private static Text.MaskRule compile(MaskRuleEntity e) {
        return new Text.MaskRule(e.id == null ? 0 : e.id, e.name, Pattern.compile(e.pattern), e.replacement, e.qaPii);
    }

    private static void validate(MaskRuleEntity in) {
        if (in.name == null || in.name.isBlank()) throw ApiException.bad("이름을 입력하세요");
        if (in.pattern == null || in.pattern.isBlank()) throw ApiException.bad("정규식을 입력하세요");
        if (in.replacement == null || in.replacement.isEmpty()) throw ApiException.bad("마스킹 형식을 입력하세요 (예: $1-****-$3)");
        if (in.pattern.length() > 500) throw ApiException.bad("정규식은 500자까지입니다");
        if (!TPL.matcher(in.replacement).matches()) throw ApiException.bad("마스킹 형식에는 $1~$9 와 일반 글자만 쓸 수 있습니다");
        if (JAVA_ONLY.matcher(in.pattern).find()) throw ApiException.bad("브라우저(JavaScript)와 다르게 동작하는 정규식 문법입니다. \\d, [ ], ( ), (?<! ), (?! ), {n,m} 같은 공통 문법만 쓰세요");
        Pattern p;
        try { p = Pattern.compile(in.pattern); } catch (PatternSyntaxException x) { throw ApiException.bad("정규식 오류: " + x.getDescription()); }
        int groups = p.matcher("").groupCount();
        Matcher g = Pattern.compile("\\$([1-9])").matcher(in.replacement);
        while (g.find()) if (Integer.parseInt(g.group(1)) > groups) throw ApiException.bad("마스킹 형식의 $" + g.group(1) + " 에 해당하는 괄호 그룹이 정규식에 없습니다 (그룹 " + groups + "개)");
        if (p.matcher("").find()) throw ApiException.bad("빈 문자열에도 맞는 정규식은 쓸 수 없습니다");
        if (in.sample != null && !in.sample.isBlank()) {
            Text.Masked m = Text.mask(in.sample, List.of(compile(in)));
            if (m.count() == 0) throw ApiException.bad("예시 문장에서 가릴 부분을 찾지 못했습니다. 정규식이나 예시를 확인하세요");
        }
    }

    public MaskRuleEntity save(Integer id, MaskRuleEntity in, String actor) {
        validate(in);
        MaskRuleEntity e = id == null ? new MaskRuleEntity() : repo.findById(id).orElseThrow(() -> ApiException.notFound("마스킹 규칙 " + id));
        boolean isNew = id == null;
        if (isNew) e.id = repo.findAll().stream().mapToInt(x -> x.id).max().orElse(0) + 1;
        e.name = cut(in.name.trim(), 40); e.pattern = in.pattern; e.replacement = cut(in.replacement, 100); e.sample = cut(nz(in.sample), 200);
        e.sortNo = in.sortNo; e.qaPii = in.qaPii; e.active = in.active; e.memo = cut(nz(in.memo), 300); e.updatedAt = Instant.now(); e.updatedBy = actor;
        repo.save(e); reload();
        audit.log(actor, "mask", (isNew ? "마스킹 규칙 추가" : "마스킹 규칙 수정") + ": #" + e.id + " " + e.name + (e.active ? "" : " (사용 안 함)"));
        return e;
    }

    public void delete(int id, String actor) {
        MaskRuleEntity e = repo.findById(id).orElseThrow(() -> ApiException.notFound("마스킹 규칙 " + id));
        repo.delete(e); reload();
        audit.log(actor, "mask", "마스킹 규칙 삭제: #" + id + " " + e.name);
    }

    /** 시험: 문장을 넣으면 마스킹 결과와 규칙별 건수. rule 을 주면 저장 전 규칙 하나만 (검사 포함) 시험한다. */
    public Map<String, Object> test(String text, MaskRuleEntity rule) {
        if (text == null || text.isBlank()) throw ApiException.bad("시험할 문장을 입력하세요");
        if (text.length() > 5000) throw ApiException.bad("5,000자까지 시험할 수 있습니다");
        List<Text.MaskRule> rs;
        if (rule != null) { MaskRuleEntity r = copy(rule); r.sample = null; validate(r); rs = List.of(compile(r)); }
        else rs = Text.maskRules();
        List<Map<String, Object>> hits = new ArrayList<>();
        String t = text; int total = 0;
        for (Text.MaskRule r : rs) {
            Text.Masked m = Text.mask(t, List.of(r));
            if (m.count() > 0) { hits.add(Map.of("id", r.id(), "name", r.name(), "count", m.count())); total += m.count(); t = m.text(); }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("masked", t); out.put("count", total); out.put("hits", hits); out.put("qaPii", rule == null && Text.hasPii(text));
        return out;
    }

    private static MaskRuleEntity copy(MaskRuleEntity r) {
        MaskRuleEntity c = new MaskRuleEntity(); c.id = r.id; c.name = r.name == null || r.name.isBlank() ? "시험" : r.name; c.pattern = r.pattern; c.replacement = r.replacement; c.qaPii = r.qaPii; c.active = true; return c;
    }
    private static String nz(String s) { return s == null ? "" : s; }
    private static String cut(String s, int n) { return s.length() > n ? s.substring(0, n) : s; }
}
