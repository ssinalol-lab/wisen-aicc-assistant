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
    private final RubricRepo rubrics; private final RubricSetRepo setRepo; private final com.gsn.wisen.engine.SearchEngine engine;

    public QaService(CallRepo calls, QaScorer scorer, Scenarios scenarios, ObjectMapper json, LlmGateway llm, Audit audit, Accounts accounts,
                     RubricRepo rubrics, RubricSetRepo setRepo, com.gsn.wisen.engine.SearchEngine engine, com.gsn.wisen.integration.ai.AiEngines ai) {
        this.ai = ai;
        this.calls = calls; this.scorer = scorer; this.scenarios = scenarios; this.json = json; this.llm = llm; this.audit = audit; this.accounts = accounts;
        this.rubrics = rubrics; this.setRepo = setRepo; this.engine = engine;
    }

    // ===== 루브릭(평가기준) 세트: 팀마다 하나, 지정 안 된 팀은 기본 루브릭 =====
    public record RSet(String id, String name, String desc, List<String> teams, boolean isDefault, int version, Rubric rubric) {}
    private final Map<String, RSet> sets = new java.util.concurrent.ConcurrentHashMap<>();
    private volatile String defId = "ksqi";

    /** 기본 루브릭 (판정 기준 등 화면 공통 표시용). */
    public Rubric rubric() { RSet d = sets.get(defId); return d == null ? Rubric.defaults() : d.rubric(); }

    public RSet setOf(String agentId) {
        String team = accounts.byId(agentId).map(Accounts.Account::team).orElse(null);
        if (team != null) for (RSet x : sets.values()) if (x.teams().contains(team)) return x;
        return sets.getOrDefault(defId, sets.values().stream().findFirst().orElse(null));
    }

    public Rubric rubricFor(String agentId) { RSet x = setOf(agentId); return x == null ? Rubric.defaults() : x.rubric(); }

    private static final Set<String> METHODS = Set.of("ipcc", "kw_all", "kw_any", "kw_ban", "order", "kms", "cond", "pii");
    private static final Set<String> SCOPES = Set.of("all", "first", "last");

    /** 기동 시 루브릭 세트를 읽는다. 처음이면 예전 단일 루브릭 이력을 'KSQI 기본안'으로 옮기거나 기본값으로 만든다. */
    @Transactional
    public void loadRubric() {
        if (setRepo.count() == 0) {
            List<RubricVersionEntity> old = rubrics.findAllBySetIdIsNull();
            Rubric cur = Rubric.defaults();
            if (old.isEmpty()) {
                RubricVersionEntity v = new RubricVersionEntity(); v.setId = "ksqi"; v.version = 1; v.json = json.writeValueAsString(withMeta(cur, "KSQI 기본안", 1));
                v.updatedBy = "system"; v.memo = "KSQI 5개 차원 기본안"; v.at = Instant.now(); rubrics.save(v); cur = withMeta(cur, "KSQI 기본안", 1);
            } else {
                for (RubricVersionEntity v : old) { v.setId = "ksqi"; rubrics.save(v); }
                RubricVersionEntity last = old.stream().max(Comparator.comparingInt(v -> v.version)).get();
                cur = json.readValue(last.json, Rubric.class);
            }
            RubricSetEntity e = new RubricSetEntity(); e.id = "ksqi"; e.name = "KSQI 기본안"; e.descr = "전 팀 공통 기본 기준"; e.teams = ""; e.isDefault = true;
            e.version = cur.version(); e.json = json.writeValueAsString(withMeta(cur, e.name, cur.version())); e.updatedAt = Instant.now(); setRepo.save(e);
        }
        reloadSets();
    }

    private void reloadSets() {
        sets.clear();
        for (RubricSetEntity e : setRepo.findAll()) {
            Rubric r = json.readValue(e.json, Rubric.class);
            sets.put(e.id, new RSet(e.id, e.name, e.descr == null ? "" : e.descr, splitTeams(e.teams), e.isDefault, e.version, withMeta(r, e.name, e.version)));
            if (e.isDefault) defId = e.id;
        }
    }

    private static List<String> splitTeams(String s) { return s == null || s.isBlank() ? List.of() : Arrays.stream(s.split(",")).map(String::trim).filter(x -> !x.isEmpty()).toList(); }
    private static Rubric withMeta(Rubric r, String name, int v) { return new Rubric(r.id(), name, r.std(), v, r.items(), r.th()); }

    private RubricSetEntity setEntity(String id) { return setRepo.findById(id).orElseThrow(() -> ApiException.notFound("루브릭 " + id)); }

    public Map<String, Object> rubricSets() {
        List<Map<String, Object>> list = new ArrayList<>();
        List<RSet> ordered = new ArrayList<>(sets.values()); ordered.sort(Comparator.comparing((RSet x) -> !x.isDefault()).thenComparing(RSet::name));
        for (RSet x : ordered) {
            Map<String, Object> m = new LinkedHashMap<>(); m.put("id", x.id()); m.put("name", x.name()); m.put("desc", x.desc()); m.put("teams", x.teams());
            m.put("isDefault", x.isDefault()); m.put("version", x.version()); m.put("rubric", x.rubric()); list.add(m);
        }
        Set<String> teams = new TreeSet<>(); for (var a : accounts.all()) if ("agent".equals(a.role()) && a.active() && a.team() != null && !a.team().isBlank()) teams.add(a.team());
        Map<String, Long> nAg = new HashMap<>(); for (var a : accounts.all()) if ("agent".equals(a.role()) && a.active()) nAg.merge(a.team(), 1L, Long::sum);
        return Map.of("def", defId, "list", list, "teams", teams, "teamAgents", nAg, "engine", aiScoring() ? "llm" : "rule", "model", llm.model() == null ? "" : llm.model(),
                "methods", METHODS, "variants", Scenarios.OPN);
    }

    public record SetInput(String name, String desc, String copyFrom) {}

    @Transactional
    public Map<String, Object> createSet(SetInput in) {
        var me = accounts.require("rubric");
        if (in.name() == null || in.name().isBlank()) throw ApiException.bad("루브릭 이름을 입력하세요");
        RSet src = sets.getOrDefault(in.copyFrom() == null ? defId : in.copyFrom(), sets.get(defId));
        String id = "rs" + Long.toString(System.currentTimeMillis(), 36);
        Rubric r = withMeta(src == null ? Rubric.defaults() : src.rubric(), in.name().trim(), 1);
        RubricSetEntity e = new RubricSetEntity(); e.id = id; e.name = in.name().trim(); e.descr = in.desc() == null ? "" : in.desc().trim(); e.teams = ""; e.isDefault = false; e.version = 1;
        e.json = json.writeValueAsString(r); e.updatedAt = Instant.now(); setRepo.save(e);
        RubricVersionEntity v = new RubricVersionEntity(); v.setId = id; v.version = 1; v.json = e.json; v.updatedBy = me.id(); v.memo = (src == null ? "기본값" : src.name()) + "에서 복사"; v.at = Instant.now(); rubrics.save(v);
        reloadSets(); audit.log(me.id(), "rubric", "루브릭 추가: " + e.name);
        return rubricSets();
    }

    @Transactional
    public Map<String, Object> renameSet(String id, SetInput in) {
        var me = accounts.require("rubric"); RubricSetEntity e = setEntity(id);
        if (in.name() != null && !in.name().isBlank()) e.name = in.name().trim();
        if (in.desc() != null) e.descr = in.desc().trim();
        Rubric r = json.readValue(e.json, Rubric.class); e.json = json.writeValueAsString(withMeta(r, e.name, e.version)); setRepo.save(e);
        reloadSets(); audit.log(me.id(), "rubric", "루브릭 이름·설명 변경: " + e.name);
        return rubricSets();
    }

    @Transactional
    public Map<String, Object> makeDefault(String id) {
        var me = accounts.require("rubric"); RubricSetEntity e = setEntity(id);
        for (RubricSetEntity x : setRepo.findAll()) { x.isDefault = x.id.equals(id); setRepo.save(x); }
        reloadSets(); int n = rescoreWhere(a -> true);
        audit.log(me.id(), "rubric", "기본 루브릭 지정: " + e.name + " · 재채점 " + n + "건");
        return rubricSets();
    }

    @Transactional
    public Map<String, Object> deleteSet(String id) {
        var me = accounts.require("rubric"); RubricSetEntity e = setEntity(id);
        if (e.isDefault) throw ApiException.bad("기본 루브릭은 삭제할 수 없습니다. 다른 루브릭을 기본으로 지정한 뒤 삭제하세요");
        List<String> teams = splitTeams(e.teams);
        setRepo.delete(e); rubrics.deleteAllBySetId(id); reloadSets();
        int n = teams.isEmpty() ? 0 : rescoreWhere(a -> accounts.byId(a).map(x -> teams.contains(x.team())).orElse(false));
        audit.log(me.id(), "rubric", "루브릭 삭제: " + e.name + (n > 0 ? " · 해당 팀 " + n + "건 기본 루브릭으로 재채점" : ""));
        return rubricSets();
    }

    public record TeamsInput(List<String> teams) {}

    /** 팀 적용: 체크한 팀은 이 루브릭으로 옮겨 오고(다른 루브릭에서 빠짐), 바뀐 팀의 통화는 바로 다시 채점한다. */
    @Transactional
    public Map<String, Object> setTeams(String id, TeamsInput in) {
        var me = accounts.require("rubric"); RubricSetEntity e = setEntity(id);
        List<String> want = in.teams() == null ? List.of() : in.teams().stream().map(String::trim).filter(x -> !x.isEmpty()).distinct().toList();
        Set<String> changed = new HashSet<>(splitTeams(e.teams)); changed.addAll(want);
        for (RubricSetEntity x : setRepo.findAll()) {
            if (x.id.equals(id)) continue;
            List<String> t = new ArrayList<>(splitTeams(x.teams)); if (t.removeAll(want)) { x.teams = String.join(",", t); setRepo.save(x); }
        }
        e.teams = String.join(",", want); setRepo.save(e); reloadSets();
        int n = rescoreWhere(a -> accounts.byId(a).map(x -> changed.contains(x.team())).orElse(false));
        audit.log(me.id(), "rubric", "적용 팀 변경: " + e.name + " → " + (want.isEmpty() ? "없음" : String.join(", ", want)) + " · 재채점 " + n + "건");
        return rubricSets();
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
        if (sum <= 0) throw ApiException.bad("사용 중인 항목의 배점 합이 0입니다");
        var t = r.th();
        if (t == null) throw ApiException.bad("판정 기준이 없습니다");
        if (!(t.S() >= t.A() && t.A() >= t.B() && t.B() >= t.C() && t.C() >= 0 && t.S() <= 100)) throw ApiException.bad("등급 기준은 S ≥ A ≥ B ≥ C 순이어야 합니다");
        if (t.pass() < t.review() || t.pass() > 100 || t.review() < 0) throw ApiException.bad("합격 점수는 2차 검수 기준 이상이어야 합니다");
        if (t.conf() < 0 || t.conf() > 100) throw ApiException.bad("신뢰도 기준은 0~100 사이여야 합니다");
    }

    /** 저장하면 새 버전이 되고, 이 루브릭을 쓰는 팀의 통화를 바로 다시 채점한다. */
    @Transactional
    public Map<String, Object> saveRubric(String setId, RubricInput in) {
        var me = accounts.require("rubric"); validate(in.rubric());
        RubricSetEntity e = setEntity(setId); int v = e.version + 1; Rubric r = in.rubric();
        Rubric nr = new Rubric(setId, e.name, r.std() == null || r.std().isBlank() ? "자체 기준" : r.std(), v, r.items(), r.th());
        e.version = v; e.json = json.writeValueAsString(nr); e.updatedAt = Instant.now(); setRepo.save(e);
        RubricVersionEntity h = new RubricVersionEntity(); h.setId = setId; h.version = v; h.json = e.json; h.updatedBy = me.id();
        h.memo = in.memo() == null ? "" : in.memo().length() > 300 ? in.memo().substring(0, 300) : in.memo(); h.at = Instant.now(); rubrics.save(h);
        reloadSets();
        int n = rescoreWhere(a -> setOf(a) != null && setOf(a).id().equals(setId));
        audit.log(me.id(), "rubric", e.name + " v" + v + " 저장" + (h.memo.isBlank() ? "" : ": " + h.memo) + " · 재채점 " + n + "건");
        Map<String, Object> out = new LinkedHashMap<>(rubricSets()); out.put("rescored", n); return out;
    }

    public List<Map<String, Object>> rubricVersions(String setId) {
        int cur = sets.containsKey(setId) ? sets.get(setId).version() : -1;
        return rubrics.findAllBySetIdOrderByVersionDesc(setId).stream().map(e -> {
            Map<String, Object> m = new LinkedHashMap<>(); m.put("version", e.version); m.put("at", e.at); m.put("by", e.updatedBy);
            m.put("byName", accounts.byId(e.updatedBy).map(Accounts.Account::name).orElse(e.updatedBy)); m.put("memo", e.memo); m.put("current", e.version == cur);
            return m; }).toList();
    }

    public Rubric rubricVersion(String setId, int v) {
        return rubrics.findAllBySetIdOrderByVersionDesc(setId).stream().filter(e -> e.version == v).findFirst().map(e -> json.readValue(e.json, Rubric.class))
                .orElseThrow(() -> ApiException.notFound("루브릭 " + v + "판"));
    }

    /** 현재 루브릭으로 모든 통화를 다시 채점한다. 검수 조정·이의제기 내역은 그대로 위에 얹는다. */
    @Transactional
    public Map<String, Object> rescore() {
        var me = accounts.require("rubric"); int n = rescoreWhere(a -> true);
        audit.log(me.id(), "rubric", "전체 재채점: " + n + "건");
        return Map.of("rescored", n);
    }

    private int rescoreWhere(java.util.function.Predicate<String> agentFilter) {
        int n = 0;
        for (CallEntity e : calls.findAll()) {
            if (!agentFilter.test(e.agentId)) continue;
            apply(e, scorer.score(lines(e), rubricFor(e.agentId), null, null)); calls.save(e); n++;
        }
        return n;
    }

    public record TestInput(Rubric rubric, String scenarioId, List<String> variants) {}

    /** 시험 채점: 저장 전 루브릭으로 시나리오 대본을 채점한다 (저장하지 않음). */
    public Map<String, Object> testScore(TestInput in) {
        accounts.require("rubric");
        Rubric r = in.rubric(); if (r == null || r.items() == null) throw ApiException.bad("루브릭이 없습니다");
        var sc = scenarios.byId(in.scenarioId() == null ? "S01" : in.scenarioId()).orElseThrow(() -> ApiException.notFound("시나리오 " + in.scenarioId()));
        List<Line> L = scenarios.variant(sc.lines(), in.variants() == null ? List.of() : in.variants(), accounts.me().name());
        QaScorer.Result res = scorer.score(L, r, null, null);
        return Map.of("result", res, "prompt", qaPrompt(L, res, r));
    }

    /** 데모 qaPrompt(): 평가기준 → LLM 프롬프트. 운영 sLLM 에도 같은 형식으로 보낸다. */
    public String qaPrompt(List<Line> lines, QaScorer.Result base, Rubric rub) {
        Map<String, String> MN = Map.of("kw_all", "키워드 모두 포함", "kw_any", "키워드 하나 이상", "kw_ban", "금지어", "order", "순서", "kms", "KMS 일치", "cond", "핵심 조건", "pii", "개인정보", "ipcc", "IPCC 통계");
        Map<String, String> SN = Map.of("all", "통화 전체", "first", "처음", "last", "마지막");
        StringBuilder p = new StringBuilder("당신은 현대이지웰 복지몰 고객센터의 통화 품질(QA) 평가자입니다. 아래 [평가기준]만 근거로 상담사 응대를 항목별로 채점하세요.\n\n[평가기준]\n");
        List<Rubric.Item> items = rub.items().stream().filter(i -> i.on() && !"pii".equals(i.m()) && !"ipcc".equals(i.m())).toList();
        for (Rubric.Item i : items) {
            p.append("- id=").append(i.id()).append(" | 영역: ").append(i.a()).append(" | 항목: ").append(i.n()).append(" | 배점: ").append(i.w()).append(" | 평가 방식: ").append(MN.getOrDefault(i.m(), i.m()));
            if (i.kw() != null && !i.kw().isBlank()) p.append(" | 기준 표현: ").append(i.kw().replace("\n", " 그리고 "));
            if (!"kms".equals(i.m()) && !"cond".equals(i.m()) && i.s() != null && !"all".equals(i.s())) p.append(" | 범위: ").append(SN.get(i.s())).append(' ').append(i.k()).append("개 상담사 발화");
            if ("order".equals(i.m())) p.append(" | 앞쪽 ").append(i.k()).append("번째 상담사 발화 안에 이행하면 만점, 늦으면 절반");
            if (i.crit()) p.append(" | 중대 항목");
            p.append(" | 모범 화법: ").append(i.tip() == null || i.tip().isBlank() ? "-" : i.tip()).append('\n');
        }
        p.append("""

[채점 규칙]
- 각 항목은 0점부터 배점까지 0.5점 단위로 준다.
- 기준 표현은 예시다. 같은 뜻의 다른 표현도 인정하고, 형식만 맞고 뜻이 다르면 인정하지 않는다.
- 금지어 항목은 그런 표현이 한 번이라도 있으면 0점이다.
- KMS 일치·핵심 조건 항목은 [기준 지식]과 대조한다. 지식과 다르거나 지식에 없는 조건을 단정해 안내하면 감점한다. 기준 지식이 이 통화와 맞지 않으면 그 사실을 why에 적고 conf를 낮춘다.
- why는 상담사가 읽을 한국어 한 문장으로, 무엇이 되었고 무엇이 빠졌는지 구체적으로 쓴다.
- ev에는 근거가 된 발화 번호를 적는다(없으면 빈 배열).
- conf는 이 채점 전체에 대한 확신(0~100)이다.

[기준 지식]
""");
        var d = base != null && base.doc() != null ? engine.doc(base.doc()) : null;
        p.append(d == null ? "(추천 지식 없음)" : "KMS #" + d.n() + " " + d.t() + "\n" + (d.a().length() > 1500 ? d.a().substring(0, 1500) : d.a())).append("\n\n[통화 전사] 개인정보는 가려져 있음\n");
        for (int i = 0; i < lines.size(); i++) p.append(i).append(' ').append("c".equals(lines.get(i).r()) ? "고객: " : "상담사: ").append(Text.mask(lines.get(i).t()).text()).append('\n');
        p.append("\n[출력] 다른 글 없이 JSON 하나만:\n{\"items\":[");
        for (int k = 0; k < items.size(); k++) p.append(k == 0 ? "" : ",").append("{\"id\":\"").append(items.get(k).id()).append("\",\"sc\":0,\"why\":\"\",\"ev\":[]}");
        p.append("],\"conf\":0,\"comment\":\"총평 한 문장\"}");
        return p.toString();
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

    /** 시드 SQL 의 평가 통화 날짜를 오늘 기준 최근 영업일로 옮긴다 (데모를 언제 열어도 "최근 6영업일"이 되게). 옮긴 건수를 돌려준다. */
    @org.springframework.transaction.annotation.Transactional
    public int shiftSeedDates() {
        List<CallEntity> seed = calls.findAll().stream().filter(c -> c.seed).toList();
        List<String> have = seed.stream().map(c -> c.callDate).distinct().sorted().toList();
        if (have.isEmpty()) return 0;
        List<String> want = bizDays(have.size());
        if (have.equals(want)) return 0;
        Map<String, String> m = new HashMap<>(); for (int i = 0; i < have.size(); i++) m.put(have.get(i), want.get(i));
        for (CallEntity c : seed) c.callDate = m.get(c.callDate);
        calls.saveAll(seed);
        return seed.size();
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
        for (Accounts.Account ag : accounts.all()) {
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
                    apply(e, scorer.score(lines, rubricFor(ag.id()), null, null));
                    calls.save(e); n++;
                }
            }
        }
        log.info("시드 통화 {}건 채점", n);
        return n;
    }

    // ===== 채점 결과 + 검수 오버레이 =====
    /** AI 채점 원본을 저장하고, 검수 조정·이의제기 내역을 얹어 화면에 보일 결과를 다시 만든다. */
    public void apply(CallEntity e, QaScorer.Result r) {
        RSet set = setOf(e.agentId);
        e.aiQaJson = json.writeValueAsString(r);
        if (set != null) { e.rubricId = set.id(); e.rubricVersion = set.version(); }
        recompute(e);
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> rv(CallEntity e) {
        if (e.reviewJson == null || e.reviewJson.isBlank()) return new LinkedHashMap<>();
        Map<String, Object> m = json.readValue(e.reviewJson, new TypeReference<LinkedHashMap<String, Object>>() {});
        if (m.containsKey("kind")) { // 예전 형식 {by, byName, at, memo, kind}
            Map<String, Object> n = new LinkedHashMap<>(); Map<String, Object> who = Map.of("by", m.getOrDefault("by", ""), "at", m.getOrDefault("at", ""));
            if ("appeal".equals(m.get("kind"))) { Map<String, Object> ap = new LinkedHashMap<>(who); ap.put("msg", m.getOrDefault("memo", "")); n.put("ap", ap); }
            else { n.put("ok", who); n.put("cm", m.getOrDefault("memo", "")); }
            return n;
        }
        return m;
    }

    QaScorer.Result ai(CallEntity e) { return json.readValue(e.aiQaJson != null ? e.aiQaJson : e.qaJson, QaScorer.Result.class); }

    @SuppressWarnings("unchecked")
    void recompute(CallEntity e) {
        QaScorer.Result r = ai(e); Map<String, Object> rv = rv(e); Rubric rub = rubricFor(e.agentId);
        Map<String, Object> adj = rv.get("adj") instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
        List<QaScorer.ItemScore> items = r.items().stream().map(x -> adj.containsKey(x.id())
                ? new QaScorer.ItemScore(x.id(), x.n(), x.a(), x.w(), Math.max(0, Math.min(x.w(), ((Number) adj.get(x.id())).doubleValue())), x.why(), x.ev(), x.flag(), x.crit(), false) : x).toList();
        double total = r.total();
        if (!adj.isEmpty()) { double tw = Math.max(1, items.stream().mapToInt(QaScorer.ItemScore::w).sum()); total = Math.round(10 * items.stream().mapToDouble(x -> x.sc() == null ? 0 : x.sc()).sum() * 100 / tw) / 10.0; }
        QaScorer.Result nr = new QaScorer.Result(items, total, r.conf(), r.notes(), r.reasons(), r.status(), r.doc(), r.docTitle(), r.code(), r.type(), r.path(), rub.grade(total), total >= rub.th().pass(), r.engine());
        e.qaJson = json.writeValueAsString(nr); e.total = total; e.grade = nr.grade();
        boolean ap = rv.get("ap") != null && rv.get("apDone") == null;
        e.status = ap ? "appeal" : rv.get("ok") != null ? "confirmed" : r.status();
    }

    public List<Line> lines(CallEntity e) { return json.readValue(e.linesJson, new TypeReference<List<Line>>() {}); }

    /** sLLM 채점 (데모 qaPrompt + applyLLM). 꺼져 있거나 실패하면 null. */
    public QaScorer.Result llmScore(List<Line> lines, QaScorer.Result base, Rubric rub) { return llmScore(null, lines, base, rub); }

    private final com.gsn.wisen.integration.ai.AiEngines ai;

    /** AI 채점을 쓸 수 있는지: AI 엔진 서버(/qa/score) 또는 vLLM 직접 호출. */
    public boolean aiScoring() { return ai.qaRemote() || llm.enabled(); }

    /**
     * AI 채점. AI 엔진 서버가 있으면 /qa/score (개인정보·IPCC 항목은 빼고 보냄), 엔진이 실패해 fallback 이면 vLLM 직접 호출, 둘 다 없으면 null.
     * 응답은 같은 모양 {items:[{id, sc, why, ev}], conf, comment} 으로 맞춰 아래 공통 처리로 넘긴다.
     */
    public QaScorer.Result llmScore(String callId, List<Line> lines, QaScorer.Result base, Rubric rub) {
        JsonNode L = null; String by = null;
        if (ai.qaRemote()) {
            try {
                var items = rub.items().stream().filter(i -> i.on() && !"pii".equals(i.m()) && !"ipcc".equals(i.m()))
                        .map(i -> new com.gsn.wisen.integration.ai.AiApi.RubricItem(i.id(), i.a(), i.n(), i.w(), i.m(), i.s(), i.k(), i.kw(), i.tip(), i.crit())).toList();
                var refs = base.doc() == null ? List.<Integer>of() : List.of(base.doc());
                var sent = items.stream().map(com.gsn.wisen.integration.ai.AiApi.RubricItem::id).collect(java.util.stream.Collectors.toSet());
                var rule = base.items().stream().filter(x -> sent.contains(x.id())).map(x -> new com.gsn.wisen.integration.ai.AiApi.ItemScore(x.id(), x.sc(), x.why(), x.ev())).toList();
                var r = ai.qaScore(new com.gsn.wisen.integration.ai.AiApi.QaScoreRequest(callId == null ? "qa" : callId, com.gsn.wisen.call.CallService.history(lines),
                        new com.gsn.wisen.integration.ai.AiApi.RubricSpec(rub.id(), rub.version(), items), refs, rule, null));
                if (!"fallback".equals(r.status())) {
                    var o = json.createObjectNode(); var arr = o.putArray("items");
                    for (var x : r.items()) { var y = arr.addObject(); y.put("id", x.id()); if (x.score() != null) y.put("sc", x.score()); y.put("why", x.reason() == null ? "" : x.reason()); var ev = y.putArray("ev"); if (x.evidence() != null) x.evidence().forEach(ev::add); }
                    o.put("conf", r.confidence()); o.put("comment", r.comment() == null ? "" : r.comment());
                    L = o; by = "AI 엔진";
                }
            } catch (Exception ex) { org.slf4j.LoggerFactory.getLogger(QaService.class).warn("AI 엔진 채점 실패: {}", ex.getMessage()); }
        }
        if (L == null && llm.enabled()) { L = llm.chatJson("qa_score", "당신은 KSQI 기준 콜센터 품질 평가자입니다. JSON 으로만 답합니다.", qaPrompt(lines, base, rub)); by = "sLLM"; }
        if (L == null || !L.path("items").isArray()) return null;
        List<QaScorer.ItemScore> items = new ArrayList<>();
        for (QaScorer.ItemScore x : base.items()) {
            JsonNode y = null; for (JsonNode z : L.get("items")) if (x.id().equals(z.path("id").asText())) y = z;
            // 엔진이 판단하지 못한 항목(score null, status=partial)은 규칙 채점 결과를 그대로 둔다.
            if (y == null || "pii".equals(x.id()) || y.path("sc").isMissingNode() || y.path("sc").isNull()) { items.add(x); continue; }
            double sc = Math.max(0, Math.min(x.w(), Text.r5(y.path("sc").asDouble(0))));
            List<Integer> ev = new ArrayList<>(); for (JsonNode v : y.path("ev")) if (v.canConvertToInt() && v.asInt() >= 0 && v.asInt() < lines.size() && !ev.contains(v.asInt())) ev.add(v.asInt());
            java.util.Collections.sort(ev); if (ev.size() > 8) ev = new ArrayList<>(ev.subList(0, 8));
            String why = y.path("why").asText(""); if (why.length() > 200) why = why.substring(0, 200);
            items.add(new QaScorer.ItemScore(x.id(), x.n(), x.a(), x.w(), sc, why, ev, x.flag() && sc == 0, x.crit(), false));
        }
        double tw = Math.max(1, items.stream().mapToInt(QaScorer.ItemScore::w).sum());
        double total = Math.round(10 * items.stream().mapToDouble(x -> x.sc() == null ? 0 : x.sc()).sum() * 100 / tw) / 10.0;
        int conf = Math.max(5, Math.min(99, (int) Math.round(L.path("conf").asDouble(50))));
        List<String> reasons = new ArrayList<>(); var th = rub.th();
        if (total < th.review()) reasons.add("총점 " + QaScorer.fmt(total) + "점 < 검수 기준 " + QaScorer.fmt(th.review()) + "점");
        for (var x : items) if (x.crit() && (x.sc() == null ? 0 : x.sc()) < x.w()) reasons.add("중대 항목 감점: " + x.n());
        if (conf < th.conf()) reasons.add("AI 판단 신뢰도 " + conf + "% < " + th.conf() + "%");
        List<String> notes = new ArrayList<>(base.notes().stream().filter(t -> !t.contains("KMS 일치")).toList());
        if (!L.path("comment").asText("").isBlank()) notes.add(by + " 총평: " + L.path("comment").asText());
        return new QaScorer.Result(items, total, conf, notes, reasons, reasons.isEmpty() ? "auto" : "review", base.doc(), base.docTitle(), base.code(), base.type(), base.path(), rub.grade(total), total >= th.pass(), "llm");
    }

    /** 한 통화를 sLLM 으로 다시 채점. */
    @Transactional
    public Map<String, Object> llmOne(String id) {
        var me = accounts.require("allqa");
        if (!aiScoring()) throw ApiException.bad("AI 채점 엔진이 연결되지 않았습니다 (WISEN_AI_MODE=remote 또는 WISEN_LLM_BASE_URL)");
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        QaScorer.Result base = scorer.score(lines(e), rubricFor(e.agentId), null, null);
        QaScorer.Result L = llmScore(e.id, lines(e), base, rubricFor(e.agentId));
        if (L == null) throw ApiException.bad("AI 채점 엔진이 응답하지 않았습니다. 규칙 채점 결과를 유지합니다");
        apply(e, L); calls.save(e); audit.log(me.id(), "qa", "LLM 채점: " + id + " " + QaScorer.fmt(e.total) + "점");
        return detail(id);
    }

    // ----- 조회 -----
    public Map<String, Object> row(CallEntity e, boolean full) {
        var ag = accounts.byId(e.agentId).orElse(null);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", e.id); m.put("agentId", e.agentId); m.put("agentName", ag == null ? e.agentId : ag.name()); m.put("team", ag == null ? "" : ag.team());
        m.put("date", e.callDate); m.put("time", e.callTime); m.put("scenarioId", e.scenarioId); m.put("title", e.title); m.put("total", e.total); m.put("grade", e.grade);
        m.put("status", e.status); m.put("seed", e.seed); m.put("live", !e.seed);
        Rubric rub = rubricFor(e.agentId); m.put("pass", e.total >= rub.th().pass());
        if (full) {
            QaScorer.Result r = json.readValue(e.qaJson, QaScorer.Result.class); Map<String, Object> rv = rv(e);
            Object adj = rv.get("adj"); Set<String> adjKeys = adj instanceof Map<?, ?> mm ? mm.keySet().stream().map(String::valueOf).collect(java.util.stream.Collectors.toSet()) : Set.of();
            m.put("type", r.type()); m.put("code", r.code()); m.put("path", r.path()); m.put("doc", r.doc()); m.put("docTitle", r.docTitle()); m.put("eng", r.engine()); m.put("conf", r.conf());
            m.put("aiStatus", ai(e).status());
            m.put("items", r.items().stream().map(x -> { Map<String, Object> it = new LinkedHashMap<>(); it.put("id", x.id()); it.put("n", x.n()); it.put("a", x.a()); it.put("w", x.w());
                it.put("sc", x.sc() == null ? 0 : x.sc()); it.put("crit", x.crit()); it.put("why", x.why()); it.put("ev", x.ev()); if (adjKeys.contains(x.id())) it.put("adj", true); return it; }).toList());
            m.put("rubricId", e.rubricId); m.put("rubricVersion", e.rubricVersion);
        }
        return m;
    }

    public Map<String, Object> row(CallEntity e) { return row(e, false); }

    private boolean inScope(Accounts.Account me, String agentId) {
        if (accounts.features(me).contains("allqa")) return true;
        if ("lead".equals(me.role())) return accounts.byId(agentId).map(a -> a.team().equals(me.team())).orElse(false);
        return me.id().equals(agentId);
    }

    public List<Map<String, Object>> list(String agentId, String team, String status, boolean full) {
        var me = accounts.me();
        return calls.findAllByOrderByCallDateDescCallTimeDesc().stream().filter(e -> inScope(me, e.agentId)).map(e -> row(e, full))
                .filter(r -> agentId == null || agentId.isBlank() || agentId.equals(r.get("agentId")))
                .filter(r -> team == null || team.isBlank() || team.equals(r.get("team")))
                .filter(r -> status == null || status.isBlank() || status.equals(r.get("status"))).toList();
    }

    /** 대시보드·코칭용: 상담사 팀 비교를 위해 센터 전체 결과를 점수만 내려준다 (전사·근거 없음). */
    /** VOC: 고객 발화의 업무 키워드(최대 8개)와 불만 감정 여부. 전사는 바뀌지 않으므로 통화별로 캐시한다. */
    record Voc(List<String> kw, boolean neg) {}
    private final Map<String, Voc> vocCache = new java.util.concurrent.ConcurrentHashMap<>();
    private Voc voc(CallEntity e) {
        List<Line> c = lines(e).stream().filter(l -> "c".equals(l.r()) && !Text.isMeta(l.t())).toList();
        List<String> kw = engine.terms(String.join(" ", c.stream().map(Line::t).toList())).stream().distinct().limit(8).toList();
        // 통화 종료 때 저장한 감정 요약(엔진 임베딩 분류 또는 STT 감정)을 먼저 쓰고, 없으면 단어 규칙
        Boolean sv = null;
        try { if (e.summaryJson != null) { var n = json.readTree(e.summaryJson).path("emotion").path("neg"); if (n.isBoolean()) sv = n.asBoolean(); } } catch (Exception ignored) {}
        boolean neg = sv != null ? sv : c.stream().anyMatch(l -> "neg".equals(com.gsn.wisen.call.CallService.sentOf(l.t())));
        return new Voc(kw, neg);
    }

    public List<Map<String, Object>> stats() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (CallEntity e : calls.findAll()) {
            var ag = accounts.byId(e.agentId).orElse(null);
            QaScorer.Result r = json.readValue(e.qaJson, QaScorer.Result.class);
            Map<String, Object> m = new LinkedHashMap<>(); m.put("agentId", e.agentId); m.put("team", ag == null ? "" : ag.team()); m.put("date", e.callDate);
            m.put("total", e.total); m.put("pass", e.total >= rubricFor(e.agentId).th().pass()); m.put("status", e.status); m.put("eng", r.engine());
            m.put("items", r.items().stream().map(x -> Map.of("id", x.id(), "a", x.a() == null ? "" : x.a(), "w", x.w(), "sc", x.sc() == null ? 0 : x.sc())).toList());
            m.put("type", r.type() == null ? "" : r.type());
            Voc v = vocCache.computeIfAbsent(e.id, k -> voc(e)); m.put("kw", v.kw()); m.put("neg", v.neg());
            out.add(m);
        }
        return out;
    }

    public Map<String, Object> detail(String id) {
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        if (!inScope(accounts.me(), e.agentId)) throw ApiException.forbidden();
        Map<String, Object> m = new LinkedHashMap<>(row(e, true));
        m.put("lines", lines(e).stream().map(l -> Map.of("r", l.r(), "t", Text.mask(l.t()).text())).toList());
        m.put("qa", json.readTree(e.qaJson)); m.put("ai", json.readTree(e.aiQaJson != null ? e.aiQaJson : e.qaJson));
        m.put("summary", e.summaryJson == null ? null : json.readTree(e.summaryJson));
        Map<String, Object> rv = rv(e);
        for (String k : List.of("ok", "ap", "apDone")) if (rv.get(k) instanceof Map<?, ?> w) { Map<String, Object> c = new LinkedHashMap<>(); w.forEach((a, b) -> c.put(String.valueOf(a), b));
            c.put("byName", accounts.byId(String.valueOf(c.get("by"))).map(Accounts.Account::name).orElse(String.valueOf(c.get("by")))); rv.put(k, c); }
        m.put("rv", rv);
        RSet set = e.rubricId == null ? null : sets.get(e.rubricId);
        m.put("rubricName", set == null ? null : set.name());
        m.put("ops", e.ops == null || e.ops.isBlank() ? List.of() : Arrays.stream(e.ops.split(",")).map(o -> Scenarios.OPN.getOrDefault(o, o)).toList());
        m.put("llm", aiScoring());
        return m;
    }

    public record ReviewInput(Map<String, Double> adjust, String memo) {}

    /** 2차 검수 확정 (이의제기 중이면 이의 처리 완료). AI 점수와 다른 항목만 조정으로 남긴다. */
    @Transactional
    public Map<String, Object> review(String id, ReviewInput in) {
        var me = accounts.require("review");
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        QaScorer.Result a = ai(e); Map<String, Object> rv = rv(e);
        Map<String, Double> adj = new LinkedHashMap<>();
        if (in.adjust() != null) for (var x : a.items()) { Double v = in.adjust().get(x.id()); if (v != null && !v.equals(x.sc())) adj.put(x.id(), Math.max(0, Math.min(x.w(), v))); }
        if (adj.isEmpty()) rv.remove("adj"); else rv.put("adj", adj);
        String cm = in.memo() == null ? "" : in.memo().trim(); rv.put("cm", cm);
        Map<String, Object> who = new LinkedHashMap<>(Map.of("by", me.id(), "at", nowKst()));
        rv.put("ok", who);
        boolean appeal = rv.get("ap") != null && rv.get("apDone") == null;
        if (appeal) { Map<String, Object> d = new LinkedHashMap<>(who); d.put("cm", cm); rv.put("apDone", d); }
        e.reviewJson = json.writeValueAsString(rv); recompute(e); calls.save(e);
        audit.log(me.id(), "qa", (appeal ? "이의 처리 완료: " : "2차 검수 확정: ") + id + " → " + QaScorer.fmt(e.total) + "점");
        return detail(id);
    }

    /** AI 판정으로 되돌리기: 검수 조정·확정을 지운다 (이의제기 기록은 남김). */
    @Transactional
    public Map<String, Object> undoReview(String id) {
        var me = accounts.require("review");
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        Map<String, Object> rv = rv(e); rv.remove("adj"); rv.remove("ok"); rv.remove("cm");
        e.reviewJson = json.writeValueAsString(rv); recompute(e); calls.save(e);
        audit.log(me.id(), "qa", "AI 판정으로 되돌림: " + id);
        return detail(id);
    }

    public record AppealInput(String reason) {}

    @Transactional
    public Map<String, Object> appeal(String id, AppealInput in) {
        var me = accounts.me();
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        if (!me.id().equals(e.agentId)) throw ApiException.forbidden();
        if (in.reason() == null || in.reason().isBlank()) throw ApiException.bad("이의 내용을 적어 주세요");
        Map<String, Object> rv = rv(e);
        rv.put("ap", new LinkedHashMap<>(Map.of("by", me.id(), "at", nowKst(), "msg", in.reason().trim()))); rv.remove("apDone"); rv.remove("ok");
        e.reviewJson = json.writeValueAsString(rv); recompute(e); calls.save(e);
        audit.log(me.id(), "qa", "이의제기: " + id);
        return detail(id);
    }

    public record AltInput(String rubricId) {}

    /** 다른 루브릭으로 채점해 보기 (저장하지 않음). */
    public Map<String, Object> altScore(String id, AltInput in) {
        accounts.require("allqa");
        CallEntity e = calls.findById(id).orElseThrow(() -> ApiException.notFound("통화 " + id));
        RSet x = sets.get(in.rubricId()); if (x == null) throw ApiException.notFound("루브릭 " + in.rubricId());
        QaScorer.Result r = scorer.score(lines(e), x.rubric(), null, null);
        return Map.of("name", x.name(), "version", x.version(), "result", r);
    }

    static String nowKst() { var t = LocalDateTime.now(ZoneId.of("Asia/Seoul")); return String.format("%d-%02d-%02d %02d:%02d", t.getYear(), t.getMonthValue(), t.getDayOfMonth(), t.getHour(), t.getMinute()); }

    /** 대시보드: 상담사·팀·항목별 이행률. */
    public Map<String, Object> dashboard() {
        var me = accounts.me();
        List<CallEntity> all = calls.findAll();
        List<CallEntity> scope = all.stream().filter(e -> accounts.features(me).contains("allqa") || ("lead".equals(me.role())
                ? accounts.byId(e.agentId).map(a -> a.team().equals(me.team())).orElse(false) : me.id().equals(e.agentId))).toList();
        Map<String, double[]> byAgent = new TreeMap<>(); Map<String, double[]> byItem = new LinkedHashMap<>(); Map<String, double[]> byDay = new TreeMap<>(); Map<String, Integer> types = new HashMap<>();
        int review = 0, pass = 0;
        for (CallEntity e : scope) {
            byAgent.computeIfAbsent(e.agentId, k -> new double[3]); double[] a = byAgent.get(e.agentId); a[0]++; a[1] += e.total; if (e.total >= rubricFor(e.agentId).th().pass()) a[2]++;
            double[] d = byDay.computeIfAbsent(e.callDate, k -> new double[2]); d[0]++; d[1] += e.total;
            if ("review".equals(e.status) || "appeal".equals(e.status)) review++; if (e.total >= rubricFor(e.agentId).th().pass()) pass++;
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
                "passRate", n == 0 ? 0 : Math.round(100.0 * pass / n), "review", review, "passLine", rubric().th().pass(), "agents", agents, "items", items, "days", days, "types", topTypes);
    }
}
