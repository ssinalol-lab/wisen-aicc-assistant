package com.gsn.wisen.assist;

import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import com.gsn.wisen.assist.AssistRepos.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Agent Assist 추천 범위 (고객사 12/18 질의답변 SFR-029).
 * - 스크립트 추천: 등록된 스크립트를 상담유형(코드 접두어)·대화 단계·고객 발화 키워드로 고른다.
 * - Next Best Action: 유형·상황별 룰(관리자 등록)로 상담사가 다음에 처리할 일을 고른다.
 * - 추천 이력: 통화별로 처음 추천된 항목을 저장하고, 상담사 클릭·채택·피드백을 덧붙인다. 통계는 DB 집계.
 * sLLM 을 부르지 않는다 (룰 기반·검색 결과·DB 집계).
 */
@Service
public class AssistService {
    private static final Logger log = LoggerFactory.getLogger(AssistService.class);
    public static final Map<String, String> STAGES = linked("open", "첫인사", "verify", "본인확인", "empathy", "공감·사과", "guide", "안내", "hold", "대기", "close", "마무리");
    public static final List<String> CATEGORIES = List.of("확인", "처리", "안내", "이관", "후속");
    public static final Map<String, String> KINDS = linked("doc", "업무지식", "faq", "FAQ", "script", "스크립트", "nba", "다음 할 일");
    private static final Pattern VERIFIED = Pattern.compile("본인 ?확인|성함|생년월일|확인되었|확인됐");
    private static final Pattern CLOSING = Pattern.compile("감사합니다|고맙습니다|알겠습니다|그렇게 할게|됐어요|될 것 같|수고하세요");
    private static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private final ScriptRepo scripts; private final NbaRepo rules; private final RecLogRepo logs;
    private final SearchEngine engine; private final Audit audit; private final ObjectMapper json;
    private volatile List<ScriptEntity> scriptCache = List.of();
    private volatile List<NbaRuleEntity> ruleCache = List.of();
    /** 통화별로 이미 기록한 추천 (callId → kind:ref) */
    private final Map<String, Set<String>> seen = new ConcurrentHashMap<>();
    private final ExecutorService writer = Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "rec-log"); t.setDaemon(true); return t; });

    public AssistService(ScriptRepo scripts, NbaRepo rules, RecLogRepo logs, SearchEngine engine, Audit audit, ObjectMapper json) {
        this.scripts = scripts; this.rules = rules; this.logs = logs; this.engine = engine; this.audit = audit; this.json = json;
    }

    public void reload() {
        scriptCache = scripts.findAll().stream().sorted(Comparator.comparingInt((ScriptEntity e) -> e.sortNo).thenComparing(e -> e.id)).toList();
        ruleCache = rules.findAll().stream().sorted(Comparator.comparingInt((NbaRuleEntity e) -> e.priority).thenComparing(e -> e.id)).toList();
    }

    // ---------- 추천 ----------
    /** 코드 접두어 목록과 상담유형 코드가 맞는 가장 긴 접두어 길이. 목록이 비면 0(모든 유형), 맞는 게 없으면 -1. */
    static int spec(String codes, String code) {
        if (codes == null || codes.isBlank()) return 0;
        if (code == null || code.isBlank()) return -1;
        int best = -1;
        for (String p : codes.split(",")) { String x = p.trim(); if (!x.isEmpty() && code.startsWith(x)) best = Math.max(best, x.length()); }
        return best;
    }

    /** 발화에서 처음 걸린 키워드 (| 구분). 없으면 null */
    static String hit(String keywords, String text) {
        if (keywords == null || keywords.isBlank() || text == null) return null;
        for (String k : keywords.split("\\|")) { String x = k.trim(); if (!x.isEmpty() && text.contains(x)) return x; }
        return null;
    }

    private static String custText(List<Line> lines) {
        return lines.stream().filter(l -> "c".equals(l.r()) && !Text.isMeta(l.t())).map(Line::t).collect(Collectors.joining(" "));
    }
    private static String lastCust(List<Line> lines) {
        for (int i = lines.size() - 1; i >= 0; i--) if ("c".equals(lines.get(i).r()) && !Text.isMeta(lines.get(i).t())) return lines.get(i).t();
        return "";
    }

    /**
     * 스크립트 추천 (최대 3건). 상담유형이 맞는 안내 스크립트를 먼저, 대화 단계(첫인사·본인확인·마무리)와 고객 감정(공감)을 덧붙인다.
     * neg: 마지막 고객 발화가 부정 감정인지.
     */
    public List<Map<String, Object>> scripts(String code, List<Line> lines, String agentName, boolean neg) {
        String cust = custText(lines), last = lastCust(lines);
        boolean agentSpoke = lines.stream().anyMatch(l -> "a".equals(l.r()));
        boolean verified = lines.stream().anyMatch(l -> "a".equals(l.r()) && VERIFIED.matcher(l.t()).find());
        boolean closing = CLOSING.matcher(last).find();
        TypeCode t = code == null ? null : engine.type(code);
        record C(ScriptEntity e, int score, String why) {}
        List<C> cs = new ArrayList<>(); boolean verifyPicked = false;
        for (ScriptEntity e : scriptCache) {
            if (!e.active) continue;
            int sp = spec(e.codes, code); if (sp < 0) continue;
            String kw = hit(e.keywords, "guide".equals(e.stage) ? cust : last);
            int score; String why;
            switch (e.stage) {
                case "open" -> { if (agentSpoke) continue; score = 100; why = "단계: 첫인사"; }
                case "verify" -> { if (verified || verifyPicked || lines.size() > 10 || !agentSpoke) continue; verifyPicked = true; score = 60; why = "단계: 본인확인 전"; }
                case "empathy" -> { if (!neg && kw == null) continue; score = 75; why = neg ? "고객 불만 감지" : "키워드 '" + kw + "'"; }
                case "hold" -> { if (kw == null) continue; score = 25; why = "키워드 '" + kw + "'"; }
                case "close" -> { if (!closing || lines.size() < 6) continue; score = 80; why = "단계: 마무리"; }
                default -> { if (sp <= 0 || (kw == null && e.keywords != null && !e.keywords.isBlank() && sp < 9)) continue; /* 대·중분류로만 맞으면 키워드가 있어야 한다 */ score = 50 + sp * 2 + (kw != null ? 20 : 0); why = "유형 " + (t == null ? code : t.s()) + (kw != null ? " · '" + kw + "'" : ""); }
            }
            cs.add(new C(e, score, why));
        }
        cs.sort(Comparator.comparingInt((C c) -> -c.score).thenComparingInt(c -> c.e.sortNo));
        List<Map<String, Object>> out = new ArrayList<>();
        for (C c : cs) {
            if (out.size() >= 3) break;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", c.e.id); m.put("stage", c.e.stage); m.put("stageName", STAGES.getOrDefault(c.e.stage, c.e.stage)); m.put("title", c.e.title);
            m.put("body", c.e.body.replace("{상담사}", agentName == null || agentName.isBlank() ? "상담사" : agentName)); m.put("why", c.why);
            doc(m, c.e.kmsNo); out.add(m);
        }
        return out;
    }

    /** Next Best Action (최대 4건): 유형이 맞는 룰과 키워드·부정 감정 룰을 우선순위대로. */
    public List<Map<String, Object>> nba(String code, List<Line> lines, boolean neg) {
        String cust = custText(lines);
        TypeCode t = code == null ? null : engine.type(code);
        List<Map<String, Object>> out = new ArrayList<>();
        for (NbaRuleEntity r : ruleCache) {
            if (!r.active || out.size() >= 4) continue;
            int sp = spec(r.codes, code); if (sp < 0) continue;
            String why;
            switch (r.cond) {
                case "always" -> { if (sp <= 0) continue; why = "유형 " + (t == null ? code : t.s()); }
                case "keyword" -> { String k = hit(r.keywords, cust); if (k == null) continue; why = (sp > 0 ? "유형 " + (t == null ? code : t.s()) + " · " : "") + "키워드 '" + k + "'"; }
                case "neg" -> { if (!neg) continue; why = "고객 부정 감정"; }
                default -> { continue; }
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.id); m.put("action", r.action); m.put("category", r.category); m.put("why", why);
            if (sp > 0) m.put("typed", true); // 유형 규칙 (공통 규칙은 표시 없음)
            doc(m, r.kmsNo); out.add(m);
        }
        return out;
    }

    private void doc(Map<String, Object> m, Integer kmsNo) {
        if (kmsNo == null) return;
        Doc d = engine.doc(kmsNo); if (d == null) return;
        m.put("kmsNo", d.n()); m.put("kmsTitle", d.t());
    }

    // ---------- 이력 ----------
    /** 처음 추천된 항목만 이력에 쓴다 (통화·종류·대상이 같으면 한 번). */
    public void logShown(String callId, String agentId, String typeCode, String kind, List<Map<String, Object>> items) {
        if (items == null || items.isEmpty()) return;
        Set<String> s = seen.computeIfAbsent(callId, k -> ConcurrentHashMap.newKeySet());
        List<RecLogEntity> add = new ArrayList<>(); int rank = 0;
        Instant now = Instant.now(); String day = LocalDate.now(KST).toString();
        for (Map<String, Object> it : items) {
            rank++;
            String ref = String.valueOf("doc".equals(kind) || "faq".equals(kind) ? it.get("n") : it.get("id"));
            if (!s.add(kind + ":" + ref)) continue;
            RecLogEntity e = new RecLogEntity();
            e.callId = callId; e.agentId = agentId; e.shownAt = now; e.callDate = day; e.kind = kind; e.ref = ref; e.typeCode = typeCode; e.rnk = rank;
            if ("doc".equals(kind) || "faq".equals(kind)) {
                e.title = cut((String) it.get("title"), 300); e.docNo = (Integer) it.get("n"); e.docTitle = e.title;
                e.evidence = cut((String) it.get("evidence"), 1000); e.score = it.get("score") instanceof Number n ? n.intValue() : null;
            } else {
                e.title = cut((String) ("nba".equals(kind) ? it.get("action") : it.get("title")), 300);
                e.docNo = (Integer) it.get("kmsNo"); e.docTitle = cut((String) it.get("kmsTitle"), 300);
                e.evidence = cut((String) it.get("why"), 1000);
            }
            add.add(e);
        }
        if (!add.isEmpty()) writer.submit(() -> { try { logs.saveAll(add); } catch (Exception ex) { log.warn("추천 이력 저장 실패: {}", ex.getMessage()); } });
    }

    public void forget(String callId) { seen.remove(callId); }

    /** 상담사 활용: open(원문·근거 열기) → clicked, adopt(상담에 활용·복사·처리 완료) → adopted, vote ±1 */
    public Map<String, Object> event(String callId, String kind, String ref, String action, Integer value) {
        if (!KINDS.containsKey(kind)) throw ApiException.bad("kind 는 doc·faq·script·nba 입니다");
        Future<?> f = writer.submit(() -> {
            RecLogEntity e = logs.findByCallIdAndKindAndRef(callId, kind, ref).orElse(null);
            if (e == null) return;
            Instant now = Instant.now();
            switch (action) {
                case "open" -> { if (!e.clicked) { e.clicked = true; e.clickedAt = now; } }
                case "adopt" -> { if (!e.clicked) { e.clicked = true; e.clickedAt = now; } if (!e.adopted) { e.adopted = true; e.adoptedAt = now; } }
                case "unadopt" -> { e.adopted = false; e.adoptedAt = null; }
                case "vote" -> e.vote = value == null ? 0 : Integer.signum(value);
                default -> { return; }
            }
            logs.save(e);
        });
        try { f.get(3, TimeUnit.SECONDS); } catch (Exception ignored) {}
        return logs.findByCallIdAndKindAndRef(callId, kind, ref).map(this::row).orElse(Map.of("callId", callId, "kind", kind, "ref", ref, "logged", false));
    }

    public List<Map<String, Object>> callLogs(String callId) {
        try { writer.submit(() -> {}).get(3, TimeUnit.SECONDS); } catch (Exception ignored) {}
        return logs.findByCallIdOrderByIdAsc(callId).stream().map(this::row).toList();
    }

    public List<Map<String, Object>> recent(String agentId, String kind, String code, Boolean adopted, int limit) {
        try { writer.submit(() -> {}).get(3, TimeUnit.SECONDS); } catch (Exception ignored) {}
        return logs.findTop300ByOrderByIdDesc().stream()
                .filter(e -> agentId == null || agentId.isBlank() || agentId.equals(e.agentId))
                .filter(e -> kind == null || kind.isBlank() || kind.equals(e.kind))
                .filter(e -> code == null || code.isBlank() || (e.typeCode != null && e.typeCode.startsWith(code)))
                .filter(e -> adopted == null || adopted == e.adopted)
                .limit(Math.max(1, Math.min(300, limit))).map(this::row).toList();
    }

    private Map<String, Object> row(RecLogEntity e) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", e.id); m.put("callId", e.callId); m.put("agentId", e.agentId); m.put("date", e.callDate);
        m.put("shownAt", e.shownAt == null ? null : e.shownAt.atZone(KST).toLocalDateTime().withNano(0).toString());
        m.put("kind", e.kind); m.put("kindName", KINDS.get(e.kind)); m.put("ref", e.ref); m.put("title", e.title);
        m.put("docNo", e.docNo); m.put("docTitle", e.docTitle); m.put("evidence", e.evidence); m.put("typeCode", e.typeCode);
        TypeCode t = e.typeCode == null ? null : engine.type(e.typeCode); m.put("typeName", t == null ? "" : t.m() + " > " + t.s());
        m.put("rank", e.rnk); m.put("score", e.score); m.put("clicked", e.clicked); m.put("adopted", e.adopted); m.put("vote", e.vote); m.put("seed", e.seed);
        return m;
    }

    /** 기본 통계 (DB 집계): 추천 건수, 클릭률·채택률, 종류별, 상담유형별, 지식별, 일자별, 보완 대상(많이 추천됐지만 채택이 적은 지식). */
    public Map<String, Object> stats(int days) {
        try { writer.submit(() -> {}).get(3, TimeUnit.SECONDS); } catch (Exception ignored) {}
        String from = LocalDate.now(KST).minusDays(Math.max(1, Math.min(365, days)) - 1).toString();
        List<RecLogEntity> rs = logs.findByCallDateGreaterThanEqual(from);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("from", from); out.put("to", LocalDate.now(KST).toString()); out.put("days", days);
        out.put("total", agg(rs)); out.put("calls", rs.stream().map(e -> e.callId).distinct().count());
        out.put("byKind", KINDS.entrySet().stream().map(k -> { var m = agg(rs.stream().filter(e -> k.getKey().equals(e.kind)).toList()); m.put("kind", k.getKey()); m.put("name", k.getValue()); return m; }).toList());
        Map<String, List<RecLogEntity>> byType = rs.stream().filter(e -> e.typeCode != null && !e.typeCode.isBlank()).collect(Collectors.groupingBy(e -> e.typeCode));
        out.put("byType", byType.entrySet().stream().map(en -> { var m = agg(en.getValue()); TypeCode t = engine.type(en.getKey()); m.put("code", en.getKey());
            m.put("name", t == null ? en.getKey() : t.l() + " > " + t.m() + " > " + t.s()); m.put("calls", en.getValue().stream().map(e -> e.callId).distinct().count()); return m; })
            .sorted(Comparator.comparingLong((Map<String, Object> m) -> -((Number) m.get("shown")).longValue())).limit(15).toList());
        Map<String, List<RecLogEntity>> byItem = rs.stream().collect(Collectors.groupingBy(e -> e.kind + ":" + e.ref));
        List<Map<String, Object>> items = byItem.values().stream().map(v -> { var m = agg(v); RecLogEntity e = v.get(0); m.put("kind", e.kind); m.put("kindName", KINDS.get(e.kind)); m.put("ref", e.ref);
            m.put("title", e.title); m.put("docNo", e.docNo); m.put("avgRank", Math.round(10.0 * v.stream().mapToInt(x -> x.rnk == null ? 0 : x.rnk).average().orElse(0)) / 10.0); return m; }).toList();
        out.put("byItem", items.stream().sorted(Comparator.comparingLong((Map<String, Object> m) -> -((Number) m.get("adopted")).longValue()).thenComparingLong(m -> -((Number) m.get("shown")).longValue())).limit(20).toList());
        out.put("weak", items.stream().filter(m -> ("doc".equals(m.get("kind")) || "faq".equals(m.get("kind"))) && ((Number) m.get("shown")).longValue() >= 5 && ((Number) m.get("adoptRate")).doubleValue() < 15)
            .sorted(Comparator.comparingLong((Map<String, Object> m) -> -((Number) m.get("shown")).longValue())).limit(10).toList());
        TreeMap<String, List<RecLogEntity>> byDay = rs.stream().collect(Collectors.groupingBy(e -> e.callDate == null ? "" : e.callDate, TreeMap::new, Collectors.toList()));
        out.put("daily", byDay.entrySet().stream().map(en -> { var m = agg(en.getValue()); m.put("date", en.getKey()); return m; }).toList());
        out.put("seedShare", rs.isEmpty() ? 0 : Math.round(100.0 * rs.stream().filter(e -> e.seed).count() / rs.size()));
        return out;
    }

    private static Map<String, Object> agg(List<RecLogEntity> v) {
        long n = v.size(), c = v.stream().filter(e -> e.clicked).count(), a = v.stream().filter(e -> e.adopted).count();
        long up = v.stream().filter(e -> e.vote > 0).count(), down = v.stream().filter(e -> e.vote < 0).count();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("shown", n); m.put("clicked", c); m.put("adopted", a); m.put("up", up); m.put("down", down);
        m.put("clickRate", n == 0 ? 0 : Math.round(1000.0 * c / n) / 10.0); m.put("adoptRate", n == 0 ? 0 : Math.round(1000.0 * a / n) / 10.0);
        return m;
    }

    /**
     * 시연용: 시드 평가 통화(seed=true)마다 추천 이력을 만들어 둔다. 기동할 때마다 시드 이력만 지우고 다시 만든다(시드 날짜가 옮겨지므로).
     * 실제 통화 이력(seed=false)은 건드리지 않는다.
     */
    public int reseed(List<com.gsn.wisen.call.CallEntity> calls) {
        logs.deleteSeed();
        List<RecLogEntity> all = new ArrayList<>();
        for (var c : calls) {
            if (!c.seed) continue;
            try {
                List<Line> lines = new ArrayList<>(); for (JsonNode x : json.readTree(c.linesJson)) lines.add(new Line(x.path("r").asText(), x.path("t").asText()));
                JsonNode qa = c.qaJson == null ? null : json.readTree(c.qaJson);
                String code = qa == null ? null : qa.path("code").asText(null);
                if (code != null && code.isBlank()) code = null;
                Instant at = LocalDateTime.parse(c.callDate + "T" + (c.callTime == null ? "10:00" : c.callTime)).atZone(KST).toInstant();
                List<RecLogEntity> rows = new ArrayList<>();
                int rank = 0;
                // 통화 내용으로 다시 검색해 업무지식 3건·FAQ 1건을 추천했다고 본다 (실시간 추천과 같은 색인)
                var q = engine.qOf(lines); List<Hit> hits = q.isEmpty() ? List.of() : engine.search(q, engine.qTx(lines));
                if (code != null) { String cc = code; List<Hit> a0 = new ArrayList<>(), b0 = new ArrayList<>(); for (Hit h : hits) (cc.equals(h.d().c()) ? a0 : b0).add(h); a0.addAll(b0); hits = a0; }
                for (Hit h : hits) { if (h.d().faq() || rank >= 3) continue; Doc d = h.d(); rows.add(seedRow(c, at, code, "doc", String.valueOf(d.n()), d.t(), d.n(), d.t(), engine.evidence(h, q), ++rank)); }
                for (Hit h : hits) { if (!h.d().faq()) continue; Doc d = h.d(); rows.add(seedRow(c, at, code, "faq", String.valueOf(d.n()), d.t(), d.n(), d.t(), engine.evidence(h, q), 1)); break; }
                if (code != null) {
                    int sr = 0; for (var s : scripts(code, lines.subList(0, Math.min(3, lines.size())), "", false)) rows.add(seedRow(c, at, code, "script", String.valueOf(s.get("id")), (String) s.get("title"), (Integer) s.get("kmsNo"), (String) s.get("kmsTitle"), (String) s.get("why"), ++sr));
                    for (var s : scripts(code, lines, "", false)) if (rows.stream().noneMatch(r -> "script".equals(r.kind) && r.ref.equals(String.valueOf(s.get("id"))))) rows.add(seedRow(c, at, code, "script", String.valueOf(s.get("id")), (String) s.get("title"), (Integer) s.get("kmsNo"), (String) s.get("kmsTitle"), (String) s.get("why"), ++sr));
                    int nr = 0; for (var r : nba(code, lines, false)) rows.add(seedRow(c, at, code, "nba", String.valueOf(r.get("id")), (String) r.get("action"), (Integer) r.get("kmsNo"), (String) r.get("kmsTitle"), (String) r.get("why"), ++nr));
                }
                all.addAll(rows);
            } catch (Exception e) { log.warn("시드 추천 이력 생성 건너뜀 {}: {}", c.id, e.getMessage()); }
        }
        logs.saveAll(all);
        return all.size();
    }

    private static RecLogEntity seedRow(com.gsn.wisen.call.CallEntity c, Instant at, String code, String kind, String ref, String title, Integer docNo, String docTitle, String ev, int rank) {
        RecLogEntity e = new RecLogEntity();
        e.callId = c.id; e.agentId = c.agentId; e.shownAt = at; e.callDate = c.callDate; e.kind = kind; e.ref = ref; e.title = cut(title, 300);
        e.docNo = docNo; e.docTitle = cut(docTitle, 300); e.evidence = cut(ev, 1000); e.typeCode = code; e.rnk = rank; e.seed = true;
        // 시연용 활용 여부: 통화·대상마다 고정된 난수. 1순위·다음 할 일일수록 많이 쓴다
        double p = switch (kind) { case "doc" -> rank == 1 ? .62 : rank == 2 ? .34 : .14; case "faq" -> .38; case "script" -> rank == 1 ? .55 : .3; default -> rank <= 2 ? .7 : .4; };
        double r = rnd(c.id + kind + ref), r2 = rnd(ref + c.id);
        e.adopted = r < p; e.clicked = e.adopted || r2 < .35; e.vote = e.adopted && r2 < .2 ? 1 : !e.clicked && r2 > .93 ? -1 : 0;
        if (e.clicked) e.clickedAt = at.plusSeconds(20 + (long) (r2 * 200)); if (e.adopted) e.adoptedAt = at.plusSeconds(40 + (long) (r * 240));
        return e;
    }
    private static double rnd(String s) { long h = 1125899906842597L; for (int i = 0; i < s.length(); i++) h = 31 * h + s.charAt(i); h ^= (h >>> 33); h *= 0xff51afd7ed558ccdL; h ^= (h >>> 33); return (h >>> 11) / (double) (1L << 53); }

    // ---------- 관리 (스크립트 · NBA 룰) ----------
    public List<ScriptEntity> scriptList() { return scriptCache; }
    public List<NbaRuleEntity> ruleList() { return ruleCache; }

    public ScriptEntity saveScript(Integer id, ScriptEntity in, String actor) {
        if (in.title == null || in.title.isBlank() || in.body == null || in.body.isBlank()) throw ApiException.bad("제목과 문구를 입력하세요");
        if (!STAGES.containsKey(in.stage)) throw ApiException.bad("단계는 " + String.join("·", STAGES.keySet()) + " 중 하나입니다");
        ScriptEntity e = id == null ? new ScriptEntity() : scripts.findById(id).orElseThrow(() -> ApiException.notFound("스크립트 " + id));
        boolean isNew = id == null;
        if (isNew) e.id = scripts.findAll().stream().mapToInt(x -> x.id).max().orElse(0) + 1;
        e.codes = norm(in.codes); e.stage = in.stage; e.title = cut(in.title.trim(), 100); e.body = cut(in.body.trim(), 1000); e.keywords = cut(nz(in.keywords).trim(), 300);
        e.kmsNo = in.kmsNo; e.sortNo = in.sortNo; e.active = in.active; e.updatedAt = Instant.now(); e.updatedBy = actor;
        scripts.save(e); reload();
        audit.log(actor, "assist", (isNew ? "스크립트 추가" : "스크립트 수정") + ": #" + e.id + " " + e.title);
        return e;
    }
    public void deleteScript(int id, String actor) {
        ScriptEntity e = scripts.findById(id).orElseThrow(() -> ApiException.notFound("스크립트 " + id)); scripts.delete(e); reload();
        audit.log(actor, "assist", "스크립트 삭제: #" + id + " " + e.title);
    }

    public NbaRuleEntity saveRule(Integer id, NbaRuleEntity in, String actor) {
        if (in.action == null || in.action.isBlank()) throw ApiException.bad("다음 할 일을 입력하세요");
        if (!Set.of("always", "keyword", "neg").contains(in.cond)) throw ApiException.bad("조건은 always·keyword·neg 중 하나입니다");
        if ("keyword".equals(in.cond) && (in.keywords == null || in.keywords.isBlank())) throw ApiException.bad("키워드 조건에는 키워드를 넣어야 합니다");
        if ("always".equals(in.cond) && (in.codes == null || in.codes.isBlank())) throw ApiException.bad("항상 조건에는 상담유형을 지정해야 합니다");
        if (!CATEGORIES.contains(in.category)) throw ApiException.bad("구분은 " + String.join("·", CATEGORIES) + " 중 하나입니다");
        NbaRuleEntity e = id == null ? new NbaRuleEntity() : rules.findById(id).orElseThrow(() -> ApiException.notFound("룰 " + id));
        boolean isNew = id == null;
        if (isNew) e.id = rules.findAll().stream().mapToInt(x -> x.id).max().orElse(0) + 1;
        e.codes = norm(in.codes); e.cond = in.cond; e.keywords = cut(nz(in.keywords).trim(), 300); e.action = cut(in.action.trim(), 300); e.category = in.category;
        e.kmsNo = in.kmsNo; e.priority = Math.max(0, Math.min(999, in.priority)); e.active = in.active; e.updatedAt = Instant.now(); e.updatedBy = actor;
        rules.save(e); reload();
        audit.log(actor, "assist", (isNew ? "NBA 룰 추가" : "NBA 룰 수정") + ": #" + e.id + " " + e.action);
        return e;
    }
    public void deleteRule(int id, String actor) {
        NbaRuleEntity e = rules.findById(id).orElseThrow(() -> ApiException.notFound("룰 " + id)); rules.delete(e); reload();
        audit.log(actor, "assist", "NBA 룰 삭제: #" + id + " " + e.action);
    }

    /** 관리 화면 미리보기: 상담유형과 고객 발화를 넣으면 지금 룰로 무엇이 나오는지. */
    public Map<String, Object> preview(String code, String text, boolean neg) {
        List<Line> lines = new ArrayList<>(); lines.add(new Line("a", "감사합니다. 고객센터입니다.")); if (text != null && !text.isBlank()) lines.add(new Line("c", text));
        return Map.of("scripts", scripts(code, lines, "김하늘", neg), "nba", nba(code, lines, neg));
    }

    private static String norm(String codes) { return codes == null ? "" : Arrays.stream(codes.split("[,\\s]+")).map(String::trim).filter(x -> !x.isEmpty()).distinct().collect(Collectors.joining(",")); }
    private static String nz(String s) { return s == null ? "" : s; }
    private static String cut(String s, int n) { return s == null ? null : s.length() > n ? s.substring(0, n) : s; }
    private static Map<String, String> linked(String... kv) { Map<String, String> m = new LinkedHashMap<>(); for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]); return Collections.unmodifiableMap(m); }
}
