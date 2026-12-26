package com.gsn.wisen.call;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import com.gsn.wisen.knowledge.KnowledgeController;
import com.gsn.wisen.qa.QaScorer;
import com.gsn.wisen.qa.QaService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 통화 세션과 실시간 분석 파이프라인 (설계서 5장 "통화 중 처리 흐름").
 * 세그먼트 도착 → 마스킹 → 상담유형 분류 → 지식 추천·다음 할 일 → 실시간 QA 점검 → STOMP /topic/call/{callId}.
 * 시연 모드에서는 시나리오 대본을 STT 처럼 부분·확정 결과로 흘려 보낸다(STT 어댑터: replay).
 */
@Service
public class CallService {
    private static final Logger log = LoggerFactory.getLogger(CallService.class);
    private static final Pattern CUST_NAME = Pattern.compile("^([가-힣]{2,3})(?:이고요|이요)?,?\\s*(\\d{6})");

    private final SearchEngine engine; private final QaScorer scorer; private final QaService qa; private final Summarizer summarizer;
    private final Scenarios scenarios; private final CallRepo repo; private final SimpMessagingTemplate ws; private final ObjectMapper json;
    private final Accounts accounts; private final Audit audit; private final KnowledgeController kc;
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final ScheduledExecutorService timer = Executors.newScheduledThreadPool(4);
    private final ExecutorService llmPool = Executors.newFixedThreadPool(2);
    private final ExecutorService aiPool = Executors.newFixedThreadPool(4);
    private final com.gsn.wisen.integration.ai.AiEngines ai;
    private final com.gsn.wisen.assist.AssistService assist;

    public CallService(SearchEngine engine, QaScorer scorer, QaService qa, Summarizer summarizer, Scenarios scenarios, CallRepo repo,
                       SimpMessagingTemplate ws, ObjectMapper json, Accounts accounts, Audit audit, KnowledgeController kc, com.gsn.wisen.integration.ai.AiEngines ai, com.gsn.wisen.assist.AssistService assist) {
        this.ai = ai; this.assist = assist;
        this.engine = engine; this.scorer = scorer; this.qa = qa; this.summarizer = summarizer; this.scenarios = scenarios; this.repo = repo;
        this.ws = ws; this.json = json; this.accounts = accounts; this.audit = audit; this.kc = kc;
    }

    private com.gsn.wisen.customer.CustomerHistory history;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setHistory(com.gsn.wisen.customer.CustomerHistory h) { this.history = h; }
    private com.gsn.wisen.ops.RiskService risk;
    @org.springframework.beans.factory.annotation.Autowired(required = false) @org.springframework.context.annotation.Lazy
    public void setRisk(com.gsn.wisen.ops.RiskService r) { this.risk = r; }

    public static final class Session {
        public String id, agentId, agentName, scenarioId, title, src = "시연 대본", status = "대기", customer = "-", lastCode = "";
        public int lastTop = 0, idx = 0, seq = 0, speed = 2; public boolean playing, ended, pocWarned;
        public long startedAt; public double recordingSec;
        /** 원격 AI 엔진 호출을 발화 순서대로 잇는 사슬, 상담 중 추천된 KMS 번호 (요약 kms_refs). */
        public java.util.concurrent.CompletableFuture<Void> aiChain = java.util.concurrent.CompletableFuture.completedFuture(null);
        public final LinkedHashSet<Integer> kmsRefs = new LinkedHashSet<>(); public long lastFinalAt;
        public List<Line> script = new ArrayList<>();
        public final List<Map<String, Object>> segments = new ArrayList<>();
        public final List<Line> lines = new ArrayList<>();
        public Map<String, Object> analysis, summary, qa; public ScheduledFuture<?> task;
        /** 마지막으로 나온 유형 규칙 할 일과 그 유형 (0건일 때 유지용) */
        volatile List<Map<String, Object>> nbaKeep; volatile String nbaKeepCode = "";
        /** 이 통화에서 지금까지 알린 가장 높은 민원 위험도 단계 (0 보통, 1 주의, 2 위험) */
        volatile int riskRank;
        /** 상담 메모 (개인정보 마스킹 후 저장) */
        public volatile String memo = "";
        public volatile long endedAt;
        /** 본인확인 뒤 고객 키 (이름|생년월일 SHA-256, 원문은 남기지 않음) */
        public volatile String custKey;
        /** 상담사가 고른 상담유형 (null = AI 자동). {code, large, middle, small, by, at} */
        public volatile Map<String, Object> chosenType;
        /** 통화 종료 때 통화 전체로 정한 자동 유형(1·2순위). 상담사 선택을 되돌리면 이것으로 돌아간다 */
        public volatile Map<String, Object> autoType, autoAlt;
        public List<String> ops = List.of(); // 시연용 응대 변형 (Scenarios.variant)
        public final List<Map<String, Object>> timings = new ArrayList<>();
    }

    // ---------- 세션 ----------
    public Session create(String scenarioId) { return create(scenarioId, null); }

    /** variants: 시연용 응대 변형(noGreet, noVerify, noEmpathy, ban, pii, noClose, dropCond, vague). 감점이 나는 통화를 재현한다. */
    public Session create(String scenarioId, List<String> variants) {
        var me = accounts.me();
        Session s = new Session();
        s.id = "C" + LocalDate.now(ZoneId.of("Asia/Seoul")).toString().replace("-", "") + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
        s.agentId = me.id(); s.agentName = me.name();
        if (scenarioId != null && !scenarioId.isBlank() && !"NEW".equals(scenarioId)) {
            var sc = scenarios.byId(scenarioId).orElseThrow(() -> ApiException.notFound("시나리오 " + scenarioId));
            s.scenarioId = sc.id(); s.title = sc.title(); List<String> ops = variants == null ? List.of() : variants.stream().filter(Set.of("noGreet", "noVerify", "noEmpathy", "ban", "pii", "noClose", "dropCond", "vague")::contains).distinct().toList();
            s.ops = ops; s.script = new ArrayList<>(scenarios.variant(sc.lines(), ops, me.name()));
        } else { s.scenarioId = "NEW"; s.title = "새 통화 (직접 입력)"; }
        sessions.put(s.id, s);
        return s;
    }

    /** 통화 시작 시각과 감사 로그를 처음 한 번만 남긴다. 상담 화면을 열기만 하고 시작하지 않은 통화는 기록하지 않는다. */
    private void begin(Session s) {
        synchronized (s) { if (s.startedAt != 0) return; s.startedAt = System.currentTimeMillis(); }
        audit.log(s.agentId, "call", "통화 시작: " + s.id + " " + s.title);
    }

    public Collection<Session> all() { return sessions.values(); }

    public Session get(String id) { Session s = sessions.get(id); if (s == null) throw ApiException.notFound("통화 " + id); return s; }

    public Map<String, Object> snapshot(Session s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("callId", s.id); m.put("agentId", s.agentId); m.put("agentName", s.agentName); m.put("scenarioId", s.scenarioId); m.put("title", s.title); m.put("ops", s.ops);
        m.put("status", s.status); m.put("playing", s.playing); m.put("ended", s.ended); m.put("customer", s.customer); m.put("source", s.src);
        m.put("speed", s.speed); m.put("seq", s.seq); m.put("scriptLength", s.script.size()); m.put("position", s.idx);
        m.put("startedAt", s.startedAt); m.put("segments", s.segments); m.put("analysis", s.analysis); m.put("summary", s.summary); m.put("qa", s.qa);
        m.put("timings", s.timings); m.put("memo", s.memo);
        return m;
    }

