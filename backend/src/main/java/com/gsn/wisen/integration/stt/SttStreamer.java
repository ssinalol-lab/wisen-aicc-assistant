package com.gsn.wisen.integration.stt;

import com.gsn.wisen.call.CallService;
import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.integration.Breaker;
import com.gsn.wisen.integration.EngineProps;
import com.gsn.wisen.integration.LinkSettings;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/**
 * IF-06 녹취 → WiseN STT 실시간 스트리밍 (BMT 구조). 규격: STT 서버 WebSocket 가이드 v2.0.3.
 *
 * <pre>
 * 1 WebSocket 연결          방향(direction)마다 1개: TX = 상담사, RX = 고객
 * 2 CALLSTART  (Text)  →    {requestType, uid, ext, conId, direction, division, tag1~3}
 * 3 CALLSTART  (Text)  ←    {responseType:"CALLSTART", …, result:true}   (controlTimeoutMs 안에 오지 않거나 false 면 실패)
 * 4 음성 패킷 (Binary) →    "PVO" + JSON 길이(4자리 ASCII) + {id, direction, payloadSize} + PCM(payloadSize 바이트, 세션 내 고정)
 * 5 STT 결과  (Text)   ←    {uid, direction, responseType:"TEXT", transcripts:[{text, endPoint, startTime, endTime, words[]}]}  (4와 병행)
 * 6 CALLEND    (Text)  →    {requestType:"CALLEND", uid, direction}
 * 7 CALLEND    (Text)  ←    {responseType:"CALLEND", uid, direction, result}   (미처리 결과를 모두 보낸 뒤 옴)
 * 8 WebSocket 종료
 * </pre>
 *
 * 녹취 WAV 는 채널별로 나눠 서버 샘플레이트(기본 8kHz) 16-bit mono PCM 으로 바꾼 뒤, 패킷 길이(기본 200ms)마다 실시간 속도로 보낸다.
 * endPoint=false 는 화면 자막(partial), true 는 통화 발화(segment)로 넣어 분류·추천·실시간 QA 를 돌린다.
 * 지연: 결과의 endTime 에 해당하는 음성 패킷을 보낸 시각부터 결과를 받은 시각까지 (STT 확정 지연).
 */
