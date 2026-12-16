package com.gsn.wisen.qa;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.call.CallEntity;
import com.gsn.wisen.call.CallRepo;
import com.gsn.wisen.call.Scenarios;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.Text;
import com.gsn.wisen.llm.LlmGateway;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.*;
import java.util.*;

/** IF-15 AI QA 결과·검수·이의, 시드 통화 생성, sLLM 채점 덮어쓰기(데모 applyLLM). */
@Service
public class QaService {
    private static final Logger log = LoggerFactory.getLogger(QaService.class);
    private final CallRepo calls; private final QaScorer scorer; private final Scenarios scenarios; private final ObjectMapper json;
    private final LlmGateway llm; private final Audit audit; private final Accounts accounts;
    private final RubricRepo rubrics;
    private volatile Rubric rubric = Rubric.defaults();

    public QaService(CallRepo calls, QaScorer scorer, Scenarios scenarios, ObjectMapper json, LlmGateway llm, Audit audit, Accounts accounts, RubricRepo rubrics) {
        this.calls = calls; this.scorer = scorer; this.scenarios = scenarios; this.json = json; this.llm = llm; this.audit = audit; this.accounts = accounts; this.rubrics = rubrics;
    }

    public Rubric rubric() { return rubric; }

    // ----- 평가기준(루브릭) 관리 -----
    private static final Set<String> METHODS = Set.of("ipcc", "kw_all", "kw_any", "kw_ban", "order", "kms", "cond", "pii");
    private static final Set<String> SCOPES = Set.of("all", "first", "last");

    /** 기동 시 DB의 최신 버전을 읽는다. 없으면 기본값(KSQI)을 1판으로 저장한다. */
    @Transactional
    public void loadRubric() {
        var cur = rubrics.findTopByOrderByVersionDesc();
        if (cur.isPresent()) { rubric = json.readValue(cur.get().json, Rubric.class); return; }
        Rubric d = Rubric.defaults(); RubricVersionEntity e = new RubricVersionEntity();
        e.version = d.version(); e.json = json.writeValueAsString(d); e.updatedBy = "system"; e.memo = "기본 루브릭 (KSQI)"; e.at = Instant.now();
        rubrics.save(e); rubric = d;
    }

    public record RubricInput(Rubric rubric, String memo) {}

    static void validate(Rubric r) {
        if (r == null || r.items() == null || r.items().isEmpty()) throw ApiException.bad("평가 항목이 없습니다");
        Set<String> ids = new HashSet<>(); int sum = 0;
        for (Rubric.Item I : r.items()) {
            if (I.id() == null || !I.id().matches("[a-z][a-z0-9_]{0,19}")) throw ApiException.bad("항목 id는 영문 소문자로 시작해야 합니다: " + I.id());
            if (!ids.add(I.id())) throw ApiException.bad("항목 id가 겹칩니다: " + I.id());
            if (I.n() == null || I.n().isBlank()) throw ApiException.bad("항목 이름이 비었습니다: " + I.id());
            if (!METHODS.contains(I.m())) throw ApiException.bad("평가 방식이 올바르지 않습니다: " + I.m());
            if (!SCOPES.contains(I.s())) throw ApiException.bad("평가 범위가 올바르지 않습니다: " + I.s());
            if (I.w() < 0 || I.w() > 100) throw ApiException.bad("배점은 0~100 사이여야 합니다: " + I.n());
            if (I.m().startsWith("kw_") || "order".equals(I.m())) if (I.kw() == null || I.kw().isBlank()) throw ApiException.bad("키워드를 넣어야 하는 항목입니다: " + I.n());
            if (I.on()) sum += I.w();
        }
        if (sum != 100) throw ApiException.bad("사용 중인 항목의 배점 합이 100이어야 합니다 (지금 " + sum + ")");
        var t = r.th();
        if (t == null) throw ApiException.bad("판정 기준이 없습니다");
        if (!(t.S() >= t.A() && t.A() >= t.B() && t.B() >= t.C() && t.C() >= 0 && t.S() <= 100)) throw ApiException.bad("등급 기준은 S ≥ A ≥ B ≥ C 순이어야 합니다");
        if (t.pass() < t.review() || t.pass() > 100 || t.review() < 0) throw ApiException.bad("합격 기준은 검수 기준 이상이어야 합니다");
        if (t.conf() < 0 || t.conf() > 100) throw ApiException.bad("신뢰도 기준은 0~100 사이여야 합니다");
    }

