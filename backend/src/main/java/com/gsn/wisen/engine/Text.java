package com.gsn.wisen.engine;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 데모(index.html)의 텍스트 유틸을 그대로 옮긴 것: 정규화, 토큰, 마스킹, 절차 추출. */
public final class Text {
    private Text() {}

    /** JS \b 와 같게 ASCII 단어 경계만 본다 (Java \b 는 한글도 단어 문자로 본다). */
    private static final String WB_L = "(?<![A-Za-z0-9_])", WB_R = "(?![A-Za-z0-9_])";

    public static final Pattern WORD = Pattern.compile("[가-힣]+|[a-z0-9.]+");
    public static final Pattern HANGUL = Pattern.compile("[가-힣]");
    public static final Pattern COND_RE = Pattern.compile("(\\d+(?:\\.\\d+)?)\\s*(영업일|개월|년|%|포인트|자리|원|회|시간|분|일)");
    private static final Pattern META = Pattern.compile("무엇을 도와|성함|생년월일 말씀|좋은 하루|궁금하신 점|^네[.,!]?\\s*$|^네 (알겠|감사)|감사합니다\\.?$");
    private static final Pattern META_ID = Pattern.compile("^[가-힣]{2,3}(이고요|이요)?,?\\s*\\d{6}");
    private static final Pattern STEP = Pattern.compile("^([0-9]+[.)]|[①-⑩]|[-▶■]|[0-9]차)");
    private static final Pattern STEP_STRIP = Pattern.compile("^([0-9]+[.)]|[-▶■]|[①-⑩])\\s*");
    private static final Pattern LEAD_SPLIT = Pattern.compile("\\[답변가이드\\]|\\[상담\\s?TIP\\]|📌", Pattern.CASE_INSENSITIVE);

    public record Syn(Pattern re, String to) {}
    public static final List<Syn> BASE_SYN = List.of(
            syn("비번", "비밀번호"), syn("로그인이?\\s*안", "로그인 오류 실패"), syn("잠겼|잠겨", "잠김 오류횟수 초기화"),
            new Syn(Pattern.compile("에이치\\s*포인트|h\\s*포인트|H포인트", Pattern.CASE_INSENSITIVE), "H.Point"),
            syn("핸드폰|휴대전화", "휴대폰"), syn("이지웰\\s*페이|페이 앱", "이지웰PAY 이지웰페이"), syn("복지샵|복지 샵", "복지SHOP"),
            syn("출고가?\\s*안|발송이?\\s*안", "출고지연"), syn("못 받|안 왔|안 와", "미수령 분실"), syn("쿠폰", "할인쿠폰 쿠폰"),
            syn("작년.*포인트|포인트.*작년", "제도마감 포인트"), syn("섞어서|같이 결제", "복합결제"), syn("돌려받", "환불"),
            syn("배송비가?\\s*결제", "배송비 결제 취소"), syn("불이익", "패널티"), syn("잃어버렸|잃어버림|분실했", "분실"));

    private static Syn syn(String re, String to) { return new Syn(Pattern.compile(re), to); }

    /** "고객 표현=표준 용어" 줄 목록을 동의어로 바꾼다. */
    public static List<Syn> userSyn(String text) {
        List<Syn> out = new ArrayList<>();
        if (text == null) return out;
        for (String ln : text.split("\n")) {
            int i = ln.indexOf('=');
            if (i < 1) continue;
            String a = ln.substring(0, i).trim(), b = ln.substring(i + 1).trim();
            if (!a.isEmpty() && !b.isEmpty())
                out.add(new Syn(Pattern.compile(Pattern.quote(a), Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE), b));
        }
        return out;
    }

    public static String norm(String s, List<Syn> syns) {
        s = String.valueOf(s);
        for (Syn x : syns) {
            Matcher m = x.re().matcher(s);
            s = m.replaceAll(mr -> Matcher.quoteReplacement(mr.group() + " " + x.to()));
        }
        return s.toLowerCase(Locale.ROOT);
    }

    public static List<String> words(String normed) {
        List<String> o = new ArrayList<>();
        Matcher m = WORD.matcher(normed);
        while (m.find()) o.add(m.group());
        return o;
    }

