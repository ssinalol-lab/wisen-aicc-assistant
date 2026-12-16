package com.gsn.wisen.call;

import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.engine.Text;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** BMT 시연 시나리오 S01~S12 와 데모 variant()(상담사 습관 반영 대본 변형). */
@Component
public class Scenarios {
    public record Scenario(String id, String title, List<Line> lines) {}

    public static final Map<String, String> OPN = new LinkedHashMap<>();
    static {
        OPN.put("noVerify", "본인 확인 누락"); OPN.put("noGreet", "첫인사 소속·이름 누락"); OPN.put("noEmpathy", "공감 표현 없음"); OPN.put("ban", "금지어 사용");
        OPN.put("pii", "개인정보 복창"); OPN.put("noClose", "끝인사 누락"); OPN.put("dropCond", "기간·조건 안내 누락"); OPN.put("vague", "부정확한 안내");
    }

    private final ScenarioRepos.ScenarioRepo repo; private final ScenarioRepos.LineRepo lines; private final ScenarioRepos.PhraseRepo phrases;
    private volatile List<Scenario> list = List.of();
    private String V = "", E = "";

    public Scenarios(ScenarioRepos.ScenarioRepo repo, ScenarioRepos.LineRepo lines, ScenarioRepos.PhraseRepo phrases) { this.repo = repo; this.lines = lines; this.phrases = phrases; }

    /** DB(scenario · scenario_line · scenario_phrase)에서 다시 읽는다. 기동 때 한 번 부른다. */
    public void reload() {
        Map<String, List<Line>> by = new HashMap<>();
        for (ScenarioLineEntity l : lines.findAllByOrderByScenarioIdAscSeqAsc()) by.computeIfAbsent(l.scenarioId, k -> new ArrayList<>()).add(new Line(l.role, l.text));
        list = repo.findAllByOrderBySortNo().stream().map(s -> new Scenario(s.id, s.title, List.copyOf(by.getOrDefault(s.id, List.of())))).toList();
        V = phrases.findById("verify").map(p -> p.phrase).orElse(""); E = phrases.findById("closing").map(p -> p.phrase).orElse("");
    }

    public List<Scenario> all() { return list; }
    public Optional<Scenario> byId(String id) { return list.stream().filter(s -> s.id().equals(id)).findFirst(); }

    public List<Line> variant(List<Line> src, List<String> ops, String name) {
        List<Line> L = new ArrayList<>(src.stream().map(l -> new Line(l.r(), l.t().replace("김하늘", name))).toList());
        for (String op : ops) {
            switch (op) {
                case "noGreet" -> { if (!L.isEmpty() && "a".equals(L.get(0).r())) L.set(0, new Line("a", "네, 고객센터입니다. 말씀하세요.")); }
                case "noVerify" -> {
                    int i = idx(L, l -> "a".equals(l.r()) && l.t().contains("본인 확인"));
                    if (i >= 0) {
                        String t = L.get(i).t().replace(V, "확인해 드리겠습니다.").trim();
                        if (!t.isEmpty()) L.set(i, new Line("a", t)); else L.remove(i);
                        int j = idx(L, l -> "c".equals(l.r()) && l.t().matches("(?s).*\\d{6}.*"));
                        if (j >= 0) L.remove(j);
                    }
                }
                case "noEmpathy" -> L = new ArrayList<>(L.stream().map(l -> "a".equals(l.r()) ? new Line("a", l.t().replaceAll("불편을 드려 죄송합니다\\.\\s*", "").replaceAll("(해 )?드리겠습니다", "하겠습니다").replace("해 드리고", "하고")) : l).filter(l -> !l.t().isEmpty()).toList());
                case "ban" -> {
                    int i = -1; for (int k = 2; k < L.size(); k++) if ("a".equals(L.get(k).r()) && !L.get(k).t().contains("본인 확인")) { i = k; break; }
                    L.add(Math.min(i > 0 ? i : 2, L.size()), new Line("a", "그 부분은 제 담당이 아니라서 정확히는 잘 모르겠습니다. 일단 확인은 해 볼게요."));
                }
                case "pii" -> {
                    int j = idx(L, l -> "c".equals(l.r()) && l.t().matches("(?s).*\\d{6}.*"));
                    if (j >= 0) { Matcher m = Pattern.compile("\\d{6}").matcher(L.get(j).t()); m.find(); L.add(j + 1, new Line("a", "네, 생년월일 " + m.group() + " 맞으시죠? 연락처 010-4821-3307도 다시 확인하겠습니다.")); }
                }
                case "noClose" -> { int i = idx(L, l -> l.t().equals(E)); if (i >= 0) L.set(i, new Line("a", "네, 처리됐습니다.")); }
                case "dropCond" -> L = new ArrayList<>(L.stream().map(l -> "a".equals(l.r()) ? new Line("a", Text.COND_RE.matcher(l.t()).replaceAll(mr -> {
                    String u = mr.group(2); return u.contains("%") ? "일정 비율" : u.matches("원|포인트") ? "일정 금액" : u.matches("자리|회") ? "정해진 횟수" : "정해진 기간"; })) : l).toList());
                case "vague" -> {
                    List<Integer> ix = new ArrayList<>();
                    for (int k = 0; k < L.size(); k++) { Line l = L.get(k); if ("a".equals(l.r()) && !Text.isMeta(l.t()) && !l.t().contains("본인 확인") && l.t().length() > 20) ix.add(k); }
                    final List<Line> LL = L; ix.sort((a, b) -> LL.get(b).t().length() - LL.get(a).t().length());
                    String[] VG = {"그건 홈페이지 공지사항 보시면 나와 있을 거예요. 거기서 확인해 보시면 됩니다.", "아마 될 거예요. 안 되면 다시 전화 주세요."};
                    for (int j = 0; j < Math.min(2, ix.size()); j++) L.set(ix.get(j), new Line("a", VG[j]));
                }
                default -> {}
            }
        }
        return L;
    }

    private static int idx(List<Line> L, java.util.function.Predicate<Line> p) { for (int i = 0; i < L.size(); i++) if (p.test(L.get(i))) return i; return -1; }
}