@Component
public class SttStreamer {
    private static final Logger log = LoggerFactory.getLogger(SttStreamer.class);
    private final EngineProps.Stt cfg; private final CallService calls; private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).proxy(java.net.ProxySelector.getDefault()).connectTimeout(Duration.ofSeconds(3)).build();
    private final ScheduledExecutorService pacer = Executors.newScheduledThreadPool(4, r -> { Thread t = new Thread(r, "stt-pacer"); t.setDaemon(true); return t; });
    private final Map<String, Run> runs = new ConcurrentHashMap<>();
    public final Breaker breaker = new Breaker("stt", 3, 30_000);

    private final int port; private final LinkSettings link;
    /** POC 연동 서버(WS /v1/stt) 세션. 엔진 연동 설정에서 STT 를 켜면 이쪽으로 보낸다. */
    private final Map<String, SttV1Session> v1 = new ConcurrentHashMap<>();
    /** Amazon Transcribe 스트리밍 세션. 엔진 연동 설정에서 STT 엔진을 Amazon Transcribe 로 고르고 AWS 키가 있으면 이쪽. */
    private final Map<String, TranscribeSession> tr = new ConcurrentHashMap<>();
    public SttStreamer(EngineProps props, CallService calls, ObjectMapper json, @org.springframework.beans.factory.annotation.Value("${server.port:8080}") int port, LinkSettings link) { this.cfg = props.stt(); this.calls = calls; this.json = json; this.port = port; this.link = link; }

    /** 실제 STT 서버가 없으면 내장 시뮬레이터(/stt-sim/stream)로 보낸다. 녹취 스트리밍은 항상 쓸 수 있다. */
    public boolean enabled() { return true; }
    /** POC 연동 서버 /v1/stt 로 보내는지 (엔진 연동 설정 우선). */
    public boolean poc() { return !transcribe() && link.poc().sttOn(); }
    /** Amazon Transcribe 로 보내는지 (엔진 연동 설정 > STT 엔진). */
    public boolean transcribe() { return "transcribe".equals(link.aws().provider()); }
    public boolean simulated() { return !transcribe() && !poc() && !cfg.on(); }
    public String url() { return transcribe() ? "wss://transcribestreaming." + link.aws().region() + ".amazonaws.com:8443" : poc() ? link.poc().wsUrl() : cfg.on() ? cfg.wsUrl() : "ws://127.0.0.1:" + port + "/stt-sim/stream"; }
    String label() { return transcribe() ? TranscribeSession.LABEL : poc() ? "WiseN STT (POC)" : simulated() ? "내장 STT 시뮬레이터" : "WiseN STT"; }
    public EngineProps.Stt config() { return cfg; }
    public String mode() { return transcribe() ? "transcribe" : poc() ? "poc" : simulated() ? "sim" : "wisen"; }

    final class Run {
        final CallService.Session s; final WavAudio audio; final double speed; final long t0 = System.currentTimeMillis();
        final List<Stream> streams = new ArrayList<>(); volatile boolean stopped; int finals;
        Run(CallService.Session s, WavAudio a, double speed) { this.s = s; this.audio = a; this.speed = speed; }
    }

    /** 방향(TX·RX) 하나의 세션. */
    final class Stream implements WebSocket.Listener {
        final Run run; final int ch; final String dir, role; WebSocket ws; ScheduledFuture<?> task;
        VoiceDots dots;
        final StringBuilder buf = new StringBuilder();
        final long[] sent; volatile int idx; volatile boolean done, ending;
        final CompletableFuture<Boolean> started = new CompletableFuture<>(), ended = new CompletableFuture<>();
        Stream(Run run, int ch, String dir) {
            this.run = run; this.ch = ch; this.dir = dir; this.role = "TX".equals(dir) ? "a" : "c";
            int per = cfg.payloadBytes() / 2; this.sent = new long[(run.audio.pcm()[ch].length + per - 1) / per];
            this.dots = new VoiceDots(calls, run.s, role, run.audio.sampleRate());
        }
        String who() { return "a".equals(role) ? "상담사" : "고객"; }

        @Override public void onOpen(WebSocket w) { w.request(1); }
        @Override public CompletionStage<?> onText(WebSocket w, CharSequence data, boolean last) {
            buf.append(data);
            if (last) { String m = buf.toString(); buf.setLength(0); try { onMessage(json.readTree(m)); } catch (Exception e) { log.warn("STT 메시지 해석 실패: {}", e.getMessage()); } }
            w.request(1); return null;
        }
        @Override public CompletionStage<?> onClose(WebSocket w, int code, String reason) {
            if (!ending || code != WebSocket.NORMAL_CLOSURE) {
                String why = switch (code) { case 1001 -> "무수신 타임아웃"; case 1002 -> "전송 계층 오류"; case 1011 -> "제어 메시지 처리 오류"; case 1013 -> "동시 접속 한도 초과 또는 라이선스 만료"; case 1000 -> "서버가 세션을 닫음 (인식 엔진 오류일 수 있음)"; default -> "코드 " + code; };
                if (!ending) calls.engineNotice(run.s, "STT " + who() + " 세션 종료: " + why + (reason == null || reason.isBlank() ? "" : " (" + reason + ")"));
                if (code != 1000) breaker.fail(0, new RuntimeException("close " + code));
            }
            started.complete(false); ended.complete(false); done = true; maybeFinish(run); return null;
        }
        @Override public void onError(WebSocket w, Throwable e) { breaker.fail(0, e); calls.engineNotice(run.s, "STT " + who() + " 연결 오류: " + e.getMessage()); started.complete(false); ended.complete(false); done = true; maybeFinish(run); }

        void onMessage(JsonNode m) {
            String rt = m.path("responseType").asText();
            switch (rt) {
                case "CALLSTART" -> started.complete(m.path("result").asBoolean(false));
                case "CALLEND" -> ended.complete(m.path("result").asBoolean(false));
                case "TEXT" -> { for (JsonNode t : m.path("transcripts")) transcript(t); }
                default -> {}
            }
        }

        void transcript(JsonNode t) {
            String text = t.path("text").asText("").trim(); if (text.isEmpty()) return;
            String role = t.has("speaker") ? ("agent".equals(t.path("speaker").asText()) ? "a" : "c") : this.role;
            if (!t.path("endPoint").asBoolean(false)) { calls.partial(run.s, role, text); return; }
            long now = System.currentTimeMillis(); double endSec = t.path("endTime").asDouble(-1);
            int k = endSec < 0 ? idx - 1 : (int) Math.min(sent.length - 1, Math.max(0, Math.ceil(endSec * 1000 / cfg.chunkMs()) - 1));
            long at = k >= 0 && sent[k] > 0 ? sent[k] : now; long lat = Math.max(0, now - at);
            breaker.ok(lat);
            Map<String, Object> extra = new LinkedHashMap<>();
            extra.put("sttMs", lat); extra.put("audioMs", Map.of("start", Math.round(t.path("startTime").asDouble(-1) * 1000), "end", Math.round(endSec * 1000)));
            double conf = 0; int nc = 0; for (JsonNode w : t.path("words")) { String c = w.path("confidence").asText(""); try { conf += Double.parseDouble(c); nc++; } catch (NumberFormatException ignored) {} }
            if (nc > 0) extra.put("confidence", Math.round(conf / nc * 1000) / 1000.0);
            int no; synchronized (run) { no = ++run.finals; }
            calls.timing(run.s, "STT 확정 #" + no + " (" + ("a".equals(role) ? "상담사" : "고객") + ")", lat, 1500);
            run.streams.stream().filter(x -> x.role.equals(role)).forEach(x -> x.dots.reset());
            calls.segment(run.s, new Line(role, text), label(), extra);
        }

        Map<String, Object> ctl(String type) {
            Map<String, Object> m = new LinkedHashMap<>(); m.put("requestType", type); m.put("uid", run.s.id);
            if ("CALLSTART".equals(type)) { m.put("ext", run.s.agentId == null ? "" : run.s.agentId); m.put("conId", cfg.conId()); }
            m.put("direction", dir);
            if ("CALLSTART".equals(type)) { m.put("division", cfg.division() == null ? "" : cfg.division()); m.put("tag1", run.s.agentId == null ? "" : run.s.agentId); m.put("tag2", run.s.scenarioId == null ? "" : run.s.scenarioId); m.put("tag3", run.streams.size() == 1 ? "bmt-recording;mono" : "bmt-recording"); }
            return m;
        }

        /** "PVO" + JSON 길이 4자리 + JSON + PCM. 마지막 패킷은 0으로 채워 payloadSize 를 지킨다. */
        ByteBuffer packet(int i) {
            int per = cfg.payloadBytes() / 2; byte[] pcm = run.audio.bytes(ch, i * per, (i + 1) * per);
            if (pcm.length < cfg.payloadBytes()) pcm = Arrays.copyOf(pcm, cfg.payloadBytes());
            byte[] meta = ("{\"id\":\"" + run.s.id + "\",\"direction\":\"" + dir + "\",\"payloadSize\":" + pcm.length + "}").getBytes(StandardCharsets.UTF_8);
            ByteBuffer b = ByteBuffer.allocate(3 + 4 + meta.length + pcm.length);
            b.put("PVO".getBytes(StandardCharsets.US_ASCII)).put(String.format("%04d", meta.length).getBytes(StandardCharsets.US_ASCII)).put(meta).put(pcm);
            return b.flip();
        }
    }

    /** 녹취를 실시간 속도(speed 배)로 STT 에 보낸다. 같은 통화가 송출 중이면 멈추고 새로 시작한다. */
    public Map<String, Object> start(CallService.Session s, byte[] wav, double speed) { return start(s, WavAudio.parse(wav), speed); }

    /** 화자별 두 파일(tx = 상담사, rx = 고객). 지금 쓰는 STT 경로가 고객으로 읽는 채널에 rx 를 넣어 합친다. */
    public Map<String, Object> startPair(CallService.Session s, byte[] tx, byte[] rx, double speed) {
        int custCh = transcribe() ? ("right".equals(link.aws().customerChannel()) ? 1 : 0) : poc() ? ("right".equals(link.poc().customerChannel()) ? 1 : 0) : (cfg.agentChannel() == 0 ? 1 : 0);
        return start(s, WavAudio.pair(WavAudio.mono(tx, 8000), WavAudio.mono(rx, 8000), custCh), speed);
    }

    public Map<String, Object> start(CallService.Session s, WavAudio src, double speed) {
        if (!breaker.allow()) throw new IllegalStateException("STT 연결이 연속으로 실패해 30초 동안 막아 두었습니다");
        stop(s.id);
        double sp = Math.max(0.5, Math.min(4, speed <= 0 ? 1 : speed));
        if (transcribe()) return startTr(s, src, sp);
        if (poc()) return startV1(s, src, sp);
        WavAudio a = src.resample(cfg.sampleRate());
        Run run = new Run(s, a, sp); runs.put(s.id, run);
        if (a.channels() >= 2) {
            int ag = Math.max(0, Math.min(a.channels() - 1, cfg.agentChannel()));
            run.streams.add(new Stream(run, ag, "TX")); run.streams.add(new Stream(run, ag == 0 ? 1 : 0, "RX"));
        } else {
            // STT 서버는 모노 한 방향만 받는다. 모노 녹취는 화자를 나눌 수 없어 고객(RX) 한 세션으로 보낸다.
            run.streams.add(new Stream(run, 0, "RX"));
            if (!simulated()) calls.engineNotice(s, "모노 녹취라 상담사·고객을 나눌 수 없습니다. 스테레오(채널 분리) 녹취를 쓰세요. 전체를 고객 발화로 처리합니다.");
        }
        calls.recordingStarted(s, src.seconds(), src.sampleRate(), src.channels(), label() + " (녹취 스트리밍)");
        for (Stream st : run.streams) open(st);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("seconds", Math.round(src.seconds() * 10) / 10.0); m.put("sourceRate", src.sampleRate()); m.put("channels", src.channels());
        m.put("stt", label()); m.put("sendRate", cfg.sampleRate()); m.put("payloadBytes", cfg.payloadBytes()); m.put("chunkMs", cfg.chunkMs()); m.put("speed", sp);
        m.put("sessions", run.streams.stream().map(x -> Map.of("direction", x.dir, "speaker", x.who(), "channel", x.ch)).toList());
        return m;
    }

    private void open(Stream st) {
        Run run = st.run; long t0 = System.currentTimeMillis();
        WebSocket.Builder b = http.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(3));
        if (cfg.apiKey() != null && !cfg.apiKey().isBlank()) b.header("Authorization", "Bearer " + cfg.apiKey());
        b.buildAsync(URI.create(url()), st).whenComplete((ws, e) -> {
            if (e != null) { breaker.fail(System.currentTimeMillis() - t0, e); calls.engineNotice(run.s, "STT 연결 실패 (" + st.who() + "): " + e.getMessage()); st.done = true; maybeFinish(run); return; }
            st.ws = ws;
            ws.sendText(json.writeValueAsString(st.ctl("CALLSTART")), true);
            st.started.orTimeout(cfg.controlTimeoutMs(), TimeUnit.MILLISECONDS).whenComplete((ok, ex) -> {
                if (ex != null || !Boolean.TRUE.equals(ok)) {
                    breaker.fail(System.currentTimeMillis() - t0, ex);
                    calls.engineNotice(run.s, "STT CALLSTART 실패 (" + st.who() + "): " + (ex != null ? "응답 없음 " + cfg.controlTimeoutMs() + "ms" : "result=false"));
                    st.ending = true; ws.sendClose(WebSocket.NORMAL_CLOSURE, ""); st.done = true; maybeFinish(run); return;
                }
                calls.timing(run.s, "STT 연결·CALLSTART (" + st.who() + ")", System.currentTimeMillis() - t0, 1000);
                pace(st);
            });
        });
    }

    private void pace(Stream st) {
        long period = Math.max(10, Math.round(cfg.chunkMs() / st.run.speed));
        st.task = pacer.scheduleAtFixedRate(() -> {
            try {
                if (st.run.stopped || st.done) { st.task.cancel(false); return; }
                int i = st.idx;
                if (i >= st.sent.length) { st.task.cancel(false); finish(st); return; }
                st.ws.sendBinary(st.packet(i), true).join();
                st.sent[i] = System.currentTimeMillis(); st.idx = i + 1;
                { int per = cfg.payloadBytes() / 2; st.dots.feed(st.run.audio.pcm()[st.ch], i * per, (i + 1) * per); }
                if ("TX".equals(st.dir) || st.run.streams.size() == 1) { int perSec = Math.max(1, 1000 / cfg.chunkMs()); if (i % perSec == 0) calls.recordingProgress(st.run.s, (i + 1) * cfg.chunkMs() / 1000.0); }
            } catch (Exception e) { log.warn("STT 송출 실패: {}", e.getMessage()); st.task.cancel(false); st.done = true; maybeFinish(st.run); }
        }, 0, period, TimeUnit.MILLISECONDS);
    }

    /** CALLEND 를 보내고, 미처리 결과를 다 받은 뒤 오는 CALLEND 응답(또는 finalTimeoutMs)을 기다려 닫는다. */
    private void finish(Stream st) {
        if (st.ending) return; st.ending = true;
        try { st.ws.sendText(json.writeValueAsString(st.ctl("CALLEND")), true); } catch (Exception e) { st.done = true; maybeFinish(st.run); return; }
        st.ended.orTimeout(cfg.finalTimeoutMs(), TimeUnit.MILLISECONDS).whenComplete((ok, ex) -> {
            if (ex != null) calls.engineNotice(st.run.s, "STT CALLEND 응답 없음 (" + st.who() + ", " + cfg.finalTimeoutMs() + "ms)");
            try { st.ws.sendClose(WebSocket.NORMAL_CLOSURE, ""); } catch (Exception ignored) {}
            st.done = true; maybeFinish(st.run);
        });
    }

    private void maybeFinish(Run run) {
        if (run.streams.stream().allMatch(x -> x.done) && runs.remove(run.s.id, run)) {
            run.streams.forEach(x -> x.dots.end());
            // 정지했으면 실제로 보낸 위치까지만 (파형·시간이 끝까지 차지 않도록)
            double pos = run.streams.stream().mapToInt(x -> x.idx).max().orElse(0) * cfg.chunkMs() / 1000.0;
            calls.recordingFinished(run.s, run.finals, System.currentTimeMillis() - run.t0, run.stopped, run.stopped ? pos : -1);
        }
    }

    /** POC /v1/stt: 통화 하나를 스테레오 세션 하나로 보낸다. */
    private Map<String, Object> startV1(CallService.Session s, WavAudio src, double sp) {
        var c = link.poc();
        final SttV1Session[] ref = new SttV1Session[1];
        SttV1Session v = new SttV1Session(s, src, sp, c, calls, json, breaker, pacer, () -> {
            SttV1Session x = ref[0];
            if (x != null && v1.remove(s.id, x)) calls.recordingFinished(s, x.finals, System.currentTimeMillis() - x.t0, x.stopped, x.stopped ? x.sentSeconds() : -1);
        });
        ref[0] = v; v1.put(s.id, v);
        if (v.mono()) calls.engineNotice(s, "모노 녹취라 상담사·고객을 나눌 수 없습니다. 고객 채널에 넣고 반대쪽은 무음으로 보냅니다.");
        calls.recordingStarted(s, src.seconds(), src.sampleRate(), src.channels(), label() + " (녹취 스트리밍)");
        v.open(http);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("seconds", Math.round(src.seconds() * 10) / 10.0); m.put("sourceRate", src.sampleRate()); m.put("channels", src.channels());
        m.put("stt", label()); m.put("sendRate", c.sampleRate()); m.put("payloadBytes", c.sampleRate() * SttV1Session.CHUNK_MS / 1000 * 4); m.put("chunkMs", SttV1Session.CHUNK_MS); m.put("speed", sp);
        m.put("protocol", "WS /v1/stt (start→ready→PCM16 스테레오→final…→end→done)");
        m.put("sessions", List.of(Map.of("direction", "STEREO", "speaker", "고객(" + c.customerChannel() + ")·상담사", "channel", "L+R")));
        return m;
    }

    /** Amazon Transcribe: 통화 하나를 2채널 세션 하나로 (채널 = 화자). */
    private Map<String, Object> startTr(CallService.Session s, WavAudio src, double sp) {
        var c = link.aws();
        if (!c.keys()) throw new IllegalStateException("Amazon Transcribe 를 골랐지만 AWS 키(AWS_ACCESS_KEY_ID·AWS_SECRET_ACCESS_KEY)가 서버 환경 변수에 없습니다. 다른 STT 로 넘기지 않았습니다.");
        final TranscribeSession[] ref = new TranscribeSession[1];
        TranscribeSession v = new TranscribeSession(s, src, sp, c, calls, json, breaker, pacer, () -> {
            TranscribeSession x = ref[0];
            if (x != null && tr.remove(s.id, x)) calls.recordingFinished(s, x.finals, System.currentTimeMillis() - x.t0, x.stopped, x.stopped ? x.sentSeconds() : -1);
        });
        ref[0] = v; tr.put(s.id, v);
        if (v.mono()) calls.engineNotice(s, "모노 녹취라 상담사·고객을 나눌 수 없습니다. 전체를 고객 발화로 처리합니다.");
        calls.recordingStarted(s, src.seconds(), src.sampleRate(), src.channels(), label() + " (녹취 스트리밍)");
        v.open(http);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("seconds", Math.round(src.seconds() * 10) / 10.0); m.put("sourceRate", src.sampleRate()); m.put("channels", src.channels());
        m.put("stt", label()); m.put("sendRate", c.sampleRate()); m.put("chunkMs", TranscribeSession.CHUNK_MS); m.put("speed", sp);
        m.put("protocol", "Amazon Transcribe StartStreamTranscription (WebSocket · SigV4 · " + c.region() + " · " + c.language() + ")");
        m.put("sessions", List.of(Map.of("direction", v.mono() ? "MONO" : "STEREO", "speaker", v.mono() ? "고객" : "고객(" + c.customerChannel() + ")·상담사", "channel", v.mono() ? "M" : "L+R")));
        return m;
    }

    public void stop(String callId) {
        TranscribeSession t = tr.get(callId); if (t != null) t.stop();
        SttV1Session v = v1.get(callId); if (v != null) v.stop();
        Run r = runs.get(callId); if (r == null) return; r.stopped = true;
        for (Stream st : r.streams) { if (st.task != null) st.task.cancel(false); if (st.ws != null && !st.done) finish(st); }
    }

    public boolean running(String callId) { return runs.containsKey(callId) || v1.containsKey(callId) || tr.containsKey(callId); }
}