    /** 한글은 2글자 조각, 영문·숫자는 단어 그대로. */
    public static List<String> toks(String s, List<Syn> syns) {
        List<String> o = new ArrayList<>();
        for (String w : words(norm(s, syns))) {
            if (HANGUL.matcher(w).find()) {
                if (w.length() == 1) continue;
                for (int i = 0; i < w.length() - 1; i++) o.add(w.substring(i, i + 2));
            } else if (w.length() > 1) o.add(w.endsWith(".") ? w.substring(0, w.length() - 1) : w);
        }
        return o;
    }

    public record Masked(String text, int count) {}

    /** 마스킹 규칙 1개 (DB mask_rule). replacement 는 $1~$9 와 일반 글자만. */
    public record MaskRule(int id, String name, Pattern re, String replacement, boolean qaPii) {}

    /** DB 를 읽기 전(시험·기동 직후)에 쓰는 기본 규칙: 휴대폰 · 생년월일 6자리 · 사번 (V6 이전과 같음). */
    private static final List<MaskRule> BUILTIN = List.of(
            new MaskRule(5, "휴대폰 번호", Pattern.compile("(01[016789])[- ]?(\\d{3,4})[- ]?(\\d{4})"), "$1-****-$3", true),
            new MaskRule(9, "생년월일 6자리", Pattern.compile(WB_L + "(\\d{2})(\\d{4})" + WB_R), "$1****", true),
            new MaskRule(10, "사번", Pattern.compile(WB_L + "([A-Z])(\\d{2})(\\d{3})" + WB_R), "$1$2***", true));
    private static volatile List<MaskRule> rules = BUILTIN;

    /** 마스킹 규칙 교체 (MaskService 가 기동·저장 때 부름). 순서대로 적용한다. */
    public static void setMaskRules(List<MaskRule> list) { rules = List.copyOf(list); }
    public static List<MaskRule> maskRules() { return rules; }

    public static Masked mask(String t) { return mask(t, rules); }

    public static Masked mask(String t, List<MaskRule> list) {
        if (t == null) return new Masked("", 0);
        int[] c = {0};
        for (MaskRule r : list) {
            Matcher m = r.re().matcher(t);
            if (!m.find()) continue;
            t = m.replaceAll(mr -> { c[0]++; return Matcher.quoteReplacement(expand(r.replacement(), mr)); });
        }
        return new Masked(t, c[0]);
    }

    /** "$1-****-$3" 같은 템플릿을 그룹 값으로 채운다 (없는 그룹은 빈 문자열). */
    public static String expand(String tpl, java.util.regex.MatchResult m) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < tpl.length(); i++) {
            char ch = tpl.charAt(i);
            if (ch == '$' && i + 1 < tpl.length() && Character.isDigit(tpl.charAt(i + 1))) {
                int g = tpl.charAt(++i) - '0';
                String v = g <= m.groupCount() ? m.group(g) : null;
                if (v != null) b.append(v);
            } else b.append(ch);
        }
        return b.toString();
    }

    /** AI QA '개인정보 노출' 판정: qa_pii 로 표시한 규칙 중 하나라도 맞으면 true. */
    public static boolean hasPii(String t) {
        if (t == null) return false;
        for (MaskRule r : rules) if (r.qaPii() && r.re().matcher(t).find()) return true;
        return false;
    }

    public static boolean isMeta(String t) {
        return META.matcher(t).find() || META_ID.matcher(t).find();
    }

    public static List<String> steps(String a) {
        String[] parts = a.split("\\[답변가이드\\]");
        String g = parts.length > 1 && !parts[1].isEmpty() ? parts[1] : a;
        List<String> out = new ArrayList<>();
        for (String s : g.split("\n")) {
            s = s.trim();
            if (STEP.matcher(s).find() && s.length() > 4) out.add(STEP_STRIP.matcher(s).replaceFirst(""));
            if (out.size() >= 6) break;
        }
        return out;
    }

    public static String lead(String a) {
        return LEAD_SPLIT.split(a, 2)[0].trim();
    }

    public static List<String> condToks(String t) {
        LinkedHashSet<String> o = new LinkedHashSet<>();
        Matcher m = COND_RE.matcher(String.valueOf(t));
        while (m.find()) o.add(m.group(1) + m.group(2));
        return new ArrayList<>(o);
    }

    public static double r5(double x) { return Math.round(x * 2) / 2.0; }
}
