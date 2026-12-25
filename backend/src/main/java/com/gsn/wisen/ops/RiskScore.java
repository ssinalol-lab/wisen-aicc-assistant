package com.gsn.wisen.ops;

import java.util.*;

/**
 * 민원 위험도 점수 (0~100). 감지 이유 가중치 + 부정 감정(강도 반영) + 부정 감정 연속.
 * 가중치·임계값은 관리자가 정한다 (risk_rule.weight, risk_setting). 단독 HTML 의 offline/ops.ts score() 와 같은 규칙.
 */
public final class RiskScore {
    private RiskScore() {}

    /** 고객 발화 1건. sent = neg/pos/neu(없으면 null), lv = 감정 강도 1~3 (모르면 null) */
    public record Utt(int idx, String text, String sent, Integer lv) {}
    public record Rule(String name, String keywords, String excludes, int weight) {}
    public record Setting(int negPoint, int negCap, int streakN, int streakPoint, int repeatPoint, int warnAt, int highAt, String alertLevel) {}
    /** 점수에 더해진 이유 한 줄. segIdx = 근거 발화 (없으면 null) */
    public record Reason(String name, int points, String detail, Integer segIdx) {}
    public record Result(int score, String level, List<Reason> reasons, int warnAt, int highAt) {}

    public static Result compute(List<Utt> customer, List<Rule> rules, Setting st) {
        List<Reason> out = new ArrayList<>();
        for (Rule r : rules) {
            int n = 0; String word = null; Integer at = null;
            for (Utt u : customer) {
                String w = RiskService.hit(u.text(), r.keywords(), r.excludes());
                if (w == null) continue;
                if (n++ == 0) { word = w; at = u.idx(); }
            }
            if (n > 0 && r.weight() > 0) out.add(new Reason(r.name(), r.weight() + Math.min(3, n - 1) * st.repeatPoint(), "'" + word + "'" + (n > 1 ? " 외 " + (n - 1) + "회 더" : ""), at));
        }
        double neg = 0; int negN = 0, run = 0, maxRun = 0; Integer lastNeg = null;
        for (Utt u : customer) {
            if (u.sent() == null) continue;
            if (!"neg".equals(u.sent())) { run = 0; continue; }
            negN++; run++; maxRun = Math.max(maxRun, run); lastNeg = u.idx();
            int lv = u.lv() == null || u.lv() < 1 ? 2 : Math.min(3, u.lv());
            neg += st.negPoint() * lv / 2.0;
        }
        int np = (int) Math.min(st.negCap(), Math.round(neg));
        if (np > 0) out.add(new Reason("부정 감정", np, "고객 발화 " + negN + "회", lastNeg));
        if (maxRun >= st.streakN() && st.streakPoint() > 0) out.add(new Reason("심한 불만", st.streakPoint(), "부정 감정 " + maxRun + "회 연속", lastNeg));
        out.sort(Comparator.comparingInt((Reason x) -> -x.points()));
        int score = Math.min(100, out.stream().mapToInt(Reason::points).sum());
        return new Result(score, score >= st.highAt() ? "high" : score >= st.warnAt() ? "warn" : "ok", out, st.warnAt(), st.highAt());
    }

    public static int rank(String level) { return "high".equals(level) ? 2 : "warn".equals(level) ? 1 : 0; }
}