    @Transactional
    public Rubric saveRubric(RubricInput in) {
        var me = accounts.require("rubric");
        validate(in.rubric());
        Rubric r = in.rubric(); int v = rubric.version() + 1;
        Rubric nr = new Rubric("default", r.name() == null || r.name().isBlank() ? rubric.name() : r.name(), r.std() == null ? rubric.std() : r.std(), v, r.items(), r.th());
        RubricVersionEntity e = new RubricVersionEntity();
        e.version = v; e.json = json.writeValueAsString(nr); e.updatedBy = me.id(); e.memo = in.memo() == null ? "" : in.memo().length() > 300 ? in.memo().substring(0, 300) : in.memo(); e.at = Instant.now();
        rubrics.save(e); rubric = nr;
        audit.log(me.id(), "rubric", "평가기준 " + v + "판 저장" + (e.memo.isBlank() ? "" : ": " + e.memo));
        return nr;
    }

    public List<Map<String, Object>> rubricVersions() {
        return rubrics.findAllByOrderByVersionDesc().stream().map(e -> {
            Map<String, Object> m = new LinkedHashMap<>(); m.put("version", e.version); m.put("at", e.at); m.put("by", e.updatedBy);
            m.put("byName", accounts.byId(e.updatedBy).map(Accounts.Account::name).orElse(e.updatedBy)); m.put("memo", e.memo); m.put("current", e.version == rubric.version());
            return m; }).toList();
    }

    public Rubric rubricVersion(int v) {
        return rubrics.findAllByOrderByVersionDesc().stream().filter(e -> e.version == v).findFirst().map(e -> json.readValue(e.json, Rubric.class))
                .orElseThrow(() -> ApiException.notFound("평가기준 " + v + "판"));
    }

    /** 현재 기준으로 자동 채점 결과를 다시 매긴다. 검수 완료·이의제기 건은 사람 판단이 들어가 있으므로 그대로 둔다. */
    @Transactional
    public Map<String, Object> rescore() {
        var me = accounts.require("rubric"); int n = 0, kept = 0;
        for (CallEntity e : calls.findAll()) {
            if ("confirmed".equals(e.status) || "appeal".equals(e.status)) { kept++; continue; }
            apply(e, scorer.score(lines(e), rubric, null, null)); n++;
        }
        audit.log(me.id(), "rubric", "평가기준 " + rubric.version() + "판으로 재채점: " + n + "건 (검수·이의 " + kept + "건 유지)");
        return Map.of("rescored", n, "kept", kept, "version", rubric.version());
    }

