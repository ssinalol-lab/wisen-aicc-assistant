package com.gsn.wisen.qa;

import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.regex.Pattern;

/** 데모 scoreCall() 규칙 엔진. live=true 면 통화 중 실시간 점검(종료 후 항목은 pending). */
@Component
public class QaScorer {
    private final SearchEngine engine;

    public QaScorer(SearchEngine engine) { this.engine = engine; }

    public record ItemScore(String id, String n, String a, int w, Double sc, String why, List<Integer> ev, boolean flag, boolean crit, boolean pend) {}

    public record Result(List<ItemScore> items, double total, int conf, List<String> notes, List<String> reasons, String status,
                         Integer doc, String docTitle, String code, String type, String path, String grade, boolean pass, String engine) {}

    private record AL(String t, int i) {}

    public List<ItemScore> live(List<Line> lines, Rubric rub) { return score(lines, rub, true, null, null).items(); }

    public Result score(List<Line> lines, Rubric rub, List<Hit> rs, List<Intent> it) { return score(lines, rub, false, rs, it); }

    private Result score(List<Line> lines, Rubric rub, boolean live, List<Hit> rs, List<Intent> it) {
        List<AL> A = new ArrayList<>();
        for (int i = 0; i < lines.size(); i++) if ("a".equals(lines.get(i).r())) A.add(new AL(lines.get(i).t(), i));
        if (rs == null && !live) { rs = engine.search(engine.qOf(lines), engine.qTx(lines)); it = engine.intent(rs, lines); }
        Hit top = rs != null && !rs.isEmpty() ? rs.get(0) : null;
        List<ItemScore> items = new ArrayList<>(); int conf = 92; List<String> notes = new ArrayList<>();
        for (Rubric.Item I : rub.items()) {
            if (!I.on()) continue;
            int w = I.w(); double sc = w; String why = ""; List<Integer> ev = new ArrayList<>(); boolean flag = false, pend = false;
            int k = I.k() > 0 ? I.k() : 1;
            List<AL> pool = "first".equals(I.s()) ? A.subList(0, Math.min(k, A.size())) : "last".equals(I.s()) ? A.subList(Math.max(0, A.size() - k), A.size()) : A;
            List<String> groups = Arrays.stream(String.valueOf(I.kw()).split("\n")).map(String::trim).filter(x -> !x.isEmpty()).toList();
            List<Pattern> gs = groups.stream().map(g -> Pattern.compile(String.join("|", Arrays.stream(g.split("\\|")).map(String::trim).filter(x -> !x.isEmpty()).map(Pattern::quote).toList()))).toList();
            switch (I.m()) {
                case "ipcc" -> why = "IPCC 통계로 별도 산출";
                case "kw_all" -> {
                    // 끝인사(마지막 발화): 통화 중에는 표현이 다 나오면 완료, 아니면 아직 (종료 후 확정)
                    if (live && "last".equals(I.s()) && !(!pool.isEmpty() && gs.stream().allMatch(g -> pool.stream().anyMatch(l -> g.matcher(l.t()).find())))) pend = true;
                    else if (pool.isEmpty()) { pend = live; sc = 0; why = "상담사 발화 없음"; }
                    else {
                        List<String> miss = new ArrayList<>(); int m = 0;
                        for (int gi = 0; gi < gs.size(); gi++) {
                            Pattern g = gs.get(gi); AL h = pool.stream().filter(l -> g.matcher(l.t()).find()).findFirst().orElse(null);
                            if (h != null) { m++; ev.add(h.i()); } else miss.add(groups.get(gi).split("\\|")[0]);
                        }
                        sc = gs.isEmpty() ? w : Text.r5((double) w * m / gs.size());
                        why = miss.isEmpty() ? "모두 이행" : "빠진 표현: " + String.join(", ", miss);
                    }
                }
                case "kw_any" -> {
                    AL h = pool.stream().filter(l -> gs.stream().anyMatch(g -> g.matcher(l.t()).find())).findFirst().orElse(null);
                    if (h != null) { ev.add(h.i()); why = "이행"; } else if (live) { pend = true; sc = 0; } else { sc = 0; why = "해당 표현 없음"; }
                }
                case "kw_ban" -> {
                    List<AL> h = pool.stream().filter(l -> gs.stream().anyMatch(g -> g.matcher(l.t()).find())).toList();
                    if (!h.isEmpty()) {
                        sc = 0; flag = true; h.forEach(x -> ev.add(x.i()));
                        String hit = ""; for (Pattern g : gs) { var mm = g.matcher(h.get(0).t()); if (mm.find()) { hit = mm.group(); break; } }
                        why = "“" + hit + "” 감지";
                    } else why = "감지 없음";
                }
                case "order" -> {
                    int kk = I.k() > 0 ? I.k() : 3; int j = -1;
                    for (int q = 0; q < A.size(); q++) { final String t = A.get(q).t(); if (gs.stream().anyMatch(g -> g.matcher(t).find())) { j = q; break; } }
                    if (j < 0) { if (live && A.size() < kk) { pend = true; sc = 0; } else { sc = 0; why = "미이행"; } }
                    else { ev.add(A.get(j).i()); if (j < kk) why = (j + 1) + "번째 상담사 발화에서 이행"; else { sc = Text.r5(w / 2.0); why = "늦게 확인 (" + (j + 1) + "번째 발화)"; } }
                }
                case "pii" -> {
                    List<AL> h = A.stream().filter(l -> Text.hasPii(l.t())).toList();
                    if (!h.isEmpty()) { sc = 0; flag = true; h.forEach(x -> ev.add(x.i())); why = "상담사가 개인정보 전체를 말함"; } else why = "복창 없음";
                }
                case "kms" -> {
                    if (live) pend = true;
                    else if (top == null) { why = "추천 지식 없음 · 판단 보류"; conf -= 25; }
                    else {
                        String at = String.join(" ", A.stream().filter(l -> !Text.isMeta(l.t()) && !l.t().contains("본인 확인") && !l.t().contains("성함")).map(AL::t).toList());
                        double lo = .1, hi = .3; double sm = engine.simDocScore(at, top.d().n(), null)[0];
                        double x = Math.max(0, Math.min(1, (sm - lo) / (hi - lo)));
                        sc = Text.r5(w * x); why = x >= 1 ? String.format("KMS #%d 내용대로 안내함 (유사도 %.2f)", top.d().n(), sm) : x <= 0 ? String.format("상담사 안내에 KMS #%d 핵심 내용이 없음 (유사도 %.2f)", top.d().n(), sm) : String.format("KMS #%d 내용 중 일부만 안내함 (유사도 %.2f)", top.d().n(), sm);
                        if (sm > lo && sm < lo + (hi - lo) * .55) { conf -= 30; notes.add("KMS 일치 판단 근거가 약함"); }
                        A.stream().filter(l -> !Text.isMeta(l.t()) && l.t().length() > 25).limit(2).forEach(l -> ev.add(l.i()));
                    }
                }
                case "cond" -> {
                    if (live) pend = true;
                    else if (top == null) why = "추천 지식 없음";
                    else {
                        List<String> req = Text.condToks(top.ch()); req = req.subList(0, Math.min(6, req.size()));
                        String at = String.join(" ", A.stream().map(AL::t).toList()).replaceAll("\\s", "");
                        List<String> said = Text.condToks(String.join(" ", A.stream().map(AL::t).toList()));
                        List<String> all = Text.condToks(top.d().a()).stream().map(x -> x.replaceAll("\\s", "")).toList();
                        if (req.isEmpty()) why = "근거 문단에 숫자 조건 없음 · 해당 없음";
                        else {
                            List<String> hit = req.stream().filter(at::contains).toList(); int need = Math.min(I.k() > 0 ? I.k() : 2, req.size());
                            sc = Text.r5(w * Math.min(1, (double) hit.size() / need));
                            final List<String> rq = req;
                            why = !hit.isEmpty() ? "안내함: " + String.join(", ", hit) + (hit.size() < need ? " · 빠짐: " + String.join(", ", rq.stream().filter(x -> !hit.contains(x)).limit(2).toList()) : "")
                                    : "빠진 조건: " + String.join(", ", req.subList(0, Math.min(3, req.size())));
                            A.stream().filter(l -> !Text.condToks(l.t()).isEmpty()).forEach(l -> ev.add(l.i()));
                        }
                        List<String> odd = said.stream().filter(x -> !all.contains(x)).toList();
                        if (!odd.isEmpty() && !req.isEmpty()) { notes.add("지식에 없는 조건 언급: " + String.join(", ", odd)); conf -= 20; }
                    }
                }
                default -> why = "알 수 없는 평가 방식";
            }
            items.add(new ItemScore(I.id(), I.n(), I.a(), w, pend ? null : sc, pend ? "통화 종료 후 채점" : why, ev, flag && !pend, I.crit(), pend));
        }
        if (live) return new Result(items, 0, 0, List.of(), List.of(), "live", null, "", "", "", "", "", false, "rule");
        double tw = Math.max(1, items.stream().mapToInt(ItemScore::w).sum());
        double total = Math.round(10 * items.stream().mapToDouble(x -> x.sc() == null ? 0 : x.sc()).sum() * 100 / tw) / 10.0;
        if (it != null && !it.isEmpty() && it.get(0).p() < 45) { conf -= 15; notes.add("상담유형 판단 확신도 낮음"); }
        Rubric.Th th = rub.th(); List<String> reasons = new ArrayList<>();
        if (total < th.review()) reasons.add("총점 " + fmt(total) + "점 < 검수 기준 " + fmt(th.review()) + "점");
        for (ItemScore x : items) if (x.crit() && (x.sc() == null ? 0 : x.sc()) < x.w()) reasons.add("중대 항목 감점: " + x.n());
        conf = Math.max(5, Math.min(99, conf));
        if (conf < th.conf()) reasons.add("AI 판단 신뢰도 " + conf + "% < " + th.conf() + "%");
        Intent i0 = it != null && !it.isEmpty() ? it.get(0) : null;
        return new Result(items, total, conf, notes, reasons, reasons.isEmpty() ? "auto" : "review",
                top == null ? null : top.d().n(), top == null ? "" : top.d().t(),
                i0 == null ? "" : i0.t().c(), i0 == null ? "" : i0.t().s(),
                i0 == null ? "" : i0.t().l() + " › " + i0.t().m() + " › " + i0.t().s(),
                rub.grade(total), total >= th.pass(), "rule");
    }

    static String fmt(double d) { return d == Math.floor(d) ? String.valueOf((long) d) : String.valueOf(d); }
}
