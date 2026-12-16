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
    private static final Pattern CUST_NAME = Pattern.compile("^([가-힣]{2,3})(?:이고요|이요)?,?\\s*\\d{6}");

    private final SearchEngine engine; private final QaScorer scorer; private final QaService qa; private final Summarizer summarizer;
    private final Scenarios scenarios; private final CallRepo repo; private final SimpMessagingTemplate ws; private final ObjectMapper json;
    private final Accounts accounts; private final Audit audit; private final KnowledgeController kc;
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final ScheduledExecutorService timer = Executors.newScheduledThreadPool(4);
    private final ExecutorService llmPool = Executors.newFixedThreadPool(2);

    public CallService(SearchEngine engine, QaScorer scorer, QaService qa, Summarizer summarizer, Scenarios scenarios, CallRepo repo,
                       SimpMessagingTemplate ws, ObjectMapper json, Accounts accounts, Audit audit, KnowledgeController kc) {
        this.engine = engine; this.scorer = scorer; this.qa = qa; this.summarizer = summarizer; this.scenarios = scenarios; this.repo = repo;
        this.ws = ws; this.json = json; this.accounts = accounts; this.audit = audit; this.kc = kc;
    }

    public static final class Session {
        public String id, agentId, agentName, scenarioId, title, src = "시연 대본", status = "대기", customer = "-", lastCode = "";
        public int lastTop = 0, idx = 0, seq = 0, speed = 2; public boolean playing, ended;
        public long startedAt;
        public List<Line> script = new ArrayList<>();
        public final List<Map<String, Object>> segments = new ArrayList<>();
        public final List<Line> lines = new ArrayList<>();
        public Map<String, Object> analysis, summary, qa; public ScheduledFuture<?> task;
        public final List<Map<String, Object>> timings = new ArrayList<>();
    }

    // ---------- 세션 ----------
    public Session create(String scenarioId) {
        var me = accounts.me();
        Session s = new Session();
        s.id = "C" + LocalDate.now(ZoneId.of("Asia/Seoul")).toString().replace("-", "") + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
        s.agentId = me.id(); s.agentName = me.name();
        if (scenarioId != null && !scenarioId.isBlank() && !"NEW".equals(scenarioId)) {
            var sc = scenarios.byId(scenarioId).orElseThrow(() -> ApiException.notFound("시나리오 " + scenarioId));
            s.scenarioId = sc.id(); s.title = sc.title(); s.script = new ArrayList<>(sc.lines().stream().map(l -> new Line(l.r(), l.t().replace("김하늘", me.name()))).toList());
        } else { s.scenarioId = "NEW"; s.title = "새 통화 (직접 입력)"; }
        sessions.put(s.id, s);
        audit.log(me.id(), "call", "통화 생성: " + s.id + " " + s.title);
        return s;
    }

    public Session get(String id) { Session s = sessions.get(id); if (s == null) throw ApiException.notFound("통화 " + id); return s; }

    public Map<String, Object> snapshot(Session s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("callId", s.id); m.put("agentId", s.agentId); m.put("agentName", s.agentName); m.put("scenarioId", s.scenarioId); m.put("title", s.title);
        m.put("status", s.status); m.put("playing", s.playing); m.put("ended", s.ended); m.put("customer", s.customer); m.put("source", s.src);
        m.put("speed", s.speed); m.put("seq", s.seq); m.put("scriptLength", s.script.size()); m.put("position", s.idx);
        m.put("startedAt", s.startedAt); m.put("segments", s.segments); m.put("analysis", s.analysis); m.put("summary", s.summary); m.put("qa", s.qa);
        m.put("timings", s.timings);
        return m;
    }

    private synchronized void send(Session s, String type, Object data) {
        Map<String, Object> ev = new LinkedHashMap<>();
        ev.put("type", type); ev.put("callId", s.id); ev.put("seq", ++s.seq); ev.put("at", OffsetDateTime.now(ZoneId.of("Asia/Seoul")).toString()); ev.put("data", data);
        ws.convertAndSend("/topic/call/" + s.id, (Object) ev);
    }

    private void status(Session s, String st) { s.status = st; send(s, "status", Map.of("status", st, "playing", s.playing, "position", s.idx, "customer", s.customer, "source", s.src)); }

    // ---------- 재생 (STT replay 어댑터) ----------
    public void play(Session s, Integer speed) {
        if (s.ended) throw ApiException.bad("이미 끝난 통화입니다");
        if (speed != null) s.speed = Math.max(0, Math.min(4, speed));
        if (s.playing) return;
        if (s.idx >= s.script.size()) throw ApiException.bad("재생할 대본이 없습니다");
        s.playing = true; if (s.startedAt == 0) s.startedAt = System.currentTimeMillis();
        status(s, "통화 중"); scheduleNext(s, 50);
    }

    public void pause(Session s) { s.playing = false; if (s.task != null) s.task.cancel(false); status(s, "일시정지"); }

    public void step(Session s) {
        if (s.playing || s.ended || s.idx >= s.script.size()) return;
        if (s.startedAt == 0) s.startedAt = System.currentTimeMillis();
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
    public synchronized void segment(Session s, Line l, String src) {
        if (s.ended) return;
        if (s.startedAt == 0) { s.startedAt = System.currentTimeMillis(); status(s, "통화 중"); }
        var mk = Text.mask(l.t());
        s.lines.add(l);
        if ("c".equals(l.r()) && "-".equals(s.customer)) { Matcher m = CUST_NAME.matcher(l.t()); if (m.find()) { String nm = m.group(1); s.customer = nm.charAt(0) + "*" + nm.substring(2) + " (본인확인)"; } }
        long el = (System.currentTimeMillis() - s.startedAt) / 1000;
        Map<String, Object> seg = new LinkedHashMap<>();
        seg.put("idx", s.lines.size() - 1); seg.put("r", l.r()); seg.put("t", mk.text()); seg.put("maskCount", mk.count());
        seg.put("terms", engine.terms(l.t())); seg.put("at", String.format("%02d:%02d", el / 60, el % 60)); seg.put("src", src);
        String st = sttSent.remove(l.t()); seg.put("sent", "c".equals(l.r()) && !Text.isMeta(l.t()) ? (st != null ? st : sentOf(l.t())) : null); if (st != null) seg.put("sentSrc", "stt");
        s.segments.add(seg);
        send(s, "segment", seg);
        if (!"-".equals(s.customer)) send(s, "status", Map.of("status", s.status, "playing", s.playing, "position", s.idx, "customer", s.customer, "source", s.src));
        analyze(s);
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
    private void analyze(Session s) {
        long t0 = System.nanoTime();
        var q = engine.qOf(s.lines);
        Map<String, Object> a = new LinkedHashMap<>();
        if (q.isEmpty()) { s.analysis = a; send(s, "analysis", a); return; }
        List<Hit> rs = engine.search(q, engine.qTx(s.lines));
        List<Intent> it = engine.intent(rs, s.lines);
        List<String> kw = engine.terms(String.join(" ", s.lines.stream().filter(l -> !Text.isMeta(l.t())).map(Line::t).toList()));
        double tTA = (System.nanoTime() - t0) / 1e6; t0 = System.nanoTime();
        int topk = engine.settings().topk();
        List<Hit> top = rs.subList(0, Math.min(topk, rs.size())); double mx = top.isEmpty() ? 1 : top.get(0).s();
        if (!it.isEmpty()) {
            var i0 = it.get(0);
            Map<String, Object> cls = new LinkedHashMap<>(Map.of("code", i0.t().c(), "large", i0.t().l(), "middle", i0.t().m(), "small", i0.t().s(), "confidence", i0.p()));
            if (it.size() > 1) { var i1 = it.get(1); cls.put("alt", Map.of("code", i1.t().c(), "large", i1.t().l(), "middle", i1.t().m(), "small", i1.t().s(), "confidence", i1.p())); }
            a.put("classification", cls);
            if (!i0.t().c().equals(s.lastCode)) s.lastCode = i0.t().c();
            a.put("similar", engine.docs().stream().filter(d -> d.c().equals(i0.t().c()) && top.stream().noneMatch(r -> r.d().n() == d.n())).limit(5).map(d -> Map.of("n", d.n(), "title", d.t())).toList());
        }
        a.put("keywords", kw);
        a.put("recommendations", top.stream().map(r -> kc.hit(r, q, mx)).toList());
        if (!top.isEmpty()) { Doc d0 = top.get(0).d(); s.lastTop = d0.n(); a.put("nextAction", Map.of("text", engine.nba(d0, s.lines), "steps", Text.steps(d0.a()), "sourceKmsNo", d0.n())); }
        a.put("checks", scorer.live(s.lines, qa.rubricFor(s.agentId)));
        a.put("ta", ta(s));
        a.put("maskTotal", s.segments.stream().mapToInt(x -> (int) x.get("maskCount")).sum());
        double tAS = (System.nanoTime() - t0) / 1e6;
        int n = s.lines.size();
        a.put("timing", Map.of("taMs", tTA, "assistMs", tAS));
        s.timings.add(Map.of("k", "발화 #" + n + " 분류", "v", tTA, "g", 3000)); s.timings.add(Map.of("k", "발화 #" + n + " 지식 추천", "v", tAS, "g", 3000));
        s.analysis = a;
        send(s, "analysis", a);
    }

    // ---------- TA 감정·의도 (데모 taX) ----------
    private final Map<String, String> sttSent = new java.util.concurrent.ConcurrentHashMap<>();
    private static final java.util.regex.Pattern NEG = java.util.regex.Pattern.compile("안 돼|안돼|안 되|안 와|못 받|왜|불량|화나|짜증|답답|빨리|아직|안 들어|불이익|잃어버|없어요|결제됐"),
        POS = java.util.regex.Pattern.compile("감사|고맙|좋네|좋아요|이제 (들어|되)|알겠습니다|그럼 그렇게|쓸게요|등록할게요");
    public static String sentOf(String t) { return NEG.matcher(t).find() ? "neg" : POS.matcher(t).find() ? "pos" : "neu"; }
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
        return m;
    }

    // ---------- 통화 종료 (요약 + AI QA) ----------
    public synchronized void end(Session s) {
        if (s.ended) return;
        s.playing = false; if (s.task != null) s.task.cancel(false);
        if (s.lines.isEmpty()) { status(s, "대기"); return; }
        s.ended = true; status(s, "통화 종료");
        long t0 = System.nanoTime();
        var q = engine.qOf(s.lines); List<Hit> rs = engine.search(q, engine.qTx(s.lines)); List<Intent> it = engine.intent(rs, s.lines);
        Summarizer.Summary sm = summarizer.summarize(s.lines, rs, it);
        double tS = (System.nanoTime() - t0) / 1e6;
        s.summary = new LinkedHashMap<>(Map.of("inquiry", sm.inquiry(), "action", sm.action(), "result", sm.result(), "keywords", sm.keywords(), "recommendedKms", sm.recommendedKms(), "by", sm.by(), "ms", tS, "confirmed", false, "edited", false));
        if (sm.consultType() != null) s.summary.put("consultType", sm.consultType());
        s.timings.add(Map.of("k", "통화 종료 → 요약", "v", tS, "g", 5000));
        send(s, "summary_draft", s.summary);

        t0 = System.nanoTime();
        QaScorer.Result r = scorer.score(s.lines, qa.rubricFor(s.agentId), rs, it);
        double tQ = (System.nanoTime() - t0) / 1e6;
        s.timings.add(Map.of("k", "통화 종료 → AI QA 채점", "v", tQ, "g", 3000));
        CallEntity e = new CallEntity();
        e.id = s.id; e.agentId = s.agentId; var now = LocalDateTime.now(ZoneId.of("Asia/Seoul"));
        e.callDate = now.toLocalDate().toString(); e.callTime = String.format("%02d:%02d", now.getHour(), now.getMinute());
        e.scenarioId = s.scenarioId; e.title = s.title; e.ops = ""; e.seed = false; e.createdAt = Instant.now();
        e.linesJson = json.writeValueAsString(s.lines); e.summaryJson = json.writeValueAsString(s.summary);
        qa.apply(e, r); repo.save(e);
        s.qa = qaMap(r, tQ); send(s, "qa_result", s.qa);
        long dur = (System.currentTimeMillis() - s.startedAt) / 1000;
        send(s, "call_ended", Map.of("durationSec", dur));
        audit.log(s.agentId, "qa", "AI QA 채점 " + r.total() + "점 · " + s.id);

        llmPool.submit(() -> {
            long t1 = System.nanoTime();
            QaScorer.Result L = qa.llmScore(s.lines, r, qa.rubricFor(s.agentId));
            if (L == null) return;
            double tl = (System.nanoTime() - t1) / 1e6;
            CallEntity ce = repo.findById(s.id).orElse(null); if (ce == null) return;
            qa.apply(ce, L); repo.save(ce);
            s.qa = qaMap(L, tl); s.timings.add(Map.of("k", "AI QA LLM 채점", "v", tl, "g", 30000));
            send(s, "qa_result", s.qa);
        });
    }

    private Map<String, Object> qaMap(QaScorer.Result r, double ms) {
        Map<String, Object> m = new LinkedHashMap<>(json.convertValue(r, Map.class)); m.put("ms", ms); return m;
    }

    public record SummaryInput(String inquiry, String action, String result) {}

    public Map<String, Object> confirmSummary(Session s, SummaryInput in) {
        if (s.summary == null) throw ApiException.bad("요약이 아직 없습니다");
        boolean edited = !Objects.equals(in.inquiry(), s.summary.get("inquiry")) || !Objects.equals(in.action(), s.summary.get("action")) || !Objects.equals(in.result(), s.summary.get("result"));
        s.summary.put("inquiry", in.inquiry()); s.summary.put("action", in.action()); s.summary.put("result", in.result());
        s.summary.put("edited", edited || Boolean.TRUE.equals(s.summary.get("edited"))); s.summary.put("confirmed", true);
        repo.findById(s.id).ifPresent(e -> { e.summaryJson = json.writeValueAsString(s.summary); repo.save(e); });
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