    /** 상담사별 취약 항목: 이행률이 낮은 순. 코칭 추천에 쓴다. */
    public List<Map<String, Object>> weakItems(String agentId) {
        var me = accounts.me();
        if (!me.id().equals(agentId) && !accounts.features(me).contains("coach") && !accounts.features(me).contains("allqa")) throw ApiException.forbidden();
        Map<String, double[]> by = new LinkedHashMap<>(); Map<String, String> names = new HashMap<>(); Map<String, List<String>> ex = new HashMap<>();
        for (CallEntity e : calls.findAll()) {
            if (!e.agentId.equals(agentId)) continue;
            QaScorer.Result r = json.readValue(e.qaJson, QaScorer.Result.class);
            for (var x : r.items()) {
                if (x.w() == 0) continue;
                double[] v = by.computeIfAbsent(x.id(), k -> new double[3]); v[0] += x.w(); v[1] += x.sc() == null ? 0 : x.sc(); v[2]++; names.put(x.id(), x.n());
                if ((x.sc() == null ? 0 : x.sc()) < x.w()) { var l = ex.computeIfAbsent(x.id(), k -> new ArrayList<>()); if (l.size() < 5) l.add(e.id); }
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        by.forEach((id, v) -> out.add(Map.of("item", id, "name", names.get(id), "rate", Math.round(100 * v[1] / Math.max(1, v[0])), "calls", (int) v[2], "examples", ex.getOrDefault(id, List.of()))));
        out.sort(Comparator.comparingLong(m -> (Long) m.get("rate")));
        return out;
    }

    /** 데모 rng(): 같은 시드는 같은 통화를 만든다. */
    static java.util.function.DoubleSupplier rng(String seed) {
        int[] h = {(int) 2166136261L};
        for (int i = 0; i < seed.length(); i++) h[0] = (h[0] ^ seed.charAt(i)) * 16777619;
        return () -> { h[0] += 0x6D2B79F5; int t = h[0]; t = (t ^ (t >>> 15)) * (t | 1); t ^= t + (t ^ (t >>> 7)) * (t | 61); return Integer.toUnsignedLong(t ^ (t >>> 14)) / 4294967296.0; };
    }

    static List<String> bizDays(int n) {
        List<String> out = new ArrayList<>(); LocalDate d = LocalDate.now(ZoneId.of("Asia/Seoul"));
        while (out.size() < n) { DayOfWeek w = d.getDayOfWeek(); if (w != DayOfWeek.SATURDAY && w != DayOfWeek.SUNDAY) out.add(0, d.toString()); d = d.minusDays(1); }
        return out;
    }

    /** 데모 seedCalls(): 상담사별 최근 6영업일 통화를 습관대로 변형해 채점한다. */
    @Transactional
    public int seedIfEmpty() {
        if (calls.countBySeedTrue() > 0) return 0;
        List<String> days = bizDays(6); List<Scenarios.Scenario> SC = scenarios.all(); List<String> opKeys = new ArrayList<>(Scenarios.OPN.keySet()); int n = 0;
        for (Accounts.Account ag : Accounts.ALL) {
            if (!"agent".equals(ag.role())) continue;
            for (int di = 0; di < days.size(); di++) {
                String dy = days.get(di); int cnt = di == days.size() - 1 ? 2 : 4;
                for (int k = 0; k < cnt; k++) {
                    String id = ag.id() + "-" + dy + "-" + k; var R = rng(id);
                    Scenarios.Scenario sc = SC.get((int) Math.floor(R.getAsDouble() * SC.size()));
                    List<String> ops = new ArrayList<>(); double pr = ag.pr() * ("A1021".equals(ag.id()) ? (1 - di * .08) : 1);
                    for (String p : ag.p()) if (R.getAsDouble() < pr) ops.add(p);
                    if (R.getAsDouble() < .07) { String x = opKeys.get((int) Math.floor(R.getAsDouble() * opKeys.size())); if (!ops.contains(x)) ops.add(x); }
                    int m = 9 * 60 + 10 + k * 105 + (int) Math.floor(R.getAsDouble() * 50);
                    List<Line> lines = scenarios.variant(sc.lines(), ops, ag.name());
                    CallEntity e = new CallEntity(); e.id = id; e.agentId = ag.id(); e.callDate = dy; e.callTime = String.format("%02d:%02d", m / 60, m % 60);
                    e.scenarioId = sc.id(); e.title = sc.title(); e.ops = String.join(",", ops); e.seed = true; e.createdAt = Instant.now();
                    e.linesJson = json.writeValueAsString(lines);
                    apply(e, scorer.score(lines, rubric, null, null));
                    calls.save(e); n++;
                }
            }
        }
        log.info("시드 통화 {}건 채점", n);
        return n;
    }

    public void apply(CallEntity e, QaScorer.Result r) {
        e.qaJson = json.writeValueAsString(r); e.total = r.total(); e.grade = r.grade();
        if (e.status == null || "auto".equals(e.status) || "review".equals(e.status)) e.status = r.status();
    }

    public List<Line> lines(CallEntity e) { return json.readValue(e.linesJson, new TypeReference<List<Line>>() {}); }

    /** sLLM 채점 (데모 qaPrompt + applyLLM 축약). 꺼져 있거나 실패하면 null. */
    public QaScorer.Result llmScore(List<Line> lines, QaScorer.Result base) {
        if (!llm.enabled()) return null;
        StringBuilder p = new StringBuilder("콜센터 통화를 평가기준대로 채점하세요. 항목마다 점수(0.5점 단위, 배점 이하), 한 문장 근거, 근거 발화 번호를 주세요.\n");
        p.append("JSON 으로만 답하세요: {\"items\":[{\"id\":\"항목 id\",\"sc\":숫자,\"why\":\"...\",\"ev\":[번호]}],\"conf\":0~100,\"comment\":\"총평 한 문장\"}\n\n평가기준:\n");
        for (Rubric.Item I : rubric.items()) if (I.on() && !"pii".equals(I.m())) p.append("- ").append(I.id()).append(" (").append(I.n()).append(", 배점 ").append(I.w()).append(I.crit() ? ", 중대" : "").append("): ").append(I.tip()).append('\n');
        if (base.doc() != null) p.append("\n기준 지식: KMS #").append(base.doc()).append(' ').append(base.docTitle()).append('\n');
        p.append("\n전사:\n");
        for (int i = 0; i < lines.size(); i++) p.append(i).append(". ").append("c".equals(lines.get(i).r()) ? "고객: " : "상담사: ").append(Text.mask(lines.get(i).t()).text()).append('\n');
        JsonNode L = llm.chatJson("qa_score", "당신은 KSQI 기준 콜센터 품질 평가자입니다.", p.toString());
        if (L == null || !L.path("items").isArray()) return null;
        List<QaScorer.ItemScore> items = new ArrayList<>();
        for (QaScorer.ItemScore x : base.items()) {
            JsonNode y = null; for (JsonNode z : L.get("items")) if (x.id().equals(z.path("id").asText())) y = z;
            if (y == null || "pii".equals(x.id())) { items.add(x); continue; }
            double sc = Math.max(0, Math.min(x.w(), Text.r5(y.path("sc").asDouble(0))));
            List<Integer> ev = new ArrayList<>(); for (JsonNode v : y.path("ev")) if (v.canConvertToInt() && v.asInt() >= 0 && v.asInt() < lines.size()) ev.add(v.asInt());
            String why = y.path("why").asText(""); if (why.length() > 200) why = why.substring(0, 200);
            items.add(new QaScorer.ItemScore(x.id(), x.n(), x.a(), x.w(), sc, why, ev, x.flag() && sc == 0, x.crit(), false));
        }
        double tw = Math.max(1, items.stream().mapToInt(QaScorer.ItemScore::w).sum());
        double total = Math.round(10 * items.stream().mapToDouble(x -> x.sc() == null ? 0 : x.sc()).sum() * 100 / tw) / 10.0;
        int conf = Math.max(5, Math.min(99, (int) Math.round(L.path("conf").asDouble(50))));
        List<String> reasons = new ArrayList<>(); var th = rubric.th();
        if (total < th.review()) reasons.add("총점 " + QaScorer.fmt(total) + "점 < 검수 기준 " + QaScorer.fmt(th.review()) + "점");
        for (var x : items) if (x.crit() && (x.sc() == null ? 0 : x.sc()) < x.w()) reasons.add("중대 항목 감점: " + x.n());
        if (conf < th.conf()) reasons.add("AI 판단 신뢰도 " + conf + "% < " + th.conf() + "%");
        List<String> notes = new ArrayList<>(base.notes().stream().filter(t -> !t.contains("KMS 일치")).toList());
        if (!L.path("comment").asText("").isBlank()) notes.add("LLM 총평: " + L.path("comment").asText());
        return new QaScorer.Result(items, total, conf, notes, reasons, reasons.isEmpty() ? "auto" : "review", base.doc(), base.docTitle(), base.code(), base.type(), base.path(), rubric.grade(total), total >= th.pass(), "llm");
    }

    // ----- 조회 -----
    public Map<String, Object> row(CallEntity e) {
        var ag = accounts.byId(e.agentId).orElse(null);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", e.id); m.put("agentId", e.agentId); m.put("agentName", ag == null ? e.agentId : ag.name()); m.put("team", ag == null ? "" : ag.team());
        m.put("date", e.callDate); m.put("time", e.callTime); m.put("scenarioId", e.scenarioId); m.put("title", e.title); m.put("total", e.total); m.put("grade", e.grade);
        m.put("status", e.status); m.put("seed", e.seed); m.put("pass", e.total >= rubric.th().pass());
        return m;
    }

    public List<Map<String, Object>> list(String agentId, String team, String status) {
        var me = accounts.me(); boolean all = accounts.features(me).contains("allqa");
        return calls.findAllByOrderByCallDateDescCallTimeDesc().stream().map(this::row)
                .filter(r -> all || ("lead".equals(me.role()) ? me.team().equals(r.get("team")) : me.id().equals(r.get("agentId"))))
                .filter(r -> agentId == null || agentId.isBlank() || agentId.equals(r.get("agentId")))
                .filter(r -> team == null || team.isBlank() || team.equals(r.get("team")))
                .filter(r -> status == null || status.isBlank() || status.equals(r.get("status"))).toList();
    }

    public Map<String, Object> detail(String id) {
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        Map<String, Object> m = new LinkedHashMap<>(row(e));
        m.put("lines", lines(e).stream().map(l -> Map.of("r", l.r(), "t", Text.mask(l.t()).text())).toList());
        m.put("qa", json.readTree(e.qaJson)); m.put("summary", e.summaryJson == null ? null : json.readTree(e.summaryJson));
        m.put("review", e.reviewJson == null ? null : json.readTree(e.reviewJson));
        m.put("ops", e.ops == null || e.ops.isBlank() ? List.of() : Arrays.stream(e.ops.split(",")).map(o -> Scenarios.OPN.getOrDefault(o, o)).toList());
        return m;
    }

    public record ReviewInput(Map<String, Double> adjust, String memo) {}

    @Transactional
    public Map<String, Object> review(String id, ReviewInput in) {
        var me = accounts.require("review");
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        QaScorer.Result r = json.readValue(e.qaJson, QaScorer.Result.class);
        List<QaScorer.ItemScore> items = r.items().stream().map(x -> in.adjust() != null && in.adjust().containsKey(x.id())
                ? new QaScorer.ItemScore(x.id(), x.n(), x.a(), x.w(), Math.max(0, Math.min(x.w(), in.adjust().get(x.id()))), x.why() + " · 검수 조정", x.ev(), x.flag(), x.crit(), false) : x).toList();
        double tw = Math.max(1, items.stream().mapToInt(QaScorer.ItemScore::w).sum());
        double total = Math.round(10 * items.stream().mapToDouble(x -> x.sc() == null ? 0 : x.sc()).sum() * 100 / tw) / 10.0;
        QaScorer.Result nr = new QaScorer.Result(items, total, r.conf(), r.notes(), r.reasons(), r.status(), r.doc(), r.docTitle(), r.code(), r.type(), r.path(), rubric.grade(total), total >= rubric.th().pass(), r.engine());
        e.qaJson = json.writeValueAsString(nr); e.total = total; e.grade = nr.grade(); e.status = "confirmed";
        e.reviewJson = json.writeValueAsString(Map.of("by", me.id(), "byName", me.name(), "at", Instant.now().toString(), "memo", in.memo() == null ? "" : in.memo(), "kind", "review"));
        calls.save(e); audit.log(me.id(), "qa", "2차 검수 확정: " + id + " " + QaScorer.fmt(total) + "점");
        return detail(id);
    }

    public record AppealInput(String reason) {}

    @Transactional
    public Map<String, Object> appeal(String id, AppealInput in) {
        var me = accounts.me();
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        if (!me.id().equals(e.agentId) && !accounts.features(me).contains("review")) throw ApiException.forbidden();
        e.status = "appeal"; e.reviewJson = json.writeValueAsString(Map.of("by", me.id(), "byName", me.name(), "at", Instant.now().toString(), "memo", in.reason() == null ? "" : in.reason(), "kind", "appeal"));
        calls.save(e); audit.log(me.id(), "qa", "이의제기: " + id);
        return detail(id);
    }

    /** 대시보드: 상담사·팀·항목별 이행률. */
    public Map<String, Object> dashboard() {
        var me = accounts.me();
        List<CallEntity> all = calls.findAll();
        List<CallEntity> scope = all.stream().filter(e -> accounts.features(me).contains("allqa") || ("lead".equals(me.role())
                ? accounts.byId(e.agentId).map(a -> a.team().equals(me.team())).orElse(false) : me.id().equals(e.agentId))).toList();
        Map<String, double[]> byAgent = new TreeMap<>(); Map<String, double[]> byItem = new LinkedHashMap<>(); Map<String, double[]> byDay = new TreeMap<>(); Map<String, Integer> types = new HashMap<>();
        int review = 0, pass = 0;
        for (CallEntity e : scope) {
            byAgent.computeIfAbsent(e.agentId, k -> new double[3]); double[] a = byAgent.get(e.agentId); a[0]++; a[1] += e.total; if (e.total >= rubric.th().pass()) a[2]++;
            double[] d = byDay.computeIfAbsent(e.callDate, k -> new double[2]); d[0]++; d[1] += e.total;
            if ("review".equals(e.status) || "appeal".equals(e.status)) review++; if (e.total >= rubric.th().pass()) pass++;
            QaScorer.Result r = json.readValue(e.qaJson, QaScorer.Result.class);
            for (var x : r.items()) { if (x.w() == 0) continue; double[] it = byItem.computeIfAbsent(x.n(), k -> new double[2]); it[0] += x.w(); it[1] += x.sc() == null ? 0 : x.sc(); }
            if (r.type() != null && !r.type().isBlank()) types.merge(r.type(), 1, Integer::sum);
        }
        List<Map<String, Object>> agents = new ArrayList<>();
        byAgent.forEach((id, a) -> { var ag = accounts.byId(id).orElse(null); agents.add(Map.of("id", id, "name", ag == null ? id : ag.name(), "team", ag == null ? "" : ag.team(), "count", (int) a[0], "avg", Math.round(10 * a[1] / a[0]) / 10.0, "passRate", Math.round(100 * a[2] / a[0]))); });
        List<Map<String, Object>> items = new ArrayList<>(); byItem.forEach((n, v) -> items.add(Map.of("name", n, "rate", Math.round(100 * v[1] / Math.max(1, v[0])))));
        List<Map<String, Object>> days = new ArrayList<>(); byDay.forEach((d, v) -> days.add(Map.of("date", d, "avg", Math.round(10 * v[1] / v[0]) / 10.0, "count", (int) v[0])));
        List<Map<String, Object>> topTypes = types.entrySet().stream().sorted((x, y) -> y.getValue() - x.getValue()).limit(6).map(x -> Map.<String, Object>of("type", x.getKey(), "count", x.getValue())).toList();
        int n = scope.size();
        return Map.of("scope", "agent".equals(me.role()) ? "agent" : "lead".equals(me.role()) ? "team" : "center", "count", n,
                "avg", n == 0 ? 0 : Math.round(10 * scope.stream().mapToDouble(e -> e.total).sum() / n) / 10.0,
                "passRate", n == 0 ? 0 : Math.round(100.0 * pass / n), "review", review, "passLine", rubric.th().pass(), "agents", agents, "items", items, "days", days, "types", topTypes);
    }
}