    private synchronized void send(Session s, String type, Object data) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("type", type); ev.put("callId", s.id); ev.put("seq", ++s.seq); ev.put("at", OffsetDateTime.now(ZoneId.of("Asia/Seoul")).toString()); ev.put("data", data);
        ws.convertAndSend("/topic/call/" + s.id, (Object) ev);
    }

    /** AI QA 채점이 끝났다는 알림만 보낸다 (점수·항목은 없음). 통화 구독자에 상담사도 있어, 결과는 권한을 보는 snapshot 으로 따로 받는다 */
    private void qaReady(Session s) {
        var q = s.qa; Map<String, Object> m = new LinkedHashMap<>();
        if (q != null) for (String k : List.of("engine", "ms", "status", "llm", "aiFailed")) if (q.get(k) != null) m.put(k, q.get(k));
        send(s, "qa_ready", m);
    }

    private void status(Session s, String st) { s.status = st; send(s, "status", Map.of("status", st, "playing", s.playing, "position", s.idx, "customer", s.customer, "source", s.src)); }

    // ---------- 재생 (STT replay 어댑터) ----------
    public void play(Session s, Integer speed) {
        if (s.ended) throw ApiException.bad("이미 끝난 통화입니다");
        if (speed != null) s.speed = Math.max(0, Math.min(4, speed));
        if (s.playing) return;
        if (s.idx >= s.script.size()) throw ApiException.bad("재생할 대본이 없습니다");
        s.playing = true; begin(s);
        status(s, "통화 중"); scheduleNext(s, 50);
    }

    public void pause(Session s) { s.playing = false; if (s.task != null) s.task.cancel(false); status(s, "일시정지"); }

    public void step(Session s) {
        if (s.playing || s.ended || s.idx >= s.script.size()) return;
        begin(s);
        status(s, "통화 중"); typeLine(s, s.script.get(s.idx++), () -> {});
    }

    private void scheduleNext(Session s, long delay) {
        s.task = timer.schedule(() -> {
            if (!s.playing) return;
            if (s.idx >= s.script.size()) { s.playing = false; end(s); return; }
            typeLine(s, s.script.get(s.idx++), () -> { if (s.playing) scheduleNext(s, s.speed == 0 ? 60 : Math.max(250, 1100 / s.speed)); });
        }, delay, TimeUnit.MILLISECONDS);
    }

    /** STT 부분 결과(partial)를 몇 번 보내고 확정 세그먼트를 보낸다. */
    private void typeLine(Session s, Line l, Runnable done) {
        if (s.speed == 0) { segment(s, l, "시연 대본"); done.run(); return; }
        String t = l.t(); int step = Math.max(4, t.length() / 6);
        final int[] k = {0};
        Runnable[] tick = new Runnable[1];
        tick[0] = () -> {
            try {
                k[0] = Math.min(t.length(), k[0] + step * s.speed);
                if (k[0] < t.length()) { send(s, "partial", Map.of("r", l.r(), "t", Text.mask(t.substring(0, k[0])).text())); timer.schedule(tick[0], 120, TimeUnit.MILLISECONDS); }
                else { segment(s, l, "시연 대본"); done.run(); }
            } catch (Exception e) { log.error("재생 오류", e); }
        };
        timer.schedule(tick[0], 60, TimeUnit.MILLISECONDS);
    }

    // ---------- 세그먼트 입력 (모든 STT 소스 공통) ----------
    public void segment(Session s, Line l, String src) { segment(s, l, src, null); }

    private static final Pattern REP1 = Pattern.compile("(\\S+)(?:\\s+\\1){4,}");
    private static final Pattern REPH = Pattern.compile("([가-힣]{1,3}?)\\1{4,}"); // 띄어쓰기 없는 반복 (예예예예예)
    private static final Pattern REPN = Pattern.compile("((?:\\S+\\s+){1,3}\\S+)(?:\\s+\\1){3,}");
    /** 같은 단어 5번 이상, 또는 같은 2~4단어 묶음 4번 이상 연속이면 한 번만 남긴다. */
    static String collapseRepeats(String t) {
        String x = REPN.matcher(REP1.matcher(REPH.matcher(t).replaceAll("$1")).replaceAll("$1")).replaceAll("$1");
        return REP1.matcher(x).replaceAll("$1").trim();
    }

    /** STT 등 외부 엔진이 넣는 발화. extra(sttMs, audioMs, confidence, sttSentiment)는 segment 이벤트에 그대로 실린다. */
    public synchronized void segment(Session s, Line l, String src, Map<String, Object> extra) {
        if (extra != null && extra.get("sttSentiment") instanceof String st && "c".equals(l.r())) sttSent.put(l.t(), st.toLowerCase(Locale.ROOT).startsWith("neg") ? "neg" : st.toLowerCase(Locale.ROOT).startsWith("pos") ? "pos" : "neu");
        if (s.ended) return;
        { // 반복 오인식(같은 말이 수십 번 이어짐)은 한 번으로 줄인다 (STT·붙여넣기 모두)
            String t0 = l.t(), t1 = collapseRepeats(t0);
            if (t1.length() < t0.length()) { log.info("STT 반복 오인식 정리 {}: {}자 → {}자", s.id, t0.length(), t1.length()); l = new Line(l.r(), t1);
                extra = extra == null ? new LinkedHashMap<>() : new LinkedHashMap<>(extra); extra.put("repeatCut", t0.length() - t1.length());
                if (t0.length() - t1.length() >= 50 && !extra.containsKey("sttSuspect")) extra.put("sttSuspect", "같은 말이 비정상적으로 반복됨"); }
            if (extra != null && extra.get("sttSuspect") != null) { // 화면에는 '인식 의심' 으로 보이고, 분류·요약·감정·QA 에는 넣지 않는다
                long el = (System.currentTimeMillis() - (s.startedAt == 0 ? System.currentTimeMillis() : s.startedAt)) / 1000;
                Map<String, Object> seg = new LinkedHashMap<>();
                seg.put("idx", -1 - (int) s.segments.stream().filter(x -> x.get("suspect") != null).count()); seg.put("r", l.r()); seg.put("t", Text.mask(l.t()).text()); seg.put("maskCount", Text.mask(l.t()).count());
                seg.put("terms", List.of()); seg.put("at", String.format("%02d:%02d", el / 60, el % 60)); seg.put("src", src); seg.put("suspect", extra.get("sttSuspect"));
                extra.forEach((k, v) -> { if (!"sttSentiment".equals(k) && !"sttSuspect".equals(k)) seg.put(k, v); });
                s.segments.add(seg); send(s, "segment", seg); return;
            }
        }
        if (s.startedAt == 0) { begin(s); status(s, "통화 중"); }
        var mk = Text.mask(l.t());
        s.lines.add(l);
        if ("c".equals(l.r()) && "-".equals(s.customer)) { Matcher m = CUST_NAME.matcher(l.t()); if (m.find()) { String nm = m.group(1); s.customer = nm.charAt(0) + "*" + nm.substring(2) + " (본인확인)"; s.custKey = com.gsn.wisen.customer.CustomerHistory.key(nm, m.group(2)); } }
        long el = (System.currentTimeMillis() - s.startedAt) / 1000;
        Map<String, Object> seg = new LinkedHashMap<>();
        seg.put("idx", s.lines.size() - 1); seg.put("r", l.r()); seg.put("t", mk.text()); seg.put("maskCount", mk.count());
        seg.put("terms", engine.terms(l.t())); seg.put("at", String.format("%02d:%02d", el / 60, el % 60)); seg.put("src", src);
        String st = sttSent.remove(l.t()); seg.put("sent", "c".equals(l.r()) && emoUsable(l.t()) ? (st != null ? st : sentOf(l.t())) : null); if (st != null) seg.put("sentSrc", "stt");
        if (extra != null) { extra.forEach((k, v) -> { if (!"sttSentiment".equals(k)) seg.put(k, v); }); }
        s.segments.add(seg); s.lastFinalAt = System.currentTimeMillis();
        send(s, "segment", seg);
        if ("c".equals(l.r()) && risk != null) { // 위험 상담 자동 감지 (마스킹·인식 의심 거르기 뒤 확정 발화)
            List<String> sents = new ArrayList<>(); for (var g : s.segments) if ("c".equals(g.get("r")) && g.get("suspect") == null && g.get("sent") != null) sents.add(String.valueOf(g.get("sent")));
            String sid = s.id, ag = s.agentId, an = s.agentName, tx = mk.text(); int ix = s.lines.size() - 1;
            Thread.startVirtualThread(() -> risk.onCustomer(sid, ag, an, tx, ix, sents));
        }
        if (!"-".equals(s.customer)) send(s, "status", Map.of("status", s.status, "playing", s.playing, "position", s.idx, "customer", s.customer, "source", s.src));
        analyze(s);
    }

    // ---------- 외부 엔진(STT) 알림 ----------
    /** STT partial: 화면 자막만 갱신하고 분석은 하지 않는다. */
    public void partial(Session s, String r, String text) { if (!s.ended) send(s, "partial", Map.of("r", r, "t", Text.mask(text).text())); }
    /** 중간 자막이 없는 STT(WiseN): 이 화자가 말하는 중이라는 표시만 (글자 없음). 화면은 "…" 말풍선으로 보인다 */
    public void partialHint(Session s, String r) { if (!s.ended) send(s, "partial", Map.of("r", r, "t", "", "v", true)); }
    /** 말이 멈췄는데 확정 문장이 오지 않을 때 "…" 말풍선을 내린다 */
    public void partialEnd(Session s, String r) { if (!s.ended) send(s, "partial_end", Map.of("r", r)); }
    public void engineNotice(Session s, String msg) { send(s, "notice", Map.of("level", "warn", "message", msg)); }
    public synchronized void timing(Session s, String k, double v, int goal) { s.timings.add(Map.of("k", k, "v", v, "g", goal)); }
    public void recordingStarted(Session s, double sec, int rate, int ch, String label) {
        if (s.task != null) s.task.cancel(false);
        s.src = label; s.playing = true; s.recordingSec = sec;
        begin(s);
        status(s, "통화 중");
        send(s, "recording", Map.of("state", "streaming", "seconds", sec, "sourceRate", rate, "channels", ch, "position", 0));
    }
    public void recordingProgress(Session s, double pos) { send(s, "recording", Map.of("state", "streaming", "seconds", s.recordingSec, "position", pos)); }
    public void recordingFinished(Session s, int finals, long ms) { recordingFinished(s, finals, ms, false, -1); }
    /** stopped=true 면 position 은 정지 시점까지 보낸 위치(초). */
    public void recordingFinished(Session s, int finals, long ms, boolean stopped, double position) {
        double pos = stopped && position >= 0 ? Math.min(position, s.recordingSec) : s.recordingSec;
        s.playing = false; send(s, "recording", Map.of("state", "done", "seconds", s.recordingSec, "position", pos, "stopped", stopped, "finals", finals, "elapsedMs", ms, "autoEnd", !stopped && !s.ended && !s.lines.isEmpty()));
        status(s, s.ended ? s.status : stopped ? "녹취 송출 정지" : "녹취 전사 완료");
        // 녹취가 끝까지 재생되면 실제 통화처럼 통화 종료로 넘긴다 (요약·AI QA 시작). 상담사가 정지한 경우는 그대로 둔다.
        if (!stopped && !s.ended && !s.lines.isEmpty()) aiPool.submit(() -> { try { end(s); } catch (Exception e) { engineNotice(s, "자동 통화 종료 실패: " + e.getMessage()); } });
    }

    public void utterance(Session s, String r, String t) {
        if (t == null || t.isBlank()) throw ApiException.bad("발화를 입력하세요");
        segment(s, new Line("c".equals(r) ? "c" : "a", t.trim()), "직접 입력");
    }

    /** 전사 붙여넣기: 텍스트("고객: ...", "상담사: ...") 또는 Amazon Connect Contact Lens 세그먼트 JSON. */
    public int importSegments(Session s, String text) {
        if (text == null || text.isBlank()) throw ApiException.bad("내용이 비어 있습니다");
        String v = text.trim(); List<Line> src = new ArrayList<>(); String label;
        if (v.startsWith("{") || v.startsWith("[")) {
            JsonNode j; try { j = json.readTree(v); } catch (Exception e) { throw ApiException.bad("JSON을 읽지 못했습니다"); }
            List<long[]> order = new ArrayList<>(); Set<String> seen = new HashSet<>(); List<Line> tmp = new ArrayList<>();
            walk(j, seen, tmp, order);
            Integer[] ix = new Integer[tmp.size()]; for (int i = 0; i < ix.length; i++) ix[i] = i;
            Arrays.sort(ix, Comparator.comparingLong(i -> order.get(i)[0]));
            for (int i : ix) src.add(tmp.get(i));
            if (src.isEmpty()) throw ApiException.bad("Transcript 세그먼트를 찾지 못했습니다");
            label = "Contact Lens 세그먼트";
        } else {
            Pattern p = Pattern.compile("^\\s*(고객|상담사|c|a|customer|agent)\\s*[:：]\\s*(.*)$", Pattern.CASE_INSENSITIVE);
            for (String ln : v.split("\n")) { if (ln.isBlank()) continue; Matcher m = p.matcher(ln);
                src.add(m.find() ? new Line(m.group(1).matches("(?i)고객|c|customer") ? "c" : "a", m.group(2)) : new Line("c", ln.trim())); }
            label = "붙여넣은 전사";
        }
        pause(s); s.script = new ArrayList<>(s.lines); s.script.addAll(src); s.idx = s.lines.size(); s.src = label;
        audit.log(accounts.me().id(), "call", label + " " + src.size() + "건 적재: " + s.id);
        return src.size();
    }

    private void walk(JsonNode o, Set<String> seen, List<Line> out, List<long[]> order) {
        if (o == null) return;
        if (o.isArray()) { for (JsonNode x : o) walk(x, seen, out, order); return; }
        if (!o.isObject()) return;
        JsonNode t = o.has("Transcript") ? o.get("Transcript") : (o.has("ParticipantRole") && o.has("Content") ? o : null);
        if (t != null && t.has("Content")) {
            String id = t.has("Id") ? t.get("Id").asText() : t.path("BeginOffsetMillis").asText() + "|" + t.get("Content").asText();
            if (seen.add(id)) { out.add(new Line(t.path("ParticipantRole").asText("").toUpperCase(Locale.ROOT).contains("AGENT") ? "a" : "c", t.get("Content").asText())); order.add(new long[]{t.path("BeginOffsetMillis").asLong(0)});
                String se = t.path("Sentiment").asText("").toUpperCase(Locale.ROOT); if (!se.isEmpty()) sttSent.put(t.get("Content").asText(), se.startsWith("NEG") ? "neg" : se.startsWith("POS") ? "pos" : "neu"); }
            return;
        }
        for (String k : List.of("Segments", "Records", "records", "data", "Data")) if (o.has(k)) walk(o.get(k), seen, out, order);
    }

    // ---------- 분석 (데모 analyze) ----------
    private void analyze(Session s) { analyze(s, true); }

    /** POC 분류가 바뀌었을 때: 그 유형으로 지식 추천·스크립트·다음 할 일을 다시 계산한다 (엔진 호출은 다시 하지 않음). */
    private synchronized void reanalyze(Session s) { if (!s.ended && !s.lines.isEmpty()) analyze(s, false); }

    /** follow=false 면 원격·POC 엔진 호출을 다시 걸지 않는다. */
    private void analyze(Session s, boolean follow) {
        long t0 = System.nanoTime();
        var q = engine.qOf(s.lines);
        Map<String, Object> a = new LinkedHashMap<>();
        if (q.isEmpty()) { s.analysis = a; send(s, "analysis", a); return; }
        List<Hit> rs = engine.search(q, engine.qTx(s.lines));
        List<Intent> it = engine.intent(rs, s.lines);
        List<Intent> aiIt = it; // AI 가 본 후보 (상담사 선택 전)
        if (s.chosenType != null) { rs = preferHits(rs, (String) s.chosenType.get("code")); it = preferIntent(it, (String) s.chosenType.get("code")); }
        else if (!ai.remote() && ai.pocTa() && s.analysis != null && s.analysis.containsKey("engine") && s.analysis.get("classification") instanceof Map<?, ?> pc && pc.get("code") instanceof String pcode)
            rs = preferHits(rs, pcode); // 실시간 분류 결과(POC)를 지식 추천에 쓴다 (SFR-029: 분류 결과를 추천에 활용)
        List<String> kw = engine.terms(String.join(" ", s.lines.stream().filter(l -> !Text.isMeta(l.t())).map(Line::t).toList()));
        double tTA = (System.nanoTime() - t0) / 1e6; t0 = System.nanoTime();
        int topk = engine.settings().topk();
        // FAQ(질문·답변 쌍)와 업무지식(문서형)은 같은 색인에서 찾고 대상만 나눠 보여 준다 (고객사 12/18 답변)
        List<Hit> docHits = rs.stream().filter(h -> !h.d().faq()).toList();
        List<Hit> top = docHits.subList(0, Math.min(topk, docHits.size()));
        double mx = rs.stream().limit(topk + 3).mapToDouble(Hit::s).max().orElse(1); if (mx <= 0) mx = 1; // 상담사가 고른 유형을 앞으로 당기면 첫 건이 최고점이 아닐 수 있다
        final double mx0 = mx;
        // FAQ 는 지금 상담유형과 대분류가 같거나 점수가 아주 높은 것만 (짧은 답변이 우연히 걸리는 것을 막는다)
        String fc = s.chosenType != null ? (String) s.chosenType.get("code") : !it.isEmpty() ? it.get(0).t().c() : null;
        String fl = fc == null || fc.length() < 4 ? null : fc.substring(0, 4);
        List<Hit> faqTop = rs.stream().filter(h -> h.d().faq() && h.s() >= .45 * mx0 && (fl == null || h.d().c().startsWith(fl) || h.s() >= .8 * mx0)).limit(3).toList();
        if (!it.isEmpty()) {
            var i0 = aiIt.isEmpty() ? it.get(0) : aiIt.get(0);
            Map<String, Object> cls = new LinkedHashMap<>(Map.of("code", i0.t().c(), "large", i0.t().l(), "middle", i0.t().m(), "small", i0.t().s(), "confidence", i0.p()));
            if (aiIt.size() > 1) { var i1 = aiIt.get(1); cls.put("alt", Map.of("code", i1.t().c(), "large", i1.t().l(), "middle", i1.t().m(), "small", i1.t().s(), "confidence", i1.p())); }
            cls.put("candidates", aiIt.stream().limit(2).map(x -> typeMap(x.t(), x.p())).toList());
            if (s.chosenType != null) cls.put("selected", s.chosenType);
            a.put("classification", cls);
            if (!i0.t().c().equals(s.lastCode)) s.lastCode = i0.t().c();
            a.put("similar", engine.docs().stream().filter(d -> d.c().equals(i0.t().c()) && top.stream().noneMatch(r -> r.d().n() == d.n())).limit(5).map(d -> Map.of("n", d.n(), "title", d.t())).toList());
        }
        a.put("keywords", kw);
        a.put("recommendations", top.stream().map(r -> kc.hit(r, q, mx0)).toList());
        a.put("faq", faqTop.stream().map(r -> kc.hit(r, q, mx0)).toList());
        if (!top.isEmpty()) { Doc d0 = top.get(0).d(); s.lastTop = d0.n(); a.put("nextAction", Map.of("text", engine.nba(d0, s.lines), "steps", Text.steps(d0.a()), "sourceKmsNo", d0.n())); }
        a.put("checks", liveChecks(s.lines, qa.rubricFor(s.agentId)));
        a.put("ta", ta(s));
        a.put("maskTotal", s.segments.stream().mapToInt(x -> (int) x.get("maskCount")).sum());
        double tAS = (System.nanoTime() - t0) / 1e6;
        int n = s.lines.size();
        a.put("timing", Map.of("taMs", tTA, "assistMs", tAS));
        s.timings.add(Map.of("k", "발화 #" + n + " 분류", "v", tTA, "g", 3000)); s.timings.add(Map.of("k", "발화 #" + n + " 지식 추천", "v", tAS, "g", 3000));
        // 원격 엔진 모드: 분류·추천·답변은 엔진 결과를 유지하고 (새 결과가 오면 덮어씀), 내장 엔진은 실시간 QA·감정·마스킹만 갱신
        if (ai.remote() && s.analysis != null && s.analysis.containsKey("engine"))
            for (String k : List.of("classification", "keywords", "recommendations", "faq", "nextAction", "engine")) if (s.analysis.containsKey(k)) a.put(k, s.analysis.get(k));
        // POC 분류 모드: 분류만 엔진 결과를 유지하고, 키워드·지식 추천·실시간 QA 는 내장 엔진 그대로
        if (!ai.remote() && ai.pocTa() && s.analysis != null && s.analysis.containsKey("engine"))
            for (String k : List.of("classification", "engine")) if (s.analysis.containsKey(k)) a.put(k, s.analysis.get(k));
        if (a.get("classification") instanceof Map<?, ?> c0) { @SuppressWarnings("unchecked") Map<String, Object> c = new LinkedHashMap<>((Map<String, Object>) c0); if (s.chosenType != null) c.put("selected", s.chosenType); else c.remove("selected"); a.put("classification", c); }
        assist(s, a);
        s.analysis = a;
        send(s, "analysis", a);
        if (!follow) return;
        Line last = s.lines.get(s.lines.size() - 1);
        if (ai.remote() && "c".equals(last.r()) && !Text.isMeta(last.t())) { int at = n; long fin = s.lastFinalAt; s.aiChain = s.aiChain.thenRunAsync(() -> remoteAssist(s, at, fin), aiPool); }
        else if (ai.remote() && "c".equals(last.r()) && emoUsable(last.t())) { s.aiChain = s.aiChain.thenRunAsync(() -> remoteEmotion(s), aiPool); } // 끝인사 등: 분류·추천 없이 감정만
        else if (ai.pocTa() && "c".equals(last.r()) && !Text.isMeta(last.t())) { int at = n; long fin = s.lastFinalAt; s.aiChain = s.aiChain.thenRunAsync(() -> pocClassify(s, at, fin), aiPool); }
    }

    /** 통화 중 필수 안내 점검: 이행 상태만 보낸다 (점수·배점은 상담사 화면에 내보내지 않음). post = 통화 종료 후에만 채점하는 항목 */
    private List<Map<String, Object>> liveChecks(List<Line> lines, com.gsn.wisen.qa.Rubric rub) {
        Map<String, String> mOf = new HashMap<>(); for (var I : rub.items()) mOf.put(I.id(), I.m());
        List<Map<String, Object>> out = new ArrayList<>();
        for (var x : scorer.live(lines, rub)) {
            if (x.w() <= 0) continue;
            String m = mOf.getOrDefault(x.id(), "");
            String st = x.pend() ? "now" : x.flag() ? "bad" : x.sc() != null && x.sc() >= x.w() ? "done" : x.sc() != null && x.sc() > 0 ? "part" : "miss";
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("id", x.id()); o.put("n", x.n()); o.put("a", x.a()); o.put("st", st); o.put("why", x.pend() ? "" : x.why()); o.put("ev", x.ev());
            o.put("crit", x.crit()); o.put("pend", x.pend()); o.put("post", Set.of("kms", "cond", "ipcc").contains(m)); o.put("ban", "kw_ban".equals(m) || "pii".equals(m));
            out.add(o);
        }
        return out;
    }

    /** 지금 상담유형(상담사 지정 > 실시간 분류). */
    private static String effCode(Session s, Map<String, Object> a) {
        if (s.chosenType != null) return (String) s.chosenType.get("code");
        return a.get("classification") instanceof Map<?, ?> c && c.get("code") instanceof String x ? x : null;
    }

    /** 스크립트 추천·Next Best Action(룰 기반)을 붙이고, 처음 나온 추천을 이력에 남긴다. */
    @SuppressWarnings("unchecked")
    private void assist(Session s, Map<String, Object> a) { assist(s, a, true); }
    /** 상담유형에 맞는 스크립트·다음 할 일(NBA)을 다시 고른다. log=false 면 추천 이력에 다시 남기지 않는다 (통화 종료 후 최종 유형 반영). */
    private void assist(Session s, Map<String, Object> a, boolean log) {
        String code = effCode(s, a);
        boolean neg = false;
        for (int i = s.segments.size() - 1; i >= 0; i--) { var g = s.segments.get(i); if ("c".equals(g.get("r")) && g.get("sent") != null) { neg = "neg".equals(g.get("sent")); break; } }
        var sc = assist.scripts(code, s.lines, s.agentName, neg); var nb = assist.nba(code, s.lines, neg);
        a.put("scripts", sc);
        // 유형 규칙의 할 일이 0건이면 마지막으로 나온 유형 규칙 목록을 남기고, 공통 규칙(불만 감지 등)은 그 위에 함께 보인다.
        // 다른 유형으로 바뀐 경우에만 '이전 유형 기준'을 표시한다 (분류가 잠시 흔들려도 목록이 비지 않게).
        List<Map<String, Object>> typed = nb.stream().filter(m -> Boolean.TRUE.equals(m.get("typed"))).toList();
        a.put("nbaCode", code == null ? "" : code); a.remove("nbaPrev");
        if (!typed.isEmpty()) { s.nbaKeep = typed; s.nbaKeepCode = code == null ? "" : code; a.put("nba", nb); }
        else if (s.nbaKeep != null && !s.nbaKeep.isEmpty()) {
            List<Map<String, Object>> show = new ArrayList<>(nb);
            for (var m : s.nbaKeep) if (show.size() < 4) show.add(m);
            a.put("nba", show);
            String oc = s.nbaKeepCode;
            if (!oc.isEmpty() && !oc.equals(code))
                a.put("nbaPrev", Map.of("code", oc, "name", Optional.ofNullable(engine.type(oc)).map(t -> t.s()).orElse(oc)));
        } else a.put("nba", nb);
        if (!log) return;
        assist.logShown(s.id, s.agentId, code, "doc", (List<Map<String, Object>>) a.getOrDefault("recommendations", List.of()));
        assist.logShown(s.id, s.agentId, code, "faq", (List<Map<String, Object>>) a.getOrDefault("faq", List.of()));
        assist.logShown(s.id, s.agentId, code, "script", sc);
        assist.logShown(s.id, s.agentId, code, "nba", nb);
    }

    /** POC 연동 서버 /v1/classify: 고객 발화가 확정될 때마다 분류 후보만 받아 덮어쓴다 (matched=false 면 직전 분류 유지). */
    private void pocClassify(Session s, int n, long finalAt) {
        if (s.ended) return;
        for (int k = n; k < s.lines.size(); k++) if ("c".equals(s.lines.get(k).r())) return;
        try {
            var h = history(new ArrayList<>(s.lines.subList(0, n)));
            var ta = ai.ta(new com.gsn.wisen.integration.ai.AiApi.TaRequest(s.id, h, true, null));
            if (com.gsn.wisen.integration.ai.AiApi.FALLBACK.equals(ta.status())) {
                if (!s.pocWarned) { s.pocWarned = true; Object le = ai.pocBreaker.view().get("lastError"); engineNotice(s, "POC 분류 서버 호출 실패, 내장 분류로 표시합니다" + (le == null || le.toString().isBlank() ? "" : ": " + le)); }
                return;
            }
            if (newerCustomer(s, n)) return; // 기다리는 사이 더 새 고객 발화가 들어왔으면 버린다
            Map<String, Object> eng = new LinkedHashMap<>(); eng.put("mode", "poc");
            String before = s.analysis == null ? null : effCode(s, s.analysis); boolean hadEngine = s.analysis != null && s.analysis.containsKey("engine");
            applyTa(s, ta, eng, ai.remote() && ta.keywords() != null && !ta.keywords().isEmpty()); // AI 엔진이 있으면 키워드는 엔진 것
            String after = effCode(s, s.analysis);
            if (s.chosenType == null && after != null && (!after.equals(before) || !hadEngine)) reanalyze(s); // 분류가 바뀌면 그 유형으로 추천을 다시
            timing(s, "POC 분류 #" + n, ta.elapsed_ms(), 1000);
            timing(s, "발화 확정 → 유형 후보 표시 #" + n, System.currentTimeMillis() - finalAt, 1500);
        } catch (Exception e) { engineNotice(s, "POC 분류 처리 실패: " + e.getMessage()); }
    }

    /** 엔진 TA 결과를 analysis.classification(1·2순위 후보)·keywords 에 반영해 보낸다. category 가 없으면 분류는 그대로 둔다. */
    @SuppressWarnings("unchecked")
    private Map<String, Object> applyTa(Session s, com.gsn.wisen.integration.ai.AiApi.TaResponse ta, Map<String, Object> eng, boolean keywords) {
        Map<String, Object> a = new LinkedHashMap<>(s.analysis == null ? Map.of() : s.analysis);
        if (ta.category() != null && !s.ended) { // 통화가 끝난 뒤 늦게 온 실시간 분류는 최종 유형을 덮어쓰지 않는다
            Map<String, Object> cls = new LinkedHashMap<>(Map.of("code", ta.category().code(), "large", ta.category().large(), "middle", ta.category().middle(), "small", ta.category().small(),
                    "confidence", ta.candidates() == null || ta.candidates().isEmpty() ? 0 : ta.candidates().get(0).confidence()));
            if (ta.candidates() != null && ta.candidates().size() > 1) { var c1 = ta.candidates().get(1); var t1 = engine.type(c1.code()); if (t1 != null) cls.put("alt", Map.of("code", t1.c(), "large", t1.l(), "middle", t1.m(), "small", t1.s(), "confidence", c1.confidence())); }
            if (ta.candidates() != null) { List<Map<String, Object>> cs = new ArrayList<>(); for (var c : ta.candidates()) { var t = engine.type(c.code()); if (t != null && cs.size() < 2) cs.add(typeMap(t, c.confidence())); } cls.put("candidates", cs); }
            // 엔진이 후보를 1개만 주면 2순위는 내장 검색 분류에서 채우고 aux 로 표시한다
            List<Map<String, Object>> cs2 = new ArrayList<>(cls.get("candidates") instanceof List<?> l0 ? (List<Map<String, Object>>) l0 : List.of());
            if (cs2.isEmpty()) { var t0 = engine.type(ta.category().code()); if (t0 != null) cs2.add(typeMap(t0, ((Number) cls.get("confidence")).intValue())); }
            if (cs2.size() < 2 && a.get("classification") instanceof Map<?, ?> old && old.get("candidates") instanceof List<?> oc)
                for (Object x : oc) if (x instanceof Map<?, ?> m && cs2.size() < 2 && cs2.stream().noneMatch(y -> y.get("code").equals(m.get("code")))) { Map<String, Object> mm = new LinkedHashMap<>((Map<String, Object>) m); mm.put("aux", true); cs2.add(mm); }
            cls.put("candidates", cs2);
            if (s.chosenType != null) cls.put("selected", s.chosenType);
            a.put("classification", cls);
        }
        if (keywords && ta.keywords() != null) a.put("keywords", ta.keywords());
        if (applyEmotion(s, ta.emotion())) a.put("ta", ta(s));
        eng.put("ta", Map.of("status", ta.status(), "ms", ta.elapsed_ms(), "matched", ta.category() != null)); a.put("engine", eng); assist(s, a); s.analysis = a; send(s, "analysis", a);
        return a;
    }

    // ---------- 원격 AI 엔진 (BMT Mock API 계약): 고객 발화마다 TA → 지식 추천 → 답변 생성 ----------
    public static List<Map<String, String>> history(List<Line> lines) {
        return lines.stream().map(l -> Map.of("c".equals(l.r()) ? "customer" : "agent", Text.mask(l.t()).text())).toList();
    }

    /** n번째 발화 이후에 고객 발화가 더 들어왔는지 (늦게 끝난 이전 발화의 엔진 결과는 버린다). */
    static boolean newerCustomer(Session s, int n) {
        for (int k = n; k < s.lines.size(); k++) if ("c".equals(s.lines.get(k).r())) return true;
        return false;
    }
    private static final List<String> ENGINE_KEYS = List.of("classification", "keywords", "recommendations", "faq", "nextAction", "engine");
    /** 엔진 단계 결과를 지금의 analysis 에 엔진 몫(분류·키워드·추천·답변)만 덮어 넣는다.
     *  기다리는 동안 내장 분석이 갱신한 마스킹 건수·감정·체크리스트 등은 그대로 둔다. 더 새 고객 발화가 있으면 버리고 null. */
    private synchronized Map<String, Object> mergeEngine(Session s, int n, Map<String, Object> stage, boolean assist) {
        if (s.ended || newerCustomer(s, n)) return null;
        Map<String, Object> a = new LinkedHashMap<>(s.analysis == null ? Map.of() : s.analysis);
        for (String k : ENGINE_KEYS) if (stage.containsKey(k)) a.put(k, stage.get(k));
        if (assist) assist(s, a);
        s.analysis = a; send(s, "analysis", a);
        return a;
    }

    /** 내장 분석을 먼저 보낸 뒤, 엔진 결과가 오는 대로 같은 analysis 이벤트를 단계별로 덮어 보낸다 (분류 → 출처·절차 → 답변). */
    @SuppressWarnings("unchecked")
    private void remoteAssist(Session s, int n, long finalAt) {
        if (s.ended) return;
        for (int k = n; k < s.lines.size(); k++) if ("c".equals(s.lines.get(k).r())) return; // 더 새 고객 발화가 들어왔으면 그쪽에서 처리
        try {
            List<Line> L = new ArrayList<>(s.lines.subList(0, n)); var h = history(L); String cntnt = h.get(h.size() - 1).get("customer");
            var q = engine.qOf(L); Map<String, Object> eng = new LinkedHashMap<>(); eng.put("mode", "remote");
            var ta = ai.ta(new com.gsn.wisen.integration.ai.AiApi.TaRequest(s.id, h, true, null));
            if (newerCustomer(s, n)) return; // 기다리는 사이 더 새 고객 발화가 들어왔으면 이 결과는 버린다
            Map<String, Object> a; synchronized (this) { a = applyTa(s, ta, eng, true); }
            timing(s, "엔진 TA #" + n, ta.elapsed_ms(), 1000);

            if (s.ended) return; // 통화가 끝났으면 추천·답변은 쓸 곳이 없다 (요약을 먼저)
            var rec = ai.recommend(new com.gsn.wisen.integration.ai.AiApi.RecommendRequest(s.id, cntnt, h.subList(0, h.size() - 1), s.chosenType != null ? (String) s.chosenType.get("code") : ta.category() == null ? null : ta.category().code(), engine.settings().topk(), null));
            List<Map<String, Object>> recs = new ArrayList<>(); int i = 0;
            for (var src : rec.sources()) { Doc d = engine.doc(src.kms_no()); if (d == null) continue; recs.add(kc.hit(new Hit(d, 1 - .1 * i++, 0, 0, ""), q, 1)); s.kmsRefs.add(d.n()); }
            a = new LinkedHashMap<>(a); a.put("recommendations", recs.stream().filter(m -> !"faq".equals(m.get("kind"))).toList()); a.put("faq", recs.stream().filter(m -> "faq".equals(m.get("kind"))).limit(3).toList());
            if (!rec.sources().isEmpty()) a.put("nextAction", new LinkedHashMap<>(Map.of("text", "", "steps", rec.steps() == null ? List.of() : rec.steps(), "sourceKmsNo", rec.sources().get(0).kms_no())));
            eng = new LinkedHashMap<>(eng); eng.put("recommend", Map.of("status", rec.status(), "ms", rec.elapsed_ms())); a.put("engine", eng);
            a = mergeEngine(s, n, a, true); if (a == null) return;
            timing(s, "엔진 지식 추천 #" + n, rec.elapsed_ms(), 1500);
            timing(s, "발화 확정 → 출처·절차 표시 #" + n, System.currentTimeMillis() - finalAt, 3000);

            if (s.ended) return;
            if (!rec.sources().isEmpty()) {
                var ans = ai.answer(new com.gsn.wisen.integration.ai.AiApi.AnswerRequest(s.id, cntnt, h.subList(0, h.size() - 1), rec.sources().stream().limit(5).map(x -> x.kms_no()).toList(), null));
                a = new LinkedHashMap<>(a);
                Map<String, Object> na = new LinkedHashMap<>((Map<String, Object>) a.getOrDefault("nextAction", Map.of()));
                if (ans.rcmd_cntnt() != null && !ans.rcmd_cntnt().isBlank()) { na.put("text", ans.rcmd_cntnt()); na.put("answer", ans.rcmd_cntnt()); }
                else na.put("text", engine.nba(engine.doc(rec.sources().get(0).kms_no()), L));
                na.put("answerSources", ans.sources()); a.put("nextAction", na);
                eng = new LinkedHashMap<>(eng); eng.put("answer", Map.of("status", ans.status(), "ms", ans.elapsed_ms())); a.put("engine", eng);
                if (mergeEngine(s, n, a, false) == null) return;
                timing(s, "엔진 답변 생성 #" + n, ans.elapsed_ms(), 2500);
            }
            timing(s, "발화 확정 → 추천 답변 표시 #" + n, System.currentTimeMillis() - finalAt, 3000);
        } catch (com.gsn.wisen.integration.ai.AiApi.EngineError e) {
            engineNotice(s, "AI 엔진 " + e.code + ": " + e.getMessage());
        } catch (Exception e) {
            engineNotice(s, "AI 엔진 처리 실패: " + e.getMessage());
        }
    }

    // ---------- TA 감정·의도 (데모 taX) ----------
    private final Map<String, String> sttSent = new java.util.concurrent.ConcurrentHashMap<>();
    private static final java.util.regex.Pattern NEG = java.util.regex.Pattern.compile("안 돼|안돼|안 되|안 와|못 받|왜|불량|화나|짜증|답답|빨리|아직|안 들어|불이익|잃어버|없어요|결제됐"),
        POS = java.util.regex.Pattern.compile("감사|고맙|좋네|좋아요|이제 (들어|되)|알겠습니다|그럼 그렇게|쓸게요|등록할게요");
    public static String sentOf(String t) { return NEG.matcher(t).find() ? "neg" : POS.matcher(t).find() ? "pos" : "neu"; }
    /** 감정 판단에 쓸 발화: 맞장구만 있는 발화·본인확인 정보는 빼고, 끝인사(감사합니다 등)는 만족 신호라 남긴다 (AI 엔진 emotion.usable 과 같은 기준). */
    private static final java.util.regex.Pattern EMO_SKIP = java.util.regex.Pattern.compile("^\\s*(네|예|아|음)?[.,!?]?\\s*$|^[가-힣]{2,3}(이고요|이요)?,?\\s*\\d{6}");
    static boolean emoUsable(String t) { return t != null && t.strip().length() >= 2 && !EMO_SKIP.matcher(t).find(); }
    /** 끝인사처럼 분류·추천이 필요 없는 고객 발화: 엔진 TA 로 감정만 받아 붙인다. */
    private void remoteEmotion(Session s) {
        if (s.ended) return;
        try {
            var ta = ai.ta(new com.gsn.wisen.integration.ai.AiApi.TaRequest(s.id, history(s.lines), false, null));
            synchronized (this) { if (applyEmotion(s, ta.emotion()) && s.analysis != null) { Map<String, Object> a = new LinkedHashMap<>(s.analysis); a.put("ta", ta(s)); s.analysis = a; send(s, "analysis", a); } }
        } catch (Exception ignored) {}
    }
    /** 엔진 TA 감정(임베딩 분류)을 해당 발화 세그먼트에 붙인다. STT(Contact Lens) 극성이 있으면 극성은 그대로 두고 세부 감정만 더한다. */
    private boolean applyEmotion(Session s, com.gsn.wisen.integration.ai.AiApi.Emotion em) {
        if (em == null) return false;
        boolean ch = false;
        for (var pair : List.of(Map.entry("c", Optional.ofNullable(em.customer())), Map.entry("a", Optional.ofNullable(em.agent())))) {
            var e = pair.getValue().orElse(null); if (e == null) continue;
            for (int i = s.segments.size() - 1; i >= 0; i--) {
                var g = s.segments.get(i);
                if (!pair.getKey().equals(g.get("r")) || g.get("suspect") != null) continue;
                if ("c".equals(pair.getKey()) && !"stt".equals(g.get("sentSrc"))) { g.put("sent", e.polarity()); g.put("sentSrc", "engine"); }
                g.put("emo", e.name()); g.put("emoLabel", e.label()); g.put("emoLv", e.intensity()); g.put("emoConf", e.confidence()); ch = true;
                break;
            }
        }
        return ch;
    }
    private static Map<String, Object> withBy(Map<String, Object> m, String by) { Map<String, Object> x = new LinkedHashMap<>(m); x.put("by", by); return x; }
    /** 엔진이 없을 때 통화 감정 요약 (발화별 극성 규칙 결과). */
    /** 종료 때 엔진 감정 요약을 못 받으면, 통화 중 발화마다 받아 둔 엔진 세부 감정으로 흐름을 만든다 (없으면 단어 규칙). */
    /** 엔진 감정 흐름이 비었으면(시간 제한으로 발화별 감정을 못 구함) 통화 중 감정으로 채우고, Gemma 4 한 문장은 살린다. */
    private Map<String, Object> mergeEmo(Session s, Map<String, Object> eng) {
        if (eng == null) return liveEmotion(s);
        Object tr = eng.get("trend");
        if (tr instanceof List<?> l && !l.isEmpty()) return withBy(eng, "engine");
        Map<String, Object> m = new LinkedHashMap<>(liveEmotion(s)); if (eng.get("summary") != null) m.put("summary", eng.get("summary")); if (eng.get("agent") != null) m.put("agent", eng.get("agent"));
        return m;
    }
    private Map<String, Object> liveEmotion(Session s) {
        var c = s.segments.stream().filter(x -> "c".equals(x.get("r")) && x.get("emo") != null && x.get("sent") != null).toList();
        if (c.isEmpty()) return ruleEmotion(s);
        List<Map<String, Object>> tr = c.stream().map(x -> { Map<String, Object> t = new LinkedHashMap<>(); t.put("label", x.get("emoLabel")); t.put("name", x.get("emo")); t.put("polarity", x.get("sent"));
            t.put("intensity", x.get("emoLv") == null ? 0 : x.get("emoLv")); t.put("confidence", x.get("emoConf") == null ? 0 : x.get("emoConf")); return t; }).toList();
        var neg = tr.stream().filter(t -> "neg".equals(t.get("polarity"))).toList();
        var peak = neg.stream().max(java.util.Comparator.comparingInt((Map<String, Object> t) -> ((Number) t.get("intensity")).intValue()).thenComparingInt(t -> ((Number) t.get("confidence")).intValue())).orElse(null);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("trend", tr); m.put("start", tr.get(0).get("name")); m.put("end", tr.get(tr.size() - 1).get("name"));
        m.put("peak", peak == null ? null : peak.get("name")); m.put("peak_intensity", peak == null ? 0 : peak.get("intensity"));
        m.put("neg_ratio", Math.round(100.0 * neg.size() / tr.size()) / 100.0); m.put("neg", !neg.isEmpty()); m.put("summary", null);
        m.put("by", "engine"); m.put("src", "live");
        return m;
    }
    private Map<String, Object> ruleEmotion(Session s) {
        List<String> e = s.segments.stream().filter(x -> "c".equals(x.get("r"))).map(x -> (String) x.get("sent")).filter(Objects::nonNull).toList();
        Map<String, String> nm = Map.of("neg", "부정", "neu", "중립", "pos", "긍정");
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("trend", e.stream().map(x -> Map.of("label", x, "name", nm.get(x), "polarity", x, "intensity", "neu".equals(x) ? 0 : 1)).toList());
        m.put("start", e.isEmpty() ? null : nm.get(e.get(0))); m.put("end", e.isEmpty() ? null : nm.get(e.get(e.size() - 1)));
        m.put("neg", e.contains("neg")); m.put("neg_ratio", e.isEmpty() ? 0 : Math.round(100.0 * e.stream().filter("neg"::equals).count() / e.size()) / 100.0); m.put("by", "rule");
        return m;
    }
    private Map<String, Object> ta(Session s) {
        List<String> e = s.segments.stream().map(x -> (String) x.get("sent")).filter(java.util.Objects::nonNull).toList();
        if (e.isEmpty()) return null;
        String tx = String.join(" ", s.lines.stream().filter(l -> "c".equals(l.r()) && !Text.isMeta(l.t())).map(Line::t).toList());
        List<String> ints = new ArrayList<>();
        if (java.util.regex.Pattern.compile("안 돼|오류|못 받|불량|안 들어|안 와|잠겼").matcher(tx).find()) ints.add("불편·장애 신고");
        if (java.util.regex.Pattern.compile("취소|환불|반품|돌려받").matcher(tx).find()) ints.add("취소·환불");
        if (java.util.regex.Pattern.compile("신청|등록|연결|변경|보상").matcher(tx).find()) ints.add("처리 요청");
        if (java.util.regex.Pattern.compile("어떻게|어디|방법|되나요|있나요|맞죠|언제|\\?").matcher(tx).find()) ints.add("방법·정보 문의");
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("emotion", e.get(e.size() - 1)); m.put("trend", e); m.put("negCount", e.stream().filter("neg"::equals).count());
        m.put("fromStt", s.segments.stream().anyMatch(x -> "stt".equals(x.get("sentSrc")))); m.put("intents", ints.subList(0, Math.min(3, ints.size())));
        // 엔진 세부 감정 (분노·불만·불안·당황·중립·만족, 강도 1~3) 과 상담사 태도
        var lastC = s.segments.stream().filter(x -> "c".equals(x.get("r")) && x.get("sent") != null).reduce((x, y) -> y).orElse(null);
        if (lastC != null && lastC.get("emo") != null) { m.put("emo", lastC.get("emo")); m.put("emoLv", lastC.get("emoLv")); m.put("emoConf", lastC.get("emoConf")); }
        m.put("trendNames", s.segments.stream().filter(x -> "c".equals(x.get("r")) && x.get("sent") != null).map(x -> x.get("emo") == null ? "" : (String) x.get("emo")).toList());
        var lastA = s.segments.stream().filter(x -> "a".equals(x.get("r")) && x.get("emo") != null).reduce((x, y) -> y).orElse(null);
        if (lastA != null) m.put("agentEmo", lastA.get("emo"));
        m.put("byEngine", s.segments.stream().anyMatch(x -> x.get("emo") != null));
        var rk = riskOf(s); if (rk != null) m.put("risk", rk);
        return m;
    }

    /** 민원 위험도 (고객 발화·감정 전체로 매번 다시 계산). 통화 중에 단계가 처음 오르면 팀장에게 알린다 */
    private com.gsn.wisen.ops.RiskScore.Result riskOf(Session s) {
        if (risk == null) return null;
        try {
            List<com.gsn.wisen.ops.RiskScore.Utt> us = s.segments.stream().filter(g -> "c".equals(g.get("r")) && g.get("suspect") == null)
                    .map(g -> new com.gsn.wisen.ops.RiskScore.Utt(((Number) g.get("idx")).intValue(), String.valueOf(g.get("t")), (String) g.get("sent"), g.get("emoLv") instanceof Number n ? n.intValue() : null)).toList();
            var r = risk.score(us); int rank = com.gsn.wisen.ops.RiskScore.rank(r.level());
            if (!s.ended && rank > s.riskRank) {
                s.riskRank = rank; String sid = s.id, ag = s.agentId, an = s.agentName, tx = us.isEmpty() ? null : us.get(us.size() - 1).text();
                Thread.startVirtualThread(() -> risk.onLevel(sid, ag, an, r, tx));
            }
            return r;
        } catch (Exception e) { log.warn("위험도 계산 실패 {}: {}", s.id, e.getMessage()); return null; }
    }

    // ---------- 상담유형 상담사 확정 ----------
    /** 통화 종료 후 최종 상담유형 하나를 TA 분석(analysis.classification)과 요약(consultType)에 똑같이 넣는다. 상담사가 고른 유형이 우선. */
    private void finalizeType(Session s, boolean summaryToo) {
        Map<String, Object> fin = s.chosenType != null ? s.chosenType : s.autoType;
        if (fin == null) return;
        if (summaryToo && s.summary != null) {
            Map<String, Object> ct = new LinkedHashMap<>(); for (String k : List.of("code", "large", "middle", "small")) ct.put(k, fin.get(k));
            ct.put("by", s.chosenType != null ? "agent" : "ai"); s.summary.put("consultType", ct);
        }
        if (s.analysis == null) return;
        Map<String, Object> c = new LinkedHashMap<>(); for (String k : List.of("code", "large", "middle", "small")) c.put(k, fin.get(k));
        c.put("confidence", s.chosenType == null && s.autoType != null ? s.autoType.getOrDefault("confidence", 0) : 100);
        c.put("final", true); // 화면에 '통화 전체 기준' 표시
        List<Map<String, Object>> cs = new ArrayList<>(); if (s.autoType != null) cs.add(s.autoType); if (s.autoAlt != null) cs.add(s.autoAlt);
        c.put("candidates", cs);
        if (s.autoAlt != null) c.put("alt", s.autoAlt);
        if (s.chosenType != null) c.put("selected", s.chosenType);
        Map<String, Object> a = new LinkedHashMap<>(s.analysis); a.put("classification", c);
        assist(s, a, false); // 최종 유형의 다음 할 일·스크립트로 (통화 중 마지막 분류와 다를 수 있다)
        s.analysis = a; send(s, "analysis", a);
    }

    private static Map<String, Object> typeMap(TypeCode t, int conf) {
        return new LinkedHashMap<>(Map.of("code", t.c(), "large", t.l(), "middle", t.m(), "small", t.s(), "confidence", conf));
    }
    /** 고른 유형의 지식을 앞으로. 검색 결과에 없으면 그 유형 지식을 낮은 점수로 붙인다. */
    private List<Hit> preferHits(List<Hit> rs, String code) {
        List<Hit> a = new ArrayList<>(), b = new ArrayList<>();
        for (Hit h : rs) (code.equals(h.d().c()) ? a : b).add(h);
        if (a.isEmpty()) { double lo = rs.isEmpty() ? 1 : rs.get(0).s(); for (Doc d : engine.docs()) if (code.equals(d.c()) && a.size() < 3) a.add(new Hit(d, lo, 0, 0, "")); }
        a.addAll(b); return a;
    }
    private List<Intent> preferIntent(List<Intent> it, String code) {
        TypeCode t = engine.type(code); if (t == null) return it;
        List<Intent> out = new ArrayList<>(); int p = it.stream().filter(x -> x.t().c().equals(code)).mapToInt(Intent::p).findFirst().orElse(100);
        out.add(new Intent(t, p)); for (Intent x : it) if (!x.t().c().equals(code)) out.add(x); return out;
    }
    /** 상담사가 상담유형을 고르거나(code) 자동으로 되돌린다(code=null). 추천 지식·다음 할 일을 그 유형으로 다시 계산해 보낸다. */
    public synchronized Map<String, Object> chooseType(Session s, String code) {
        if (code == null || code.isBlank()) { s.chosenType = null; audit.log(s.agentId, "call", "상담유형 자동으로 되돌림: " + s.id); }
        else {
            TypeCode t = engine.type(code); if (t == null) throw ApiException.bad("상담유형 코드가 없습니다: " + code);
            Map<String, Object> m = typeMap(t, 100); m.remove("confidence"); m.put("by", "agent"); m.put("at", java.time.LocalTime.now(ZoneId.of("Asia/Seoul")).withNano(0).toString());
            s.chosenType = m; audit.log(s.agentId, "call", "상담유형 상담사 지정 " + t.c() + " " + t.l() + ">" + t.m() + ">" + t.s() + ": " + s.id);
        }
        if (s.ended && s.summary != null) {
            // 통화가 끝난 뒤 바꾸면 요약·CCAP 의 상담유형만 바꾼다
            finalizeType(s, true); // 고르면 그 유형, [AI 자동으로] 되돌리면 통화 전체 기준 자동 유형으로 요약·TA 모두
            repo.findById(s.id).ifPresent(e -> { e.summaryJson = json.writeValueAsString(s.summary); repo.save(e); });
            send(s, "summary_draft", s.summary);
        }
        if (s.ended) {
            if (s.summary == null) finalizeType(s, false); // 요약 전이면 분류 카드만
        } else if (!s.lines.isEmpty()) {
            analyze(s);
            // 원격 엔진: 마지막 고객 발화 기준으로 지식 추천을 고른 유형(type_code)으로 다시 받는다 (마지막이 고객 발화면 analyze 가 이미 보냄)
            Line last = s.lines.get(s.lines.size() - 1);
            if (ai.remote() && !"c".equals(last.r())) {
                int n = 0; for (int k = s.lines.size() - 1; k >= 0; k--) if ("c".equals(s.lines.get(k).r()) && !Text.isMeta(s.lines.get(k).t())) { n = k + 1; break; }
                if (n > 0) { int at = n; long fin = System.currentTimeMillis(); s.aiChain = s.aiChain.thenRunAsync(() -> remoteAssist(s, at, fin), aiPool); }
            }
        }
        return s.chosenType == null ? Map.of("selected", "auto") : s.chosenType;
    }

    // ---------- 통화 종료 (요약 + AI QA) ----------
    /** 통화 종료 → 요약 표시 상한 (RFP 목표보다 엄격한 내부 기준). AI 요약이 이 안에 안 오면 내장 요약을 먼저 보이고, 나중에 오면 교체. */
    static final long SUMMARY_DEADLINE_MS = 2500;

    public void end(Session s) {
        // 우선순위: 요약(3초 이내) > 감정·AI QA. 추천이 진행 중이어도 기다리지 않고 그때까지 모인 근거 지식만 쓴다.
        long t0 = System.nanoTime();
        List<Line> lines; List<Integer> refs;
        synchronized (this) {
            if (s.ended) return;
            s.playing = false; if (s.task != null) s.task.cancel(false);
            if (s.lines.isEmpty()) { status(s, "대기"); return; }
            s.ended = true; s.endedAt = System.currentTimeMillis(); status(s, "통화 종료");
            lines = new ArrayList<>(s.lines); refs = s.kmsRefs.stream().limit(10).toList();
        }
        // 외부 호출은 서비스 잠금 밖에서 (다른 통화의 발화 처리를 막지 않게)
        java.util.concurrent.CompletableFuture<com.gsn.wisen.integration.ai.AiApi.SummaryResponse> fut = null;
        if (ai.remote() || ai.pocSummary()) {
            var req = new com.gsn.wisen.integration.ai.AiApi.SummaryRequest(s.id, history(lines), refs, null);
            fut = java.util.concurrent.CompletableFuture.supplyAsync(() -> ai.summary(req), aiPool);
        }
        com.gsn.wisen.integration.ai.AiApi.SummaryResponse r0 = null; boolean late = false;
        if (fut != null) {
            long left = SUMMARY_DEADLINE_MS - (System.nanoTime() - t0) / 1_000_000;
            try { r0 = fut.get(Math.max(100, left), TimeUnit.MILLISECONDS); }
            catch (java.util.concurrent.TimeoutException te) { late = true; }
            catch (Exception ex) { engineNotice(s, "AI 요약 실패, 내장 요약으로 대체: " + ex.getMessage()); }
        }
        endLocked(s, lines, r0, t0);
        if (late) { // 늦게 온 AI 요약: 상담사가 고치거나 확정하지 않았으면 교체
            var f = fut;
            aiPool.submit(() -> { try { var x = f.get(25, TimeUnit.SECONDS); lateSummary(s, lines, x, t0); } catch (Exception ignored) {} });
        }
        // 종료 직전 발화의 감정이 아직 오는 중이었으면, 3초 뒤 통화 중 감정으로 다시 채운다
        aiPool.submit(() -> {
            try {
                Thread.sleep(1500);
                var lastC = s.segments.stream().filter(x -> "c".equals(x.get("r")) && x.get("suspect") == null && x.get("sent") != null).reduce((x, y) -> y).orElse(null);
                if (ai.remote() && lastC != null && lastC.get("emo") == null) { // 종료로 건너뛴 마지막 고객 발화 감정
                    var ta = ai.ta(new com.gsn.wisen.integration.ai.AiApi.TaRequest(s.id, history(lines), false, null));
                    synchronized (this) { applyEmotion(s, ta.emotion()); }
                }
                refreshLiveEmotion(s);
            } catch (Exception ignored) {}
        });
        // 낮은 우선순위: POC 요약을 쓰면 감정 흐름 문장은 AI 엔진에서 따로 받아 나중에 붙인다
        if (ai.pocSummary() && ai.remote()) aiPool.submit(() -> {
            try { var em = ai.emotionOnly(new com.gsn.wisen.integration.ai.AiApi.SummaryRequest(s.id, history(lines), refs, null)); if (em != null) lateEmotion(s, em); } catch (Exception ignored) {}
        });
    }

    private Summarizer.Summary fromAi(Session s, List<Line> lines, com.gsn.wisen.integration.ai.AiApi.SummaryResponse r0, List<Hit> rs, List<Intent> it) {
        if (r0 == null) return null;
        if ("fallback".equals(r0.status())) {
            if (ai.pocSummary()) { Object le = ai.pocBreaker.view().get("lastError"); engineNotice(s, "POC 요약 서버 호출 실패, 내장 요약으로 대체합니다" + (le == null || le.toString().isBlank() ? "" : ": " + le)); }
            return null;
        }
        var b = summarizer.summarize(lines, rs, it, false);
        return new Summarizer.Summary(r0.inquiry(), r0.action(), r0.result(), b.consultType(), b.keywords(), s.kmsRefs.isEmpty() ? b.recommendedKms() : s.kmsRefs.stream().limit(3).toList(), ai.pocSummary() ? "poc" : "engine");
    }

    private synchronized void lateSummary(Session s, List<Line> lines, com.gsn.wisen.integration.ai.AiApi.SummaryResponse r0, long t0) {
        if (s.summary == null || Boolean.TRUE.equals(s.summary.get("edited")) || Boolean.TRUE.equals(s.summary.get("confirmed"))) return;
        var q = engine.qOf(lines); List<Hit> rs = engine.search(q, engine.qTx(lines)); List<Intent> it = engine.intent(rs, lines);
        var sm = fromAi(s, lines, r0, rs, it); if (sm == null) return;
        double ms = (System.nanoTime() - t0) / 1e6;
        Map<String, Object> x = new LinkedHashMap<>(s.summary);
        x.put("inquiry", sm.inquiry()); x.put("action", sm.action()); x.put("result", sm.result()); x.put("by", sm.by()); x.put("lateMs", ms);
        x.put("followUps", followUps(lines, r0.follow_ups()));
        if (r0.emotion() != null) x.put("emotion", mergeEmo(s, r0.emotion()));
        s.summary = x; s.timings.add(Map.of("k", "AI 요약 늦게 도착 → 교체", "v", ms, "g", 3000));
        send(s, "summary_draft", s.summary); saveSummary(s);
    }

    private synchronized void refreshLiveEmotion(Session s) {
        if (s.summary == null || !(s.summary.get("emotion") instanceof Map<?, ?> em) || !"live".equals(em.get("src"))) return;
        Map<String, Object> n = new LinkedHashMap<>(liveEmotion(s)); if (em.get("summary") != null) n.put("summary", em.get("summary")); if (em.get("agent") != null) n.put("agent", em.get("agent"));
        if (Objects.equals(n.get("trend"), em.get("trend"))) return;
        Map<String, Object> x = new LinkedHashMap<>(s.summary); x.put("emotion", n); s.summary = x; send(s, "summary_draft", s.summary); saveSummary(s);
    }
    private synchronized void lateEmotion(Session s, Map<String, Object> em) {
        if (s.summary == null) return;
        Map<String, Object> x = new LinkedHashMap<>(s.summary); x.put("emotion", mergeEmo(s, em)); s.summary = x;
        send(s, "summary_draft", s.summary); saveSummary(s);
    }

    private void saveSummary(Session s) {
        try { CallEntity ce = repo.findById(s.id).orElse(null); if (ce != null) { ce.summaryJson = json.writeValueAsString(s.summary); repo.save(ce); } } catch (Exception e) { log.warn("요약 저장 실패 {}: {}", s.id, e.getMessage()); }
    }

    private synchronized void endLocked(Session s, List<Line> lines, com.gsn.wisen.integration.ai.AiApi.SummaryResponse r0, long t0) {
        var q = engine.qOf(lines); List<Hit> rs = engine.search(q, engine.qTx(lines)); List<Intent> it = engine.intent(rs, lines);
        s.autoType = it.isEmpty() ? null : typeMap(it.get(0).t(), it.get(0).p()); s.autoAlt = it.size() > 1 ? typeMap(it.get(1).t(), it.get(1).p()) : null;
        if (s.chosenType != null) { String cc = (String) s.chosenType.get("code"); rs = preferHits(rs, cc); it = preferIntent(it, cc); } // 상담사가 고른 유형으로 요약·QA·CCAP
        Summarizer.Summary sm = fromAi(s, lines, r0, rs, it);
        List<String> engFu = sm == null || r0 == null ? null : r0.follow_ups();
        Map<String, Object> engEmo = r0 == null ? null : r0.emotion();
        if (sm == null) sm = summarizer.summarize(lines, rs, it);
        double tS = (System.nanoTime() - t0) / 1e6;
        s.summary = new LinkedHashMap<>(Map.of("inquiry", sm.inquiry(), "action", sm.action(), "result", sm.result(), "keywords", sm.keywords(), "recommendedKms", sm.recommendedKms(), "by", sm.by(), "ms", tS, "confirmed", false, "edited", false));
        if (sm.consultType() != null) { Map<String, Object> ct = new LinkedHashMap<>(sm.consultType()); ct.put("by", s.chosenType != null ? "agent" : "ai"); s.summary.put("consultType", ct); }
        finalizeType(s, false); // TA 분석 카드도 요약과 같은 최종 유형으로
        s.summary.put("followUps", followUps(lines, engFu));
        s.summary.put("emotion", mergeEmo(s, engEmo));
        var rk = riskOf(s); if (rk != null) s.summary.put("risk", rk);
        s.summary.put("durationSec", s.startedAt > 0 ? (System.currentTimeMillis() - s.startedAt) / 1000 : 0);
        s.summary.put("kmsDocs", sm.recommendedKms().stream().map(engine::doc).filter(Objects::nonNull).map(d -> Map.of("n", d.n(), "title", d.t())).toList());
        s.timings.add(Map.of("k", "통화 종료 → 요약", "v", tS, "g", 3000));
        send(s, "summary_draft", s.summary);

        long tq0 = System.nanoTime();
        QaScorer.Result r = scorer.score(lines, qa.rubricFor(s.agentId), rs, it);
        double tQ = (System.nanoTime() - tq0) / 1e6;
        s.timings.add(Map.of("k", "통화 종료 → AI QA 채점", "v", tQ, "g", 3000));
        CallEntity e = new CallEntity();
        e.id = s.id; e.agentId = s.agentId; var now = LocalDateTime.now(ZoneId.of("Asia/Seoul"));
        e.callDate = now.toLocalDate().toString(); e.callTime = String.format("%02d:%02d", now.getHour(), now.getMinute());
        e.scenarioId = s.scenarioId; e.title = s.title; e.ops = String.join(",", s.ops); e.seed = false; e.createdAt = Instant.now();
        e.linesJson = json.writeValueAsString(lines); e.summaryJson = json.writeValueAsString(s.summary);
        qa.apply(e, r); repo.save(e);
        s.qa = qaMap(r, tQ, s.agentId); qaReady(s);
        long dur = (System.currentTimeMillis() - s.startedAt) / 1000;
        send(s, "call_ended", Map.of("durationSec", dur));
        audit.log(s.agentId, "qa", "AI QA 채점 " + r.total() + "점 · " + s.id);

        llmPool.submit(() -> {
            long t1 = System.nanoTime();
            if (!qa.aiScoring()) return;
            QaScorer.Result L = qa.llmScore(s.id, lines, r, qa.rubricFor(s.agentId));
            if (L == null) { // AI 채점 실패: '채점 중' 으로 남지 않게 규칙 점수 확정을 알린다
                Map<String, Object> q2 = new LinkedHashMap<>(s.qa); q2.put("llm", false); q2.put("aiFailed", lines.stream().noneMatch(l -> "a".equals(l.r())) ? "상담사 발화가 없어 AI 채점 불가 (모노 녹취는 화자를 나눌 수 없음)" : "AI 엔진 채점 실패"); s.qa = q2;
                s.timings.add(Map.of("k", "AI QA 엔진 채점 실패 → 규칙 점수 유지", "v", (System.nanoTime() - t1) / 1e6, "g", 30000)); qaReady(s); return;
            }
            double tl = (System.nanoTime() - t1) / 1e6;
            CallEntity ce = repo.findById(s.id).orElse(null); if (ce == null) return;
            qa.apply(ce, L); repo.save(ce);
            s.qa = qaMap(L, tl, s.agentId); s.timings.add(Map.of("k", ai.remote() ? "AI QA 엔진 채점" : "AI QA LLM 채점", "v", tl, "g", 30000));
            qaReady(s);
        });
    }

    private static final java.util.regex.Pattern FU = java.util.regex.Pattern.compile(
        "(연락|전화|문자|알림톡|회신|안내)\\s*(을|를)?\\s*(드리|드릴|주|보내)|확인\\s*후|접수(해|하여|했|되|됐)|(\\d+\\s*(영업)?\\s*일|\\d+\\s*시간)\\s*(이내|안에|내에|까지|후)|처리(해\\s*드리|될\\s*예정|되도록)|보내\\s*드리|재발송|신청(해\\s*드리|하시면)|진행(해\\s*드리|하겠)");

    /**
     * 약속·후속 조치: 상담사 발화에서 고객에게 약속한 문장을 뽑는다(최대 5개).
     * AI 엔진 요약이 follow_ups 를 주면 그것을 먼저 쓰고 규칙 추출로 보완한다.
     */
    static List<Map<String, Object>> followUps(List<Line> lines, List<String> eng) {
        List<Map<String, Object>> out = new ArrayList<>(); Set<String> seen = new HashSet<>();
        if (eng != null) for (String t : eng) if (t != null && !t.isBlank() && seen.add(t.trim()) && out.size() < 5) out.add(new LinkedHashMap<>(Map.of("text", t.trim(), "src", "engine")));
        for (int i = 0; i < lines.size() && out.size() < 5; i++) {
            Line l = lines.get(i); if (!"a".equals(l.r()) || Text.isMeta(l.t())) continue;
            for (String sen : l.t().split("(?<=[.?!])\\s+")) {
                String t = sen.trim(); if (t.length() < 6 || t.length() > 90 || t.contains("본인 확인") || t.contains("성함") || t.endsWith("?")) continue;
                if (FU.matcher(t).find() && seen.add(t)) { out.add(new LinkedHashMap<>(Map.of("text", t, "src", "rule", "idx", i))); if (out.size() >= 5) break; }
            }
        }
        return out;
    }

    /** 화면용 QA 결과: 채점 결과 + 적용한 평가기준(루브릭) 이름·버전·판정 기준과 항목별 평가 방식·기준 문구. */
    private Map<String, Object> qaMap(QaScorer.Result r, double ms, String agentId) {
        Map<String, Object> m = new LinkedHashMap<>(json.convertValue(r, Map.class)); m.put("ms", ms);
        var set = qa.setOf(agentId);
        if (set != null && set.rubric() != null) {
            var rb = set.rubric(); Map<String, Object> items = new LinkedHashMap<>();
            for (var it : rb.items()) { Map<String, Object> x = new LinkedHashMap<>(); x.put("m", it.m()); x.put("tip", it.tip()); x.put("kw", it.kw()); items.put(it.id(), x); }
            Map<String, Object> ru = new LinkedHashMap<>(); ru.put("id", set.id()); ru.put("name", set.name()); ru.put("version", set.version()); ru.put("std", rb.std());
            if (rb.th() != null) ru.put("th", Map.of("pass", rb.th().pass(), "review", rb.th().review(), "conf", rb.th().conf()));
            ru.put("items", items); m.put("rubric", ru);
        }
        m.put("llm", qa.aiScoring());
        return m;
    }

    /** 상담 메모 저장: 개인정보 마스킹 규칙을 적용해 보관한다. 요약을 확정하면 상담 기록에 함께 남는다 */
    public Map<String, Object> saveMemo(Session s, String text) {
        String t = text == null ? "" : text.length() > 4000 ? text.substring(0, 4000) : text;
        var mk = Text.mask(t); s.memo = mk.text();
        if (s.summary != null && Boolean.TRUE.equals(s.summary.get("confirmed"))) { s.summary.put("memo", s.memo); repo.findById(s.id).ifPresent(e -> { e.summaryJson = json.writeValueAsString(s.summary); repo.save(e); }); }
        return Map.of("memo", s.memo, "masked", mk.count());
    }

    public record SummaryInput(String inquiry, String action, String result) {}

    public Map<String, Object> confirmSummary(Session s, SummaryInput in) {
        if (s.summary == null) throw ApiException.bad("요약이 아직 없습니다");
        boolean edited = !Objects.equals(in.inquiry(), s.summary.get("inquiry")) || !Objects.equals(in.action(), s.summary.get("action")) || !Objects.equals(in.result(), s.summary.get("result"));
        s.summary.put("inquiry", in.inquiry()); s.summary.put("action", in.action()); s.summary.put("result", in.result());
        s.summary.put("edited", edited || Boolean.TRUE.equals(s.summary.get("edited"))); s.summary.put("confirmed", true);
        if (!s.memo.isBlank()) s.summary.put("memo", s.memo);
        repo.findById(s.id).ifPresent(e -> { e.summaryJson = json.writeValueAsString(s.summary); repo.save(e); });
        if (s.custKey != null && history != null) try { history.record(s.custKey, s.id, s.summary, s.agentName); } catch (Exception ex) { /* 이력 저장 실패가 확정을 막지 않게 */ }
        audit.log(s.agentId, "call", "요약 확정" + (edited ? " (상담사 수정)" : "") + ": " + s.id);
        return ccapPreview(s);
    }

    /** IF-20 CCAP 저장 데이터 (데모 미리보기와 같은 형식). 실제 전송은 CCAP 협의 후 어댑터로 붙인다. */
    public Map<String, Object> ccapPreview(Session s) {
        if (s.summary == null) throw ApiException.bad("요약이 아직 없습니다");
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("callId", s.id); m.put("consultType", s.summary.get("consultType"));
        m.put("summary", Map.of("inquiry", s.summary.get("inquiry"), "action", s.summary.get("action"), "result", s.summary.get("result")));
        m.put("keywords", s.summary.get("keywords")); m.put("recommendedKms", s.summary.get("recommendedKms"));
        m.put("agentEdited", s.summary.get("edited")); m.put("maskedCount", s.segments.stream().mapToInt(x -> (int) x.get("maskCount")).sum());
        return m;
    }
}
